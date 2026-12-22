"""Paints the 16 cobalt motif tiles -> assets/cobalt/NN-name.webp (1024x1024, toroidal).

R = cobalt density, G = overglaze (gold / iron-red) mask, B = carved depth for celadon.
python tools/assets/cobalt.py [name ...]     no name = all tiles
"""
import ctypes as ct
import io
import sys
from pathlib import Path
import numba as nb
import numpy as np
import PIL
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.spatial import Voronoi

OUT = Path(__file__).resolve().parents[2] / 'assets' / 'cobalt'
N, S = 1024, 2          # tile size, supersampling
M = N * S
TAU = 2 * np.pi


# ---------------------------------------------------------------- brush engine
@nb.njit(fastmath=True)
def _near(X, Y, H, reach, x0, y0, D, A, U):
    """Signed edge distance D, arc index A and lateral offset U of a variable-width polyline (window wraps on the torus)."""
    hh, ww = D.shape
    for i in range(len(X) - 1):
        ax, ay, dx, dy = X[i], Y[i], X[i + 1] - X[i], Y[i + 1] - Y[i]
        L2 = dx * dx + dy * dy + 1e-9
        r = max(H[i], H[i + 1]) + reach
        for y in range(int(np.floor(min(ay, ay + dy) - r)), int(np.ceil(max(ay, ay + dy) + r)) + 1):
            for x in range(int(np.floor(min(ax, ax + dx) - r)), int(np.ceil(max(ax, ax + dx) + r)) + 1):
                t = min(1., max(0., ((x - ax) * dx + (y - ay) * dy) / L2))
                ex, ey = x - ax - t * dx, y - ay - t * dy
                d = np.sqrt(ex * ex + ey * ey)
                s = d - H[i] - t * (H[i + 1] - H[i])
                j, k = (y - y0) % hh, (x - x0) % ww
                if s < D[j, k]:
                    D[j, k] = s; A[j, k] = i + t; U[j, k] = (dx * ey - dy * ex) / np.sqrt(L2)


def sm(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def field(rng, lam):
    """Tileable smooth noise, unit variance, feature size ~ lam tile px."""
    f = np.fft.rfft2(rng.standard_normal((M, M)).astype(np.float32))
    k = np.hypot(np.fft.fftfreq(M)[:, None], np.fft.rfftfreq(M)[None]) * lam * S * 2.2
    n = np.fft.irfft2(f * k * np.exp(-k * k), (M, M)).astype(np.float32)
    return n / n.std()


def interp(vals, t):
    """Pressure curve: vals are evenly spaced key values, eased in between."""
    v = np.atleast_1d(np.asarray(vals, float))
    if len(v) == 1: return np.full_like(t, v[0])
    x = np.clip(t, 0, 1) * (len(v) - 1); i = np.minimum(x.astype(int), len(v) - 2); f = x - i
    return v[i] + (v[i + 1] - v[i]) * f * f * (3 - 2 * f)


def resample(p, step=1.5):
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    n = max(int(s[-1] / step), 3)
    u = np.linspace(0, s[-1], n + 1)
    return np.c_[np.interp(u, s, p[:, 0]), np.interp(u, s, p[:, 1])]


def cr(pts, closed=False, step=1.5):
    """Centripetal Catmull-Rom through pts, evenly resampled."""
    p = np.asarray(pts, float)
    if len(p) == 2 and not closed: return resample(p, step)
    p = np.vstack([p[-1], p, p[:2]]) if closed else np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    k = np.maximum(np.hypot(*np.diff(p, axis=0).T), 1e-6) ** .5
    out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i - 1:i + 3]; ka, kb, kc = k[i - 1:i + 2]
        m1 = ((b - a) / ka - (c - a) / (ka + kb) + (c - b) / kb) * kb
        m2 = ((c - b) / kb - (d - b) / (kb + kc) + (d - c) / kc) * kb
        t = np.linspace(0, 1, max(int(kb * kb / step), 3), endpoint=False)[:, None]
        out.append(b + m1 * t + (3 * (c - b) - 2 * m1 - m2) * t ** 2 + (2 * (b - c) + m1 + m2) * t ** 3)
    return resample(np.vstack(out + [p[-2]]), step)


def place(p, x=0, y=0, a=0, s=1, flip=1):
    """Local frame -> tile: mirror, scale, rotate, translate."""
    p = np.asarray(p, float) * (s, s * flip); c, d = np.cos(a), np.sin(a)
    return np.c_[p[:, 0] * c - p[:, 1] * d + x, p[:, 0] * d + p[:, 1] * c + y]


def normals(p):
    g = np.gradient(p, axis=0); g /= np.hypot(*g.T)[:, None] + 1e-9
    return np.c_[-g[:, 1], g[:, 0]]


def at(p, t):
    """Point and heading at arc fraction t."""
    i = min(max(int(t * (len(p) - 1)), 0), len(p) - 2)
    d = p[min(i + 2, len(p) - 1)] - p[max(i - 1, 0)]
    return p[i, 0], p[i, 1], np.arctan2(d[1], d[0])


def circle(x, y, r, a0=0, a1=TAU, ry=None):
    a = np.linspace(a0, a1, max(int(abs(a1 - a0) * r / 1.5), 8))
    return np.c_[x + r * np.cos(a), y + (ry or r) * np.sin(a)]


class Tile:
    def __init__(s, seed):
        s.rng = np.random.default_rng(seed)
        s.R, s.G, s.B = (np.zeros((M, M), np.float32) for _ in range(3))
        s.n = {l: field(s.rng, l) for l in (3, 9, 28, 90)}
        b = gaussian_filter(s.rng.standard_normal((160, 2048)).astype(np.float32), (1.1, 34), mode='wrap')
        s.bris = b / b.std()
        s.clip = s.open = np.ones((M, M), np.float32)                                 # 0 where a nearer shape is already painted
        s.taken = np.zeros((M, M), bool)
        s.root = np.zeros((M // 8, M // 8), bool)                                     # stems that shoots may grow from

    def u(s, a, b): return s.rng.uniform(a, b)

    def wob(s, n, lam, amp=1.):
        """1-D smooth noise of n samples, correlation length lam samples."""
        k = max(int(np.ceil(n / lam)) + 3, 4)
        x = np.linspace(0, n / lam, n) + s.rng.random(); i = x.astype(int); f = x - i; f = f * f * (3 - 2 * f)
        v = s.rng.standard_normal(k + 1)
        return amp * (v[i] * (1 - f) + v[i + 1] * f)

    def hand(s, p, amp=1., lam=60):
        """Hand tremor: the whole path drifts by ~amp px."""
        n = len(p)
        return p + np.c_[s.wob(n, lam), s.wob(n, lam)] * amp * .7

    def _win(s, p, pad):
        lo = np.floor(p.min(0) * S - pad).astype(int); hi = np.ceil(p.max(0) * S + pad).astype(int) + 1
        w = np.minimum(hi - lo, M)
        return lo[0], lo[1], np.ix_(np.arange(lo[1], lo[1] + w[1]) % M, np.arange(lo[0], lo[0] + w[0]) % M)

    def line(s, p, w=3., q=.85, dry=0., rim=None, soft=1.1, carve=.75, tremor=.5, k=.3, bristle=None):
        """One brush stroke. w = full width key values (px), q = pigment load key values, dry = 0..1 bristle breakup."""
        p = np.asarray(p, float); n = len(p); t = np.linspace(0, 1, n)
        if tremor: p = s.hand(p, tremor, 26)
        wide = np.max(w)
        H = np.maximum(interp(w, t) * .5 * (1 + s.wob(n, 9, .07) + s.wob(n, 40, .14)), .12) * S
        Q = interp(q, t) * (1 + s.wob(n, 45, .13) + s.wob(n, 8, .05))
        ax = min(6., n / 5); i = np.arange(n)
        Q = Q * (1 + .22 * np.exp(-i / ax) + .28 * np.exp(-(n - 1 - i) / ax))          # pigment pools where the brush lands and lifts
        pr = p * S; g = np.clip(2.4 + wide * .35, 3.2, 7) * S * (carve > 0)
        x0, y0, win = s._win(pr / S, H.max() + g + 4)
        sh = (len(win[0]), win[1].shape[1])
        D = np.full(sh, 1e9, np.float32); A = np.zeros(sh, np.float32); U = np.zeros(sh, np.float32)
        _near(pr[:, 0], pr[:, 1], H, g + 3., x0, y0, D, A, U)
        on = D < g + 3
        j = A[on].astype(int); d = D[on]; h = H[j]; q_ = Q[j]; un = U[on] / (h + 1e-6)
        so = soft * S
        cov = np.clip(.5 - d / so, 0, 1); cov = cov * cov * (3 - 2 * cov)
        if rim is None: rim = .0 if wide < 7 else .3
        body = 1 - rim * .45 + rim * np.exp(d / (S * 1.8)) if rim else 1.
        if bristle is None: bristle = 0 if wide < 6 else .16
        if bristle or dry:
            sp = np.clip((un * .5 + .5), 0, 1) * min(wide * 1.6, 150)
            b = s.bris[(sp + s.rng.integers(0, 160)).astype(int) % 160, (A[on] * 1.4 + s.rng.integers(0, 2048)).astype(int) % 2048]
            body = body * (1 + bristle * b)
            if dry:
                lv = dry * (.55 + .9 * A[on] / n) * (1 + .5 * s.wob(n, 60)[j]) * (.75 + .5 * np.abs(un))
                body = body * sm(-.45, .45, b + 1.9 - 3.6 * lv)
        cl = s.clip[win][on]; a = np.clip(q_ * cov * body, 0, 1.15) * cl
        r = s.R[win]; new = np.maximum(r[on], a) + k * np.minimum(r[on], a); r[on] = new; s.R[win] = r; s.taken[win] |= D < 0
        if carve:                                                                      # half-knife cut: steep on one side, long bevel on the other
            gg = np.where(un > 0, g, g * .35)
            c = cl * carve * min(1, .55 + wide * .09) * (1 - sm(0, 1, np.maximum(d, 0) / gg)) * (1 - .55 * sm(2 * S, 9 * S, -d)) * np.clip(interp(w, t)[j] / wide * 1.3 + .1, 0, 1)
            b_ = s.B[win]; b_[on] = np.maximum(b_[on], c) + .25 * np.minimum(b_[on], c); s.B[win] = b_

    def _trace(s, p, w, q, tremor):
        p = np.asarray(p, float)
        if tremor: p = s.hand(p, tremor, 26)
        n = len(p); H = np.maximum(interp(w, np.linspace(0, 1, n)) * .5 * (1 + s.wob(n, 12, .1)), .12) * S
        x0, y0, win = s._win(p, H.max() + 4); sh = (len(win[0]), win[1].shape[1])
        D = np.full(sh, 1e9, np.float32); A = np.zeros(sh, np.float32); U = np.zeros(sh, np.float32)
        _near(p[:, 0] * S, p[:, 1] * S, H, 3., x0, y0, D, A, U)
        return win, q * np.clip(.5 - D / (S * .9), 0, 1) * s.clip[win]

    def gold(s, p, w=1.8, q=.9, tremor=.4):
        win, c = s._trace(p, w, q, tremor); s.G[win] = np.maximum(s.G[win], c)

    def lift(s, p, w=2., q=.9, tremor=.4, carve=.5):
        """Resist line: the bare porcelain a painter leaves between two washes."""
        win, c = s._trace(p, w, q, tremor); s.R[win] *= 1 - c; s.B[win] = np.maximum(s.B[win], carve * c)

    def _mask(s, poly, pad):
        x0, y0, win = s._win(poly, pad * S); sh = (len(win[0]), win[1].shape[1])
        im = Image.new('1', (sh[1], sh[0])); ImageDraw.Draw(im).polygon([tuple(v) for v in (poly * S - (x0, y0))], fill=1)
        return np.asarray(im), win, x0, y0

    def reserve(s, poly, grow=0., soft=.7):
        """Leave the porcelain bare: everything painted so far inside the shape goes."""
        m, win, *_ = s._mask(poly, grow + 4)
        d = (distance_transform_edt(~m) - distance_transform_edt(m)) / S
        keep = 1 - (1 - sm(grow - soft, grow + soft, d).astype(np.float32)) * s.clip[win]
        for c in (s.R, s.G, s.B): c[win] *= keep
        s.taken[win] |= m & (s.clip[win] > .5)

    def wash(s, poly, q=.35, edge=.45, ew=2.6, inset=.8, g=None, mott=.16, carve=.28, k=.45, ragged=1., drag=None):
        """Flat brush fill: pigment migrates to the rim of the puddle. g(x, y, d) -> multiplier for the internal gradation, drag = heading of the brush."""
        m, win, x0, y0 = s._mask(np.asarray(poly, float), 6)
        d0 = distance_transform_edt(m).astype(np.float32) / S
        n9, n28 = s.n[9][win], s.n[28][win]
        d = d0 - inset - ragged * (.9 * n28 + .35 * n9)
        a = q * (1 - .15 * edge + edge * np.exp(-np.maximum(d, 0) / ew) * (1 + .5 * n28)) * (1 + mott * s.n[90][win] + mott * .7 * n28 + mott * .3 * n9)
        if g is not None or drag is not None:
            yy, xx = np.mgrid[:m.shape[0], :m.shape[1]].astype(np.float32)
            if g is not None: a = a * g((xx + x0) / S, (yy + y0) / S, d0)
            if drag is not None:
                c, s_ = np.cos(drag), np.sin(drag); o = s.rng.integers(0, 2048, 2)
                a = a * (1 + .24 * s.bris[((yy * c - xx * s_) * .42 + o[0]).astype(int) % 160, ((xx * c + yy * s_) * .7 + o[1]).astype(int) % 2048])
        a = np.clip(a, 0, 1.1) * sm(-.7, .9, d) * m * s.clip[win]; s.taken[win] |= m & (s.clip[win] > .5)
        r = s.R[win]; s.R[win] = np.maximum(r, a) + k * np.minimum(r, a)
        if carve:
            c = carve * (1 - sm(0, 11, d0)) * m * s.clip[win]
            b = s.B[win]; s.B[win] = np.maximum(b, c) + .2 * np.minimum(b, c)

    def dot(s, x, y, r=3., q=.9, carve=.6):
        """A dab: the tip pressed and lifted, never quite round."""
        a = s.u(0, TAU); l = r * s.u(.15, .6)
        s.line(np.linspace((x - l * np.cos(a), y - l * np.sin(a)), (x + l * np.cos(a), y + l * np.sin(a)), 5), (r * 1.7, r * 2, r * 1.5), q, tremor=0, carve=carve, rim=.25)

    def warp(s, amp, lam):
        """Slow drift of the whole hand, for ruled patterns."""
        yy, xx = np.mgrid[:M, :M].astype(np.float32); dx, dy = field(s.rng, lam) * amp * S, field(s.rng, lam) * amp * S
        for c in 'RGB': setattr(s, c, map_coordinates(getattr(s, c), (yy + dy, xx + dx), order=1, mode='grid-wrap'))

    def fire(s):
        """Kiln: mottling, heaped-and-piled spots, bleeding into the glaze. Returns uint8 RGB at N x N."""
        r = s.R * (1 + .05 * s.n[3] + .05 * s.n[9])
        spots = sm(1.0, 2.3, s.n[9] + .55 * s.n[3] + .45 * s.n[28]) * sm(.42, .85, gaussian_filter(r, 2 * S, mode='wrap'))
        r = r + .4 * spots
        r = 1.06 * np.tanh(np.clip(r, 0, 2) ** 1.6 / 1.06) ** (1 / 1.6)
        g = lambda a, q: gaussian_filter(a, q * S, mode='wrap')
        r = .5 * g(r, .45) + .38 * g(r, 1.1) + .12 * g(r, 3.2)
        out = np.stack([r, g(s.G, .35), g(np.clip(s.B, 0, 1), 1.)], -1)
        out = out.reshape(N, S, N, S, 3).mean((1, 3))
        return (np.clip(out, 0, 1) * 255 + .5).astype(np.uint8)

    def anchor(s, p):
        q = (np.asarray(p) * S // 8).astype(int) % (M // 8); s.root[q[:, 1], q[:, 0]] = True

    def gap(s):
        """Largest bare disc left on the torus: x, y, radius and the nearest stem point (or painted form when there is no stem)."""
        q = M // 8; w = q // 4; tk = s.taken.reshape(q, 8, q, 8).any((1, 3)); pad = lambda a: np.pad(a, w, mode='wrap')
        d, ix = distance_transform_edt(~pad(tk), return_indices=True)
        c = d[w:-w, w:-w] + s.rng.random((q, q)) * .5; j, i = np.unravel_index(np.argmax(c), c.shape)
        if s.root.any(): ix = distance_transform_edt(~pad(s.root), return_distances=False, return_indices=True)
        ay, ax = ix[:, j + w, i + w] - w
        return tuple((v + .5) * 8 / S for v in (i, j, d[j + w, i + w] - .5, ax, ay))

    def sprout(s, draw, gmin=22, tries=70, w=3.2, q=.8, foot=.8):
        """Fill what is left: every void gets a shoot that starts on the nearest stem and passes behind whatever is painted."""
        for _ in range(tries):
            x, y, g, ax, ay = s.gap()
            if g < gmin: return
            a = np.arctan2(y - ay, x - ax); fx, fy = x - np.cos(a) * g * foot, y - np.sin(a) * g * foot
            b = s.u(-.18, .18); p = cr([(ax, ay), ((ax + fx) / 2 - (fy - ay) * b, (ay + fy) / 2 + (fx - ax) * b), (fx, fy)])
            s.clip = 1 - sm(.0, .25, gaussian_filter(s.taken.astype(np.float32), 1.3 * S, mode='wrap')); s.line(p, (w * 1.3, w, w * 1.1), q); s.clip = s.open
            s.anchor(p[len(p) // 3:]); draw(x, y, a, g)


def skin(spine, uv, W=1.):
    """Bend a flat (u along 0..1, v across) drawing onto a curved spine."""
    uv = np.asarray(uv, float); n = len(spine); i = np.clip(uv[:, 0], 0, 1) * (n - 1); nr = normals(spine)
    k = np.arange(n); f = lambda a: np.c_[np.interp(i, k, a[:, 0]), np.interp(i, k, a[:, 1])]
    e = spine[-1] - spine[-2]; b = spine[1] - spine[0]                                      # overshoot past the ends goes straight on
    over = np.maximum(uv[:, :1] - 1, 0) * (n - 1) * e + np.minimum(uv[:, :1], 0) * (n - 1) * b
    return f(spine) + over + f(nr) * uv[:, 1:] * W


# ---------------------------------------------------------------- shared flora
LOBED = [[(0, .05), (.14, .24), (.34, .60), (.57, 1.)], [(.57, 1.), (.55, .70), (.60, .52), (.72, .50), (.87, .27), (1, 0)]]
PLAIN = [[(0, .05), (.16, .55), (.42, 1.), (.72, .66), (1, 0)]]


def leaf(t, x, y, a, L, W, shape=LOBED, bend=.2, q=.55, w=2.8, veins=4, gild=0.):
    """Outline-and-wash leaf on a bent spine, each half loaded separately either side of the midrib."""
    r = t.rng; b = bend * L
    sp = place(cr([(0, 0), (.35 * L, b * .35), (.72 * L, b * .85), (L, b * r.uniform(.8, 1.3))]), x, y, a)
    sides = []; ctl = np.concatenate([np.array(g, float) for g in shape])
    for sd in (1, -1):
        out = []; last = None; pw = r.uniform(.84, 1.22) if len(shape) > 1 else 1.; vs = r.uniform(.86, 1.14)
        for g in shape:
            g = [(u ** pw + r.normal(0, .012) * (0 < u < 1), v * sd * vs * r.uniform(.92, 1.08)) for u, v in g]
            g[0] = last or g[0]; last = g[-1]; out.append(skin(sp, cr(np.array(g) * (L, W), step=2.) / (L, W), W))
        sides.append(out)
    t.reserve(np.vstack(sides[0] + [np.vstack(sides[1])[::-1]]), 1.4)
    dark = r.integers(2); c, s_ = np.cos(a), np.sin(a)
    for i, sd in enumerate(sides):
        k = r.uniform(.8, 1.05) if i == dark else r.uniform(.45, .75)
        t.wash(np.vstack(sd + [sp[::-1]]), q * k, edge=.5, inset=.9, drag=a, g=lambda X, Y, d: 1.3 - .6 * sm(.1 * L, L, (X - x) * c + (Y - y) * s_) + .25 * sm(9, 0, d))
    t.line(sp[2:int(len(sp) * .94)], (w * 1.2, w * .9, w * .35), .9)
    for i in range(veins):
        u = .12 + .60 * (i + r.uniform(.2, .8)) / veins
        for sd in (1, -1):
            v = np.interp(min(u + .2, 1), np.maximum.accumulate(ctl[:, 0]) + np.arange(len(ctl)) * 1e-6, ctl[:, 1])
            t.line(skin(sp, cr([(u * L, 0), ((u + .10) * L, .40 * v * sd * W), ((u + .22) * L, .78 * v * sd * W)], step=2.) / (L, W), W), (w * .65, w * .5, w * .2), .82, carve=.4)
    for sd in sides:
        for g in sd: t.line(g, (w * .4, w * r.uniform(1.0, 1.4), w * .45), r.uniform(.82, 1.))
    if r.random() < gild: t.gold(skin(sp, [(.08, 0), (.4, 0), (.9, 0)]), (1.8, 1.5, .8))
    return sp


def petal(t, x, y, a, L, W, lobes=3, q=.42, w=2.6, vein=7, lean=0., foot=.1, frill=.05):
    """Ruffled petal: outline of separate little arcs, wash strong at the heart, bare rim."""
    r = t.rng
    j = lambda v: v * (1 + r.normal(0, .045))
    k = foot + (1 - foot) * .58; bulge = [(-.06 * L, 0)] if foot > .3 else []
    left = cr(bulge + [(0, -foot * W), (j(.36) * L, -j(k) * W), (j(.70) * L, -W)])
    right = cr([(j(.70) * L, W), (j(.36) * L, j(k) * W), (0, foot * W)] + bulge)
    rim = cr([left[-1], (j(.92) * L, -j(.66) * W), (L, lean * W), (j(.92) * L, j(.66) * W), right[0]])
    v = np.linspace(0, 1, len(rim)); cuts = np.r_[0, np.sort(np.linspace(0, 1, lobes + 1)[1:-1] + r.normal(0, .035, lobes - 1)), 1]
    seg = np.clip(np.searchsorted(cuts, v, 'right') - 1, 0, lobes - 1); f = (v - cuts[seg]) / (cuts[seg + 1] - cuts[seg])
    rim = rim - normals(rim) * (np.abs(np.sin(np.pi * f)) ** .62 * frill * L * r.uniform(.75, 1.25, lobes)[seg])[:, None]
    pl = lambda p: place(p, x, y, a)
    left, rim, right = pl(left), pl(rim), pl(right)
    poly = np.vstack([left, rim, right])
    t.reserve(poly, .3)
    ca, sa = np.cos(a), np.sin(a)
    def grad(X, Y, d):
        u = ((X - x) * ca + (Y - y) * sa) / L
        return (1.45 - 1.25 * sm(.15, .85, u)) * sm(0, .2 * W, d) * sm(1.02, .72, u) + .10 * sm(0, 2, d)
    t.wash(poly, q, edge=.0, g=grad, inset=1.2, drag=a)
    for i in range(vein):
        f0 = (i + .5) / vein * 2 - 1 + r.normal(0, .05)
        e = r.uniform(.55, .84)
        p = cr([(.10 * L, f0 * max(.16, foot * .8) * W), (.45 * L, f0 * .62 * W), (e * L, f0 * .82 * W)])
        t.line(pl(p), (1.5, 1.2, .4), (q * 1.55, q * 1.3, q * .7), carve=.32, soft=1.4)
    t.line(left, (w * .55, w * .9, w * .7), .82); t.line(right, (w * .6, w * .85, w * .5), .82)
    for i in range(lobes):
        k = np.where(seg == i)[0]
        if len(k) > 4: t.line(rim[max(k[0] - 1, 0):k[-1] + 2], (w * .6, w * r.uniform(1., 1.35), w * .55), r.uniform(.8, .98))


def peony_bloom(t, x, y, R, tilt=0., cup=True):
    """Two or three open rings of ruffled petals around a stamen crown; cup = front petals closing over it."""
    r = t.rng; c, s_ = np.cos(tilt), np.sin(tilt); w = 1.6 + R * .011
    pos = lambda dx, dy: (x + (dx * c - dy * s_) * R, y + (dx * s_ + dy * c) * R)
    def ring(n, L, W, dy, lobes, q, m=1.):
        a0 = r.uniform(0, TAU)
        for i in list(range(0, n, 2)) + list(range(1, n, 2)):
            th = a0 + (i + r.normal(0, .08)) / n * TAU
            l = L * R * r.uniform(.9, 1.08) * (.92 + .08 * np.cos(th) ** 2)
            petal(t, *pos(.06 * np.cos(th), dy + .06 * np.sin(th)), th + tilt, l, W * R * r.uniform(.9, 1.12), lobes + r.integers(-1, 2), q, w * m)
    if R > 150: ring(9, 1., .37, .02, 5, .34)
    ring(8 if R > 150 else 7, .80 if R > 150 else 1., .36 if R > 150 else .45, 0, 4, .42)
    ring(6, .56, .29, -.06, 4, .54, .9)
    hx, hy = pos(0, -.08 if cup else 0)
    n = 15
    core = circle(hx, hy, .20 * R); t.reserve(core, 0); t.wash(core, .62, edge=.1, g=lambda X, Y, d: sm(0, .14 * R, d) + .35)
    for i in range(n):                                                                     # stamens: resist filaments, gilt anthers
        th = (i + r.normal(0, .15)) / n * TAU; d = R * r.uniform(.17, .25)
        px, py = hx + d * np.cos(th), hy + d * np.sin(th)
        t.lift(cr([(hx + .05 * R * np.cos(th), hy + .05 * R * np.sin(th)), (px, py)]), 1.6, .8)
        t.dot(px, py, r.uniform(1.9, 2.7), .95)
        if i % 2: t.gold(np.array([(px - 1, py), (px, py), (px + 1, py)]), 3.6)
    for i in range(3): t.dot(hx + .035 * R * np.cos(i * 2.1), hy + .035 * R * np.sin(i * 2.1), .03 * R, 1.)
    if cup:
        for dx, dy, th, l, W in ((-.23, .20, -1.95, .34, .21), (.23, .20, -1.19, .34, .21), (.0, .29, -1.57, .36, .27)):
            petal(t, *pos(dx, dy), th + tilt + r.normal(0, .06), l * R, W * R, 4, .5, w * .95, vein=6, foot=.62)


# ---------------------------------------------------------------- the sixteen tiles
def spiral(cx, cy, r0, r1, a0, turns, ease=.75, rm=None):
    """From radius r0 in to r1; rm = radius it settles to right after leaving the stem."""
    u = np.linspace(0, 1, max(int(abs(turns) * TAU * (r0 + r1) / 3), 12)); a = a0 + turns * TAU * u; rm = rm or r0
    q = r1 + (rm - r1) * (1 - u) ** ease + (r0 - rm) * np.exp(-7 * u * abs(turns))
    return np.c_[cx + q * np.cos(a), cy + q * np.sin(a)]


def comma(t, x, y, a, L, W, hook=.5, q=.85):
    """Single dab: thin neck on the stem, fat rounded head."""
    t.line(cr(place([(0, 0), (.45 * L, .06 * hook * L), (.80 * L, .28 * hook * L), (L, .62 * hook * L)], x, y, a)), (W * .25, W * .55, W, W * .85), (q * .9, q * .8, q), tremor=.3, rim=.25, carve=.6)


def floret(t, x, y, R, n=6, a=0., q=.5, w=2.2, lobes=2):
    """Small open flower."""
    for i in list(range(0, n, 2)) + list(range(1, n, 2)):
        petal(t, x, y, a + (i + t.rng.normal(0, .08)) / n * TAU, R * t.u(.92, 1.08), R * 2.9 / n * t.u(.9, 1.1), lobes, q, w, vein=2, frill=.07, foot=.2)
    c = circle(x, y, R * .25); t.reserve(c, .5); t.wash(c, .7, edge=.4, carve=.5); t.line(c, w * .9, .9)
    t.gold(circle(x, y, R * .10), R * .14)


def karakusa(t):
    r = t.rng; D = np.array([3 * N, N]); K = 12; n = np.array([-D[1], D[0]]) / np.hypot(*D); A = 76
    P = lambda u: np.outer(u, D) + np.outer(A * np.sin(np.pi * K * u), n)
    vine = t.hand(P(np.linspace(0, 1, 2200)), 5, 160); vine[-1] = vine[0] + D
    curls = []
    for k in range(K):
        sg = 1 if k % 2 == 0 else -1; C0 = D * (k + .5) / K - n * sg * r.uniform(74, 88) + r.normal(0, 4, 2); B = D * (k + 1) / K
        flower = k % 3 != 1; v = B - C0; r0 = np.hypot(*v)
        sp = spiral(*C0, r0 * .93, 46 if flower else 10, np.arctan2(v[1], v[0]) - sg * .12, -sg * (1.4 if flower else 2.0) * r.uniform(.95, 1.05), .7, 101)
        path = cr(np.vstack([P(np.array([(k + .74) / K, (k + .86) / K])), sp[8::14], sp[-1:]]))
        curls.append((path, C0, sg, flower))
    t.line(vine, (6.5, 5, 6.5, 5.5, 7, 5, 6.5), (.85, .7, .9, .75, .85), rim=.35); t.anchor(vine)
    for path, C0, sg, flower in curls: t.line(path, (5, 5, 4, 2.6), (.75, .85, .9)); t.anchor(path)
    for path, C0, sg, flower in curls:
        nr = normals(path); L = len(path); i = int(.13 * L); m = 0
        while i < L - 8:
            rad = np.hypot(*(path[i] - C0)); side = np.sign(((path[i] - C0) * nr[i]).sum()); h = np.arctan2(*(nr[i] * side)[::-1])
            fw = np.arctan2(*np.gradient(path, axis=0)[i][::-1]); turn = np.angle(np.exp(1j * (fw - h)))
            ln = np.clip(rad * .27, 9, 30) * r.uniform(.85, 1.15)
            hx, hy = place([(ln * .9, 0)], *path[i], h + turn * .3)[0]
            if not t.taken[int(hy * S) % M, int(hx * S) % M]: comma(t, *path[i], h + turn * .28, ln, ln * .44, np.sign(turn) * .8, r.uniform(.7, 1.))
            if rad > 60 and m % 2 and not flower or rad > 88 and m % 2: comma(t, *path[i], h + np.pi - turn * .28, ln * .72, ln * .34, -np.sign(turn) * .8, r.uniform(.6, .95))
            i += int(max(ln * .78, 9) / 1.5); m += 1
        if flower: floret(t, *path[-1] * 0 + C0, r.uniform(38, 46), r.integers(5, 8), r.uniform(0, 1))
        else: t.dot(*path[-1], 7, 1.)
    for k in range(K):                                                                     # half-palmettes on the outside of each bend
        u = (k + .5 + r.normal(0, .04)) / K; x, y = P(np.array([u]))[0]; sg = 1 if k % 2 == 0 else -1; a = np.arctan2(*(n * sg)[::-1])
        for da, l in ((-.75, 58), (.75, 58), (0, 74)): leaf(t, x, y, a + da + r.normal(0, .1), l * r.uniform(.9, 1.1), l * .32, PLAIN if da else LOBED, bend=da * .5, q=r.uniform(.5, .8), w=2.2, veins=2, gild=.3)
    t.sprout(lambda x, y, a, g: [comma(t, x - np.cos(a) * g * .8, y - np.sin(a) * g * .8, a + d, g * l, g * .5 * l, h, r.uniform(.7, 1)) for d, l, h in ((-.7, .9, -.7), (.7, .9, .7), (0, 1.3, .3 * r.choice([-1, 1])))], 17, w=2.6)


def lotus_petal(t, x, y, a, L, W, bend=0., q=.6, w=2.6, veins=5, back=0.):
    """Pointed petal, tip loaded with pigment, long veins running into it."""
    r = t.rng; b = bend * L
    sp = place(cr([(0, 0), (.4 * L, b * .3), (.75 * L, b * .8), (L, b * r.uniform(1.1, 1.4))]), x, y, a)
    sh = cr(np.array([(0, .16), (.20, .66), (.48, 1.), (.74, .80), (.90, .36), (1, 0)]) * (L, W), step=2.) / (L, W)
    k1, k2 = r.uniform(.9, 1.1, 2); e1, e2 = skin(sp, sh * (1, k1), W), skin(sp, sh * (1, -k2), W); poly = np.vstack([e1, e2[::-1]])
    t.reserve(poly, 1.2); c, s_ = np.cos(a), np.sin(a)
    t.wash(poly, q, edge=.25, drag=a, g=lambda X, Y, d: .05 + back + 1.2 * sm(.40, 1.05, ((X - x) * c + (Y - y) * s_) / L) + .25 * sm(5, 0, d))
    for v in np.linspace(-.72, .72, veins) + r.normal(0, .04, veins):
        t.line(skin(sp, cr(np.array([(.10, v * .35), (.42, v * .86), (.72, v * .72), (r.uniform(.88, .97), v * .22)]) * (L, W), step=2.) / (L, W), W), (.5, w * .36, w * .5), (.25, .5, .8), carve=.35)
    for e in (e1, e2): t.line(e, (w * .5, w * r.uniform(1, 1.3), w * .6), r.uniform(.85, 1.))


def pod(t, x, y, R, a):
    """Lotus seed pod, a = heading from stem to seed face."""
    r = t.rng; pl = lambda p: place(p, x, y, a + np.pi / 2)
    body = pl(cr([(-R, -.05 * R), (-.90 * R, .42 * R), (-.50 * R, .92 * R), (-.13 * R, 1.22 * R), (.13 * R, 1.22 * R), (.50 * R, .92 * R), (.90 * R, .42 * R), (R, -.05 * R)]))
    t.reserve(body, 1.5); t.wash(body, .55, drag=a, g=lambda X, Y, d: .6 + .8 * sm(.35 * R, 0, d))
    for v in np.linspace(-.7, .7, 6): t.line(pl(cr([(v * R, .22 * R), (v * .85 * R, .55 * R), (v * .30 * R, 1.08 * R)])), (2, 1.6, .5), .85, carve=.5)
    t.line(body, (1.8, 3.4, 2.4, 3.4, 1.8), .95)
    th = np.linspace(0, TAU, 90); face = pl(np.c_[R * 1.03 * np.cos(th), .36 * R * np.sin(th) * (1 + .05 * np.abs(np.sin(4.5 * th)))])
    t.reserve(face, .8); t.wash(face, .22, edge=.8); t.line(face, (2.2, 3.4, 2.2), .92)
    for u, v in [(0, 0)] + [(.62 * np.cos(q), .60 * np.sin(q)) for q in np.arange(7) / 7 * TAU + .2]:
        h = pl(np.array([(u * R, v * .36 * R)]))[0]; e = place(circle(0, 0, .12 * R, ry=.075 * R), *h, a + np.pi / 2)
        t.reserve(e, 1.); t.line(e, 1.6, .9, carve=.8); t.dot(*h, .045 * R, 1.); t.gold(e[:3], 1.) if r.random() < .3 else None


def lotus_bloom(t, x, y, R, tilt=0.):
    """Side view: a fan of tall back petals, the pod and stamens, shorter petals cupping it in front. tilt = lean from upright."""
    r = t.rng; up = tilt - np.pi / 2
    def fan(angles, L, W, q, back=0., dy=0.):
        for d in angles:
            d += r.normal(0, .05); f = 1 - .10 * abs(d); bx, by = place([(dy * R, 0)], x, y, up)[0]
            lotus_petal(t, bx, by, up + d, L * R * f * r.uniform(.95, 1.05), W * R * r.uniform(.94, 1.08), bend=.16 * np.sign(d) * min(abs(d), 1.2), q=q, w=1.5 + R * .011, back=back)
    fan((-1.05, 1.05, -.52, .52, 0), 1., .24, .62, .10)
    fan((-1.62, 1.62, -.80, .80, -.27, .27), .90, .235, .58, .03)
    px, py = place([(.40 * R, 0)], x, y, up)[0]
    for d in np.linspace(-1.25, 1.25, 15):
        e = place(cr([(0, 0), (.16 * R, 0), (.31 * R, .05 * R * np.sign(d))]), px, py, up + d); t.lift(e, 2.2); t.line(e, 1.2, .8, carve=0); t.dot(*e[-1], 2.6, 1.); t.gold(e[-3:], 2.4)
    pod(t, px, py, .15 * R, up)
    fan((-1.95, 1.95), .62, .20, .6, .05); fan((-1.20, 1.20, -.62, .62), .60, .22, .66, dy=-.02); fan((-.28, .30), .52, .22, .7, dy=-.04)


def lotus_leaf(t, x, y, R, a=0.):
    """Floating leaf in perspective, front rim turned over to show the pale underside."""
    r = t.rng; th = np.linspace(0, TAU, 220); p1, p2 = r.uniform(0, TAU, 2); k = 1 + .055 * np.sin(5 * th + p1) + .035 * np.sin(9 * th + p2)
    rim = np.c_[R * k * np.cos(th), R * .62 * k * np.sin(th)]; pl = lambda p: place(p, x, y, a); o = np.array([0, -.10 * R])
    t.reserve(pl(rim), 2.); cx, cy = pl([o])[0]
    t.wash(pl(rim), .74, edge=.35, g=lambda X, Y, d: .55 + .6 * sm(0, .75 * R, np.hypot(X - cx, Y - cy)), mott=.22)
    for i in range(17):
        q = (i + r.normal(0, .12)) / 17 * TAU; e = np.array([np.interp(q % TAU, th, rim[:, 0]), np.interp(q % TAU, th, rim[:, 1])])
        n = np.array([-(e - o)[1], (e - o)[0]]) * .05 * r.choice([-1, 1])
        v = cr([o + (e - o) * .07, o + (e - o) * .5 + n, o + (e - o) * r.uniform(.88, .96)]); t.lift(pl(v), (2.6, 2., 1.)); t.line(pl(v) + .9, (1.4, 1., .4), .9, carve=.5)
        f = v[int(len(v) * .55)]
        for sd in (-1, 1): g = cr([f, o + (e - o) * .76 + n * 2.2 * sd, o + (e - o) * .92 + n * 4 * sd]); t.lift(pl(g), (1.6, .8))
    t.line(pl(circle(*o, .06 * R, ry=.045 * R)), 2.4, 1.)
    t.line(pl(rim), (3, 4.4, 2.6, 4.6, 3, 4, 3), .95)
    s0 = r.uniform(.15, .45); q = np.linspace(s0, s0 + r.uniform(1.7, 2.2), 60); f = (q - q[0]) / (q[-1] - q[0])
    out = np.c_[np.interp(q, th, rim[:, 0]), np.interp(q, th, rim[:, 1])]; inn = out + (o - out) * (np.sin(np.pi * f) ** .7 * r.uniform(.22, .32) * (1 + .18 * np.sin(11 * f + p1)))[:, None]
    fold = pl(np.vstack([out, inn[::-1]])); t.reserve(fold, .8); t.wash(fold, .22, edge=.7, drag=a)
    for i in range(6, 56, 7): t.line(pl(np.array([out[i], (out[i] * .35 + inn[i] * .65)])), (1.8, .5), .75, carve=.4)
    t.line(pl(inn), (1.2, 4, 3, 4, 1.2), .97)


def arrowhead(t, x, y, a, L, q=.7):
    """Sagittaria leaf: long tip, two swept barbs."""
    r = t.rng; e = []
    for sd in (1, -1):
        k = r.uniform(.85, 1.12, 4); b = np.array((-.62 * k[0], .40 * k[1])) * L
        e.append([place(cr(v) * (1, sd), x, y, a) for v in ([(0, .03 * L), (-.20 * L, .10 * L), (-.42 * L, .21 * L * k[2]), b], [b, (-.22 * L, .36 * L * k[3]), (.14 * L, .30 * L * k[3]), (.52 * L, .13 * L), (.95 * L, 0)])])
    poly = np.vstack(e[0] + [v[::-1] for v in e[1][::-1]]); t.reserve(poly, 1.2); t.wash(poly, q, drag=a)
    for f in ([(-.02, 0), (.4, .01), (.85, 0)], [(-.02, .03), (-.25, .17), (-.52, .33)], [(-.02, -.03), (-.25, -.17), (-.52, -.33)]): t.lift(place(cr(np.array(f) * L), x, y, a), (1.9, 1.4, .6))
    for v in e[0] + e[1]: t.line(v, (1.2, 3, 1.2), .95)


def lotus_bud(t, x, y, a, L):
    for d in (-.24, .24, 0): lotus_petal(t, x, y, a + d, L * (1 if d == 0 else .84), L * .24, bend=-d * .7, q=.75, w=2.6, veins=4)


def bez(p0, p1, p2, p3):
    u = np.linspace(0, 1, 60)[:, None]; return resample((1 - u) ** 3 * p0 + 3 * u * (1 - u) ** 2 * p1 + 3 * u * u * (1 - u) * p2 + u ** 3 * p3)


def lotus(t):
    r = t.rng
    leaves = [(560, 190, 138, .25), (90, 590, 118, -.5), (600, 815, 128, 2.9), (985, 900, 88, .8), (330, 660, 70, -.3)]
    blooms = [(250, 370, 182, .18), (820, 610, 172, -.35), (290, 950, 122, .5)]
    pods = [(815, 150, 46, -1.2), (520, 500, 42, -2.0), (930, 310, 34, -1.9), (75, 90, 38, -.9)]
    foot = [(place([(-.05 * R, 0)], x, y, a - np.pi / 2)[0], a + np.pi / 2) for x, y, R, a in blooms] + [(place([(-1.15 * R, 0)], x, y, a)[0], a + np.pi) for x, y, R, a in pods] + [(np.array([x, y]), None) for x, y, *_ in leaves]
    for i, j in ((0, 7), (1, 9), (3, 7), (4, 11), (5, 1), (6, 8), (0, 11), (1, 10), (2, 9), (10, 8)):
        (P, a), (Q, b) = foot[i], foot[j]; Q = Q + np.round((P - Q) / N) * N; h = np.hypot(*(Q - P)) * .42; f = np.arctan2(*(Q - P)[::-1])
        a = f + .8 * r.choice([-1, 1]) if a is None else a; b = f + np.pi + .7 * r.choice([-1, 1]) if b is None else b
        p = bez(P, P + h * np.array([np.cos(a), np.sin(a)]), Q + h * np.array([np.cos(b), np.sin(b)]), Q); w = r.uniform(6.5, 9)
        t.line(p, (w, w * .8, w, w * .75, w), (.6, .5, .65), rim=.7); t.anchor(p); nr = normals(p)
        for k in range(12, len(p) - 8, 15): t.dot(*(p[k] + nr[k] * r.choice([-1, 1]) * w * .62), 1.7, .95, carve=.3)
    for l in leaves: lotus_leaf(t, *l)
    for q in pods: pod(t, *q)
    for b in blooms: lotus_bloom(t, *b)
    def fill(x, y, a, g):
        k = r.random(); fx, fy = x - np.cos(a) * g * .8, y - np.sin(a) * g * .8
        if g > 40 and k < .20:                                                             # half-open flower
            for d in (-.95, .95, -.52, .52, -.18, .20): L = min(g * 1.5, 92); lotus_petal(t, fx, fy, a + d + r.normal(0, .05), L * (1.02 - .22 * abs(d)), L * .23, bend=-.35 * d, q=r.uniform(.6, .85), w=2.2, veins=4)
        elif g > 40 and k < .5: lotus_bud(t, fx, fy, a, min(g * r.uniform(1.3, 1.65), 110))
        elif g > 24 and k < .85: L = min(g * 1.05, 62); t.line(cr([(fx, fy), (x, y)]), 3.2, .8); arrowhead(t, x, y, a + r.normal(0, .2), L, r.uniform(.5, .85))
        else:
            for d, l, h in ((-.6, 1., -.7), (.6, 1., .7), (0, 1.45, .3)): comma(t, fx, fy, a + d, min(g, 34) * l, min(g, 34) * .42, h, r.uniform(.7, 1.))
    t.sprout(fill, 18, foot=.62)


def cloud(t, x, y, a, R, q=.5, heads=4, flip=1):
    """Ming ruyi cloud: ribbons streaming to both sides, small trefoils above and below, the large trefoil last."""
    r = t.rng; pl = lambda p: place(p, x, y, a, R, flip); w = 1.5 + R * .019
    sway = r.uniform(.2, .45)
    ribs = [([(-2.3, .30 + sway), (-1.5, .04), (-.5, .24), (.5, .02), (1.5, .20), (2.3, -.10 - sway)], .20)]
    if heads > 1: ribs = [([(-1.7, .78), (-.9, .42), (0, .52), (.9, .40), (1.9, .74)], .14)] + ribs
    for pts, W in ribs:
        sp = cr(np.array(pts) * (r.uniform(.85, 1.1), 1) + r.normal(0, .03, (len(pts), 2)), step=.02)
        prof = cr([(0, 0), (.16, .34), (.38, .95), (.62, .95), (.84, .34), (1, 0)], step=.02); e1, e2 = skin(sp, prof, W), skin(sp, prof * (1, -1), W)
        e1, e2, sp = pl(e1), pl(e2), pl(sp); poly = np.vstack([e1, e2[::-1]]); t.reserve(poly, 1.5)
        t.wash(poly, q, edge=.5, g=lambda X, Y, d: .25 + 1.0 * sm(.13 * R, 0, d))
        for e in (e1, e2): t.line(e, (w * .5, w * r.uniform(1, 1.3), w * .4), .92)
        n = len(sp); t.line(sp[int(.12 * n):int(.42 * n)], (w * .3, w * .7, w * .3), .75, carve=.5); t.line(sp[int(.6 * n):int(.9 * n)], (w * .3, w * .7, w * .3), .75, carve=.5)
    def head(cx, cy, th, s, asym):
        loc = lambda p, f=1: pl(place(np.array(p) * (f, 1), cx, cy, th, s)); v = max(w * s ** .5, 1.6)
        j = lambda p: np.array(p) + r.normal(0, .018, (len(p), 2)); halves = []
        big = r.choice([-1, 1])
        for f in (1, -1):
            k = 1 + asym * f; z = .16 if f == big else -.14
            top = j([(0, -1.0), (.27, -.96), (.47, -.76), (.46, -.52)]); lob = j([(.46, -.52), (.68, -.62), (.95 * k, -.44), (1.02 * k, -.10), (.80 * k, .17), (.50 * k, .16), (.33 * k - z, -.04 - z * .4), (.40 * k - z, -.25 - z), (.60 * k - z * .3, -.29 - z), (.72 * k, -.14 - z * .4), (.62 * k, -.01), (.53 * k - z * .3, -.07)][:12 if f == big else 9])
            top[0] = (0, -1.0); lob[0] = top[-1]; halves.append((loc(cr(top, step=.03), f), loc(cr(lob, step=.03), f), loc(cr(lob[:6], step=.03), f)))
        poly = np.vstack([halves[0][0], halves[0][2], loc([(0, .10)]), halves[1][2][::-1], halves[1][0][::-1]])
        t.reserve(poly, 1.5); t.wash(poly, q * 1.15, edge=.35, mott=.2, g=lambda X, Y, d: .08 + 1.05 * sm(.36 * R * s, .02 * R * s, d))
        for tp, lb, _ in halves: t.line(tp, (v * .8, v * 1.35, v * .7), .95); t.line(lb, (v * .7, v * 1.5, v * 1.1, v * .9, v * .7), (.95, .9, 1.))
        if R * s > 40:
            t.line(loc(cr(np.array([(-.12, -.83), (.10, -.84), (.27, -.74), (.32, -.56)]), step=.03), -big), (v * .3, v * .9, v * .4), .8, carve=.5)
        t.line(loc(cr(np.array([(-.30, .06), (-.12, .0), (.06, .05)]), step=.03), big), (v * .4, v * .9, v * .4), .8)
    side = [(-1.12, .10, -.30, .56, 0), (1.12, .02, .30, .60, 0), (.50, .58, np.pi - .15, .50, 0), (-.50, .62, np.pi + .2, .40, 0)][:heads - 1] if heads > 1 else []
    for h in side: head(*(np.array(h) + r.normal(0, .03, 5)))
    head(0, 0, 0, 1., r.uniform(-.12, .12))


def clouds(t):
    r = t.rng
    for x, y, a, R, n in ((250, 235, -.14, 122, 5), (770, 420, .16, 108, 5), (285, 700, .12, 100, 4), (800, 880, -.16, 116, 5), (690, 110, .1, 60, 3), (560, 640, -.2, 52, 3)):
        cloud(t, x, y, a, R, r.uniform(.42, .65), n, r.choice([-1, 1]))
    for i in range(90):
        x, y, g, *_ = t.gap(); f = r.choice([-1, 1])
        if g < 12: break
        if g > 21: cloud(t, x, y + g * .15 * f, r.normal(0, .2), min(g * r.uniform(.52, .64), 62), r.uniform(.45, .75), 3 if g > 60 else 1, f)
        else:
            for k, l in ((-.42, .9), (0, 1.5), (.42, 1.1)): l *= min(g, 26); t.line(cr([(x - l, y + k * g), (x - .3 * l, y + (k - .10) * g), (x + .3 * l, y + (k + .10) * g), (x + l, y + k * g)]), (1, 3.6, 1.), r.uniform(.6, .9))


# ---------------------------------------------------------------- ruled patterns
def seigaiha(t):
    r = t.rng; R = N / 10; tone = t.n[90]
    front = [(-R, R / 2), (R, R / 2), (0, R)]
    def seen(cx, cy, q):                                                                   # stretch of the arc not hidden by the three nearer fans
        a = np.linspace(-1.5 * np.pi, .5 * np.pi, 721); p = np.c_[q * np.cos(a), q * np.sin(a)]
        h = np.zeros(len(a), bool)
        for o in front: h |= np.hypot(*(p - o).T) < R - 1
        m = 360; i, k = m, m
        while i > 0 and not h[i - 1]: i -= 1
        while k < 720 and not h[k + 1]: k += 1
        i, k = i - r.integers(-3, 5), k + r.integers(-3, 5); a = a[max(i, 0):min(k, 720) + 1]; q = q * (1 + t.wob(len(a), 60, .012)) if q > 9 else q
        return np.c_[cx + q * np.cos(a), cy + q * np.sin(a)]
    for j in range(20):
        for i in range(5):
            cx, cy = (2 * i + j % 2) * R + r.normal(0, 1.6), j * R / 2 + r.normal(0, 1.2); v = tone[int(cy * S) % M, int(cx * S) % M] * .55 + r.normal(0, .35)
            fr = np.array([1, .80, .615, .44, .27, .11]) + r.normal(0, .012, 6) * (np.arange(6) > 0); arcs = [seen(cx, cy, f * R) for f in fr]
            if v > .75:                                                                    # night fan: dark wash, resist arcs
                t.wash(np.vstack([arcs[0], arcs[4][::-1]]), .78, edge=.3, inset=2.2)
                t.wash(np.vstack([arcs[4], [(cx, cy)]]), .9)
                for k in (1, 2, 3, 4): t.lift(arcs[k], (2.2, 3.4, 2.4))
                if r.random() < .5: t.gold(arcs[2], (.8, 2, .8))
            else:
                q = np.clip(.42 + .22 * v, .14, .7)
                t.wash(np.vstack([arcs[1], arcs[2][::-1]]), q, edge=.5); t.wash(np.vstack([arcs[3], arcs[4][::-1]]), q * 1.35, edge=.4)
                for k in (1, 2, 3, 4): w = (3.4, 2.8, 2.6, 2.2)[k - 1] * r.uniform(.85, 1.2); t.line(arcs[k][::r.choice([-1, 1])], (w, w * 1.2, w * .5), r.uniform(.75, .98))
                t.dot(*arcs[5][len(arcs[5]) // 2], 5, .95)
            w = r.uniform(4.2, 5.6); t.line(arcs[0][::r.choice([-1, 1])], (w * .75, w * 1.1, w * .6), r.uniform(.88, 1.), tremor=.8)
    t.warp(3., 150)


def asanoha(t):
    r = t.rng; nx, ny = 7, 8; a, h = N / nx, N / ny; jit = r.normal(0, 1.6, (ny, nx, 2))
    V = lambda i, j: np.array([(i + .5 * (j % 2)) * a, j * h]) + jit[j % ny, i % nx]
    key = lambda i, j: (i % nx, j % ny); wrap = lambda d: d - np.round(d / N) * N
    stars = {}                                                                             # hemp flowers loaded with wash, never touching each other
    for c in r.permutation(nx * ny):
        i, j = divmod(int(c), ny)
        if len(stars) < 13 and all(np.hypot(*wrap(V(i, j) - V(*o))) > 1.55 * a for o in stars): stars[i, j] = (.88, .62, .40, .74, .28)[len(stars) % 5]
    edges, rays = [], []
    for j in range(ny):
        for i in range(nx):
            o = j % 2; A, B, D, E = (i, j), (i + 1, j), (i + o, j + 1), (i + o - 1, j + 1); edges += [(A, B), (A, D), (A, E)]
            for tri in ((A, B, D), (A, D, E)):
                P3 = [V(*k) for k in tri]; c = sum(P3) / 3 + r.normal(0, 1.2, 2)
                for k in range(3):
                    P, Q = P3[k], P3[(k + 1) % 3]; rays.append((P, c)); st = [stars[key(*v)] for v in (tri[k], tri[(k + 1) % 3]) if key(*v) in stars]
                    q = st[0] * (1.1 if key(*tri[k]) in stars else .62) if st else (.16 if r.random() < .10 else 0)
                    if not q: continue
                    f = resample(np.array([P, Q, c, P]), 3.); m = (P + Q + c) / 3; s0 = P if key(*tri[k]) in stars else Q
                    t.wash(m + (f - m) * .93, q, edge=.45, drag=np.arctan2(*(Q - P)[::-1]), g=lambda X, Y, d, s0=s0: 1.25 - .75 * sm(.1 * a, 1. * a, np.hypot(X - s0[0], Y - s0[1])))
    for P, c in rays: t.line(resample(np.array([P, c])), (3.6, 2.6, 1.8), r.uniform(.75, .95), tremor=1.)
    for A, B in edges: P, Q = V(*A), V(*B); d = (Q - P) * r.normal(0, .012); w = r.uniform(3.6, 4.8); t.line(resample(np.array([P - d, Q + d])), (w, w * .72, w * .95), r.uniform(.82, 1.), tremor=1.1)
    for k, (i, j) in enumerate((i, j) for i in range(nx) for j in range(ny)):
        x, y = V(i, j)
        if (i, j) in stars: t.reserve(circle(x, y, 9), .5); t.line(circle(x, y, 9), 2.4, .95); t.dot(x, y, 3.6, 1.); t.gold(circle(x, y, 5.6), 1.7) if stars[i, j] > .6 else None
        else: t.dot(x, y, r.uniform(4, 5.6), 1.)
    t.warp(3., 160)


def shippo(t):
    r = t.rng; n = 6; s = N / n; tone = t.n[90]
    jit = r.normal(0, 1.5, (n, n, 2)); K = lambda i, j: np.array([(i + .5) * s, (j + .5) * s]) + jit[j % n, i % n]          # knots where four circles meet
    def lens(P, Q, k):
        d = Q - P; nrm = np.array([-d[1], d[0]]); u = np.linspace(-1, 1, 60)[:, None]                                       # quarter arcs of the ideal circle, flattened by k
        return (P + Q) / 2 + d / 2 * u + nrm * (np.sqrt(np.maximum(2 - u ** 2, 0)) - 1) / 2 * k
    for j in range(n):
        for i in range(n):
            x, y = (i + 1) * s + r.normal(0, 1.5), (j + 1) * s + r.normal(0, 1.5); k = r.integers(4)
            if k < 2:
                a0 = np.pi / 4 * (k == 0); L = s * .27
                for q in range(4): petal(t, x, y, a0 + q * np.pi / 2 + r.normal(0, .06), L, L * .52, 2 + (k == 1), .55, 2.4, vein=3, frill=.07, foot=.15)
                if k == 0:
                    for q in range(4): comma(t, x + 5 * np.cos(q * np.pi / 2), y + 5 * np.sin(q * np.pi / 2), q * np.pi / 2, L * .8, 6, .1)
                c = circle(x, y, 7); t.reserve(c, .6); t.line(c, 2.2, .95); t.gold(circle(x, y, 2.4), 3.4)
            elif k == 2: floret(t, x, y, s * .235, 8, r.uniform(0, 1), .5, 2.2, 1)
            else:
                floret(t, x, y, s * .16, 5, r.uniform(0, 1), .6, 2.1, 1)
                for q in range(4): c, d = np.cos(q * np.pi / 2), np.sin(q * np.pi / 2); leaf(t, x + s * .17 * c, y + s * .17 * d, q * np.pi / 2 + r.normal(0, .1), s * .15, s * .055, PLAIN, bend=.1, q=.7, w=1.8, veins=0)
    for j in range(n):
        for i in range(n):
            for P, Q in ((K(i, j), K(i + 1, j)), (K(i, j), K(i, j + 1))):
                m = (P + Q) / 2; v = tone[int(m[1] * S) % M, int(m[0] * S) % M] * .8 + r.normal(0, .25); q = np.clip(.50 + .22 * v, .16, .88); a = np.arctan2(*(Q - P)[::-1])
                e1, e2 = lens(P, Q, 1.), lens(Q, P, 1.); poly = np.vstack([e1, e2]); t.reserve(poly, 1.5)
                inner = np.vstack([lens(P + (Q - P) * .07, Q - (Q - P) * .07, .72), lens(Q - (Q - P) * .07, P + (Q - P) * .07, .72)])
                t.wash(inner, q, edge=.55, drag=a, mott=.2)
                if v > .2: t.lift(resample(P + (Q - P) * np.array([[.16], [.84]])), (1., 3., 1.))
                else: t.line(resample(P + (Q - P) * np.array([[.2], [.8]])), (1., 3., 1.), .85)
                for e in (e1, e2): w = r.uniform(3.4, 4.6); t.line(e[::r.choice([-1, 1])], (w * .8, w * 1.1, w * .7), r.uniform(.82, 1.), tremor=.9)
            t.dot(*K(i, j), 5.5, 1.)
    t.warp(3., 160)


def scales(t):
    r = t.rng; n = 8; w0 = N / n; h = w0 / 2; tone = t.n[90]; U = w0 * .515
    half = cr([(1., -1.05), (1.0, -.30), (.84, .22), (.52, .62), (0, .92)], step=.04); shape = np.vstack([half, (half * (-1, 1))[::-1]]) * U
    pos = np.array([[((i + .5 * (j % 2)) * w0, j * h) for i in range(n)] for j in range(2 * n)]) + r.normal(0, 1.4, (2 * n, n, 2))
    def at_(i, j):
        k, jj = divmod(j, 2 * n); q, ii = divmod(i, n); return pos[jj, ii] + (q * N, k * N)
    for j in range(2 * n):
        for i in range(n):
            x, y = at_(i, j); o = j % 2
            near = [t._mask(shape + at_(*c), 3) for c in ((i + o, j - 1), (i + o - 1, j - 1), (i, j - 2))]                   # rows above lie on top
            for m, win, *_ in near: t.clip[win] = np.minimum(t.clip[win], ~m)
            v = tone[int(y * S) % M, int(x * S) % M] * .7 + r.normal(0, .3); q = np.clip(.36 + .36 * v, .0, .95); P = lambda p: np.asarray(p) + (x, y)
            t.wash(P(shape), q, edge=0, inset=6.5, ragged=1.6, drag=np.pi / 2, mott=.2, g=lambda X, Y, d: 1.3 * sm((.30 + .75 * q) * U, -.45 * U, Y - y + 5 * np.sin(X * .21 + i)))
            e = shape * (.84, .84) + (0, -.02 * U); t.line(P(e[int(len(e) * .22):int(len(e) * .78)][::r.choice([-1, 1])]), (.8, 2.6, 1.), .8, carve=.5)
            k = r.integers(3); cy = .24 * U; dark = q > .70
            put = lambda dx, dy, rad: (t.reserve(circle(x + dx, y + cy + dy, rad + 1.6), 0), t.dot(x + dx, y + cy + dy, rad, .98)) if dark else t.dot(x + dx, y + cy + dy, rad, .95)
            put(0, 0, 5.2)
            for b in np.arange(6) / 6 * TAU + r.uniform(0, 1) if k == 0 else (np.pi / 2, np.pi * 1.16, -np.pi * .16) if k == 1 else (): put(14 * np.cos(b), 13 * np.sin(b), 2.7)
            if k == 2: t.line(P(circle(0, cy, 13)), 2.2, .9) if not dark else t.lift(P(circle(0, cy, 13)), 2.6)
            if r.random() < .12: t.gold(P(circle(0, cy, 13)), 1.8)
            ww = r.uniform(4., 5.4); t.line(P(shape[::r.choice([-1, 1])]), (ww * .6, ww * .9, ww * 1.15, ww * .9, ww * .6), r.uniform(.85, 1.), tremor=.8)
            for m, win, *_ in near: t.clip[win] = 1
    t.warp(3., 150)


def keyfret(t):
    r = t.rng; y = 6.
    def rule(y, w, q=.9):                                                                  # turned on the wheel: the line closes on itself
        v = t.wob(700, 160, 1.4) + t.wob(700, 24, .5); v -= np.linspace(v[0], v[-1], 700); x = np.linspace(0, N + 9, 700) + r.uniform(0, N)
        t.line(np.c_[x, y + v], (w, w * .8, w * 1.1, w * .85, w), r.uniform(q - .08, q), tremor=0)
    def fret(y, H, n, w):
        W = N / n; u = H / 8
        for i in range(n):
            x = i * W; g = W / 8; f = lambda p: resample(np.array([(x + a * g, y + b * u) for a, b in p]), 1.5)
            t.wash(f([(.2, .2), (7.8, .2), (7.8, 7.8), (.2, 7.8), (.2, .2)]), .16, edge=.1, carve=0, ragged=2)
            t.line(f([(0, 7), (0, 1), (6, 1), (6, 5.4), (2.2, 5.4), (2.2, 3.1), (4.2, 3.1)]), w, (.95, .8, .9, 1.), tremor=1.1, rim=.3); t.line(f([(0, 7), (8, 7)]), w, (.85, .95), tremor=1.1, rim=.3)
    def lappets(y, H, n, up=1):
        W = N / n
        for i in range(n):
            x = (i + .5) * W + r.normal(0, 1.5); f = lambda p: np.array([(x + a * W / 2, y + (H * (1 - b) if up == 1 else H * b)) for a, b in p])
            side = [(.95, 0), (.97, .40), (.86, .66), (.48, .84), (.10, .91), (0, 1.)]; half = f(cr(side, step=.02)); oth = f(cr([(-a, b) for a, b in side], step=.02)); poly = np.vstack([half, oth[::-1]])
            t.reserve(poly, 1.); m = np.array([x, y + H * .5]); inn = m + (poly - m) * (.80, .86) + (0, H * .035 * up)
            t.wash(poly, .62, edge=.4, g=lambda X, Y, d: sm(15, 11, d), ragged=1.5, mott=.25)
            for e in (half, oth): t.line(e, (3.2, 4.8, 3.), .95)
            t.line(inn, (2., 2.8, 2.), .85)
            c = f([(0, .30)])[0]; k = i % 2; s_ = H * (.19 if k else .17)
            if k: floret(t, c[0], c[1] - up * H * .10, s_, 6, r.uniform(0, 1), .6, 2., 1)
            else:
                for q in (-.55, .55): leaf(t, c[0], c[1] + up * H * .10, -np.pi / 2 * up + q, s_ * 1.25, s_ * .42, PLAIN, bend=q * .6, q=.7, w=2., veins=2)
                lotus_petal(t, c[0], c[1] + up * H * .10, -np.pi / 2 * up, s_ * 1.75, s_ * .42, q=.75, w=2.2, veins=3)
            for q in (-1, 0, 1): t.dot(x + q * W * .13, y + H * (.86 if up == 1 else .14), 3.4 - abs(q) * .8, .95)
            z = f([(1., .62)])[0]; t.dot(z[0], z[1] - up * H * .08, 5.5, .95); t.dot(z[0], z[1] - up * H * .20, 3.4, .9); t.dot(z[0], z[1] - up * H * .285, 2.2, .9)
    def scroll(y, H, n):
        W = N / n; u = np.linspace(0, 1, 900); Y = y + H / 2; A = H * .40
        t.line(np.c_[u * N, Y - A * np.cos(np.pi * n * u)], (7, 5.5, 7.5, 5.5, 7), (.85, .75, .9), rim=.3)
        for i in range(n):                                                                 # each bend throws a spiral back into its hollow
            f = 1 if i % 2 else -1; cx, cy = i * W, Y - f * H * .11; p0 = np.array([(i + .5) * W, Y]); v = p0 - (cx, cy); sp = spiral(cx, cy, np.hypot(*v), 7, np.arctan2(v[1], v[0]), -f * 1.55, .8, H * .32)
            t.line(sp, (3, 6, 5.4, 6), (.8, .9, 1.), rim=.3); t.dot(*sp[-1], 6.5, 1.); nr = normals(sp)
            for k in range(int(len(sp) * .22), int(len(sp) * .86), 15):
                o = np.sign(((sp[k] - (cx, cy)) * nr[k]).sum()); g = np.gradient(sp, axis=0)[k]; h = np.arctan2(*(nr[k] * o)[::-1]); tn = np.angle(np.exp(1j * (np.arctan2(g[1], g[0]) - h))); l = 17 * (1 - .4 * k / len(sp)) * r.uniform(.85, 1.15)
                if abs(sp[k, 1] + nr[k, 1] * o * l - Y) < H * .47: comma(t, *sp[k], h + tn * .3, l, l * .5, np.sign(tn) * .7, r.uniform(.7, 1.))
    def diaper(y, H, n):
        W = N / n
        for k, dy in enumerate((0, H / 2, H)):
            for i in range(n):
                x = (i + .5 * (k % 2)) * W; d = np.array([(x - W / 2, y + dy), (x, y + dy - H / 2), (x + W / 2, y + dy), (x, y + dy + H / 2)]); c = np.array([x, y + dy]); d[:, 1] = np.clip(d[:, 1], y, y + H)
                e = resample(np.vstack([d, d[:1]]), 3); g = c + (e - c) * (.72, .72 if k == 1 else .72)
                if k == 1: t.wash(g, r.uniform(.4, .8), edge=.4); t.reserve(circle(*c, 8), 0); floret(t, *c, 15, 4, .78, .3, 1.8, 1)
                else: t.dot(x, y + dy + (6 if k == 0 else -6), 4., .95)
        for i in range(n):
            for a, b in ((0, 1), (1, 0)): t.line(resample(np.array([(i * W, y + H * a), ((i + 1) * W, y + H * b)])), (3.4, 2.6, 3.6), .9, tremor=1.2)
    gilt = []
    def dots(y, n, rad):
        for i in range(n):
            x, y_ = (i + .5) * N / n + r.normal(0, 1.2), y + r.normal(0, 1.); t.dot(x, y_, rad * r.uniform(.85, 1.15), r.uniform(.85, 1.))
            if i % 4 == 0: gilt.append((x, y_))
    rule(6, 7); rule(17, 2.4); fret(28, 128, 8, 9.); rule(168, 2.4); rule(178, 6); dots(200, 32, 6.5); rule(222, 5); rule(231, 2.)
    lappets(240, 232, 8); rule(480, 6.5); rule(490, 2.2); scroll(500, 118, 6); rule(628, 2.2); rule(638, 6)
    diaper(646, 96, 12); rule(750, 5.5); rule(760, 2.); lappets(768, 190, 10, -1); rule(972, 2.2)
    dots(990, 40, 4.6); rule(1008, 2.)
    t.G *= 0; [t.gold(circle(*c, 1.5), 2.6) for c in gilt]                                # gilding on the beads only
    t.warp(2.4, 170)


# ---------------------------------------------------------------- pictures
def peony(t):
    r = t.rng
    blooms = [(255, 250, 178, .2, 1), (770, 560, 168, -.6, 1), (300, 770, 122, 2.6, 0), (740, 940, 92, 1.2, 0)]
    for (x0, y0, *_), (x1, y1, *_) in ((blooms[0], blooms[1]), (blooms[1], blooms[2]), (blooms[2], (blooms[0][0], blooms[0][1] + N)), (blooms[1], (blooms[3][0], blooms[3][1])), (blooms[3], (blooms[0][0] + N, blooms[0][1] + N))):
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2; dx, dy = x1 - x0, y1 - y0; b = r.choice([-1, 1]) * .16
        p = cr([(x0, y0), (mx - dy * b - dx * .2, my + dx * b - dy * .2), (mx + dy * b * .4 + dx * .2, my - dx * b * .4 + dy * .2), (x1, y1)])
        t.line(p, (8, 6, 8), .62, rim=.6); t.anchor(p)
    for x, y, R, a, _ in blooms:
        n = 5 + int(R / 30)
        for i in range(n):
            th = a + (i + r.normal(0, .18)) / n * TAU
            leaf(t, x + .66 * R * np.cos(th), y + .66 * R * np.sin(th), th + r.normal(0, .32), r.uniform(.5, .62) * R + 62, r.uniform(40, 54), bend=r.uniform(-.35, .35), q=r.uniform(.55, .85), gild=.2)
    for x, y, R, a, cup in blooms: peony_bloom(t, x, y, R, a, cup)
    def frond(x, y, a, g):
        L = min(g * 1.6, 125); big = L > 62
        leaf(t, x - np.cos(a) * g * .8, y - np.sin(a) * g * .8, a + r.normal(0, .15), L, L * r.uniform(.34, .46), LOBED if big else PLAIN, bend=r.uniform(-.4, .4), q=r.uniform(.45, .85), w=2.4 if big else 1.9, veins=4 if big else 2, gild=.12)
    t.sprout(frond)


def carp(t, sp, flip=1, q=.85):
    """Side view on a bent spine, nose first; flip = side of the back. Local frame: u along the body, v across in body lengths, back negative."""
    r = t.rng; L = np.hypot(*np.diff(sp, axis=0).T).sum(); w = 1.5 + L * .0045
    Z = lambda uv: skin(sp, np.asarray(uv, float) * (1, flip), L); line = lambda uv, *a, **k: t.line(Z(cr(uv, step=.008)), *a, **k)
    back = cr([(0, 0), (.03, -.050), (.10, -.098), (.22, -.142), (.38, -.152), (.55, -.128), (.72, -.090), (.88, -.058), (1, -.050)], step=.008)
    belly = cr([(0, 0), (.02, .035), (.10, .085), (.22, .120), (.38, .126), (.55, .106), (.72, .074), (.88, .048), (1, .044)], step=.008)
    half = lambda u, v: np.where(v < 0, np.interp(u, back[:, 0], -back[:, 1]), np.interp(u, belly[:, 0], belly[:, 1])) * v
    def fin(base, edge, n, k=.5):
        B, E = Z(cr(base, step=.008)), Z(cr(edge, step=.008)); poly = np.vstack([B, E[::-1]]); t.reserve(poly, 1.2)
        c, e = B.mean(0), E.mean(0); t.wash(poly, k, edge=.3, g=lambda X, Y, d: 1.25 - .9 * sm(0, 1, ((X - c[0]) * (e - c)[0] + (Y - c[1]) * (e - c)[1]) / ((e - c) ** 2).sum()))
        for f in np.linspace(.02, .98, n):
            P, Q = B[int(f * (len(B) - 1))], E[int(f * (len(E) - 1))]; m = (P + Q) / 2 + (E[-1] - E[0]) * .05; t.line(cr([P, m, P + (Q - P) * r.uniform(.9, 1.)]), (w * .8, w * .6, w * .25), .85, carve=.45)
        for v, a in ((np.array([B[0], E[0]]), 1.4), (E, .9), (np.array([E[-1], B[-1]]), .8)): t.line(resample(v), (w * a, w * a * .8, w * a * .5), .92)
    fin([(.985, -.046), (1., -.01)], [(1.33, -.175), (1.31, -.12), (1.22, -.055), (1.13, -.005)], 10, .6); fin([(1., -.005), (.985, .042)], [(1.13, 0), (1.20, .05), (1.28, .10), (1.29, .150)], 10, .6)
    fin([(.32, -.145), (.46, -.142), (.64, -.105)], [(.375, -.250), (.45, -.232), (.52, -.182), (.62, -.165), (.72, -.128)], 15, .65)
    fin([(.74, .068), (.83, .052)], [(.825, .150), (.888, .150), (.905, .088)], 8); fin([(.455, .114), (.53, .104)], [(.560, .205), (.625, .212), (.645, .135)], 9)
    poly = Z(np.vstack([back, belly[::-1]])); t.reserve(poly, 1.8)
    rows = np.linspace(-.93, .80, 11)
    for i in range(22, -1, -1):                                                            # scales overlap towards the tail
        for j, v0 in enumerate(rows):
            u = .222 + (i + .5 * (j % 2)) * .0345
            if u > .975: continue
            th = np.linspace(-1.45, 1.45, 11); c = np.c_[u + .029 * np.cos(th), half(u + .012 * np.cos(th), v0 + .118 * np.sin(th))]; root = np.array([(u - .012, half(u, v0))])
            e = Z(c); m = Z(np.vstack([c, root])); t.reserve(m, .4); k = q * sm(.55, -.55, v0 + r.normal(0, .08)) + .05
            if k > .09: g0 = Z(root)[0]; t.wash(m, k, edge=.15, inset=max(1.2, L * .0042), ragged=.5, mott=.1, carve=0, g=lambda X, Y, d, g0=g0: 1.35 - .7 * sm(0, .05 * L, np.hypot(X - g0[0], Y - g0[1])))
            t.line(e, (w * .5, w * .85, w * .5), .55 + .4 * sm(.8, -.6, v0), carve=.5, tremor=.2)
    gill = cr([(.195, -.134), (.238, -.070), (.250, .005), (.225, .075), (.185, .112)], step=.008); head = Z(np.vstack([back[back[:, 0] < .195], gill, belly[belly[:, 0] < .185][::-1]]))
    t.reserve(head, .8); hx, hy = Z([(.12, .05)])[0]; bx, by = Z([(.10, -.10)])[0]
    t.wash(head, q * .9, edge=.3, g=lambda X, Y, d: sm(.95, .10, ((X - bx) * (hx - bx) + (Y - by) * (hy - by)) / ((hx - bx) ** 2 + (hy - by) ** 2)) + .06)
    t.line(Z(gill), (w * .7, w * 1.5, w * .7), .95); line([(.135, -.075), (.168, -.02), (.160, .040), (.118, .070)], (w * .5, w, w * .4), .85, carve=.5)
    for k in range(5): line([(.178 + .008 * k, -.06 + .028 * k), (.212 - .002 * k, -.055 + .028 * k)], (w * .7, w * .3), .6, carve=.3)
    e = Z([(.088, -.040)])[0]; rr = .0215 * L; t.reserve(circle(*e, rr), .8); t.line(circle(*e, rr), w * .9, .95); t.dot(*e, rr * .46, 1.); t.gold(circle(*e, rr * .72), 1.5)
    line([(.0, .004), (.022, .016), (.045, .020)], (w, w * .8, w * .4), .95)
    for k in (0, 1): line([(.030, .030 + .01 * k), (.012 - .02 * k, .075), (.030 - .04 * k, .125 + .02 * k)], (w * .9, w * .7, w * .3), .9)
    fin([(.245, .030), (.262, .082)], [(.400, .060), (.435, .110), (.420, .165), (.350, .190)], 10, .45)
    t.line(Z(back), (w * .7, w * 1.6, w * 1.4, w * 1.1, w), .97); t.line(Z(belly), (w * .7, w * 1.1, w * .9, w * .8), .85)


def ribbon(t, pts, W, q):
    """Water weed: one loaded stroke, a resist midrib."""
    p = t.hand(cr(pts), 1., 26); w = (W * .35, W * .9, W, W * .65, W * .8, .6); h = normals(p) * interp(w, np.linspace(0, 1, len(p)))[:, None] * .5
    t.reserve(np.vstack([p + h, (p - h)[::-1]]), .8); t.line(p, w, (q, q * .8, q, q * .7), rim=.45, tremor=0)
    if W > 9: t.lift(p[8:int(len(p) * .8)], (.8, 1.8, .6), .7)


def koi(t):
    r = t.rng; sw = lambda x, y, a, L, A, ph: place(np.c_[L * (.5 - (u := np.linspace(0, 1, 160))), A * L * np.sin(4.2 * u + ph)], x, y, a)
    def clump(x, y, a, n, L):
        ph = r.uniform(0, TAU); u = np.linspace(0, 1, 40)
        for i in r.permutation(n):
            k = i / (n - 1) - .5; l = L * r.uniform(.6, 1.05) * (1 - .5 * abs(k)); c = k * 1.7 * u ** .7 + .30 * np.sin(ph + r.normal(0, .5) + u * r.uniform(6, 8.5)) * np.minimum(u * 3, 1); h = a + np.gradient(c, u) * .28 + k * 1.1
            ribbon(t, np.cumsum(np.c_[np.cos(h), np.sin(h)] * l / 40, 0) + (x + k * 26 * np.sin(a), y - k * 26 * np.cos(a)), r.uniform(12, 25), r.uniform(.45, .95))
    def rings(x, y, R):                                                                    # where a fish has risen
        for k in np.linspace(.22, 1, 4 + (R > 60)): a = r.uniform(0, TAU); [t.line(t.hand(circle(x, y, R * k, a + b, a + b + r.uniform(1.6, 2.7), R * k * .46), 1.2), (.5, 1.6 + 1.8 * (1 - k), .5), .8 - .3 * k) for b in (0, np.pi)]
        m, win, *_ = t._mask(circle(x, y, R, ry=R * .5), 2); t.taken[win] |= m
    clump(95, 590, -1.2, 8, 330); clump(560, 900, -.5, 9, 350); clump(560, 330, -1.0, 8, 320); clump(985, 1000, -2.4, 7, 270)
    for x, y, a, L, A, ph, f in ((300, 235, .42, 372, .075, .3, -1), (735, 590, 3.0, 356, -.085, .9, 1), (255, 830, -.62, 300, .09, 2.2, -1), (850, 215, 2.05, 215, .09, .5, 1)): carp(t, sw(x, y, a, L, A, ph), f)
    clump(905, 850, -1.5, 5, 230); clump(745, 455, -1.7, 4, 150); rings(480, 440, 96); rings(690, 100, 84)
    for i in range(80):
        x, y, g, *_ = t.gap(); a = r.uniform(0, TAU); k = r.random()
        if g < 15: break
        if g > 26 and k < .32:                                                             # hornwort
            g = min(g * 1.05, 62); p = place(cr([(-g, 0), (-.3 * g, .18 * g), (.4 * g, -.12 * g), (g, .1 * g)]), x, y, a); t.line(p, (3.2, 2.4, 1.4), .85); nr = normals(p); m = 6
            while m < len(p) - 3:
                for sd in (-1, 1): h = np.arctan2(*(nr[m] * sd)[::-1]) - sd * r.uniform(.5, .9); l = (g * .30 * np.sin(np.pi * min(m / len(p) + .15, 1)) + 5) * r.uniform(.7, 1.2); t.line(cr([p[m], p[m] + l * .5 * np.array([np.cos(h), np.sin(h)]), p[m] + l * np.array([np.cos(h + .3 * sd), np.sin(h + .3 * sd)])]), (2.8, 2.2, .5), r.uniform(.6, .95))
                m += r.integers(5, 9)
        elif g > 24 and k < .60:                                                           # floating water clover
            R = min(g * r.uniform(.45, .85), r.uniform(20, 42))
            for q in range(4): leaf(t, x, y, a + q * np.pi / 2 + r.normal(0, .06), R, R * .42, [[(0, .06), (.35, .62), (.72, 1.), (.95, .55), (1, 0)]], bend=0, q=r.uniform(.45, .85), w=2., veins=2)
            t.line(circle(x, y, R * 1.32, a, a + 2.4), (.5, 2., .5), .6); t.line(circle(x, y, R * 1.3, a + 3.4, a + 5.4), (.5, 2., .5), .6)
        elif g > 24 and k < .76: lotus_petal(t, x - np.cos(a) * g * .7, y - np.sin(a) * g * .7, a, min(g * 1.5, 70), min(g * .5, 24), bend=r.uniform(-.3, .3), q=.7, w=2.2, veins=4)
        elif g > 24: rings(x, y, min(g, 58))
        elif k < .6: ripples(t, x, y, g * 1.5, 3, .8)
        else: [t.dot(x + g * .5 * np.cos(k), y + g * .5 * np.sin(k), r.uniform(2.4, 4), .85) for k in a + np.arange(3) * 2.1]


def feather(t, P, Q, W, q, w=1.7, bend=.08):
    """From root P to tip Q, tip dipped in pigment."""
    d = Q - P; L = np.hypot(*d); a = np.arctan2(d[1], d[0]); sp = place(cr([(0, 0), (.5 * L, bend * L), (L, 0)]), *P, a)
    sh = cr(np.array([(0, .45), (.30, .85), (.72, 1.), (.93, .66), (1, 0)]) * (L, W), step=1.5) / (L, W); e1, e2 = skin(sp, sh, W), skin(sp, sh * (1, -1), W)
    poly = np.vstack([e1, e2[::-1]]); t.reserve(poly, .7); t.wash(poly, q, edge=.3, drag=a, g=lambda X, Y, d_: .06 + 1.1 * sm(.35, .95, ((X - P[0]) * np.cos(a) + (Y - P[1]) * np.sin(a)) / L))
    t.line(sp[1:int(len(sp) * .85)], (w * .6, w * .35), .7, carve=.35)
    for e in (e1, e2): t.line(e, (w * .5, w, w * .6), .9, tremor=.3)


def crane(t, x, y, a, R, kl=1., kr=1., neck=0., flip=1):
    """Flying crane seen from above, beak towards +x; R = wing length, kl / kr foreshorten each wing."""
    r = t.rng; pl = lambda p: place(p, x, y, a, R, flip); w = 1.2 + R * .0085
    for dy in (-.028, .036):
        leg = pl(cr([(-.25, dy), (-.62, dy * 1.5), (-1.02, dy * 2.2 + .03)], step=.02)); t.line(leg, (w * 1.5, w * 1.1, w * 1.2), .95)
        for k in (-.4, 0, .4): t.line(resample(pl([(-1.02, dy * 2.2 + .03), (-1.02 - .10 * np.cos(k), dy * 2.2 + .03 + .10 * np.sin(k))])), (w, w * .4), .9)
    for k in (-1, 1, -.5, .5, 0): feather(t, *pl([(-.20, k * .06), (-.50 + .05 * abs(k), k * .13)]), .042 * R, .95, w)
    def wing(sd, k):
        f = lambda p: pl(np.asarray(p) * (1, sd * k)); lead = cr([(.20, -.04), (.33, -.24), (.35, -.50), (.20, -.84), (-.02, -1.08)], step=.01)
        def row(n, l, c0, c1, W, q, u0=0., u1=1.):
            for i in range(n - 1, -1, -1):
                u = u0 + (u1 - u0) * (i + .5) / n; px, py, _ = at(lead, u); h = np.radians(c0 + (c1 - c0) * sm(.30, 1., u)) + r.normal(0, .025); ln = np.interp(u, (0, .3, .6, .85, 1), l) * r.uniform(.95, 1.05)
                feather(t, *f([(px, py), (px + ln * np.cos(h), py + ln * np.sin(h))]), W * R * (.55 + .45 * k), q * r.uniform(.85, 1.1), w, bend=.07 * sd * flip)
        row(17, (.50, .47, .52, .56, .42), -178, -108, .043, .95); row(13, (.30, .29, .29, .27, .20), -176, -112, .040, .34, .02, .92); row(12, (.15, .16, .15, .13, .10), -172, -118, .032, .20, .02, .9)
        e = f(lead); nr = np.gradient(lead, axis=0); nr = np.c_[-nr[:, 1], nr[:, 0]] / np.hypot(*nr.T)[:, None]; th = np.interp(np.linspace(0, 1, len(lead)), (0, .4, 1), (.055, .05, .012))[:, None]
        arm = np.vstack([e, f(lead - nr * th)[::-1]]); t.reserve(arm, .6); t.wash(arm, .22, edge=.4); t.line(e, (w, w * 1.7, w * 1.2, w * .6), .97); t.line(f(lead - nr * th), (w * .5, w * .9, w * .5), .8)
    for sd, k in sorted(((1, kr), (-1, kl)), key=lambda v: v[1]): wing(sd, k)
    body = pl(cr([(.34, -.01), (.20, -.085), (-.04, -.105), (-.24, -.06), (-.36, 0), (-.24, .065), (-.04, .11), (.20, .09)], closed=True, step=.02)); t.reserve(body, 1.); t.wash(body, .20, edge=.4, g=lambda X, Y, d: .3 + sm(.06 * R, 0, d))
    for i in range(9): px, py = -.24 + .055 * i, r.uniform(-.05, .05); t.line(pl(cr([(px + .05, py - .02), (px, py), (px + .05, py + .02)], step=.01)), (w * .3, w * .7, w * .3), .75, carve=.4)
    t.line(body, (w, w * 1.4, w, w * 1.3, w), .93)
    sp = cr([(.24, 0), (.42, -.045 + neck), (.62, .035 + neck * .5), (.84, -.01 + neck)], step=.01); th = np.interp(np.linspace(0, 1, len(sp)), (0, .4, 1), (.072, .036, .024))[:, None]; nr = normals(sp)
    A, B = pl(sp + nr * th), pl(sp - nr * th); poly = np.vstack([A, B[::-1]]); t.reserve(poly, 1.); t.wash(np.vstack([pl(sp - nr * th * .35), A[::-1]]), .85, edge=.2, inset=.5)
    t.line(A, (w * .8, w * 1.1, w), .95); t.line(B, (w * .8, w, w), .9)
    hx, hy = .872, -.012 + neck; hd = pl(place(circle(0, 0, .044, ry=.034), hx, hy)); bk = pl([(hx + .02, hy - .020), (hx + .235, hy + .010), (hx + .02, hy + .024)])
    t.reserve(np.vstack([hd, bk]), .8); t.line(resample(bk), (w * .9, w * .8, w * .9), .97); t.line(resample(pl([(hx + .03, hy + .003), (hx + .20, hy + .009)])), (w * .5, w * .3), .8); t.line(hd, w, .95)
    t.dot(*pl([(hx + .012, hy - .004)])[0], w * .75, 1.); t.gold(pl([(hx - .028, hy - .020), (hx - .004, hy - .026), (hx + .016, hy - .022)]), .030 * R)


def cranes(t):
    r = t.rng
    for x, y, a, R, kl, kr, nk, f in ((265, 260, -.45, 196, 1., .82, .02, 1), (745, 400, 2.55, 176, .78, 1., -.03, 1), (330, 760, .35, 166, .62, 1., .03, -1), (830, 850, -2.2, 158, 1., .70, 0., 1), (600, 60, .95, 104, 1., .8, .02, -1), (560, 590, -1.2, 92, .75, 1., 0., 1)):
        crane(t, x, y, a, R, kl, kr, nk, f)
    for i in range(60):
        x, y, g, *_ = t.gap(); f = r.choice([-1, 1])
        if g < 15: break
        if g > 26: cloud(t, x, y + g * .15 * f, r.normal(0, .25), min(g * .6, 58), r.uniform(.35, .6), 3 if g > 52 else 1, f)
        else:
            for k, l in ((-.42, .9), (0, 1.5), (.42, 1.1)): t.line(cr([(x - l * g, y + k * g), (x - .3 * l * g, y + (k - .10) * g), (x + .3 * l * g, y + (k + .10) * g), (x + l * g, y + k * g)]), (.8, 2.8, .8), r.uniform(.5, .8))


def slab(t, x, y, w, h, lean=0., q=.6, side=1, mist=.45, cun=10, lw=3.4, moss=1.):
    """One rock face standing on (x, y): contour with pressure, wash hugging the shaded side, hemp-fibre strokes, foot dissolving into mist."""
    r = t.rng
    c = np.array([(-.5, 0), (-.45, -.24), (-.35, -.42), (-.29, -.66), (-.15, -.88), (-.02, -1), (.10, -.93), (.17, -.72), (.30, -.54), (.40, -.26), (.5, 0)]) + r.normal(0, .026, (11, 2)); c[[0, -1], 1] = 0
    c[:, 0] = c[:, 0] * side - lean * c[:, 1]; con = t.hand(cr(c[::side] * (w, h) + (x, y)), 1.8, 26); n = len(con)
    t.reserve(con, 1.)
    t.wash(con, q, edge=.25, mott=.2, carve=0, drag=np.pi / 2 + .25 * side, g=lambda X, Y, d: (.10 + 1.1 * sm(.24 * w, 0, d)) * (.75 + .5 * np.tanh(-side * (X - x + lean * (Y - y)) / w * 4)) * sm(y - .04 * h, y - mist * h, Y))
    nr = normals(con); nr *= np.sign(((np.array([x, y - h * .3]) - con[n // 4]) * nr[n // 4]).sum()); tg = np.gradient(con, axis=0); tg /= np.hypot(*tg.T)[:, None]
    for i in range(cun):
        f = (.17 + .28 * r.random()) if i % 2 else (.55 + .28 * r.random()); k = int(f * n); dn = tg[k] * (np.sign(tg[k, 1]) or 1); l = h * r.uniform(.14, .34); p = con[k] + nr[k] * r.uniform(5, .10 * w + 6)
        t.line(cr([p, p + dn * l * .5 + nr[k] * l * .08, p + dn * l + nr[k] * l * .30]), (.8, r.uniform(1.8, 3.2), .5), r.uniform(.4, .75), carve=.4)
    for sx in ((-1, 1) if w > 120 else (side,)):                                           # inner folds, one down each flank
        k = int((.5 + sx * side * r.uniform(.03, .10)) * n); p = con[k]; t.line(cr([p + (0, 4), p + (sx * w * .05, h * .16), p + (sx * w * .03, h * .30), p + (sx * w * .13, h * .52)]), (lw * .5, lw, lw * .7, .4), (.9, .8, .4))
    t.line(con, (.6, lw * .8, lw * 1.35, lw * 1.1, lw * .8, .6), (.1, .8, 1., .95, .8, .1))
    for i in range(int(moss * h / 17)):                                                    # moss dots riding the crest
        k = int(np.clip(r.normal(.48, .17), .12, .88) * n)
        for m in range(r.integers(1, 4)): t.dot(con[k, 0] + r.normal(0, 4), con[k, 1] - 1 + r.normal(0, 3), r.uniform(1.8, 3.3), r.uniform(.8, 1.), carve=.35)
    return con


def pad(t, x, y, R):
    """Pine foliage: fans of needles over a pale wash."""
    r = t.rng; e = circle(x, y - .22 * R, R, ry=R * .42); t.reserve(e, 0); t.wash(e, .42, edge=.1, carve=0, ragged=2)
    for cx in np.linspace(-.62, .62, 3 + (R > 20)):
        for th in np.linspace(-2.95, -.2, 10): l = R * r.uniform(.42, .60); b = np.array([x + cx * R, y]); t.line(resample(np.array([b, b + l * np.array([np.cos(th), np.sin(th)])])), (1.7, 1.4, .5), r.uniform(.75, 1.), tremor=.2, carve=.35)


def pine(t, x, y, H, lean=.1, f=1):
    r = t.rng; pl = lambda p: np.array(p) * (H * f, H) + (x, y); w = max(H * .085, 3)
    tr = cr(pl([(0, 0), (.07 + lean * .3, -.28), (-.05 + lean * .6, -.58), (lean + .05, -.86), (lean, -1.)])); nr = normals(tr); wd = np.interp(np.linspace(0, 1, len(tr)), (0, 1), (w * .6, w * .15))[:, None]
    limbs = [(u, sd, l) for u, sd, l in ((.40, 1, .40), (.52, -1, .42), (.66, 1, .30), (.76, -1, .30), (.88, 1, .20))]; tips = []
    for u, sd, l in limbs: p = np.array(at(tr, u)[:2]); q = cr([p, p + (sd * f * l * H * .5, -.05 * H), p + (sd * f * l * H, .01 * H)]); t.line(q, (w * .42, w * .3, w * .16), .9); tips += [(*q[-1], .17), (*q[len(q) // 2], .12)]
    t.reserve(np.vstack([tr + nr * wd, (tr - nr * wd)[::-1]]), .5); t.line(tr, (w * 1.2, w * .8, w * .6, w * .3), .5, rim=.9)
    for k in range(6, len(tr) - 6, 9): t.line(circle(tr[k, 0] + r.normal(0, w * .15), tr[k, 1], w * .17, 0, 5), 1.2, .8, carve=.3)
    for px, py, R in sorted(tips + [(*tr[-1], .17)], key=lambda v: v[1]): pad(t, px, py, R * H)


def grove(t, x, y, H, n=3):
    """Distant trees: a stroke of trunk, foliage in dabs."""
    r = t.rng
    for i in range(n):
        h = H * r.uniform(.65, 1.); cx = x + (i - (n - 1) / 2) * H * .55 + r.normal(0, 3); t.line(cr([(cx, y), (cx + r.normal(0, 2), y - h * .5), (cx + r.normal(0, 3), y - h * .8)]), (2.4, 1.4, .8), .9, carve=.4)
        for k in range(int(h * .55)): a, d = r.uniform(0, TAU), r.random() ** .5; px, py = cx + d * np.cos(a) * h * .30, y - h * .72 + d * np.sin(a) * h * .32; t.line(np.array([(px - 2.4, py), (px, py - .6), (px + 2.4, py)]), (2, r.uniform(2.6, 4), 2), r.uniform(.35, 1.), carve=.25)


def roof(t, x, y, s):
    pl = lambda p: np.array(p) * s + (x, y); L = cr(pl([(-.30, -.34), (-.40, -.17), (-.56, -.05), (-.76, -.07)])); R = cr(pl([(.76, -.07), (.56, -.05), (.40, -.17), (.30, -.34)])); E = cr(pl([(-.76, -.07), (-.40, .03), (0, .045), (.40, .03), (.76, -.07)]))
    poly = np.vstack([L, E, R]); t.reserve(poly, 1.2); t.wash(poly, .82, edge=.2, drag=np.pi / 2)
    for f in np.linspace(-.86, .86, 11): t.lift(cr(pl([(f * .30, -.32), (f * .42, -.15), (f * .70, -.02 + .03 * (1 - abs(f)))])), 1.3, .75)
    for e, w in ((L, 2.6), (R, 2.6), (E, 3.2)): t.line(e, (w * .7, w, w * .8), 1.)
    t.line(cr(pl([(-.36, -.39), (-.28, -.35), (.28, -.35), (.36, -.39)])), 4.2, 1.)


def pavilion(t, x, y, s, tall=False):
    pl = lambda p: np.array(p, float) * s + (x, y); ln = lambda a, b, w=2.2, q=.92: t.line(resample(pl([a, b])), (w, w * .8, w), q, tremor=.5)
    b = pl([(-.60, 0), (-.56, -.10), (.56, -.10), (.60, 0)]); t.reserve(b, 1.); t.wash(b, .3); [ln(*e, 2.4) for e in (((-.56, -.10), (.56, -.10)), ((-.60, 0), (.60, 0)), ((-.56, -.10), (-.60, 0)), ((.56, -.10), (.60, 0)))]
    m = pl([(-.44, -.10), (-.44, -.50), (.44, -.50), (.44, -.10)]); t.reserve(m, .5); t.wash(m, .42, edge=0, g=lambda X, Y, d: sm(y - .22 * s, y - .5 * s, Y))
    for c in (-.44, -.16, .16, .44): ln((c, -.10), (c, -.50), 2.8)
    ln((-.44, -.24), (-.16, -.24)); ln((.16, -.24), (.44, -.24)); [ln((c, -.24), (c, -.10), 1.3) for c in (-.37, -.30, -.23, .23, .30, .37)]
    roof(t, x, y - .50 * s, s)
    if tall: k = .66; m = np.array([(x - .28 * s, y - .84 * s), (x - .28 * s, y - 1.14 * s), (x + .28 * s, y - 1.14 * s), (x + .28 * s, y - .84 * s)]); t.reserve(m, .5); t.wash(m, .3, edge=0); [t.line(resample(np.array([(x + c * s * k, y - .84 * s), (x + c * s * k, y - 1.12 * s)])), 2.4, .92) for c in (-.40, -.13, .13, .40)]; t.line(resample(np.array([(x - .28 * s, y - .93 * s), (x + .28 * s, y - .93 * s)])), 1.8, .85); roof(t, x, y - 1.10 * s, s * k)


def bridge(t, x, y, s):
    pl = lambda p: np.array(p, float) * s + (x, y); top = cr([(-1.1, .02), (-.6, -.20), (0, -.36), (.6, -.20), (1.1, .02)], step=.02); low = np.vstack([[(1.1, .10)], circle(0, .10, .40, 0, -np.pi, .33), [(-1.1, .10)]]); poly = pl(np.vstack([top, low]))
    t.reserve(poly, 1.2); t.wash(poly, .34, edge=.5)
    for k in range(1, 4): t.line(pl(circle(0, .10, .40 + k * .055, -np.pi * .97, -np.pi * .03, .33 + k * .03)), 1.2, .6, carve=.4)
    t.line(pl(top), (2.6, 4, 2.6), .95); t.line(pl(circle(0, .10, .40, -np.pi, 0, .33)), 3., .95); rail = top - (0, .13); t.line(pl(rail), (1.6, 2.6, 1.6), .9)
    for f in np.linspace(.03, .97, 13): k = int(f * (len(top) - 1)); t.line(resample(pl([top[k], rail[k] - (0, .03)])), 2., .9, carve=.4)


def boat(t, x, y, s, f=1, sail=False):
    pl = lambda p: np.array(p, float) * (s * f, s) + (x, y); hull = pl(np.vstack([cr([(-1, -.16), (-.55, .09), (0, .15), (.60, .08), (1.1, -.22)], step=.02), cr([(1.1, -.22), (.55, -.04), (0, .0), (-.55, -.04), (-1, -.16)], step=.02)]))
    t.reserve(hull, 1.5); t.wash(hull, .6); t.line(hull, (2, 3.4, 2, 1.8, 2), .97)
    if sail:
        e = pl([(-.10, -.10), (-.16, -1.35), (.50, -1.18), (.62, -.16)]); t.reserve(e, 1.); t.wash(e, .30, edge=.5); t.line(resample(np.vstack([e, e[:1]])), 2.2, .92); t.line(resample(pl([(-.13, -.02), (-.18, -1.5)])), 2.6, .95)
        for k in np.linspace(.15, .85, 5): t.line(resample(np.array([e[0] + (e[1] - e[0]) * k, e[3] + (e[2] - e[3]) * k])), 1.3, .75, carve=.3)
    else:
        m = pl(cr([(-.55, -.03), (-.48, -.34), (-.08, -.42), (.26, -.30), (.30, -.01)], step=.02)); t.reserve(m, .8); t.wash(m, .55); [t.line(m[int(k):int(k) + 3] * 0 + np.linspace(m[int(k)], m[-int(k) - 1], 3), 1.2, .6, carve=.3) for k in (len(m) * .2, len(m) * .33)]; t.line(m, 2.4, .95)
        b = pl(cr([(.62, -.05), (.60, -.30), (.70, -.42), (.80, -.30), (.84, -.07)], step=.02)); t.reserve(b, .5); t.wash(b, .8); t.line(b, 2, .95); t.line(pl([(.54, -.45), (.70, -.62), (.86, -.45)]), (2.4, 3.6, 2.4), 1.); t.line(cr(pl([(.76, -.34), (1.2, -.80), (1.45, -.95)])), (2, 1.2), .9)


def ripples(t, x, y, w, n=4, q=.65):
    r = t.rng
    for i in range(n): l = w * r.uniform(.3, .6); cx = x + r.normal(0, w * .22); cy = y + (i - n / 2) * 9 + r.normal(0, 1.5); t.line(cr([(cx - l, cy), (cx - l * .4, cy + r.normal(0, 1.6)), (cx + l * .3, cy + r.normal(0, 1.6)), (cx + l, cy)]), (.5, 2.3, .5), q * r.uniform(.7, 1.1), carve=.4)


def haze(t, x, y, w, h):
    """Mist: the brush simply stops, a few drawn-out lines mark its rim."""
    r = t.rng; e = cr([(x - w, y), (x - w * .6, y - h * .5), (x - w * .1, y - h * .28), (x + w * .4, y - h * .6), (x + w, y), (x + w * .5, y + h * .42), (x - w * .1, y + h * .26), (x - w * .6, y + h * .5)], closed=True); t.reserve(e, 0, soft=9.)
    for k in range(5): l = w * r.uniform(.35, .8); cx, cy = x + r.uniform(-.5, .5) * w, y + r.uniform(-.7, .7) * h; f = r.choice([-1, 1]); t.line(cr([(cx - l * f, cy), (cx - l * .3 * f, cy - 3), (cx + l * .4 * f, cy + 3), (cx + l * .92 * f, cy - 1), (cx + l * f, cy - 7), (cx + l * .92 * f, cy - 9)]), (.4, 1.8, 2.2, 1.4), .55, carve=.4)


def level(t, x, y, w, h, q=.16):
    """Flat pale strokes: open water, evening sky."""
    r = t.rng
    for k in range(int(h / 9)): l = w * r.uniform(.35, .62); cx = x + r.normal(0, w * .16); cy = y + r.uniform(-.5, .5) * h; v = r.uniform(9, 22); t.line(cr([(cx - l, cy), (cx - l * .3, cy + r.normal(0, 2)), (cx + l * .4, cy + r.normal(0, 2)), (cx + l, cy)]), (v * .4, v, v * .8, v * .3), q * r.uniform(.7, 1.25), dry=r.uniform(.05, .4), rim=.35, carve=0, k=.2)


def massif(t, x, y, w, h, side=1, q=.6):
    """Host peak with its guests, far to near; every foot melts before the next crest begins."""
    for dx, dy, sw, sh, ln, k in ((0, 0, .62, 1., .05, 1.), (.33, .03, .46, .70, .10, .85), (-.31, .05, .50, .60, -.08, .9), (.12, .09, .40, .46, .04, 1.05), (-.14, .13, .44, .36, -.05, 1.1), (.40, .15, .36, .26, .08, 1.), (-.46, .17, .36, .20, -.1, 1.)):
        c = slab(t, x + dx * w * side, y + dy * h, sw * w, sh * h, ln * side, q * k, side if t.rng.random() < .75 else -side, cun=10 + int(sh * 22), lw=2.6 + sh * 1.6)
        for u in (.30, .66, .74)[:1 + int(sh * 3)]: p = c[int(u * len(c))]; (pine if t.rng.random() < .5 else grove)(t, p[0], p[1] + 5, t.rng.uniform(26, 40))


def landscape(t):
    r = t.rng
    def far(x, y, w, h, q):                                                                # pale ranges, no contour
        c = cr(np.array([(-.5, 0), (-.36, -.30), (-.24, -.62), (-.12, -.55), (0, -1), (.12, -.66), (.24, -.78), (.38, -.34), (.5, 0)]) * (w, h) + (x, y) + r.normal(0, 3, (9, 2))); t.reserve(c, 0); t.wash(c, q, edge=.3, carve=0, g=lambda X, Y, d: sm(y, y - h * .75, Y), drag=np.pi / 2, ragged=2); t.line(c, (.2, 1.6, 2., 1.6, .2), (.1, .55, .1), carve=.3)
    for v in ((760, 70, 420, 90, .15), (300, 45, 330, 50, .12), (780, 500, 480, 90, .17), (180, 535, 380, 50, .16), (470, 600, 420, 60, .13), (640, 1010, 560, 50, .17), (120, 660, 220, 60, .12)): level(t, *v)
    far(930, 325, 330, 175, .24); far(720, 332, 360, 150, .40); far(560, 340, 220, 90, .26); far(900, 347, 280, 80, .34); far(300, 780, 300, 175, .22); far(420, 812, 260, 105, .30); far(210, 812, 340, 120, .38); far(60, 818, 240, 80, .26)
    c = circle(822, 118, 26); t.reserve(c, 1.); t.gold([(820, 118), (824, 118)], 46, .85, 0); t.line(c, (1.4, 2.6, 1.8), .8)
    massif(t, 235, 420, 400, 335, 1, .78); haze(t, 340, 334, 120, 32); haze(t, 60, 372, 120, 30)
    pavilion(t, 455, 452, 92, True); slab(t, 470, 494, 220, 46, 0, .8, 1, cun=6, lw=3.4); pine(t, 556, 474, 124, .16, 1); grove(t, 350, 482, 50, 4); grove(t, 105, 500, 48, 5)
    slab(t, 640, 640, 150, 34, 0, .75, 1, cun=5); grove(t, 610, 622, 44, 3); pavilion(t, 662, 616, 46); slab(t, 1000, 566, 120, 26, 0, .7, -1, cun=3); grove(t, 1002, 552, 40, 3)
    massif(t, 790, 890, 420, 330, -1, .78); haze(t, 640, 806, 120, 32); haze(t, 985, 842, 115, 30)
    slab(t, 165, 965, 330, 78, .1, .85, 1, cun=14, lw=3.8); slab(t, 60, 985, 230, 54, 0, .85, -1, cun=9, lw=3.6); pine(t, 150, 912, 215, -.12, -1); pine(t, 262, 938, 124, .12, 1); grove(t, 640, 968, 50, 3); grove(t, 935, 985, 46, 4); pavilion(t, 885, 956, 74)
    slab(t, 590, 988, 150, 38, 0, .85, 1, cun=5); bridge(t, 430, 962, 116)
    boat(t, 790, 470, 58, 1); boat(t, 940, 408, 36, 1, True); boat(t, 668, 410, 28, -1, True); boat(t, 320, 1022, 44, -1); boat(t, 400, 596, 40, 1); boat(t, 240, 610, 30, -1, True); boat(t, 860, 545, 24, 1, True)
    for x, y, w, n in ((760, 510, 150, 5), (930, 450, 90, 3), (660, 440, 70, 2), (610, 520, 80, 3), (420, 1012, 110, 4), (250, 545, 130, 4), (60, 560, 90, 3), (720, 1015, 90, 3), (990, 1012, 60, 2), (420, 628, 110, 4), (800, 575, 80, 3), (540, 655, 60, 2)): ripples(t, x, y, w, n, .75)
    for x0, y0, n in ((505, 95, 7), (520, 715, 6)):                                        # wild geese
        for i in range(n): x, y, k = x0 + i * 21 + r.normal(0, 5), y0 - abs(i - 2) * 10 + r.normal(0, 4), r.uniform(7, 11); t.line(cr([(x - k, y - k * .5), (x - k * .3, y - k * .6), (x, y), (x + k * .3, y - k * .6), (x + k, y - k * .45)]), (.8, 2.6, 3., 2.6, .8), .92)


def prunus(t, x, y, R, a, sq=1.):
    """Blossom left bare in the ground: five round petals, thin contour, stamens. sq < 1 turns it away."""
    r = t.rng; pl = lambda p: place(p, x, y, a) if sq == 1 else place(np.asarray(p) * (sq, 1), x, y, a); w = 1.3 + R * .022; pts = []
    for i in range(5):
        th = i * TAU / 5 + r.normal(0, .05); l = R * r.uniform(.94, 1.06); e = cr(np.array([(.10, 0), (.34, -.40), (.68, -.52), (.95, -.26), (.97, .06), (.90, .34), (.62, .52), (.32, .38)]) * l * r.uniform(.94, 1.06, (8, 1)), closed=True); pts.append(pl(place(e, 0, 0, th)))
    for e in pts: t.reserve(e, 2.4)
    for i in (0, 2, 4, 1, 3):
        e = pts[i]; t.reserve(e, .2); t.wash(e, .30, edge=.2, g=lambda X, Y, d: sm(.62 * R, .12 * R, np.hypot(X - x, Y - y))); k = r.integers(len(e)); t.line(np.roll(e, k, 0), (w * .7, w * 1.5, w * .9, w * 1.3, w * .7), r.uniform(.8, .95))
    for i in range(11):
        th = i * TAU / 11 + r.normal(0, .12); d = R * r.uniform(.34, .56); q = pl(cr([(0, 0), (d * .5 * np.cos(th + .1), d * .5 * np.sin(th + .1)), (d * np.cos(th), d * np.sin(th))])); t.line(q, (w * .7, w * .4), .85, carve=.35); t.dot(*q[-1], max(R * .045, 1.7), 1., carve=.4)
        if i % 4 == 0: t.gold(q[-3:], max(R * .07, 2.4))
    t.dot(x, y, R * .085, 1.)


def limb(t, pts, w0, w1, bark=True):
    """Prunus wood left bare in the ground: angular, contour broken by knots."""
    r = t.rng; sp = resample(np.array(pts, float)); k = 13; ker = np.hanning(k + 2)[1:-1]; ker /= ker.sum(); e = np.pad(sp, ((k // 2, k // 2), (0, 0)), 'edge')
    sp = t.hand(np.c_[np.convolve(e[:, 0], ker, 'valid'), np.convolve(e[:, 1], ker, 'valid')], 2., 30); n = len(sp); nr = normals(sp); u = np.linspace(0, 1, n)
    wd = (w0 + (w1 - w0) * u ** .8) * .5 * (1 + t.wob(n, 22, .14)); A, B = sp + nr * wd[:, None], sp - nr * wd[:, None]; poly = np.vstack([A, B[::-1]]); t.reserve(poly, 2.2)
    if w0 > 9: t.wash(np.vstack([sp + nr * wd[:, None] * .1, A[::-1]]), .5, edge=.3, inset=.4, ragged=1.6, g=lambda X, Y, d: .5 + .6 * t.u(.8, 1.))
    for e in (A, B):
        c = np.r_[0, np.sort(r.choice(np.arange(10, max(n - 10, 11)), max(n // 90, 1))), n - 1]
        for a, b in zip(c[:-1], c[1:]):
            if b - a > 6: w = 1.6 + w0 * .07; t.line(e[a:b + 1], (w * .7, w * 1.3, w * .7), r.uniform(.85, 1.), tremor=.9)
    if bark and w0 > 9:
        for i in range(n // 11): k = r.integers(4, n - 5); q = sp[k] + nr[k] * wd[k] * r.uniform(-.6, .7); g = np.gradient(sp, axis=0)[k]; g /= np.hypot(*g); t.line(cr([q - g * 5, q + nr[k] * 1.5, q + g * r.uniform(4, 11)]), (.8, 2.4, .6), r.uniform(.6, .95), carve=.4)
    return sp


def iceplum(t):
    r = t.rng; P = [r.uniform(0, N, 2)]                                                    # blue noise on the torus
    while len(P) < 30: c = r.uniform(0, N, (40, 2)); d = c[:, None] - np.array(P)[None]; d -= np.round(d / N) * N; P.append(c[np.argmax(np.hypot(d[..., 0], d[..., 1]).min(1))])
    vo = Voronoi(np.vstack([np.array(P) + (i * N, j * N) for j in (0, -1, 1) for i in (0, -1, 1)])); cells, cracks = [], []
    for a, b in vo.ridge_vertices:
        if min(a, b) >= 0 and ((m := vo.vertices[[a, b]].mean(0)) >= 0).all() and (m < N).all(): cracks.append((vo.vertices[a], vo.vertices[b], 4.4))
    def split(q, k):                                                                       # ice breaks again and again, each crack stopping on an older one
        n = len(q); e = np.hypot(*(np.roll(q, -1, 0) - q).T); i = int(np.argmax(e)); nx = np.roll(q, -1, 0); area = .5 * abs((q[:, 0] * nx[:, 1] - q[:, 1] * nx[:, 0]).sum())
        if area < 6500 or k > 3: cells.append(q); return
        j = (i + n // 2) % n; A, B = q[i] + (nx[i] - q[i]) * r.uniform(.32, .68), q[j] + (nx[j] - q[j]) * r.uniform(.3, .7); cracks.append((A, B, 3.6 - .6 * k))
        split(np.array([A] + [q[(i + 1 + m) % n] for m in range((j - i) % n)] + [B]), k + 1); split(np.array([B] + [q[(j + 1 + m) % n] for m in range((i - j) % n)] + [A]), k + 1)
    for k in range(len(P)): split(vo.vertices[vo.regions[vo.point_region[k]]], 0)
    for q in cells: q0 = r.uniform(.40, .78); c = q.mean(0); t.wash(resample(np.vstack([q, q[:1]]), 3.), q0, edge=.55, ew=5., inset=1.3, drag=r.uniform(0, np.pi), mott=.24, carve=.12, g=lambda X, Y, d: .80 + .35 * sm(30, 0, d))
    for A, B, w in cracks: m = (A + B) / 2 + r.normal(0, 1.6, 2); t.line(cr([A, m, B]), (w, w * r.uniform(.5, .8), w * .8), r.uniform(.9, 1.05), tremor=.8)
    seats = []
    def twigs(sp, n, l, u0=.12, u1=.95):
        for i in range(n):
            u = u0 + (u1 - u0) * (i + r.uniform(.2, .8)) / n; x, y, h = at(sp, u); d = h + (1 if i % 2 else -1) * r.uniform(.6, 1.05); L = l * r.uniform(.6, 1.1); k = r.uniform(-.25, .25)
            q = limb(t, [(x, y), (x + L * .5 * np.cos(d), y + L * .5 * np.sin(d)), (x + L * np.cos(d + k), y + L * np.sin(d + k))], 8, 3.2, False); seats.extend([q[-1], q[int(len(q) * .45)]])
    for pts, w0, w1 in (([(60, 1010), (215, 842), (250, 660), (420, 500), (455, 330), (610, 180), (640, 40)], 38, 12), ([(1030, 640), (850, 700), (770, 860), (600, 930), (520, 1050)], 32, 9), ([(420, 500), (590, 520), (700, 420), (860, 380), (930, 250), (1040, 170)], 22, 7), ([(215, 842), (90, 760), (30, 600), (-60, 520)], 18, 6), ([(250, 660), (130, 470), (170, 330), (90, 190), (150, 60)], 18, 6), ([(850, 700), (700, 660), (600, 700), (480, 660)], 14, 5)):
        sp = limb(t, pts, w0, w1); twigs(sp, max(int(len(sp) / 58), 2), 92); seats.extend(sp[int(u * (len(sp) - 1))] for u in np.linspace(.05, 1, max(int(len(sp) / 62), 3)))
    placed = []
    for k in r.permutation(len(seats)):
        c = seats[k] + r.normal(0, 9, 2); R = r.choice([34, 42, 50, 60, 72], p=[.24, .25, .24, .17, .10])
        if all(np.hypot(*((c - o) - np.round((c - o) / N) * N)) > .78 * (R + q) for o, q in placed): placed.append((c, R)); prunus(t, *c, R, r.uniform(0, TAU), r.choice([1., 1., .78, .62]))
    for k in range(26):                                                                    # buds
        c = seats[r.integers(len(seats))] + r.normal(0, 26, 2)
        if all(np.hypot(*((c - o) - np.round((c - o) / N) * N)) > q + 14 for o, q in placed):
            placed.append((c, 12)); a, R = r.uniform(0, TAU), r.uniform(9, 13); e = circle(*c, R, ry=R * .86); t.reserve(e, 2.2); t.line(e, (1.2, 2.4, 1.2), .9); t.line(c + (circle(0, 0, R * .55, a - 1.2, a + 1.2)), (1, 2, .8), .8); [t.dot(c[0] - R * np.cos(a + q), c[1] - R * np.sin(a + q), 3., 1.) for q in (-.5, 0, .5)]


def breakers(t):
    """Four seas of swell, one behind the other; from each rise curling breakers, laced with foam, and rocks."""
    r = t.rng; W = 60; X = np.linspace(-W, N + W, 470); core = np.flatnonzero((X >= 0) & (X < N)); shapes = []           # sheets of water overshoot the tile so that none ends on the seam
    sheet = lambda top, h: np.vstack([top, [(N + W, top[-1, 1] + h), (-W, top[0, 1] + h)]]); round_ = lambda b: resample(np.vstack([b[core], b[core] + (N, 0)]))
    O = np.array([(-2.05, 1.15), (-1.45, .74), (-.98, .18), (-.56, -.40), (-.06, -.80), (.50, -.88), (.93, -.56), (.98, -.06), (.66, .25), (.30, .14), (.24, -.14), (.42, -.29)])
    I = np.array([(.35, 1.15), (.12, .72), (-.06, .26), (-.06, -.14), (.14, -.42), (.46, -.55), (.70, -.40), (.74, -.10), (.60, .05), (.44, .01), (.38, -.10), (.44, -.20)])
    def geom(x, y, R, f):
        j = r.normal(0, .022, (12, 2)); j[[0, -2, -1]] = 0; a = r.normal(0, .07); return dict(at=lambda v: cr(place((O * (1 - v) + I * v + j) * (f, 1), x, y, a, R)), pl=lambda p: place(np.asarray(p, float) * (f, 1), x, y, a, R), R=R, f=f)
    def foam(c, a, R, f):                                                                  # one curl of foam, a = outward
        e = circle(*c, R); shapes.append(e); t.reserve(e, 1.); q = c - R * np.array([np.cos(a), np.sin(a)]); t.wash(e, .5, edge=.1, carve=.1, g=lambda X_, Y, d: sm(1.3 * R, .2 * R, np.hypot(X_ - q[0], Y - q[1]))); w = 1.5 + R * .055
        t.line(spiral(*c, R, R * .24, a - f * 2.2, f * 1.2, .6), (w * .5, w * 1.35, w * 1.1, w * .8, w), .95)
    def claw(c, a, R, f):
        pl = lambda p: place(cr(p, step=.05), *c, a, R, f); e, g = pl([(-.05, -.25), (.38, -.40), (.80, -.28), (1.02, .06), (.86, .40)]), pl([(.86, .40), (.80, .12), (.58, -.02), (.30, .04), (-.05, .22)]); w = 1.5 + R * .05
        shapes.append(np.vstack([e, g])); t.reserve(shapes[-1], 1.); t.line(e, (w * .5, w * 1.5, w), .97); t.line(g, (w, w * .9, w * .4), .9)
    def breaker(g):
        L, pl, R, f = g['at'], g['pl'], g['R'], g['f']; w = 1.7 + R * .012; o = L(0)
        hol = pl(cr([(-.02, .9), (-.08, .1), (.05, -.35), (.45, -.55), (.80, -.30), (.70, .16), (.80, .55), (1.04, 1.)], closed=True, step=.03)); t.reserve(hol, 0); t.wash(hol, .62, edge=.15, mott=.25, carve=.2, g=lambda X_, Y, d: .25 + .95 * sm(.55 * R, -.45 * R, Y - pl([(0, 0)])[0, 1]))
        t.line(pl(cr([(.66, .20), (.80, .55), (1.04, 1.)], step=.03)), (w * .6, w * 1.2, w), .9)
        for v in (.2, .42, .64, .86): t.lift(pl(cr([(.02 + v * .5, -.42 + v * .35), (-.02 + v * .55, .1), (.10 + v * .7, .62), (.25 + v * .8, 1.)], step=.03)), (1, 2.6, 2.), .8)
        nr = normals(o); nr *= np.sign(((o[len(o) // 2] - pl([(.3, .3)])[0]) * nr[len(o) // 2]).sum()); n = len(o)
        for k in range(13):                                                                # lace behind the crest
            u = .24 + .52 * (k + r.uniform(.25, .75)) / 13; rad = R * (.08 + .10 * np.sin(np.pi * min((u - .20) / .5, 1) * .8)) * r.uniform(.85, 1.2); m = int(u * n); foam(o[m] + nr[m] * rad * .25, np.arctan2(*nr[m][::-1]), rad, f)
        i = L(1); body = np.vstack([o, i[::-1]]); shapes.extend([hol, body]); t.reserve(body, .6); c = np.r_[0, np.cumsum(r.uniform(.75, 1.3, 11))]; c = .06 + .94 * c / c[-1]
        for k in range(11):
            a, b = L(c[k]), L(c[k + 1])
            if k % 2 == 0: t.wash(np.vstack([a, b[::-1]]), r.uniform(.55, 1.), edge=.35, inset=.5, mott=.2, carve=.1, ragged=.7, g=lambda X_, Y, d: .55 + .6 * sm(1.05 * R, -.3 * R, Y - pl([(0, 0)])[0, 1]))
            m = r.integers(0, 24); t.line(b[m:], (.6, w, w * 1.2, w * .8, w * .4), r.uniform(.75, .95), carve=.5)
        t.line(o, (w * .8, w * 1.6, w * 1.8, w * 1.4, w), .97); t.line(i, (w, w * 1.5, w, w * .6), .95)
        for k in range(9):                                                                 # the lip claws down
            u = .47 + .34 * (k + r.uniform(.2, .8)) / 9; m = int(u * n); tg = o[min(m + 4, n - 1)] - o[m - 4]; h = np.arctan2(tg[1], tg[0]); claw(o[m] - nr[m] * R * .015, h - f * r.uniform(.55, 1.05), R * r.uniform(.20, .34) * (1 - .35 * abs(k - 4) / 4), f)
    def spray(g):
        pl = g['pl']
        for _ in range(22): a = r.uniform(-1.3, 1.1); d = 1.06 + .55 * r.random() ** 1.6; c_ = pl([(.42 + d * .80 * np.cos(a), -.25 + d * .80 * np.sin(a))])[0]; t.dot(*c_, r.uniform(1.8, 5), r.uniform(.8, 1.)) if r.random() < .65 else (t.line(circle(*c_, q := r.uniform(4, 8)), 2., .9), t.gold(circle(*c_, q * .4), q * .5) if r.random() < .5 else 0)
    def swell(y):                                                                          # contours of the sea, each lower one lagging behind
        ph, am = r.uniform(0, TAU, 3), r.uniform(.8, 1.2, 3); fn = lambda d: y + d + (26 * am[0] * np.sin(3 * TAU * X / N + ph[0] + d * .012) + 13 * am[1] * np.sin(5 * TAU * X / N + ph[1] - d * .02) + 6 * am[2] * np.sin(8 * TAU * X / N + ph[2] + d * .03)) * np.exp(-d / 260)
        return lambda d: np.c_[X, fn(d)]
    def sea(c):
        top = c(0); d = 0
        for k in r.permutation(26)[:17]: m = core[int((k + r.uniform(.2, .8)) / 26 * len(core))]; foam(top[m] + (0, 3), -np.pi / 2, r.uniform(7, 17), r.choice([-1, 1]))
        t.reserve(sheet(top + (0, 1), 300), 0)
        k = 0
        while d < 262:
            e = d + r.uniform(9, 15) + d * .035; a, b = c(d), c(e)
            if k % 2 and r.random() < .78: t.wash(np.vstack([a, b[::-1]]), r.uniform(.18, .62), edge=.45, inset=.6, carve=.1, mott=.3, ragged=1.4)
            p = round_(b); i = int(r.integers(0, 300)); stop = i + len(p) // 2
            while i < stop: j = min(i + r.integers(110, 420), stop); w = r.uniform(2., 3.8); t.line(p[i:j], (.6, w, w * .8, w, .5), r.uniform(.6, .95), carve=.5); i = j + r.integers(-6, 9)
            d = e; k += 1
        p = round_(top); i = int(r.integers(0, 300)); t.line(p[i:i + len(p) // 2 + 6], (3.4, 4.6, 3, 4.6, 3.4), .95)
        for q in range(2):                                                                 # eddies
            x, y_ = c(r.uniform(60, 150))[r.choice(core)]; R = r.uniform(26, 42); f = r.choice([-1, 1]); t.reserve(circle(x, y_, R * 1.12), 1.5)
            for a in range(3): t.line(spiral(x, y_, R * 1.08, R * .10, a * TAU / 3 + r.uniform(0, .4), f * 1.25, .9), (1.6, 4.2, 3., 2.2), r.uniform(.75, .95))
    ys = [225, 481, 737, 993]; seas = [swell(y) for y in ys]
    crests = [[geom(x + r.normal(0, 12), y + dy, R * r.uniform(.95, 1.06), f) for x, dy, R, f in v] for y, v in zip(ys, (((190, -92, 138, 1), (640, -70, 104, -1), (905, -88, 130, 1)), ((420, -94, 142, 1), (770, -60, 88, 1), (1010, -84, 122, -1)), ((130, -76, 112, -1), (560, -96, 146, 1), (930, -66, 96, 1)), ((330, -90, 134, 1), (700, -74, 110, -1), (985, -62, 92, 1))))]
    rock = {1: (612, 505, 235, 190), 3: (512, 1015, 215, 165), 2: (752, 755, 160, 130)}
    for j in (1, 2, 3, 0):
        if j == 3:                                                                         # rows 3 and 0 lie behind row 1 across the seam
            t.clip = np.ones_like(t.open)
            for p in front: m, win, *_ = t._mask(p, 4); t.clip[win] *= ~m
        if j in rock:
            x, y, w, h = rock[j]
            for dx, dy, a, b, ln in ((0, 0, .50, 1., .05), (.30, .02, .44, .68, .14), (-.30, .03, .44, .60, -.12), (.10, .05, .46, .40, .02)): slab(t, x + dx * w, y + dy * h, a * w, b * h, ln, .95, r.choice([-1, 1]), .12, 12, 4., .4)
        for g in crests[j]: breaker(g); spray(g)
        if j == 1: front = shapes[:] + [sheet(seas[1](0), 120)]
        sea(seas[j])
    t.clip = t.open; [spray(g) for g in crests[1]]


def bark(t):
    r = t.rng; knots = [(230, 300, 30), (700, 730, 38), (560, 150, 20), (930, 480, 24), (330, 850, 18)]
    def flow(x0, y0, L, amp=9):                                                            # strokes run with the trunk and part around the knots
        y = np.linspace(y0, y0 + L, max(int(L / 4), 8)); x = x0 + amp * np.sin(y / N * TAU + x0 / N * TAU * 2) + t.wob(len(y), 40, 5)
        for kx, ky, R in knots:
            dx = (x0 - kx + N / 2) % N - N / 2; dy = (y - ky + N / 2) % N - N / 2; x = x + (1 if dx > 0 else -1) * R * 1.9 * np.exp(-(dy / (R * 2.7)) ** 2 - (dx / (R * 2.6)) ** 2)
        return np.c_[x, y]
    for i in range(120): w = r.uniform(14, 46); q = r.uniform(.16, .36); t.line(flow(r.uniform(0, N), r.uniform(0, N), r.uniform(220, 780)), (w * .2, w, w * .8, w * .9, w * .15), (q, q * .85, q * .5), dry=r.uniform(.50, .85), bristle=.35, k=.12, rim=0, carve=.10, tremor=1.)
    for i in range(170): w = r.uniform(2., 7.); q = r.uniform(.35, .8); t.line(flow(r.uniform(0, N), r.uniform(0, N), r.uniform(40, 300)), (.4, w, w * .5, w * .9, .4), (q, q * .8), dry=r.uniform(.15, .55), bristle=.3, carve=.7, tremor=1.4)
    for kx, ky, R in knots:
        t.reserve(circle(kx, ky, R * 1.05, ry=R * 1.5), 2, soft=6.)
        for q in (1.42, 1.18, .94, .72, .5): a = r.uniform(0, TAU); w = r.uniform(2.6, 5.); t.line(t.hand(circle(kx, ky, R * q * .82, a, a + r.uniform(4.6, 6.1), R * q * 1.18), 2.5, 16), (.8, w, w * .7, w, .6), r.uniform(.45, .8), dry=.25, bristle=.3, carve=.8)
        t.line(cr([(kx - R * .05, ky - R * .42), (kx + R * .06, ky), (kx - R * .02, ky + R * .45)]), (1, R * .26, R * .12, 1), .8, dry=.2, carve=.9)
    for i in range(60): x, y = flow(r.uniform(0, N), r.uniform(0, N), 6)[0]; w = r.uniform(6, 16); t.line(cr([(x - w, y), (x - w * .3, y + r.normal(0, 1.5)), (x + w * .4, y + r.normal(0, 1.5)), (x + w, y)]), (.6, r.uniform(1.8, 3.2), .6), r.uniform(.3, .65), carve=.5)           # lenticels


# ---------------------------------------------------------------- Delft scatter
def sprig(t, x, y, a, L, kind):
    """Cut flower spray: arching stem, side shoots, blossoms and buds, leaves in pairs."""
    r = t.rng; big = L > 160; b = r.choice([-1, 1]) * r.uniform(.12, .24); sp = place(cr([(-.5, 0), (-.18, b * .6), (.18, b * .5), (.5, -b * .3)], step=.01), x, y, a, L); t.line(sp, (3.6, 2.8, 2.), .88); ends = [(*sp[-1], at(sp, .97)[2], 1.)]
    for i, u in enumerate((.42, .60, .76)):
        px, py, h = at(sp, u); sd = 1 if i % 2 else -1; l = L * r.uniform(.20, .30); q = cr([(px, py), (px + l * .5 * np.cos(h + sd * .5), py + l * .5 * np.sin(h + sd * .5)), (px + l * np.cos(h + sd * .95), py + l * np.sin(h + sd * .95))]); t.line(q, (2.4, 1.8), .85); ends.append((*q[-1], h + sd * .95, r.uniform(.5, .8)))
    for u in np.linspace(.10, .66, 5) if big else (.14, .40):
        px, py, h = at(sp, u)
        for sd in (-1, 1):
            if r.random() < .82: leaf(t, px, py, h + sd * r.uniform(.6, 1.), L * r.uniform(.13, .20) * (1.6 - .6 * big), L * .050 * (1.6 - .6 * big), PLAIN, bend=-sd * .3, q=r.uniform(.5, .85), w=2., veins=0)
    for px, py, h, k in ends:
        R = L * (.165 if big else .20) * k
        if kind == 0: floret(t, px, py, max(R, 11), r.integers(5, 8), r.uniform(0, 1), .55, 2., 1 + (R > 20))
        elif kind == 1:                                                                    # tulip
            for d in (-.20, .20, -.52, .52, 0): lotus_petal(t, px, py, h + d, max(R * 1.8, 22) * (1.04, 1.04, .98, .98, .84)[(-.20, .20, -.52, .52, 0).index(d)], max(R * .42, 6), bend=(-.9 if abs(d) > .3 else -.3) * d, q=.75, w=2., veins=3)
        elif kind == 2:                                                                    # carnation
            for d in np.linspace(-1.1, 1.1, 5)[[0, 4, 1, 3, 2]]: petal(t, px, py, h + d, max(R * 1.35, 18), max(R * .5, 7), 3, .55, 2., vein=2, frill=.10, foot=.12)
            c = place(cr([(-.75, 0), (-.5, -.24), (.02, -.30), (.02, .30), (-.5, .24)], closed=True, step=.05), px, py, h, max(R, 14)); t.reserve(c, .6); t.wash(c, .8); t.line(c, 2, .95)
        else: [t.dot(px + R * .7 * np.cos(q) * v, py + R * .7 * np.sin(q) * v, max(R * .22, 3.4), .92) for v, q in [(0, 0)] + [(1, q) for q in np.arange(6) * TAU / 6 + .3]]
    for d in (-.5, .45): t.line(cr([sp[0], sp[0] - 12 * np.array([np.cos(a + d), np.sin(a + d)]), sp[0] - 22 * np.array([np.cos(a + d * 2.2), np.sin(a + d * 2.2)])]), (2.6, 1.8, .6), .85)


def butterfly(t, x, y, a, R):
    r = t.rng; q = r.uniform(.5, .8)
    for sd in (-1, 1):
        for th, L, W in ((2.25, .86, .36), (1.05, 1.12, .46)):
            petal(t, x, y, a + sd * th, L * R, W * R, 3 if th > 2 else 2, q, 2.1, vein=5, frill=.06, foot=.12)
            for k in (.62, .80): px, py = place([(L * R * k, 0)], x, y, a + sd * (th + (.12 if k < .7 else -.06)))[0]; e = circle(px, py, R * .075); t.reserve(e, 1.); t.line(e, 1.7, .95); t.dot(px, py, R * .03, 1.)
    t.line(cr(place([(-.42, 0), (-.05, .01), (.30, 0)], x, y, a, R)), (R * .04, R * .10, R * .13), .98); [t.line(cr(place([(.28, 0), (.52, .10 * sd), (.74, .30 * sd)], x, y, a, R)), (1.8, 1.2, 2.6), .95) for sd in (-1, 1)]


def fly(t, x, y, a, R):
    """Bee or dragonfly, by whim."""
    r = t.rng; dr = r.random() < .5
    for sd in (-1, 1):
        for th, L in ((1.75, .95), (1.30, 1.1)) if dr else ((2.35, .85),):
            e = place(cr([(0, 0), (.45, -.13), (.88, -.12), (1, .02), (.80, .12), (.40, .08)], closed=True, step=.03), x, y, a + sd * th, L * R); t.reserve(e, .8); t.wash(e, .25, edge=.7); t.line(e, 1.8, .92); t.line(place(cr([(0, 0), (.5, -.02), (.9, 0)]), x, y, a + sd * th, L * R), (1.4, .6), .7)
        if not dr: [t.line(cr(place([(.1 * k, 0), (.1 * k + .12, .30 * sd), (.1 * k - .05, .48 * sd)], x, y, a, R)), (1.6, 1., .8), .9) for k in (-1, 1, 2.4)]
    b = cr(place([(-1.1 if dr else -.62, 0), (-.3, 0), (.28, 0)], x, y, a, R)); t.line(b, (R * .07, R * .09, R * .14) if dr else (R * .10, R * .36, R * .26), .95, rim=.3)
    for k in np.linspace(.1, .62, 6 if dr else 4): px, py, h = at(b, k); t.lift(resample(np.array([(px - R * .2 * np.sin(h), py + R * .2 * np.cos(h)), (px + R * .2 * np.sin(h), py - R * .2 * np.cos(h))])), 1.6)
    t.dot(*place([(.36, 0)], x, y, a, R)[0], R * .11, 1.); [t.line(cr(place([(.40, .02 * sd), (.58, .10 * sd), (.68, .24 * sd)], x, y, a, R)), (1.4, 1.), .9) for sd in (-1, 1)]


def finch(t, x, y, a, R, fly_=True):
    """Tiny bird, beak towards +x."""
    r = t.rng; f = r.choice([-1, 1]); pl = lambda p: place(np.asarray(p, float), x, y, a, R, f); W = lambda h, l, o: [feather(t, pl([o])[0], pl([(o[0] + l * np.cos(q), o[1] + l * np.sin(q))])[0], .085 * R, .85, 1.8) for q in h]
    W(np.linspace(np.pi - .22, np.pi + .22, 3), .78, (-.42, .03))
    if fly_: W(np.linspace(-1.35, -2.35, 6), .82, (.05, -.12))
    b = pl(cr([(.62, -.20), (.42, -.34), (.12, -.24), (-.25, -.12), (-.55, .0), (-.25, .17), (.15, .24), (.46, .10), (.60, -.06)], closed=True, step=.03)); t.reserve(b, 1.); bx, by = pl([(0, .22)])[0]; tx, ty = pl([(0, -.25)])[0]
    t.wash(b, .85, edge=.3, g=lambda X, Y, d: sm(1.15, .2, ((X - tx) * (bx - tx) + (Y - ty) * (by - ty)) / ((bx - tx) ** 2 + (by - ty) ** 2)) + .05); t.line(b, (1.6, 2.8, 2., 2.6, 1.6), .95)
    W(np.linspace(1.9, 2.7, 5) if fly_ else np.linspace(np.pi - .34, np.pi - .02, 4), .70 if fly_ else .62, (.14, .0)); [t.line(cr(pl([(.08 - .13 * k, .10 + .02 * k), (.02 - .13 * k, .15), (-.05 - .13 * k, .13)])), (1, 1.8, .8), .8) for k in range(3)] if not fly_ else None
    t.line(resample(pl([(.60, -.17), (.82, -.12), (.60, -.08)])), 2., 1.); e = pl([(.44, -.19)])[0]; t.reserve(circle(*e, R * .065), 0); t.dot(*e, R * .042, 1.); t.gold(circle(*e, R * .065)[:4], 1.4)
    if not fly_: [t.line(cr(pl([(.02 + k, .22), (.05 + k, .40), (.16 + k, .44)])), (1.8, 1.4, .8), .9) for k in (0, .12)]


def delft(t):
    r = t.rng; k = 0
    for x, y, a, L, kind in ((190, 200, -.9, 262, 0), (720, 160, -2.0, 244, 2), (450, 520, .5, 268, 1), (900, 560, -1.2, 252, 0), (170, 800, -.4, 250, 2), (640, 860, -1.9, 256, 1)): sprig(t, x, y, a, L, kind)
    for i in range(90):
        x, y, g, *_ = t.gap(); a = r.uniform(0, TAU); g = min(g, 70)
        if g < 17: break
        if g > 36:
            k += 1
            if k % 5 == 1: finch(t, x, y, r.normal(0, .4) + r.choice([0, np.pi]), g * .82, r.random() < .7)
            elif k % 5 == 2: butterfly(t, x, y, a, g * .80)
            elif k % 5 == 3: fly(t, x, y, a, g * .74)
            elif k % 5 == 4: sprig(t, x, y, a, g * 1.55, r.choice([0, 1, 3]))
            else: m = r.integers(2, 5); floret(t, x, y, g * .52, r.integers(5, 9), a, r.uniform(.4, .75), 2.1, 2); [leaf(t, x + g * .5 * np.cos(q), y + g * .5 * np.sin(q), q, g * .42, g * .16, PLAIN, bend=.2, q=.75, w=2., veins=2) for q in a + np.arange(m) * TAU / m]
        elif g > 24 and r.random() < .5: [comma(t, x + 2 * np.cos(q), y + 2 * np.sin(q), q, g * .72, g * .36, .5, r.uniform(.7, 1.)) for q in a + np.arange(5) * TAU / 5]
        else: [t.dot(x + g * .42 * np.cos(q), y + g * .42 * np.sin(q), min(g * .17, 4.4), r.uniform(.8, 1.)) for q in a + np.arange(4) * np.pi / 2]


TILES = [(f.__name__, f) for f in (karakusa, seigaiha, peony, lotus, clouds, landscape, koi, cranes, iceplum, keyfret, asanoha, shippo, breakers, bark, delft, scales)]


# ---------------------------------------------------------------- export
class Config(ct.Structure):
    _fields_ = [(k, ct.c_float if k in ('quality', 'target_psnr') else ct.c_int) for k in (
        'lossless quality method hint target_size target_psnr segments sns filter sharpness filter_type autofilter alpha_compression alpha_filtering '
        'alpha_quality npass show preprocessing partitions partition_limit jpeg_size threads low_memory near_lossless exact palette sharp_yuv qmin qmax').split()]


class Picture(ct.Structure):
    _fields_ = [('argb', ct.c_int), ('csp', ct.c_int), ('w', ct.c_int), ('h', ct.c_int), ('y', ct.c_void_p), ('u', ct.c_void_p), ('v', ct.c_void_p), ('stride', ct.c_int),
                ('_rgb', ct.c_byte * 52), ('writer', ct.c_void_p), ('_rest', ct.c_byte * 152)]


def webp(im, quality):
    """Pillow has no sharp-YUV switch, and plain 4:2:0 smears three unrelated channels into each other: call its own libwebp.
    shortcut: Linux Pillow wheel only, use `cwebp -sharp_yuv` elsewhere."""
    lib = ct.CDLL(str(next((Path(PIL.__file__).parents[1] / 'pillow.libs').glob('libwebp-*.so*')))); abi, foot = 0x0210, 4
    c, p, out = Config(), Picture(), bytearray(); init = lib.WebPConfigInitInternal; init.argtypes = [ct.c_void_p, ct.c_int, ct.c_float, ct.c_int]
    assert ct.sizeof(p) == 256 and init(ct.byref(c), 0, quality, abi) and lib.WebPPictureInitInternal(ct.byref(p), abi)
    c.method, c.sns, c.segments = 6, 0, 1                                                  # no noise shaping: flat washes must not turn to blocks
    write = ct.CFUNCTYPE(ct.c_int, ct.c_void_p, ct.c_size_t, ct.c_void_p)(lambda d, n, _: out.extend(ct.string_at(d, n)) or 1)
    p.argb, p.w, p.h, p.writer = 1, im.shape[1], im.shape[0], ct.cast(write, ct.c_void_p)
    im = np.minimum(im + foot * 1.164 * np.minimum(im / 12, 1) + .5, 255).astype(np.uint8)
    ok = lib.WebPPictureImportRGB(ct.byref(p), im.tobytes(), p.w * 3) and lib.WebPPictureSharpARGBToYUVA(ct.byref(p))
    y = np.ctypeslib.as_array(ct.cast(p.y, ct.POINTER(ct.c_uint8)), (p.h, p.stride)); y[:] = np.maximum(y, foot) - foot    # bare porcelain sits below black: ringing around the strokes is clipped away
    ok = ok and lib.WebPEncode(ct.byref(c), ct.byref(p)); lib.WebPPictureFree(ct.byref(p)); assert ok
    return bytes(out)


def check(data):
    """Decoded tile: right size, painted but not flooded, and the wrap is no rougher than any other pair of neighbours."""
    im = np.asarray(Image.open(io.BytesIO(data)).convert('RGB')).astype(int); assert im.shape == (N, N, 3) and len(data) < 260_000
    assert .2 < (im[..., 0] > 20).mean() < .95
    for ax in (0, 1): step = np.abs(im - np.roll(im, 1, ax)).mean((1 - ax, 2)); assert step[0] < 1.6 * np.percentile(step, 95), (ax, step[0], np.percentile(step, 95))


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for i, (name, draw) in enumerate(TILES):
        if sys.argv[1:] and name not in sys.argv[1:]: continue
        t = Tile(1000 + i); draw(t); im = t.fire(); q = 88
        while len(data := webp(im, q)) > 160_000 and q > 76: q -= 3
        check(data); (OUT / f'{i:02}-{name}.webp').write_bytes(data)
        print(f'{i:02}-{name}  q{q}  {len(data) / 1000:.0f} KB  cover {(im[..., 0] > 50).mean():.2f}  mean {im[..., 0].mean() / 255:.2f}', flush=True)

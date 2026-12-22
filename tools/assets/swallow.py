"""Porcelain barn swallow: body (SDF), blades (feathers), legs, eyes, rig sidecar, flock LOD.   python tools/assets/swallow.py [outdir]

Sculpted in millimetres, written in metres. Body frame: x left, y dorsal, z towards the head, origin in the middle of the trunk.
The bird is modelled perched: body frame pitched up by PITCH, head level.
"""
import json, os, subprocess, sys
import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.ndimage import gaussian_filter, map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..'))
from sdfmesh import mesh_sdf, gradient

PITCH = np.radians(35); c_, s_ = np.cos(PITCH), np.sin(PITCH)
RB = np.array([[1, 0, 0], [0, c_, s_], [0, -s_, c_]]); CB = np.array([0, 30., -4])  # body frame -> rest space


def world(b): return np.asarray(b, float) @ RB.T + CB
def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * t
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)


# ---------------------------------------------------------------- trunk: spheres swept along a spine that ends in the beak
#                  y     z     r      (body frame)
SPINE = np.array([[.3, -47, 2.4], [.2, -38, 4.9], [0, -27, 8.4], [-.4, -15, 11.3], [-.7, -3, 13.1], [-.3, 8, 13.7], [1.2, 17, 13.0], [3.7, 25, 11.5], [6.2, 32.3, 8.3], [2.4, 37.2, 5.0], [-1.8, 40.2, 2.2]])
_w = world(np.c_[np.zeros(len(SPINE)), SPINE[:, :2]]); KNOT = np.r_[0, np.cumsum(np.linalg.norm(np.diff(_w, axis=0), axis=1))]; KNOT /= KNOT[-1]
SP = CubicSpline(KNOT, np.c_[_w[:, 1:], SPINE[:, 2]])  # t -> y, z, r in rest space
TS = np.linspace(0, 1, 57)
HEAD = np.array([0, *SP(KNOT[8])[:2]])
at_z = lambda z: float(np.interp(z, SPINE[:, 1], KNOT))  # body-frame station -> t
_f = np.linspace(0, 1, 2001); _d = SP(_f, 1); FLOW = np.r_[0, np.cumsum(np.hypot(_d[:, 0], _d[:, 1])[1:] / SP(_f)[1:, 2] / 2000)]  # conformal length: scales grow with the girth


def sweep(p):
    """distance to the trunk, spine parameter t, angle around it (0 = back, pi = belly)"""
    s = SP(TS); D = np.sqrt((p[:, :1] / 1.03) ** 2 + (p[:, 1:2] - s[:, 0]) ** 2 + (p[:, 2:] - s[:, 1]) ** 2) - s[:, 2]
    i = np.clip(D.argmin(1), 1, len(TS) - 2); r = np.arange(len(p)); a, b, c = D[r, i - 1], D[r, i], D[r, i + 1]
    t = np.clip(TS[i] + .5 * (a - c) / np.maximum(a - 2 * b + c, 1e-9) * (TS[1] - TS[0]), 0, 1); q = SP(t); g = SP(t, 1); g = g / np.hypot(g[:, 0], g[:, 1])[:, None]
    y, z = p[:, 1] - q[:, 0], p[:, 2] - q[:, 1]
    return np.sqrt((p[:, 0] / 1.03) ** 2 + y * y + z * z) - q[:, 2], t, np.arctan2(p[:, 0], y * g[:, 1] - z * g[:, 0])


# ---------------------------------------------------------------- imbricated scales on the lattice (flow, angle), front rows on top
AROUND = 18
def lattice(t, th): return (FLOW[-1] - np.interp(t, _f, FLOW)) * AROUND / (2 * np.pi) * 1.12, th * AROUND / (2 * np.pi)


def scales(R, K):
    """row, column, position from the hidden base (0) to the tip (1), offset across (-.5 .. .5), distance inside the edge"""
    def one(j): u = R - j; k = K + .5 * (j % 2); c = k - np.round(k); L = 1.6 - .6 * (2 * c) ** 2; return j, np.round(k), u / L, c, L - u
    a, b = one(np.floor(R) - 1), one(np.floor(R)); return [np.where(a[4] > 0, x, y) for x, y in zip(a, b)]


def _tile(n=128):
    R, K = np.meshgrid(np.arange(2 * n) / n, np.arange(n) / n, indexing='ij'); _, _, u, c, _ = scales(R, K)
    return gaussian_filter(u ** 1.4 * (1 - .3 * (2 * c) ** 2), n * .07, mode='wrap')
TILE = _tile()
def scallops(R, K): return map_coordinates(TILE, [(R % 2) * 128, (K % 1) * 128], order=1, mode='grid-wrap')


def tract(t, a):
    """where the scales are carved: mantle and breast, fading into plain glaze. a: angle from the back"""
    z = at_z; back = ss(1.25, .75, a) * ss(z(-22), z(-8), t) * ss(z(29), z(18), t); front = ss(1.9, 2.3, a) * ss(z(-16), z(0), t) * ss(z(27), z(20), t)
    return np.where(a < 1.6, back, front)


# ---------------------------------------------------------------- body
EYE_R = 3.0; EYE_DIR = unit(np.array([.92, .19, .40])); EYE = HEAD + [6.95, 1.4, 5.45]; LID, ORBIT = 2.62, 4.3  # radius of the opening; the lid is modelled by hand inside ORBIT
BEAK = PchipInterpolator([2, 7, 10, 13, 16, 18, 19.2], [[6.4, .6, -5.2], [5.8, .5, -4.9], [4.6, .3, -4.6], [3.3, -.25, -4.25], [2.0, -1.15, -3.75], [1.05, -2.1, -3.35], [.5, -2.75, -3.15]])  # head frame z -> half width, top, bottom
MOUTH = CubicSpline([4.2, 8, 12, 16, 19.4], [-3.9, -2.75, -2.4, -2.5, -2.95])  # z -> height of the gape line


def near(q, P):
    m = np.full(len(q), 1e9); P = np.asarray(P, float)
    for a, b in zip(P[:-1], P[1:]): u = b - a; s = np.clip((q - a) @ u / (u @ u), 0, 1); m = np.minimum(m, np.linalg.norm(q - a - s[:, None] * u, axis=1))
    return m


def eye_axis(p): e = np.c_[np.abs(p[:, 0]), p[:, 1:]] - EYE; along = e @ EYE_DIR; return e, along, np.sqrt(np.maximum((e * e).sum(1) - along ** 2, 0))


def ellipsoid(q, r): k = np.linalg.norm(q / r, axis=1); return k * (k - 1) / np.maximum(np.linalg.norm(q / np.square(r), axis=1), 1e-9)


def head(p): return np.c_[np.abs(p[:, 0]), p[:, 1:] - HEAD[1:]]
def above_gape(h): return h[:, 1] - MOUTH(np.clip(h[:, 2], 3, 19.4))


def plumage(p, h, d):
    """trunk + skull + thighs, without the beak"""
    d = smin(d, ellipsoid(h - [0, .1, .2], np.array([9.0, 8.0, 11.2])), 6)              # skull: long, flat crown
    d = smin(d, ellipsoid(h - [0, -1.4, 6.2], np.array([6.6, 4.6, 7.2])), 4)            # face runs down into the beak
    d = smin(d, ellipsoid(h - [3.4, -3.2, 3.6], np.array([4.8, 3.6, 5.8])), 4)          # cheek behind the wide gape
    d = smin(d, ellipsoid(h - [0, -7.5, 1.0], np.array([6.0, 5.0, 8.0])), 5)            # full throat
    b = np.c_[h[:, 0], (p[:, 1:] - CB[1:]) @ RB[1:, 1:]]; d = smin(d, ellipsoid(b - [5.8, -10.6, -3.0], np.array([3.2, 3.9, 6.])), 4)  # thigh
    return smin(d, ellipsoid(b - [0, .2, -41], np.array([5.4, 2.7, 9.5])), 4)           # tail coverts hold the rectrices


def beak(h):
    z = np.clip(h[:, 2], 2, 19.2); w, top, bot = BEAK(z).T; hh = np.maximum((top - bot) / 2, .3)
    return (np.sqrt((h[:, 0] / w) ** 2 + ((h[:, 1] - (top + bot) / 2) / hh) ** 2 + ((h[:, 2] - z) / .5) ** 2) - 1) * np.minimum(w, hh) * .9


LORES = [(7.7, .3, 7.8), (6.2, -.4, 9.6), (4.6, -.5, 10.6)]


def body_sdf(p):
    p = np.asarray(p, float); d, t, th = sweep(p); a = np.abs(th); h = head(p); my = above_gape(h)
    d = smin(plumage(p, h, d), beak(h), .9)
    d = d + .34 * ss(.26, -.26, my) * np.exp(np.minimum(my, 0) / 1.3) * ss(4.0, 5.6, h[:, 2])                 # the upper lip overhangs: gape line
    d = d + .38 * np.exp(-(near(h, LORES) / .75) ** 2)          # lores
    d = d - .42 * np.exp(-(near(h, [(5.0, 2.0, 10.2), (7.0, 4.3, 7.6), (8.0, 4.9, 4.4), (8.6, 4.2, .6)]) / 1.05) ** 2)   # brow
    d = d + .30 * np.exp(-(near(h, [(7.4, -3.4, 5.6), (8.4, -3.9, 2.6), (9.0, -2.9, -.6), (9.2, -.6, -2.9)]) / .8) ** 2)  # ear coverts
    d = d + 1.1 * ss(.7, 1.1, a) * ss(2.3, 1.85, a) * ss(at_z(-32), at_z(-20), t) * ss(at_z(22), at_z(13), t)  # the closed wing lies in a shallow bed
    return d - .5 * tract(t, a) * scallops(*lattice(t, th))


# ---------------------------------------------------------------- what the painter sees: regions, used both to paint and to align the mesh
def brow_line(h): return h[:, 2] + .45 * h[:, 1] - .10 * h[:, 0] ** 2 - 7.9                                                                  # > 0: russet forehead
def cheek_line(h): return h[:, 1] - np.where(h[:, 2] > 4.2, MOUTH(np.clip(h[:, 2], 4.2, 19.4)), -3.9 - .95 * (4.2 - h[:, 2]))               # < 0: throat; runs down from the corner of the gape


def regions(p):
    """0 white, 1 cobalt, 2 throat, 3 forehead, 4 beak; whether the point lies among carved scales, and on which one"""
    d, t, th = sweep(p); h = head(p); j, k, u, c, _ = scales(*lattice(t, th)); carved = tract(t, np.abs(th)) > .12
    tc = np.interp(FLOW[-1] - (j + .95) * 2 * np.pi / (AROUND * 1.12), FLOW, _f); ac = (k - .5 * (j % 2)) * 2 * np.pi / AROUND; q, g = SP(tc), SP(tc, 1); g = g / np.hypot(g[:, 0], g[:, 1])[:, None]
    m = np.stack([q[:, 2] * np.sin(ac), q[:, 0] + q[:, 2] * np.cos(ac) * g[:, 1], q[:, 1] - q[:, 2] * np.cos(ac) * g[:, 0]], 1)
    x = head(np.where(carved[:, None], m, p)); a = np.abs(np.where(carved, ac, th)); z = np.interp(np.where(carved, tc, t), KNOT, SPINE[:, 1])  # a carved feather is painted as a whole
    back = a < np.interp(z, [-47, -30, 0, 9, 14], [1.75, 1.5, 1.4, 1.5, 1.95])                                                                # lower edge of the blue back
    reg = np.where(z > 19, np.where(cheek_line(x) < 0, 2, 1), np.where(back | (z > 11), 1, 0))
    reg = np.where((brow_line(h) > 0) & (above_gape(h) > 1.7), 3, reg)
    return np.where((beak(h) < plumage(p, h, d)) & (h[:, 2] > 5), 4, reg), carved, j, k, u, c, t, th


def edges(F): return np.unique(np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1), axis=0, return_inverse=True)


def divide(F, x):
    """split triangles whose edges (01, 12, 20) received the new vertices x (-1: none)"""
    k = (x >= 0).sum(1); out = [F[k == 0]]
    for n in (1, 2, 3):
        G, y = F[k == n], x[k == n]; r = (y < 0).argmax(1) if n == 2 else (y >= 0).argmax(1); i = np.arange(len(G)); g = lambda A, d: A[i, (r + d) % 3]
        if n == 1: out += [np.c_[g(G, 0), g(y, 0), g(G, 2)], np.c_[g(y, 0), g(G, 1), g(G, 2)]]
        elif n == 2: out += [np.c_[g(G, 2), g(y, 2), g(y, 1)], np.c_[g(y, 1), g(y, 2), g(G, 0)], np.c_[g(y, 1), g(G, 0), g(G, 1)]]
        else: out += [np.c_[G[:, 0], y[:, 0], y[:, 2]], np.c_[y[:, 0], G[:, 1], y[:, 1]], np.c_[y[:, 2], y[:, 1], G[:, 2]], y]
    return np.concatenate(out)


def refine(V, F, size):
    """halve every edge longer than size(point)"""
    e, tri = edges(F); a, b = V[e[:, 0]], V[e[:, 1]]; m = np.linalg.norm(a - b, axis=1) > size((a + b) / 2)
    new = np.full(len(e), -1); new[m] = len(V) + np.arange(m.sum()); return np.concatenate([V, (a[m] + b[m]) / 2]), divide(F, new[tri.reshape(3, -1).T])


def cut(V, F, fixed, line, inside):
    """insert the line f = 0 as mesh edges; free vertices already close to it slide onto it instead. The vertices of the line become fixed."""
    V = V.copy(); f = line(V); f[np.abs(f) < 1e-6] = 0; w = inside(V); e, tri = edges(F); a, b = e.T
    cross = lambda: (f[a] * f[b] < 0) & w[a] & w[b]
    m = cross(); t = f[a[m]] / (f[a[m]] - f[b[m]]); v = np.where(t < .5, a[m], b[m]); X = V[a[m]] + (V[b[m]] - V[a[m]]) * t[:, None]; q = np.minimum(t, 1 - t); o = np.lexsort((q, v)); o = o[(q[o] < .3) & ~fixed[v[o]]]
    v, first = np.unique(v[o], return_index=True); V[v] = X[o][first]; f[v] = 0
    m = cross(); t = (f[a[m]] / (f[a[m]] - f[b[m]]))[:, None]; new = np.full(len(e), -1); new[m] = len(V) + np.arange(m.sum())
    fixed = np.r_[fixed, np.ones(m.sum(), bool)]; fixed[np.flatnonzero((f == 0) & w)] = True; return np.concatenate([V, V[a[m]] * (1 - t) + V[b[m]] * t]), divide(F, new[tri.reshape(3, -1).T]), fixed


def relax(V, F, fixed, it):
    e = edges(F)[0]; deg = np.bincount(e.ravel(), minlength=len(V))[:, None]
    for _ in range(it):
        D = np.zeros_like(V); np.add.at(D, e[:, 0], V[e[:, 1]]); np.add.at(D, e[:, 1], V[e[:, 0]]); d = D / deg - V; g = unit(gradient(body_sdf, V, .15)); V = V + .5 * (d - g * (d * g).sum(1, keepdims=True)) * ~fixed[:, None]
        g = gradient(body_sdf, V, .05); V = V - g * np.clip(body_sdf(V) / np.maximum((g * g).sum(1), .2), -.2, .2)[:, None]
    return V


def flipped(V, F): n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); return (unit(n) * unit(gradient(body_sdf, V[F].mean(1), .15))).sum(1) < .2


def align(V, F):
    """crisp lines need mesh edges under them: cut the drawn lines into the mesh, then slide vertices onto the borders of painted feathers"""
    fine = lambda p: np.where(head(p)[:, 2] > 4, .62 + np.maximum(np.abs(above_gape(head(p))) - .6, 0), 9)
    V, F = refine(V, F, fine); V = relax(V, F, np.zeros(len(V), bool), 6)
    gape, brow, cheek = (lambda p: above_gape(head(p))), (lambda p: brow_line(head(p))), (lambda p: cheek_line(head(p))); fixed = np.zeros(len(V), bool); at = lambda p: head(p)[:, 2]
    for line, inside in ((gape, lambda p: at(p) > 4.4), (lambda p: gape(p) - .3, lambda p: at(p) > 4.4), (lambda p: gape(p) + .3, lambda p: at(p) > 4.4), (lambda p: eye_axis(p)[2] - ORBIT, lambda p: eye_axis(p)[1] > 0),
                         (brow, lambda p: gape(p) > 1.5), (lambda p: brow(p) + .45, lambda p: gape(p) > 1.2), (lambda p: gape(p) - 1.7, lambda p: (brow(p) > -.3) & (at(p) > 4)), (lambda p: gape(p) - 1.35, lambda p: (brow(p) > -.5) & (at(p) > 4)),
                         (cheek, lambda p: (at(p) < 4.4) & (at(p) > -8)), (lambda p: cheek(p) - .45, lambda p: (at(p) < 4.6) & (at(p) > -8)), (lambda p: beak(head(p)) - plumage(p, head(p), sweep(p)[0]), lambda p: at(p) > 5)):
        V, F, fixed = cut(V, F, fixed, line, inside)
    V = relax(V, F, fixed, 6)

    def label(p): reg, carved, j, k = regions(p)[:4]; return reg + 5 * carved * ((j % 32) * 64 + k % 64 + 1)
    e = edges(F)[0]
    for _ in range(2):
        L = label(V); m = L[e[:, 0]] != L[e[:, 1]]; a, b, la = V[e[m, 0]], V[e[m, 1]], L[e[m, 0]]; lo, hi = np.zeros(len(a)), np.ones(len(a))
        for _ in range(9): t = (lo + hi) / 2; same = label(a + (b - a) * t[:, None]) == la; lo, hi = np.where(same, t, lo), np.where(same, hi, t)
        X = a + (b - a) * t[:, None]; v = np.where(t < .5, e[m, 0], e[m, 1]); q = np.minimum(t, 1 - t); ok = ~fixed[v]; X, v, q = X[ok], v[ok], q[ok]
        o = np.lexsort((q, v)); v, first = np.unique(v[o], return_index=True); V[v] = X[o][first]; fixed[v] = True; V = relax(V, F, fixed, 6)
    for _ in range(6):  # give up the few vertices that were pulled across each other
        bad = flipped(V, F)
        if not bad.any(): break
        fixed[F[bad]] = False; V = relax(V, F, fixed, 4)
    return V, F


def zipper(A, a, B, b):
    """triangles between two closed loops of vertex ids, both sorted by angle"""
    A, B = np.roll(A, -np.argmin(a)), np.roll(B, -np.argmin(b)); a, b = np.r_[np.sort(a), np.min(a) + 2 * np.pi], np.r_[np.sort(b), np.min(b) + 2 * np.pi]; i = j = 0; out = []
    while i < len(A) or j < len(B):
        if j == len(B) or (i < len(A) and a[i + 1] + a[i] <= b[j + 1] + b[j]): out.append((A[i], A[(i + 1) % len(A)], B[j % len(B)])); i += 1
        else: out.append((A[i % len(A)], B[(j + 1) % len(B)], B[j])); j += 1
    return out


def orbit(V, F, sign, n=44):
    """swap the skin over one eye for a rolled lid and a clean spherical socket. Returns the mesh and a tag per vertex: 1 inner lid, 2 crest, 3 socket"""
    z = EYE_DIR; x = unit(np.array([0, 0, 1.]) - z * z[2]); y = np.cross(x, z); M = np.stack([x, y, z]); m = np.array([sign, 1, 1.]); to = lambda p: (p * m - EYE) @ M.T; back = lambda q: (q @ M + EYE) * m  # local: beak, up, out of the eye
    c = to(V[F].mean(1)); hole = (np.hypot(c[:, 0], c[:, 1]) < ORBIT) & (c[:, 2] > 0); e = np.concatenate([F[hole][:, [0, 1]], F[hole][:, [1, 2]], F[hole][:, [2, 0]]]); S = {tuple(q) for q in e.tolist()}
    loop = np.array([a for a, b in S if (b, a) not in S]); q = to(V[loop]); ang = np.arctan2(q[:, 1], q[:, 0]); loop, ang = loop[np.argsort(ang)], np.sort(ang)
    f = np.arange(n) / n * 2 * np.pi - np.pi; corner = lambda f: .30 * np.exp(-(f / .42) ** 2) + .15 * np.exp(-((np.abs(f) - np.pi) / .42) ** 2)                    # the opening is drawn out towards the beak, a little to the back
    def skin(f, r):
        lo, hi = np.full(len(f), -1.), np.full(len(f), 5.)
        for _ in range(22): mid = (lo + hi) / 2; inside = body_sdf(back(np.stack([r * np.cos(f), r * np.sin(f), mid], 1))) < 0; lo, hi = np.where(inside, mid, lo), np.where(inside, hi, mid)
        return lo
    rings, tag = [], []; ball = EYE_R + .04
    for k, (dr, up) in enumerate(((1.32, 0), (1.0, .10), (.74, .42), (.52, .80), (.34, 1.0), (.17, .93), (.05, .62), (0, .2))):
        o = LID + corner(f); r = mix(ORBIT, o, 1 - dr / (ORBIT - LID)); rim = np.sqrt(ball ** 2 - (o - .55 * corner(f)) ** 2); h = mix(skin(f, r), rim + .46 * up, ss(1.45, .55, dr)); rings.append(np.stack([r * np.cos(f), r * np.sin(f), h], 1)); tag.append(np.full(n, (0, 0, 0, 0, 2, 0, 1, 1)[k]))
    g = f[::2]
    for a in np.radians([68, 95, 122, 151]): rings.append(ball * np.stack([np.sin(a) * np.cos(g), np.sin(a) * np.sin(g), np.full(len(g), np.cos(a))], 1)); tag.append(np.full(len(g), 3))
    rings.append(np.array([[0, 0, -ball]])); tag.append(np.array([3])); start = len(V) + np.cumsum([0] + [len(r) for r in rings]); ids = [np.arange(a, b) for a, b in zip(start[:-1], start[1:])]; new = zipper(loop, ang, ids[0], f)
    for A, B, a, b in zip(ids[:-2], ids[1:-1], [f] * 8 + [g] * 3, [f] * 7 + [g] * 4): new += zipper(A, a, B, b)
    new += [(ids[-2][i], ids[-2][(i + 1) % len(g)], ids[-1][0]) for i in range(len(g))]; new = np.array(new); new = new[:, ::-1] if sign > 0 else new   # seen from outside the angle runs clockwise on the left
    return np.concatenate([V] + [back(r) for r in rings]), np.concatenate([F[~hole], new]), np.concatenate(tag)


# An inversion is conformal: meshing the inverted body uniformly gives well-shaped triangles that shrink towards the face.
POLE = np.array([0, 52., 96.]); INV = 100.
def invert(p): q = p - POLE; return POLE + q * (INV ** 2 / (q * q).sum(1, keepdims=True))


def body(h):
    f = lambda q: body_sdf(invert(q)) * INV ** 2 / np.maximum(((invert(q) - POLE) ** 2).sum(1), 1)
    probe = invert(world(np.stack(np.meshgrid([-17, 0, 17], [-18, 0, 20], np.linspace(-52, 56, 24)), -1).reshape(-1, 3)))
    V, F, _ = mesh_sdf(f, probe.min(0) - 3, probe.max(0) + 3, h); V, F = align(invert(V.astype(float)), F[:, ::-1].astype(np.int64)); n = len(V)
    V, F, a = orbit(V, F, 1); V, F, b = orbit(V, F, -1); tag = np.r_[np.zeros(n), a, b]; used = np.unique(F); at = np.full(len(V), -1); at[used] = np.arange(len(used)); N = unit(gradient(body_sdf, V, .06))
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); A = np.zeros_like(V)
    for c in range(3): np.add.at(A, F[:, c], fn)
    N[n:] = unit(A)[n:]; return V[used], at[F], N[used], tag[used]


def body_paint(V, N, tag):
    """cobalt, iron red, gold. A vertex on a border belongs to the darker side."""
    ring = unit(np.cross(N, np.where(np.abs(N[:, :1]) < .9, [[1., 0, 0]], [[0, 1., 0]]))); ring = np.stack([ring, np.cross(N, ring)]); best = None
    for q in np.arange(7):
        o = 0 if q == 6 else .07 * (ring[0] * np.cos(q * np.pi / 3) + ring[1] * np.sin(q * np.pi / 3)); r = [np.asarray(x, float).copy() for x in regions(V + o)]
        if best is None: best = r; continue
        m = (r[0] > best[0]) | ((r[0] == best[0]) & (r[4] > best[4]))
        for x, y in zip(best, r): x[m] = y[m]
    reg, carved, j, k, u, c, t, th = best; h = head(V); my = above_gape(h); flow = np.interp(t, _f, FLOW); a = np.abs(th)
    tone = np.random.default_rng(5).uniform(-1, 1, 4096)[((j * 57 + k * 13) % 4096).astype(int)]        # every feather is its own brush load
    hair = .5 * np.sin(th * 13 + 2.1 * np.sin(flow * 3.1)) + .5 * np.sin(th * 23 + 1.7 * np.sin(flow * 4.7 + 1))  # brush hairs follow the plumage
    feather = .30 + .10 * tone + .68 * ss(.25, .95, u); plain = .86 + .10 * hair
    r = np.where(reg == 1, np.where(carved > 0, feather, plain), 0.); g = np.where((reg == 2) | (reg == 3), .95 + .05 * hair, 0.); r = np.where(g > 0, .30 + .07 * hair - .10 * (reg == 2) * ss(3, -9, h[:, 1]), r)
    r = np.where((reg == 0) & (carved > 0), .10 * ss(.72, 1, u) * (1 + .5 * tone), r)                                  # a breath of wash under the white scales
    r = np.where((h[:, 2] > 4.4) & (np.abs(my) < .02) & (reg < 4), 1.0, r); r[tag == 1] = 1; r[tag == 3] = .25; g[tag > 0] = 0; gold = .95 * (tag == 2)
    dark = np.exp(-(near(h, LORES + [(3.4, -.9, 12)]) / 1.5) ** 4) * (reg < 2); r = r + .2 * dark; g = g + .30 * dark                  # dusky lores
    r[reg == 4] = 1; g = g + .10 * ss(.55, 1, r) * (g < .5)                                                            # iron in the ore: the deepest blue is almost black
    return np.clip(np.stack([r, g, gold], 1), 0, 1), np.where(reg == 4, 2, 0).astype(np.uint8)


# ---------------------------------------------------------------- blades
def outline(W, base=(.08, .30), tip=(.72, 1.9, .62), quill=.75):
    """half width of a vane along x = s/L: quill, ramp to the full width W, tapered tip (start, sharpness exponents)"""
    return lambda x: (quill + (W - quill) * ss(*base, x)) * (1 - np.clip((x - tip[0]) / (1 - tip[0]), 0, 1) ** tip[1]) ** tip[2] * np.sqrt(1 - (1 - np.clip(x / .012, 0, 1)) ** 2)


def shield(W, nose=.36, tip=(.50, 2.2, .62)):
    """broad rounded nose (leading edge of a covert plate) and a scale-like tip"""
    return lambda x: W * (1 - (1 - np.clip(x / nose, 0, 1)) ** 2.6) ** .5 * (1 - np.clip((x - tip[0]) / (1 - tip[0]), 0, 1) ** tip[1]) ** tip[2]


def blade(L, lead, trail, rows, th=.72, shaft=(1.15, .34), camber=18., arc=(1000., 1e9), slant=1.05, fan=.7, barb=.24, cols=0, nose=0., dome=0., belly=0., root=False, rng=None):
    """A closed porcelain feather in its own frame: columns are v (towards the leading edge), s (towards the tip), n (dorsal).
    Mesh rows follow the barbs and there are two rows per groove, sampled on its flanks, so few triangles carry crisp relief.
    arc: curvature radii along the normal and in the plane; feathers that stack share them, so they nest instead of crossing."""
    g = np.linspace(0, L, 900); W = [trail(g / L), lead(g / L)]; PS = [np.maximum.accumulate(np.clip(g - slant * ss(0, fan, g / L) * w, 0, L)) + 1e-7 * g for w in W]
    k = np.arange(1, rows); step = np.r_[0, np.cumsum(1 + .9 * ss(.35, .05, np.arange(rows + 1) / rows))]; pk = L * np.interp(k - .12, np.arange(rows + 1), step[:-1] / step[-2])  # denser towards the tip
    if root: pk = np.r_[.05 * L, pk]; rows += 1; k = np.arange(1, rows)
    kk = np.r_[0, k, rows]; pp = np.r_[0, pk, L]; amp = barb * np.interp(pp, pk, np.clip(rng.normal(1, .22, len(pk)), .45, 1.5)) * np.gradient(pp, kk) / np.pi; w1, w2 = rng.uniform(0, 6.28, 2)

    def S(p, e, side):
        sr = np.where(e > 0, np.interp(p, PS[1], g), np.interp(p, PS[0], g)); w = np.where(e > 0, np.interp(sr, g, W[1]), np.interp(sr, g, W[0])) * (1 + .018 * np.sin(sr * .55 + w1) + .012 * np.sin(sr * 1.3 + w2))
        v = e * w; a = np.abs(e); s = p + (sr - p) * a ** 1.2; x = s / L; r = shaft[0] * (1 - .62 * x) * .5
        half = .5 * (th * (1 - .28 * x) + (nose * np.sqrt(np.clip(1 - (1 - np.clip(s / (nose * 1.2), 0, 1)) ** 2, 0, 1)) * ss(.62, .1, x) if nose else 0)) * (1 - .38 * a ** 4)
        quill = shaft[1] * (1 - .7 * x) * np.exp(-(v / r) ** 2); groove = np.interp(p, pp, amp) * np.cos(np.pi * np.interp(p, pp, kk) + np.pi / 4) * ss(r * 1.1, r * 2.4 + .2, np.abs(v)) * ss(0, .12, x) * (1 - .55 * a ** 4)
        n = -v * v * np.interp(x, (.2, .9), (.5 / np.max(camber), .5 / np.min(camber))) - s * s / (2 * arc[0]) - dome * np.maximum(.55 - x, 0) ** 2 * L
        if side > 0: n = n + half + quill + groove
        elif side < 0: n = n - half - .55 * quill - .45 * groove - belly * ss(0, .18, x) * ss(.98, .6, x) * (1 - a ** 6)
        return np.stack([v - s * s / (2 * arc[1]), s, n], -1)

    sr = np.stack([np.interp(pk, PS[0], g), np.interp(pk, PS[1], g)]); w = np.maximum(np.stack([np.interp(sr[0], g, W[0]), np.interp(sr[1], g, W[1])]), .05); r = np.minimum(shaft[0] * (1 - .62 * pk / L) * .8, .45 * w); bev = np.minimum(.42, .3 * w)
    zero = np.zeros(len(pk)); ft, fl = r / w; bt, bl = 1 - bev / w; mid = np.arange(1, cols + 1) / (cols + 1)
    top = [-bt] + [-(bt + (ft - bt) * q) for q in mid] + [-ft, zero, fl] + [fl + (bl - fl) * q for q in mid] + [bl] if cols >= 0 else [-bt, zero, bl]   # cols = -1: a small covert without quill
    bot = [bl, zero + .6, zero, zero - .6, -bt] if belly else [bl, zero, -bt] if cols >= 0 else [zero]
    E = np.stack([zero - 1] + top + [zero + 1] + bot, 1); side = np.r_[0, np.ones(len(top)), 0, -np.ones(len(bot))]; nc = E.shape[1]; jl = len(top) + 1
    V = np.zeros((len(pk), nc, 3)); N = np.zeros_like(V)
    for j in range(nc):
        P = lambda dp, de: S(np.clip(pk + dp, 0, L), E[:, j] + de, side[j]); V[:, j] = P(0, 0)
        if side[j]: N[:, j] = unit(np.cross(P(0, 1e-3) - P(0, -1e-3), P(.12, 0) - P(-.12, 0))) * side[j]
    for j, a, b in ((0, 1, nc - 1), (jl, jl - 1, jl + 1)):  # rounded rim
        out = V[:, j] - V[:, cols + 3]; along = unit(np.gradient(V[:, j], axis=0)); up = unit(N[:, a] - N[:, b]); out = unit(out - along * (out * along).sum(1, keepdims=True)); N[:, j] = unit(out - up * (out * up).sum(1, keepdims=True))
        for q in (a, b): N[:, q] = unit(N[:, q] + .5 * N[:, j])
    ends = np.array([S(np.array([q]), np.array([0.]), 0)[0] for q in (0, L)]); m = len(pk); i = lambda k, j: 1 + k * nc + j % nc
    j = np.arange(nc); k = np.arange(m - 1)[:, None]; a, b, c, d = i(k, j), i(k, j + 1), i(k + 1, j + 1), i(k + 1, j); pad = lambda x, a, b: np.r_[a, np.ravel(x), b]
    F = np.concatenate([np.stack([np.zeros(nc, int), i(0, j + 1), i(0, j)], 1), np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3), np.stack([i(m - 1, j), i(m - 1, j + 1), np.full(nc, 1 + m * nc)], 1)])
    return dict(V=np.concatenate([ends[:1], V.reshape(-1, 3), ends[1:]]), N=np.concatenate([[[0, -1., 0]], N.reshape(-1, 3), [[0, 1., 0]]]), F=F,
                x=pad(V[..., 1] / L, 0, 1), eta=pad(E, 0, 0), side=pad(np.tile(side, m), 0, 0), row=pad(np.repeat(np.arange(1, m + 1), nc), 0, m + 1), load=np.zeros(m * nc + 2))


def plate(L, W, tips, camber, dome, nose, rng):
    """A patch of lesser coverts: a shell (leading edge above, a belly that swallows the quills below) shingled with feathers that shrink towards the front."""
    B = L - 2.5; form = shield(W, .17, (.72, 2.4, .5)); base = blade(B, form, form, 12, th=1., shaft=(1., 0), camber=camber, arc=(1e9, 1e9), slant=0, barb=0, cols=1, nose=nose, dome=dome, belly=2.2, rng=rng)
    base['x'] = base['x'] * .55; base['load'] += 1.6; parts = [base]; lay = lambda v, s: -v * v / (2 * camber) - dome * max(.55 - s / B, 0) ** 2 * B + .5 * (1 - .28 * s / B + nose * np.sqrt(1 - (1 - np.clip(s / nose / 1.2, 0, 1)) ** 2) * ss(.62, .1, s / B))
    for i, tip in enumerate(tips):  # flat at the root and cupped at the tip, so that every row grows out from under the one in front
        k = ss(3, 19, tip); step = mix(4.5, 5.2, k)
        for v in step * (np.array([-1, 0, 1]) if (len(tips) - i) % 2 == 0 else np.array([-1.5, -.5, .5, 1.5])):
            s1 = tip - .03 * v * v * k + rng.normal(0, .15) * k; s0 = max(s1 - mix(6.4, 10.6, k) * rng.uniform(.96, 1.04), .15); l = s1 - s0; h0, hm, h1 = lay(v, s0) - .26, lay(v, (s0 + s1) / 2) + .10, lay(v, s1) + mix(.38, .60, k)
            bend = 8 * (hm - (h0 + h1) / 2) / l ** 2; w = step * mix(.60, .63, k); m = blade(l, *[outline(w * q, (-.3, .3), (.42, 2, .55), w * .8) for q in (.97, 1.03)], 7 if k > .5 else 6, th=.6, shaft=(.7, .14), camber=(camber, mix(4.0, 6.0, k)), arc=(1 / bend, 1e9), barb=.2, cols=-1, root=i == len(tips) - 1, rng=rng)
            M = frame((rng.normal(0, .03) - v * .006, 1, (h1 - h0) / l + l * bend / 2), (v / camber, 0, 1)); m['V'] = m['V'] @ M.T + [v, s0, h0]; m['N'] = m['N'] @ M.T; m['load'] += rng.uniform(-1, 1); parts.append(m)
    off = np.cumsum([0] + [len(q['V']) for q in parts]); return {k: np.concatenate([q[k] + (o if k == 'F' else 0) for q, o in zip(parts, off)]) for k in base}


def tube(P, R, m, rings, seed=0):
    """gold casting: a closed tube through the points P with radii R; every other ring is a scute"""
    k = np.linspace(0, 1, len(P)); c, r = CubicSpline(k, P), PchipInterpolator(k, R); u = np.linspace(0, 1, rings + 2); C, T, q = c(u), unit(c(u, 1)), r(u) * (1 + .055 * (-1) ** np.arange(rings + 2)); a = np.arange(m) / m * 2 * np.pi
    x = unit(np.cross(T, [1., .03, 0])); y = np.cross(T, x); D = np.cos(a)[None, :, None] * x[:, None] + np.sin(a)[None, :, None] * y[:, None]; V = C[:, None] + D * q[:, None, None]
    N = unit(D - T[:, None] * (np.gradient(q) / np.maximum(np.linalg.norm(np.gradient(C, axis=0), axis=1), 1e-6))[:, None, None]); V = V[1:-1].reshape(-1, 3); N = N[1:-1].reshape(-1, 3); n = len(V); i = lambda r, j: r * m + j % m; j = np.arange(m); r = np.arange(rings - 1)[:, None]
    A, B, E, G = i(r, j), i(r, j + 1), i(r + 1, j + 1), i(r + 1, j)
    F = np.concatenate([np.stack([A, B, E], -1).reshape(-1, 3), np.stack([A, E, G], -1).reshape(-1, 3), np.stack([np.full(m, n), i(0, j + 1), i(0, j)], 1), np.stack([i(rings - 1, j), i(rings - 1, j + 1), np.full(m, n + 1)], 1)])
    return np.concatenate([V, C[[0, -1]]]), np.concatenate([N, [-T[0], T[-1]]]), F


def merge(parts): off = np.cumsum([0] + [len(p[0]) for p in parts]); return tuple(np.concatenate([p[i] + (o if i == 2 else 0) for p, o in zip(parts, off)]) for i in range(3))


FOOT = np.array([6.2, 0, 1.5])
def leg():
    """left leg in rest space: tarsus, three toes forwards, one back, each ending in a claw"""
    parts = [tube([(5.7, 18, -2.5), (5.8, 13, -3.2), (6.0, 7, -1.2), (6.15, 2.2, .9), (6.2, .9, 1.7)], [1.5, 1.05, .78, .85, .8], 8, 15)]
    for a, L in ((-27, 7.6), (2, 9.6), (30, 7.6), (178, 6.0)):
        d = np.array([np.sin(np.radians(a)), 0, np.cos(np.radians(a))]); q = lambda u, y: FOOT + d * u * L + [0, y, 0]
        parts.append(tube([q(-.04, 1.0), q(.22, 1.05), q(.45, .72), q(.72, .8), q(.98, .66), q(1.16, .62), q(1.34, .1)], [.55, .72, .60, .68, .50, .28, .07], 6, 14))
    return merge(parts)


def eyeball(c, z, R):
    x = unit(np.cross([0, 1, 0], z)); y = np.cross(z, x); m = 18; a, b = np.meshgrid(np.linspace(0, np.pi, 11)[1:-1], np.arange(m) / m * 2 * np.pi, indexing='ij'); a, b = a.ravel()[:, None], b.ravel()[:, None]
    D = np.concatenate([np.cos(a) * z + np.sin(a) * (np.cos(b) * x + np.sin(b) * y), [z, -z]]); j = np.arange(m); i = lambda r, j: r * m + j % m; r = np.arange(8)[:, None]; A, B, E, G = i(r, j), i(r + 1, j), i(r + 1, j + 1), i(r, j + 1)
    return c + R * D, D, np.concatenate([np.stack([A, B, E], -1).reshape(-1, 3), np.stack([A, E, G], -1).reshape(-1, 3), np.stack([np.full(m, 9 * m), i(0, j), i(0, j + 1)], 1), np.stack([i(8, j + 1), i(8, j), np.full(m, 9 * m + 1)], 1)])


# ---------------------------------------------------------------- wing and tail layout (left side, body frame)
def frame(d, n): es = unit(np.asarray(d, float)); en = unit(np.asarray(n, float) - es * (es @ n)); return np.stack([np.cross(es, en), es, en], 1)
def roll(a): a = np.radians(a); return np.array([[np.cos(a), 0, -np.sin(a)], [0, 1, 0], [np.sin(a), 0, np.cos(a)]])  # + lifts the leading edge
def polar(e, r, z=0.): return np.array([r * np.cos(np.radians(e)), r * np.sin(np.radians(e)), z])
def plane(n, fwd): f = unit(np.asarray(fwd, float)); n = unit(np.asarray(n, float) - f * (f @ n)); return np.stack([f, np.cross(n, f), n], 1)  # columns: forwards, outwards, dorsal
def flat(a): return np.array([np.sin(a), np.cos(a), 0])

SHOULDER = np.array([10., 8., 14.]); BONE = np.array([15.5, 23., 28.])    # humerus, forearm, hand
ANGLE = np.radians([[-100, -44], [76, 40], [-87, -10]])                   # in the wing plane, from outwards (0) to forwards (90): folded, spread
PLANE = [plane(polar(25, 1), (.1, -.04, 1)), plane(polar(95, 1), (0, 0, 1))]
JOINT = [np.cumsum([np.zeros(3)] + [l * flat(a) for a, l in zip(ANGLE[:, k], BONE)], 0) for k in (0, 1)]  # wing plane coordinates, from the shoulder
FLIGHT = (1100., 640.)                                                    # shared curvature radii of the flight feathers


def wing_specs():
    """every blade of a left wing: shape, folded frame, spread frame, bone it hangs from, share of the wrist's extra motion"""
    out = []; O = outline; J = JOINT[1]
    at = lambda j, t, fwd=0., up=0.: J[j] + (J[j + 1] - J[j]) * t + np.array([fwd, 0, up])
    def add(name, group, shape, fold, spread, bone, hand, lift):
        base, a, tilt, rise = spread; R = shape.get('arc', (1e9, 1e9)); a = np.radians(a) + shape['L'] / 2 / R[1]; rise += shape['L'] / 2 / R[0]
        out.append(dict(name=name, group=group, shape=shape, b0=fold[0], M0=fold[1], b1=base, M1=frame(flat(a) + [0, 0, rise], (0, 0, 1)) @ roll(tilt), bone=bone, hand=hand, lift=lift))
    def folded(e, r, z, far, tilt, R=(1e9, 1e9), zr=5.):
        """the shaft runs through polar(e, r) at station zr and through `far`, bending with radii R on the way; the feather starts at station z"""
        A = polar(e, r, zr); far = np.asarray(far, float); S = np.linalg.norm(far - A); M = frame(far - A, polar(e, 1)); v, n = M[:, 0], M[:, 2]
        d = (far - A) / S + v * S / 2 / R[1] + n * S / 2 / R[0]; s = (zr - z) / -d[2]
        return A + d * s - v * s * s / 2 / R[1] - n * s * s / 2 / R[0], frame(d - v * s / R[1] - n * s / R[0], polar(e, 1)) @ roll(tilt)
    stack = lambda j: (3.6 + .27 * j, 1.2 + .50 * j, -112)                # where the j-th flight feather of the closed fan passes at the tip station
    L = [63, 68, 74, 81, 88, 94.5, 100.5, 105, 106]; A = [-59.3, -52.9, -46.6, -40.5, -35.4, -30.8, -26.8, -23.2, -20.4]
    for i in range(9):  # primaries, counted from the wrist
        o = i / 8; j = 8 - i
        shape = dict(L=L[i], lead=O(mix(3.4, 2.2, o), tip=(mix(.74, .5, o), 2, mix(.55, .8, o))), trail=O(mix(6.4, 7.6, o), tip=(mix(.72, .52, o), 2, mix(.55, .8, o))), rows=int(mix(23, 31, o)), arc=FLIGHT, camber=20)
        add(f'P{i + 1}', 'primary', shape, folded(-14 + 2.85 * j, 14.6, mix(18, -6, o), stack(j), 17, FLIGHT), (at(2, .10 + .85 * o, 0, .3), A[i], 6, 0), 2, 1, .5)
    for i in range(9):  # secondaries
        o = i / 8; Ls = [57, 54.5, 52.5, 51, 49.5, 48, 46.5, 45, 44][i]
        shape = dict(L=Ls, lead=O(3.3, tip=(.80, 2.4, .5)), trail=O(mix(6.2, 6.6, o), (.06, .26), (.74, 2.2, .5)), rows=21, arc=FLIGHT, camber=17)
        add(f'S{i + 1}', 'secondary', shape, folded(11.5 + 2.7 * i, 14.7, mix(15, 1, o), stack(9 + i), 15, FLIGHT), (at(1, mix(.97, .1, o), 0, .35), [-66, -70, -74, -77.5, -80.5, -83.5, -86, -88.5, -91][i], 6, -.03), 1, [.55, .3, .12, 0, 0, 0, 0, 0, 0][i], .5)
    for i in range(3):  # tertials, the inner one on top
        shape = dict(L=[41, 37, 31][i], lead=O(5.0, tip=(.55, 2, .55)), trail=O([6.6, 6.8, 6.4][i], tip=(.5, 2, .55)), rows=32, cols=1, arc=(1100., 1e9), camber=15)
        add(f'T{i + 1}', 'tertial', shape, folded([41, 51, 62][i], [15.3, 16.1, 16.9][i], [4, 5, 6][i], polar([51, 60, 69][i], [13.8, 14.5, 15.2][i], -36), [9, 8, 6][i], (1100., 1e9)), (at(0, [.95, .55, .15][i], 0, .3 + .25 * i), [-93, -95, -97][i], 6, -.03), 0, 0, .7)
    for i in range(8):  # greater coverts
        o = i / 7
        shape = dict(L=mix(23, 27, o), lead=O(3.9, tip=(.6, 2, .5)), trail=O(5.4, tip=(.55, 2, .5)), rows=18, camber=14, th=.7, shaft=(1.0, .28), arc=(600., 1e9))
        add(f'GC{i + 1}', 'covert', shape, folded(-7 + 6.4 * i, mix(16.0, 16.8, o), mix(9, 5, o), polar(-7 + 6.2 * i, mix(14.9, 15.4, o), -20), mix(11, 8, o)), (at(1, mix(1.0, .08, o), 3, 1.5), mix(-68, -90, o ** .8), 7, 0), 1, [.6, .35, .1, 0, 0, 0, 0, 0][i], 1.)
    # covert plates: hand, wrist, median, shoulder; their noses sink into the breast feathers when folded and form the leading edge when spread
    add('hand', 'hand', dict(L=36, lead=shield(4.6, .22, (.35, 1.9, .7)), trail=shield(5.6, .22, (.35, 1.9, .7)), rows=26, cols=1, slant=.95, th=.9, nose=2.0, dome=.10, belly=1.3, camber=18, shaft=(1.2, .28)), folded(-13, 15.6, 20, polar(-16, 13.5, -30), 8, zr=20), (at(2, -.02, 1.2, .6), -14, 4, .02), 2, 1, .4)
    rows = (24, 19.4, 15, 11, 7.6, 4.6)
    for name, bone, L, tips, camber, dome, nose, fold, spread, hand in (
        ('wrist', 1, 24, rows, 24, .45, .8, folded(1, 15.9, 22.5, polar(-1, 17.1, -1), 5, zr=22.5), (at(1, .80, 7.5, .8), -86, 3, .10), .25),
        ('median', 1, 24, rows, 24, .45, .8, folded(27, 16.6, 21.5, polar(25, 17.6, -2.5), 5, zr=21.5), (at(1, .28, 14.5, .9), -88, 3, .10), 0),
        ('shoulder', 0, 29, (29, 24.4, 20, 15.6, 11.6, 7.9, 4.6), 20, .30, .8, folded(52, 17.4, 19.5, polar(50, 17.7, -10), 4, zr=19.5), (at(0, .35, 11.5, 1.2), -92, 2, .06), 0)):
        add(name, 'plate', dict(L=L, W=8.8, tips=tips, camber=camber, dome=dome, nose=nose), fold, spread, bone, hand, .6)
    return out


def tail_specs():
    out = []; L = [44, 45.5, 48, 52, 60, 98]
    for i in range(6):
        shape = dict(L=L[i], lead=outline([3.6, 3.4, 3.2, 3.0, 2.8, 2.4][i], tip=(.72, 2, .55)), trail=outline([3.6, 4.2, 4.6, 4.8, 4.8, 4.2][i], tip=(.66, 2, .55)), rows=[20, 20, 21, 22, 25, 34][i], arc=(1100., -1100.), camber=22)
        if i == 5:  # the streamer: a normal feather that forgets to stop
            slim = lambda W, w: lambda x: outline(W, tip=(.93, 2, .5))(x) * (1 - (1 - w / W) * ss(.36, .62, x))
            shape.update(lead=slim(2.4, .85), trail=slim(4.4, .85))
        a = np.radians([.7, 2.0, 3.0, 4.0, 5.0, 6.0][i]); b = np.array([[.7, 1.5, 2.2, 2.8, 3.4, 3.9][i], 1.3 - .42 * i, -39 - .3 * i])
        out.append(dict(name=f'R{i + 1}', group='rectrix', shape=shape, b0=b, M0=frame((np.sin(a), 0, -np.cos(a)), polar(88 - 2 * i, 1)), fan=np.radians([2.5, 8.5, 14.5, 21, 28, 35][i]) - a, lift=.35))
    return out


def feather_paint(b, group, rng):
    """outline and wash: a loaded brush along every rim, a thinner wash inside that darkens to the tip, one gold line on the shaft"""
    x, eta, side = b['x'], b['eta'], b['side']; a = np.abs(eta); hair = rng.normal(0, 1, 400)[b['row'].astype(int)]; small = group in ('covert', 'plate')
    wash = (.52 if small else .46) + .16 * b['load'] + rng.uniform(-.06, .06) + .055 * hair + .30 * ss(.50, 1, x) + .10 * ss(.1, .9, eta) - .16 * ss(.15, .8, -eta) * ss(.95, .6, x)
    r = np.where(side == 0, 1., np.where(a > .7, .5 * wash + .45, wash)); r = np.where(side < 0, np.where(a > .7, .85, .22 + .04 * hair + .25 * ss(.6, 1, x)), r)
    if group in ('plate', 'hand'): r = np.where((side < 0) & (b['load'] > 1 if group == 'plate' else True), .03 + .35 * ss(.35, .55, x if group == 'plate' else .55 * x), r)       # white underwing, like the belly
    if group == 'rectrix': spot = np.exp(-((x - .74) / .075) ** 4) * ss(-.10, -.30, eta) * ss(-.99, -.8, eta); r = r * (1 - .95 * spot)          # the white windows of a barn swallow's tail
    gold = np.where((side > 0) & (a < 1e-6), .72 * ss(.02, .10, x) * ss(1., .86, x), 0.) if group in ('primary', 'secondary', 'tertial', 'rectrix') else 0 * x
    return np.clip(np.stack([r, .10 * ss(.6, 1, r), gold], 1), 0, 1)


# ---------------------------------------------------------------- assembly: mesh, bones, sidecar
HIP, NECK, SKULL, STERN = world([0, -8, -3]), np.array([0, 41., 9.]), HEAD + [0, -4, -5], world([0, 0, -35])  # joints of the trunk, rest space
MIRROR = np.array([-1., 1, 1])


def quat(M):  # rotation matrix -> xyzw
    K = np.array([[M[0, 0] - M[1, 1] - M[2, 2], 0, 0, 0], [M[1, 0] + M[0, 1], M[1, 1] - M[0, 0] - M[2, 2], 0, 0], [M[2, 0] + M[0, 2], M[2, 1] + M[1, 2], M[2, 2] - M[0, 0] - M[1, 1], 0], [M[2, 1] - M[1, 2], M[0, 2] - M[2, 0], M[1, 0] - M[0, 1], np.trace(M)]])
    w, v = np.linalg.eigh(K, UPLO='L'); q = v[:, -1]; return q * (1 if q[3] >= 0 else -1)
def turn(M): q = quat(M); s = np.linalg.norm(q[:3]); return [*(q[:3] / max(s, 1e-12)), 2 * np.arctan2(s, q[3])]  # axis and angle


def build(h=1.45):
    V, F, N, tag = body(h); P, mat = body_paint(V, N, tag); s = (V - NECK) @ unit(HEAD - NECK); z = ((V - CB) @ RB)[:, 2]
    head_, neck, tail = ss(4, 13, s), ss(-7, 5, s), ss(-31, -42, z); W = np.stack([(1 - neck) * (1 - tail), neck * (1 - head_), neck * head_, tail], 1); W /= W.sum(1, keepdims=True)
    out = [dict(V=V, F=F, N=N, P=P, mat=mat, bi=np.tile([0, 1, 2, 3], (len(V), 1)), bw=W)]; mm = lambda p: (np.asarray(p, float) / 1000).round(6).tolist()
    bones = [dict(name='body', parent=-1, head=mm(HIP), tail=mm(NECK)), dict(name='neck', parent=0, head=mm(NECK), tail=mm(SKULL)), dict(name='head', parent=1, head=mm(SKULL), tail=mm(HEAD + [0, -3, 19])), dict(name='tail', parent=0, head=mm(STERN), tail=mm(world([0, 0, -50])))]
    pieces = [dict(id=0, name='body', bone=0)]; feathers, rectrices = [], []

    def add(name, parent, a, b, V, N, F, P, m):
        i = len(bones); bones.append(dict(name=name, parent=parent, head=mm(a), tail=mm(b))); pieces.append(dict(id=len(pieces), name=name, bone=i)); n = len(V)
        out.append(dict(V=V, F=F, N=N, P=P, mat=np.full(n, m), bi=np.tile([i, 0, 0, 0], (n, 1)), bw=np.tile([1., 0, 0, 0], (n, 1)))); return i
    def pair(name, parent, a, b, make):
        """left piece as modelled, right piece mirrored; `make` runs twice so that no two feathers are alike"""
        ids = []
        for side, m in (('L', 1), ('R', MIRROR)): v, n, f, p, k = make(); ids.append(add(name + side, parent, a * m, b * m, v * m, n * m, f if side == 'L' else f[:, ::-1], p, k))
        return ids

    V, N, F = leg(); K = np.array([5.8, 13, -3.2]); legs = pair('leg', 0, K, FOOT, lambda: (V, N, F, np.zeros((len(V), 3)), 1))
    v, n, f = eyeball(EYE, EYE_DIR, EYE_R); pair('eye', 2, EYE, EYE + EYE_DIR * EYE_R, lambda: (v, n, f, np.zeros((len(v), 3)), 2))
    rng = np.random.default_rng(11); P0 = RB @ PLANE[0]; P1 = RB @ PLANE[1]; S = world(SHOULDER); J = [np.array(j) for j in JOINT]
    local = lambda p, k, seg: (lambda d, a: [d @ flat(a), d[0] * np.cos(a) - d[1] * np.sin(a), d[2]])(p - J[k][seg], ANGLE[seg, k])      # along the bone, ahead of it, above it
    for sp in wing_specs() + tail_specs():
        b0, M0 = world(sp['b0']), RB @ sp['M0']; g = sp['group']
        def make():
            b = (plate if g == 'plate' else blade)(**sp['shape'], rng=rng); return b['V'] @ M0.T + b0, b['N'] @ M0.T, b['F'], feather_paint(b, g, rng), 0
        ids = pair(sp['name'], 3 if g == 'rectrix' else 0, b0, b0 + M0[:, 1] * sp['shape']['L'], make); r = dict(bones=ids, base=mm(b0), lateral=M0[:, 0].round(6).tolist(), lift=sp['lift'])
        if g == 'rectrix': rectrices.append(r | dict(fan=round(float(sp['fan']), 5))); continue
        F0 = P0.T @ M0; feathers.append(r | dict(seg=sp['bone'], hand=sp['hand'], folded=mm(local(P0.T @ (b0 - S), 0, sp['bone'])), spread=mm(local(sp['b1'], 1, sp['bone'])), turn=np.round(turn(sp['M1'] @ F0.T), 6).tolist()))
    rig = dict(pitch=float(PITCH), forward=RB[:, 2].round(6).tolist(), dorsal=RB[:, 1].round(6).tolist(), shoulder=mm(S), bone=mm(BONE), angle=ANGLE.round(6).tolist(), plane=quat(P0).round(8).tolist(), planeTurn=np.round(turn(P0.T @ P1), 8).tolist(), legs=legs, eyes=[legs[1] + 1, legs[1] + 2], feathers=feathers, rectrices=rectrices)
    off = np.cumsum([0] + [len(o['V']) for o in out]); cat = lambda k: np.concatenate([o[k] for o in out])
    data = dict(V=(cat('V') / 1000).astype('f4'), F=np.concatenate([o['F'] + k for o, k in zip(out, off)]).astype('i4'), N=cat('N').astype('f4'), mat=cat('mat').astype('u1'), paint=cat('P').astype('f4'), piece=np.repeat(np.arange(len(out)), np.diff(off)).astype('u2'), bi=cat('bi').astype('u1'), bw=cat('bw').astype('f4'))
    toes = [FOOT + [0, 0, 0]] + [FOOT + 9.0 * l * np.array([np.sin(np.radians(a)), 0, np.cos(np.radians(a))]) for a, l in ((-27, .84), (2, 1.07), (30, .84), (178, .67))]
    side = dict(bones=bones, pieces=pieces, eyes=[dict(center=mm(EYE * m), radius=EYE_R / 1000, dir=(EYE_DIR * m).round(6).tolist()) for m in (1, MIRROR)], feet=[mm(t * m) for m in (1, MIRROR) for t in toes], rig=rig)
    return data, side


# ---------------------------------------------------------------- the same bird for the flock
def lod():
    """glide pose around the middle of the trunk; flap = (signed distance along the wing from the shoulder, tail mask)"""
    V, F, P, A = [], [], [], []
    def add(v, f, p, a): o = sum(map(len, V)); V.append(np.asarray(v, float)); F.append(np.asarray(f) + o); P.append(np.asarray(p, float)); A.append(np.asarray(a, float))
    rings = np.array([[-44, .3, 4.6, 1.8], [-27, 0, 8.2, 7.6], [-6, -.7, 12.6, 12.4], [12, .3, 12.9, 13.0], [25, 1.6, 9.8, 9.4], [36, 2.6, 8.4, 7.9], [43, .8, 4.6, 4.4]]); m = 7; a = np.pi / 2 + np.arange(m) / m * 2 * np.pi  # z, y, half width, half height
    v = np.array([[w * np.cos(q), y + h * np.sin(q), z] for z, y, w, h in rings for q in a] + [[0, .3, -47], [0, -1.6, 55]]); n = len(rings) * m; i = lambda r, j: r * m + j % m
    f = [t for r in range(len(rings) - 1) for j in range(m) for t in ((i(r, j), i(r + 1, j + 1), i(r + 1, j)), (i(r, j), i(r, j + 1), i(r + 1, j + 1)))] + [(n, i(0, j + 1), i(0, j)) for j in range(m)] + [(n + 1, i(len(rings) - 1, j), i(len(rings) - 1, j + 1)) for j in range(m)]
    up = v[:, 1] > np.interp(v[:, 2], [-47, 0, 25, 43], [-1, -2, 1, 0]); red = (~up & (v[:, 2] > 24)) | (up & (v[:, 2] > 40)); add(v, f, np.stack([np.where(red, .25, np.where(up | ((v[:, 2] > 11) & (v[:, 2] < 24)), .92, .04)), red * .95, 0 * red], 1), np.zeros((len(v), 2)))
    # wing: leading edge along the bones, trailing edge through the feather tips, a middle line on top for camber
    J = JOINT[1]; tips = {s['name']: s['b1'] + s['M1'] @ [0, s['shape']['L'], 0] for s in wing_specs()}; le = np.array([J[0] + [8, -4, 0], J[1] + [14, 0, 0], J[2] + [5, -4, 0], J[2] + (J[3] - J[2]) * .5 + [4, 0, 0], J[3] + [2.5, 0, 0], tips['P9'] * .45 + J[3] * .55 + [3.0, 0, 0], tips['P9']])
    te = np.array([tips['T2'] + [2, -6, 0], tips['S9'], tips['S4'], tips['S1'], tips['P3'], tips['P6'], tips['P9']]); k = len(le); mid = le * .62 + te * .38 + [0, 0, 1.6]; mid[-1] = le[-1]; under = (le + te) / 2 - [0, 0, .6]; under[-1] = le[-1]
    tail = [np.array([[0, .4, -36], [2.6, 0, -37], [3.2, -.4, -78], [15, -1.2, -88], [26, -2, -112], [58, -5, -140]])]
    for m in (1, MIRROR):
        flip = (lambda f: f) if m == 1 else (lambda f: [t[::-1] for t in f]); w = np.concatenate([le, mid, te, under]) @ PLANE[1].T + SHOULDER; q = lambda r, j: r * k + j
        f = [t for r, (a, b) in enumerate(((0, 1), (1, 2), (2, 3), (3, 0))) for j in range(k - 1) for t in ((q(a, j), q(b, j), q(b, j + 1)), (q(a, j), q(b, j + 1), q(a, j + 1)))] + [(q(0, 0), q(3, 0), q(2, 0)), (q(0, 0), q(2, 0), q(1, 0))]
        f = [t for t in f if len({tuple(w[i].round(3)) for i in t}) == 3]; d = np.clip((w[:, 0] - SHOULDER[0]) / (tips['P9'] @ PLANE[1][0]), 0, 1); blue = np.r_[np.full(k, .95), np.full(k, .62), np.full(k, .98), np.full(k, .30)]; add(w * m, flip(f), np.stack([blue, .06 * blue, 0 * blue], 1), np.stack([d * (1 if m == 1 else -1), 0 * d], 1))
        t = np.array([[0, 1.2, -38], [6, .4, -39], [0, .8, -76], [9.5, .2, -84], [15, 0, -96], [19.5, -.4, -98], [31, -2.5, -138]]); b = t - [0, 1.1, 0]; T = [(0, 2, 1), (1, 2, 3), (1, 3, 5), (3, 4, 5), (4, 6, 5)]; rim = [(1, 5), (5, 6), (6, 4), (4, 3), (3, 2)]
        f = T + [(a + 7, c + 7, b_ + 7) for a, b_, c in T] + [x for a, b_ in rim for x in ((a, b_, b_ + 7), (a, b_ + 7, a + 7))]; r = np.r_[np.full(7, .9), np.full(7, .35)]; add(np.concatenate([t, b]) * m, flip(f), np.stack([r, .06 * r, 0 * r], 1), np.tile([0, 1.], (14, 1)))
    V, F, P, A = map(np.concatenate, (V, F, P, A)); fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); N = np.zeros_like(V)
    for c in range(3): np.add.at(N, F[:, c], fn)
    return dict(V=(V / 1000).astype('f4'), F=F.astype('i4'), N=unit(N).astype('f4'), paint=P.astype('f4'), flap=A.astype('f4'))


def check(d, side):
    V, F, p = d['V'].astype(float), d['F'], d['piece'][d['F']]; assert (p == p[:, :1]).all() and np.abs(d['bw'].sum(1) - 1).max() < 1e-5 and np.isfinite(V).all() and np.isfinite(d['N']).all()
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); u = {tuple(x) for x in e.tolist()}; assert len(u) == len(e) and all((b, a) in u for a, b in u), 'open or non-manifold edge'
    vol = np.bincount(p[:, 0], np.einsum('ij,ij->i', V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]]))); assert (vol > 0).all(), 'inside-out piece'
    assert len(side['bones']) == d['bi'].max() + 1 <= 255 and len(side['pieces']) == d['piece'].max() + 1


if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'base'); data, side = build(); check(data, side); os.makedirs(out, exist_ok=True); np.savez_compressed(f'{out}/swallow.npz', **data); json.dump(side, open(f'{out}/swallow.json', 'w')); L = lod(); np.savez_compressed(f'{out}/swallow_lod.npz', **L)
    n = np.bincount(data['piece'][data['F'][:, 0]]); print(len(data['V']), 'vertices', len(data['F']), 'triangles, body', n[0], 'legs', n[1:3].sum(), 'eyes', n[3:5].sum(), 'feathers', n[5:].sum(), '| bones', len(side['bones']), '| lod', len(L['F']), 'triangles')

"""The porcelain humpback, 180 m: numba SDF -> graded, crease-aligned mesh, swim skin and anchors.

    python tools/assets/whale.py      writes base/whale.npz (V F N part bi bw) and whale.json

The body is one loft (stations below); everything else is relief laid on it. Units metres, +Z is the snout, +X its left.
"""
import json, sys, time
from pathlib import Path
import numba as nb
import numpy as np
import scipy.sparse as sp
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sdfmesh import gradient, mesh_sdf

OUT = Path(__file__).resolve().parent / 'base'

# ---------------------------------------------------------------- the sculpture, in numbers
# station z -> half width, centre (widest level), top, bottom, squareness of the upper and lower half (2 = ellipse)
HALF = [(86, 5.9), (82, 8.3), (78, 10.2), (72, 12.5), (66, 14.3), (60, 15.7), (54, 16.8), (46, 18.0), (38, 18.9), (30, 19.4), (20, 19.5), (10, 19.1), (0, 18.2), (-10, 16.7), (-20, 14.7), (-30, 12.4), (-40, 10.0), (-50, 7.7), (-60, 5.7), (-70, 4.1), (-80, 3.2)]
MID = [(90, 1.2), (84, .2), (78, -.9), (70, -1.5), (60, -1.2), (50, -.8), (40, -.3), (25, 0), (0, .3), (-20, .7), (-40, 1), (-60, 1), (-80, .8)]
TOP = [(87, 6.6), (84, 7.9), (80, 9.4), (75, 11.2), (70, 12.9), (65, 14.6), (60, 16.1), (54, 17.2), (47, 18.2), (38, 19.1), (28, 19.55), (16, 19.7), (4, 19.4), (-8, 18.6), (-20, 17.1), (-30, 15.3), (-36, 13.7), (-43, 11.5), (-50, 9.8), (-60, 7.8), (-70, 6.2), (-80, 4.8)]
BOT = [(86, -3.9), (82, -6.6), (78, -8.8), (72, -11.5), (66, -13.7), (60, -15.5), (54, -16.9), (46, -18.3), (38, -19.2), (30, -19.6), (20, -19.6), (10, -19.0), (0, -17.8), (-10, -16.0), (-20, -13.9), (-30, -11.7), (-40, -9.6), (-50, -7.7), (-60, -6.0), (-70, -4.6), (-80, -3.4)]
SQT = [(88, 2.5), (78, 3.0), (66, 2.7), (54, 2.35), (40, 2.15), (-30, 2.05), (-50, 2), (-80, 2)]
SQB = [(88, 2.1), (60, 2.1), (-20, 2), (-80, 2)]
# mouth line in side view (z, y), snout last. Behind its corner (z = 47) it runs on as a soft furrow into the flipper.
MOUTH = [(31, -4.4), (36, -6.2), (41, -6.6), (46.5, -5.6), (50, -4.6), (53, -2.9), (55.6, -.5), (58, 1.5), (61.5, 2.5), (66, 2.1), (72, 1.1), (78, 1.1), (84, 2.1), (90, 3.4), (98, 5.2)]
INSET = 1.8  # how far the upper jaw sits inside the lower lip
# ventral pleats: 24 grooves, 12 a side; pitch, depth, and the station where each one dies
PITCH = [(90, 1.45), (80, 1.9), (62, 2.25), (38, 2.3), (18, 2.15), (0, 1.85), (-14, 1.55)]
DEPTH = [(88, .5), (76, .7), (50, .85), (10, .8), (-15, .6)]
SHOULDER_AT = .18  # rows of mesh this far (in pitches) from each groove keep its flanks clean
GROOVE_END = np.array([-16.5, -15.5, -14, -12, -9, -5, 0, 7, 17, 27, 36, 44.])
# wings: span -> leading edge, trailing edge, half thickness, bend, twist (chord coordinate points aft). Each is a knife-edged core
# grown by RIM, so no edge is thinner than twice that.
RIM = .42
F_LE = [(0, -6.2), (6, -6.3), (12, -6.8), (20, -7.0), (28, -6.3), (36, -4.6), (44, -1.6), (50, 1.7), (55, 5.4), (59, 9.4), (61.5, 12.6)]
F_TE = [(0, 6.6), (6, 6.0), (12, 6.0), (20, 6.6), (28, 7.0), (36, 7.2), (44, 7.8), (50, 9.0), (55, 10.7), (59, 12.6), (61.5, 13.9)]
F_TH = [(0, 2.3), (6, 2.0), (12, 1.65), (20, 1.4), (30, 1.15), (40, .85), (50, .55), (58, .28), (62, .12)]
F_BEND = [(0, 0), (12, .6), (26, 1.0), (40, .4), (52, -1.3), (61, -3.4)]
F_TWIST = [(0, .06), (20, .03), (40, -.03), (60, -.1)]
KNOBS = np.array([(12.5, 1.95), (19.6, 1.5), (25.4, 1.75), (31.4, 1.5), (36.3, 1.55), (41.2, 1.3), (45.4, 1.3), (49.2, 1.05), (52.7, .95), (55.8, .8)])  # span, radius
SHOULDER, SWEEP, DROOP, PITCHUP = np.array([13.5, -6.4, 26.5]), 25, 11, 6
K_LE = [(0, 69), (3, 71.8), (6, 74.6), (10, 77.4), (14, 79.7), (18, 82.0), (22, 85.0), (25, 88.4), (27, 91.8), (28.6, 95.6)]
K_TE = [(0, 88.8), (1.2, 90.8), (3.5, 92.4), (8, 93.0), (12, 92.5), (16, 91.8), (20, 91.8), (24, 93.0), (27, 95.0), (28.6, 96.8)]
K_TH = [(0, 1.7), (4, 1.5), (10, 1.1), (18, .75), (24, .45), (28.6, .12)]
K_LIFT = [(0, 0), (8, .5), (16, .5), (24, -.6), (29, -1.8)]
TEETH = [0, 3.1, 5.4, 7.5, 10.1, 12.3, 14.9, 17.0, 19.4, 21.4, 23.6, 25.4, 27.4]  # serration of the trailing edge of the flukes
# dorsal fin in side view (z, y): a long hump, the little hooked fin at its end. It stops just below the island's waterline.
DORSAL = [(-22, 12.2), (-29, 13.2), (-35, 13.5), (-40, 13.55), (-43.6, 13.4), (-45.6, 12.95), (-46.4, 12.3), (-46.2, 11.5), (-46.1, 10.7), (-47, 9.7), (-49.5, 8.4), (-55, 6.4)]
# tubercles: station z, angle in the cross-section (degrees above the widest level), radius. Mirrored unless on the ridge.
WARTS = [(84.8, 90, 1.1), (82.0, 90, 1.25), (78.9, 90, 1.3), (75.7, 90, 1.25)]
WARTS += [(85.2, 40, 1.15), (82.6, 45, 1.3), (79.3, 47, 1.4), (75.6, 47, 1.45), (71.6, 46, 1.4), (67.5, 44, 1.3), (63.3, 41, 1.15)]  # shoulders of the rostrum
WARTS += [(87.6, -8, 1.15), (84.2, -9, 1.3), (80.0, -9, 1.4), (75.4, -9, 1.35), (70.6, -9, 1.15)]  # under the lower lip
EYE_AT, EYE_R = (52.2, 2.2), 2.6  # (z, y) in side view, eyeball radius
GUARD = 66.4  # the horseshoe of the splash guard is centred here, the blowholes sit inside it
KNUCKLES = (-52.5, 3.3)  # first one, spacing
# swim skeleton: joints of the spine (the skull is one rigid bone) and of the wings
SPINE = [90, 42, 31, 20, 9, -2, -13, -24, -35, -46, -57, -68, -79]
FLIP_JOINTS, FLUKE_JOINTS = [3, 16, 30, 44, 61], [(1.5, -78), (13, -85), (28, -95)]

# ---------------------------------------------------------------- tables
Z0, DZ, NT = -110., .05, 4401
ZZ = Z0 + DZ * np.arange(NT)
TIP, CAP = 60., 30.  # the snout closes over the last 30 m as an ellipse
A, C, BT, BB, SQ_T, SQ_B, K, DEEP, FLE, FTE, FTH, FBEND, FTW, KLE, KTE, KTH, KLIFT, KFLAT = range(18)
FLIPPER, FLUKE = (FLE, FTE, FTH, FBEND, FTW, 61.5, -4.), (KLE, KTE, KTH, KLIFT, KFLAT, 28.6, -1.)


def curve(pts, sigma=2.5):
    """Smooth station curve: monotone interpolation, then a blur so glossy reflections never meet a curvature jump."""
    z, v = np.array(sorted(pts), float).T
    return gaussian_filter1d(PchipInterpolator(z, v)(np.clip(ZZ, z[0], z[-1])), sigma / DZ, mode='nearest')


def tables():
    blunt = lambda z: np.sqrt(np.maximum(1 - np.maximum((np.asarray(z, float) - TIP) / CAP, 0) ** 2, 1e-3))
    mid = curve(MID, 4); base = lambda pts, s: curve([(z, s * (v - np.interp(z, ZZ, mid)) / blunt(z)) for z, v in pts], 3)
    half = curve([(z, v / blunt(z)) for z, v in HALF], 3); bt, bb = base(TOP, 1), base(BOT, -1)
    i = np.clip(np.searchsorted(TEETH, ZZ) - 1, 0, len(TEETH) - 2); g = np.array(TEETH); v = np.clip((ZZ - g[i]) / (g[i + 1] - g[i]), 0, 1)
    teeth = gaussian_filter1d((1 - np.sin(np.pi * v) ** .7) * np.interp(ZZ, [1.5, 3, 24, 27], [0, 1, .8, 0]), .16 / DZ)
    return np.stack([half, mid, bt, bb, curve(SQT, 4), curve(SQB, 4), (half + bb) / 2 * blunt(ZZ) / curve(PITCH, 4), curve(DEPTH, 4),
                     curve(F_LE, 1), curve(F_TE, 1), curve(F_TH), curve(F_BEND, 3), curve(F_TWIST, 3), curve(K_LE, .8), curve(K_TE, .35) + teeth, curve(K_TH, 1), curve(K_LIFT, 2), 0 * ZZ], 1)


def side_map(pts, z0, z1):
    """Signed distance to a smooth line through pts in side view (positive on its left), every .1 m from (z, y) = (z0, -30)."""
    p = np.array(pts, float); t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; f = CubicSpline(t, p); s = np.linspace(0, t[-1], 6000); c, d = f(s), f(s, 1)
    q = np.stack(np.mgrid[z0:z1 + .01:.1, -30:30.01:.1], -1); r, i = cKDTree(c).query(q)
    return np.where(d[i, 0] * (q[..., 1] - c[i, 1]) > d[i, 1] * (q[..., 0] - c[i, 0]), r, -r)


def flipper_axes():
    """Span, chord (aft) and thickness (up) directions of the left flipper, as rows."""
    s, d, p = np.radians([SWEEP, DROOP, PITCHUP]); D = np.array([np.cos(s) * np.cos(d), -np.sin(d), -np.sin(s) * np.cos(d)])
    c = np.array([0, 0, -1.]); c -= D * (c @ D); c /= np.linalg.norm(c); n = np.cross(D, c)
    return np.stack([D, c * np.cos(p) - n * np.sin(p), n * np.cos(p) + c * np.sin(p)])


FLIP = flipper_axes()

# ---------------------------------------------------------------- distance field
fast = nb.njit(inline='always', fastmath=True)


@fast
def at(T, r, z):
    u = min(max((z - Z0) / DZ, 0.), NT - 2.); i = int(u); u -= i
    return T[i, r] * (1 - u) + T[i + 1, r] * u


@fast
def look(M, z0, z, y):
    u = min(max((z - z0) * 10, 0.), M.shape[0] - 2.); v = min(max((y + 30) * 10, 0.), M.shape[1] - 2.); i = int(u); j = int(v); u -= i; v -= j
    return (M[i, j] * (1 - v) + M[i, j + 1] * v) * (1 - u) + (M[i + 1, j] * (1 - v) + M[i + 1, j + 1] * v) * u


@fast
def step(a, b, x):
    t = min(max((x - a) / (b - a), 0.), 1.)
    return t * t * (3 - 2 * t)


@fast
def bell(x, w): return np.exp(-(x / w) ** 2)


@fast
def smin(a, b, k):
    h = max(k - abs(a - b), 0.) / k
    return min(a, b) - h * h * h * k / 6


@fast
def smax(a, b, k): return -smin(-a, -b, k)


@fast
def loft(T, x, y, z):
    c = at(T, C, z); up = y > c
    n = at(T, SQ_T if up else SQ_B, z); X = x / at(T, A, z); Y = abs(y - c) / at(T, BT if up else BB, z)
    cap = max((z - TIP) / CAP, (-76. - z) / 9, 0.)
    return np.sqrt((X ** n + Y ** n) ** (2 / n) + cap * cap) - 1


@fast
def body(T, x, y, z):
    e = .02; f = loft(T, x, y, z)
    gx = loft(T, x + e, y, z) - f; gy = loft(T, x, y + e, z) - f; gz = loft(T, x, y, z + e) - f
    return f * e / np.sqrt(gx * gx + gy * gy + gz * gz + 1e-12)


@fast
def pleat(T, G, x, y, z, up):
    """Pleat coordinate (grooves at .5, 1.5 ..) and depth of the nearest groove, given the height above the mouth line."""
    u = np.arctan2(x / at(T, A, z), -(y - at(T, C, z)) / at(T, BB, z)) * at(T, K, z); i = int(u)
    if i >= len(G) or z < -20: return u, 0.
    return u, at(T, DEEP, z) * step(G[i], G[i] + 12, z) * step(4.6, 8.5, -up)


@fast
def camber(T, s, xi, eta, w):
    """Height above the mid-surface of a wing: zero all along its rim."""
    s = min(max(s, w[6]), w[5]); a = at(T, w[0], s); c = max(at(T, w[1], s) - a, .3); v = min(max((xi - a) / c, 0.), 1.)
    return eta - at(T, w[3], s) - (0. if w[3] == KFLAT else .18 * c * v * (1 - v)) + at(T, w[4], s) * (xi - a - c * .4)


@fast
def lens(T, s, xi, w):
    """Squared half thickness of the airfoil, running negative ahead of its leading edge."""
    a = at(T, w[0], s); u = (xi - a) / max(at(T, w[1], s) - a, .3); h = at(T, w[2], s)
    return h * h * 6.75 * (u if u < 0 else u * max(1 - u, 0.) ** 2)


@fast
def wing(T, s, xi, eta, w):
    """Distance to a wing in span / chord / thickness coordinates. w: rows of edges, thickness, bend and twist, then the ends of the span."""
    t = min(max(s, w[6]), w[5]); out = s - t; e = camber(T, t, xi, eta, w); b = at(T, w[1], t)
    if xi > b:
        k = (at(T, w[1], t + .1) - at(T, w[1], t - .1)) * 5; d = np.sqrt(e * e + (xi - b) ** 2 / (1 + k * k))
    else:
        q = .03; h = lens(T, t, xi, w); a = (lens(T, t, xi + q, w) - h) / q; c = (lens(T, t + q, xi, w) - h) / q
        d = (e * e - h) / np.sqrt((abs(e) + np.sqrt(max(h, 0.))) ** 2 + a * a + c * c + 1e-9)
    return (d if out == 0 else np.sqrt(max(d, 0.) ** 2 + out * out)) - RIM


@fast
def crown(T, x, z):
    """Relief on top of the head (positive carves): median ridge, splash guard, blowholes. Also the signed distance to a blowhole's outline."""
    o = -.95 / (1 + (x / 1.15) ** 2) * step(89, 85, z) * step(70.5, 74.5, z) + .3 * bell(x - .45 * at(T, A, z), 2.2) * step(88, 82, z) * step(64, 74, z)
    if abs(z - GUARD) > 13: return o, 9.
    gz = (z - GUARD) / 6.6; gx = x / 4.7; e = np.sqrt(gx * gx + gz * gz) + 1e-6; r = (e - 1) / np.sqrt((gx / 4.7) ** 2 + (gz / 6.6) ** 2) * e
    o -= 2.1 * step(-.7, .7, gz / e) / (1 + (r / (1.25 if r < 0 else 1.7)) ** 4)
    t = min(max(((x - 1.05) * 1.45 - (z - GUARD - 3) * 4.6) / 23.3, 0.), 1.)
    q = np.sqrt((x - 1.05 - 1.45 * t - 1.3 * t * (1 - t)) ** 2 + (z - GUARD - 3 + 4.6 * t) ** 2) - .15 - 1.05 * np.sqrt(t * (1 - t) + .02)
    return o + 1.7 * step(.3, -.45, q) - .5 * bell(q - .8, .6), q


@fast
def jaws(T, M, d, x, y, z, up):
    """Lower jaw with its rolled lip, and the upper jaw sitting inside it. The mouth is the crease where they meet."""
    roll = step(46, 54, z) * (.5 * bell(up + 1.15, .95) - .3 * bell(up + 3.2, .9)) - .5 * bell(up, 1.1) * step(33, 40, z) * step(52, 45, z)
    return smax(d - roll, up, 1.3), d + INSET * step(46.5, 66, z) + crown(T, x, z)[0] * step(2, 5, y - at(T, C, z)) + .5 * bell(up, 1.1) * step(33, 40, z) * step(52, 45, z)


@fast
def spine_relief(T, x, y, z):
    """Knuckles along the crest of the tail stock, a plain keel below it."""
    if y < at(T, C, z): return .35 * step(-50, -62, z) / (1 + x * x) ** 2
    c = np.cos(np.pi * (z - KNUCKLES[0]) / KNUCKLES[1]) ** 2
    return (.3 + .8 * c) * step(-47, -53, z) * step(-80, -74, z) / (1 + (x / 1.7) ** 2) ** 2


@fast
def almond(E, x, y, z):
    """Eye frame: along the lids, across, outwards; then the signed distance to the almond opening."""
    px, py, pz = x - E[3, 0], y - E[3, 1], z - E[3, 2]; a = E[0, 0] * px + E[0, 1] * py + E[0, 2] * pz; b = E[1, 0] * px + E[1, 1] * py + E[1, 2] * pz; n = E[2, 0] * px + E[2, 1] * py + E[2, 2] * pz
    w, up, lo = 2.25, 1.32, .95; ru = (w * w + up * up) / (2 * up); rl = (w * w + lo * lo) / (2 * lo)
    return a, b, n, max(np.sqrt(a * a + (b - up + ru) ** 2) - ru, np.sqrt(a * a + (b + lo - rl) ** 2) - rl)


@fast
def eye(E, d, x, y, z):
    """Lids lying on the eyeball, a fold above and below, and the clean socket behind them."""
    a, b, n, al = almond(E, x, y, z); r = np.sqrt(a * a + b * b + n * n)
    d = smin(d, r - EYE_R - .68 - .16 * bell(al - .45, .5), 2.8)
    if n > 0: d += (.42 if b > 0 else .26) * bell(al - 1.75, .72) * step(-3.2, -1.2, -abs(a))
    return smax(d, -max(al, min(r - EYE_R - .05, -n)), .55)


@fast
def fin(D, x, y, z):
    """Dorsal fin: a knife-edged lens with a round rim, like the wings."""
    s = look(D, -66, z, y); g = .5 * np.exp(-max(s, 0.) / 4); h = 2 - 4 * g if s > 0 else g * s; x = abs(x)
    return ((x - h) / np.sqrt(1 + g * g) if x * g + s > 0 else np.sqrt(x * x + s * s)) - .6


@fast
def flip_local(O, R, x, y, z):
    x -= O[0]; y -= O[1]; z -= O[2]
    return R[0, 0] * x + R[0, 1] * y + R[0, 2] * z, R[1, 0] * x + R[1, 1] * y + R[1, 2] * z, R[2, 0] * x + R[2, 1] * y + R[2, 2] * z


@nb.njit(fastmath=True)
def whale(T, G, M, D, KN, S, E, O, R, x, y, z):
    x = abs(x); d = body(T, x, y, z); up = look(M, 30, z, y) if z > 30.5 else -99.
    if y < 6 and z > -20:
        u, deep = pleat(T, G, x, y, z, up)
        if deep > 0: t = u - int(u) - .5; d += deep * abs(1 - 2 * (np.sqrt(t * t + 1e-3) - .0316)) ** 2.2
    if z > 30.5: jaw, skull = jaws(T, M, d, x, y, z, up); d = min(jaw, skull)
    if z < -46: d -= spine_relief(T, x, y, z)
    if x > 9 and -40 < z < 46 and y < 14:
        s, xi, eta = flip_local(O, R, x, y, z); f = wing(T, s, xi, eta, FLIPPER)
        for i in range(len(KN)):
            q = xi - KN[i, 2]; f = smin(f, np.sqrt((s - KN[i, 0]) ** 2 + (q * (.5 if q > 0 else 1.)) ** 2 + (eta - KN[i, 3]) ** 2) - KN[i, 1], 1.4)
        d = smin(d, f, 6.)
    if z < -58: d = smin(d, wing(T, x, -z, y - .8, FLUKE), 5.)
    if y > 4 and -66 < z < -24: d = smin(d, fin(D, x, y, z), 3.)
    if z > 40:
        for i in range(len(S)): d = smin(d, np.sqrt((x - S[i, 0]) ** 2 + (y - S[i, 1]) ** 2 + (z - S[i, 2]) ** 2) - S[i, 3], .8)
        if abs(z - E[3, 2]) < 11: d = eye(E, d, x, y, z)
    return d


@nb.njit(parallel=True, fastmath=True)
def field(P, T, G, M, D, KN, S, E, O, R):
    o = np.empty(len(P))
    for i in nb.prange(len(P)): o[i] = whale(T, G, M, D, KN, S, E, O, R, P[i, 0], P[i, 1], P[i, 2])
    return o


@nb.njit(parallel=True, fastmath=True)
def traits(P, T, G, M, D, E, O, R):
    """What the mesher must know about each point. Pleats: line coordinate, metres per unit, depth; whole numbers are crest, shoulder, groove,
    shoulder, crest .. and the right side is negative. Then for the mouth, the wing rims, the eyelids and the blowholes: signed distance to
    the crease and whether it exists there. Last, how far it is outside the bare body."""
    o = np.zeros((len(P), 12))
    for i in nb.prange(len(P)):
        x, y, z = P[i]; side = x; x = abs(x); up = look(M, 30, z, y) if z > 30.5 else -99.; d = body(T, x, y, z)
        o[i, 11] = d; u, deep = pleat(T, G, x, y, z, up); k = int(u); u -= k; w = 1 if abs(u - .5) < SHOULDER_AT else 0; m = .5 - SHOULDER_AT if w == 0 else SHOULDER_AT
        u = 4 * k + (2 + (u - .5) / m if w else u / m if u < .5 else 4 - (1 - u) / m); o[i, 0] = np.copysign(u, side); o[i, 1] = np.hypot(x, y - at(T, C, z)) / at(T, K, z) * m; o[i, 2] = deep if y < 6 else 0.
        if z > 48: jaw, skull = jaws(T, M, d, x, y, z, up); o[i, 3] = jaw - skull; o[i, 4] = abs(up) < 2.5
        if x > 14 and -40 < z < 46: s, xi, eta = flip_local(O, R, x, y, z); o[i, 5] = camber(T, s, xi, eta, FLIPPER); o[i, 6] = d > 2
        elif z < -66: o[i, 5] = camber(T, x, -z, y - .8, FLUKE); o[i, 6] = d > 2
        elif -52 < z < -30 and y > 8: o[i, 5] = side; o[i, 6] = d > .4 and look(D, -66, z, y) < 1
        if abs(z - E[3, 2]) < 8 and x > 8: a, b, n, al = almond(E, x, y, z); r = np.sqrt(a * a + b * b + n * n) - EYE_R; o[i, 7] = r - .8 + al; o[i, 8] = n > 0 and al < 1.2
        if abs(z - GUARD) < 6 and y > 6: o[i, 9] = crown(T, x, z)[1]; o[i, 10] = 1
    return o


def shoot(sdf, o, v):
    """March rays from outside to the surface."""
    o, v = np.array(o, float), np.array(v, float)
    for _ in range(80): o += v * np.clip(sdf(o), -1, 1)[:, None] * .7
    return o


def make_sdf():
    T, M, D = tables(), side_map(MOUTH, 30, 98), side_map(DORSAL, -66, -24); D += np.clip(D / 2.5, 0, 1) * (gaussian_filter(D, 12) - D); row = lambda r, z: np.interp(z, ZZ, T[:, r]); s = KNOBS[:, 0]; le, te = row(FLE, s), row(FTE, s)
    KN = np.c_[KNOBS, le + .75, row(FBEND, s) + row(FTW, s) * (te - le) * .4]; far = np.array([[0, 0, 0]] * 3 + [[0, 0, 1e4]], float)
    bind = lambda S, E: lambda P, G=GROOVE_END: field(np.ascontiguousarray(P, float), T, G, M, D, KN, S, E, SHOULDER, FLIP)
    bare = bind(np.zeros((0, 4)), far); w = np.array(WARTS); t = np.radians(w[:, 1]); v = np.c_[np.cos(t), np.sin(t), 0 * t]
    p = shoot(bare, np.c_[0 * t, row(C, w[:, 0]), w[:, 0]] + v * 30, -v); S = np.c_[p - v * .5 * w[:, 2:], w[:, 2] * 1.08]
    p = shoot(bare, [[30, EYE_AT[1], EYE_AT[0]]], [[-1, 0, 0]]); n = gradient(bare, p, 1.5)[0] + [0, -.12, .16]; n /= np.linalg.norm(n)
    f = np.array([0, -.16, 1]); f -= n * (f @ n); f /= np.linalg.norm(f); u = np.cross(n, f); E = np.stack([f, u * np.sign(u[1]), n, p[0] - n * (EYE_R - .45)])
    return bind(S, E), lambda P: traits(np.ascontiguousarray(P, float), T, GROOVE_END, M, D, E, SHOULDER, FLIP).T, T, dict(eye=E[3], gaze=n, warts=S, knobs=KN)


# ---------------------------------------------------------------- crease-aware isotropic remeshing
def edge_table(F, n):
    """Every edge once (a < b, sorted) with the corners facing it and its two triangles: t runs a->b, r runs b->a."""
    a, b, c = F.T.ravel(), F[:, [1, 2, 0]].T.ravel(), F[:, [2, 0, 1]].T.ravel(); t = np.tile(np.arange(len(F)), 3)
    key = np.minimum(a, b) * n + np.maximum(a, b); i, j = np.lexsort((a > b, key)).reshape(-1, 2).T
    assert (key[i] == key[j]).all() and (a[i] < b[i]).all() and (a[j] > b[j]).all(), 'not a closed oriented manifold'
    return a[i], b[i], c[i], c[j], t[i], t[j]


def unpinch(V, F):
    """Surface nets weld two sheets that cross the same cell. Shrink such edges to a point, then give each sheet its own copy of it."""
    n = len(V); e = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1); u, c = np.unique(e, axis=0, return_counts=True); u = u[c > 2]
    F = connected_components(sp.coo_matrix((np.ones(len(u)), u.T), (n, n)), False)[1][F]; W = np.empty((F.max() + 1, 3)); W[connected_components(sp.coo_matrix((np.ones(len(u)), u.T), (n, n)), False)[1]] = V
    F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 2] != F[:, 0])]
    a, b, *_, t, r = edge_table(F, len(W)); corner = lambda f, v: f * 3 + (F[f] == v[:, None]).argmax(1)
    lab = connected_components(sp.coo_matrix((np.ones(2 * len(a)), (np.r_[corner(t, a), corner(t, b)], np.r_[corner(r, a), corner(r, b)])), (F.size, F.size)), False)[1]
    X = np.empty((lab.max() + 1, 3)); X[lab] = W[F.ravel()]
    return X, lab.reshape(-1, 3)


def split_edges(V, F, cr, a, b, t):
    """New vertex on each listed edge (a < b, lexicographic order) at parameter t. It lies on a crease only if both ends do."""
    n = len(V); key = a * n + b; W = np.r_[V, V[a] + (V[b] - V[a]) * t[:, None]]; cr = np.r_[cr, np.where(cr[a] == cr[b], cr[a], 0)]
    p, q = F, F[:, [1, 2, 0]]; k = np.minimum(p, q) * n + np.maximum(p, q); i = np.minimum(np.searchsorted(key, k), len(key) - 1)
    m = np.where(key[i] == k, n + i, -1); hit = m >= 0; c = hit.sum(1)
    first = np.where(c == 2, (~hit).argmax(1) + 1, hit.argmax(1))[:, None]; r = (first + np.arange(3)) % 3
    (x, y, z), (e, f, g) = np.take_along_axis(F, r, 1).T, np.take_along_axis(m, r, 1).T; o = [F[c == 0]]
    tri = lambda s, *v: o.append(np.stack(v, 1)[s])
    s = c == 1; tri(s, x, e, z); tri(s, e, y, z)
    s = c == 2; tri(s, e, y, f); d = np.linalg.norm(W[x] - W[f], axis=1) < np.linalg.norm(W[e] - W[z], axis=1)
    tri(s & d, x, e, f); tri(s & d, x, f, z); tri(s & ~d, x, e, z); tri(s & ~d, e, f, z)
    s = c == 3; tri(s, x, e, g); tri(s, e, y, f); tri(s, g, f, z); tri(s, e, f, g)
    return W, np.concatenate(o), cr


@nb.njit
def cross3(a, b, c):
    u0 = b[0] - a[0]; u1 = b[1] - a[1]; u2 = b[2] - a[2]; v0 = c[0] - a[0]; v1 = c[1] - a[1]; v2 = c[2] - a[2]
    return np.array((u1 * v2 - u2 * v1, u2 * v0 - u0 * v2, u0 * v1 - u1 * v0))


@nb.njit
def flip_pass(V, F, cr, a, b, c, d, t, r):
    """Delaunay flips, one per triangle and pass; crease edges are untouchable."""
    n = len(V); busy = np.zeros(len(F), nb.boolean); val = np.zeros(n, np.int64); done = 0
    for v in F.ravel(): val[v] += 1
    have = set([x * n + y for x, y in zip(a, b)])
    for i in range(len(a)):
        p, q, x, y = a[i], b[i], c[i], d[i]
        if busy[t[i]] or busy[r[i]] or (cr[p] and cr[p] == cr[q] and cr[x] != cr[p] and cr[y] != cr[p]) or val[p] < 4 or val[q] < 4 or min(x, y) * n + max(x, y) in have: continue
        A, B, X, Y = V[p], V[q], V[x], V[y]
        cx = np.dot(A - X, B - X); cy = np.dot(A - Y, B - Y); n0 = cross3(A, B, X); n1 = cross3(B, A, Y); sx = np.sqrt((n0 ** 2).sum()); sy = np.sqrt((n1 ** 2).sum())
        if sx * cy + cx * sy > -1e-3 * sx * sy: continue
        m = n0 + n1; m /= np.sqrt((m ** 2).sum()); k0 = cross3(A, Y, X); k1 = cross3(Y, B, X)
        if np.dot(k0, m) < .7 * np.sqrt((k0 ** 2).sum()) or np.dot(k1, m) < .7 * np.sqrt((k1 ** 2).sum()): continue
        F[t[i]] = (p, y, x); F[r[i]] = (y, q, x); busy[t[i]] = busy[r[i]] = True; have.add(min(x, y) * n + max(x, y)); val[p] -= 1; val[q] -= 1; val[x] += 1; val[y] += 1; done += 1
    return done


@nb.njit
def collapse_pass(V, F, cr, a, b, L):
    """Merge short edges, listed shortest first. One-rings of a merge are frozen for the rest of the pass."""
    n = len(V); start = np.zeros(n + 1, np.int64)
    for v in F.ravel(): start[v + 1] += 1
    start = np.cumsum(start); fill = start.copy(); ring = np.empty(F.size, np.int64)
    for i in range(len(F)):
        for v in F[i]: ring[fill[v]] = i; fill[v] += 1
    lock = np.zeros(n, nb.boolean); stamp = np.full(n, -1); to = np.arange(n)
    for i in range(len(a)):
        p, q = a[i], b[i]
        if lock[p] or lock[q] or (cr[p] and cr[q] and cr[p] != cr[q]): continue
        if cr[q] and not cr[p]: p, q = q, p
        for j in ring[start[p]:start[p + 1]]:
            for v in F[j]: stamp[v] = i
        common = 0
        for j in ring[start[q]:start[q + 1]]:
            for v in F[j]:
                if stamp[v] == i and v != p and v != q: common += 1
        if common != 4: continue  # each shared neighbour is met twice; more would pinch the surface
        pos = V[p].copy() if cr[p] != cr[q] else (V[p] + V[q]) * .5; ok = True
        for w in (p, q):
            for j in ring[start[w]:start[w + 1]]:
                f = F[j]
                if (f == p).any() and (f == q).any(): continue
                X = V[f[0]], V[f[1]], V[f[2]]; Y = [pos if f[k] == w else X[k] for k in range(3)]
                m0 = cross3(*X); m1 = cross3(Y[0], Y[1], Y[2]); l = np.sqrt((m1 ** 2).sum())
                if np.dot(m0, m1) < .85 * np.sqrt((m0 ** 2).sum()) * l: ok = False
                for k in range(3):
                    e = Y[k] - Y[k - 1]; s = np.dot(e, e)
                    if s > (1.4 * L[w]) ** 2 or s * .25 > l: ok = False
        if not ok: continue
        to[q] = p; V[p] = pos
        for w in (p, q):
            for j in ring[start[w]:start[w + 1]]:
                for v in F[j]: lock[v] = True
    return to


def compact(V, F, cr):
    u, i = np.unique(F, return_inverse=True)
    return V[u], i.reshape(-1, 3), cr[u]


# lines of the mesh: pleats are 12..108, then mouth, wing rims, eyelids and blowholes, each with a companion this far away on both sides
GROUPS, ASIDE = ((60, 0), (121, 3), (124, 5), (127, 7), (130, 9)), np.array([.4, .36, .3, .35])


def engrave(V, F, cr, trait):
    """Put mesh edges on those lines: slide near vertices onto them, then split the edges that still cross, one line per pass."""
    for base, col in GROUPS:
        for go in range(4):
            t = trait(V); q, on = (t[0] + .5, t[2] > .04) if col == 0 else (.5 + np.clip(t[col] / ASIDE[col // 2 - 1], -1.4, 1.4), t[col + 1] > 0)
            m = (cr > 0) & (cr < 120) if col == 0 else abs(cr - base) < 2; q[m] = cr[m] - base + .5; a, b, *_ = edge_table(F, len(V))
            if go == 0: a, b = np.r_[a, b], np.r_[b, a]  # sliding looks from both ends
            k = np.where(q[b] > q[a], np.floor(q[a] - .5) + 1, np.ceil(q[a] - .5) - 1); t = (k + .5 - q[a]) / np.where(q[a] == q[b], 1, q[b] - q[a])  # first line after a
            m = (t > 1e-6) & (t < 1 - 1e-6) & on[a] & on[b]; a, b, t, k = a[m], b[m], t[m], k[m]
            if go and len(a): n = len(V); V, F, cr = split_edges(V, F, cr, a, b, t); cr[n:] = base + k
            if go == 0:
                m = (t < .3) & (cr[a] == 0); a, b, t, k = a[m], b[m], t[m], k[m]; o = np.lexsort((t, a)); a, i = np.unique(a[o], return_index=True); b, t, k = b[o][i], t[o][i], k[o][i]
                V[a] += (V[b] - V[a]) * t[:, None]; cr[a] = base + k
    return V, F, cr


def remesh(V, F, sdf, trait, size, rounds=8):
    """Botsch-Kobbelt loop (split, collapse, flip, relax) towards edge length size(P), with the creases engraved early on."""
    V, F = unpinch(V.astype(float), F.astype(np.int64)); cr = np.zeros(len(V), int)

    def project(V):
        g = gradient(sdf, V, .03); return V - g * np.clip(sdf(V) / np.maximum((g * g).sum(1), .05), -.3, .3)[:, None]

    def on_line(P, ids):
        def off(P): t = trait(P); g = np.maximum(ids - 120, 0) // 3; return np.where(ids < 120, (t[0] - ids + 60) * t[1], np.choose(g, t[3::2]) - (ids % 3 - 1) * ASIDE[g])
        g = gradient(off, P, .02); return P - g * np.clip(off(P) / np.maximum((g * g).sum(1), .05), -.3, .3)[:, None]

    def settle(V, n):
        a, b, *_ = edge_table(F, len(V)); mat = lambda a, b: (lambda A: (A, np.asarray(A.sum(1)).ravel()))(sp.csr_matrix((np.ones(2 * len(a)), (np.r_[a, b], np.r_[b, a])), (len(V),) * 2))
        A, wa = mat(a, b); m = (cr[a] > 0) & (cr[a] == cr[b]); B, wb = mat(a[m], b[m]); line = np.flatnonzero(cr); mid = wb >= 2
        for _ in range(n):
            g = gradient(sdf, V, .1); g /= np.linalg.norm(g, axis=1, keepdims=True) + 1e-9; d = (A @ V) / wa[:, None] - V; d -= g * (d * g).sum(1, keepdims=True)
            d[line] = 0; d[mid] = (B @ V)[mid] / wb[mid, None] - V[mid]; V = V + .5 * d  # crease vertices only slide along their line
            for _ in range(2 if len(line) else 0): V[line] = project(on_line(V[line], cr[line]))
            V = project(V)
        return V

    for it in range(rounds):
        a, b, *_ = edge_table(F, len(V)); L = size(V); m = np.linalg.norm(V[a] - V[b], axis=1) > .68 * (L[a] + L[b])
        if m.any(): V, F, cr = split_edges(V, F, cr, a[m], b[m], np.full(m.sum(), .5))
        for _ in range(3 if it < rounds - 2 else 1):
            a, b, *_ = edge_table(F, len(V)); L = size(V); q = np.linalg.norm(V[a] - V[b], axis=1) / (L[a] + L[b]) * 2; o = np.argsort(q); o = o[q[o] < .74]
            F = collapse_pass(V, F, cr, a[o], b[o], L)[F]; V, F, cr = compact(V, F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 2] != F[:, 0])], cr)
        if it == 2: V, F, cr = engrave(V, F, cr, trait)
        for _ in range(4): flip_pass(V, F, cr, *edge_table(F, len(V)))
        V = settle(V, 3)
    return V, F, cr


def build(h=.7):
    sdf, trait, T, at_ = make_sdf(); mirror = lambda P: np.r_[P, P * [-1, 1, 1]]
    V, F, _ = mesh_sdf(lambda P: sdf(P, GROOVE_END[:0]), [-74, -27, -101], [74, 25, 95], h, relax=3)  # the pleats come later: they would alias here
    tips = SHOULDER + at_['knobs'][:, [0, 2, 3]] @ FLIP; z = np.linspace(-32, -44, 13); crest = np.r_[np.c_[0 * z, 14.05 - .004 * (z + 36) ** 2, z], [[0, 13.1, -46.3], [0, 12.2, -46.9], [0, 11.2, -46.7]]]
    near = [(cKDTree(mirror(p)), r, l) for p, r, l in ((at_['eye'][None] + at_['gaze'] * 1.7, 2.6, .3), (np.array([[1.8, 11.8, GUARD + .8]]), 4.4, .36), (at_['warts'][:, :3], 1.4, .48), (tips, 1.5, .52), (crest, 1.1, .34))]

    def size(P):
        """Wanted edge length: calm skin is coarse, relief is fine, the socket behind the eyeball does not matter."""
        t = trait(P); L = np.where((P[:, 2] < -47) & (abs(P[:, 0]) < 3), .75, 1.3); ramp = lambda x, l, k: np.minimum(L, l + k * np.maximum(x, 0))
        L = ramp(.04 - t[2], .66, 14); L = np.where(P[:, 2] > 46, ramp(-P[:, 1] - 3, .8, .1), L); L = np.where(t[4] > 0, ramp(abs(t[3]) - 1.2, .48, .2), L); L = np.where(t[6] > 0, ramp(abs(t[5]) - .5, .55, .5), L)
        for k, r, l in near: L = ramp(np.minimum(k.query(P, distance_upper_bound=9)[0], 9) - r, l, .16)
        return np.where(np.linalg.norm(np.c_[abs(P[:, 0]), P[:, 1:]] - at_['eye'], axis=1) < EYE_R - .1, .7, L)
    V, F, cr = remesh(V, F, sdf, trait, size)
    N = gradient(sdf, V, .05); N /= np.linalg.norm(N, axis=1, keepdims=True)
    bones, weights = skin(V, trait(V)[11], T)
    return dict(V=V.astype(np.float32), F=F.astype(np.int32), N=N.astype(np.float32), cr=cr.astype(np.uint8), info=dict(bones=bones, **anchors(sdf, T, at_)), **weights)


def ease(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def share(x, joints, r):
    """Weights of a chain of bones along x (decreasing over the joints): each joint is a soft hand-over r wide on both sides."""
    s = np.stack([np.ones_like(x)] + [ease(j + r, j - r, x) for j in joints[1:-1]] + [np.zeros_like(x)], 1); return s[:, :-1] - s[:, 1:]


def skin(V, clear, T):
    """Skeleton, and up to four bones per vertex. Flippers own what stands clear of the body, so they never drag the flank."""
    row = lambda r, x: np.interp(x, ZZ, T[:, r]); x, side = abs(V[:, 0]), V[:, 0] >= 0
    s = np.array(FLIP_JOINTS, float); mid = (row(FLE, s) + row(FTE, s)) / 2; W = SHOULDER + np.c_[s, mid, row(FBEND, s)] @ FLIP
    K = np.array([(a, .8 + row(KLIFT, a), z) for a, z in FLUKE_JOINTS]); S = np.array([(0, row(C, z), z) for z in SPINE]); R = [-1, 1, 1]
    bones = [dict(name=f'{n}{i}', parent=i - 1 + first if i else root, head=J[i].round(3).tolist(), tail=J[i + 1].round(3).tolist())
             for n, J, first, root in (('spine', S, 0, -1), ('flipL', W, 12, 2), ('flipR', W * R, 16, 2), ('flukeL', K, 20, 11), ('flukeR', K * R, 22, 11)) for i in range(len(J) - 1)]
    fin = ease(.2, 8, clear) * (x > 9) * (abs(V[:, 2] - 3) < 43); tail = ease(0, 1, (-V[:, 2] - 72) / 10 + np.maximum(x - 2.5, 0) / 9) * (V[:, 2] < -60); left = ease(-5, 5, V[:, 0])[:, None]
    span = (np.c_[x, V[:, 1:]] - SHOULDER) @ FLIP[0]; f = share(-span, -s, 7) * fin[:, None]; k = share(-x, -K[:, 0], 8) * tail[:, None]
    w = np.concatenate([share(V[:, 2], SPINE, 9) * (1 - fin - tail)[:, None], f * side[:, None], f * ~side[:, None], k * left, k * (1 - left)], 1)
    bi = np.argsort(-w, 1, kind='stable')[:, :4]; bw = np.take_along_axis(w, bi, 1); part = np.where(tail > .5, 3, np.where(fin > .5, np.where(side, 1, 2), 0))
    return bones, dict(part=part.astype(np.uint8), bi=bi.astype(np.uint8), bw=(bw / bw.sum(1, keepdims=True)).astype(np.float32))


def anchors(sdf, T, at_):
    """Places other people need: eyes, blowhole, corner of the mouth, and the profile of the back (half width taken 5 m below its top)."""
    fall = lambda z, x=0: shoot(sdf, np.c_[np.full_like(z, x), np.full_like(z, 40), z], np.tile([0, -1., 0], (len(z), 1)))
    z = np.arange(-60, 71, 2.); top = fall(z)[:, 1]; half = shoot(sdf, np.c_[np.full_like(z, 40), top - 5, z], np.tile([-1., 0, 0], (len(z), 1)))[:, 0]; r = lambda v: np.round(v, 3).tolist()
    hole = fall(np.array([GUARD + .7])); up = gradient(sdf, hole + [0, .5, 0], 2.)[0]; up /= np.linalg.norm(up); y, zc = MOUTH[3][1], MOUTH[3][0]
    return dict(eyes=[dict(center=r(at_['eye'] * m), radius=EYE_R, dir=r(at_['gaze'] * m)) for m in ([1, 1, 1], [-1, 1, 1])], blowhole=dict(pos=r(hole[0]), dir=r(up)),
                mouthCorner=r(shoot(sdf, [[30, y, zc]], [[-1, 0, 0]])[0]), ridge=[[float(a), *r(np.array([b, c]))] for a, b, c in zip(z, top, half)])


if __name__ == '__main__':
    t = time.time(); d = build(); info = d.pop('info'); d.pop('cr'); V, F = d['V'], d['F']; n = len(F)
    assert len(V) - n // 2 == 2 and 55e3 <= n <= 9e4, ('one closed skin of 55-90k triangles', n)
    assert abs(d['bw'].sum(1) - 1).max() < 1e-5 and d['bi'].max() == len(info['bones']) - 1
    dry = V[V[:, 1] > V[:, 1].max() - 5]; size = np.ptp(dry, 0); assert 90 < size[2] < 110 and 24 < size[0] < 28 and dry[:, 2].min() > -36, ('the island', size)
    OUT.mkdir(exist_ok=True); np.savez_compressed(OUT / 'whale.npz', **d); json.dump(info, open(OUT / 'whale.json', 'w')); print('whale', n, 'tris, island', size.round(1), round(time.time() - t, 1), 's')

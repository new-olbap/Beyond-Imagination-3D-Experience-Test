"""Three old plum trees (ume) as porcelain sculptures, their blossom and a falling petal.

    python tools/assets/trees.py [tree0 tree1 tree2 blossom petal]

Gestures (trunk, limbs, roots) are authored control points. Boughs, shoots and spurs leave at the elbows, carrying on
the direction the wood had before it turned, each one picked among random candidates for the clearest air around it.
Thick wood (trunk, roots, limbs) is one closed mesh of a distance field; thin wood is swept tubes that start inside it.
"""
import json, sys, time
from itertools import permutations
from pathlib import Path
from types import SimpleNamespace as NS
import numba as nb
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sdfmesh import gradient, mesh_sdf

OUT = Path(__file__).resolve().parent / 'base'
UP = np.array([0., 1, 0])
THIN = .09  # wood thinner than this leaves the distance field and becomes a swept tube
FADE = 4    # nodes over which the thick wood sinks into the tube that takes over

# trunk, limbs: x, y, z, radius, seen from +Z with x to the right. roots: azimuth (deg, 0 = +X, 90 = +Z), length, radius.
# hollow: a point on the trunk axis, half width, half height; it runs through the trunk along z. cell: mesh size on the trunk.
TREES = {
    'tree0': dict(  # Kaze: reclines away from the wind, one low limb dips and snaps back up
        seed=8, trop=(1, .3, 0), spread=.24, twist=-1.4, cell=.067,
        trunk=[(-.15, -.45, 0, .66), (.12, .3, .03, .6), (.8, .95, .1, .5), (1.5, 1.6, .08, .44), (1.3, 2.6, -.1, .38), (1.75, 3.45, -.2, .33),
               (2.9, 3.8, -.05, .28), (3.75, 4.7, .1, .22), (5.0, 4.95, .2, .17), (5.65, 5.6, .15, .12), (6.8, 5.75, .05, .07)],
        limbs=[
            [(1.25, 1.3, .12, .2), (1.75, 1.8, .35, .24), (2.75, 1.9, .85, .21), (3.7, 1.25, 1.2, .18), (4.8, 1.2, 1.35, .15), (5.35, 2.05, 1.3, .12), (6.5, 2.15, 1.1, .08), (7.2, 2.6, 1.0, .05)],
            [(1.4, 2.3, -.1, .17), (.95, 3.45, -.35, .22), (.75, 4.2, -.5, .19), (1.45, 5.0, -.6, .16), (2.7, 5.25, -.55, .13), (3.25, 6.1, -.4, .1), (4.6, 6.35, -.25, .06)],
            [(1.75, 3.2, -.15, .16), (2.35, 3.45, -.9, .18), (3.3, 2.95, -1.6, .15), (4.3, 3.3, -2.1, .12), (5.5, 3.05, -2.5, .09), (6.2, 3.5, -2.7, .05)],
            [(1.4, 2.0, 0, .14), (.85, 2.45, .35, .16), (-.15, 2.25, .7, .13), (-.95, 2.8, .85, .11), (-.95, 3.65, .7, .09), (-.1, 4.0, .55, .05)]],
        roots=[(182, 3.8, .3), (222, 2.6, .23), (135, 2.9, .25), (92, 1.9, .2), (278, 2.1, .2), (18, 1.7, .24), (326, 1.8, .2)]),
    'tree1': dict(  # Ryu: a dragon, massive, hollow, limbs turning at right angles
        seed=6, trop=(0, 1, 0), spread=.45, twist=2.4, cell=.083, hollow=(-.34, 1.12, .04, .25, .56),
        trunk=[(.09, -.45, 0, 1.0), (-.05, .35, 0, .93), (-.36, 1.1, .04, .86), (-.09, 1.85, .02, .74), (.47, 2.4, -.05, .56), (1.08, 2.9, -.2, .42),
               (1.22, 3.75, -.4, .34), (2.02, 4.05, -.25, .28), (2.4, 3.4, .15, .24), (3.24, 3.4, .5, .19), (3.67, 4.2, .55, .13), (4.42, 4.4, .45, .07)],
        limbs=[
            [(-.28, 1.4, .05, .34), (-.94, 2.25, .25, .36), (-1.74, 2.25, .6, .31), (-2.21, 1.65, .85, .27), (-3.01, 1.6, .8, .23), (-3.29, 2.4, .5, .19), (-4.04, 2.6, .2, .15), (-4.23, 3.3, 0, .11), (-4.79, 3.5, -.2, .07)],
            [(1.17, 3.55, -.35, .2), (.61, 4.3, -.5, .23), (.89, 5.05, -.35, .19), (0, 5.4, 0, .14), (-.09, 6.05, .2, .1), (-.85, 6.3, .3, .06)],
            [(.09, 2, -.05, .22), (-.33, 3.1, -.25, .24), (-1.27, 3.45, -.45, .2), (-1.36, 4.3, -.55, .15), (-2.21, 4.6, -.45, .11), (-2.4, 5.2, -.35, .07)],
            [(.19, 2, -.2, .2), (.33, 2.75, -1.1, .22), (-.38, 3, -2, .18), (.19, 3.7, -2.6, .13), (0, 4.2, -3.3, .08)],
            [(.23, 2, .15, .2), (.61, 2.55, 1.1, .21), (1.41, 2.4, 1.9, .17), (1.36, 3.15, 2.6, .13), (2.07, 3.4, 3.1, .07)]],
        roots=[(170, 3.6, .34), (208, 2.7, .27), (248, 2.4, .26), (298, 2.9, .28), (345, 2.4, .25), (10, 3.6, .32), (62, 2.6, .26), (118, 2.9, .29)]),
    'tree2': dict(  # Korin: tall, one long double curve
        seed=8, trop=(0, 1, 0), spread=.3, twist=1.7, cell=.062,
        trunk=[(.05, -.45, 0, .56), (-.12, .27, 0, .5), (-.68, 1.03, .03, .43), (-1.21, 1.89, .08, .39), (-1.21, 2.83, .1, .355), (-.58, 3.6, 0, .32),
               (.34, 4.23, -.12, .29), (.92, 5.04, -.1, .25), (.82, 5.94, 0, .2), (.19, 6.57, .1, .155), (-.05, 7.16, .12, .11), (.24, 7.6, .1, .07)],
        limbs=[
            [(-1.21, 2.34, .08, .15), (-1.6, 2.97, .25, .19), (-2.33, 2.97, .5, .16), (-2.86, 2.34, .7, .135), (-3.59, 2.43, .7, .105), (-3.88, 2.97, .55, .06)],
            [(.85, 4.68, -.1, .14), (1.41, 5.36, -.2, .165), (2.13, 5.22, -.45, .14), (2.57, 4.54, -.6, .11), (3.3, 4.64, -.55, .08), (3.64, 5.17, -.45, .05)],
            [(-.15, 3.91, -.05, .14), (-.48, 4.46, -.75, .155), (-1.26, 4.37, -1.45, .125), (-1.75, 4.91, -1.85, .1), (-2.52, 4.91, -2.15, .06)],
            [(-.87, 3.24, .05, .14), (-.29, 3.42, .7, .155), (.48, 3.06, 1.35, .125), (1.07, 3.51, 1.85, .1), (1.84, 3.38, 2.3, .06)],
            [(.85, 5.58, -.05, .12), (.34, 5.99, .35, .13), (-.48, 5.76, .8, .1), (-1.02, 6.25, 1.05, .06)]],
        roots=[(176, 2.6, .22), (226, 2.1, .2), (282, 2.5, .21), (335, 2.0, .2), (14, 2.8, .24), (72, 1.9, .2), (124, 2.4, .22)]),
}


def unit(v): return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)
def ground(p): return -(p[..., 0] ** 2 + p[..., 2] ** 2) / 25  # the island falls away 1 m at 5 m
def tangents(P): return unit(np.gradient(P, axis=0))
def arclen(P): return np.r_[0, np.cumsum(np.linalg.norm(np.diff(P[:, :3], axis=0), axis=1))]


# ------------------------------------------------------------------ curves

def chaikin(C, cut, it=3):
    """Corner cutting; cut < .25 keeps the straight runs and elbows that make plum wood angular."""
    for _ in range(it):
        a, b = C[:-1], C[1:]
        Q = np.stack([a + (b - a) * cut, b - (b - a) * cut], 1).reshape(-1, C.shape[1])
        Q[0], Q[-1] = C[0], C[-1]
        C = Q
    return C


def resample(C, ds):
    s = arclen(C)
    t = np.linspace(0, s[-1], max(3, int(np.ceil(s[-1] / ds)) + 1))
    return np.stack([np.interp(t, s, c) for c in C.T], 1)


def turn(d, axis, a):
    """Rotates vectors (..., 3) about an axis; a may be per vector, shaped (n, 1)."""
    axis = unit(axis)
    return d * np.cos(a) + np.cross(axis, d) * np.sin(a) + axis * (d @ axis)[..., None] * (1 - np.cos(a))


def gnarl(C, rng, amp):
    """Breaks every authored run with an off-axis elbow, alternating sides."""
    out, side = [C[0]], rng.choice([-1, 1])
    for a, b in zip(C[:-1], C[1:]):
        d = b[:3] - a[:3]
        L = np.linalg.norm(d)
        if L > .5:
            m = a + (b - a) * rng.uniform(.4, .62)
            m[:3] += side * L * amp * rng.uniform(.6, 1.3) * unit(np.cross(d, rng.normal(size=3)))
            out.append(m); side = -side
        out.append(b)
    return np.array(out)


def frames(P, twist=0.):
    """Rotation-minimising frame (T, U, B) along a polyline, plus a steady twist in rad/m."""
    T = tangents(P); U = np.empty_like(P)
    u = np.cross(T[0], [.31, .2, .93])
    for i in range(len(P)):
        u = u - T[i] * (u @ T[i]); u /= np.linalg.norm(u); U[i] = u
    a = (twist * arclen(P))[:, None]
    U = U * np.cos(a) + np.cross(T, U) * np.sin(a)
    return T, U, np.cross(T, U)


# ------------------------------------------------------------------ skeleton

def branch(C, kind, d0, ds, cut, Rp=0.):
    """P, R: dense path and radius; D: distance from the root collar; C: its control points; Rp: radius of the parent where it starts."""
    C = np.asarray(C, float); Q = resample(chaikin(C, cut), ds)
    if kind in ('trunk', 'limb'):  # old wood thickens into a knuckle where it turned
        T = tangents(gaussian_filter1d(Q[:, :3], 1.5, axis=0)); k = 3
        bend = np.r_[[0] * k, np.linalg.norm(T[2 * k:] - T[:-2 * k], axis=1), [0] * k]
        Q[:, 3] *= .95 + .22 * gaussian_filter1d(bend, 2.)
    return NS(P=Q[:, :3], R=Q[:, 3], D=d0 + arclen(Q), C=C, kind=kind, Rp=Rp)


def crawl(p, az, L, r, lift, rng):
    """A root meandering over the ground from p, heading az, thinning and finally diving into the soil."""
    n = max(5, round(L / .28)); C = []; f = rng.uniform(0, 6.28, 2); sw = rng.uniform(.5, .85) * rng.choice([-1, 1])
    p = p.copy()
    for k in range(n + 1):
        q = k / n; C.append([p[0], ground(p) + lift * (1 - q) ** 1.4 + .3 * r * np.sin(5.5 * q * L ** .5 + f[1]) * q * (1 - q) - .17 * q ** 3, p[2], .05 + (r - .05) * (1 - q) ** .9])
        h = az + sw * (np.sin(3.6 * k * L / n + f[0]) - np.sin(f[0])) * min(1, 3 * q)
        p = p + np.array([np.cos(h), 0, np.sin(h)]) * L / n
    return np.array(C)


def grow(spec):
    rng = np.random.default_rng(spec['seed']); trop = unit(np.array(spec['trop'], float))
    T = branch(gnarl(np.array(spec['trunk'], float), rng, .06), 'trunk', 0., .08, .2)
    T.D -= T.D[np.argmin(abs(T.P[:, 1]))]
    B = [T]; _, TU, TB = frames(T.P)

    def strand(o, i, j, rho, r):
        """Climbs the trunk from node i to j, twisting, on the side o at node i; rho, r: offset and radius at both ends, in trunk radii."""
        a = np.arctan2(o @ TB[i], o @ TU[i]); q = np.linspace(0, 1, max(3, abs(j - i) // 4 + 1)); k = np.round(i + (j - i) * q).astype(int)
        a = (a + spec['twist'] * (T.D[k] - T.D[i]) / 2)[:, None]
        return np.c_[T.P[k] + (T.R[k] * (rho[0] + (rho[1] - rho[0]) * q ** 2))[:, None] * (np.cos(a) * TU[k] + np.sin(a) * TB[k]), T.R[k] * (r[0] + (r[1] - r[0]) * q)]

    i0 = np.searchsorted(T.D, .6); foot = T.P[i0] * [1, 0, 1]; R0 = T.R[i0]
    for az, L, r in spec['roots']:  # every root goes on up the trunk as a strand
        az = np.radians(az); o = np.array([np.cos(az), 0, np.sin(az)])
        C = crawl(foot + o * R0 * 1.25, az, L - R0 * 1.25, r, .12 + .4 * r, rng)
        up = np.r_[[[*(foot + o * R0 * .98 + [0, .34, 0]), r * 1.08]], strand(o, i0, np.searchsorted(T.D, rng.uniform(1.9, 3.1)), (.76, .3), (.36, .28))]
        b = branch(np.r_[C[::-1], up], 'root', 0., .08, .24); b.D += .3 - b.D[np.argmin(np.linalg.norm(b.P - up[0, :3], axis=1))]; B.append(b)
        for k in range(1 + (L > 2.8)):  # forks
            j = int(len(C) * (.28 + .27 * k)); d = C[j + 1, :3] - C[j - 1, :3]; h = np.arctan2(d[2], d[0]) + (-1) ** k * rng.uniform(.6, .95)
            F = crawl(C[j, :3], h, (1 - j / len(C)) * L * rng.uniform(.55, .8), C[j, 3] * .8, C[j, 1] - ground(C[j]) - .03, rng)
            f = branch(F[::-1], 'root', 0., .08, .24); f.D += b.D[np.argmin(np.linalg.norm(b.P - C[j, :3], axis=1))] - f.D[-1]; B.append(f)
    for L in spec['limbs']:
        L = np.array(L, float); pb = min((b for b in B if b.kind != 'root'), key=lambda b: np.linalg.norm(b.P - L[0, :3], axis=1).min())
        i = np.argmin(np.linalg.norm(pb.P - L[0, :3], axis=1)); C = np.r_[L[:1], gnarl(L[1:], rng, .09)]; d0 = pb.D[i]
        if pb is T:  # a limb is a strand of the trunk before it leaves it
            j = np.searchsorted(T.D, max(.3, T.D[i] - 1.5)); d0 = T.D[j]
            C = np.r_[strand(L[1, :3] - T.P[i], i, j, (.62, .76), (.4, .32))[::-1], C[1:]]
        B.append(branch(C, 'limb', d0, .08, .2))
    cloud = [np.c_[b.P, b.R] for b in B]; ctr = np.array(spec['trunk'], float)[:4, :3].mean(0)

    def pick(cands, reach):
        """The candidate with the clearest air around it, in space and in the front and side silhouettes."""
        X = np.concatenate(cloud)[::2]; best, bs = None, -1e9
        t3, tf, ts = cKDTree(X[:, :3]), cKDTree(X[:, :2]), cKDTree(X[:, 1:3])
        for C, bonus in cands:
            Q = resample(C, .12); Q = Q[len(Q) // 3:]
            s = sum(w * min(d / reach, 1) for w, d in ((1, t3.query(Q[:, :3])[0].min()), (.9, tf.query(Q[:, :2])[0].mean()), (.4, ts.query(Q[:, 1:3])[0].mean())))
            s += bonus - 3 * ((Q[:, 1] - ground(Q[:, :3])).min() < 1.1)
            if s > bs: best, bs = C, s
        return best

    def add(C, kind, b, i, ds, cut):
        B.append(branch(C, kind, b.D[i], ds, cut, b.R[i])); B[-1].parent = b; cloud.append(np.c_[B[-1].P, B[-1].R])

    def shoots(b, i, kind, r0, L, n):
        f = unit(b.P[i] - b.P[max(0, i - 3)]); g = unit(b.P[min(len(b.P) - 1, i + 3)] - b.P[i]); out = []
        for _ in range(n):
            d = unit(f + 1.2 * (f - g) + .8 * unit(rng.normal(size=3)) + .25 * trop)
            if d @ g > .85: continue
            p = b.P[i]; C = [np.r_[p, r0]]
            if kind == 'bough':  # zigzags
                ns = rng.integers(3, 5); ax = unit(np.cross(d, UP) + .6 * rng.normal(size=3)); sg = rng.choice([-1, 1])
                w = np.array([1.15, 1, .85, .7])[:ns]; w = w / w.sum() * L
                for m in range(ns):
                    p = p + d * w[m]; C.append(np.r_[p, r0 + (.034 - r0) * ((m + 1) / ns) ** .75])
                    d = unit(turn(d, ax, sg * rng.uniform(.45, 1.05)) + .22 * trop); sg = -sg
            else:  # a spear: bends once towards the light, then runs almost straight
                gl = unit(trop + spec['spread'] * rng.normal(size=3) * 1.3); m = rng.uniform(.3, .8)
                for q0, q1 in ((0, .12), (.12, .4), (.4, .72), (.72, 1)):
                    p = p + d * (q1 - q0) * L; C.append(np.r_[p, r0 + (.013 - r0) * q1 ** .75])
                    d = unit(d * (1 - m) + gl * m) if q0 == 0 else unit(d + .1 * rng.normal(size=3) + .06 * trop)
            C = np.array(C); e = unit(C[-1, :3] - C[0, :3]); rad = unit((b.P[i] - ctr) * [1, 0, 1])
            out.append((C, .35 * e @ trop + (.35 * e @ rad if kind == 'bough' else 0)))
        return out

    def elbows(b, lo):
        s = (b.D - b.D[0]) / (b.D[-1] - b.D[0])
        return [i for i in (np.argmin(np.linalg.norm(b.P - c, axis=1)) for c in b.C[1:-1, :3]) if s[i] > lo]

    for b in [b for b in B if b.kind in ('trunk', 'limb')]:
        for i in elbows(b, .5 if b.kind == 'trunk' else .3):
            if rng.random() < .7: add(pick(shoots(b, i, 'bough', np.clip(b.R[i] * .6, .045, .088), rng.uniform(.9, 1.9), 40), .7), 'bough', b, i, .07, .17)
    for b in [b for b in B if b.kind != 'root']:
        for i in elbows(b, {'trunk': .55, 'limb': .45}.get(b.kind, .15)):
            for _ in range(rng.choice([0, 1, 2], p=[.12, .63, .25] if b.kind == 'bough' else [.5, .38, .12])):
                L = rng.choice([.4, .75, 1.25, 1.9], p=[.26, .3, .28, .16]) * rng.uniform(.85, 1.15)
                add(pick(shoots(b, i, 'twig', np.clip(b.R[i] * .55, .02, .032), L, 30), .35), 'twig', b, i, .04, .2)
        e = unit(b.P[-1] - b.P[-4])  # the tip forks into its last shoots
        for q in range(2):
            d = unit(e + .5 * rng.normal(size=3) + .3 * trop); L = rng.uniform(.6, 1.4) if q == 0 else rng.uniform(.3, .7)
            p = b.P[-1]; g = unit(d + .5 * trop)
            add([np.r_[p - e * .04, b.R[-1] * (1 - .25 * q)], np.r_[p + d * .2 * L, .024], np.r_[p + (d * .2 + g * .4) * L, .019], np.r_[p + (d * .2 + g * .8) * L, .013]],
                'twig', b, len(b.P) - 1, .04, .2)
    return B


# ------------------------------------------------------------------ thick wood: one signed distance field

@nb.njit(fastmath=True, cache=True)
def grain(th, s, c, a):
    """Carved relief in 0..1: about c broad ridges around the wood with soft valleys between them. Where the girth calls for
    one ridge more or less two patterns cross-fade shortly, so ridges fork and merge instead of thinning out."""
    c = max(c, 3.); n = int(c); f = min(1., max(0., (c - n - .3) / .4)); f = f * f * (3 - 2 * f)
    w = .9 * np.sin(th + .8 * s + a) + .5 * np.sin(2 * th - 1.1 * s + 2.3 * a)
    v = (1 - f) * np.cos(.5 * (n * th + w)) ** 4 + f * np.cos(.5 * ((n + 1) * th + w)) ** 4
    return 1 - v * (.75 + .25 * np.sin(1.5 * s + 2 * np.sin(th + a)))


@nb.njit(parallel=True, fastmath=True, cache=True)
def field(X, W, off, blend, box, K):
    """W: wood nodes (position, radius, frame U, frame B, length, skeleton distance, keel, ridges, relief); K: knots (centre, across, along, out, half axes, depth).
    Returns distance, skeleton distance, radius, angle, length along the branch."""
    out = np.empty((len(X), 5), np.float32)
    for i in nb.prange(len(X)):
        x, y, z = X[i]; gx, gy, gz = x, y, z; calm = 1.
        for k in K:  # the grain parts and flows around every knot like water around a stone
            dx, dy, dz = x - k[0], y - k[1], z - k[2]
            u = dx * k[3] + dy * k[4] + dz * k[5]; v = dx * k[6] + dy * k[7] + dz * k[8]; w = dx * k[9] + dy * k[10] + dz * k[11]
            p = np.sqrt((u / k[12]) ** 2 + (v / k[13]) ** 2)
            e = min(1., max(0., (3.2 - p) / 1.6)) * min(1., max(0., 2 - abs(w) / k[12]))
            s = -u / max(p * p, 1.) * e
            gx += s * k[3]; gy += s * k[4]; gz += s * k[5]; calm *= 1 - e * min(1., max(0., 1.8 - p))
        d = 1e9; dist = 0.; rad = 1.; best = 1e9; bt = 0.; bs = 0.
        for b in range(len(off) - 1):
            bd = 1e9
            for c in range(off[b] // 8, off[b + 1] // 8):  # blocks of 8 nodes, skipped by bounding box
                ex = max(box[c, 0] - x, x - box[c, 3], 0.); ey = max(box[c, 1] - y, y - box[c, 4], 0.); ez = max(box[c, 2] - z, z - box[c, 5], 0.)
                if np.sqrt(ex * ex + ey * ey + ez * ez) > max(min(bd, d + .4), 0.): continue
                for j in range(c * 8, min(off[b + 1] - 1, c * 8 + 8)):
                    p, q = W[j], W[j + 1]
                    ax, ay, az = q[0] - p[0], q[1] - p[1], q[2] - p[2]
                    L2 = ax * ax + ay * ay + az * az; g = (q[3] - p[3]) / np.sqrt(L2); g /= np.sqrt(max(1 - g * g, .1)); t = 0.; up = 0.
                    for _ in range(4 if p[12] + q[12] > 0 else 1):  # closest point of a round cone; roots are swept straight down by the keel
                        ux, uy, uz = x - p[0], y + up - p[1], z - p[2]
                        t = (ux * ax + uy * ay + uz * az) / L2
                        t += g * np.sqrt(max(ux * ux + uy * uy + uz * uz - t * t * L2, 0.) / L2); t = min(1., max(0., t))
                        up = min(max(p[1] + t * ay - y, 0.), p[12] + t * (q[12] - p[12]))
                    qx, qy, qz = x - p[0] - t * ax, y + up - p[1] - t * ay, z - p[2] - t * az
                    e = np.sqrt(qx * qx + qy * qy + qz * qz) - p[3] - t * (q[3] - p[3])
                    if e < bd: bd = e; bj = j; tt = t
            if bd > d + .4: continue
            p, q, t = W[bj], W[bj + 1], tt
            qx, qy, qz = gx - p[0] - t * (q[0] - p[0]), gy - p[1] - t * (q[1] - p[1]), gz - p[2] - t * (q[2] - p[2])
            th = np.arctan2(qx * (p[7] + t * (q[7] - p[7])) + qy * (p[8] + t * (q[8] - p[8])) + qz * (p[9] + t * (q[9] - p[9])),
                            qx * (p[4] + t * (q[4] - p[4])) + qy * (p[5] + t * (q[5] - p[5])) + qz * (p[6] + t * (q[6] - p[6])))
            r = p[3] + t * (q[3] - p[3]); s = p[10] + t * (q[10] - p[10]); D = p[11] + t * (q[11] - p[11])
            bd -= (p[14] + t * (q[14] - p[14])) * calm * (grain(th, s, p[13] + t * (q[13] - p[13]), 1.7 * b) - .66)
            if bd < best: best = bd; bt = th; bs = s
            k = blend[b]; h = max(k - abs(d - bd), 0.) / k if d < 1e8 else 0.
            w = 1. if bd < d else 0.; w += (.5 - w) * h
            d = min(d, bd) - h * h * k * .25; dist += (D - dist) * w; rad += (r - rad) * w
        for k in K:  # a hollow, and a lip of callus centred on the curve where it cuts the bark
            dx, dy, dz = x - k[0], y - k[1], z - k[2]; a, bb, dp = k[12], k[13], k[14]
            u = dx * k[3] + dy * k[4] + dz * k[5]; v = dx * k[6] + dy * k[7] + dz * k[8]; w = dx * k[9] + dy * k[10] + dz * k[11]
            if abs(u) > 3 * a or abs(v) > 3 * bb or w > 3 * a or w < -dp - a: continue
            m = min(a, bb); p2 = np.sqrt((u / a) ** 2 + (v / bb) ** 2); e = (p2 - 1) * m / max(p2, .4) * (.6 + .4 * p2)
            if w > -2.5 * m:
                lip = np.sqrt(e * e + d * d) - .42 * m
                h = max(.5 * m - abs(d - lip), 0.) / (.5 * m); d = min(d, lip) - h * h * m * .125
            c = (np.sqrt((u / (.8 * a)) ** 2 + (v / (.84 * bb)) ** 2 + (min(w, 0.) / dp) ** 2) - 1) * .8 * m
            h = max(.25 * m - abs(d + c), 0.) / (.25 * m); d = max(d, -c) + h * h * m * .0625
        f = -(x * x + z * z) / 25 - .42 - y; h = max(.08 - abs(d - f), 0.) / .08; d = max(d, f) + h * h * .02  # flat underside, .42 m in the ground
        out[i, 0] = d; out[i, 1] = dist; out[i, 2] = rad; out[i, 3] = bt; out[i, 4] = bs
    return out


def wood(B, spec):
    """Packs trunk, roots, limbs and the collars of the boughs for field(). Sets b.cut, the node where the tube starts."""
    W, off, blend, pitch = [], [0], [], 4.7 * spec['cell']  # ridges as fine as the mesh can carry
    for b in B:
        P, R, n, b.cut = b.P, b.R, len(b.P), 0
        if b.kind == 'twig' or (b.kind == 'bough' and b.Rp < THIN): continue
        if b.kind == 'bough':
            s = arclen(P); n = np.searchsorted(s, b.Rp + 2.6 * R[0]) + 1; R = R[:n] * np.interp(s[:n], [0, b.Rp, s[n - 1]], [1.45, 1.15, .5])
        elif b.kind != 'root' and R[-1] < THIN:
            n -= np.argmax(R[::-1] >= THIN); b.cut = n - FADE; R = np.r_[R[:b.cut], R[b.cut:n] * np.linspace(1, .5, FADE)]
        P = P[:n]; _, U, V = frames(P, {'trunk': 0, 'root': .5}.get(b.kind, .7) * np.sign(spec['twist'])); girth = gaussian_filter1d(R, 8.)
        relief = np.minimum(.3 * R, .25 * pitch) * np.clip((R - .07) / .08, 0, 1)  # dies out before the wood becomes a tube
        keel = np.clip((.6 - P[:, 1] + ground(P)) / .3, 0, 1) * .8 if b.kind == 'root' else np.zeros(n)
        if b.kind == 'trunk': R = R * np.interp(b.D[:n], [0, 1.6, 3], [.74, .78, 1])  # the strands make up the girth
        w = np.c_[P, R, U, V, arclen(P), b.D[:n], keel, 2 * np.pi * girth / pitch, relief]
        w = np.r_[w, np.repeat(w[-1:], -n % 8, 0)]; w[n:, :3] += np.arange(1, len(w) - n + 1)[:, None] * 1e-4  # pad to blocks of 8
        W.append(w); off.append(off[-1] + len(w)); blend.append({'trunk': .1, 'limb': .18}.get(b.kind, .12))
    W = np.concatenate(W); r = W[:, 3:4]; lo, hi = W[:, :3] - r, W[:, :3] + r; lo[:, 1] -= W[:, 12]
    nx = np.minimum(np.arange(len(W)) + 1, len(W) - 1); lo, hi = np.minimum(lo, lo[nx]), np.maximum(hi, hi[nx])
    return W, np.array(off), np.array(blend), np.c_[lo.reshape(-1, 8, 3).min(1), hi.reshape(-1, 8, 3).max(1)]


def knots(B, W4, rng, spec):
    """Old wounds: where thick wood turned, the leader it lost leaves a knot on the outside of the bend."""
    K = np.empty((0, 15))
    def scar(P, o, t, a, b, dp):
        o = unit(o); t = unit(t - o * (t @ o)); q = np.arange(1.6, 0, -.01)[:, None]
        d = field(P + o * q, *W4, np.empty((0, 15)))[:, 0]
        return np.r_[P + o * q[np.argmax(d < 0)], np.cross(o, t), t, o, a, b, dp]
    if 'hollow' in spec:  # two openings whose cavities meet in the middle of the trunk
        *c, a, b = spec['hollow']; o = np.array([.12, 0, 1]); t = np.array([.42 * np.sign(spec['twist']), 1, 0])
        K = np.array([scar(np.array(c), o, t, a, b, 1.7), scar(np.array(c), -o, t, a * 1.1, b * .9, 1.7)])
    for b in B:
        if b.kind not in ('trunk', 'limb'): continue
        for c in b.C[2:-2, :3]:
            i = np.argmin(np.linalg.norm(b.P - c, axis=1)); f = unit(b.P[i] - b.P[max(i - 4, 0)]); g = unit(b.P[min(i + 4, len(b.P) - 1)] - b.P[i])
            if b.R[i] < .24 or b.P[i, 1] < .8 or f @ g > .95 or any(np.linalg.norm(k[:3] - b.P[i]) < 1.3 for k in K): continue
            a = np.clip(.5 * b.R[i], .15, .21); k = scar(b.P[i], f - g + .25 * rng.normal(size=3), f + g, a, a * rng.uniform(1.15, 1.6), a)
            if np.linalg.norm(k[:3] - b.P[i]) < 1.3 * b.R[i]: K = np.r_[K, [k]]  # not in a crotch
    return K


def watertight(F):
    return (np.unique(np.sort(np.r_[F[:, :2], F[:, 1:], F[:, ::2]], 1), axis=0, return_counts=True)[1] == 2).all()


def unpinch(V, F):
    """Surface nets give one vertex to two sheets that pass through the same cell. Edges with four faces get one midpoint per
    sheet, each sheet closing on its own wood; then every fan of faces gets its own copy of the vertex, pulled into the fan."""
    E, n = np.unique(np.sort(np.r_[F[:, :2], F[:, 1:], F[:, ::2]], 1), axis=0, return_counts=True)
    for a, b in E[n > 2]:
        i = np.flatnonzero((F == a).any(1) & (F == b).any(1)); fwd = F[i, (np.argmax(F[i] == a, 1) + 1) % 3] == b; c = V[F[i].sum(1) - a - b]
        d = unit(V[b] - V[a]); u = unit(np.cross(d, [.31, .2, .93])); th = np.arctan2((c - V[a]) @ np.cross(d, u), (c - V[a]) @ u); A = np.flatnonzero(fwd)
        for p, q in zip(A, min(permutations(np.flatnonzero(~fwd)), key=lambda B: ((th[A] - th[list(B)]) % 6.2832).sum())):  # wood is clockwise of a face running a -> b
            M = len(V); V = np.r_[V, [.425 * (V[a] + V[b]) + .075 * (c[p] + c[q])]]
            for f in i[[p, q]]: F = np.r_[F, [np.where(F[f] == a, M, F[f])]]; F[f] = np.where(F[f] == b, M, F[f])
    a, b = F.ravel(), F[:, [1, 2, 0]].ravel(); nxt = lambda c: c // 3 * 3 + (c + 1) % 3
    p, q = np.argsort(np.minimum(a, b) * len(V) + np.maximum(a, b), kind='stable').reshape(-1, 2).T  # the corners where both halves of an edge start
    k, l = connected_components(coo_matrix((np.ones(2 * len(p)), (np.r_[p, nxt(p)], np.r_[nxt(q), q])), (len(a), len(a))), False)
    W, C = np.empty((k, 3)), np.zeros((k, 3)); W[l] = V[a]; np.add.at(C, l, np.repeat(V[F].mean(1), 3, 0)); C /= np.bincount(l)[:, None]
    m = np.zeros(k, bool); m[l] = np.bincount(np.unique(np.c_[a, l], axis=0)[:, 0], minlength=len(V))[a] > 1; W[m] += .15 * (C - W)[m]
    F = l.reshape(-1, 3); l = connected_components(coo_matrix((np.ones(2 * len(F)), (np.r_[F[:, 0], F[:, 1]], np.r_[F[:, 1], F[:, 2]])), (k, k)), False)[1]
    used, F = np.unique(F[l[F[:, 0]] == np.bincount(l).argmax()], return_inverse=True); return W[used], F.reshape(-1, 3)  # crumbs of thin tips are dropped


def sculpt(W4, K, h, c, near=1.7, power=.65):
    """Meshes the field in a warped space: true size within `near` of c, cells growing with distance along the limbs, and
    everything below ground squeezed 3:1, so that the triangles go to the trunk."""
    f = lambda X: field(np.ascontiguousarray(X, np.float64), *W4, K)[:, 0]
    q = 1 / power - 1
    def world(X):
        d = X - c; X = c + d * np.maximum(np.linalg.norm(d, axis=1, keepdims=True) / near, 1) ** q; g = ground(X)
        X[:, 1] = np.where(X[:, 1] < g, g + 3 * (X[:, 1] - g), X[:, 1]); return X
    def warped(X):  # divided by the largest local stretch, to stay a lower bound of the distance
        r = np.linalg.norm(X - c, axis=1) / near; Y = world(X); return f(Y) / np.where(r > 1, np.maximum(r, 1) ** q / power, 1) / np.where(Y[:, 1] < ground(Y), 3, 1)
    P = np.concatenate([W4[0][:, :3] + W4[0][:, 3:4] * s for s in np.r_[np.eye(3), -np.eye(3)]]); g = ground(P); P[:, 1] = np.where(P[:, 1] < g, g - .15, P[:, 1])
    d = P - c; P = c + d * np.maximum(np.linalg.norm(d, axis=1, keepdims=True) / near, 1) ** (power - 1)
    V, F, _ = mesh_sdf(warped, P.min(0) - .2, P.max(0) + .2, h)
    V, F = unpinch(world(V.astype(np.float64)), F.astype(np.int64))
    return V, F, unit(gradient(f, V, h * .08))


# ------------------------------------------------------------------ thin wood: swept tubes

def rings(P, R):
    """Greedy thinning of a dense path: a ring only where the wood bends, swells or has run half a metre."""
    keep, s = [0], arclen(P)
    for i in range(2, len(P)):
        a, b = P[keep[-1]], P[i]; m = slice(keep[-1] + 1, i); t = ((s[m] - s[keep[-1]]) / (s[i] - s[keep[-1]]))[:, None]
        if s[i] - s[keep[-1]] > .5 or np.linalg.norm(a + (b - a) * t - P[m], axis=1).max() > max(.35 * R[i], .01) or abs(R[i] / R[keep[-1]] - 1) > .4: keep.append(i - 1)
    return np.array(keep + [len(P) - 1])


def tube(b):
    """Closed tube with smooth normals, from inside the thick wood or the parent's core to a rounded point."""
    s = arclen(b.P); i = b.cut if b.kind != 'spur' else 0; R = b.R.copy()
    if b.cut: R[i:i + FADE] *= np.linspace(.8, 1, FADE)
    elif b.kind != 'spur':
        i = min(np.searchsorted(s, .4 * b.Rp), len(s) - 4)
        if b.kind == 'bough' and b.Rp >= THIN: R *= np.interp(s, [0, b.Rp + R[0], b.Rp + 2 * R[0]], [.8, .85, 1])  # its collar is in the thick wood
        else: R *= 1 + .55 * np.exp(-np.maximum(s - .8 * b.Rp, 0) / (1.6 * R[0]))
    P, R, D = b.P[i:], R[i:], b.D[i:]; k = rings(P, R); s = arclen(P); T, U, V = frames(P); T, U, V, P, R, D, s = T[k], U[k], V[k], P[k], R[k], D[k], s[k]
    n = 9 if R.max() > .07 else 8 if R.max() > .05 else 7 if R.max() > .036 else 6; m = len(P)
    a = (np.arange(n) + .5) * 2 * np.pi / n - np.pi; o = np.cos(a)[None, :, None] * U[:, None] + np.sin(a)[None, :, None] * V[:, None]
    X = np.r_[(P[:, None] + R[:, None, None] * o).reshape(-1, 3), [P[0] - T[0] * R[0] * .4, P[-1] + T[-1] * R[-1] * 1.8]]
    N = np.r_[unit(o - np.gradient(R, s)[:, None, None] * T[:, None]).reshape(-1, 3), [-T[0], T[-1]]]
    i, j = np.meshgrid(np.arange(m - 1), np.arange(n), indexing='ij'); i, j = i.ravel(), j.ravel(); q = (j + 1) % n
    A, B, C, E = i * n + j, i * n + q, (i + 1) * n + q, (i + 1) * n + j; j = np.arange(n); q = (j + 1) % n; l = (m - 1) * n
    F = np.r_[np.c_[A, B, C], np.c_[A, C, E], np.c_[q, j, 0 * j + m * n], np.c_[l + j, l + q, 0 * j + m * n + 1]]
    rep = lambda x: np.r_[np.repeat(x, n), x[0], x[-1]]
    return X, F, N, rep(D), np.c_[np.r_[np.tile(a, m), 0, 0] * rep(R), rep(s)], rep(R)


# ------------------------------------------------------------------ blossoms on the tree

def bloom(B, W4, K, seed):
    """Anchors (position, facing, size, skeleton distance, kind) and the spurs that carry some of them. Every bough has its
    own vigour: some are clouds, some stay bare, so the drawing of the branches remains readable. Young shoots flower node by
    node with buds towards the tip; older wood bears short spurs ending in a bouquet."""
    rng = np.random.default_rng(seed); A, spurs, ctr = [], [], []; vigour = {id(b): rng.choice([.1, .55, 1], p=[.3, .3, .4]) for b in B}
    def flower(p, n, d, kind, size):
        r = (.15, .1, .055)[kind] * size; c = p + n * (.04 + .35 * r)
        if any(np.linalg.norm(c - q) < .62 * (r + w) for q, w in ctr[-80:]): return
        ctr.append((c, r)); A.append((*p, *n, size, d, kind))
    for b in B:
        if b.kind in ('root', 'trunk'): continue
        T, U, V = frames(b.P); s = arclen(b.P); L = s[-1]; out = lambda i, a: np.cos(a) * U[i] + np.sin(a) * V[i]
        if b.kind == 'twig':
            v = vigour[id(b.parent)] if b.parent.kind == 'bough' else vigour[id(b)]
            if rng.random() > v + .12: continue
            x = .4 * b.Rp + rng.uniform(.06, .16) + max(0, L - .9) * rng.uniform(0, .45); a = rng.uniform(0, 6.28); end = L * rng.uniform(.8, 1.)
            while x < end:
                i = np.searchsorted(s, x); q = x / L
                for j in range(rng.choice([1, 2, 3], p=[.45, .4, .15])):
                    e = a + j * 2.2 + rng.normal(0, .25); o = out(i, e); n = unit(o + T[i] * rng.uniform(.1, .7) + UP * .2 + .15 * rng.normal(size=3))
                    kind = rng.choice(3, p=[.8, .13, .07] if q < .55 else [.45, .33, .22] if q < .8 else [.05, .25, .7])
                    flower(b.P[i] + o * b.R[i] * .7, n, b.D[i], kind, rng.uniform(.8, 1.2) if kind == 0 else rng.uniform(.72, 1.))
                a += 2.4; x += rng.uniform(.12, .21) if rng.random() < .85 else rng.uniform(.28, .45)
        else:
            x = (.4 if b.kind == 'limb' else .15) * L + rng.uniform(0, .3)
            while x < L:
                i = np.searchsorted(s, x); x += rng.exponential(.36) / (.35 + vigour[id(b)]) + .15
                if b.R[i] > .16: continue
                e = rng.uniform(0, 6.28); o = unit(out(i, e) + .5 * UP); ln = rng.uniform(.05, .15); g = unit(o + .3 * T[i] + .3 * rng.normal(size=3)); tip = b.P[i] + o * b.R[i] + g * ln
                spurs.append(NS(P=np.array([b.P[i] + o * b.R[i] * .5, tip]), R=np.array([.022, .015]), D=b.D[i] + np.array([0, ln]), kind='spur', cut=0))
                w = unit(np.cross(g, rng.normal(size=3))); k = rng.choice([2, 3, 4, 5], p=[.15, .3, .35, .2]); f = rng.uniform(0, 6.28)
                for j in range(k):
                    z = np.cos(f + j * 6.283 / k) * w + np.sin(f + j * 6.283 / k) * np.cross(g, w); kind = rng.choice(3, p=[.62, .22, .16])
                    flower(tip - g * rng.uniform(0, .03), unit(g * rng.uniform(.3, .9) + z), spurs[-1].D[-1], kind, rng.uniform(.82, 1.25) if kind == 0 else rng.uniform(.75, 1.05))
    A = np.array(A); return A[field(A[:, :3] + A[:, 3:6] * .1, *W4, K)[:, 0] > .05], spurs  # none sunk into the thick wood


# ------------------------------------------------------------------ the flower

PETAL, RING = .15, np.array([.018, .036])  # petal length; radius and height of the ring of hinges on the calyx


def blade(u, a, notch=.1, slim=1.):
    """Front face of a petal lying along +x with its hinge at the origin: ray angle a, fraction u of the ray."""
    rim = np.cos(a) ** .68 * (1 - notch * np.exp(-(a / .17) ** 2))  # round, with a soft notch
    x, z = u * rim * np.cos(a), u * rim * np.sin(a) * slim
    y = .42 * ((x - .46) ** 2 + z ** 2 - .2116) + .022 * np.cos(9.67 * a) * u * (1.6 - u)  # spoon, fluted along the rays
    return PETAL * np.stack([x, y, z], -1)


def petal(rows, wide=1.3, **shape):
    """Closed thin shell; rows: (fraction of the ray, number of rays within +-wide), stitched from the hinge out. Front and back
    meet at the rim in position but keep their own vertices, so the glaze stays crisp there. Returns V, F, N, hinge."""
    uv, F, prev = [(.0, .0)], [], [0]
    for u, n in rows:
        cur = list(range(len(uv), len(uv) + n)); uv += [(u, x) for x in np.linspace(-wide, wide, n)]; i = j = 0
        while i < len(prev) - 1 or j < n - 1:  # advance along whichever row is behind
            if j == n - 1 or (i < len(prev) - 1 and uv[prev[i + 1]][1] <= uv[cur[j + 1]][1]): F.append((prev[i], prev[i + 1], cur[j])); i += 1
            else: F.append((prev[i], cur[j + 1], cur[j])); j += 1
        prev = cur
    u, a = np.array(uv).T; F = np.array(F); e = 1e-3; V = blade(u, a, **shape); w = np.maximum(u, .05)
    N = unit(np.cross(blade(w, a + e, **shape) - blade(w, a - e, **shape), blade(w + e, a, **shape) - blade(w - e, a, **shape)))
    B = V - N * (.006 * np.sqrt((1 - u ** 2) * (1 - (a / wide) ** 2)))[:, None]
    return np.r_[V, B], np.r_[F, F[:, ::-1] + len(V)], np.r_[N, -N], np.tile(np.hypot(V[:, 0], V[:, 2]) / PETAL, 2)


def lathe(rings):
    """Stitches rings of 3D points (single points allowed at both ends), from bottom to top, outward facing."""
    V = np.concatenate(rings); F = []; o = np.cumsum([0] + [len(r) for r in rings])
    for k in range(len(rings) - 1):
        A, B = len(rings[k]), len(rings[k + 1]); i = j = 0
        while i < (A if A > 1 else 0) or j < (B if B > 1 else 0):
            if j >= B or B == 1 or (A > 1 and i < A and i / A <= j / B): F.append((o[k] + i, o[k + 1] + j % B, o[k] + (i + 1) % A)); i += 1
            else: F.append((o[k] + i % A, o[k + 1] + j, o[k + 1] + (j + 1) % B)); j += 1
    return V, np.array(F)
def ring(n, r, y, k=0.):
    a = 2 * np.pi * (np.arange(n) + k) / n; return np.c_[r * np.cos(a), np.full(n, y), r * np.sin(a)]


def flower(rows, wide, stamens):
    """Open pose, base at the origin, facing +Y. Returns V, F, N, part, hinge and the hinge data of the petals."""
    out, hinges, n = [], [], 0
    def put(V, F, N, part, h):
        nonlocal n
        if N is None:
            fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); N = np.zeros_like(V)
            for k in range(3): np.add.at(N, F[:, k], fn)
        out.append((V, F + n, unit(N), np.full(len(V), part, np.uint8), np.broadcast_to(h, len(V)))); n += len(V)
    for i, (daz, dt, sc) in enumerate(((0, 0, 1), (3, 4, 1.03), (-3, -2, .97), (2, 3, 1.02), (-2, -3, .98))):  # no petal is quite like the next
        az = np.radians(72 * i + daz); d = np.array([np.cos(az), 0, np.sin(az)]); V, F, N, h = petal(rows, wide)
        for ax, ang in ((np.array([1., 0, 0]), 9), (np.array([0., 0, 1]), 17 + dt), (UP, -np.degrees(az))):  # pinwheel overlap, rise, azimuth
            V, N = turn(V, ax, np.radians(ang)), turn(N, ax, np.radians(ang))
        H = d * RING[0] + UP * RING[1]; put(H + V * sc, F, N, i, h)
        hinges.append(dict(point=H.round(5).tolist(), axis=[round(-d[2], 5), 0, round(d[0], 5)], closed=round(np.radians(96 - dt), 4)))
    star = [ring(10, .03, .033) * np.where(np.arange(10) % 2, .62, 1.75)[:, None] ** [1, 0, 1]] if stamens > 9 else []
    if stamens: V, F = lathe([np.zeros((1, 3)), ring(5, .02, .022), *star, np.array([[0, .037, 0]])]); put(V, F, None, 5, 0.)
    for k in range(stamens):  # a sheaf that opens outwards, one style in the middle
        q = (k / max(stamens - 1, 1)) ** .7; az = k * 2.39996; d = np.array([np.cos(az), 0, np.sin(az)]); t = turn(UP, np.cross(UP, d), np.radians(6 + 46 * q))
        b = d * .011 * q + UP * .034; L = .098 - .026 * q + .012 * np.cos(k * 2.3); sd = np.cross(t, d) if k else np.array([1., 0, 0]); M = np.stack([np.cross(t, unit(sd)), t, unit(sd)])
        if stamens > 9:
            V, F = lathe([ring(3, .0036, 0), np.array([[0, L, 0]])]); put(b + V @ M, np.r_[F, [[0, 1, 2]]], None, 6, V[:, 1] / L)
            V, F = lathe([np.array([[0, -.0088, 0]]), ring(6, .0066, -.0044), ring(6, .0062, .0044, .5), np.array([[0, .0088, 0]])])
        else: V, F = lathe([ring(3, .0115, -.006), np.array([[0, .011, 0]])]); F = np.r_[F, [[0, 1, 2]]]
        put(b + (V + [0, L, 0]) @ M, F, None, 7, 1.)
    if stamens <= 9:  # from afar the sheaf is a cup of light, then a grain of gold
        V, F = lathe([ring(5, .012, .034), ring(5, .036, .085), np.array([[0, .07, 0]])] if stamens else [ring(4, .034, .058), np.array([[0, .085, 0]])]); put(V, F, None, 6 if stamens else 7, 1.)
    return *map(np.concatenate, zip(*out)), hinges


def pose(V, N, part, hinge, js, e):
    """Reference for the vertex shader: the flower at openness e, 0 bud .. 1 open."""
    V, N = V.astype(float), N.astype(float)
    for i, h in enumerate(js['petals']):
        m = part == i; H = np.array(h['point']); a = (h['closed'] * (1 - e) * hinge[m])[:, None]
        V[m] = H + turn((V[m] - H) * (js['closedScale'] + (1 - js['closedScale']) * e), np.array(h['axis']), a); N[m] = turn(N[m], np.array(h['axis']), a)
    m = part >= 6; H = np.array(js['stamenBase']); c = np.array(js['stamenClosed']); V[m] = H + (V[m] - H) * (c + (1 - c) * e)
    return V, N


def blossom():
    out, js = {}, {}
    for l, a in (('l0', ([(.4, 4), (.72, 8), (.92, 13), (1, 21)], 1.3, 14)), ('l1', ([(.62, 3), (1, 5)], 1.15, 7)), ('l2', ([(1, 4)], .95, 0))):
        V, F, N, part, h, petals = flower(*a); f4 = lambda x: np.ascontiguousarray(x, np.float32)
        out |= {f'{l}_V': f4(V), f'{l}_F': F.astype(np.int32), f'{l}_N': f4(N), f'{l}_part': part, f'{l}_hinge': f4(h)}; js.setdefault('triangles', {})[l] = len(F)
    js |= dict(radius=round(float(np.hypot(*out['l0_V'][:, [0, 2]].T).max()), 4), petals=petals, closedScale=.62, stamenBase=[0, .036, 0], stamenClosed=[.3, .6, .3], kinds=[1, .5, 0],
               ease='e = kinds[k] * (1.0 - pow(1.0 - t, 2.2) * cos(3.2 * t))',
               petal='p = point + rotate((p - point) * mix(closedScale, 1.0, e), axis, closed * (1.0 - e) * hinge); n = rotate(n, same)',
               stamen='p = stamenBase + (p - stamenBase) * mix(stamenClosed, vec3(1.0), e)')
    np.savez_compressed(OUT / 'blossom.npz', **out); (OUT / 'blossom.json').write_text(json.dumps(js)); print('blossom', js['triangles'], 'radius', js['radius'])


def falling_petal():
    V, F, N, _ = petal([(.55, 7), (1, 25)], notch=.17, slim=.8); V -= V.mean(0)  # alone against the sky it has to say petal, not pebble
    np.savez_compressed(OUT / 'petal.npz', V=V.astype(np.float32), F=F.astype(np.int32), N=N.astype(np.float32)); print('petal', len(F))


def tree(name):
    spec = TREES[name]; B = grow(spec); W4 = wood(B, spec); K = knots(B, W4, np.random.default_rng(spec['seed']), spec); T = B[0]
    V, F, N = sculpt(W4, K, spec['cell'], T.P[np.searchsorted(T.D, 1.3)]); a = field(V, *W4, K); A, spurs = bloom(B, W4, K, spec['seed'] + 100); nt = len(F), len(V)
    parts = [(V, F, N, a[:, 1], np.c_[a[:, 3] * a[:, 2], a[:, 4]], a[:, 2])]; n = len(V)
    for b in B + spurs:
        if b.kind == 'root' or (b.kind == 'limb' and not b.cut): continue
        t = tube(b); parts.append((t[0], t[1] + n, *t[2:])); n += len(t[0])
    V, F, N, D, uv, rad = map(np.concatenate, zip(*parts)); assert watertight(F); f4 = lambda x: np.ascontiguousarray(x, np.float32)
    np.savez_compressed(OUT / f'{name}.npz', V=f4(V), F=F.astype(np.int32), N=f4(N), dist=f4(D), uv=f4(uv), rad=f4(rad),
                        BP=f4(A[:, :3]), BN=f4(A[:, 3:6]), BS=f4(A[:, 6]), BD=f4(A[:, 7]), BK=A[:, 8].astype(np.uint8))
    top = V[V[:, 1] > 1.2]
    info = dict(lo=V.min(0).round(3).tolist(), hi=V.max(0).round(3).tolist(), canopy=[np.ptp(top[:, 0]).round(2).item(), np.ptp(top[:, 2]).round(2).item()],
                dist=[float(D.min().round(3)), float(D.max().round(3))], triangles=len(F), trunkTriangles=nt[0], trunkVertices=nt[1], blossoms=np.bincount(A[:, 8].astype(int), minlength=3).tolist())
    (OUT / f'{name}.json').write_text(json.dumps(info)); print(name, info)


if __name__ == '__main__':
    nb.set_num_threads(2); OUT.mkdir(parents=True, exist_ok=True)
    for w in sys.argv[1:] or [*TREES, 'blossom', 'petal']:
        t = time.time(); blossom() if w == 'blossom' else falling_petal() if w == 'petal' else tree(w); print('%.1fs' % (time.time() - t))

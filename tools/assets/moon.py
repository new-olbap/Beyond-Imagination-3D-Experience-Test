"""The moon: a thick porcelain shell with craters in low relief and seas left smooth for the painter.
A whale-shaped piece, life size, belongs to somebody else: part 1 = the whale's shards, part 0 = the moon's own.
Unit sphere; +Z faces the visitor. usage: moon.py <whale.npz> <out.bin>"""
import json, os, subprocess, sys
import numpy as np
from scipy.ndimage import distance_transform_edt, map_coordinates, gaussian_filter
from skimage.draw import polygon
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from fracture import build, noise, unit

RADIUS = 130  # metres, as in src/actors/moon.js: the hole is life size
POSE = dict(phase=.6, amp=.55, turn=-.30, arch=-.70, flap=.60, sweep=.05)  # a leap, seen from above its right shoulder
VIEW, ROLL = np.radians([55, 30])  # height of the eye above the flank; head up


def icosphere(n):
    g = (1 + 5 ** .5) / 2; P = unit(np.array([[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]], float))
    T = np.array([[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]])
    V, F = [], []; row = lambda i: i * (n + 1) - i * (i - 1) // 2
    for a, b, c in T:
        o = sum(map(len, V)); ij = np.array([(i, j) for i in range(n + 1) for j in range(n + 1 - i)]); u, v = ij[:, :1] / n, ij[:, 1:] / n; V.append(P[a] * (1 - u - v) + P[b] * u + P[c] * v)
        F += [t for i in range(n) for j in range(n - i) for t in ([(o + row(i) + j, o + row(i + 1) + j, o + row(i) + j + 1)] + ([(o + row(i + 1) + j, o + row(i + 1) + j + 1, o + row(i) + j + 1)] if j < n - i - 1 else []))]
    V = unit(np.concatenate(V)); _, first, inv = np.unique(np.round(V, 6), axis=0, return_index=True, return_inverse=True); return V[first], inv.ravel()[np.array(F)]


def refine(V, F, near):
    """Split every triangle that touches near(points) in four, and its neighbours in two or three so that nothing opens."""
    hot = near(V[F].mean(1)); E = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1); u, inv = np.unique(E, axis=0, return_inverse=True); m = len(F); inv = inv.ravel(); on = np.zeros(len(u), bool); on[inv[np.tile(hot, 3)]] = True
    mid = np.where(on, len(V) + np.cumsum(on) - 1, -1)[inv].reshape(3, m).T; W = np.concatenate([V, unit(V[u[on]].sum(1))]); out = []
    for (a, b, c), (x, y, z) in zip(F, mid):
        k = sum(i >= 0 for i in (int(x), int(y), int(z)))
        if k == 3: out += [(a, x, z), (x, b, y), (z, y, c), (x, y, z)]; continue
        if k == 0: out.append((a, b, c)); continue
        while (x < 0) if k == 1 else (z >= 0): a, b, c, x, y, z = b, c, a, y, z, x
        out += [(a, x, c), (x, b, c)] if k == 1 else [(x, b, y), (a, x, y), (a, y, c)]
    assert len(np.unique(out)) == len(W); return W, np.array(out)


def leap(path):
    """The whale in its last pose, in metres, turned to face the visitor, and the rotation that puts it there."""
    d = np.load(path); V, bi, bw = d['V'].astype(float), d['bi'].astype(int), d['bw'].astype(float); here = os.path.dirname(os.path.abspath(__file__))
    j = json.loads(subprocess.run(['node', f'{here}/pose.mjs', path[:-4] + '.json', json.dumps(POSE)], check=True, capture_output=True, text=True).stdout); T, Q = np.array(j['T']).reshape(-1, 3), np.array(j['Q']).reshape(-1, 4)
    p = 0
    for k in range(bi.shape[1]): q, t = Q[bi[:, k]], T[bi[:, k]]; u = 2 * np.cross(q[:, :3], V); p = p + bw[:, k:k + 1] * (V + q[:, 3:] * u + np.cross(q[:, :3], u) + t)
    z = np.array([-np.cos(VIEW), np.sin(VIEW), 0]); x = unit(np.cross([0, 1., 0], z)); y = np.cross(z, x); c, s = np.cos(ROLL), np.sin(ROLL); R = np.stack([x * c - y * s, y * c + x * s, z]); return p @ R.T, d['F'], R


def quaternion(R):
    w = np.sqrt(max(0, 1 + R[0, 0] + R[1, 1] + R[2, 2])) / 2
    if w > .1: return [(R[2, 1] - R[1, 2]) / (4 * w), (R[0, 2] - R[2, 0]) / (4 * w), (R[1, 0] - R[0, 1]) / (4 * w), w]
    e, v = np.linalg.eigh((R + R.T) / 2); a = v[:, 2]; return [*a, 0.]  # half a turn


def silhouette(P, F, n=1800, pad=1.25):
    """Signed distance in moon radii (positive outside) to the outline of P, centred on the moon."""
    P = P[:, :2] / RADIUS; k = n / 2 / (np.abs(P).max() * pad); im = np.zeros((n, n), bool); Q = P * k + n / 2
    for q in Q[F]: im[polygon(q[:, 1], q[:, 0], (n, n))] = True
    f = gaussian_filter(distance_transform_edt(~im) - distance_transform_edt(im), 3.5) / k  # softened: a potter would not cut tubercles
    return lambda p: map_coordinates(f, [p[:, 1] * k + n / 2, p[:, 0] * k + n / 2], order=1, mode='nearest')


def relief(D, seed=4):
    rng = np.random.default_rng(seed); sea = np.clip((noise(D * 1.55 + 5.2, 3) + .45 * noise(D * 3.4, 8) + .16) * 3.2, 0, 1); sea = sea * sea * (3 - 2 * sea); h = -.009 * sea + .0035 * noise(D * 5, 12) * (1 - sea)
    for k in range(260):
        r = min(.017 * (1 - rng.random()) ** -.62, .17); c = unit(rng.normal(size=3)); x = np.arccos(np.clip(D @ c, -1, 1)) / r; m = x < 2.3; q = x[m]
        if sea[np.argmax(D @ c)] > .5 and r > .03: continue  # the seas drowned the old craters
        bowl = np.where(q < 1, (q * q - 1) * (1 - .12 * noise(D[m] * 14 / r * .1, k)), 0); rim = .34 * np.exp(-((q - 1.04) / np.where(q < 1.04, .13, .42)) ** 2); peak = .30 * np.exp(-(q / .17) ** 2) * (r > .075)
        h[m] = h[m] * (1 - np.clip(1.15 - q, 0, 1)) + (np.maximum(bowl, -.72) * .85 + rim + peak) * r * .16
    return h, sea


def main(whale, out):
    P, W, R = leap(whale); middle = (P.max(0) + P.min(0)) / 2; P = P - middle; f = silhouette(P, W); D, F = icosphere(46)
    for w in (.040, .018): D, F = refine(D, F, lambda p: (p[:, 2] > 0) & (np.abs(f(unit(p)[:, :2])) < w))
    h, sea = relief(D); V = D * (1 + h)[:, None]; e = V[F]; c = np.cross(e[:, 1] - e[:, 0], e[:, 2] - e[:, 0]); N = np.zeros_like(V); [np.add.at(N, F[:, k], c) for k in range(3)]; N = unit(N); assert ((N * D).sum(1) > .3).all(), 'relief folds over'
    cut = np.where(D[:, 2] > 0, f(D[:, :2]), 1.); inside = cut < 0; area = 4 * np.pi * inside.mean(); print(f'whale piece: {inside.mean():.1%} of the moon, length {np.ptp(D[inside][:, 0]) / 2:.2f} diameters')
    d = {'V': V, 'F': F, 'N': N, 'paint': np.c_[sea, sea * 0, sea * 0], 'cut': cut, 'part': inside.astype(float)}
    blows = [(unit(np.array(p, float)), .9) for p in ((-.55, .5, .7), (.7, -.45, .55), (.1, .2, -1))]
    goal = lambda p: .0045 if p[2] > 0 and f(p[None, :2])[0] < 0 else .016 + .022 * min(1, max(0, .5 - p[2]))
    print(build(d, out, goal, .06, .0022, 21, blows, wrap=.5, chips=0, thin=.016, meta={'whale': {'p': (-middle / RADIUS).tolist(), 'q': quaternion(R), 'params': POSE}}))


if __name__ == '__main__': main(*sys.argv[1:3])

"""Lathe-turned vessels: open surfaces (outer wall + foot), given their thickness by the fracture tool."""
import sys, os
import numpy as np
from scipy.interpolate import splprep, splev
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from fracture import build

# (radius, height) control points from the centre of the foot to the lip, in units of the vessel height
PROFILES = {
    'meiping': [(0, .02), (.13, .02), (.15, 0), (.165, .01), (.16, .06), (.15, .18), (.165, .36), (.225, .56), (.285, .74), (.27, .87), (.17, .935), (.095, .95), (.085, .97), (.105, 1.)],
    'moonjar': [(0, .025), (.17, .025), (.19, 0), (.21, .01), (.225, .05), (.35, .2), (.46, .4), (.485, .55), (.44, .74), (.32, .89), (.235, .935), (.225, .96), (.24, 1.)],
    'bottle': [(0, .02), (.12, .02), (.135, 0), (.15, .01), (.155, .04), (.24, .15), (.285, .28), (.26, .42), (.16, .56), (.085, .70), (.066, .82), (.08, .92), (.135, 1.)],
    'bowl': [(0, .08), (.28, .08), (.31, 0), (.36, .02), (.38, .12), (.62, .28), (.88, .55), (1.0, .82), (1.04, 1.)],
}


def lathe(pts, h, cell):
    pts = np.array(pts, float) * h; tck, _ = splprep(pts.T, s=0, k=3); s = np.array(splev(np.linspace(0, 1, 4000), tck)).T; s[:, 0] = np.maximum(s[:, 0], 0)
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(s, axis=0), axis=1))]; m = max(int(L[-1] / cell), 8); t = np.linspace(0, L[-1], m + 1); prof = np.stack([np.interp(t, L, s[:, k]) for k in (0, 1)], 1); prof[0, 0] = 0
    V, UV, rows = [], [], []
    for (r, y), a in zip(prof, t):  # ring vertex count follows the radius so triangles stay even
        n = max(int(round(2 * np.pi * r / cell)), 5) if r > 1e-6 else 1; th = np.arange(n) / n * 2 * np.pi; rows.append((len(V), n)); V += np.c_[r * np.cos(th), np.full(n, y), r * np.sin(th)].tolist(); UV += np.c_[th * prof[:, 0].max() * .5, np.full(n, a)].tolist()
    F = []
    for (a, n), (b, k) in zip(rows, rows[1:]):  # zip two rings of different counts
        i = j = 0
        while i < n or j < k:
            if n > 1 and i < n and (j >= k or (i + 1) / n <= (j + 1) / k): F.append((a + i % n, b + j % k, a + (i + 1) % n)); i += 1
            elif j < k: F.append((a + i % n, b + j % k, b + (j + 1) % k)); j += 1
            else: break
    V, F = np.array(V), np.array(F); c = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); N = np.zeros_like(V); [np.add.at(N, F[:, k], c) for k in range(3)]; N /= np.linalg.norm(N, axis=1, keepdims=True)
    return {'V': V, 'F': F, 'N': N, 'uv': np.array(UV)}


if __name__ == '__main__':
    out = os.path.join(os.path.dirname(__file__), '../../assets')
    for i, (name, p) in enumerate(PROFILES.items()):
        if sys.argv[1:] and name not in sys.argv[1:]: continue
        d = lathe(p, 1, .022); e = d['V'][d['F']]; assert (np.einsum('ij,ij->i', np.cross(e[:, 1] - e[:, 0], e[:, 2] - e[:, 0]), d['N'][d['F'][:, 0]]) >= -1e-9).all()
        k = int(np.argmax(np.linalg.norm(d['V'][:, [0, 2]], axis=1))); hits, area = [(d['V'][k], .5)], .055
        if name == 'moonjar':  # struck on both sides of the way the swallow takes through it (src/actors/vessels.js): splinters there, large plates elsewhere
            hits = [(np.array([.008, .25, -.404]), .34), (np.array([-.009, .77, .438]), .34)]; area = lambda p: .006 + .044 * min(min(np.linalg.norm(p - h[0]) for h in hits) / .5, 1) ** 1.5
        print(build(d, f'{out}/{name}.bin', area, .028, .0028, 11 + i, hits, rings=2, wrap=.55))

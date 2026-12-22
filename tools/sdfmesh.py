"""SDF -> clean, near-uniform triangle mesh (surface nets + tangential relaxation + projection).

sdf: callable (n,3) float array -> (n,) signed distance (negative inside). Needn't be exact, but |grad| ~ 1 helps.
"""
import numpy as np
import scipy.sparse as sp


def _eval(sdf, P, chunk=1_000_000):
    return np.concatenate([np.asarray(sdf(P[i:i + chunk]), np.float32) for i in range(0, len(P), chunk)])


def gradient(sdf, V, eps):
    g = np.empty_like(V)
    for a in range(3):
        d = np.zeros(3); d[a] = eps
        g[:, a] = (_eval(sdf, V + d) - _eval(sdf, V - d)) / (2 * eps)
    return g


def sample_grid(sdf, lo, hi, h, k=6, slack=1.6):
    """Sparse narrow-band sampling: only blocks near the surface are evaluated at full resolution."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    nb = np.ceil((hi - lo) / (h * k)).astype(int)
    n = nb * k + 1
    B = np.stack(np.meshgrid(*[np.arange(m) for m in nb], indexing='ij'), -1).reshape(-1, 3)
    dc = _eval(sdf, lo + (B + .5) * k * h)
    keep = np.abs(dc) < k * h * .87 * slack
    vol = np.full(n, np.nan, np.float32)
    for (i, j, l), d in zip(B[~keep], dc[~keep]):  # sign fill for far blocks
        vol[i * k:(i + 1) * k + 1, j * k:(j + 1) * k + 1, l * k:(l + 1) * k + 1] = d
    need = np.zeros(n, bool)
    for i, j, l in B[keep]:
        need[i * k:(i + 1) * k + 1, j * k:(j + 1) * k + 1, l * k:(l + 1) * k + 1] = True
    idx = np.argwhere(need)
    vol[need] = _eval(sdf, lo + idx * h)
    return vol, lo


def surface_nets(vol, lo, h):
    s = vol < 0
    c = np.zeros(np.array(vol.shape) - 1, np.uint8)
    for a in (0, 1):
        for b in (0, 1):
            for d in (0, 1):
                c += s[a:vol.shape[0] - 1 + a, b:vol.shape[1] - 1 + b, d:vol.shape[2] - 1 + d]
    cells = np.argwhere((c > 0) & (c < 8))
    vid = np.full(c.shape, -1, np.int64); vid[tuple(cells.T)] = np.arange(len(cells))
    acc = np.zeros((len(cells), 3)); cnt = np.zeros(len(cells))
    corners = [(a, b, d) for a in (0, 1) for b in (0, 1) for d in (0, 1)]
    for p in corners:
        for ax in range(3):
            if p[ax]: continue
            q = list(p); q[ax] = 1
            va = vol[tuple((cells + p).T)]; vb = vol[tuple((cells + q).T)]
            m = (va < 0) != (vb < 0)
            t = va[m] / (va[m] - vb[m])
            pt = np.tile(np.array(p, float), (m.sum(), 1)); pt[:, ax] = t
            acc[m] += pt; cnt[m] += 1
    V = lo + (cells + acc / cnt[:, None]) * h
    quads = []
    for ax in range(3):
        u, w = (ax + 1) % 3, (ax + 2) % 3
        sl0 = [slice(1, -1)] * 3; sl0[ax] = slice(0, -1)
        sl1 = [slice(1, -1)] * 3; sl1[ax] = slice(1, None)
        e = np.argwhere(s[tuple(sl0)] != s[tuple(sl1)])
        base = e.copy(); base[:, u] += 1; base[:, w] += 1
        inside = s[tuple(base.T)]
        def cell(du, dw):
            k = base.copy(); k[:, u] += du; k[:, w] += dw
            return vid[tuple(k.T)]
        q = np.stack([cell(-1, -1), cell(0, -1), cell(0, 0), cell(-1, 0)], 1)
        q[~inside] = q[~inside][:, ::-1]
        quads.append(q)
    return V, np.concatenate(quads)


def mesh_sdf(sdf, lo, hi, h, relax=14, lam=.5, final_project=3):
    """Returns V (n,3) f32, F (m,3) i32 outward CCW, N (n,3) f32 analytic normals."""
    vol, lo = sample_grid(sdf, lo, hi, h)
    V, Q = surface_nets(vol, lo, h)
    n = len(V)
    e = np.concatenate([Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]])
    A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)).tocsr(); A = ((A + A.T) > 0).astype(float)
    D = sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
    def project(V, it=1, clampf=.5):
        for _ in range(it):
            g = gradient(sdf, V, h * .05); g2 = np.maximum((g * g).sum(1), 1e-3)
            V = V - g * np.clip(_eval(sdf, V) / g2, -h * clampf, h * clampf)[:, None]
        return V
    for _ in range(relax):
        g = gradient(sdf, V, h * .25); g /= np.linalg.norm(g, axis=1, keepdims=True) + 1e-9
        d = D @ V - V
        V = V + lam * (d - g * (d * g).sum(1, keepdims=True))
        V = project(V)
    V = project(V, final_project)
    a, b, c, d = V[Q[:, 0]], V[Q[:, 1]], V[Q[:, 2]], V[Q[:, 3]]
    m = np.linalg.norm(a - c, axis=1) <= np.linalg.norm(b - d, axis=1)
    F = np.concatenate([np.where(m[:, None], Q[:, [0, 1, 2]], Q[:, [0, 1, 3]]), np.where(m[:, None], Q[:, [0, 2, 3]], Q[:, [1, 2, 3]])])
    N = gradient(sdf, V, h * .08); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    return V.astype(np.float32), F.astype(np.int32), N.astype(np.float32)


if __name__ == '__main__':  # self-check: a unit sphere must be closed, outward-facing and on-radius
    V, F, N = mesh_sdf(lambda p: np.linalg.norm(p, axis=1) - 1, [-1.3] * 3, [1.3] * 3, .08)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    assert ((fn * V[F].mean(1)).sum(1) > 0).all(), 'winding'
    assert abs(np.linalg.norm(V, axis=1) - 1).max() < 1e-3, 'projection'
    assert len(V) - len(F) * 3 // 2 + len(F) == 2, 'not a closed genus-0 surface'
    print('sdfmesh ok', len(V), 'verts')

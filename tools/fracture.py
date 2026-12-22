"""Clean surface mesh (.npz) -> porcelain shards with real thickness, bevels and two-sided gold seams (.bin).

Ceramics do not break into Voronoi cells: each new crack stops on an older one (T-junctions) and cracks run radially and
concentrically around impacts. So the surface is split recursively by slightly curved, noisy cuts.

Every shard becomes: outer glaze + bevel + raw clay wall + inner face, in shard-local coordinates (one rigid body each).
Every crack gets a gold bead, one half per side; its crest is skinned half to each neighbour, so seams stretch when shards part.
"""
import argparse, json, struct, zlib
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree


# ---------------------------------------------------------------- helpers
def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def noise(p, seed):
    """Smooth gradient noise, vectorised, about -1..1."""
    i = np.floor(p).astype(np.int64); f = p - i; u = f * f * f * (f * (f * 6 - 15) + 10); r = 0
    for c in range(8):
        o = np.array([c & 1, c >> 1 & 1, c >> 2 & 1]); q = i + o
        h = (q[:, 0] * 73856093 ^ q[:, 1] * 19349663 ^ q[:, 2] * 83492791 ^ seed * 2654435761) & 0xffffffff
        h = (h ^ h >> 13) * 1274126177 & 0xffffffff; h ^= h >> 16
        g = np.stack([(h & 1023) / 511.5 - 1, (h >> 10 & 1023) / 511.5 - 1, (h >> 20 & 1023) / 511.5 - 1], 1)
        w = np.where(o, u, 1 - u).prod(1); r = r + w * (g * (f - o)).sum(1)
    return r * 1.4


def face_cross(P, F): return np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])


def boundary_edges(F):
    """Directed edges used by exactly one face (interior lies on their left)."""
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); n = F.max() + 1
    k = np.minimum(e[:, 0], e[:, 1]) * n + np.maximum(e[:, 0], e[:, 1])
    _, inv, cnt = np.unique(k, return_inverse=True, return_counts=True)
    return e[cnt[inv] == 1]


def compact(A, F):
    u, inv = np.unique(F, return_inverse=True)
    return A[u], inv.reshape(F.shape)


def islands(A, F):
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]]])
    n, lab = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (len(A), len(A))), False)
    lf = lab[F[:, 0]]
    return [compact(A, F[lf == i]) for i in range(n)] if n > 1 else [(A, F)]


# ---------------------------------------------------------------- splitting
def split(A, F, f, snap=.24):
    """Cut a triangle soup patch along f == 0. Rows of A are vertices, first three columns are the position."""
    A, f = A.copy(), f.astype(float).copy(); f[f == 0] = 1e-12
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); e = np.unique(np.sort(e, 1), axis=0)
    e = e[f[e[:, 0]] * f[e[:, 1]] < 0]
    if not len(e): return None
    fixed = np.zeros(len(A), bool); fixed[boundary_edges(F).ravel()] = True
    t = f[e[:, 0]] / (f[e[:, 0]] - f[e[:, 1]])
    v, o, tt = np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]], np.r_[t, 1 - t]
    m = (tt < snap) & ~fixed[v]; v, o, tt = v[m], o[m], tt[m]
    k = np.lexsort((tt, v)); v, first = np.unique(v[k], return_index=True); o, tt = o[k][first], tt[k][first]
    A[v] += (A[o] - A[v]) * tt[:, None]; f[v] = 0  # slide near vertices onto the crack: no slivers
    e = e[f[e[:, 0]] * f[e[:, 1]] < 0]; n = len(A)
    t = (f[e[:, 0]] / (f[e[:, 0]] - f[e[:, 1]]))[:, None]
    A = np.concatenate([A, A[e[:, 0]] * (1 - t) + A[e[:, 1]] * t]); keys = e[:, 0] * n + e[:, 1]  # sorted: np.unique above
    X = lambda a, b: n + np.searchsorted(keys, np.minimum(a, b) * n + np.maximum(a, b))
    s = np.sign(f)[F]; pos, neg = (s > 0).sum(1), (s < 0).sum(1)
    P, M = [F[neg == 0]], [F[(pos == 0) & (neg > 0)]]
    def rolled(mask, col):
        r = col[mask]; f3 = F[mask]; i = np.arange(len(f3))
        return f3[i, r], f3[i, (r + 1) % 3], f3[i, (r + 2) % 3]
    z, a, b = rolled((pos == 1) & (neg == 1), (s == 0).argmax(1))
    for A1, B1, up in ((P, M, f[a] > 0), (M, P, f[a] < 0)):
        x = X(a[up], b[up]); A1.append(np.c_[z[up], a[up], x]); B1.append(np.c_[z[up], x, b[up]])
    lone = np.where(pos == 1, (s > 0).argmax(1), (s < 0).argmax(1))
    l, a, b = rolled((pos + neg == 3) & (pos > 0) & (neg > 0), lone)
    x, y = X(l, a), X(l, b)
    for A1, B1, up in ((P, M, f[l] > 0), (M, P, f[l] < 0)):
        A1.append(np.c_[l, x, y][up]); B1.append(np.c_[x, a, b][up]); B1.append(np.c_[x, b, y][up])
    P, M = np.concatenate(P), np.concatenate(M)
    if not len(P) or not len(M): return None
    return compact(A, P), compact(A, M)


class Patch:
    def __init__(s, A, F):
        s.A, s.F = A, F; c = face_cross(A[:, :3], F); a = np.linalg.norm(c, axis=1) / 2; s.area = a.sum()
        s.c = (A[F, :3].mean(1) * a[:, None]).sum(0) / max(s.area, 1e-12)
        s.n = c.sum(0) / 2 / max(s.area, 1e-12)  # length 1 = flat, 0 = wraps all the way round


def shatter(V, F, attrs, area, seed, impacts=(), curl=.07, wrap=.62, skip=None, cuts=()):
    """attrs (n,k) are carried along. area: target shard area (scalar or callable(point)). cuts: columns whose zero line is a crack. Returns [(A,F)]."""
    rng = np.random.default_rng(seed); target = area if callable(area) else (lambda p: area)
    whole, done = islands(np.c_[V, attrs], F), []
    for c in cuts: whole = [i for A, G in whole for h in (split(A, G, A[:, c]) or [(A, G)]) for i in islands(*h)]
    todo = [Patch(*p) for p in whole]; crumb = 4e-6 * sum(p.area for p in todo); todo = [p for p in todo if p.area > crumb]  # specks left by a cut
    while todo:
        p = todo.pop(); goal = target(p.c); size = np.sqrt(p.area)
        wrapped = np.linalg.norm(p.n) < wrap and p.area > goal * .5
        # log-normal tolerance gives a natural mix of a few large plates and many small ones
        if (skip is not None and skip(p.A)) or (p.area < goal * np.exp(rng.normal(0, .55)) and not wrapped): done.append((p.A, p.F)); continue
        P = p.A[:, :3]; w, U = np.linalg.eigh(np.cov((P - p.c).T)); best = None
        near = min(impacts, key=lambda q: np.linalg.norm(p.c - q[0])) if len(impacts) else None
        for attempt in range(8):
            if wrapped: d = U[:, 2] * rng.normal(0, .25) + U[:, 1] * rng.normal() + U[:, 0] * rng.normal()
            else:
                m = unit(p.n); a = unit(U[:, 2] - m * (U[:, 2] @ m)); b = np.cross(m, a); r = None
                if near is not None and np.linalg.norm(p.c - near[0]) < near[1]: r = p.c - near[0]; r = r - m * (r @ m)
                if r is not None and np.linalg.norm(r) > size * .3:
                    r = unit(r); q = np.cross(m, r); d = r if abs(a @ r) > abs(a @ q) else q; d = d + rng.normal(0, .12, 3)
                else: th = rng.normal(0, .5); d = a * np.cos(th) + b * np.sin(th)
            d = unit(d); o = p.c + rng.normal(0, .12, 3) * size; q = P - o; s = int(rng.integers(1 << 30)); L = size + 1e-9
            f = q @ d + rng.normal(0, curl) * ((q * q).sum(1) - (q @ d) ** 2) / L + L * curl * noise(P / L * 1.7, s) + L * curl * .16 * noise(P / L * 9, s + 1)
            r = split(p.A, p.F, f)
            if r is None: continue
            parts = [Patch(*i) for h in r for i in islands(*h)]; bal = min(sum(Patch(*h).area for h in (r[0],)), sum(Patch(*h).area for h in (r[1],))) / p.area
            if best is None or bal > best[0]: best = (bal, parts)
            if bal > .3: break
        if best is None or best[0] < .02: done.append((p.A, p.F)); continue
        todo += [q for q in best[1] if q.area > crumb]
    return done


# ---------------------------------------------------------------- shells and seams
def bvh_probe(V, F, N, rays=28, reach=.35, floor=None):
    """Ambient occlusion and local wall thickness of the intact body."""
    import bpy  # noqa: F401  (loads mathutils)
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    t = BVHTree.FromPolygons(V.tolist(), F.tolist()); ext = np.linalg.norm(V.max(0) - V.min(0)); eps = ext * 2e-5; R = ext * reach
    k = (np.arange(rays) + .5) / rays; ph = np.arange(rays) * 2.399963; D = np.c_[np.sqrt(k) * np.cos(ph), np.sqrt(k) * np.sin(ph), np.sqrt(1 - k)]
    a = unit(np.cross(N, np.where(np.abs(N[:, :1]) < .9, [[1., 0, 0]], [[0, 1., 0]]))); b = np.cross(N, a)
    ao, th = np.empty(len(V)), np.empty(len(V)); cast = t.ray_cast
    for i in range(len(V)):
        o = Vector(V[i] + N[i] * eps * 4); w = D[:, :1] * a[i] + D[:, 1:2] * b[i] + D[:, 2:] * N[i]; occ = 0.
        for d in w.tolist():
            h = cast(o, d, R)[3]
            if h is not None: occ += 1 - (h / R) ** .5
            elif floor is not None and d[1] < 0: occ += .5
        ao[i] = 1 - occ / rays
        h = cast(Vector(V[i] - N[i] * eps * 4), (-N[i]).tolist())[3]; th[i] = ext if h is None else h
    return ao, th


def shells(parts, cols, thick, bevel, rings, seed, seam_skip=None):
    """cols: name -> slice into the attribute matrix. Returns vertex/index/seam arrays plus per-shard data."""
    out = {k: [] for k in ('pos', 'nrm', 'shard', 'zone', 'edge', 'src')}; idx = {k: [] for k in ('outer', 'bevel', 'wall', 'inner')}
    seam = {k: [] for k in ('p', 'n', 'd', 'shard', 'lip')}; sidx = []; C, R, SN, AR = [], [], [], []; nv = ns = 0
    for sid, (A, F) in enumerate(parts):
        P, N = A[:, :3], unit(A[:, cols['N']]); T = np.minimum(thick, A[:, cols['th']].ravel() * .36)
        fc = face_cross(P, F); ar = np.linalg.norm(fc, axis=1); c = (P[F].mean(1) * ar[:, None]).sum(0) / ar.sum()
        C.append(c); SN.append(unit(fc.sum(0))); AR.append(ar.sum() / 2); R.append(np.linalg.norm(P - c, axis=1).max() + thick)
        E = boundary_edges(F); bv, einv = np.unique(E, return_inverse=True); E2 = einv.reshape(E.shape); nb = len(bv)
        def emit(p, n, zone, edge, src):
            nonlocal nv
            out['pos'].append(p - c); out['nrm'].append(n); out['shard'].append(np.full(len(p), sid)); out['zone'].append(np.broadcast_to(zone, len(p)))
            out['edge'].append(edge); out['src'].append(src); nv += len(p); return nv - len(p)
        inset = P.copy(); dist = np.full(len(P), 1e9)
        if nb:
            din = np.zeros((nb, 3)); en = unit(np.cross(N[E].mean(1), unit(P[E[:, 1]] - P[E[:, 0]])))
            np.add.at(din, E2[:, 0], en); np.add.at(din, E2[:, 1], en); din = unit(din)
            mit = np.zeros(nb); cnt = np.zeros(nb); np.add.at(mit, E2.ravel(), (np.repeat(en, 2, 0) * din[E2.ravel()]).sum(1)); np.add.at(cnt, E2.ravel(), 1)
            mit = 1 / np.clip(mit / np.maximum(cnt, 1), .6, 1)
            bw = np.minimum(bevel, T[bv] * .4); inset[bv] = P[bv] + din * (bw * mit)[:, None]; dist = cKDTree(P[bv]).query(P)[0]
        o = emit(inset, N, 0, dist, A); idx['outer'].append(F + o)
        if not nb: continue  # a whole twig: nobody will ever see its inside
        i0 = emit(inset - N * T[:, None], -N, 3, dist, A); idx['inner'].append(F[:, ::-1] + i0)
        lipv = A[bv][:, cols['lip']].ravel() > .5; lipe = lipv[E2].all(1); Ab, Nb, Pb = A[bv], N[bv], P[bv]; ou = -din; z0 = np.zeros(nb)
        def strip(a, b, e, key): idx[key].append(np.r_[np.c_[a + e[:, 1], a + e[:, 0], b + e[:, 0]], np.c_[a + e[:, 1], b + e[:, 0], b + e[:, 1]]])
        low = Pb - Nb * (bw * .8)[:, None]; lz = np.where(lipv, 0, 1)
        a = emit(inset[bv], unit(Nb + ou * .45), lz, z0, Ab); b = emit(low, unit(Nb * .55 + ou), lz, z0, Ab); strip(a, b, E2, 'bevel')
        bot = Pb - Nb * (T[bv] - bw * .8)[:, None]; prev = emit(low, ou, np.where(lipv, 0, 2), z0, Ab)
        for r in range(1, rings + 1):
            q = low + (bot - low) * (r / rings)
            if r < rings: q = q + ou * (noise(q / thick * 2.3, seed) * thick * .16 * ~lipv)[:, None]
            cur = emit(q, ou, np.where(lipv, 0, 2), z0 + r / rings, Ab); strip(prev, cur, E2, 'wall'); prev = cur
        a = emit(bot, unit(-Nb * .5 + ou), 3, z0, Ab); b = emit(inset[bv] - Nb * T[bv][:, None], -Nb, 3, z0, Ab); strip(a, b, E2, 'wall')
        e = E2[~lipe]
        if len(e) and not (seam_skip is not None and seam_skip(A)):
            for k, v in (('p', Pb - c), ('n', Nb), ('d', din * mit[:, None]), ('shard', np.full(nb, sid)), ('lip', lipv)): seam[k].append(v)
            sidx.append(e + ns); ns += nb
    cat = lambda d: {k: np.concatenate(v) for k, v in d.items()}
    return cat(out), {k: np.concatenate(v) if v else np.zeros((0, 3), int) for k, v in idx.items()}, cat(seam) if ns else None, np.concatenate(sidx) if sidx else None, np.array(C), np.array(R), np.array(SN), np.array(AR)


def flow(E, P, X, reach):
    """Averages X along the cracks over about `reach` metres (one implicit step of diffusion): a bead of gold ignores the teeth of the fracture."""
    n = len(P); l = np.maximum(np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1), reach * 1e-3); i, j = E.T; k = reach ** 2 / l
    m = np.bincount(np.r_[i, j], np.r_[l, l] / 2, n) + 1e-12; A = coo_matrix((np.r_[k, k, -k, -k], (np.r_[i, j, i, j], np.r_[i, j, j, i])), (n, n)).tocsc() + diags(m).tocsc()
    return splu(A).solve(m[:, None] * X)


def neighbours(seam, C):
    """Shard on the other side of every seam vertex, and junction factor (more than one neighbour close by)."""
    W = seam['p'] + C[seam['shard']]; t = cKDTree(W); k = min(24, len(W)); d, i = t.query(W, k=k); s = seam['shard'][i]; me = seam['shard'][:, None]
    d = np.where(s == me, np.inf, d); j = d.argmin(1); r = np.arange(len(W)); nb = np.where(np.isfinite(d[r, j]), s[r, j], seam['shard'])
    second = np.where(s == nb[:, None], np.inf, d).min(1); L = np.median(np.sort(np.linalg.norm(np.diff(W, axis=0), axis=1))[: len(W) * 9 // 10])
    return nb, np.clip(1.6 - second / (L * 1.6), 0, 1)


# ---------------------------------------------------------------- container
def octa(n):
    n = unit(n); n = n / np.abs(n).sum(1, keepdims=True); f = (1 - np.abs(n[:, [1, 0]])) * np.where(n[:, :2] >= 0, 1, -1)
    return np.where(n[:, 2:] >= 0, n[:, :2], f)


def save_bin(path, meta, arrays):
    """Raw-deflated container: 'PDT1', header length, JSON header, then arrays. Integer arrays are delta + byte-plane coded."""
    head, blobs, off = {}, [], 0
    for k, a in arrays.items():
        a = np.ascontiguousarray(a); a = a.reshape(len(a), -1); raw = a
        if a.dtype.kind in 'iu':
            u = a.view(a.dtype.str.replace('i', 'u')); d = np.diff(u, axis=0, prepend=np.zeros((1, a.shape[1]), u.dtype))
            raw = d.T.copy().view(np.uint8).reshape(-1, a.dtype.itemsize).T
        b = raw.tobytes(); head[k] = {'t': a.dtype.str[1:], 'c': a.shape[1], 'n': len(a), 'o': off, 'd': int(a.dtype.kind in 'iu')}; blobs.append(b); off += len(b)
    j = json.dumps({'meta': meta, 'arrays': head}, separators=(',', ':')).encode(); z = zlib.compressobj(9, zlib.DEFLATED, -15)
    data = z.compress(b'PDT1' + struct.pack('<I', len(j)) + j + b''.join(blobs)) + z.flush(); open(path, 'wb').write(data); return len(data)


def i16(x): return np.clip(np.round(x * 32767), -32767, 32767).astype(np.int16)
def u8(x): return np.clip(np.round(np.asarray(x, float) * 255), 0, 255).astype(np.uint8)


def build(d, out, area, thick, bevel, seed=1, impacts=(), rings=1, chips=.025, curl=.07, wrap=.62, meta=None, ao_floor=None, skip=None, seam_skip=None, extra=None, thin=None):
    """d: npz-like dict, optional field `cut` (n,): a crack runs along its zero line. thin: wall thickness of the shards of part 1. extra(shard dict) may add per-shard arrays. Returns a stats string."""
    V, F, N = d['V'].astype(float), d['F'].astype(np.int64), d['N'].astype(float); n = len(V)
    ao, th = bvh_probe(V, F, N, floor=ao_floor); lip = np.zeros(n); be = boundary_edges(F); lip[be.ravel()] = 1
    if len(be): th[:] = thick / .36  # open vessels: wall thickness is a choice, not a measurement
    cols, blocks, w = {}, [], 3
    for k, a in (('N', N), ('th', th), ('ao', ao), ('lip', lip), ('mat', d.get('mat', np.zeros(n))), ('paint', d.get('paint', np.zeros((n, 3)))), ('uv', d.get('uv', np.zeros((n, 2)))),
                 ('dist', d.get('dist', np.zeros(n))), ('part', d.get('part', np.zeros(n))), ('cut', d.get('cut', np.ones(n)))):
        a = np.asarray(a, float).reshape(n, -1); cols[k] = slice(w, w + a.shape[1]); w += a.shape[1]; blocks.append(a)
    nbones = 0
    if 'bi' in d:
        nbones = int(d['bi'].max()) + 1; W = np.zeros((n, nbones)); np.add.at(W, (np.repeat(np.arange(n), d['bi'].shape[1]), d['bi'].astype(int).ravel()), d['bw'].ravel()); cols['W'] = slice(w, w + nbones); blocks.append(W)
    parts = shatter(V, F, np.concatenate(blocks, 1), area, seed, impacts, curl, wrap, (lambda A: skip(A, cols)) if skip else None, [cols['cut'].start] if 'cut' in d else ())
    for A, _ in parts:
        if thin and np.median(A[:, cols['part']]) > .5: A[:, cols['th']] = thin / .36
    o, idx, seam, sidx, C, R, SN, AR = shells(parts, cols, thick, bevel, rings, seed, (lambda A: seam_skip(A, cols)) if seam_skip else None)
    rng = np.random.default_rng(seed + 9); ns = len(parts); scale = R.max(); S = o['src']
    mat = np.round(S[:, cols['mat']]).ravel()
    chip = (rng.random(ns) < chips) & (AR < np.quantile(AR, .3)) & (np.array([np.round(p[0][:, cols['mat']]).max() for p in parts]) == 0); mat[chip[o['shard']]] = 1  # lost pieces are recast in gold
    aw = np.array([p[0][:, cols['dist']].mean() for p in parts]); part = np.array([np.round(np.median(p[0][:, cols['part']])) for p in parts]).astype(np.uint8); G = {}
    G['aPos'] = i16(o['pos'] / scale); G['aNrm'] = i16(octa(o['nrm'])); G['aShard'] = o['shard'].astype(np.uint16)
    G['aInfo'] = np.c_[o['zone'] * 60 + mat * 8, u8(np.clip(o['edge'] / (np.sqrt(np.median(AR)) * .5), 0, 1)), u8(S[:, cols['ao']]), part[o['shard']]].astype(np.uint8)
    if 'paint' in d: G['aPaint'] = u8(np.c_[S[:, cols['paint']], np.zeros(len(S))])
    if 'uv' in d: G['aUv'] = S[:, cols['uv']].astype(np.float32).astype(np.float16).view(np.uint16)
    if 'dist' in d: order = np.argsort(-np.array([p[0][:, cols['th']].mean() for p in parts]), kind='stable'); rank = np.argsort(order); idx = {k: f[np.argsort(rank[o['shard'][f[:, 0]]], kind='stable')] for k, f in idx.items()}  # thick limbs first: a distant tree is drawn without its twigs
    I = np.concatenate([idx[k] for k in ('outer', 'bevel', 'wall', 'inner')]).astype(np.uint32); G['index'] = I
    m = {'shards': ns, 'scale': float(scale), 'groups': [int(len(idx[k]) * 3) for k in ('outer', 'bevel', 'wall', 'inner')], 'thick': thick, 'medianSize': float(np.sqrt(np.median(AR))), 'distMax': float(aw.max()), **(meta or {})}
    if seam is not None:
        d, up, long = np.split(flow(sidx, seam['p'], np.c_[unit(seam['d']), seam['n'], np.linalg.norm(seam['d'], axis=1)], m['medianSize'] * .07), [3, 6], 1); seam['d'], seam['n'] = unit(d) * long, unit(up)
        nb, jn = neighbours(seam, C); W = seam['p'] + C[seam['shard']]; wv = (.85 + .55 * np.abs(noise(W / m['medianSize'] * 3.1, seed + 3)) + .55 * jn) * ~seam['lip'] + .8 * seam['lip']; q = len(wv); r3 = np.repeat(np.arange(q), 3)
        G['sPos'] = i16(seam['p'][r3] / scale); G['sNrm'] = i16(octa(seam['n'][r3])); G['sDir'] = i16(np.clip(seam['d'][r3] / 2, -1, 1)); G['sShard'] = np.c_[seam['shard'], nb][r3].astype(np.uint16)
        G['sInfo'] = np.c_[np.tile([0, 140, 255], q), u8(wv[r3] / 2.5)].astype(np.uint8); e = sidx * 3; f = [np.c_[e[:, 0] + a, e[:, 1] + a, e[:, 1] + a + 1, e[:, 0] + a, e[:, 1] + a + 1, e[:, 0] + a + 1].reshape(-1, 3) for a in (0, 1)]
        G['sIndex'] = np.concatenate(f).astype(np.uint32)
    G['centroid'] = C.astype(np.float32); G['radius'] = R.astype(np.float32); G['normal'] = SN.astype(np.float32); G['area'] = AR.astype(np.float32); G['dist'] = aw.astype(np.float32); G['gold'] = chip.astype(np.uint8)
    G['part'] = part
    if nbones:
        B = np.array([p[0][:, cols['W']].mean(0) for p in parts]); top = np.argsort(-B, 1)[:, :4]; bw = np.take_along_axis(B, top, 1); G['bone'] = top.astype(np.uint8); G['boneW'] = (bw / bw.sum(1, keepdims=True)).astype(np.float32)
    if extra: G.update(extra(parts, cols, C, m))
    size = save_bin(out, m, G)
    return f"{out.split('/')[-1]}: {ns} shards, {len(I)} tris (outer {len(idx['outer'])}), seam tris {len(G.get('sIndex', []))}, verts {len(o['pos'])}, area min/med/max {AR.min():.3g}/{np.median(AR):.3g}/{AR.max():.3g}, {size / 1e6:.2f} MB"


if __name__ == '__main__':  # self-check on a sphere: nothing lost, nothing flipped, every seam knows its neighbour
    from sdfmesh import mesh_sdf
    V, F, N = mesh_sdf(lambda p: np.linalg.norm(p, axis=1) - 1, [-1.3] * 3, [1.3] * 3, .06)
    parts = shatter(V, F, np.zeros((len(V), 0)), .12, 3, [(np.array([0, 1., 0]), .9)])
    tot = sum(np.linalg.norm(face_cross(A[:, :3], f), axis=1).sum() / 2 for A, f in parts); ref = np.linalg.norm(face_cross(V, F), axis=1).sum() / 2
    assert abs(tot / ref - 1) < .004, ('area lost', tot, ref)
    assert all(((face_cross(A[:, :3], f) * A[f, :3].mean(1)).sum(1) > -1e-9).all() for A, f in parts), 'flipped triangle'
    x = np.arange(200.); saw = np.c_[x, x % 2, x * 0]; d = flow(np.c_[x[:-1], x[1:]].astype(int), saw, np.c_[x % 2 * 2 - 1, x * 0 + 1], 20.); assert np.ptp(d[20:-20, 0]) < .1 and np.allclose(d[:, 1], 1), 'the gold follows the teeth'
    print(build({'V': V, 'F': F, 'N': N}, '/tmp/fracture_check.bin', .12, .05, .006, 3)); print('fracture ok')

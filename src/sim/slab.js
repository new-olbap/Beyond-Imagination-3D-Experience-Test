/**
 * The page is a slab of porcelain. It keeps a planar map of its future shards; every touch adds a star of cracks,
 * and every crack knows when the wave reaches it, so fissures creep instead of popping.
 * Pure geometry, no three.js: the same touches and seed always give the same shards (the last act mends the visitor's own cracks).
 */
export const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const key = (a, b) => a * 1048576 + b, NEVER = 1e9;
const mix = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

export class Slab {
  /** w, h in metres, centred on 0; words: [{x, y, w, h}] boxes (centre, size) that must survive in one piece each, left to right. */
  constructor(w, h, words = [], seed = 1) {
    Object.assign(this, { w, h, words, r: rng(seed), X: [], Y: [], polys: [], edges: new Map(), curves: [], touches: [], healed: 0 });
    const a = w / 2, b = h / 2, v = [[-a, -b], [a, -b], [a, b], [-a, b]].map(p => this.vertex(...p));
    this.polys.push(this.poly(v, 0)); v.forEach((p, i) => this.edges.set(key(p, v[(i + 1) % 4]), { poly: 0, curve: -1 }));
    if (words.length) this.label();
  }

  poly(v, word) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const i of v) { a = Math.min(a, this.X[i]); b = Math.min(b, this.Y[i]); c = Math.max(c, this.X[i]); d = Math.max(d, this.Y[i]); } return { v, word, box: [a - 1e-4, b - 1e-4, c + 1e-4, d + 1e-4] }; }
  vertex(x, y) { this.X.push(x); this.Y.push(y); return this.X.length - 1; }
  curve(o) { this.curves.push({ reach: [], luck: this.r(), ...o }); return this.curves.length - 1; }

  /** Cells around the words: two long cracks beside the label, two above and below, one through each gap. */
  label() {
    const { words } = this, f = words[0], l = words.at(-1), y = f.y, x0 = f.x - f.w / 2, x1 = l.x + l.w / 2, H = f.h, pad = H * 1.1, c = (x0 + x1) / 2, r = this.r;
    this.chord([x0 - pad, y], [.10 + r() * .1, 1], .05); this.chord([x1 + pad, y], [-.08 - r() * .1, 1], .05);
    this.chord([c, y + H * 1.7], [1, .05 - r() * .16], .03); this.chord([c, y - H * 1.9], [1, .14 * r() - .04], .03);
    for (let i = 1; i < words.length; i++) { const a = words[i - 1], b = words[i]; this.chord([(a.x + a.w / 2 + b.x - b.w / 2) / 2, y], [.06 * (r() - .5), 1], .004); }
    words.forEach((q, i) => { this.polys[this.find(q.x, q.y)].word = i + 1; });
  }

  inside(p, x, y) {
    const { X, Y } = this, v = p.v, B = p.box; let c = false; if (x < B[0] || y < B[1] || x > B[2] || y > B[3]) return c;
    for (let i = 0, j = v.length - 1; i < v.length; j = i++) { const yi = Y[v[i]], yj = Y[v[j]]; if (yi > y !== yj > y && x < (X[v[j]] - X[v[i]]) * (y - yi) / (yj - yi) + X[v[i]]) c = !c; }
    return c;
  }
  find(x, y) { return this.polys.findIndex(p => this.inside(p, x, y)); }

  /** First crossing of segment p->q with the border of a polygon; `from` is the vertex p stands on. */
  hit(poly, px, py, qx, qy, from = -1) {
    const { X, Y } = this, v = this.polys[poly].v, dx = qx - px, dy = qy - py; let best = null;
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length]; if (a === from || b === from) continue;
      const ex = X[b] - X[a], ey = Y[b] - Y[a], D = dx * ey - dy * ex; if (Math.abs(D) < 1e-14) continue;
      const t = ((X[a] - px) * ey - (Y[a] - py) * ex) / D, u = ((X[a] - px) * dy - (Y[a] - py) * dx) / D;
      if (t > 1e-9 && t <= 1 && u >= -1e-9 && u <= 1 + 1e-9 && (!best || t < best.t)) best = { t, a, b, x: px + dx * t, y: py + dy * t };
    }
    return best;
  }

  /** Vertex at a crossing: reuse a close one or insert a new one in both neighbours. */
  land(h, snap = .004) {
    const { X, Y, edges, polys } = this;
    for (const v of [h.a, h.b]) if (Math.hypot(X[v] - h.x, Y[v] - h.y) < snap) return v;
    const v = this.vertex(h.x + 1e-6, h.y + 1e-6); // off the line by a hair: ear clipping would drop a collinear point and leave a pinhole
    for (const [a, b] of [[h.a, h.b], [h.b, h.a]]) { const e = edges.get(key(a, b)); if (!e) continue; const p = polys[e.poly].v; p.splice(p.indexOf(a) + 1, 0, v); edges.delete(key(a, b)); edges.set(key(a, v), { ...e }); edges.set(key(v, b), { ...e }); }
    return v;
  }

  /** Cut polygon along start -> path -> end (vertex ids on its border, path strictly inside). Nothing happens if a splinter under a square millimetre would come off. */
  split(poly, s, path, e, curve) {
    const P = this.polys[poly], v = P.v, i = v.indexOf(s), j = v.indexOf(e), n = v.length, run = (a, b) => { const o = []; for (let k = a; ; k = (k + 1) % n) { o.push(v[k]); if (k === b) return o; } };
    const A = [...run(i, j), ...path.toReversed()], B = [...run(j, i), ...path], k = this.polys.length, all = [s, ...path, e]; if (s === e || this.area({ v: A }) < 1e-6 || this.area({ v: B }) < 1e-6) return false; this.polys[poly] = this.poly(A, P.word); this.polys.push(this.poly(B, P.word));
    for (let q = 0; q < B.length; q++) { const x = this.edges.get(key(B[q], B[(q + 1) % B.length])); if (x) x.poly = k; }
    for (let q = 1; q < all.length; q++) { this.edges.set(key(all[q], all[q - 1]), { poly, curve }); this.edges.set(key(all[q - 1], all[q]), { poly: k, curve }); }
    return true;
  }

  /** The polygon around vertex v that a crack leaving in direction d enters. */
  wedge(v, dx, dy) {
    const { X, Y, polys } = this;
    for (let k = 0; k < polys.length; k++) {
      const p = polys[k].v, B = polys[k].box; if (X[v] < B[0] || Y[v] < B[1] || X[v] > B[2] || Y[v] > B[3]) continue; const i = p.indexOf(v); if (i < 0) continue;
      const b = p[(i + 1) % p.length], a = p[(i + p.length - 1) % p.length], w = (x, y) => { const t = Math.atan2(y, x) - Math.atan2(Y[b] - Y[v], X[b] - X[v]); return t < 0 ? t + 2 * Math.PI : t; };
      const t = w(dx, dy); if (t > 1e-3 && t < w(X[a] - X[v], Y[a] - Y[v]) - 1e-3) return k;
    }
    return -1;
  }

  /** Follow a polyline from vertex `v` through the map, splitting every cell it crosses, until the border or a crack that already exists. */
  trace(v, pts, curve) {
    const { X, Y } = this; let poly = this.wedge(v, pts[0][0] - X[v], pts[0][1] - Y[v]), from = v, x = X[v], y = Y[v], path = [];
    for (let k = 0, guard = 0; poly >= 0 && k < pts.length && guard++ < 4000;) {
      const last = k === pts.length - 1, [qx, qy] = last ? [x + (pts[k][0] - x) * 50, y + (pts[k][1] - y) * 50] : pts[k], h = this.hit(poly, x, y, qx, qy, path.length ? -1 : from);
      if (!h) { if (last) return; const n = this.vertex(qx, qy); path.push(n); x = qx; y = qy; k++; continue; }
      const old = this.edges.get(key(h.a, h.b))?.curve ?? -1, at = this.land(h); if (at === from) return;
      if ((path.length || !this.adjacent(poly, from, at)) && !this.split(poly, from, path, at, curve)) return;
      if (old < 0 || this.curves[old].born) return; // T-junction: a crack never crosses an open one
      from = at; path = []; x = X[at]; y = Y[at]; while (k < pts.length - 1 && (pts[k][0] - x) * (qx - x) + (pts[k][1] - y) * (qy - y) < 1e-9) k++; poly = this.wedge(at, pts[k][0] - x, pts[k][1] - y);
    }
  }
  adjacent(poly, a, b) { const v = this.polys[poly].v, i = v.indexOf(a), n = v.length; return v[(i + 1) % n] === b || v[(i + n - 1) % n] === b; }

  /** Fractal polyline p -> q: long lazy bends, small hesitations. */
  wander([ax, ay], [bx, by], amp, step) {
    let p = [[ax, ay], [bx, by]]; const L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(Math.log2(L / step)));
    for (let l = 0, k = amp; l < n; l++, k *= l < 3 ? .72 : .9) p = p.flatMap((a, i) => { const b = p[i + 1]; if (!b) return [a]; const t = .5 + (this.r() - .5) * .24, d = (this.r() - .5) * 2 * k; return [a, [mix(a[0], b[0], t) - (b[1] - a[1]) * d, mix(a[1], b[1], t) + (b[0] - a[0]) * d]]; });
    return p;
  }

  /** Crack through a cell: a wandering chord through point c in direction d. */
  chord(c, d, amp, poly = this.find(...c), step = .03) {
    if (poly < 0) return false; const F = 100, a = this.hit(poly, c[0], c[1], c[0] - d[0] * F, c[1] - d[1] * F), b = this.hit(poly, c[0], c[1], c[0] + d[0] * F, c[1] + d[1] * F); if (!a || !b) return false;
    for (; ; amp *= .5) {
      const p = this.wander([a.x, a.y], [b.x, b.y], amp, step), inner = p.slice(1, -1);
      let ok = amp < 1e-3 || inner.every(q => this.inside(this.polys[poly], ...q) && !this.words.some(w => Math.abs(q[0] - w.x) < w.w / 2 + .008 && Math.abs(q[1] - w.y) < w.h / 2 + .008)); for (let i = 1; ok && i < p.length - 2; i++) ok = !this.hit(poly, ...p[i], ...p[i + 1]);
      if (!ok) continue;
      const s = this.land(a), e = this.land(b); if (s === e || (!inner.length && this.adjacent(poly, s, e))) return false;
      return this.split(poly, s, inner.map(q => this.vertex(...q)), e, this.curve({}));
    }
  }

  /** A blow at (x, y): `rays` cracks shoot out; `reach` metres of them open now, planned cracks open within `wake` metres. */
  touch(x, y, time, { rays = 9, reach = .4, wake = 0, duration = .16 } = {}) {
    const k = this.touches.length, poly = this.find(x, y), r = this.r, a0 = r() * 6.283, R = this.w + this.h, step = .02, old = this.touches.find(t => t.heart >= 0 && Math.hypot(t.x - x, t.y - y) < .03), now = { x, y, time, reach, duration }; this.touches.push(now);
    if (poly < 0) return;
    const ray = i => { const a = a0 + (i + (r() - .5) * .55) / rays * 6.283, L = R * .5; return this.wander([x, y], [x + Math.cos(a) * L, y + Math.sin(a) * L], .055, step); };
    const dense = p => { let a = p[0]; return p.filter(q => { const d = Math.hypot(q[0] - x, q[1] - y), ok = Math.hypot(q[0] - a[0], q[1] - a[1]) > .006 + .03 * Math.min(1, d); if (ok) a = q; return ok; }); }; // fine near the blow, coarse far away
    const leg = pts => { let px = x, py = y; for (const [i, [qx, qy]] of pts.entries()) { const far = i === pts.length - 1 ? 50 : 1, h = this.hit(poly, px, py, px + (qx - px) * far, py + (qy - py) * far); if (h) return { i, path: pts.slice(0, i), v: this.land(h) }; px = qx; py = qy; } }; // as far as the border of the cell
    const go = (v, pts) => { const old = this.edgeCurve(v, c0); if (pts.length && !(old >= 0 && this.curves[old].born)) this.trace(v, pts, c0); };
    const c0 = this.curve({ star: k }), first = dense(ray(0)), second = dense(ray(rays >> 1)); let centre = old?.heart ?? this.polys[poly].v.find(v => Math.hypot(this.X[v] - x, this.Y[v] - y) < .005), through = false; // struck where it was already broken: the new cracks leave from there
    if (centre === undefined) { // the first two rays make one crack through the centre
      const a = leg(first), b = leg(second); if (!a || !b) return; centre = this.vertex(x, y);
      if (through = this.split(poly, a.v, [...a.path.toReversed().map(q => this.vertex(...q)), centre, ...b.path.map(q => this.vertex(...q))], b.v, c0)) { go(a.v, first.slice(a.i)); go(b.v, second.slice(b.i)); } else centre = a.v;
    }
    if (!through) { this.trace(centre, first, c0); this.trace(centre, second, c0); } now.heart = centre;
    for (let q = 1; q < rays; q++) if (q !== rays >> 1) this.trace(centre, dense(ray(q)), this.curve({ star: k }));
    this.curves.forEach(c => { c.reach[k] = c.star === k ? reach * (.55 + .9 * c.luck) : c.star < k ? Math.max(wake * 1.6, reach) * (.7 + .6 * c.luck) : wake * (.5 + c.luck); if (c.reach[k] > .02) c.born = true; });
  }
  edgeCurve(v, not) { for (const p of this.polys) { const i = p.v.indexOf(v); if (i >= 0) for (const n of [p.v[(i + 1) % p.v.length], p.v[(i + p.v.length - 1) % p.v.length]]) { const c = (this.edges.get(key(v, n)) ?? this.edges.get(key(n, v)))?.curve ?? -1; if (c >= 0 && c !== not) return c; } } return -1; }

  area(p) { const { X, Y } = this, v = p.v; let a = 0; for (let i = 0, j = v.length - 1; i < v.length; j = i++) a += X[v[j]] * Y[v[i]] - X[v[i]] * Y[v[j]]; return a / 2; }

  /** Break what is still too large: small near the blows, large far away, slivers cut across. */
  refine(near = .006, far = .16, from = .05, span = 1.7) {
    const { X, Y, r } = this;
    for (let k = 0; k < this.polys.length; k++) for (let tries = 0; tries < 5; tries++) {
      const p = this.polys[k]; if (p.word) break; const A = this.area(p); let cx = 0, cy = 0, L = 0, xx = 0, xy = 0, yy = 0; const v = p.v;
      for (let i = 0, j = v.length - 1; i < v.length; j = i++) { const l = Math.hypot(X[v[i]] - X[v[j]], Y[v[i]] - Y[v[j]]), mx = (X[v[i]] + X[v[j]]) / 2, my = (Y[v[i]] + Y[v[j]]) / 2; cx += mx * l; cy += my * l; L += l; xx += mx * mx * l; xy += mx * my * l; yy += my * my * l; }
      cx /= L; cy /= L; xx = xx / L - cx * cx; xy = xy / L - cx * cy; yy = yy / L - cy * cy; const an = .5 * Math.atan2(2 * xy, xx - yy), m = (xx + yy) / 2, q = Math.hypot((xx - yy) / 2, xy), long = Math.sqrt((m + q) / Math.max(m - q, 1e-9));
      const d = Math.min(...this.touches.map(t => Math.hypot(cx - t.x, cy - t.y)), 9), T = mix(near, far, sstep(from, span, d)) * (.6 + .9 * ((k * 0.618) % 1)); if (A < T && (long < 2.4 || A < T * .35)) break;
      const b = an + Math.PI / 2 + (r() - .5) * .7, off = (r() - .5) * .5 * Math.sqrt(m + q), c = [cx + Math.cos(an) * off, cy + Math.sin(an) * off]; if (!this.inside(p, ...c)) continue;
      if (!this.chord(c, [Math.cos(b), Math.sin(b)], .10, k, .02 + .02 * Math.min(1, d))) continue; tries = -1;
    }
    const k = this.touches.length - 1; for (const c of this.curves) c.reach[k] ??= 99;
  }

  /** Everything breaks: every crack opens, the wave starting from the last blow. */
  release() { const k = this.touches.length - 1; for (const c of this.curves) { c.reach[k] = 99; c.born = true; } }

  /** What was broken on an earlier visit is gold by now; new cracks run straight across it. */
  heal(time) { this.healed = time; for (const c of this.curves) c.born = false; }

  /** Moment the crack opens at (x, y). */
  birth(curve, x, y) {
    if (curve < 0) return NEVER; const c = this.curves[curve]; let b = NEVER;
    this.touches.forEach((t, i) => { const d = Math.hypot(x - t.x, y - t.y), R = c.reach[i] ?? 0; if (d < R) b = Math.min(b, t.time + t.duration * (d / Math.max(t.reach, .2)) ** 1.5); });
    return b;
  }

  /** Geometry in the layout of tools/fracture.py, plus crack attributes. With `gold`, everything is mended, and the second word, which the sea kept, is replaced by solid gold. `triangulate(points)` -> [[a, b, c]...] (ear clipping). */
  build(triangulate, { thick = .02, bevel = .0012, bleed = .2, gold = false } = {}) {
    const { X, Y, edges, polys, touches } = this, top = thick / 2, RINGS = 8, words = [], ids = []; let n = 0, M = 0;
    polys.forEach((p, i) => { M += p.v.length; if (p.word) ids[i] = words[p.word - 1] ??= n++; else ids[i] = n++; }); // pieces of one word travel together
    const C = new Float32Array(n * 3), AR = new Float32Array(n), R = new Float32Array(n);
    polys.forEach((p, k) => { const v = p.v, id = ids[k]; for (let i = 0, j = v.length - 1; i < v.length; j = i++) { const c = X[v[j]] * Y[v[i]] - X[v[i]] * Y[v[j]]; AR[id] += c / 2; C[id * 3] += (X[v[j]] + X[v[i]]) * c / 6; C[id * 3 + 1] += (Y[v[j]] + Y[v[i]]) * c / 6; } });
    for (let k = 0; k < n; k++) { C[k * 3] /= AR[k]; C[k * 3 + 1] /= AR[k]; C[k * 3 + 2] = -top; }
    const N = M * RINGS, pos = new Float32Array(N * 3), nrm = new Float32Array(N * 2), shard = new Uint16Array(N), info = new Uint8Array(N * 4), crack = new Float32Array(N * 3), outer = [], bev = [], wall = [];
    const sp = [], sd = [], ss = [], si = [], sb = [], sidx = [], h = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }; let nv = 0, ns = 0;
    // [height, outset by the crack, normal weight (x of the edge normal), nz, zone, edge distance, roughness of the break]
    const PROFILE = [[top, 1, 0, 1, 0, 255, 0], [top, 1, .45, 1, 1, 0, 0], [top - bevel * .8, 0, 1, .55, 1, 0, 0], [top - bevel * .8, 0, 1, 0, 2, 0, 0], [thick * .02, 0, 1, 0, 2, 110, .24], [-top + bevel, 0, 1, 0, 2, 255, 0], [-top, 2, 1, -.8, 3, 0, 0], [-top, 2, 0, -1, 3, 120, 0]];
    polys.forEach((p, k) => {
      const v = p.v, m = v.length, id = ids[k], cx = C[id * 3], cy = C[id * 3 + 1], first = nv, tri = triangulate(v.map(i => ({ x: X[i], y: Y[i] }))), E = v.map((a, i) => edges.get(key(a, v[(i + 1) % m])).curve), F = new Float32Array(m * 4), twin = v.map((a, i) => edges.get(key(v[(i + 1) % m], a)));
      for (let i = 0; i < m; i++) { // mitred inward direction, moment both neighbours have cracked
        const a = v[(i + m - 1) % m], b = v[i], c = v[(i + 1) % m]; let ux = X[b] - X[a], uy = Y[b] - Y[a], wx = X[c] - X[b], wy = Y[c] - Y[b]; const lu = Math.hypot(ux, uy) || 1, lw = Math.hypot(wx, wy) || 1; ux /= lu; uy /= lu; wx /= lw; wy /= lw;
        let x = -uy - wy, y = ux + wx; const l = Math.hypot(x, y) || 1; x /= l; y /= l; F[i * 4] = x; F[i * 4 + 1] = y; F[i * 4 + 2] = 1 / Math.max(-x * wy + y * wx, .55); F[i * 4 + 3] = Math.max(this.birth(E[(i + m - 1) % m], X[b], Y[b]), this.birth(E[i], X[b], Y[b])); R[id] = Math.max(R[id], Math.hypot(X[b] - cx, Y[b] - cy) + thick);
      }
      for (const [z, open, e, nz, zone, edge, rough] of PROFILE) for (let i = 0; i < m; i++, nv++) {
        const x = F[i * 4], y = F[i * 4 + 1], q = F[i * 4 + 2] * bevel, d = rough * thick * h(v[i] >> 2, 7) * h(v[i], 3) + (open === 2 ? bevel : 0); let nx = -x * e, ny = -y * e, w = nz + (rough ? (h(v[i], 5) - .5) * .6 : 0); const l = 1 / (Math.abs(nx) + Math.abs(ny) + Math.abs(w)); nx *= l; ny *= l; if (w < 0) { const t = (1 - Math.abs(ny)) * (nx >= 0 ? 1 : -1); ny = (1 - Math.abs(nx)) * (ny >= 0 ? 1 : -1); nx = t; }
        pos[nv * 3] = X[v[i]] - cx + x * d; pos[nv * 3 + 1] = Y[v[i]] - cy + y * d; pos[nv * 3 + 2] = z; nrm[nv * 2] = nx; nrm[nv * 2 + 1] = ny; shard[nv] = id; info[nv * 4] = zone * 60 + (gold && p.word === 2 ? 8 : 0); info[nv * 4 + 1] = edge; info[nv * 4 + 2] = zone === 2 ? 200 : 255; if (open === 1) { crack[nv * 3] = x * q; crack[nv * 3 + 1] = y * q; } crack[nv * 3 + 2] = F[i * 4 + 3];
      }
      const back = first + 7 * m; for (const t of tri) { outer.push(first + t[0], first + t[1], first + t[2]); wall.push(back + t[0], back + t[2], back + t[1]); }
      for (const [r, to] of [[1, bev], [3, wall], [4, wall], [5, wall]]) { const a = first + r * m; for (let i = 0; i < m; i++) { const j = (i + 1) % m; to.push(a + j, a + i, a + m + i, a + j, a + m + i, a + m + j); } }
      for (let i = 0, open = false; i < m; i++) { // gold: half a bead per side of every crack, one strip per neighbour
        if (!twin[i]) { open = false; continue; } const other = ids[twin[i].poly], same = open && ids[twin[(i + m - 1) % m]?.poly] === other;
        for (const a of same ? [(i + 1) % m] : [i, (i + 1) % m]) {
          const b = v[a], x = X[b], y = Y[b], born = F[a * 4 + 3]; let near = 9; for (const t of touches) near = Math.min(near, Math.hypot(x - t.x, y - t.y) + (h(E[i], 3) - .5) * bleed);
          for (const s of [0, .55, 1]) { sp.push(x - cx, y - cy, top); sd.push(F[a * 4] * F[a * 4 + 2] / 2, F[a * 4 + 1] * F[a * 4 + 2] / 2, 0); ss.push(id, other); si.push(s, (.75 + .6 * h(b, 5) * h(b >> 1, 9)) / 2.5); sb.push(gold || born < this.healed ? 0 : near < bleed ? born + .35 + Math.max(near, 0) * 5 : NEVER); } ns += 3;
        }
        open = true; const o = ns - 6; for (const q of [0, 1]) sidx.push(o + q, o + 3 + q, o + 4 + q, o + q, o + 4 + q, o + 1 + q);
      }
    });
    const F = a => Float32Array.from(a), index = new Uint32Array(outer.length + bev.length + wall.length); index.set(outer); index.set(bev, outer.length); index.set(wall, outer.length + bev.length);
    return { meta: { shards: n, scale: 1, groups: [outer.length, bev.length, wall.length, 0], thick, medianSize: Math.sqrt(AR.slice().sort()[n >> 1]), words }, aPos: pos, aNrm: nrm, aShard: shard, aInfo: info, aCrack: crack, index,
      sPos: F(sp), sNrm: new Float32Array(sp.length / 3 * 2), sDir: F(sd), sShard: Uint16Array.from(ss), sInfo: F(si), sBirth: F(sb), sIndex: Uint32Array.from(sidx),
      centroid: C, radius: R, normal: Float32Array.from({ length: n * 3 }, (_, i) => i % 3 === 2 ? 1 : 0), area: AR, dist: new Float32Array(n), gold: new Uint8Array(n), part: new Uint8Array(n) };
  }
}

import * as THREE from 'three';
import { ShardSet, LOCKED, NEVER } from '../sim/shards.js';
import { PAINT } from '../render/ceramic.js';
import { AT } from './moon.js';

const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), n = new THREE.Vector3(), V = () => new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), ROWS = 32, AHEAD = [.1, .18, .27, .37, .48, .6] /* seconds */, near = { d: Infinity, x: 0, y: 1, z: 0, b: null };
// shape, x, z, height, how far it lies over, heading, painted motif: the flotsam the swallow weaves through on the way to the island
const PLAN = [['meiping', -4.5, -34, 5.2, .32, .4, 4], ['bowl', 5, -52, 3.4, .22, 1.9, 2], ['moonjar', 3, -84, 11, .35, 3.1, 5], ['bottle', 1.4, -132, 7.5, .62, 2.2, 0], ['bowl', 11.4, -116, 2.6, .9, 2.6, 6], ['meiping', 13, -140, 6.6, 1.1, 2.4, 5], ['moonjar', 1, -151, 6.4, .2, 4.4, 7], ['bowl', 1.35, -3.6, .13, .10, 1.2, 8]]; // the last one is a real tea bowl, right where the page stood

const LANTERN = 2, TURNS = { meiping: 2, bowl: 5, moonjar: 3, bottle: 2 }; // how many times its scene goes round

/** Shipwrecked vessels: afloat, cracked, painted. Later their shards go into the whale. */
export class Vessels {
  constructor(world) {
    this.w = world; this.object = new THREE.Group(); this.broken = 0; this.glow = { value: new THREE.Vector2() }; /* the light inside the lantern, and how high it hangs */
    this.all = PLAN.map(([name, x, z, h, lean, yaw, tile], i) => {
      const a = world.assets[name], o = this.outline({ set: { asset: a, scale: 1 } }), k = TURNS[name] / (2 * Math.PI * o.r), tall = k * THREE.DataUtils.fromHalfFloat(a.aUv.reduce((m, x, j) => j & 1 && x > m ? x : m, 0)); // how many times its scene would fit from foot to lip
      const set = world.wire(new ShardSet(a, { scale: h, mode: PAINT.UV, uv: true, seed: 40 + i, seamWidth: .05, seamHeight: .02, ceramic: { uPaintScale: { value: k }, uTiles: { value: new THREE.Vector4(tile, 0, TURNS[name], tall) }, uThin: { value: .25 }, uGilt: { value: +(i === LANTERN) }, ...(i === LANTERN && { uLume: this.glow }) } }), .3, .8);
      const body = { set, x, z, h, lean, yaw, name, o: V(), u: V(), t: V(), w: V(), /* pushed how far, how fast; tilted how much, how fast */ k: i * 1.7, q: new THREE.Quaternion().setFromEuler(e.set(0, yaw, 0)).multiply(q.setFromAxisAngle(v.set(1, 0, .3).normalize(), lean)) }; this.object.add(set.object); this.#float(body, 0); set.mend(NEVER); return body;
    });
    this.lantern = this.all[LANTERN]; this.#breach(this.lantern); this.lamp = this.lantern.c.clone(); this.lamp.y += 1.9; this.glow.value.y = this.lamp.y - this.lantern.set.root.p.y;
  }
  /** The largest one was wrecked on both sides: a way through, straight at the moon, wide enough for a bird and whoever follows it. What is missing floats around it. */
  #breach(b) {
    const { set: s } = b, { aPos: P, aShard: H, meta: m } = s.asset, k = m.scale / 32767 * s.scale, c = b.c = v.set(0, b.h * .5, 0).applyQuaternion(s.root.q).add(s.root.p).clone(), a = b.a = AT.clone().sub(c).setY(0).normalize().setY(Math.tan(.21)).normalize(), out = new Set(); b.hollow = true; b.R = this.outline(b).r; s.deep = true;
    for (let i = 0; i < H.length; i++) { const j = H[i] * 3; n.set(s.C[j] + P[i * 3] * k, s.C[j + 1] + P[i * 3 + 1] * k, s.C[j + 2] + P[i * 3 + 2] * k).applyQuaternion(s.root.q).add(s.root.p).sub(c); if (n.addScaledVector(a, -n.dot(a)).length() < 1.6) out.add(H[i]); }
    for (const i of out) { s.at(i, n); const near = n.z > c.z ? 1 : -1, r = j => s.R[(i * 4 + j) % s.R.length], side = r(0) < .5 ? -1 : 1; s.place(i, c.x + side * (2.6 + r(1) * 3.4), s.float * .7, c.z + near * (b.R + 1 + r(2) * 5), q.setFromUnitVectors(v.fromArray(s.N, i * 3), UP).premultiply(new THREE.Quaternion().setFromAxisAngle(UP, r(3) * 6.3))); }
  }
  /** Turned on a wheel: how far the wall is from the axis at every height, measured on its own pieces. */
  outline({ set: s }) {
    const { asset: { aPos: P, aShard: H, centroid: C, meta: m } } = s; let o = s.asset.outline; if (!o) { const k = m.scale / 32767, y = i => C[H[i] * 3 + 1] + P[i * 3 + 1] * k; let lo = Infinity, hi = -Infinity; for (let i = 0; i < H.length; i++) { lo = Math.min(lo, y(i)); hi = Math.max(hi, y(i)); } o = s.asset.outline = { lo, hi, r: 0, at: new Float32Array(ROWS + 1) }; for (let i = 0; i < H.length; i++) { const j = Math.round((y(i) - lo) / (hi - lo) * ROWS), r = Math.hypot(C[H[i] * 3] + P[i * 3] * k, C[H[i] * 3 + 2] + P[i * 3 + 2] * k); if (r > o.at[j]) o.at[j] = r; o.r = Math.max(o.r, r); } }
    return { lo: o.lo * s.scale, hi: o.hi * s.scale, r: o.r * s.scale, at: o.at, k: s.scale };
  }

  /** The wall closest to p, among those too large to fly over: how far it is (negative inside), and which way is out. A wreck with a way through it has no outside. */
  skin(p) {
    near.d = Infinity;
    for (const b of this.all) {
      const { p: at, q: Q } = b.set.root; if (b.h < 1 || (b.hollow && b.set.mended < 1) || at.distanceToSquared(p) > (b.h + 9) ** 2) continue;
      n.copy(p).sub(at).applyQuaternion(q.copy(Q).conjugate()); const o = b.line ??= this.outline(b), r = Math.hypot(n.x, n.z), y = n.y, step = (o.hi - o.lo) / ROWS; let d = Infinity, dr = 0, dy = 0;
      for (let j = -1; j <= ROWS; j++) { const r0 = j < 0 ? 0 : o.at[j] * o.k, r1 = j < ROWS ? o.at[j + 1] * o.k : 0, y0 = o.lo + Math.max(j, 0) * step, er = r1 - r0, ey = j < 0 || j === ROWS ? 0 : step, t = Math.min(1, Math.max(0, ((r - r0) * er + (y - y0) * ey) / (er * er + ey * ey || 1))), gr = r - r0 - er * t, gy = y - y0 - ey * t, g = Math.hypot(gr, gy); if (g < d) { d = g; dr = gr; dy = gy; } }
      const f = (y - o.lo) / step, j = Math.floor(f), inside = j >= 0 && j < ROWS && r < (o.at[j] + (o.at[j + 1] - o.at[j]) * (f - j)) * o.k; if (inside) d = -d; if (d >= near.d) continue;
      near.d = d; near.b = b; const c = 1 / (d || 1e-6), e = 1 / Math.max(r, 1e-6); n.set(n.x * e * dr * c, dy * c, n.z * e * dr * c).applyQuaternion(Q); near.x = n.x; near.y = n.y; near.z = n.z;
    }
    return near;
  }
  /** Nothing goes through: a point closer than `margin` to a wall slides around it. u: its speed, if it has one. */
  clear(p, margin, u) { const o = this.skin(p); if (o.d >= margin) return; const k = margin * Math.exp(o.d / margin - 1) - o.d; p.x += o.x * k; p.y += o.y * k; p.z += o.z * k; const into = u ? -(u.x * o.x + u.y * o.y + u.z * o.z) : 0; if (into > 0) { u.x += o.x * into; u.y += o.y * into; u.z += o.z * into; } }
  /** Who flies at p with speed u sees the wall coming: the pull, sideways, that makes it miss by `gap`. */
  dodge(p, u, gap, out) {
    out.set(0, 0, 0); const s = u.length(); if (s < 1) return out; let most = 0;
    for (const t of AHEAD) {
      const o = this.skin(v.copy(u).multiplyScalar(t).add(p)), a = 2 * (gap - o.d) / (t * t); if (!(a > most)) continue; most = a; const along = (o.x * u.x + o.y * u.y + o.z * u.z) / (s * s);
      n.set(o.x - u.x * along, 0, o.z - u.z * along); if (n.length() < .3) n.addScaledVector(v.set(u.z, 0, -u.x), (n.x * u.z - n.z * u.x < 0 ? -1 : 1) / s); out.copy(n).setLength(a); // head on, either side is as good
    }
    return out;
  }
  #float(b, now) { // half sunk, rolling a little on a swell nobody else notices
    const { p, q: Q } = b.set.root, y = -b.h * (.34 - .12 * b.lean) + Math.sin(now * .5 + b.k) * b.h * .012; Q.setFromEuler(e.set(Math.sin(now * .37 + b.k) * .025, 0, Math.cos(now * .31 + b.k * 2) * .025)).multiply(b.q).premultiply(q.setFromEuler(e.set(b.t.x, 0, b.t.z))); p.set(b.x, y, b.z).add(b.o);
  }
  /** The whale goes by, and nothing that floats stands in its way: a vessel is pushed aside, heels over, rocks for a while and drifts back to its place. */
  #yield({ set, h, o, u, t, w }, dt) {
    const { w: world } = this, { p } = set.root, { hull, solid } = world.whale, s = solid ? hull.skin(p.x, p.y + h * .5, p.z) : null, deep = s ? h * .5 - s.d : 0;
    if (deep > 0) {
      n.set(s.x, s.y, s.z); const hit = hull.speed(v).sub(u).dot(n); o.addScaledVector(n, deep);
      if (hit > 0) { u.addScaledVector(n, hit); w.x += n.z * hit * .15; w.z -= n.x * hit * .15; world.sea.impulse(p.x, p.z, h * .5, -Math.min(hit, 8) * .2); if (hit > 3) world.hear('clink', p, { size: .9 }); }
    }
    if (solid && set.mended < 1) set.strike(hull, (i, x, y, z, speed) => { if (speed > 3) world.hear('clink', v.set(x, y, z), { size: .5 }); }); // its pieces, if somebody broke it
    u.y -= o.y * 4 * dt; /* it floats */ for (const [a, b, k, c] of [[o, u, .25, .6], [t, w, 2.6, .5]]) { b.addScaledVector(a, -k * dt).multiplyScalar(Math.exp(-c * dt)); a.addScaledVector(b, dt); }
  }
  /** Strike the vessel the visitor points at. The whale will have it. */
  strike() {
    let hit = null; for (const b of this.all) { const h = this.w.pick(b.set); if (h && (!hit || h.t < hit.t)) hit = { ...h, b }; } if (!hit) return false;
    const { set, h } = hit.b, whole = set.mode[hit.i] === LOCKED; set.at(hit.i, v); if (whole) { if (set.mended > .5) this.broken++; /* the lantern was never whole */ set.burst(v.x, v.y, v.z, h * 1.1, h * 1.4, .4); } this.w.hear(whole ? 'shatter' : 'clink', v, { size: .55 }); return true;
  }
  update(dt, now, pull) { for (const b of this.all) { this.#yield(b, dt); this.#float(b, now); b.set.pull = pull; b.set.update(dt, now); } }
  /** A foothold on the rim of the tea bowl: the point of the lip that faces the visitor's left. */
  get perch() {
    const { set: s } = this.all.at(-1); if (!this.lip) { const { aPos: a, aShard: h, centroid: c, meta: m } = s.asset; let best = -1e9; for (let i = 0; i < h.length; i++) { const k = h[i] * 3, x = c[k] + a[i * 3] / 32767 * m.scale, y = c[k + 1] + a[i * 3 + 1] / 32767 * m.scale, z = c[k + 2] + a[i * 3 + 2] / 32767 * m.scale, f = y * 6 - x * .5 + z * .3; if (f > best) { best = f; this.lip = { i: h[i], v: new THREE.Vector3(x - c[k], y - c[k + 1], z - c[k + 2]).multiplyScalar(s.scale) }; } } }
    const p = new THREE.Vector3(); s.frame(this.lip.i, p, q); return p.add(v.copy(this.lip.v).applyQuaternion(q));
  }

  dispose() { for (const b of this.all) b.set.dispose(); }
}

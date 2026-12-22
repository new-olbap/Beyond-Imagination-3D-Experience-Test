import * as THREE from 'three';
import { ShardSet, LOCKED, NEVER } from '../sim/shards.js';
import { PAINT } from '../render/ceramic.js';

const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), n = new THREE.Vector3(), V = () => new THREE.Vector3();
// shape, x, z, height, how far it lies over, heading, painted motif: the flotsam the swallow weaves through on the way to the island
const PLAN = [['meiping', -4.5, -34, 5.2, .32, .4, 4], ['bowl', 6, -52, 3.4, .22, 1.9, 2], ['moonjar', -8, -78, 6.4, .5, 3.1, 7], ['bottle', 7.5, -96, 7.5, .62, 5.2, 0], ['bowl', -3, -118, 2.6, .9, .3, 6], ['meiping', 13, -140, 6.6, 1.1, 2.4, 5], ['moonjar', -14, -150, 4.6, .2, 4.4, 3], ['bowl', 1.35, -3.6, .13, .10, 1.2, 8]]; // the last one is a real tea bowl, right where the page stood

/** Shipwrecked vessels: afloat, cracked, painted. Later their shards go into the whale. */
export class Vessels {
  constructor(world) {
    this.w = world; this.object = new THREE.Group(); this.broken = 0;
    this.all = PLAN.map(([name, x, z, h, lean, yaw, tile], i) => {
      const a = world.assets[name], set = world.wire(new ShardSet(a, { scale: h, mode: PAINT.UV, uv: true, seed: 40 + i, seamWidth: .05, seamHeight: .02, ceramic: { uPaintScale: { value: 1.15 / 1.02 }, uTiles: { value: new THREE.Vector4(tile, 0, 0, 0) }, uThin: { value: .25 } } }), .3, .8);
      const body = { set, x, z, h, lean, yaw, name, o: V(), u: V(), t: V(), w: V(), /* pushed how far, how fast; tilted how much, how fast */ k: i * 1.7, q: new THREE.Quaternion().setFromEuler(e.set(0, yaw, 0)).multiply(q.setFromAxisAngle(v.set(1, 0, .3).normalize(), lean)) }; this.object.add(set.object); this.#float(body, 0); set.mend(NEVER); return body;
    });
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
    const { set, h } = hit.b, whole = set.mode[hit.i] === LOCKED; set.at(hit.i, v); if (whole) { if (set.mended === 1) this.broken++; set.burst(v.x, v.y, v.z, h * 1.1, h * 1.4, .4); } this.w.hear(whole ? 'shatter' : 'clink', v, { size: .55 }); return true;
  }
  update(dt, now, pull) { for (const b of this.all) { this.#yield(b, dt); this.#float(b, now); b.set.pull = pull; b.set.update(dt, now); } }
  /** A foothold on the rim of the tea bowl: the point of the lip that faces the visitor's left. */
  get perch() {
    const { set: s } = this.all.at(-1); if (!this.lip) { const { aPos: a, aShard: h, centroid: c, meta: m } = s.asset; let best = -1e9; for (let i = 0; i < h.length; i++) { const k = h[i] * 3, x = c[k] + a[i * 3] / 32767 * m.scale, y = c[k + 1] + a[i * 3 + 1] / 32767 * m.scale, z = c[k + 2] + a[i * 3 + 2] / 32767 * m.scale, f = y * 6 - x * .5 + z * .3; if (f > best) { best = f; this.lip = { i: h[i], v: new THREE.Vector3(x - c[k], y - c[k + 1], z - c[k + 2]).multiplyScalar(s.scale) }; } } }
    const p = new THREE.Vector3(); s.frame(this.lip.i, p, q); return p.add(v.copy(this.lip.v).applyQuaternion(q));
  }

  dispose() { for (const b of this.all) b.set.dispose(); }
}

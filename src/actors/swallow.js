import * as THREE from 'three';
import { createSwallowRig, swallowFlight, swallowIdle } from '../creatures/swallow-rig.js';
import { ShardSet, NEVER } from '../sim/shards.js';
import { PAINT } from '../render/ceramic.js';
import { Follow, clamp, mix, smooth } from '../core/motion.js';

const UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), A = new THREE.Vector3(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler();
const at = (x, now) => typeof x === 'function' ? x(now) : x;

/** The first thing the visitor breaks, and the first thing they mend. */
export class Swallow {
  constructor(world) {
    const a = world.assets.swallow, rig = createSwallowRig(a.meta.rig); this.w = world;
    this.rig = { pose: rig.pose, params: {}, T: new Float32Array(rig.count * 3), Q: new Float32Array(rig.count * 4) };
    this.set = world.wire(new ShardSet(a, { mode: PAINT.VERTEX, paint: true, rig: this.rig, seed: 3, seamWidth: .036, seamHeight: .014, ceramic: { uThin: { value: 1.2 } } }), .02, .3); this.object = this.set.object;     this.p = this.set.root.p; this.q = this.set.root.q; this.v = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0); this.air = new Follow(0); this.head = new Follow(0, 0); this.t = 0; this.idle = {}; this.flight = {};
    this.flying = false; this.speed = 12; this.goal = null; this.shiver = 0; this.crouch = 0; this.eyes = null; this.set.home();
    const { C, n } = this.set, d = i => Math.hypot(C[i * 3], C[i * 3 + 1] - .055, C[i * 3 + 2] - .025); this.brow = 0; for (let i = 1; i < n; i++) if (d(i) < d(this.brow)) this.brow = i; // between the eyes
  }

  /** What a portrait has to be sharp on. */
  get face() { return this.set.at(this.brow); }

  /** Whole and in the air, before anything happened. */
  hover(p, yaw) { this.set.mend(NEVER); this.p.copy(p); this.q.setFromAxisAngle(UP, yaw); this.v.set(0, 0, 0); this.flying = true; this.air.set(1); this.goal = p.clone(); }

  /** Broken by a blow: the pieces keep the speed of the flight. */
  shatter(x, y, z, power) { const { v } = this; this.set.burst(x, y, z, power, Infinity, .5, v.x, v.y, v.z); this.flying = false; this.goal = null; this.v.set(0, 0, 0); }

  /** Where every piece floats: the bird laid out open on the lacquer, pulled apart, the way a restorer would sort it. */
  layout(x, z, yaw, apart = 1.75) {
    const { set: s, rig } = this, keep = rig.params; rig.params = { open: 1, bodyPitch: 1, tailSpread: .8, legsTuck: 1 }; s.home(); rig.params = keep; const H = s.H, r = k => s.R[k % s.R.length] - .5, c = Math.cos(yaw), n = Math.sin(yaw); let mx = 0, mz = 0;
    for (let i = 0; i < s.n; i++) { mx += H[i * 8] / s.n; mz += H[i * 8 + 2] / s.n; }
    return this.plan = Array.from({ length: s.n }, (_, i) => {
      const k = i * 8, f = apart + r(i * 4) * .25, px = (H[k] - mx) * f + r(i * 4 + 1) * .012, pz = (H[k + 2] - mz) * f + r(i * 4 + 2) * .012;
      return { x: x + px * c + pz * n, z: z - px * n + pz * c, q: new THREE.Quaternion().setFromAxisAngle(UP, yaw + r(i * 4 + 3) * .5).multiply(q.setFromEuler(e.set(r(i * 4 + 5) * .25, 0, r(i * 4 + 6) * .25))).multiply(q2.fromArray(H, k + 4)) };
    });
  }
  /** Skip the drift: everything already lies where the plan says. */
  lay(...a) { this.layout(...a).forEach((g, i) => this.set.place(i, g.x, this.set.float, g.z, g.q)); }

  /** Bring the pieces back to a bird standing at p. */
  call(p, yaw, time = 4) { const { set: s } = this; this.plan = null; this.rig.params = {}; /* not the pose of the flight it was struck in */ this.stand(p, yaw); s.call(i => s.R[i * 4] * time * .55, i => time * (.32 + .2 * s.R[i * 4 + 1])); }
  stand(p, yaw) { this.p.copy(p); this.q.setFromAxisAngle(UP, yaw); this.flying = false; this.air.set(0); this.v.set(0, 0, 0); this.yaw = yaw; }

  /** Leave the ground: a jump first, wings after. */
  leap(dir, speed = 2.6) { this.v.copy(dir).setY(0).normalize().multiplyScalar(speed).setY(speed * .62); this.flying = true; this.t = 0; this.w.hear('wing', this.p, { size: .25, gain: 1 }); }
  chirp(o) { this.w.hear('chirp', this.p, { size: .3, ...o }); }

  update(dt, now, pull, real) {
    const s = this.set; this.t += dt * (this.flying && this.t * 1.25 % 1.18 > .58 ? clamp(1 + this.v.y * .45, .35, 2.5) : 1);
    if (this.plan) for (let i = 0; i < s.n; i++) { const g = this.plan[i]; s.tide(i, g.x, g.z, g.q, dt, 1.9); }
    if (s.mended === 1) this.#live(dt, now); s.pull = pull; s.update(dt, now);
  }

  #live(dt, now) {
    const { p, q: Q, v, rig, air } = this, speed = v.length();
    if (this.flying && this.goal && dt > 0) {
      // steer like a bird: turn by banking, never sideways
      const g = at(this.goal, now), top = at(this.speed, now); A.copy(g).sub(p); const D = A.length(); A.multiplyScalar(Math.min(top, D * 2.4) / Math.max(D, 1e-4)).sub(v).multiplyScalar(3.2); const lim = 9 + top * 1.6; if (A.length() > lim) A.setLength(lim);
      const { whale, vessels } = this.w, need = vessels.dodge(p, v, .55, Y).length(), have = need ? A.dot(Y) / need : 0; if (have < need) A.addScaledVector(Y, Math.min(need, 70) / need - have / need);
      v.addScaledVector(A, dt); p.addScaledVector(v, dt); if (p.y < .035) { p.y = .035; v.y = Math.abs(v.y) * .3; }
      vessels.clear(p, .25, v); if (whale?.solid) whale.hull.glance(p, v, 2);
    }
    const fast = this.flying ? smooth(.2, 2.5, speed) : 0; air.to([this.flying ? 1 : 0], this.flying ? .32 : .5, dt); const k = clamp(air.x[0]);
    if (this.flying) { // heading along the velocity, body rolled into the turn
      Z.copy(v); if (speed < .4) Z.set(0, 0, 1).applyQuaternion(Q); Z.normalize(); A.setY(0).multiplyScalar(.25 * fast); this.up.lerp(Y.copy(UP).add(A), 1 - Math.exp(-dt * 6)); X.crossVectors(this.up, Z).normalize(); Y.crossVectors(Z, X); Q.slerp(q.setFromRotationMatrix(M.makeBasis(X, Y, Z)), 1 - Math.exp(-dt * (6 + 8 * fast)));
    } else Q.slerp(q.setFromAxisAngle(UP, this.yaw), 1 - Math.exp(-dt * 5));
    swallowIdle(now, 1, this.idle); swallowFlight(this.t, 1.25, this.flight); const o = rig.params; for (const c in this.flight) o[c] = mix(this.idle[c] ?? 0, this.flight[c], k); for (const c in this.idle) if (!(c in this.flight)) o[c] = this.idle[c] * (1 - k);
    if (k > 0) { const bank = Math.atan2(this.up.x * -Z.z + this.up.z * Z.x, this.up.y) * k, tight = smooth(.25, 1.1, Math.abs(bank)); o.tailSpread = Math.max(o.tailSpread ?? 0, tight); o.headRoll = (o.headRoll ?? 0) - clamp(bank * .8, -.5, .5); } // in a turn the tail opens, and the head stays level
    // the shake that settles the plumage, the crouch before the jump, and a look at whoever is there
    this.shiver = Math.max(0, this.shiver - dt); const sh = smooth(0, .35, this.shiver) * (1 - k); o.ruffle = Math.max(o.ruffle ?? 0, sh); o.headRoll = (o.headRoll ?? 0) + Math.sin(now * 61) * .22 * sh; o.open = Math.max(o.open ?? 0, sh * (.10 + .05 * Math.sin(now * 53))); o.crouch = Math.max(o.crouch ?? 0, this.crouch * (1 - k));
    if (this.eyes) { A.copy(at(this.eyes, now)).sub(p).applyQuaternion(q.copy(Q).conjugate()); const yaw = clamp(Math.atan2(A.x, A.z), -1.5, 1.5), pitch = clamp(Math.atan2(A.y - .1, Math.hypot(A.x, A.z)), -.6, .6); this.head.to([yaw, pitch], .28, dt); o.headYaw = mix(o.headYaw ?? 0, this.head.x[0], .92); o.headPitch = mix(o.headPitch ?? 0, this.head.x[1], .8); } else this.head.set(o.headYaw ?? 0, o.headPitch ?? 0);
    if (this.flying && p.y < .22 && dt > 0) for (const s of [-1, 1]) { const a = this.flight.flap ?? 0; A.set(s * Math.cos(a), Math.sin(a), 0).multiplyScalar(.15).applyQuaternion(Q).add(p); if (A.y < .03) { this.w.dust.emit({ x: A.x, y: .004, z: A.z, vx: v.x * .35, vy: .5, vz: v.z * .35, n: 384 * dt, spread: .012, speed: .35, size: .0022, life: .4, heat: -1 }); this.w.sea.pour(A.x, A.z, .03, 3 * dt, v.x * .1, v.z * .1); } }
    const f = this.flight.flap ?? 0; if (this.flying && f < 0 && this.lastFlap >= 0 && this.w.rig.focus < 20) this.w.hear('stroke', p, { size: .08, gain: .35 / Math.max(1, this.w.rig.focus / 2) }); this.lastFlap = f;
  }
  dispose() { this.set.dispose(); }
}

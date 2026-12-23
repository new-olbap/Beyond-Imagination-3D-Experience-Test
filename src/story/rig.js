import * as THREE from 'three';
import { Follow, clamp, drift, mix, smooth } from '../core/motion.js';

const V = new THREE.Vector3(), W = new THREE.Vector3(), ZERO = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), at = (x, now) => typeof x === 'function' ? x(now) : x;

const RATIO = 1; // the narrowest window, width / height, that a shot is composed for unless it says otherwise: a narrower one sees more above and below, never less at the sides

/** The operator. One continuous take: a shot only moves the goals, springs carry the camera there. */
export class Rig {
  constructor(camera) {
    this.camera = camera; this.eye = new Follow(0, 1, 5); this.look = new Follow(0, 1, 0); this.lens = new Follow(30, 0, Math.log(8)); this.sharp = new Follow(Math.log(5)); this.sway = new Follow(0, 0); this.grip = new Follow(1, 1);
    this.focus = 5; this.fstop = 8; this.trauma = 0; this.hand = 1; this.parallax = 1; this.calm = false; this.now = 0; this.clear = null; /* clear(p): out of what the camera must not go through */ this.quick = 2; /* radians a second, at most */ this.aim = null; this.late = new Follow(0, 0); this.goal = { eye: new THREE.Vector3(0, 1, 5), look: new THREE.Vector3(), fov: 30, roll: 0, fstop: 8, lag: 2, ratio: RATIO };
  }
  /** eye, look, focus: Vector3 (focus: also metres), roll and fov: radians and degrees, or functions of time. lag: seconds to arrive. exact: this very angle, whatever the window. carry(): velocity of what the shot follows, so that a chase does not fall behind. pace(): how fast its time runs: in slow motion the chase is slow too, or the camera would run into what it follows. hold: once there, trail by no more than this many seconds, however it turns. tall: what is different in a window held upright. */
  shot({ tall, ...o }, cut = false) { this.goal = { ...this.goal, roll: 0, focus: null, carry: null, pace: null, lagLook: undefined, hold: 0, exact: false, ratio: RATIO, since: this.now, ...o, ...(this.camera.aspect < .8 && tall) }; if (cut) this.snap(); return this; }
  snap() { const g = this.goal, e = at(g.eye, this.now), l = at(g.look, this.now); this.eye.set(e.x, e.y, e.z); this.look.set(l.x, l.y, l.z); this.lens.set(this.angle(g), at(g.roll, this.now), Math.log(g.fstop)); this.sharp.set(Math.log(this.distance(g))); this.grip.set(this.hand, this.parallax); this.aim = null; this.late.set(0, 0); }
  angle(g) { const fov = at(g.fov, this.now); return g.exact ? fov : Math.atan(Math.tan(fov * Math.PI / 360) * Math.max(1, g.ratio / this.camera.aspect)) * 360 / Math.PI; }
  distance(g) { const f = at(g.focus, this.now); if (typeof f === 'number') return Math.max(.02, f); const p = f ?? W.fromArray(this.look.x); return Math.max(.02, V.fromArray(this.eye.x).distanceTo(p)); }

  update(dt, now, px = 0, py = 0) {
    this.now = now; const g = this.goal, c = this.camera, l = g.hold ? mix(g.lag, g.hold, smooth(.4, 1.6, (now - g.since) / g.lag)) : g.lag, e = at(g.eye, now), m2 = g.lagLook ?? l * .7, c0 = g.carry?.() ?? ZERO, d = dt * (g.pace?.() ?? 1), a = (l - d) / 2, b = (m2 - d) / 2; this.eye.to([e.x + c0.x * a, e.y + c0.y * a, e.z + c0.z * a], l, d); const t = at(g.look, now); this.look.to([t.x + c0.x * b, t.y + c0.y * b, t.z + c0.z * b], m2, d); // a critically damped follower trails by lag / 2, less half an image: it is told where things are at the end of it
    this.lens.to([this.angle(g), at(g.roll, now), Math.log(g.fstop)], Math.min(l, 1.6), dt); const [fov, roll, n] = this.lens.x; this.fstop = Math.exp(n); this.focus = Math.exp(this.sharp.to([Math.log(this.distance(g))], Math.min(l, 1.6) * .5, dt).x[0]); // the lens is there before the camera is
    const m = this.calm ? .25 : 1; this.sway.to([px * m, py * m], 1.1, dt); const [hand, lean] = this.grip.to([this.hand, this.parallax], 1.6, dt).x; this.trauma = Math.max(0, this.trauma - dt * 1.1);
    c.position.fromArray(this.eye.x); c.up.set(0, 1, 0); V.fromArray(this.look.x); const D = c.position.distanceTo(V); c.lookAt(V);
    // the hand leans with the visitor, breathes, and flinches when something breaks
    W.set(this.sway.x[0] * D * .05 * lean + drift(now * .5, 1) * D * .0022 * hand * m, this.sway.x[1] * D * .028 * lean + drift(now * .5, 2) * D * .0018 * hand * m, 0).applyQuaternion(c.quaternion); const h0 = Math.max(.012, c.position.y); if (W.y < 0) W.y = h0 * Math.expm1(W.y / h0); // the closer to the water, the less it leans down
    c.position.add(W); this.clear?.(c.position); if (c.position.y < .012) c.position.y = .012; c.lookAt(V);
    // what it looks at may pass close by, or overhead: nobody turns round quicker than this with a camera in hand, and what is missing is caught up gently
    E.setFromQuaternion(c.quaternion, 'YXZ'); const aim = [E.y, E.x], late = this.late, most = this.quick * dt;
    if (this.aim) aim.forEach((a, k) => { const turn = wrap(a - this.aim[k]); late.x[k] = wrap(late.x[k] + turn - clamp(turn, -most, most)); });
    this.aim = aim; late.to([0, 0], l * .6, dt); c.quaternion.setFromEuler(E.set(aim[1] - late.x[1], aim[0] - late.x[0], 0));
    const s = this.trauma * this.trauma * (this.calm ? .15 : 1) * .02, h = hand * .0016 * m; c.quaternion.multiply(Q.setFromEuler(new THREE.Euler(drift(now * .6, 3) * h + Math.sin(now * 47) * s, drift(now * .55, 4) * h + Math.sin(now * 41 + 1) * s, roll + Math.sin(now * 37 + 2) * s * .7)));
    c.fov = clamp(fov, 4, 100); c.near = clamp(Math.min(this.focus * .04, c.position.y * .6), .008, 1); /* always before the water: cut open, the sea shows the sky below */ c.far = 6000;
  }
  /** Ray through the visitor's hand. */
  ray(x, y, origin, dir) { const c = this.camera; origin.copy(c.position); dir.set(x, y, .5).unproject(c).sub(origin).normalize(); }
}

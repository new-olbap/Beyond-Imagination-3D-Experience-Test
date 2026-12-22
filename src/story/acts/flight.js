import * as THREE from 'three';
import { clamp, mix, smooth } from '../../core/motion.js';
import { AT, RADIUS } from '../../actors/moon.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Act 4. Something this heavy leaves the sea. */
export class FlightAct {
  constructor(w) { this.w = w; }

  enter(cold) {
    const { w } = this, { whale: a } = w; w.night(true); if (cold) { w.light.go('deep', 0); w.drop.light = 1; w.ui.theme(1); w.time(1, 0); w.awaken(); w.grow(1.2, 0); w.rig.shot({ eye: V(140, 6, -130), look: V(90, 34, -230), fov: 42, focus: 100 }, true); }
    const { p } = a, end = V(AT.x + 10, AT.y - 6, AT.z + RADIUS + 62); this.curve = new THREE.CatmullRomCurve3([p.clone(), p.clone().add(V(46, -7, -4)), p.clone().add(V(104, 6, -26)), V(150, 62, -330), V(104, 118, -418), V(20, 150, -448), end.clone().add(V(-52, -4, 14)), end], false, 'centripetal');
    this.u = 0; this.v = 0; this.len = this.curve.getLength(); w.canHold = true; w.reach = null; w.grow(1.4, 3); w.ui.clear(); w.sea.setWindow(p.x + 40, p.z + 10, 360);
    w.flock.follow = () => V(0, 40, -14).applyQuaternion(a.q).add(a.p); w.flock.size = 40; w.swallow.speed = 45;
  }

  update(dt, now) {
    const { w } = this, { whale: a, moon: m } = w, pull = w.pull.x[0], t = this.u * this.len; // metres swum
    if (this.going) { this.v += ((mix(7, 23, smooth(0, 110, t)) * (1 + .3 * pull)) * (1 - .82 * smooth(this.len - 95, this.len - 8, t)) - this.v) * (1 - Math.exp(-dt * .7)); this.u = Math.min(1, this.u + this.v * dt / this.len); a.follow(this.curve, this.u, dt); }
    a.goal.amp = mix(.5, 1.05, clamp(this.v / 22)) + pull * .25; a.beat = mix(.5, 1.25, clamp(this.v / 23)) * (1 + pull * .3); a.goal.sweep = .15; a.goal.arch = this.going ? .35 * Math.sin(Math.PI * smooth(20, 170, t)) : -.2;
    const h = a.p.y; if (h < 34 && this.going) for (let i = 0; i < 5; i++) { const z = (Math.random() - .5) * 160, p = V((Math.random() - .5) * 22, -12, z).applyQuaternion(a.q).add(a.p); w.sea.impulse(p.x, p.z, 4 + Math.random() * 3, (Math.random() - .6) * 300 * dt * smooth(36, 8, h)); if (Math.random() < 15 * dt) w.hear('drip', p, { size: 1, gain: .5 }); }
    w.engine.focus.set(a.p.x, a.p.y, a.p.z, 105); w.light.sun = smooth(150, 330, -a.p.z - 100);
    if (this.wings && Math.random() < 11 * dt) { const p = w.flock.follow(), near = clamp(1 - p.distanceTo(w.camera.position) / 60); if (Math.random() < near) w.audio.play(Math.random() < .12 ? 'chirp' : 'wing', { size: .1 + Math.random() * .2, pan: Math.random() * 1.6 - .8, gain: .5 * near }); }
    // the debris of the moon parts before the gold, and turns in the wake
    m.stir(w.drop.pos, dt, pull, now);
  }
  tap() { this.w.poke(); }

  *script() {
    const { w } = this, { whale: a } = w, side = (x, y, z) => () => V(x, y, z).applyQuaternion(a.q).add(a.p), vel = () => V(0, 0, this.v).applyQuaternion(a.q);
    // it gathers itself, then goes
    w.rig.shot({ eye: V(a.p.x + 118, 5, a.p.z + 84), look: side(0, 2, 40), fov: 40, fstop: 11, focus: () => a.p, lag: 4.5 }); yield 1.6; this.going = true; w.hear('swell', a.p, { size: 1 }); yield () => this.u * this.len > 70;
    w.hear('breach', a.p, { size: 1 }); w.rig.trauma = .55; w.light.go('heights', 8); w.rig.shot({ eye: side(-46, -9, 74), look: side(0, 4, 8), carry: vel, fov: 50, fstop: 11, focus: () => a.p, lag: 3.4 }); yield () => this.u * this.len > 165;
    // along its back, through the orchard; the whole flight of swallows comes from behind the visitor, close enough to touch, and shows the way
    const t0 = w.now, since = () => w.now - t0, seat = () => side(-13, 36 - 14 * smooth(0, 2.2, since()), mix(-46, -6, smooth(1, 9, since())))(), ahead = from => side(3, 22, 60)().lerp(AT, .25 + .35 * smooth(4, 9, since())).sub(from).normalize();
    w.hear('song', a.p, { size: 1 }); w.rig.shot({ eye: seat, look: () => { const e = V(...w.rig.eye.x); return ahead(e).multiplyScalar(60).add(e); } /* the hand leans by a share of this distance */, carry: vel, fov: 50, fstop: 5.6, focus: side(-2, 22, 30), lag: 3.2, hold: .7 });
    w.flock.follow = () => { const k = clamp((since() - 2.4) / 5) ** 1.5, e = seat(), f = ahead(e); return e.addScaledVector(V(0, 1, 0).cross(f).normalize(), 4 + 22 * k).addScaledVector(f, 96 * k - 16).add(V(0, 4 + 6 * k, 0)); }; // to the left, where the sky is dark
    w.flock.size = 10; w.flock.span = 3; this.wings = true; yield () => this.u * this.len > 370; this.wings = false; w.flock.span = 1.6; w.flock.follow = side(20, 42, 50);
    // and lets it go: a hundred and eighty metres of whale, and what it is swimming to
    const t1 = w.now; w.rig.shot({ eye: () => V(AT.x + 50, AT.y - 38 + 150 * (1 - smooth(.2, 2, w.now - t1)), AT.z + 415) /* up first, over the trees */, look: () => AT.clone().lerp(a.p, .4), fov: 46, fstop: 11, focus: () => a.p, lag: 5.5 }); yield () => this.u > .93;
  }
}

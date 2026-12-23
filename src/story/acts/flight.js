import * as THREE from 'three';
import { clamp, mix, smooth } from '../../core/motion.js';
import { AT } from '../../actors/moon.js';
import { ASLEEP, BEFORE } from '../journey.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Act 4. Something this heavy leaves the sea. */
export class FlightAct {
  constructor(w) { this.w = w; }

  enter(cold) {
    const { w } = this, { whale: a } = w; w.night(true); if (cold) { w.light.go('deep', 0); w.drop.light = 1; w.ui.theme(1); w.time(1, 0); w.awaken(); w.grow(1.2, 0); w.rig.shot({ eye: V(140, 6, -130), look: V(90, 34, -230), fov: 42, focus: 100 }, true); }
    a.s = ASLEEP; a.pace = 0; a.set.mat.main.uniforms.uDry.value = 1e3; a.goal.arch = .8; /* it lifts its tail */ w.canHold = true; w.reach = null; w.grow(1.4, 3); w.ui.clear(); w.sea.setWindow(200, -280, 420);
    w.flock.follow = () => V(0, 40, -14).applyQuaternion(a.q).add(a.p); w.flock.size = 40; w.swallow.speed = 45;
  }

  update(dt, now) {
    const { w } = this, { whale: a, moon: m } = w, pull = w.pull.x[0], { s } = a;
    if (this.going) a.swim(w.ways.journey, (mix(9, 35, smooth(ASLEEP, 290, s)) - 5 * smooth(520, 720, s)) * (1 + .2 * pull), dt, 0, smooth(ASLEEP, ASLEEP + 30, s)); a.goal.sweep = .12 + .1 * smooth(330, 200, s); a.goal.flap = .1; // an arm folded further would tear the shoulder
    w.engine.focus.set(a.p.x, a.p.y, a.p.z, 105); w.light.sun = smooth(150, 330, -a.p.z - 100); m.glow(mix(.5, .6, smooth(420, 620, s)), dt);
    if (this.wings && Math.random() < 11 * dt) { const p = w.flock.follow(), near = clamp(1 - p.distanceTo(w.camera.position) / 60); if (Math.random() < near) w.audio.play(Math.random() < .12 ? 'chirp' : 'wing', { size: .1 + Math.random() * .2, pan: Math.random() * 1.6 - .8, gain: .5 * near }); }
    // the debris of the moon parts before the gold, and turns in the wake
    m.stir(w.drop.pos, dt, pull, now);
  }
  tap() { this.w.poke(); }

  *script() {
    const { w } = this, { whale: a } = w, side = (x, y, z) => () => V(x, y, z).applyQuaternion(a.q).add(a.p), vel = () => V(0, 0, a.pace).applyQuaternion(a.q), at = s => () => a.s > s;
    // it gathers itself, then goes
    w.rig.shot({ eye: V(186, 5, -118), look: side(0, 2, 52), fov: 42, fstop: 11, focus: () => a.p, lag: 4.5, tall: { eye: V(172, 4, -146), look: side(0, 2, 60) } }); yield 1.2; this.going = true; w.hear('swell', a.p, { size: 1 }); yield at(205); w.audio.play('hush', { size: .4 }); yield at(236);
    w.light.go('heights', 8); w.rig.shot({ eye: () => { const e = side(-46, -9, 74)(); e.y = Math.max(e.y, 9); return e; } /* never under the water */, look: side(0, 4, 8), carry: vel, fov: 50, fstop: 11, focus: () => a.p, lag: 3.4, tall: { eye: () => { const e = side(-46, -9, 125)(); e.y = Math.max(e.y, 9); return e; }, look: side(0, 10, 66), ratio: 1.1 } }); yield at(250); w.hear('breach', a.p, { size: 1 }); w.audio.score?.down(); w.rig.trauma = .55; yield at(285);
    // seen whole, from far off: it passes before what it is looking for
    w.grow(4, 2); w.rig.shot({ eye: V(446, 6, -190), look: () => { const m = side(0, 4, -10)(); m.y = Math.max(m.y, 12); return m.lerp(AT, .08); }, fov: 40, fstop: 11, focus: () => a.p, lag: 2.6, lagLook: 1 }); yield at(410); w.time(.55, .5); yield at(450); w.time(1, .8); yield at(478); w.grow(1.4, 2);
    // along its back, through the orchard; the whole flight of swallows comes from behind the visitor, close enough to touch, and shows the way
    const t0 = w.now, since = () => w.now - t0, seat = () => side(-13, 36 - 14 * smooth(0, 2.2, since()), mix(-46, -6, smooth(1, 9, since())))(), ahead = from => side(3, 22, 60)().lerp(AT, .25 + .35 * smooth(4, 9, since())).sub(from).normalize();
    w.hear('song', a.p, { size: 1 }); w.rig.shot({ eye: seat, look: () => { const e = V(...w.rig.eye.x); return ahead(e).multiplyScalar(60).add(e); } /* the hand leans by a share of this distance */, carry: vel, fov: 50, fstop: 5.6, focus: side(-2, 22, 30), lag: 3.2, hold: .7 });
    w.flock.follow = () => { const k = smooth(2.4, 8.4, since()), e = seat(), f = ahead(e); return e.addScaledVector(V(0, 1, 0).cross(f).normalize(), 4 + 22 * k).addScaledVector(f, 96 * k - 16).add(V(0, 4 + 6 * k, 0)); }; // to the left, where the sky is dark
    w.flock.size = 10; w.flock.span = 3; this.wings = true; yield at(790); this.wings = false; w.flock.span = 1.6; w.flock.follow = side(20, 42, 50);
    // and lets it go: a hundred and eighty metres of whale, and what it is swimming to
    const t1 = w.now; w.rig.shot({ eye: () => V(AT.x + 50, AT.y - 38 + 150 * (1 - smooth(.2, 2, w.now - t1)), AT.z + 415) /* up first, over the trees */, look: () => AT.clone().lerp(a.p, .4), fov: 46, ratio: 1.25, fstop: 11, focus: () => a.p, lag: 5.5 }); yield at(BEFORE);
  }
}

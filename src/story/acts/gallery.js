import * as THREE from 'three';
import { LOCKED } from '../../sim/shards.js';
import { AT, RADIUS } from '../../actors/moon.js';
import { smooth } from '../../core/motion.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), STAY = 17; // seconds of quiet before the camera wanders on
const ROUND = new THREE.CatmullRomCurve3([V(150, 46, -300), V(90, 58, -170), V(-40, 40, -120), V(-150, 52, -230), V(-130, 84, -400), V(20, 96, -455), V(140, 70, -410)], true, 'centripetal'), LENGTH = ROUND.getLength(); // the long way round, between the water and the moon

/** Everything mended, in its place, for good. The whale gave its colours to the moon: it comes back white. */
export function stage(w) {
  const { whale: a, moon: m, vessels: v, swallow: s, flock: f } = w; w.awaken(); a.still = 0; Object.assign(a.goal, { arch: 0, flap: 0 }); w.rig.hand = w.rig.parallax = 1; a.set.mat.main.uniforms.uTiles.value.y = 1; a.set.mat.main.uniforms.uLume.value.x = .22; a.set.gravity = 3.2; a.gaze = w.drop.pos; a.set.seamMat.uniforms.uFlow.value.w = 0; a.follow(ROUND, .06, 10); m.set.mend(-20); m.lume.x = .95; w.light.sun = 0; w.sound.moon = 1;
  for (const b of v.all) { b.set.mend(-20); } s.goal = null; s.set.mend(-20); s.stand(v.perch, 2.6); s.eyes = () => w.camera.position; f.follow = () => V(0, 30, -20).applyQuaternion(a.q).add(a.p); f.size = 46; w.orchard.petals.u.uFall.value = .8;
}

/** Afterwards. Nothing left to do, nothing forbidden: break, mend, or only look. It never ends and never stands still. */
export class GalleryAct {
  constructor(w) { this.w = w; }

  enter(cold) {
    const { w } = this; w.canHold = true; w.reach = null; this.t = 0; this.place = -1; w.white(0, cold ? 0 : 2.6); if (cold) { stage(w); w.night(true); w.light.go('gallery', 0); w.ui.theme(1); w.time(1, 0); w.drop.light = 1; w.rig.shot({ eye: V(.2, 1.5, -2.4), look: V(1.5, 4.2, -30), fov: 46, focus: 18 }, true); }
    w.sound.moon = 1; this.sets = [...w.vessels.all.map(v => v.set), ...w.orchard.trees.map(t => t.set), w.whale.set, w.moon.set, w.swallow.set];
  }

  /** What the visitor points at, among everything that exists. */
  under() { const { w } = this; let hit = null; for (const s of this.sets) { const h = w.pick(s); if (h && (!hit || h.t < hit.t)) hit = { ...h, s }; } return hit; }

  tap() {
    const { w } = this, h = this.under(), bird = w.swallow; this.quiet = 0; if (!h) return void (w.drop.pos.y < w.drop.scale * 6 && w.sea.impulse(w.drop.pos.x, w.drop.pos.z, w.drop.scale * 2, -w.drop.scale * 8));
    if (h.s === bird.set) { this.flee(); return; } // it has been broken once, that was enough
    const s = h.s, p = s.at(h.i, V(0, 0, 0)), big = s.root === w.moon.set.root, size = s.size, go = s === w.whale.set || w.orchard.trees.some(t => t.set === s) ? w.whale.v : V(0, 0, 0), R = big ? RADIUS * .42 : s === w.whale.set ? 17 : size * 7; if (s.mode[h.i] !== LOCKED) return void w.hear('clink', p, { size: .5 });
    s.gravity = big ? 0 : s === w.whale.set ? 3.2 : 9.8; const d = w.drop.pos.clone().sub(w.camera.position).normalize(); s.burst(p.x - d.x * size, p.y - d.y * size, p.z - d.z * size, big ? 22 : Math.sqrt(size) * 6, R, .5, go.x + d.x * size, go.y + d.y * size, go.z + d.z * size); w.hear('shatter', p, { size: Math.min(1, .3 + size * .12) }); w.rig.trauma = .4;
    w.dust.emit({ x: p.x, y: p.y, z: p.z, n: 60, spread: size, speed: size * 4, size: size * .02, life: 2.6, heat: .5 }); if (big) w.moon.glow(.8, 1); if (s === w.vessels.all.at(-1).set) this.flee();
  }
  flee() { const b = this.w.swallow; if (!b.flying) { b.chirp(); b.eyes = null; b.leap(V(Math.random() - .5, 0, -1)); } b.speed = 12; this.home = this.w.real + 7; const a = this.w.vessels.perch, k = Math.random() * 6; b.goal = () => V(a.x + Math.sin(this.w.now * .9 + k) * 9, 4 + Math.sin(this.w.now * 1.3) * 2, a.z - 6 + Math.cos(this.w.now * .9 + k) * 9); }

  update(dt, now, real) {
    const { w } = this, { whale: a, swallow: b } = w; w.sound.mend = Math.min(...this.sets.map(s => s.mended)); this.quiet = w.input.down || w.input.idle < .4 ? 0 : (this.quiet ?? 0) + real; this.t += real;
    // the white whale swims its long round between the moon and the water, and the birds with it
    this.u = ((this.u ?? .06) + dt * 17 / LENGTH) % 1; a.follow(ROUND, this.u, dt); a.goal.amp = .85; a.beat = .8; a.goal.sweep = .1; w.moon.glow(.95, dt);
    if (this.home && w.real > this.home && b.flying && w.vessels.all.at(-1).set.mended === 1) { const p = w.vessels.perch; b.goal = () => w.vessels.perch; b.speed = 9; if (b.p.distanceTo(p) < .14) { b.stand(p, 2.6); b.eyes = () => w.camera.position; this.home = 0; b.chirp(); } } else if (!b.flying && b.set.mended === 1) b.p.copy(w.vessels.perch);
    if (w.pull.x[0] > .25) { if (!this.calling) { this.calling = true; for (const s of this.sets) if (s.mended < 1) { s.arc = .8; s.call(i => s.R[i * 4] * 1.6, i => 2 + 1.4 * s.R[i * 4 + 1]); } } } else if (this.calling) { this.calling = false; for (const s of this.sets) s.drop(); } // hold: whatever lies broken, anywhere, starts for home
    if (this.t > STAY && this.quiet > 6) this.go(this.place + 1);
  }

  go(n) {
    const { w } = this, { whale: a, rig } = w, side = (x, y, z) => () => V(x, y, z).applyQuaternion(a.q).add(a.p); this.place = n % 4; this.t = 0; const tree = w.orchard.trees[0].set.root.p;
    [
      () => { w.grow(.05, 3); w.sea.setWindow(2, -26, 60); w.engine.focus.set(2, 2, -40, 30); rig.shot({ eye: V(-1.5, 1.35, -14), look: V(3.5, 5.5, -60), fov: 44, fstop: 8, focus: 26, lag: 7 }); },
      () => { w.grow(.012, 3); const p = w.vessels.perch; w.sea.setWindow(p.x, p.z, 14); w.engine.focus.set(p.x, p.y, p.z, 4); rig.shot({ eye: p.clone().add(V(-.34, .10, .62)), look: () => w.vessels.perch.add(V(.06, .07, 0)), fov: 27, fstop: 2.4, focus: () => w.vessels.perch.add(V(0, .07, 0)), lag: 6 }); },
      () => { // onto its back: round the flank it comes from, then down between the trees
        w.grow(.10, 4); const flank = Math.sign(V(0, 0, 0).copy(w.camera.position).sub(a.p).dot(V(1, 0, 0).applyQuaternion(a.q))) || 1, over = V(flank * 36, a.top + 24, -30), seat = V(-6.5, a.top + 3.2, -9);
        rig.shot({ eye: () => side(...over.clone().lerp(seat, smooth(2, 7, this.t)))(), look: side(3, a.top + 7, 40), carry: () => a.v, fov: 46, fstop: 4, focus: () => tree, lag: 5, hold: .8 });
      },
      () => { w.grow(1.5, 4); w.sea.setWindow(AT.x - 40, AT.z + 330, 400); rig.shot({ eye: V(AT.x - 70, 16, AT.z + 420), look: () => V(AT.x, AT.y * .8, AT.z).lerp(a.p, .12), fov: 46, fstop: 16, focus: 330, lag: 9 }); },
    ][this.place]();
  }

  *script() {
    const { w } = this; this.go(0); yield 3; w.ui.caption({ title: 'free.title', note: 'free.note' }); yield 14; w.ui.clear();
  }
}

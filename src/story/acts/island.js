import * as THREE from 'three';
import { orAfter, clamp, mix, swell, smooth } from '../../core/motion.js';
import { ISLAND } from '../../actors/whale.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Act 3. This is not an island. */
export class IslandAct {
  constructor(w) { this.w = w; }

  enter(cold) {
    const { w } = this, { orchard: o } = w; w.night(true); if (cold) { w.light.go('spring', 0); w.drop.light = 1; w.ui.theme(1); w.time(1, 0); w.swallow.hover(V(26, 9, -226), 0); w.swallow.set.mend(-20); w.flock.arrive(ISLAND.x, 30, ISLAND.z, 24); for (const t of o.trees) { t.set.mend(-20); t.bloom(-100); } o.petals.u.uFall.value = .5; w.grow(.2, 0); w.rig.shot({ eye: V(26, 6, -216), look: V(27, 6.4, -228), fov: 36, focus: 8 }, true); }
    this.y0 = w.whale.p.y; this.k = 0; w.whale.set.mat.main.uniforms.uDry.value = -this.y0; /* what is an island never went under */ w.whale.solid = true; w.canHold = false; w.sea.setWindow(ISLAND.x, ISLAND.z + 20, 300); w.engine.focus.set(ISLAND.x, 6, ISLAND.z, 100);
    w.flock.follow = () => V(ISLAND.x + Math.sin(w.now * .3) * 26, w.whale.p.y + 26, ISLAND.z + Math.cos(w.now * .3) * 12); w.flock.size = 24;
  }

  update(dt, now) {
    const { w } = this, { whale: a, sea } = w; w.sound.mend = this.k; w.sound.tension = a.awake ? 0 : .4 + .6 * this.k; if (!this.rising) return; const n = a.deep.length, k = (a.set.locked - (a.set.n - n)) / n, was = a.p.y; this.k += (k - this.k) * (1 - Math.exp(-dt * .9)); a.p.y = mix(this.y0, 9, swell(this.k)); a.goal.arch = .25 * Math.sin(Math.PI * clamp(this.k));
    const v = (a.p.y - was) / Math.max(dt, 1e-3); if (v > .05) for (let i = 0; i < 6; i++) { const z = (Math.random() - .5) * 170, s = Math.random() < .5 ? -1 : 1; sea.impulse(a.p.x + z, a.p.z + s * (19 * Math.cos(z / 90 * 1.45) + 2), 5, v * 30 * dt * (Math.random() + .3)); if (i < 3) w.dust.emit({ x: a.p.x + z, y: 1, z: a.p.z + s * (19 * Math.cos(z / 90 * 1.45) + 3), vy: 3 + 3 * v, n: Math.min(670, w.dust.room / 80) * v * dt, spread: 3, speed: 2.5, size: .5, life: 3.5, heat: -1 }); } // lacquer pours off its flanks: by the second, whatever the screen, and no more than the tier has flakes for
    if (!this.held && this.k > .4) { this.held = true; w.audio.play('under', { size: .4 }); } if (!this.out && a.p.y > 0) { this.out = true; w.hear('breach', a.p, { size: 1 }); w.audio.score?.down(); } // a breath under water, then its back breaks the surface and everybody comes in
    w.rig.trauma = Math.max(w.rig.trauma, Math.min(.35, v * .05));
  }
  tap() { const { w } = this; if (!w.poke()) w.hear('ring', w.drop.pos, { size: .9, gain: .5 }); }

  *script() {
    const { w } = this, { whale: a, orchard: o, swallow: s } = w;
    // something breathes under the roots
    w.hear('song', V(ISLAND.x, -10, ISLAND.z), { size: 1, gain: .6 }); w.rig.trauma = .32; for (let i = 0; i < 14; i++) w.sea.impulse(ISLAND.x + (i - 7) * 14, ISLAND.z + 17, 6, .8); for (const t of o.trees) t.set.shake(t.set.root.p.x, 4, t.set.root.p.z, 1.5, 12); s.goal = () => w.flock.follow(); s.speed = 12; if (!s.flying) s.leap(V(1, 0, .4));
    w.grow(.45, 4); w.rig.shot({ eye: V(ISLAND.x + 4, 8.5, ISLAND.z + 44), look: V(ISLAND.x + 4, 5.5, ISLAND.z), fov: 40, ratio: 1.32, fstop: 8, focus: () => V(ISLAND.x, 4, ISLAND.z + 8), lag: 6 }); yield 3.2; w.ui.caption({ title: 'island.title', note: 'island.note' }); yield 2.6; w.ui.caption({ title: 'island.title', note: 'island.note', hint: 'island.hint' });
    a.set.seamMat.uniforms.uFlow.value.set(-1.5, 15, 6, .11); a.set.gild(() => 0); w.hear('seam', a.p, { size: 1 }); a.gather(13); w.canHold = true; yield orAfter(24, () => w.pull.x[0] > .3); this.rising = true; w.light.go('deep', 9); w.hear('swell', a.p, { size: 1 }); w.hear('drip', a.p, { size: 1 });
    // the longest pull back of the piece: from a flower to a mountain
    const k = () => smooth(0, .8, this.k); w.grow(1.6, 6); w.rig.shot({ eye: () => V(mix(ISLAND.x + 4, ISLAND.x - 26, k()), mix(8.5, 5, k()) + 14 * Math.sin(Math.PI * k()) /* over the lantern jar, not through it */, ISLAND.z + mix(44, 188, k())), look: () => V(mix(ISLAND.x + 4, ISLAND.x + 6, k()), mix(5.5, 24, k()), ISLAND.z), fov: 36, fstop: 11, focus: () => V(ISLAND.x, 10, ISLAND.z), lag: 3.5, tall: { eye: () => V(mix(ISLAND.x + 4, 66, k()), mix(8.5, 4, k()), ISLAND.z + mix(44, 135, k())), look: () => V(mix(ISLAND.x + 4, 62, k()), mix(13, 27, k()), ISLAND.z) } }); const whole = w.mending(() => a.set.mended === 1); yield orAfter(2.5, whole); w.ui.clear(); yield whole;
    // awake
    w.canHold = false; a.awake = 1; a.phase = 5.3; /* when it leaves, 21 s from now, its tail is up */ a.lids = 0; a.goal.amp = .35; a.goal.breathe = .5; w.audio.play('heart', { size: 1 }); yield 2.4; w.ui.caption({ title: 'whale.title', note: ['whale.note', { n: 214 + w.vessels.broken }] });
    const e = a.eyes.map(y => y.mesh.position).reduce((p, q) => q.z > p.z ? q : p); a.gaze = w.drop.pos; w.grow(.32, 3); w.rig.shot({ eye: () => V(e.x + 3.5, e.y - .8, e.z + 12.5), look: () => V(e.x + .8, e.y + .2, e.z), fov: 30, fstop: 4, focus: () => e, lag: 6.5 }); yield 4.4; a.lids = 1; w.hear('song', e, { size: .7, gain: .7 }); yield 6.5;
    // and it breathes
    w.ui.clear(); w.grow(1.2, 3); w.rig.shot({ eye: () => V(e.x + 34, 6, e.z + 74), look: () => V(e.x - 14, 34, e.z), fov: 42, fstop: 11, focus: () => e, lag: 5, tall: { eye: () => V(e.x - 4, 5, e.z + 84), look: () => V(e.x - 8, 44, e.z) } }); yield 1.4; w.hear('blow', e, { size: 1 }); w.rig.trauma = .4; for (let t = 0; t < 1.9; t += .06) { a.breathe(1.35 * Math.exp(-t * 1.1)); yield .06; } yield 3.6;
  }
}

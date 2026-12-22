import * as THREE from 'three';
import { Follow, clamp, mix, orAfter } from '../../core/motion.js';
import { AT, RADIUS } from '../../actors/moon.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), FACE = V(AT.x, AT.y, AT.z + RADIUS);

/** Act 5. The missing light, and what it takes to bring it back. */
export class MoonAct {
  constructor(w) { this.w = w; }

  enter(cold) {
    const { w } = this, { whale: a, moon: m } = w; w.night(true); w.light.sun = 1; if (cold) { w.light.go('heights', 0); w.drop.light = 1; w.ui.theme(1); w.time(1, 0); w.awaken(); a.p.set(AT.x - 40, AT.y - 8, AT.z + RADIUS + 70); a.q.setFromAxisAngle(V(0, 1, 0), 1.9); w.grow(2.4, 0); w.rig.shot({ eye: V(AT.x - 90, AT.y + 10, AT.z + 420), look: AT, fov: 46, focus: 300 }, true); }
    w.sea.setWindow(AT.x, AT.z + 100, 400); w.canHold = false; this.whole = m.own.length; this.count = -1; this.lamp = new Follow(0); this.pulse = 0; w.sound.moon = 0; this.turn = 0; a.goal.amp = .55; a.beat = .7;
    w.flock.follow = () => V(AT.x - 14 + Math.sin(w.now * .17) * 70, AT.y - 26 + Math.sin(w.now * .29) * 22, AT.z + RADIUS + 74); w.flock.size = 34;
  }

  update(dt, now) {
    const { w } = this, { whale: a, moon: m } = w, k = m.set.locked, given = clamp((k - this.whole) / m.gift.length); w.engine.focus.set(AT.x, AT.y, AT.z + 40, 190); this.k = Math.min(1, k / this.whole); w.sound.moon = this.k; w.sound.mend = m.set.mended; w.sound.tension = this.asked && !this.given ? .8 : 0; m.glow(mix(.55, 1.15, this.k) + (this.gift ? .9 * given : 0), dt);
    w.light.halo = Math.max(0, m.lume.x - .3); this.pulse *= Math.exp(-dt * 1.5); a.set.mat.main.uniforms.uLume.value.x = this.lamp.to([this.given ? 1.6 * (1 - given) : this.offered ? .9 : 0], 3, dt).x[0] + this.pulse * 1.5; // the light goes from one to the other
    if (this.counting && k !== this.count) { this.count = k; w.ui.update(['count', { k, n: m.set.n }]); }
    if (!this.offered) { // it waits, swimming on the spot in long figures of eight
      this.turn += dt * .11; const s = this.turn, p = V(AT.x + Math.sin(s * 2 + .4) * 58, AT.y - 34 + Math.sin(s * 4) * 10, AT.z + RADIUS + 86 + Math.cos(s * 2) * 26), d = p.clone().sub(a.p); a.p.addScaledVector(d, 1 - Math.exp(-dt * .35)); if (d.lengthSq() > .01) a.q.slerp(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(d, V(0, 0, 0), V(0, 1, 0))), 1 - Math.exp(-dt * .5));
    } else if (!this.given) { const g = m.pose; a.p.lerp(g.p, 1 - Math.exp(-dt * .75)); a.q.slerp(g.q, 1 - Math.exp(-dt * .75)); const { phase = 0, ...goal } = g.params; Object.assign(a.goal, goal); a.still = 1; a.beat = 0; a.phase += (phase - (a.phase % (2 * Math.PI))) * (1 - Math.exp(-dt * .8)); }
  }

  tap() { const { w } = this; if (this.asked && !this.given) this.give(w.pick(w.whale.set)?.i); else w.poke(); }

  /** One beat of a very large heart: heard, and seen running through the gold. */
  heart() { this.pulse = 1; const { w } = this, p = w.whale.point(this.chest ??= w.whale.nearest(0, 0, 38), 0, 0, 38, V(0, 0, 0)); w.audio.play('heart', { size: 1 }); w.whale.set.ring(p, 2.2, 46, 9); w.rig.trauma = Math.max(w.rig.trauma, .12); }

  /** The gesture that broke the page is now the only gift that helps. */
  give(i) {
    const { w } = this, { whale: a, moon: m, orchard: o } = w, at = a.set.at(i ?? 0, V(0, 0, 0)); if (i === undefined) at.copy(FACE); this.given = true; w.rig.trauma = .8; w.time(0, 0); w.hear('shatter', at, { size: 1 }); w.hear('crack', at, { size: 1 }); a.set.gravity = 1.6;
    a.set.burst(at.x, at.y, at.z, 26, 260, .8, 0, 1.5, 7); m.offer(a.p); a.eyes.forEach(e => { e.mesh.visible = false; }); a.awake = 0; for (const t of o.trees) { t.scatter(at); }
  }

  *script() {
    const { w } = this, { moon: m, whale: a } = w, far = V(AT.x - 24, AT.y + 6, AT.z + 470);
    w.light.go('moon', 7); w.grow(3.2, 3); w.rig.shot({ eye: far, look: V(AT.x + 30, AT.y + 8, AT.z), fov: 44, fstop: 16, focus: () => FACE, lag: 5 }); yield 2.6; w.ui.caption({ title: 'moon.title', note: 'moon.note', hint: 'moon.hint' });
    m.call(13); w.canHold = true; yield orAfter(24, () => w.pull.x[0] > .3); this.counting = true; w.rig.shot({ eye: () => far.clone().add(V(Math.sin(this.k * 2.2) * 60, 0, -60 * this.k)), look: () => V(AT.x + 30 * (1 - this.k), AT.y + 6, AT.z), fov: 42, fstop: 16, focus: () => FACE, lag: 5 }); yield w.mending(() => m.set.locked >= this.whole);
    // the count stops short
    this.counting = false; w.canHold = false; yield .8; w.ui.caption({ title: 'moon.title', note: 'moon.missing' }); w.rig.shot({ eye: V(AT.x, AT.y, AT.z + 372), look: AT.clone(), fov: 41, fstop: 16, focus: () => FACE, lag: 4.5 }); yield 3.4; this.offered = true; w.hear('song', a.p, { size: 1, gain: .8 }); yield 7;
    a.gaze = w.camera.position; this.asked = true; for (let n = 0; n < 6 && !this.given; n++) { this.heart(); yield orAfter(2.9, () => this.given); } if (!this.given) this.give();
    // silence, then a slow rain of porcelain
    w.ui.clear(); yield .12; w.time(.07, 0); w.rig.shot({ eye: V(AT.x + 16, AT.y - 10, AT.z + 330), look: AT.clone(), fov: 44, fstop: 16, focus: () => FACE, lag: 7 }); yield 1.6; w.time(.3, 1.2); yield 1.8; w.time(1, 2); yield .8; this.gift = true; w.auto = true; m.take(6.5); w.canHold = true; yield () => m.set.mended === 1;
    w.auto = false; w.canHold = false; w.hear('resonance', AT, { size: 1 }); w.ui.caption({ title: 'moon.title', note: 'moon.done' }); w.rig.shot({ eye: V(AT.x, AT.y + 2, AT.z + 402), look: AT.clone(), fov: 42, fstop: 16, focus: () => FACE, lag: 6 }); yield 6.5; w.ui.clear(); yield 1;
  }
}

import * as THREE from 'three';
import { Follow, clamp, mix, orAfter, smooth } from '../../core/motion.js';
import { AT, RADIUS } from '../../actors/moon.js';
import { BEFORE, UNDER, BELOW } from '../journey.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), FACE = V(AT.x, AT.y, AT.z + RADIUS), TURN = Math.PI * 2;

/** Act 5. The missing light, and what it takes to bring it back. */
export class MoonAct {
  constructor(w) { this.w = w; }

  enter(cold) {
    const { w } = this, { whale: a, moon: m } = w; w.night(true); w.light.sun = 1; if (cold) { w.light.go('heights', 0); w.drop.light = 1; w.ui.theme(1); w.time(1, 0); w.awaken(); a.s = BEFORE; a.pace = 30; a.swim(w.ways.journey, 30, 0); w.grow(2.4, 0); w.rig.shot({ eye: V(AT.x + 50, AT.y - 38, AT.z + 415), look: AT, fov: 46, focus: 300 }, true); }
    w.sea.setWindow(-130, -570, 420); w.canHold = false; this.whole = m.own.length; this.count = -1; this.lamp = new Follow(0); this.pulse = 0; w.sound.moon = 0; const { joints: J, hub } = a.rig; this.home = w.ways.leap.length - J[0][2] + J[hub][2]; this.offered = this.dived = false; // the way ends where the snout comes to rest, and the whale is steered from the chest
    this.fit = V(...J[hub]).applyQuaternion(m.pose.q).add(m.pose.p).sub(w.ways.leap.at(this.home, V(0, 0, 0))); // a smooth way cuts its corners by a metre: the last one has to be exact
    w.flock.follow = () => V(AT.x - 14 + Math.sin(w.now * .17) * 70, AT.y - 26 + Math.sin(w.now * .29) * 22, AT.z + RADIUS + 74); w.flock.size = 34;
  }

  update(dt, now) {
    const { w } = this, { whale: a, moon: m } = w, k = m.set.locked, given = clamp((k - this.whole) / m.gift.length); w.engine.focus.set(AT.x, AT.y, AT.z + 40, 190); this.k = Math.min(1, k / this.whole); w.sound.moon = this.k; w.sound.mend = m.set.mended; w.sound.tension = this.asked && !this.given ? .8 : 0; m.glow(mix(.6, .9, this.k) + (this.gift ? .4 * given : 0), dt);
    this.pulse *= Math.exp(-dt * 1.5); a.set.mat.main.uniforms.uLume.value.x = this.lamp.to([this.given ? .35 * (1 - given) : 0], 3, dt).x[0] + this.pulse; // black lacquer and gold against the light; when its heart beats one sees what it is made of
    if (this.counting && k !== this.count) { this.count = k; w.ui.update(['count', { k, n: m.set.n }]); }
    if (!this.dived && a.s > 1190) { this.dived = true; w.hear('breach', V(-190, 0, -486), { size: 1 }); w.rig.trauma = .4; }
    if (!this.offered) { if (a.s < UNDER) a.swim(w.ways.journey, 30 + 9 * smooth(1000, 1200, a.s), dt); a.goal.sweep = .12 + .12 * smooth(1090, 1190, a.s); } // it has seen what is missing, and dives
    else if (!this.given) { // the leap: thrown out of the sea, it slows down as it rises, spreads its wings, and settles on the moon like a bird
      const left = Math.max(0, this.home - a.s), k = smooth(130, 25, left), { phase, amp, flap, sweep } = m.pose.params, g = a.goal; a.pace = Math.min(46 + .17 * (a.s - BELOW), Math.sqrt(9 * left), left / 1.1); a.swim(w.ways.leap, a.pace, dt, 44 * (1 - Math.exp(-left / 45))); a.p.addScaledVector(this.fit, smooth(90, 10, left));
      g.amp = mix(g.amp, amp, k); g.flap = mix(-.12, flap, smooth(70, 10, left)); g.sweep = mix(.2 * smooth(330, 420, left), sweep, k); g.steer *= 1 - k; a.load *= 1 - k; // it ends in the very pose that was cut into the shell, and in the middle of the same stroke
      if (left < 150) { this.last ??= a.phase + 1 + (((phase - a.phase - 1) % TURN) + TURN) % TURN; a.tempo = (this.last - a.phase) * a.pace / Math.max(left, .01); }
    }
  }

  tap() { const { w } = this; if (this.asked && !this.given) this.give(w.pick(w.whale.set)?.i); else w.poke(); }

  /** One beat of a very large heart: heard, and seen running through the gold. */
  heart() { this.pulse = 1; const { w } = this, p = w.whale.point(this.chest ??= w.whale.nearest(0, 0, 38), 0, 0, 38, V(0, 0, 0)); w.audio.play('hush', { size: .45 }); w.audio.play('heart', { size: 1 }); w.whale.set.ring(p, 2.2, 46, 9); w.rig.trauma = Math.max(w.rig.trauma, .12); }

  /** The gesture that broke the page is now the only gift that helps. */
  give(i) {
    const { w } = this, { whale: a, moon: m, orchard: o } = w, at = a.set.at(i ?? 0, V(0, 0, 0)); if (i === undefined) at.copy(FACE); this.given = true; w.rig.trauma = .8; w.time(0, 0); w.audio.play('hush', { size: .9 }); w.hear('shatter', at, { size: 1 }); w.hear('crack', at, { size: 1 }); a.set.gravity = 1.6; this.pulse = 1.4; for (let j = 0; j < 40; j++) { const p = a.set.at(j * 47 % a.set.n, V(0, 0, 0)); w.dust.emit({ x: p.x, y: p.y, z: p.z, n: w.tier.dust, spread: 12, speed: 26, size: .9, life: 6, heat: 1 }); } /* for an instant its gold keeps its shape */
    a.set.burst(at.x, at.y, at.z, 26, 260, .8, 0, 1.5, 7); m.offer(a.p); a.eyes.forEach(e => { e.mesh.visible = false; }); a.awake = 0; a.solid = false; for (const t of o.trees) { t.scatter(at); }
  }

  *script() {
    const { w } = this, { moon: m, whale: a } = w, far = V(AT.x - 26, 58, AT.z + 520), left = d => () => this.home - a.s < d;
    w.light.go('moon', 7); w.grow(3.2, 3); w.rig.shot({ eye: far, look: V(AT.x - 24, 88, AT.z), fov: 48, fstop: 16, focus: () => FACE, lag: 5 }); yield 2.6; w.ui.caption({ title: 'moon.title', note: 'moon.note', hint: 'moon.hint' });
    m.call(9); w.canHold = true; yield orAfter(24, () => w.pull.x[0] > .3); this.counting = true; w.rig.shot({ eye: () => far.clone().add(V(Math.sin(this.k * 2.2) * 60, 0, -40 * this.k)), look: () => V(AT.x - 24 * (1 - this.k), 88, AT.z), fov: 48, fstop: 16, focus: () => FACE, lag: 5 }); yield w.mending(() => m.set.locked >= this.whole);
    // the count stops short
    this.counting = false; w.canHold = false; yield .8; w.ui.caption({ title: 'moon.title', note: 'moon.missing' }); w.audio.play('hush', { size: 1 }); w.rig.shot({ eye: V(AT.x - 24, 46, AT.z + 480), look: V(AT.x - 46, 84, AT.z), fov: 48, fstop: 16, focus: () => FACE, lag: 4, tall: { look: V(AT.x - 66, 84, AT.z) } }); yield 2.4; yield () => a.s >= UNDER;
    // and the answer comes out of the sea
    this.offered = true; a.s = BELOW; w.hear('swell', a.p, { size: 1 }); yield () => a.s > 160; w.ui.clear(); w.hear('breach', V(-100, 0, -620), { size: 1 }); w.audio.score?.down(); w.rig.trauma = .7; yield left(230); w.hear('song', a.p, { size: 1, gain: .8 }); yield left(95);
    w.rig.shot({ eye: V(AT.x, AT.y - 4, AT.z + 376), look: AT.clone(), fov: 41, ratio: 1.15, fstop: 16, focus: () => FACE, lag: 6 }); yield left(1); this.pulse = 1; w.hear('moonlock', AT, { size: 1 }); w.audio.play('hush', { size: 1 }); w.whale.set.ring(a.p, 2, 60, 9); yield 1.4;
    a.gaze = w.camera.position; this.asked = true; for (let n = 0; n < 4 && !this.given; n++) { this.heart(); yield orAfter(2.9, () => this.given); } if (!this.given) this.give();
    // silence, then a slow rain of porcelain
    w.ui.clear(); yield .12; w.time(.07, 0); w.rig.shot({ eye: V(AT.x + 16, AT.y - 10, AT.z + 330), look: AT.clone(), fov: 44, ratio: 1.2, fstop: 16, focus: () => FACE, lag: 7 }); yield 1.6; w.time(.3, 1.2); yield 1.8; w.time(1, 2); yield .8; a.set.gravity = 12; /* time is back: what does not belong to the moon falls into the sea */ this.gift = true; w.audio.play('hush', { size: 0 }); w.audio.score?.down(4); w.auto = true; m.take(6.5); w.canHold = true; yield () => m.set.mended === 1;
    w.auto = false; w.canHold = false; w.hear('resonance', AT, { size: 1 }); w.ui.caption({ title: 'moon.title', note: 'moon.done' }); w.rig.shot({ eye: V(AT.x, AT.y + 2, AT.z + 402), look: AT.clone(), fov: 42, ratio: 1.08, fstop: 16, focus: () => FACE, lag: 6 }); yield 6.5; w.ui.clear(); yield 1;
  }
}

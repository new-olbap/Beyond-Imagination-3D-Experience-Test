import * as THREE from 'three';
import { Page } from '../../actors/page.js';
import { orAfter, clamp, smooth } from '../../core/motion.js';
import { ISLAND } from '../../actors/whale.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), dir = V(0, 0, -1);
const NEST = V(0, 0, -.40); // where the broken bird floats

/** Act 1. What the visitor broke without knowing, and the first thing they repair. */
export class SwallowAct {
  constructor(w) { this.w = w; }

  enter(cold) {
    const { w } = this, { swallow: s } = w; w.night(true);
    if (cold) { const p = w.page ??= w.add(new Page(w)); p.fit(); for (const t of [[.1, .05], [-.35, -.2], [.3, -.1]]) p.touch(t); p.fall(); for (let t = 0; t < 5; t += 1 / 60) p.update(1 / 60, w.now, 0, 1 / 60); w.light.go('night', 0); w.drop.light = 1; w.grow(.024, 0); w.ui.theme(1); w.time(1, 0); w.rig.hand = w.rig.parallax = 1; w.rig.shot({ eye: V(.05, 1.16, 3.5), look: V(0, 1.05, -.6), fov: 31, exact: true, focus: 3.6 }, true); s.lay(NEST.x, NEST.z, 2.7); }
    w.engine.focus.set(0, .05, -.15, 1.5); w.sea.setWindow(0, -.1, 4.5); w.reach = null; w.canHold = false; this.count = -1; this.n = s.set.n;
  }

  update(dt, now) {
    const { w } = this, { swallow: s } = w; w.sound.mend = s.set.mended; if (this.counting) { const k = s.set.locked; if (k !== this.count) { this.count = k; w.ui.update(['count', { k, n: this.n }]); } }
    if (this.air) { // the visitor leads, the bird follows, the camera follows the bird
      const { x, y } = w.input.seen ? w.input : { x: 0, y: 0 }, z = s.p.z - 7, far = clamp(-z / 210); this.lead.set(Math.sin(z * .05) * 2.6 * smooth(0, .1, far) + x * 3.4 + ISLAND.x * far * far, .55 + (y + .7) * 1.3 + 2.4 * smooth(.75, 1, far), z);
      dir.lerp(s.v.clone().normalize(), 1 - Math.exp(-dt * 3.5)).normalize(); w.sea.setWindow(s.p.x, s.p.z - 6, 26); w.engine.focus.set(s.p.x, 0, s.p.z - 3, 8);
      if (s.p.y < .5) w.sea.impulse(s.p.x, s.p.z, .10, -15 * dt * (1 - s.p.y / .5)); // wing tips on the water
    }
  }
  tap() { const { w } = this; if (w.poke() || this.air || this.counting) return; w.sea.impulse(w.drop.pos.x, w.drop.pos.z, .05, -.35); w.hear('tick', w.drop.pos, { size: .2 }); }

  *script() {
    const { w } = this, { swallow: s, page } = w;
    // the label, as it comes to rest on the lacquer
    w.grow(.014, 2); w.rig.shot({ eye: V(0, .96, .74), look: V(0, 0, .06), fov: 30, fstop: 5.6, lag: 3.4 }); s.layout(NEST.x, NEST.z, 2.7); page.gather([[0, .004, .05], [1, -.006, -.035], [2, .003, .03]]); yield 4.6;
    page.drown(1); w.hear('glug', V(.012, 0, .115), { size: .25 }); yield 1.9; page.gather([[0, .003, .025], [2, -.003, -.02]]); yield 1.9;
    // down to the level of the bird
    const i = page.set.asset.meta.words[2], D = page.set.D, perch = V(D[i * 8], .012, D[i * 8 + 2] - .02);
    w.rig.shot({ eye: V(-.30, .19, .50), look: V(.02, .03, -.24), fov: 29, fstop: 4, focus: () => V(NEST.x, .01, NEST.z + .05), lag: 3.6 }); w.grow(.009, 2); yield 2.2;
    w.ui.caption({ title: 'swallow.title', note: ['swallow.note', { n: this.n }], hint: 'hint.hold' }); s.call(perch, -.55, 4.6); w.canHold = true; yield orAfter(28, () => w.pull.x[0] > .4);
    this.counting = true; w.rig.shot({ eye: V(perch.x - .32, .145, .47), look: V(perch.x - .07, .062, -.02), fov: 27, fstop: 4, focus: () => V(perch.x, .07, perch.z), lag: 4.5 }); yield w.mending(() => s.set.mended === 1);
    // alive
    this.counting = false; w.canHold = false; w.hear('seam', s.p, { size: .3 }); w.ui.caption({ title: 'swallow.title', note: 'swallow.done' }); w.grow(.0065, 2); w.rig.shot({ eye: V(-.07, .125, .36), look: () => V(s.p.x - .012, .066, s.p.z), fov: 24, fstop: 4.5, focus: () => s.face, lag: 3.2 });
    s.eyes = () => w.camera.position; yield 1.5; s.shiver = .9; w.hear('wing', s.p, { size: .1, gain: .5 }); yield 1.5; s.chirp(); yield 1.1; s.eyes = () => w.drop.pos; yield 4.2; s.chirp({ gain: .8 }); yield .7; s.eyes = null; w.ui.clear();
    // and gone
    s.crouch = 1; yield .28; s.leap(V(.35, 0, -1)); s.crouch = 0; this.lead = V(.6, .9, -4); this.air = true; w.reach = (o, d, out) => out.copy(d).multiplyScalar(d.y < 0 ? Math.min(2.3, (o.y - .05) / -d.y) : 2.3).add(o); s.goal = () => this.lead; s.speed = 5; w.light.go('crossing', 5); w.grow(.03, 2); w.rig.trauma = .12;
    w.rig.shot({ eye: V(.02, .26, .62), look: () => s.p, fov: 38, fstop: 5, focus: () => s.p, lag: 1.1, lagLook: .55 }); yield .95; s.speed = 13;
    const t0 = w.real, swing = () => .5 * Math.sin((w.real - t0) * .5 + .3); w.rig.shot({ eye: () => s.p.clone().addScaledVector(V(0, 1, 0).cross(dir), swing() * .66).addScaledVector(dir, -.72).add(V(0, .24, 0)), look: () => s.p.clone().addScaledVector(dir, 1.15), carry: () => s.v, fov: 48, fstop: 8, focus: () => s.p, lag: 1.0, lagLook: .8 }); yield 2.5; s.speed = 18; yield orAfter(16, () => s.p.z < -178);
  }
  leave() { this.air = false; this.w.reach = null; }
}

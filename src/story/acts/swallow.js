import * as THREE from 'three';
import { Page } from '../../actors/page.js';
import { orAfter, clamp, mix, smooth } from '../../core/motion.js';
import { ISLAND } from '../../actors/whale.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), dir = V(0, 0, -1), side = V(1, 0, 0), P = V(0, 0, 0);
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
    if (this.air) this.#fly(dt);
  }
  /** The visitor leads, the bird follows, the camera follows the bird: low over the water, round whatever stands there, and through the one wreck that lets it. */
  #fly(dt) {
    const { w } = this, { swallow: s, sea, vessels: { lantern: j } } = w, { x, y } = w.input.seen ? w.input : { x: 0, y: 0 }, z = s.p.z - 7, far = clamp(-z / 210), D = s.p.z - j.c.z, R = j.R; // D: how far the bird still is from the middle of the wreck
    this.lead.set(Math.sin(z * .05) * 2.6 * smooth(0, .1, far) + x * 3.4 * Math.cos(this.angle) + ISLAND.x * far * far, .7 + y + y * y * .5 + 3.2 * smooth(.62, .8, far) /* over the reef */, z); this.lead.y = mix(this.lead.y, .11, smooth(-18, -24, D) * smooth(-42, -36, D)); // it drinks in flight
    P.copy(j.a).multiplyScalar((z - j.c.z) / j.a.z).add(j.c); P.x += x * .3; P.y = Math.max(P.y, .5) + y * .2; this.lead.lerp(P, smooth(34, 14, D) * smooth(-9, -1, D)); // the way through is narrow: there the visitor only leans
    // the gold runs ahead, and the wreck becomes a lantern. Inside, time holds its breath
    this.ahead = smooth(60, 42, D) * smooth(-R - 3, -R + 1, D); w.vessels.glow.value.x = mix(.35, .6, this.ahead) * smooth(44, 34, D) * smooth(-92, -76, D); w.drop.light = 1.6 - .6 * smooth(.7, .86, far) + 1.6 * this.ahead; /* as bright again as elsewhere when the orchard comes */ w.grow(mix(.026, .16, this.ahead), .5); w.tow = 1 - this.ahead;
    // the camera drifts from side to side behind the bird. Past the wreck it goes all the way round, and lingers before its face, with the lantern behind it
    this.inside = smooth(R + 2, R, D) * smooth(-R - 2, -R, D); this.under = smooth(52, 26, D) * smooth(-58, -40, D); this.angle = mix(.5 * Math.sin((w.real - this.since) * .5 + .3), .18 * clamp(D / R, -1, 1), smooth(R + 12, R, D)); if (!w.rig.calm) this.angle -= (Math.PI - .75) * smooth(-11, -38, D) + .7 * clamp((-38 - D) / 24) + (Math.PI - .35) * smooth(-62, -84, D);
    this.front = .5 - .5 * Math.cos(this.angle); const into = this.inside > 0; if (into !== !!this.was) { this.was = into; if (into) { s.t = 0; s.set.ring(s.p, 1, .22, .03); w.dust.emit({ ...j.c, n: 500, spread: 3, speed: .06, size: .004, life: 6 }); } else w.dust.emit({ ...s.p, vx: s.v.x * .5, vy: s.v.y * .5, vz: s.v.z * .5, n: 160, spread: .4, speed: 1.2, size: .004, life: 2.5, heat: .4 }); } w.time(mix(1, .22, Math.max(this.inside, .75 * smooth(.85, .97, this.front))), .2);
    w.sound.inside = this.inside; w.sound.lift = D > -R ? .1 + .9 * smooth(0, j.c.z + R, s.p.z) : 1.5; const within = D < R + 1 && D > -R - .5; if (within !== this.within) { this.within = within; w.hear('mouth', s.p, { size: +within }); }
    dir.lerp(P.copy(s.v).normalize(), 1 - Math.exp(-dt * 3.5)).normalize(); side.crossVectors(dir, UP).normalize(); this.bank = Math.atan2(s.up.dot(side), s.up.y); sea.setWindow(s.p.x, s.p.z - 6 * Math.cos(this.angle), 26); w.engine.focus.set(s.p.x, 0, s.p.z - 3, 8);
    for (const k of [-1, 1]) { P.set(k * .15, 0, 0).applyQuaternion(s.q).add(s.p); if (P.y < .16) sea.impulse(P.x, P.z, .09, -9 * dt * (1 - P.y / .16)); const wet = P.y < .05; if (wet && !this['wet' + k]) w.hear('drip', P, { size: .3, gain: .6 }); this['wet' + k] = wet; } // wing tips on the water
  }
  tap() { const { w } = this; if (w.poke() || this.air || this.counting) return; w.sea.impulse(w.drop.pos.x, w.drop.pos.z, .05, -.35); w.hear('tick', w.drop.pos, { size: .2 }); }

  *script() {
    const { w } = this, { swallow: s, page } = w;
    // the label, as it comes to rest on the lacquer
    w.grow(.014, 2); w.rig.shot({ eye: V(0, .96, .74), look: V(0, 0, .06), fov: () => Math.atan((page.half ?? .6) * .92 / Math.max(w.camera.aspect, 1.32)) * 360 / Math.PI /* the whole row, and no more */, ratio: 1.32, fstop: 5.6, lag: 3.4 }); s.layout(NEST.x, NEST.z, 2.7); page.gather([[0, .004, .05], [1, -.006, -.035], [2, .003, .03]]); yield 4.6;
    page.drown(1); w.hear('glug', V(.012, 0, .115), { size: .25 }); yield 1.9; page.gather([[0, .003, .025], [2, -.003, -.02]]); yield 1.9;
    // down to the level of the bird
    const i = page.set.asset.meta.words[2], D = page.set.D, perch = V(D[i * 8], .012, D[i * 8 + 2] - .02);
    w.rig.shot({ eye: V(-.30, .19, .50), look: V(.02, .03, -.24), fov: 29, fstop: 4, focus: () => V(NEST.x, .01, NEST.z + .05), lag: 3.6 }); w.grow(.009, 2); yield 2.2;
    w.ui.caption({ title: 'swallow.title', note: ['swallow.note', { n: this.n }], hint: 'hint.hold' }); s.call(perch, -.55, 4.6); w.canHold = true; yield orAfter(28, () => w.pull.x[0] > .4);
    this.counting = true; w.rig.shot({ eye: V(perch.x - .32, .145, .47), look: V(perch.x - .07, .062, -.02), fov: 27, ratio: .8, fstop: 4, focus: () => V(perch.x, .07, perch.z), lag: 4.5, tall: { look: V(perch.x + .03, .058, -.02) } }); yield w.mending(() => s.set.mended === 1);
    // alive
    this.counting = false; w.canHold = false; w.hear('seam', s.p, { size: .3 }); w.ui.caption({ title: 'swallow.title', note: 'swallow.done' }); w.grow(.0065, 2); w.rig.shot({ eye: V(-.07, .125, .36), look: () => V(s.p.x - .012, .066, s.p.z), fov: 24, ratio: .6, fstop: 4.5, focus: () => s.face, lag: 3.2, tall: { fstop: 8, look: () => V(s.p.x - .012, .035, s.p.z) } });
    s.eyes = () => w.camera.position; yield 1.5; s.shiver = .9; w.hear('wing', s.p, { size: .1, gain: .5 }); yield 1.5; s.chirp(); yield 1.1; s.eyes = () => w.drop.pos; w.drop.light = .5; w.rig.shot({ eye: () => V(s.p.x - .017, .030, s.p.z + .17), look: () => V(s.p.x + .002, .063, s.p.z), fov: 34, ratio: 1, fstop: 7, focus: () => s.face, lag: 2.6 }); /* the moon rises behind it */ yield 3.4; s.chirp({ gain: .8, count: 3 }); yield .7; s.eyes = null; w.ui.clear();
    yield* this.flight();
  }
  /** And gone. */
  *flight() {
    const { w } = this, { swallow: s } = w; s.crouch = 1; yield .28; s.leap(V(.35, 0, -1)); s.crouch = 0; this.lead = V(.6, .9, -4); this.ahead = this.inside = this.bank = this.angle = this.front = 0; this.since = w.real; w.haste = 3; this.within = false; this.air = true; w.sound.lift = .1; /* the orchestra has to know that it flies before it comes in */ w.audio.score?.down(); const { lamp } = w.vessels; w.reach = (o, d, out) => out.copy(d).multiplyScalar(d.y < 0 ? Math.min(1.8, (o.y - .05) / -d.y) : 1.8).add(o).addScaledVector(side, .4 * this.front).lerp(lamp, this.ahead); /* beside the bird, not on its head */ s.goal = () => this.lead; s.speed = 5; w.light.go('crossing', 5); w.grow(.03, 2); w.rig.trauma = .12;
    w.rig.shot({ eye: V(.02, .26, .62), look: () => s.p, fov: 38, fstop: 5, focus: () => s.p, lag: 1.1, lagLook: .55 }); yield .4; s.speed = 13;
    const from = r => V(0, 0, 0).addScaledVector(side, Math.sin(this.angle) * r).addScaledVector(dir, -Math.cos(this.angle) * r); s.eyes = () => s.p.clone().addScaledVector(dir, 5).lerp(w.camera.position, smooth(.5, .9, this.front)); // face to face, it looks at who is there
    w.rig.shot({ eye: () => { const e = from(mix(mix(.5, .42, this.inside), .44, this.front)).add(s.p); e.y = Math.max(e.y + mix(mix(.19, -.09, this.under), .30, this.front), .14); return e; }, look: () => from(-.3 * (1 - this.front)).add(s.p).add(V(0, mix(mix(.19, .02, this.under), -.02, this.front), 0)), carry: () => s.v, pace: () => w.slow.x[0], fov: () => mix(mix(58, 66, this.inside), 48, this.front), ratio: .8, roll: () => w.rig.calm ? 0 : -.4 * this.bank * Math.cos(this.angle), fstop: 8, focus: () => s.p, lag: .4, lagLook: .25 }); yield 2.5; s.speed = 18; yield orAfter(24, () => s.p.z < -178);
  }
  leave() { const { w } = this; this.air = false; w.reach = w.swallow.eyes = null; w.haste = w.tow = 1; w.vessels.glow.value.x = 0; w.drop.light = 1; w.time(1, .5); }
}

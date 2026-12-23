import * as THREE from 'three';
import { orAfter, mix, swell } from '../../core/motion.js';
import { ISLAND } from '../../actors/whale.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Act 2. An island of broken plates and dead trees; the gold climbs, and it is spring. */
export class OrchardAct {
  constructor(w) { this.w = w; }

  enter(cold) {
    const { w } = this, { swallow: s } = w; w.night(true); if (cold) { w.light.go('winter', 0); w.drop.light = 1; w.ui.theme(1); w.time(1, 0); s.set.mend(-20); s.p.set(20, 3, -182); s.v.set(0, 0, -16); s.flying = true; s.air.set(1); w.rig.shot({ eye: V(18, 3, -178), look: V(22, 5, -228), fov: 46, focus: 30 }, true); }
    if (w.page) { w.page.gone = true; w.page.object.visible = false; } this.hero = w.orchard.trees[0]; const h = this.at = this.hero.set.root.p; w.engine.focus.set(h.x, 4, h.z, 26); w.sea.setWindow(ISLAND.x, ISLAND.z + 10, 120); w.canHold = false; w.reach = null; this.dead = w.orchard.mended;
  }
  update(dt, now) {
    const { w } = this, { swallow: s } = w; w.sound.mend = (w.orchard.mended - this.dead) / Math.max(1 - this.dead, 1e-6); if (s.flying && this.branch && s.p.distanceTo(this.branch) < .12) { s.stand(this.branch, .4); this.branch = null; s.eyes = () => w.drop.pos; s.chirp(); } // it takes the last branch still standing
  }
  tap() { const { w } = this, t = w.orchard.trees.reduce((a, b) => b.set.root.p.distanceTo(w.drop.pos) < a.set.root.p.distanceTo(w.drop.pos) ? b : a); t.set.shake(w.drop.pos.x, w.drop.pos.y, w.drop.pos.z, 2.2, 3.5); w.hear('clink', w.drop.pos, { size: .4 }); }

  *script() {
    const { w, at: h, hero } = this, { swallow: s, orchard: o } = w, u = o.petals.u;
    let top = 0, best = 0; hero.set.D.forEach((_, k) => { if (k % 8 || k / 8 >= hero.set.n || hero.set.mode[k / 8] !== 4) return; const y = hero.set.at(k / 8).y; if (y > best) { best = y; top = k / 8; } }); this.branch = hero.set.at(top).add(V(0, hero.set.radius[top] * .55, 0));
    s.goal = this.branch; s.speed = 11; w.light.go('winter', 3); w.grow(.13, 3);
    w.rig.shot({ eye: V(h.x - 5.5, 2.4, h.z + 15.5), look: V(h.x + 1, 5.2, h.z), fov: 38, ratio: 1.32, fstop: 5.6, focus: () => h.clone().setY(3.4), lag: 4.6 }); yield 3; w.ui.caption({ title: 'orchard.title', note: 'orchard.note', hint: 'orchard.hint' });
    const near = o.trees.map(t => Math.hypot(t.set.root.p.x - h.x, t.set.root.p.z - h.z)), start = () => { hero.call(0, 5); hero.bloom(w.now); o.trees.forEach((t, i) => i && t.call(1.2 + near[i] * .07, 3.4)); }; w.canHold = true; yield orAfter(24, () => w.pull.x[0] > .3); start(); w.hear('heart', h, { size: .5 });
    // the camera climbs with the gold
    const k = () => hero.set.mended; w.rig.shot({ eye: () => { const e = swell(k()), a = mix(-.34, -.14, e); return V(h.x + Math.sin(a) * 15, mix(2.4, 2.8, e), h.z + Math.cos(a) * 15); }, look: () => V(h.x + .5, mix(3.6, 8, swell(k())), h.z), fov: 38, ratio: 1.05, fstop: 5.6, focus: () => h.clone().setY(4), lag: 3 }); yield w.mending(() => k() > .97);
    w.rig.shot({ eye: V(h.x - 3.5, 2.4, h.z + 24), look: V(h.x - .5, 9.8, h.z), fov: 48, ratio: 1.05, fstop: 8, focus: () => h.clone().setY(5), lag: 4, tall: { eye: V(h.x - 2, 3.2, h.z + 24), look: V(h.x - 1, 9.5, h.z - 2), ratio: 1 } }); yield w.mending(() => o.mended === 1);
    // spring
    w.canHold = false; w.audio.score?.down(); w.light.go('spring', 5); o.trees.forEach((t, i) => { if (i) t.bloom(w.now + near[i] * .06); w.hear('bloom', t.set.root.p, { size: .8, gain: 3, delay: near[i] * .06 }); }); for (let i = 0; i < 24; i++) w.audio.play('lock', { size: .9 - i / 30, gain: .4 + i / 40, pan: Math.random() * 1.6 - .8, delay: 2.2 * (i / 24) ** .8 }); w.ui.clear(); yield 3.4; u.uFall.value = .001;
    const b = hero.set.asset.bPos, n = b.length / 3; let pick = 0, score = -1e9; for (let i = 0; i < n; i++) { const p = hero.set.root.p.clone().add(V(b[i * 3], b[i * 3 + 1], b[i * 3 + 2]).multiplyScalar(hero.set.scale).applyQuaternion(hero.set.root.q)), q = -Math.abs(p.y - 5.4) * .6 + (p.z - h.z) * .7 - Math.abs(p.x - h.x - 1.5) * .3; if (q > score) { score = q; pick = p; } }
    w.grow(.05, 3); w.drop.light = .35; w.rig.shot({ eye: () => pick.clone().add(V(-.55, -.12, 1.25)), look: () => pick.clone().add(V(.12, .10, 0)), fov: 34, fstop: 2, focus: () => pick, lag: 5.5 }); for (let t = 0; t < 1; t += 1 / 30) { u.uFall.value = t * .55; yield 1 / 10; }
    yield 2.4;
    // one does not make a spring, so it called the others: they come from behind the visitor, all at once
    s.eyes = null; const over = () => V(h.x - 3 + Math.sin(w.now * .33) * 6, 17, h.z - 19 + Math.cos(w.now * .33) * 5), t0 = w.now; w.flock.span = 3; w.flock.arrive(h.x + 60, 34, h.z + 210, 9, over); w.drop.light = 1; s.chirp(); w.grow(.13, 3); w.light.go('spring', 3);
    w.rig.shot({ eye: () => V(h.x - 2.7 + Math.sin((w.now - t0) * .3) * .7, 2.4, h.z + 15.5), look: V(h.x - .8, 8.8, h.z), fov: 42, ratio: 1.05, fstop: 8, focus: () => h.clone().setY(8), lag: 5, tall: { eye: V(h.x - 2, 2.4, h.z + 20), look: V(h.x - 2, 13, h.z - 2), ratio: .9 } }); /* the crown stands where the moon is missing its piece */ yield 1.7; w.hear('wing', V(h.x + 7, 6, h.z + 24), { size: .3, count: 24 }); o.wind = 1; for (let t = 0; t < 1; t += 1 / 15) { u.uFall.value = mix(.55, 1, t); yield .1; } s.leap(V(0, 0, 1)); s.goal = over; s.speed = 9; w.ui.caption({ title: 'orchard.title', note: 'orchard.done' }); yield 6.5; w.ui.clear(); o.wind = 0; for (let t = 1; t > 0; t -= 1 / 15) { u.uFall.value = mix(.55, 1, t); yield .1; }
  }
}

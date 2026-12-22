// Whatever the visitor's hand does, and however fast the screen runs, the work must hold.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { above, boot } from './headless.mjs';
import { visitor } from '../visitor.mjs';

const run = (W, s, dt = 1 / 30) => { for (let t = 0; t < s; t += dt) W.frame(dt); };

for (const [act, press, gap] of [[1, .5, 2], [2, 1.2, 5], [3, .5, 2], [5, 2, 8]]) test(`act ${act} ends for a hesitant hand: ${press} s of holding, ${gap} s of rest`, async () => {
  const { W, director } = await boot({ act }), dt = 1 / 30; let t = 0; W.input.seen = true;
  while (director.n === act && W.real < 150) { t = (t + dt) % (press + gap); if (t < press !== W.input.down) t < press ? W.input.press() : W.input.release(); if (act === 5 && director.act.asked && !director.act.given) director.act.tap(); W.frame(dt); }
  assert.notEqual(director.n, act, 'it never ends');
});

test('in the gallery, what a short hold has lifted falls again', async () => {
  const { W } = await boot({ act: 7 }), { FREE, CALLED } = await import('../../src/sim/shards.js'); run(W, 3); W.input.seen = true;
  for (const [set, i, power, radius, gravity] of [[W.vessels.all[0].set, 5, 9, Infinity, 9.8], [W.orchard.trees[2].set, 5, 13, Infinity, 9.8], [W.whale.set, W.whale.nearest(0, 12, 0), 11, 17, 3.2]]) {
    const p = set.at(i); set.gravity = gravity; set.burst(p.x, p.y, p.z, power, radius, .5); run(W, .5); W.input.press(); run(W, .8); W.input.release(); run(W, 20);
    assert.equal(set.mode.filter((m, i) => (m === FREE || m === CALLED) && set.D[i * 8 + 1] > 1).length, 0, 'shards hang in the air');
  }
});

test('a tree keeps its bearing when the plate under it breaks', async () => {
  const { W } = await boot({ act: 7 }), { set } = W.whale; run(W, 8);
  for (const t of W.orchard.trees) {
    set.mend(-20); run(W, .1); const q = t.set.root.q.clone(), p = t.set.root.p.clone(), at = set.at(t.plate); set.burst(at.x, at.y - 2, at.z, 4, 17, .5); W.frame(1 / 60);
    assert.ok(q.angleTo(t.set.root.q) < .1 && p.distanceTo(t.set.root.p) < .6, `it turned by ${q.angleTo(t.set.root.q).toFixed(2)} rad and jumped ${p.distanceTo(t.set.root.p).toFixed(2)} m`);
  }
});

test('"Please do not touch." can be read while it floats, however the page broke', async () => {
  const { W, director } = await boot(), { page } = W, random = Math.random, dt = 1 / 60;
  for (const seed of [222222, 44444444, 555555555, 7777]) {
    director.play(0); page.touches = []; Math.random = () => seed / 1e9; page.fit(null); Math.random = random; const visit = visitor(W, director), step = () => { visit(dt); W.frame(dt); };
    while (director.n < 1) step(); for (let t = 0; t < 4.4; t += dt) step(); // the camera has arrived, the word is about to sink
    const { set, slab } = page, frames = Array.from({ length: set.n }, (_, i) => { const p = W.drop.pos.clone(), q = set.root.q.clone(); set.frame(i, p, q); return [p, q]; }); let n = 0; const of = [], id = slab.polys.map(p => p.word ? of[p.word] ??= n++ : n++);
    page.words.forEach((w, k) => { let hidden = 0; for (let a = -.45; a < .5; a += .1) for (let b = -.4; b < .5; b += .2) {
      const i = of[k + 1], [p, q] = frames[i], x = p.clone().set(w.x + a * w.w - set.C[i * 3], w.y + b * w.h - set.C[i * 3 + 1], .01).applyQuaternion(q).add(p);
      hidden += slab.polys.some((poly, j) => { const o = id[j], [p, q] = frames[o]; if (of.includes(o) || !set.mode[o] || p.distanceTo(x) > set.radius[o]) return false; const l = x.clone().sub(p).applyQuaternion(q.clone().conjugate()); return slab.inside(poly, l.x + set.C[o * 3], l.y + set.C[o * 3 + 1]); });
    } assert.ok(hidden < 6, `page ${seed}: ${hidden * 2} % of word ${k + 1} lies under other plates`); });
  }
});

test('the sea is as rough at 144 images a second as at 60', async () => {
  const push = []; for (const hz of [60, 144]) { const { W, director } = await boot({ act: 4 }), visit = visitor(W, director), hit = W.sea.impulse; let sum = 0; W.sea.impulse = function (x, z, r, h) { sum += Math.abs(h) * r * r; hit.call(this, x, z, r, h); }; for (let t = 0; t < 7; t += 1 / hz) { visit(1 / hz); W.frame(1 / hz); } push.push(sum); }
  assert.ok(Math.abs(push[1] / push[0] - 1) < .2, `${(push[1] / push[0]).toFixed(2)} times the push`);
});

test('with the hand at the very bottom of the window, no hole is cut in the sea', async () => {
  for (const act of [3, 7]) {
    const { W } = await boot({ act }), c = W.camera; let spare = Infinity; W.resize(390, 844); W.input.seen = true; // a phone held upright sees the most of what is just below
    for (let t = 0; t < 14; t += 1 / 30) { W.input.y = -1; W.frame(1 / 30); c.updateMatrixWorld(); const e = c.matrixWorld.elements, fall = e[9] + Math.tan(c.fov * Math.PI / 360) * e[5]; if (fall > 0) spare = Math.min(spare, c.position.y / fall / c.near); } // where the lowest ray meets the water, against where the picture starts
    assert.ok(spare > 1, `act ${act}: the picture starts ${(1 / spare).toFixed(1)} times too far`);
  }
});

test('the bird leaves the bowl that breaks, and comes back when it is whole', async () => {
  const { W, director: { act } } = await boot({ act: 7 }), bowl = W.vessels.all.at(-1).set, bird = W.swallow; run(W, 2); assert.ok(!bird.flying);
  act.under = () => ({ s: bowl, i: 0, t: 1 }); act.tap(); run(W, 12); assert.ok(bowl.mended < 1 && bird.flying && bird.p.y > .5, `it stands at ${bird.p.y.toFixed(3)} m`);
  bowl.mend(-20); run(W, 2.5); act.tap(); run(W, 5); assert.ok(bowl.mended < 1 && bird.v.length() > 1, 'it hovers where the rim was'); // struck again while it was coming back
  bowl.mend(-20); run(W, 14); assert.ok(!bird.flying && bird.p.distanceTo(W.vessels.perch) < .02);
});

test('the camera that rides the whale never goes through it', async () => {
  const { W, director: { act } } = await boot({ act: 7 }), eye = W.camera.position;
  for (let t = 0; t < 130; t += .2) { W.input.idle = 9; run(W, .2); const out = above(W.whale, eye); assert.ok(out > 1, `after ${act.t.toFixed(1)} s in place ${act.place} it is ${out.toFixed(1)} m above the skin`); }
});

test('a page touched once and then only watched falls all the same, and a late finger does not put it back up', async () => {
  const { W, director } = await boot(), tap = () => { W.input.press(); W.input.release(); }; run(W, 2); W.input.x = .1; W.input.y = .05; tap();
  while (!W.page.wave && W.real < 90) W.frame(1 / 30); assert.ok(W.page.wave && W.page.touches.length === 3, `${W.page.touches.length} blows in ${W.real.toFixed(0)} s`); run(W, 5); tap(); run(W, 6);
  assert.ok(director.n === 1 && !W.page.set.locked, `${W.page.set.locked} plates are standing in act ${director.n}`);
});

test('the bird is as near on a slow machine as on a fast one, and always in focus', async () => {
  const chase = async step => {
    const { W, director } = await boot({ act: 1 }), visit = visitor(W, director), s = W.swallow; let k = 0, sum = 0, n = 0, worst = 0;
    while (director.n === 1 && !(s.flying && s.p.z < -60)) { visit(1 / 60); W.frame(1 / 60); }
    for (let t = 0; t < 3; k++) { const dt = step(k); t += dt; visit(dt); W.frame(dt); const d = W.camera.position.distanceTo(s.p); sum += d * dt; n += dt; worst = Math.max(worst, Math.abs(W.rig.focus / d - 1)); }
    assert.ok(worst < .12, `the lens is ${(worst * 100).toFixed(0)} % off`); return sum / n;
  };
  const fast = await chase(() => 1 / 120); for (const [name, step] of [['60 a second', () => 1 / 60], ['30 a second', () => 1 / 30], ['one image in nine late', k => k % 9 ? 1 / 60 : 1 / 20]]) { const d = await chase(step); assert.ok(Math.abs(d / fast - 1) < .05, `${name}: ${d.toFixed(2)} m, 120 a second: ${fast.toFixed(2)} m`); }
});

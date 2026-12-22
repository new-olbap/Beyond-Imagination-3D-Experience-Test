// How the whale wakes and swims, what it runs into, and where it lands: one visit of acts 3 to 5, remembered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boot } from './headless.mjs';
import { visitor } from '../visitor.mjs';

const { W, director } = await boot({ act: 3 }), { LOCKED } = await import('../../src/sim/shards.js'), { whale, moon: { set: moon, pose }, camera, drop, swallow, flock } = W, { hull, rig } = whale, visit = visitor(W, director), dt = 1 / 60, V = () => whale.p.clone(), p = V(), q = whale.q.clone(), n = V(), v = V(), z = V();
const seen = { jolt: 0, slip: 0, slips: [], turn: 0, speed: 0, deep: 0, met: new Set(), eye: 99, sea: 99, drop: 99, bird: 99, dart: 0, large: 0 }, own = flock.birds.map(V), was = Array.from({ length: 12 }, V), speed = new Float64Array(hull.V.length), strike = moon.strike; moon.strike = function (h, hit) { strike.call(this, h, (...a) => { seen.met.add(a[0]); hit(...a); }); };
const end = (k, o) => o.fromArray(hull.P, k), gap = p => hull.skin(p.x, p.y, p.z).d;
while (!director.act.given && W.real < 150) {
  visit(dt); W.frame(dt); const { act } = director, left = act.offered ? act.home - whale.s : 1e3, moves = whale.pace > 8 && whale.p.y > -15 && left > 90; // seen, and not yet settling
  for (let k = 0; k < hull.n * 6; k += 3) { const a = Math.hypot(...[0, 1, 2].map(j => hull.V[k + j] - speed[k + j])) / dt; if (hull.P[k + 1] > 0 && whale.awake) seen.jolt = Math.max(seen.jolt, a); } speed.set(hull.V);
  for (let i = 0; i < 12; i++) { // the twelve bones of the spine
    const k = i * 6; end(k, z).sub(end(k + 3, p)).normalize(); v.fromArray(hull.V, k); if (moves) { const slip = v.angleTo(z) * 57.3; seen.slips.push(slip); seen.slip = Math.max(seen.slip, slip); if (i < 5) seen.turn = Math.max(seen.turn, was[i].angleTo(z) * 57.3 / dt); /* behind the chest, it beats */ seen.speed = Math.max(seen.speed, v.length()); } was[i].copy(z);
  }
  for (let i = 0; i < moon.n; i++) if (moon.mode[i] && moon.mode[i] !== LOCKED && moon.at(i, p).distanceTo(hull.c) < hull.reach) { // a piece is a disc
    moon.frame(i, p, q); const o = hull.skin(p.x, p.y, p.z, true, n.fromArray(moon.N, i * 3).applyQuaternion(q).toArray(), moon.asset.meta.thick * moon.scale / 2, moon.radius[i]); seen.deep = Math.max(seen.deep, o.e - o.d);
  }
  seen.sea = Math.min(seen.sea, camera.position.y); if (whale.solid) { seen.eye = Math.min(seen.eye, gap(camera.position)); seen.drop = Math.min(seen.drop, gap(drop.pos) / drop.scale); seen.bird = Math.min(seen.bird, gap(swallow.p)); flock.birds.forEach(({ f }, i) => { seen.bird = Math.min(seen.bird, gap(p.fromArray(flock.iAt.array, i * 3))); p.fromArray(f.x); if (director.n > 3) seen.dart = Math.max(seen.dart, p.distanceTo(own[i]) / dt); own[i].copy(p); }); } seen.large = Math.max(seen.large, drop.scale / camera.position.distanceTo(drop.pos) / Math.tan(camera.fov * Math.PI / 360)); if (act.asked && !seen.fit) seen.fit = fit(); if (act.asked) break;
}
/** The worst distance between a joint and the place that was cut for it, the snout apart: it breathes. */
function fit() {
  const T = new Float32Array(rig.T.length), Q = new Float32Array(rig.Q.length), at = (T, Q, r, s, j, o) => o.fromArray(whale.meta.bones[j].tail).applyQuaternion(q.fromArray(Q, j * 4)).add(z.fromArray(T, j * 3)).applyQuaternion(s).add(r); let worst = 0;
  rig.pose(pose.params, T, Q); for (let j = 1; j < 12; j++) worst = Math.max(worst, at(T, Q, pose.p, pose.q, j, p).distanceTo(at(rig.T, rig.Q, whale.p, whale.q, j, v))); return worst;
}
seen.slips = seen.slips.reduce((a, b) => a + b) / seen.slips.length; if (process.env.VERBOSE) console.log({ ...seen, met: seen.met.size, real: W.real });

test('it goes where its nose points: no part of it slides sideways, turns on the spot or is thrown about', () => { assert.ok(seen.slip < 22 && seen.slips < 5, `it slides by ${seen.slip.toFixed(0)} degrees, ${seen.slips.toFixed(1)} on average`); assert.ok(seen.turn < 28, `it turns by ${seen.turn.toFixed(0)} degrees a second`); assert.ok(seen.speed < 65, `${seen.speed.toFixed(0)} m/s`); });
test('it never jumps: from its sleep to the moon, no part of it that can be seen is jolted', () => assert.ok(seen.jolt < 200, `${seen.jolt.toFixed(0)} m/s2`));
test('it lands in the mould that was cut for it', () => assert.ok(seen.fit < .8, `${seen.fit?.toFixed(2)} m beside it`));
test('the pieces of the sky it runs into give way', () => { assert.ok(seen.met.size > 20, `it only met ${seen.met.size}`); assert.ok(seen.deep < 1, `one of them went ${seen.deep.toFixed(1)} m into its body`); });
test('nobody goes through it: neither the visitor, nor the gold, nor a bird', () => { assert.ok(seen.eye > 1, `eye: ${seen.eye.toFixed(1)} m`); assert.ok(seen.drop > 0, `drop: ${seen.drop.toFixed(1)} radii`); assert.ok(seen.large < .2, `the gold fills ${(seen.large * 100).toFixed(0)} % of the height of the picture`); assert.ok(seen.bird > 0, `bird: ${seen.bird.toFixed(1)} m`); assert.ok(seen.dart < 90, `a bird darts away at ${seen.dart.toFixed(0)} m/s`); assert.ok(seen.sea > 1, `the camera is ${seen.sea.toFixed(1)} m above the sea`); });
test('a blow is not a push: what held keeps holding, and comes to rest where it was', async () => {
  const { W } = await boot({ act: 7 }), { moon: { set: m }, whale: { hull: h } } = W, i = [...m.mode.keys()].find(i => m.mode[i] === LOCKED), at = m.at(i, V()); for (let t = 0; t < 1; t += dt) W.frame(dt);
  const P = h.P.slice(), V0 = h.V.slice(), c = h.c.clone(); for (let k = 0; k < h.P.length; k += 6) for (let e = 0; e < 6; e += 3) { h.P.set([at.x, at.y, at.z + 2 + e], k + e); h.V.set([0, 0, -9], k + e); } h.c.copy(at); m.strike(h); h.P.set(P); h.V.set(V0); h.c.copy(c); W.frame(dt); assert.ok(m.at(i, p).distanceTo(at) > .05, 'it did not feel it'); // a body thrown against it, for one image
  for (let t = 0; t < 3; t += dt) W.frame(dt); assert.ok(m.mode[i] === LOCKED && m.at(i, p).distanceTo(at) < .05, `it ends ${p.distanceTo(at).toFixed(2)} m away`);
});
test('a vessel in its way is pushed aside, not run through, and drifts back to its place', async () => {
  const { W } = await boot({ act: 7 }), { hull } = W.whale; let far = 0, inside = 0;
  for (let t = 0; t < 32; t += dt) { W.frame(dt); for (const b of W.vessels.all) { const { p } = b.set.root; far = Math.max(far, b.o.length()); inside = Math.max(inside, b.h * .5 - hull.skin(p.x, p.y + b.h * .5, p.z).d); } }
  assert.ok(far > 1, 'nothing moved'); assert.ok(inside < 1, `${inside.toFixed(1)} m of it are inside the whale`); for (const b of W.vessels.all) assert.ok(b.o.length() < .2 && b.t.length() < .05 && b.set.mended === 1, `${b.name} stays ${b.o.length().toFixed(1)} m away`);
});

// How the whale wakes and swims, what it runs into, and where it lands: one visit of acts 3 to 5, remembered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boot } from './headless.mjs';
import { visitor } from '../visitor.mjs';

const { W, director } = await boot({ act: 3 }), { REST, FREE, LOCKED } = await import('../../src/sim/shards.js'), { whale, moon: { set: moon, pose }, camera, drop, swallow, flock } = W, { hull, rig } = whale, visit = visitor(W, director), dt = 1 / 60, V = () => whale.p.clone(), p = V(), q = whale.q.clone(), n = V(), v = V(), z = V();
const seen = { jolt: 0, slip: 0, slips: [], park: 0, turn: 0, speed: 0, deep: 0, blows: 0, met: new Set(), felt: new Map(), eye: 99, lens: 99, sea: 99, drop: 99, bird: 99, dart: 0, large: 0 }, own = flock.birds.map(V), was = Array.from({ length: 12 }, V), speed = new Float64Array(hull.V.length), strike = moon.strike;
/** The real corners of a shard, in the world: not what the solver takes it for. */
const parts = new Map(), corners = (s, i) => { const { aPos, aShard, meta } = s.asset, k = meta.scale * s.scale / 32767; if (!parts.has(s.asset)) { const l = Array.from({ length: s.n }, () => []); aShard.forEach((j, c) => l[j].push(c)); parts.set(s.asset, l); } s.frame(i, p, q); return parts.get(s.asset)[i].map(c => V().fromArray(aPos, c * 3).multiplyScalar(k).applyQuaternion(q).add(p)); };
/** From one piece to the porcelain of the whale, or to a branch of its orchard: metres between the two closest corners. Within 12 m of the visitor, who rides there too, it may turn away earlier. */
const reach = i => { const P = corners(moon, i), c = moon.at(i), near = (x, r) => Math.min(...P.map(a => a.distanceTo(x))) - r; let best = Math.max(0, near(camera.position, 12)); for (const s of [whale.set, ...W.orchard.trees.map(t => t.set)]) for (let j = 0; j < s.n; j++) if (s.at(j, v).distanceTo(c) < moon.radius[i] + s.radius[j] + best && near(v, s.radius[j]) < best) for (const b of corners(s, j)) best = Math.min(best, near(b, 0)); return best; };
moon.strike = function (h, hit) {
  const D = this.D.slice(), M = this.mode.slice(), pushed = []; strike.call(this, h, (...a) => { seen.met.add(a[0]); hit(...a); });
  for (let i = 0, k = 0; i < this.n; i++, k += 8) if ((M[i] === REST || M[i] === FREE) && D[k] !== this.D[k]) { pushed.push(i); if (seen.felt.has(i)) continue; const now = this.D.slice(k, k + 8); this.D.set(D.subarray(k, k + 8), k); seen.felt.set(i, reach(i)); this.D.set(now, k); } // where was it, the first time it was pushed?
  if (++seen.blows % 6 === 0) for (const i of pushed) for (const c of corners(this, i)) seen.deep = Math.max(seen.deep, -hull.skin(c.x, c.y, c.z, true).d);
};
const end = (k, o) => o.fromArray(hull.P, k), gap = p => hull.skin(p.x, p.y, p.z).d; let images = 0;
while (!director.act.given && W.real < 150) {
  visit(dt); W.frame(dt); const { act } = director, left = act.offered ? act.home - whale.s : 1e3, moves = whale.pace > 8 && whale.p.y > -15 && left > 90; // seen, and not yet settling
  for (let k = 0; k < hull.n * 6; k += 3) { const a = Math.hypot(...[0, 1, 2].map(j => hull.V[k + j] - speed[k + j])) / dt; if (hull.P[k + 1] > 0 && whale.awake) seen.jolt = Math.max(seen.jolt, a); } speed.set(hull.V);
  for (let i = 0; i < 12; i++) { // the twelve bones of the spine
    const k = i * 6; end(k, z).sub(end(k + 3, p)).normalize(); v.fromArray(hull.V, k); if (moves) { const slip = 57.3 * (i > 0 && i < 8 ? v.angleTo(z) : Math.asin(Math.abs(n.set(1, 0, 0).applyQuaternion(q.fromArray(rig.Q, i * 4)).applyQuaternion(whale.q).dot(v)) / v.length())); /* the head nods and the tail beats: there, only sideways counts */ seen.slips.push(slip); seen.slip = Math.max(seen.slip, slip); if (i < 5) seen.turn = Math.max(seen.turn, was[i].angleTo(z) * 57.3 / dt); /* behind the chest, it beats */ seen.speed = Math.max(seen.speed, v.length()); }
    else if (left <= 90 && i < 5) { const [a, b] = [v, z].map(o => o.clone().applyQuaternion(camera.quaternion.clone().invert())); seen.park = Math.max(seen.park, Math.abs(a.x * b.y - a.y * b.x) / Math.hypot(b.x, b.y)); } // it still has to close in on the moon, but nobody sees that: it is away from the eye
    was[i].copy(z);
  }
  if (++images % 3 === 0) for (let i = 0; i < moon.n; i++) if (moon.at(i, v).distanceTo(camera.position) < moon.radius[i] + 6) for (const c of corners(moon, i)) seen.lens = Math.min(seen.lens, c.distanceTo(camera.position)); // a corner of a piece is never further than 5 m from any place on it
  seen.sea = Math.min(seen.sea, camera.position.y); if (whale.solid) { seen.eye = Math.min(seen.eye, gap(camera.position)); seen.drop = Math.min(seen.drop, gap(drop.pos) / drop.scale); seen.bird = Math.min(seen.bird, gap(swallow.p)); flock.birds.forEach(({ f }, i) => { seen.bird = Math.min(seen.bird, gap(p.fromArray(flock.iAt.array, i * 3))); p.fromArray(f.x); if (W.real > 1) seen.dart = Math.max(seen.dart, p.distanceTo(own[i]) / dt); own[i].copy(p); }); } seen.large = Math.max(seen.large, drop.scale / camera.position.distanceTo(drop.pos) / Math.tan(camera.fov * Math.PI / 360)); if (act.asked && !seen.fit) seen.fit = fit(); if (act.asked) break;
}
/** The worst distance between a joint and the place that was cut for it, the snout apart: it breathes. */
function fit() {
  const T = new Float32Array(rig.T.length), Q = new Float32Array(rig.Q.length), at = (T, Q, r, s, j, o) => o.fromArray(whale.meta.bones[j].tail).applyQuaternion(q.fromArray(Q, j * 4)).add(z.fromArray(T, j * 3)).applyQuaternion(s).add(r); let worst = 0;
  rig.pose(pose.params, T, Q); for (let j = 1; j < 12; j++) worst = Math.max(worst, at(T, Q, pose.p, pose.q, j, p).distanceTo(at(rig.T, rig.Q, whale.p, whale.q, j, v))); return worst;
}
seen.slips = seen.slips.reduce((a, b) => a + b) / seen.slips.length; if (process.env.VERBOSE) console.log({ ...seen, met: seen.met.size, felt: [...seen.felt.values()].map(x => +x.toFixed(1)).sort((a, b) => b - a).join(' '), real: W.real });

test('it goes where its nose points: no part of it slides sideways, turns on the spot or is thrown about', () => { assert.ok(seen.slip < 16 && seen.slips < 4, `it slides by ${seen.slip.toFixed(0)} degrees, ${seen.slips.toFixed(1)} on average`); assert.ok(seen.turn < 28, `it turns by ${seen.turn.toFixed(0)} degrees a second`); assert.ok(seen.speed < 65, `${seen.speed.toFixed(0)} m/s`); });
test('and it does not park: up to the last metre, nobody sees it move sideways into the moon', () => assert.ok(seen.park > 0 && seen.park < 4.5, `at ${seen.park.toFixed(1)} m/s`));
test('it never jumps: from its sleep to the moon, no part of it that can be seen is jolted', () => assert.ok(seen.jolt < 200, `${seen.jolt.toFixed(0)} m/s2`));
test('it lands in the mould that was cut for it', () => assert.ok(seen.fit < .8, `${seen.fit?.toFixed(2)} m beside it`));
test('the pieces of the sky it runs into give way, and not before it touches them', () => { const early = Math.max(...seen.felt.values()); assert.ok(seen.met.size > 20, `it only met ${seen.met.size}`); assert.ok(seen.deep < 2.5, `one of them went ${seen.deep.toFixed(1)} m into its body`); assert.ok(seen.felt.size > 12 && early < 5, `one of ${seen.felt.size} was pushed from ${early.toFixed(1)} m away`); }); // the crown of a tree on its back is felt as a ball of 8 m, and there is air between the branches
test('nobody goes through it: neither the visitor, nor the gold, nor a bird; and no piece of the sky goes through the visitor', () => { assert.ok(seen.eye > 1, `eye: ${seen.eye.toFixed(1)} m`); assert.ok(seen.lens > 5, `a piece passes ${seen.lens.toFixed(1)} m from the eye`); assert.ok(seen.drop > 0, `drop: ${seen.drop.toFixed(1)} radii`); assert.ok(seen.large < .2, `the gold fills ${(seen.large * 100).toFixed(0)} % of the height of the picture`); assert.ok(seen.bird > 0, `bird: ${seen.bird.toFixed(1)} m`); assert.ok(seen.dart < 90, `a bird darts away at ${seen.dart.toFixed(0)} m/s`); assert.ok(seen.sea > 1, `the camera is ${seen.sea.toFixed(1)} m above the sea`); });
test('a blow is not a push: what held keeps holding, and comes to rest where it was', async () => {
  const { W } = await boot({ act: 7 }), { moon: { set: m }, whale: { hull: h } } = W, i = [...m.mode.keys()].find(i => m.mode[i] === LOCKED), at = m.at(i, V()); for (let t = 0; t < 1; t += dt) W.frame(dt);
  const P = h.P.slice(), V0 = h.V.slice(), c = h.c.clone(), by = at.clone().sub(p.fromArray(P, 6)).sub(n.set(0, 15, 0)); for (let k = 0; k < h.P.length; k += 3) { p.fromArray(P, k).add(by).toArray(h.P, k); h.V.set([0, 9, 0], k); } h.c.add(by); m.strike(h); h.P.set(P); h.V.set(V0); h.c.copy(c); W.frame(dt); assert.ok(m.at(i, p).distanceTo(at) > .05, 'it did not feel it'); // its back thrown against it from below, for one image
  for (let t = 0; t < 3; t += dt) W.frame(dt); assert.ok(m.mode[i] === LOCKED && m.at(i, p).distanceTo(at) < .05, `it ends ${p.distanceTo(at).toFixed(2)} m away`);
});
test('a piece it has struck still answers the visitor: it turns over, without a jump, and leaves room for the gold', async () => {
  const { W } = await boot({ act: 4 }), { moon: m } = W, s = m.set, i = m.own.find(i => s.mode[i] === REST), turned = () => { s.frame(i, v, q); return a.angleTo(q) * 57.3; }; W.frame(dt); s.frame(i, v, q); const a = q.clone();
  m.knock(i); W.frame(dt); assert.ok(turned() < 3, `it jumps by ${turned().toFixed(0)} degrees`); for (let t = 0; t < 1.5; t += dt) W.frame(dt); assert.ok(turned() > 40, `it only turns by ${turned().toFixed(0)} degrees`);
  assert.equal(s.mode[i], FREE); const at = s.at(i); m.stir(p.copy(at).add(n.set(5, 0, 0)), .5, 0, 0); assert.ok(s.at(i).x < at.x - .5, 'it does not move aside');
});
test('a vessel in its way is pushed aside, not run through, and drifts back to its place', async () => {
  const { W } = await boot({ act: 7 }), { hull } = W.whale, all = W.vessels.all, far = all.map(() => 0); let inside = 0; W.frame(dt); assert.ok(all.every(b => b.o.length() === 0), 'they leap before it is there');
  W.ways.round = new W.ways.round.constructor([[0, 200], [0, 0], [0, -120], [0, -300], [260, -300], [260, 200]].map(([x, z]) => new p.constructor(x, 16, z)), { closed: true }); // right through the flotsam
  for (let t = 0; t < 45; t += dt) { W.frame(dt); all.forEach((b, i) => { const { p } = b.set.root; far[i] = Math.max(far[i], b.o.length()); inside = Math.max(inside, b.h * .5 - hull.skin(p.x, p.y + b.h * .5, p.z).d); }); }
  assert.ok(far.filter(x => x > 1).length > 4, `only ${far.filter(x => x > 1).length} moved`); assert.ok(inside < 1, `${inside.toFixed(1)} m of it are inside the whale`); for (const b of all) assert.ok(b.o.length() < .3 && b.t.length() < .05 && b.set.mended === 1, `${b.name} stays ${b.o.length().toFixed(1)} m away`);
});
test('the white whale is already on its way when the page opens on it', async () => {
  const { W, director } = await boot({ act: 6 }), { whale: a } = W, visit = visitor(W, director), was = V(), before = V(); let shown = 0, still = 99, jolt = 0;
  while (W.real < 90 && shown < 9) { const open = director.n > 6 || director.act.opened; visit(dt); W.frame(dt); v.copy(a.p).sub(was).divideScalar(dt); was.copy(a.p); if (open && (shown += dt) > dt * 1.5) { still = Math.min(still, v.length()); jolt = Math.max(jolt, v.distanceTo(before) / dt); } before.copy(v); } // the first image puts it there, behind the page
  assert.ok(shown >= 9, 'the page never opened'); assert.ok(still > 10 && jolt < 60, `down to ${still.toFixed(1)} m/s, jolted by ${jolt.toFixed(0)} m/s2`);
});

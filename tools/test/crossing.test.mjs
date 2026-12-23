// The swallow's crossing, for hands that point anywhere: every triangle of porcelain on its way, against the bird and against the eye that follows it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boot } from './headless.mjs';

const { W, director } = await boot({ act: 1 }), { Ray, Triangle } = await import('three'), { Script } = await import('../../src/core/motion.js'), { swallow: bird, vessels, camera, input } = W, V = () => bird.p.clone(), dt = 1 / 60, parts = new Map();
const [p, a, b, c, d, n] = Array.from({ length: 6 }, V), q = bird.q.clone(), T = new Triangle(), ray = new Ray(), sets = [W.whale.set, W.page.set, ...vessels.all.map(v => v.set), ...W.orchard.trees.map(t => t.set)];
const cut = s => { if (!parts.has(s.asset)) { const l = Array.from({ length: s.n }, () => []); for (let k = 0; k < s.asset.index.length; k += 3) l[s.asset.aShard[s.asset.index[k]]].push(k); parts.set(s.asset, l); } return parts.get(s.asset); };
/** From `at` to the nearest porcelain, in metres, up to 1.2; negative when the way there from `was` goes through some. */
function gap(at, was) {
  let best = 1.2;
  for (const s of sets) for (let i = 0; i < s.n; i++) {
    if (!s.mode[i] || s.at(i, c).distanceTo(at) > s.radius[i] + best) continue;
    const { aPos: P, index: I, meta } = s.asset, k = meta.scale * s.scale / 32767; s.frame(i, p, q); q.invert(); a.copy(at).sub(p).applyQuaternion(q); b.copy(was).sub(p).applyQuaternion(q); const far = d.copy(a).sub(b).length(); ray.set(b, d.divideScalar(far || 1));
    for (const m of cut(s)[i]) { T.a.fromArray(P, I[m] * 3).multiplyScalar(k); T.b.fromArray(P, I[m + 1] * 3).multiplyScalar(k); T.c.fromArray(P, I[m + 2] * 3).multiplyScalar(k); if (far && ray.intersectTriangle(T.a, T.b, T.c, false, n) && n.distanceTo(b) <= far) return -1; best = Math.min(best, T.closestPointToPoint(a, n).distanceTo(a)); }
  }
  return best;
}
const hands = { nobody: null, 'held in the middle': () => [0, 0], 'low on the left': () => [-.8, -.6], 'high on the right': () => [1, .9], 'never at rest': t => [Math.sin(t * 1.7), Math.sin(t * 2.3 + 1)] };
for (const [name, hand] of Object.entries(hands)) test(`with a hand ${name}, neither the bird nor the eye goes through anything`, () => {
  if (director.n !== 1) director.play(1); bird.set.mend(-20); bird.stand(vessels.perch.clone().set(0, .03, 0), 0); director.script = new Script(director.act.flight()); const seen = { bird: 9, eye: 9, way: 0 }, j = vessels.lantern, was = [V(), V()]; let t = 0;
  for (; director.n === 1 && t < 40; t += dt) {
    was[0].copy(bird.p); was[1].copy(camera.position); if ((input.seen = !!hand)) [input.x, input.y] = hand(t); input.idle = 0; W.frame(dt); if (t < 1 || director.n !== 1) continue; // the eye first has to come from wherever it was
    seen.bird = Math.min(seen.bird, gap(bird.p, was[0])); seen.eye = Math.min(seen.eye, gap(camera.position, was[1])); d.copy(bird.p).sub(j.c); if (d.length() < 1) seen.way++;
  }
  if (process.env.VERBOSE) console.log(name, seen, t); assert.ok(t < 25, 'it never arrives'); assert.ok(seen.bird > .2, `bird: ${seen.bird.toFixed(2)} m`); assert.ok(seen.eye > .05, `eye: ${seen.eye.toFixed(2)} m`); assert.ok(seen.way > 5, 'it does not go through the lantern');
});

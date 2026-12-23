// Plays everything from the first touch to the permanent collection, once with a curious visitor and once with nobody at all.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { above, boot } from './headless.mjs';
import { visitor } from '../visitor.mjs';

for (const lazy of [false, true]) test(lazy ? 'nobody touches anything: the story still reaches its end' : 'a curious visitor sees every act', { timeout: 280000 }, async () => {
  const { W, director, said } = await boot(), visit = visitor(W, director, lazy), dt = 1 / 30, at = []; let n = -1, k = 0, eye = 0;
  const { score, state } = W.audio, note = score.note, notes = Array(8).fill(0), heard = {}, bird = W.swallow, whale = W.whale; score.note = function (...a) { notes[director.n]++; return note.apply(this, a); };
  while (n < 7 || W.real - at[7] < 60) {
    if (director.n !== n) { n = director.n; at[n] = W.real; if (process.env.VERBOSE) console.log(`act ${n} at ${W.real.toFixed(1)} s, eye ${W.camera.position.toArray().map(v => v.toFixed(1))}`); }
    const laid = W.drop.last; visit(dt); W.frame(dt); assert.ok(W.drop.last - laid < 17000, `act ${n}, ${W.real} s: ${W.drop.last - laid} samples of thread in one frame`);
    for (const k of ['sea', 'flow', 'tension', 'mend', 'moon', 'speed']) { assert.ok(state[k] >= 0 && state[k] <= 1, `act ${n}, ${W.real} s: ${k} is ${state[k]}`); heard[k] = Math.max(heard[k] ?? 0, state[k]); }
    if ((n === 3 || n === 4) && k++ % 5 === 0) { assert.ok(bird.flying, `act ${n}, ${W.real} s: the swallow is stuck`); const out = above(whale, bird.p); assert.ok(out > 0, `act ${n}, ${W.real} s: the swallow is ${-out} m inside the whale`); }
    eye = Math.max(eye, W.whale.open.x[0]); const c = W.camera, x = [...c.position.toArray(), ...c.quaternion.toArray(), c.fov, W.rig.focus, ...W.drop.pos.toArray(), W.drop.scale]; assert.ok(x.every(Number.isFinite), `act ${n}, ${W.real} s: ${x}`); assert.ok(c.position.y > .02, `the camera is under the lacquer in act ${n} at ${W.real} s`);
    assert.ok(W.real - at[n] < 260 || n === 7, `act ${n} never ends`);
  }
  if (process.env.VERBOSE) console.log(said.map(s => s.join('  ')).join('\n')); assert.deepEqual(at.map((_, i) => i), [0, 1, 2, 3, 4, 5, 6, 7]); assert.ok(said.length > 14); assert.ok(!said.some(x => /null|NaN|undefined/.test(x[3])), 'a label counts what does not exist'); assert.ok(eye > .9, 'the whale never opened its eyes'); assert.ok(W.page.set.O.some(x => Math.abs(x) > .5), 'the camera went through a page that never opened');
  for (const n of [1, 2, 3, 4, 5, 7]) assert.ok(notes[n] > 10, `act ${n} has no music (${notes})`); for (const k in heard) assert.ok(heard[k] > .6, `${k} is never heard (${heard[k]})`);
  assert.ok(whale.pace > 10 && !whale.goal.arch, 'the whale of the gallery hangs in the pose it took for the moon');
  for (const s of [W.swallow.set, W.moon.set]) assert.ok(s.D.every(Number.isFinite)); if (lazy) for (const t of W.orchard.trees) assert.equal(t.set.mended, 1);
});

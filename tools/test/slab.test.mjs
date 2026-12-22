import test from 'node:test';
import assert from 'node:assert/strict';
import { Slab } from '../../src/sim/slab.js';
import * as THREE from '../../vendor/three/three.module.min.js';

export const earcut = p => THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q.x, q.y)), []);
const words = [{ x: -.17, y: 0, w: .15, h: .05 }, { x: .0, y: 0, w: .15, h: .05 }, { x: .16, y: 0, w: .13, h: .05 }];
const make = (seed, touches) => { const s = new Slab(4.6, 2.6, words, seed); touches.forEach(([x, y], i) => { s.touch(x, y, 200 + i, [{ rays: 9, reach: .3 }, { rays: 9, reach: 1, wake: .5 }, { rays: 11, reach: 1.4, wake: 3 }][i]); s.refine(...[[1, 9], [.012, 50, .2, .5], []][i]); }); s.release(); return s; };

const check = (s, name) => {
  const area = s.polys.reduce((a, p) => a + s.area(p), 0);
  assert.ok(Math.abs(area - 4.6 * 2.6) < 1e-3, `${name}: area ${area}`);
  assert.ok(s.polys.every(p => s.area(p) > 0), `${name}: inside-out shard`);
  for (const [i, p] of s.polys.entries()) p.v.forEach((a, k) => { const b = p.v[(k + 1) % p.v.length], e = s.edges.get(a * 1048576 + b); assert.equal(e?.poly, i, `${name}: edge owner`); if (e.curve >= 0) assert.ok(s.edges.get(b * 1048576 + a), `${name}: crack without a second side`); });
  const g = s.build(earcut); assert.equal(new Set(g.meta.words).size, 3); assert.ok(g.meta.shards > 90 && g.meta.shards < 900, `${name}: ${g.meta.shards} shards`);
  assert.ok(g.aPos.every(Number.isFinite) && g.sPos.every(Number.isFinite), `${name}: not a number`);
  for (const k of [0, 1]) assert.ok(new Set([...s.edges.values()].map(e => e.curve).filter(c => s.curves[c]?.star === k)).size > 2, `${name}: blow ${k} left no star`); // the third may fall in a crumb: it brings everything down anyway
};

test('the cracks laid around the label never run through a word', () => {
  for (let seed = 1; seed <= 2000; seed++) { const s = new Slab(5.4, 2.62, words, seed); for (const w of words) { const p = s.polys[s.find(w.x, w.y)]; assert.ok([[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].every(([a, b]) => s.inside(p, w.x + a * w.w, w.y + b * w.h)) && s.area(p) < .3, `seed ${seed}`); } }
});

test('every blow leaves a complete, watertight map whose words are whole', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const r = k => Math.sin(seed * 12.9 + k * 78.2) * .5 + .5, t = [0, 1, 2].map(k => [(r(k) - .5) * 4, (r(k + 7) - .5) * 2]); if (seed % 4 === 0) t[0] = [.02, .004]; // straight on the label
    check(make(seed, t), `seed ${seed}`);
  }
});

test('so do three blows on the same spot, give or take a hair', () => {
  for (const off of [0, 1e-6, 1e-3, 3e-3, 1e-2, 2e-2, 3.5e-2]) for (let seed = 1; seed <= 12; seed++) {
    const r = k => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); }, x = (r(0) - .5) * 4, y = (r(1) - .5) * 2;
    check(make(seed, [0, 1, 2].map(k => [x + (k && Math.cos(r(9 + k) * 6.283) * off), y + (k && Math.sin(r(9 + k) * 6.283) * off)])), `${off} m apart, seed ${seed}`);
  }
});

test('same touches, same shards', () => { const a = make(7, [[.3, .2], [-.8, .5], [.1, -.3]]).build(earcut), b = make(7, [[.3, .2], [-.8, .5], [.1, -.3]]).build(earcut); assert.deepEqual(a.aPos, b.aPos); });

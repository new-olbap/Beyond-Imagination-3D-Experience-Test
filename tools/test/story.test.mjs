// The story must hold together without a browser: every caption exists in both languages, every sound in the bank, every act in the director.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { build, ORDER, ZONES } from '../../src/audio/bank.js';
import { STRINGS } from '../../src/ui/strings.js';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8'), files = readdirSync(new URL('../../src', import.meta.url), { recursive: true }).filter(f => f.endsWith('.js')), all = Object.fromEntries(files.map(f => [f, read('src/' + f)]));
const story = Object.entries(all).filter(([f]) => /^(story|actors)/.test(f)).map(([, s]) => s).join('\n');

test('both languages say the same things', () => { assert.deepEqual(Object.keys(STRINGS.fr).sort(), Object.keys(STRINGS.en).sort()); for (const k in STRINGS.en) assert.deepEqual(STRINGS.fr[k].match(/\{\w+\}/g) ?? [], STRINGS.en[k].match(/\{\w+\}/g) ?? [], k); });
test('every caption the story asks for is written', () => { const used = [...story.matchAll(/(?:title|note|hint): \[?'([\w.]+)'|ui\.(?:page|say|update)\??\.?\(\[?'([\w.]+)'/g)].map(m => m[1] ?? m[2]); assert.ok(used.length > 15); for (const k of used) assert.ok(k in STRINGS.en, k); });
test('every sound the story asks for exists', () => { const shots = all['audio/shots.js']; for (const [, n] of story.matchAll(/(?:hear|play)\('(\w+)'/g)) assert.match(shots, new RegExp(`\\b${n}\\b`), n); });
test('every mood the story asks for exists', () => { for (const [, n] of story.matchAll(/light\.go\('(\w+)'/g)) assert.match(all['story/moods.js'], new RegExp(`^  ${n}: \\{`, 'm'), n); });
test('the line under "Please wait." knows how much there is to load', () => { const size = dir => readdirSync(new URL('../../assets/' + dir, import.meta.url)).filter(f => /\.(bin|webp)$/.test(f)).reduce((n, f) => n + statSync(new URL(`../../assets/${dir}${f}`, import.meta.url)).size, 0); assert.equal(+all['core/assets.js'].match(/WEIGHT = (\d+)/)[1], size('') + size('cobalt/')); });
test('the takes of a sound arrive in order, and each says how many there are', () => { // the engine only plays a group once its last take is in
  for (const [name, count] of ORDER) if (ZONES[name]) assert.equal(ZONES[name].length, count, name);
  const got = [...build(8000, [['tick', 6, 1], ['lock', 6, 1]])].filter(Boolean); assert.deepEqual(got.map(r => [r.name, r.i, r.count]), ['tick', 'lock'].flatMap(n => [0, 1, 2, 3, 4, 5].map(i => [n, i, 6])));
});

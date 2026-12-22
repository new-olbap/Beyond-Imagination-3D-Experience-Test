import test from 'node:test';
import assert from 'node:assert/strict';
import { Governor, ORDER, TIERS } from '../../src/core/quality.js';

/** A machine whose frame costs `ms(tier, scale)`, behind a 60 Hz display. */
const live = (g, ms, seconds) => { let t = 0, changes = 0; while (t < seconds * 1000) { const f = Math.max(1000 / 60, Math.ceil(ms(g.i, g.scale) / (1000 / 60) - .02) * 1000 / 60); t += f; if (g.frame(f)) changes++; } return changes; };

test('a fast machine climbs to the top and stays there', () => { const g = new Governor('high'); live(g, () => 5, 200); assert.equal(g.tier, 'ultra'); assert.equal(g.scale, 1); assert.equal(live(g, () => 5, 200), 0); });
test('a slow machine goes down until it is smooth', () => { const g = new Governor('high'); live(g, (i, s) => 9 * (i + 1) * s * s, 60); assert.ok(9 * (g.i + 1) * g.scale ** 2 <= 17, `${g.tier} ${g.scale}`); });
test('it does not oscillate at the edge', () => { const g = new Governor('high'); const f = (i, s) => (i >= 3 ? 30 : i === 2 ? 15 : 8) * s * s; live(g, f, 300); assert.ok(live(g, f, 600) <= 4); });
test('a machine that is hopeless ends at the bottom without looping', () => { const g = new Governor('ultra'); live(g, () => 90, 60); assert.equal(g.tier, ORDER[0]); assert.equal(live(g, () => 90, 60), 0); });
test('one long hiccup now and then changes nothing', () => { const g = new Governor('ultra'); for (let i = 0; i < 4000; i++) assert.equal(g.frame(i % 90 ? 1000 / 60 : 900), false); });
/** Cost of a frame when it is the pixels that cost, relative to the tier `high`. */
const pixels = g => .15 + .85 * TIERS[g.tier].pixels * g.scale ** 2 / TIERS.high.pixels;
/** A display that asks for a frame every `at(t, g)` ms. */
const paced = (g, at, seconds) => { let changes = 0; for (let t = 0; t < seconds;) { const ms = at(t, g); t += ms / 1000; if (g.frame(ms)) changes++; } return changes; };
test('a screen that is slow by itself gets its picture back', () => { for (const hz of [30, 48]) { const g = new Governor('high'); paced(g, () => 1000 / hz, 30); assert.equal(g.tier + g.scale, 'high1', `${hz} Hz`); assert.ok(paced(g, () => 1000 / hz, 3600) < 30); } });
test('and 60 images a second are asked for again once the screen allows them', () => { const g = new Governor('high'); paced(g, () => 1000 / 30, 40); paced(g, (t, g) => Math.max(1000 / 60, 24 * pixels(g)), 60); assert.ok(24 * pixels(g) < 20, `${g.tier} ${g.scale}`); });
test('a machine at 3 images a second is helped within half a minute', () => { const g = new Governor('high'); paced(g, (t, g) => 300 * pixels(g), 30); assert.ok(300 * pixels(g) < 90, `${g.tier} ${g.scale}`); });
test('places that cost more or less do not make it hunt for ever', () => { const g = new Governor('high'), place = (t, g) => { const ms = (Math.floor(t / 17) % 2 ? 18 : 10) * pixels(g); return Math.ceil(ms / (1000 / 60) - 1e-6) * 1000 / 60; }; assert.ok(paced(g, place, 3600) <= 24); assert.ok(paced(g, place, 3600) <= 14); });
test('a better tier is never softer than the one before it', () => { for (const px of [1920 * 1080, 2560 * 1440, 3840 * 2160]) { const g = new Governor('high'), shown = () => Math.min(px, TIERS[g.tier].pixels) * g.scale ** 2, was = shown(); for (let i = 0; i < 4000; i++) if (g.frame(1000 / 60, px)) assert.ok(shown() >= was * .999, `${px}: ${shown()} < ${was}`); assert.equal(g.tier + g.scale, 'ultra1'); } });
/** Images wait in a queue, as in every browser: a machine a quarter too slow shows four in time and one late, never five a little late. */
const queued = (g, cost, seconds) => { const V = 1000 / 60; let done = 0, shown = 0, n = 0; for (; shown < seconds * 1000; n++) { done = Math.max(done, shown - V) + cost(g, shown / 1000); const next = Math.max(shown + V, Math.ceil(done / V - 1e-6) * V); g.frame(next - shown); shown = next; } return n / seconds; };
test('a machine that shows one image in five too late is helped', () => { for (const ms of [20, 23, 28]) { const g = new Governor('high'); queued(g, g => ms * pixels(g), 120); assert.ok(ms * pixels(g) < 18, `${ms} ms: ${g.tier} ${g.scale}`); } });
test('a machine still late at the lowest setting is never given back what it could not carry', () => { for (let ms = 80; ms <= 260; ms += 10) { const g = new Governor('high'); let bottom = false; queued(g, (g, t) => { bottom ||= !g.i; assert.ok(!bottom || g.i < 2, `${ms} ms at High: back to ${g.tier} after ${t.toFixed(0)} s`); return ms * pixels(g); }, 120); } });
test('and still is when the night comes after an easy page', () => { for (const ms of [30, 45, 60]) for (const wait of [25, 40, 60]) { const g = new Governor('high'), night = (g, t) => ms * pixels(g) * (t < wait ? .4 : 1), before = queued(g, night, wait) * wait, fps = (queued(g, g => ms * pixels(g), 30)); assert.ok(before && fps > 44, `${ms} ms after ${wait} s: ${fps.toFixed(0)} images a second in the first half minute`); } });

/** Images late for reasons of their own: another tab, the system. A smaller picture would not bring them back. */
const jittery = (share, seconds) => { const g = new Governor('high'), px = 5.2e6; let seed = 7, area = 0, time = 0; const random = () => (seed = seed * 16807 % 2147483647) / 2147483647; while (time < seconds) { const ms = random() < share ? 1000 / 30 : 1000 / 60; time += ms / 1000; area += Math.min(px, TIERS[g.tier].pixels) * g.scale ** 2 * ms / 1000; g.frame(ms, px); } return area / time; };
test('a fast machine keeps its picture although some images are late', () => { for (const [share, least] of [[.03, 5e6], [.10, 3e6], [.15, 2.6e6], [.25, 2.6e6]]) { const shown = jittery(share, 1200); assert.ok(shown > least, `${share * 100} % late: ${(shown / 1e6).toFixed(1)} Mpx`); } });

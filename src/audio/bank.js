// Every buffer the engine plays, synthesised once at unlock. Recipes are generators so that they can be
// spread over frames; dark sounds are made at half the sample rate (half the time, half the memory).
import { among, between, breath, bubble, finish, glide, hiss, loop, partial, plate, rng, room, soft, strike } from './dsp.js';

export const hz = midi => 440 * 2 ** ((midi - 69) / 12);

/** MIDI pitch at which each variant of a tuned group was made. */
export const ZONES = {
  lock: [62, 69, 76, 83, 90, 97], cloud: Array(9).fill(74), drip: Array(4).fill(86), ring: [81, 88],
  por: [50, 57, 64, 71, 78, 85, 92], gold: [45, 52, 59, 66, 73, 80, 87],
  bow: [50, 62, 74, 86], choir: [45, 52, 59, 66, 73], bell: [38], moonlock: [38, 38], moon: [26], whale: [45],
};

export const LOOPS = new Set(['bow', 'choir', 'moon', 'whale', 'air', 'flow']);

/** Nearest recording of a pitch, and the speed that brings it there. */
export function zone(name, midi) {
  let i = 0, best = 99;
  ZONES[name].forEach((z, k) => { const d = Math.abs(z - midi) + Math.random() * .1; if (d < best) { best = d; i = k; } });
  return { i, rate: 2 ** ((midi - ZONES[name][i]) / 12) };
}

const buf = (sr, sec, ch = 1) => Array.from({ length: ch }, () => new Float32Array(Math.round(sr * sec)));
const hump = u => Math.sin(Math.PI * u) ** 2;
/** Smooth random curve over 0…1, values 0…1. */
const drift = (r, n) => {
  const p = Array.from({ length: n + 2 }, r);
  return u => { const x = Math.min(u, 1) * n, i = Math.floor(x), f = x - i; return p[i] + (p[i + 1] - p[i]) * f * f * (3 - 2 * f); };
};

/** A small bowl: nearly circular, so every partial rings twice, slightly apart, and beats. */
const bowl = (r, f, t, bright, second = 2.76) => {
  const s = between(r, .0004, .0012);
  return [[f * (1 - s), .75, t], [f * (1 + s), .5, t * .85], [f * 2.01, .05, t * .5], [f * second * between(r, .99, 1.01), .2 * bright, t * .3],
    [f * between(r, 5.3, 5.5), .11 * bright, t * .1], [f * between(r, 8.6, 9.1), .05 * bright, t * .04]];
};

/** strike() for many or long modes: a few at a time. */
function* toll(out, sr, at, gain, modes, few = 5) {
  for (let i = 0; i < modes.length; i += few) { strike(out, sr, at, gain, modes.slice(i, i + few)); yield; }
}

/** Two shards meeting: both ring, and they chatter. */
function touch(o, sr, at, gain, f1, ring, r, chatter = 2.6) {
  const a = plate(r, f1, 8, ring), b = plate(r, f1 * between(r, 1.15, 1.9), 7, ring * .7);
  for (let k = r() * chatter | 0, t = at, g = gain; k >= 0; k--, t += between(r, .006, .028), g *= between(r, .15, .5)) {
    strike(o, sr, t, g, a); strike(o, sr, t, g * .7, b);
    hiss(o, sr, t, g * .7, 2500, 13000, .004, r);
  }
}

const recipes = {
  * tick(sr, i, r) {
    const [o] = buf(sr, .3);
    for (let k = 2 + r() * 4 | 0, t = .001, a = 1; k >= 0; k--, t += .003 + .03 * r() ** 2, a *= between(r, .25, .8)) {
      strike(o, sr, t, a, plate(r, among(r, 2300, 4300), 6, .06, .2));
      hiss(o, sr, t, a * .5, 3000, 14000, .003, r);
    }
    strike(o, sr, .001, .3, plate(r, 240, 6, .07));
    return [o];
  },
  * stone(sr, i, r) {
    const [o] = buf(sr, .16);
    strike(o, sr, .001, 1, soft([[between(r, 700, 790), 1, .07], [between(r, 1280, 1420), .5, .05], [2350, .2, .03], [3900, .07, .02]], .0006));
    hiss(o, sr, .001, .12, 300, 4000, .008, r);
    return [o];
  },
  * crack(sr, i, r) {
    const o = buf(sr, 2.1, 2), snap = between(r, .17, .23);
    for (let t = 0, u; t < snap - .02; t += between(r, .6, 1.4) * (.03 - .024 * u)) { // stress: stick-slip, faster and higher until it gives
      u = t / snap;
      const m = plate(r, 210 + 520 * u, 8, .06);
      for (const c of o) { strike(c, sr, t, (.05 + .3 * u * u) * between(r, .3, 1), m); hiss(c, sr, t, .06 + .15 * u, 1200, 9000, .004, r); }
      yield;
    }
    const slab = plate(r, 56, 110, .3, .42, .9);
    for (const c of o) {
      yield* toll(c, sr, snap, .55, slab.map(([f, a, t]) => [f, a * between(r, .4, 1), t]), 30);
      hiss(c, sr, snap, 1.5, 1200, 15000, .014, r);
      hiss(c, sr, snap, 1.6, 70, 900, .09, r);
      glide(c, sr, snap, .5, u => 40 + 70 * Math.exp(-7 * u), u => 1.1 * (1 - Math.exp(-u * 200)) * Math.exp(-6 * u));
      yield;
    }
    for (let k = 0; k < 40; k++) { // the crack runs away from the finger, out to one side and the other
      const u = r() ** 2.2, t = snap + .012 + .9 * u, side = k & 1, g = .5 * (1 - u) ** 2 * r();
      const m = plate(r, among(r, 700, 3400) * (1 + u), 6, .07, .3);
      strike(o[side], sr, t, g, m); strike(o[1 - side], sr, t, g * (.7 - .6 * u), m);
      hiss(o[side], sr, t, g * .5, 2500, 13000, .004, r);
      if (k % 10 == 0) yield;
    }
    return o;
  },
  * slab(sr, i, r) { // the instant a whole slab gives way
    const o = buf(sr, 2.6, 2), body = plate(r, 38, 150, .34, .36, 1.1);
    for (const c of o) {
      yield* toll(c, sr, .002, .5, body.map(([f, a, t]) => [f, a * between(r, .3, 1), t]), 25);
      hiss(c, sr, .002, 1.8, 900, 15000, .03, r); hiss(c, sr, .002, 2, 60, 700, .2, r); hiss(c, sr, .004, .35, 2500, 11000, .45, r);
      glide(c, sr, .002, .9, u => 33 + 75 * Math.exp(-9 * u), u => 1.5 * (1 - Math.exp(-u * 300)) * Math.exp(-5.5 * u));
      yield;
    }
    for (let k = 0; k < 46; k++) {
      const t = .004 + .34 * r() ** 2, m = plate(r, among(r, 170, 1500), 9, .3), p = r(), g = .5 * r() * Math.exp(-3 * t);
      strike(o[0], sr, t, g * (1 - p), m); strike(o[1], sr, t, g * p, m);
      if (k % 6 == 0) yield;
    }
    return o;
  },
  * clink(sr, i, r) { // three sizes
    const [o] = buf(sr, .8);
    touch(o, sr, .001, 1, [3700, 1950, 940][i % 3] * between(r, .85, 1.18), .34, r);
    return [o];
  },
  * spill(sr, i, r) { // merged shards, three densities
    const [n, sec] = [[9, .16], [32, .3], [100, .55]][i % 3], o = buf(sr, sec + .75, 2);
    for (let k = 0; k < n; k++) {
      const t = sec * r() ** 1.3, f = among(r, 950, 6200), m = plate(r, f, 6, .24), g = between(r, .1, 1) ** 2, p = r();
      strike(o[0], sr, t, g * (1 - p * .8), m); strike(o[1], sr, t, g * (.2 + p * .8), m);
      hiss(o[k & 1], sr, t, g * .4, 2500, 12000, .004, r);
      if (k % 12 == 0) yield;
    }
    return o;
  },
  * lock(sr, i, r) {
    const f = hz(ZONES.lock[i]), t = 1.9 * (440 / f) ** .5, [o] = buf(sr, t * 1.05 + .05);
    hiss(o, sr, .001, .3, 2000, 12000, .005, r);
    strike(o, sr, .001, .16, plate(r, 1500, 7, .035, .2));
    strike(o, sr, .002, 1, soft(bowl(r, f, t, 1), .0005));
    strike(o, sr, .03, .17, soft([[f * 2.0015, 1, t * .8], [f * 2.996, .5, t * .6]], .07)); // the gold closes a moment later
    return [o];
  },
  * cloud(sr, i, r) { // merged locks, three densities, on an open stack of fifths that fits any chord on its root
    const [n, sec] = [[6, .16], [18, .32], [48, .6]][i % 3], o = buf(sr, sec + 1.2, 2);
    for (let k = 0; k < n; k++) {
      const semi = [0, 7, 12, 14, 19, 24, 26, 31][r() * 8 | 0], f = hz(74 + semi), t = sec * r(), p = r(), g = between(r, .15, 1) ** 2 * 2 ** (-semi / 30);
      const m = soft(bowl(r, f, 1.1 * (600 / f) ** .5, .7), .0008);
      strike(o[0], sr, t, g * (1 - p * .85), m); strike(o[1], sr, t, g * (.15 + p * .85), m);
      hiss(o[k & 1], sr, t, g * .12, 3000, 10000, .003, r);
      if (k % 4 == 0) yield;
    }
    return o;
  },
  * knock(sr, i, r) {
    const [o] = buf(sr, .6);
    const m = [[88, 1, .22], [139, .9, .19], [204, .8, .16], [296, .6, .13], [415, .45, .11], [580, .32, .09], [805, .2, .07], [1120, .12, .05], [1600, .05, .04]];
    strike(o, sr, .002, 1, soft(m.map(([f, a, t]) => [f * between(r, .985, 1.015), a * between(r, .75, 1), t]), .0016));
    hiss(o, sr, .001, .5, 120, 1000, .025, r);
    strike(o, sr, between(r, .02, .05), .012, plate(r, 2600, 5, .05)); // loose glaze answers
    return [o];
  },
  * ring(sr, i, r) {
    const f = hz(ZONES.ring[i]), o = buf(sr, 6.5, 2), t = 7.5 * (880 / f) ** .5;
    for (const [c, d] of o.map((c, k) => [c, k * .23])) { // each ear hears a different node of the rim: the beats turn around the head
      yield* toll(c, sr, .002, 1, soft([[f, 1, t], [f + 1.1 + d, .55, t * .9], [f * 2.83, .13, t * .36], [f * 2.83 + 3.1 - d, .1, t * .32],
        [f * 5.42, .07, t * .13], [f * 5.42 + 7, .05, t * .12], [f * 8.77, .03, t * .05]], .0004));
      hiss(c, sr, .001, .16, 2500, 14000, .004, r);
    }
    return o;
  },
  * plop(sr, i, r) {
    const [o] = buf(sr, 1.1), f = between(r, 112, 160);
    hiss(o, sr, .001, .9, 80, 700, .06, r); hiss(o, sr, .001, .1, 700, 3000, .02, r); // the skin gives
    bubble(o, sr, .012, 1, f, .42, .7); bubble(o, sr, .014, .3, f * 2.1, .16, .5);
    bubble(o, sr, between(r, .19, .33), .45, f * between(r, 1.15, 1.45), .24, .9); // and closes
    for (let k = 0; k < 4; k++) bubble(o, sr, between(r, .15, .6), .1 * r(), f * between(r, 2, 3.6), .06, .5);
    return [o];
  },
  * glug(sr, i, r) { // merged plops
    const o = buf(sr, 1.5, 2);
    for (let k = 0; k < 16; k++) {
      const t = .8 * r(), f = among(r, 85, 420), p = r(), g = between(r, .2, 1) * (100 / f) ** .4;
      for (const c of [0, 1]) bubble(o[c], sr, t + (c ? p : 1 - p) * .0006, g * (c ? .3 + .7 * p : 1 - .7 * p), f, between(r, .12, .4), .8);
    }
    return o;
  },
  * drip(sr, i, r) {
    const [o] = buf(sr, 1.1), f = hz(86);
    hiss(o, sr, .001, .12, 1500, 9000, .006, r);
    bubble(o, sr, .003, 1, between(r, 620, 820), .09, .8); bubble(o, sr, between(r, .05, .09), .3, between(r, 1100, 1400), .05, .7);
    strike(o, sr, .004, .3, soft([[f, 1, 1], [f * 1.002, .5, .9], [f * 2.41, .3, .45], [f * 4.3, .12, .2]], .002));
    return [o];
  },
  * seam(sr, i, r) {
    const o = buf(sr, 1, 2);
    for (let k = 0; k < 170; k++) {
      const u = r(), len = between(r, .006, .035), f = among(r, 2000, 4800) * (1 + .7 * u), g = Math.sin(Math.PI * u) ** .7 * r() ** 2, p = .5 + (u - .5) * .7 + .15 * (r() - .5);
      for (const c of [0, 1]) glide(o[c], sr, u * .9, len, x => f * (1 + .06 * x), x => g * (c ? p : 1 - p) * hump(x));
      if (k % 25 == 0) yield;
    }
    for (const c of o) { breath(c, sr, 0, .95, u => 4600 + 3000 * u, 2.5, u => .09 * hump(u), r); yield; }
    return o;
  },
  * wing(sr, i, r) {
    const o = buf(sr, .95, 2), beats = 6 + (i & 1), rate = between(r, 9, 11);
    for (let k = 0; k < beats; k++) {
      const t = .01 + k / rate * (1 + .012 * k), g = Math.sin(Math.PI * (k + .9) / (beats + .6)) * between(r, .8, 1);
      for (const c of o) {
        breath(c, sr, t, .062, u => 1150 - 700 * u, .9, u => g * hump(u ** .6), r); // down
        breath(c, sr, t + .5 / rate, .045, u => 700 + 700 * u, .9, u => .35 * g * hump(u), r); // up
      }
      if (r() < .8) strike(o[k & 1], sr, t + between(r, .01, .05), .05 * g, plate(r, among(r, 2600, 5000), 5, .1)); // porcelain feathers
      yield;
    }
    return o;
  },
  * stroke(sr, i, r) { // one beat of the wings: down, long and dark, then the light way back up
    const o = buf(sr, .5, 2);
    for (const c of o) { breath(c, sr, .004, .3, u => 640 - 360 * u, .8, u => hump(u ** .55), r); breath(c, sr, .3, .17, u => 420 + 420 * u, .9, u => .3 * hump(u), r); }
    strike(o[i & 1], sr, .06, .035, plate(r, among(r, 2600, 4600), 5, .1));
    return o;
  },
  * petal(sr, i, r) {
    const [o] = buf(sr, .5), f = between(r, 1500, 2100);
    breath(o, sr, 0, .3, u => f * (1 + 1.6 * u), 1.3, u => hump(u ** .7), r);
    for (let k = 0; k < 3; k++) strike(o, sr, between(r, .08, .26), .13 * r(), plate(r, among(r, 3600, 6000), 4, .08, .3));
    return [o];
  },
  * heart(sr, i, r) {
    const [o] = buf(sr, 1.3);
    for (const [t, f, g] of [[.005, 41, 1], [.34, 54, .62]]) {
      glide(o, sr, t, .7, u => f * (1 + .75 * Math.exp(-14 * u)), u => g * (1 - Math.exp(-u * 55)) * Math.exp(-7 * u));
      glide(o, sr, t, .4, u => 2.7 * f * (1 + .5 * Math.exp(-14 * u)), u => .22 * g * (1 - Math.exp(-u * 40)) * Math.exp(-8 * u));
      hiss(o, sr, t, .35 * g, 40, 190, .16, r);
      glide(o, sr, t, .32, u => 5.4 * f * (1 + .35 * Math.exp(-16 * u)), u => .8 * g * (1 - Math.exp(-u * 45)) * Math.exp(-6 * u)); // what a phone can play of it
      glide(o, sr, t, .24, u => 8.1 * f * (1 + .3 * Math.exp(-16 * u)), u => .45 * g * (1 - Math.exp(-u * 40)) * Math.exp(-7 * u));
      hiss(o, sr, t, .3 * g, 250, 900, .06, r);
    }
    return [o];
  },
  * swell(sr, i, r) {
    const o = buf(sr, 6, 2), env = u => Math.sin(Math.PI * u ** 1.25) ** 2;
    for (const c of o) {
      const w = drift(r, 11);
      breath(c, sr, 0, 6, u => 62 + 60 * env(u), 1.3, u => 3 * env(u) * (.6 + .6 * w(u)), r); yield;
      breath(c, sr, .3, 5.4, u => 190 + 170 * env(u), 2.5, u => 1.2 * env(u) * w(u), r);
      yield;
    }
    for (const c of o) for (const [f, g] of [[1, .5], [2.01, .16]]) { glide(c, sr, 0, 6, u => f * (29 + 13 * env(u)), u => g * env(u)); yield; }
    for (let k = 0; k < 9; k++) { const t = between(r, 1, 4.6), f = among(r, 48, 130), p = r(); for (const c of [0, 1]) bubble(o[c], sr, t, .3 * (c ? p : 1 - p), f, .7, .6); }
    return o;
  },
  * breach(sr, i, r) {
    const o = buf(sr, 12, 2);
    for (const c of o) {
      const w = drift(r, 40), v = drift(r, 90);
      glide(c, sr, 0, 6, u => 25 + 36 * Math.exp(-5 * u), u => .6 * (1 - Math.exp(-u * 60)) * Math.exp(-4 * u)); yield;
      glide(c, sr, .02, 4, u => 49 + 58 * Math.exp(-6 * u), u => .5 * (1 - Math.exp(-u * 60)) * Math.exp(-4.5 * u));
      yield;
      breath(c, sr, 0, 7, u => 60 + 150 * Math.exp(-5 * u), .8, u => 3 * (1 - Math.exp(-u * 70)) * Math.exp(-5 * u) * (.7 + .6 * v(u)), r); yield;
      breath(c, sr, .04, 6, u => 330 + 900 * Math.exp(-7 * u), .7, u => 3 * (1 - Math.exp(-u * 400)) * Math.exp(-6 * u) * (.6 + .7 * v(u)), r); yield;
      breath(c, sr, .3, 11.5, u => 420 - 200 * u + 160 * w(u), 1.1, u => 1.1 * Math.min(1, u * 9) * (1 - u) ** 1.7 * (.25 + w(u) ** 2), r); yield; // sheets of lacquer sliding off its back
      breath(c, sr, .5, 9, u => 1700 - 700 * u, .8, u => .16 * Math.min(1, u * 8) * (1 - u) ** 2 * v(u), r); yield;
    }
    for (let k = 0; k < 900; k++) { // it pours in threads and drops
      const u = r() ** 1.5, f = among(r, 75, 720), p = r(), g = .5 * between(r, .15, 1) * (100 / f) ** .5 * (1 - u) ** .8;
      for (const c of [0, 1]) bubble(o[c], sr, .25 + 10.8 * u, g * (c ? p : 1 - p), f, between(r, .06, .36), .8);
      if (k % 15 == 0) yield;
    }
    for (let k = 0; k < 40; k++) { touch(o[k & 1], sr, .2 + 6 * r() ** 1.5, .07 * r(), among(r, 700, 2600), .3, r); if (k % 8 == 0) yield; }
    return o;
  },
  * blow(sr, i, r) {
    const o = buf(sr, 5, 2), both = buf(sr, 5)[0];
    for (const c of [both, ...o]) { // what the two ears share makes a solid centre
      const flutter = drift(r, 170), slow = drift(r, 14), solid = c === both ? 1.3 : 1;
      const env = u => (1 - Math.exp(-u * 95)) * (Math.exp(-u * 9) + .35 * Math.exp(-u * 4)) * (1 - u) * (.55 + .6 * flutter(u) + .2 * slow(u));
      if (c !== both) for (let j = 0; j < c.length; j++) c[j] = both[j];
      for (const [f, q, g] of [[150, 1.6, 1.2], [330, 2.6, 1], [820, 1.8, .7], [2300, .9, .45], [5600, .8, .2]].slice(0, c === both ? 3 : 5)) {
        breath(c, sr, 0, 5, u => f * (.82 + .3 * Math.exp(-6 * u)), q, u => solid * g * env(u), r); yield;
      }
    }
    for (let k = 0; k < 130; k++) { // gold dust coming down
      const u = r(), f = among(r, 2400, 6500), p = r(), g = .035 * r() ** 2 * (1 - u) * Math.min(1, u * 6);
      for (const c of [0, 1]) glide(o[c], sr, .3 + 4.4 * u, .05, x => f * (1 - .02 * x), x => g * (c ? p : 1 - p) * hump(x));
      if (k % 25 == 0) yield;
    }
    return o;
  },
  * moonlock(sr, i, r) {
    const o = buf(sr, 13, 2), f = hz(38), hit = .22;
    for (const [c, side] of o.map((c, k) => [c, k])) {
      breath(c, sr, 0, .3, u => 70 + 90 * u, 1, u => 1.4 * u * u * (1 - u) * 4, r); // the edges grind home
      const m = [[.5, 1, 15], [1, .8, 13], [1.5, .22, 9], [2, .7, 9], [3.01, .5, 6.5], [4.03, .42, 5.4], [5.43, .26, 3.8], [6.06, .24, 3.4], [8.1, .2, 2.7], [9.2, .13, 2], [12.3, .11, 1.5], [16.4, .08, 1], [21, .05, .7], [27, .03, .5]];
      yield* toll(c, sr, hit, 1, soft(m.flatMap(([k, a, t]) => [[f * k * between(r, .999, 1.001), a, t], [f * k + between(r, .25, .7) + side * .1, a * .6, t * .8]]), .006));
      hiss(c, sr, hit, 1.6, 40, 500, .35, r); hiss(c, sr, hit, .25, 500, 5000, .12, r);
      glide(c, sr, hit, 2.5, u => 34 + 30 * Math.exp(-9 * u), u => .9 * (1 - Math.exp(-u * 200)) * Math.exp(-5 * u));
      yield;
    }
    for (let k = 0; k < 26; k++) touch(o[k & 1], sr, hit + .1 + 3 * r() ** 2, .035 * r(), among(r, 800, 3000), .3, r, 1);
    return o;
  },
  * whiteout(sr, i, r) { // every shard heard backwards, drawn into the light; then only air
    const o = buf(sr, 5.6, 2), turn = 1.9;
    for (let k = 0; k < 150; k++) {
      const semi = [0, 7, 12, 16, 19, 24, 26, 31, 36][r() * 9 | 0], f = hz(62 + semi), p = r(), g = between(r, .2, 1) * 2 ** (-semi / 22), m = soft(bowl(r, f, between(r, 1.2, 2.6), .6), .012);
      for (const c of [0, 1]) strike(o[c], sr, turn + 3 * r() ** 2.4, g * (c ? p : 1 - p), m);
      if (k % 3 == 0) yield;
    }
    for (const c of o) {
      breath(c, sr, 0, 5.6, u => 2600 * Math.exp(-3.4 * u), .8, u => 1.6 * (u < .34 ? hump(u / .68) ** 2 : hump(Math.min(1, .5 + (u - .34) * .76)) ** 2), r); yield;
      for (let k = 0, n = Math.round(1.2 * sr); k < n; k++) c[c.length - 1 - k] *= hump(k / n / 2);
    }
    return o.map(c => c.reverse());
  },

  // Instruments of the score
  * por(sr, i, r) { // porcelain bowls under a felt hammer; the second partial is tuned to the twelfth, as in a good marimba
    const f = hz(ZONES.por[i]), t = 5.2 * (300 / f) ** .45, [o] = buf(sr, t * .95);
    strike(o, sr, .002, 1, soft([...bowl(r, f, t, 1.3, 3.003), [f * 5.43, .08, t * .2], [f * 8.9, .05, t * .12], [f * 13.2, .035, t * .06]], .0008 + .15 / f));
    hiss(o, sr, .001, .09, 400, 6000, .012, r);
    return [o];
  },
  * gold(sr, i, r) { // a thin gold wire plucked near a fifth of its length, two strings to a note
    const f = hz(ZONES.gold[i]), t = 5 * (200 / f) ** .4, o = buf(sr, t * .9, 2);
    for (const c of o) for (const [cents, g] of [[-.6, 1], [2.1, .45]]) {
      const m = [];
      for (let n = 1; n < 26 && n * f < 11000; n++)
        m.push([f * 2 ** (cents * between(r, .7, 1.3) / 1200) * n * Math.sqrt(1 + .00012 * n * n), g * Math.sin(Math.PI * n * .21) / n ** 1.15 / Math.sqrt(1 + (n * f / 4200) ** 2), t / (1 + .16 * n + (n * f / 3500) ** 1.5)]);
      yield* toll(c, sr, .001, 1, soft(m, .0009), 12);
    }
    for (const c of o) hiss(c, sr, 0, .05, 400, 3000, .012, r);
    return o;
  },
  * bow(sr, i, r) { // wet finger on a rim: almost a sine, a friction breath around it
    const f = hz(ZONES.bow[i]), mag = new Float32Array(1 << 17), w = sr / 2 / mag.length;
    [[1, 1, 3], [2, .13, 4], [3, .075, 5], [4, .022, 6], [5, .016, 7], [7, .006, 8]].forEach(([k, a, c]) => k * f < 7000 && partial(mag, w, k * f, a, c));
    [[1, .07], [2, .035], [3, .02]].forEach(([k, a]) => partial(mag, w, k * f, a, 90));
    yield;
    return yield* loop(mag, r);
  },
  * choir(sr, i, r) { // a breath-like vowel between 'oh' and 'oo', many throats
    const f = hz(ZONES.choir[i]), mag = new Float32Array(1 << 16).fill(.012), w = sr / 2 / mag.length;
    for (const [c, b, a] of [[400, 80, 1], [760, 110, .5], [2500, 260, .06], [3300, 300, .035]]) { for (let k = 0; k < mag.length; k++) mag[k] += a / (1 + ((k * w - c) / b) ** 2); yield; }
    const voice = []; for (let n = 1; n * f < 5000; n++) voice.push([n, mag[Math.round(n * f / w)] / n ** .55]);
    for (let k = 0; k < mag.length; k++) mag[k] *= .0008 * Math.min(1, k * w / 300) * (k * w > 1800 ? 2.5 : 1); // breath
    yield;
    for (const [n, a] of voice) partial(mag, w, n * f, a, 22 + n * 1.5);
    return yield* loop(mag, r);
  },
  * bell(sr, i, r) { // a deep temple bell struck by a hanging log: slow beats, almost no attack
    const f = hz(ZONES.bell[i]), o = buf(sr, 13, 2);
    const m = [[.5, .5, 17], [1, 1, 13], [1.51, .1, 6], [2, .5, 7.5], [2.74, .18, 3.8], [3.01, .3, 4.4], [4.02, .2, 3], [5.12, .1, 2], [6.05, .08, 1.5], [7.9, .05, 1], [9.7, .03, .6]];
    for (const [c, side] of o.map((c, k) => [c, k])) {
      yield* toll(c, sr, .002, 1, soft(m.flatMap(([k, a, t]) => [[f * k, a, t], [f * k * 1.002 + .32 + side * .07, a * .6, t * .85]]), .007));
      hiss(c, sr, .001, .3, 50, 420, .08, r);
    }
    return o;
  },

  // Loops
  * moon(sr, i, r) { // the moon as one bowl: the harmonic series on a low D, without the partials that would sour it
    const f = hz(ZONES.moon[i]), mag = new Float32Array(1 << 17), w = sr / 2 / mag.length;
    for (const [n, a] of [[1, .5], [2, 1], [3, .55], [4, .9], [5, .32], [6, .6], [8, .75], [9, .36], [10, .5], [12, .55], [15, .2], [16, .6], [18, .36], [20, .4], [24, .36], [30, .15], [32, .28], [36, .2], [40, .22], [48, .16], [64, .12], [80, .08], [96, .06], [128, .04], [160, .025]])
      partial(mag, w, n * f, a, 2.2);
    return yield* loop(mag, r);
  },
  * whale(sr, i, r) {
    const f = hz(ZONES.whale[i]), mag = new Float32Array(1 << 15), w = sr / 2 / mag.length;
    for (let n = 1; n < 30; n++) partial(mag, w, n * f, n ** -.8, 7);
    return yield* loop(mag, r);
  },
  * air(sr, i, r) { // pink noise
    const mag = new Float32Array(1 << 17), w = sr / 2 / mag.length;
    for (let k = 1; k < mag.length; k++) mag[k] = 1 / Math.sqrt(k * w + 20);
    yield;
    return yield* loop(mag, r);
  },
  * flow(sr, i, r) { // gold running: a dense rain of tiny sines, folded onto itself so that it never ends
    const n = Math.round(8 * sr), o = buf(sr, 8.1, 2);
    for (let k = 0; k < 1500; k++) {
      const f = among(r, 2100, 7600), p = r(), g = r() ** 2.5 * (2100 / f) ** .4, t = 8 * r(), len = between(r, .01, .06);
      for (const c of [0, 1]) glide(o[c], sr, t, len, x => f * (1 + .05 * x), x => g * (c ? p : 1 - p) * hump(x));
      if (k % 20 == 0) yield;
    }
    return o.map(c => { for (let k = n; k < c.length; k++) c[k - n] += c[k]; return c.slice(0, n); });
  },

  // Rooms
  * dry(sr, i, r) {
    return yield* room(sr, .8, .006, .004, [[125, .55, .8], [250, .5, 1], [500, .45, 1], [1000, .4, .9], [2000, .34, .7], [4000, .26, .5], [8000, .16, .3]], 9, r);
  },
  * hall(sr, i, r) {
    return yield* room(sr, 5.4, .03, .05, [[63, 6, .7], [125, 6.6, .9], [250, 6.4, 1], [500, 5.8, .9], [1000, 4.9, .7], [2000, 3.8, .5], [4000, 2.5, .33], [8000, 1.4, .16]], 14, r);
  },
};

/** [name, variants, rate divider], in the order the story needs them. */
export const ORDER = [
  ['tick', 6, 1], ['stone', 3, 1], ['crack', 4, 1], ['dry', 1, 1], ['slab', 2, 1], ['clink', 15, 1], ['spill', 9, 1], ['knock', 4, 1], ['hall', 1, 1], ['air', 1, 1], ['ring', 2, 1],
  ['plop', 5, 2], ['glug', 3, 2], ['por', 7, 1], ['bell', 1, 2], ['bow', 4, 2], ['lock', 6, 1], ['cloud', 9, 1], ['seam', 4, 1], ['drip', 4, 1], ['flow', 1, 1],
  ['wing', 4, 1], ['stroke', 3, 1], ['heart', 1, 2], ['petal', 4, 1], ['gold', 7, 1], ['choir', 5, 2], ['swell', 2, 2], ['breach', 1, 2], ['blow', 2, 2], ['whale', 1, 2],
  ['moon', 1, 2], ['moonlock', 2, 2], ['whiteout', 1, 2],
];

/** Yields nothing when it only wants to breathe, or { name, i, count, rate, ch } when a buffer is done. */
export function* build(sr, order = ORDER) {
  for (const [name, count, div] of order)
    for (let i = 0; i < count; i++) {
      const ch = yield* recipes[name](sr / div, i, rng(name.length * 7919 + name.charCodeAt(0) * 131 + name.charCodeAt(1) + i * 65537));
      yield;
      yield { name, i, count, rate: sr / div, ch: finish(ch, LOOPS.has(name)) };
    }
}

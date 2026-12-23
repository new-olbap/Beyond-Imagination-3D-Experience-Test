// How each event is played: which buffers, how its size bends them, what it asks of the harmony.
// uses: buffers needed · reach: metres within which it is close · wet: send to the room · world: follows slow motion ·
// hrtf: worth a binaural channel · crowd: what it melts into when there are too many.
import { between, glide, hiss, plate, strike } from './dsp.js';

const R = Math.random;
const near1 = (a = .05) => 1 + a * (2 * R() - 1);
const lower = (s, octaves) => 2 ** ((.5 - s.size) * octaves) * near1(); // the larger, the lower
const dense = n => n < 9 ? 0 : n < 30 ? 1 : 2;
const third = i => i + 3 * (R() * 3 | 0); // clouds come in three densities, three takes each

export const SHOTS = {
  stone: { uses: ['stone'], gain: .17, reach: 2, wet: .12, fire: s => s.add('stone', { rate: lower(s, 1.4) }) },
  tick: { uses: ['tick'], gain: .36, reach: 1.5, wet: .3, world: true, fire: s => s.add('tick', { rate: lower(s, 1.2) }) },
  crack: { uses: ['crack'], gain: 1, reach: 6, wet: .3, world: true, fire: s => s.add('crack', { rate: lower(s, 1) }) },
  shatter: {
    uses: ['slab', 'spill', 'clink'], gain: 1.3, reach: 14, wet: .4, world: true,
    fire(s, e) {
      s.add('slab', { rate: lower(s, .8) });
      const drops = Array.from({ length: 330 }, (_, i) => {
        const burst = i < 190, t = burst ? -.13 * Math.log(1 - R() * .98) : .42 + 1.9 * R() ** 1.7; // thrown at once, then landing and bouncing
        return { t, size: .08 + .8 * R() ** 2.2, gain: s.gain * (burst ? .9 : .6) * (.25 + .75 * R() ** 2) * (1 - t / 3.2), pan: (2 * R() - 1) * Math.min(1, .35 + t), pos: s.pos && s.pos.map(x => x + (2 * R() - 1) * (.3 + 1.5 * t)) };
      }).sort((a, b) => a.t - b.t);
      e.rain.push({ t: 0, drops });
    },
  },
  shard: { uses: ['clink', 'spill'], crowd: 'spill', gain: .22, reach: 3, wet: .32, world: true, fire: s => clink(s) },
  clink: { uses: ['clink', 'spill'], crowd: 'spill', gain: .32, reach: 2, wet: .3, world: true, fire: s => clink(s) },
  spill: { uses: ['spill'], gain: .3, reach: 3, wet: .4, world: true, fire: s => s.add('spill', { i: third(dense(s.count)), rate: lower(s, 1) }) },
  lock: {
    uses: ['lock', 'cloud'], crowd: 'cloud', gain: .13, reach: 3, wet: .5,
    fire: (s, e) => s.tone('lock', e.score.near(98 - 36 * s.size), { gain: .7 + .6 * s.size }),
  },
  cloud: { // only the root and fifths of the chord: the thirds belong to those that sound alone
    uses: ['cloud'], gain: .13, reach: 3, wet: .6,
    fire: (s, e) => s.add('cloud', { i: third(dense(s.count)), rate: 2 ** ((e.score.root(82 - 20 * s.size) - 74) / 12) }),
  },
  seam: { uses: ['seam'], gain: .09, reach: 1.5, wet: .35, fire: s => s.add('seam', { rate: lower(s, .6) }) },
  plop: { uses: ['plop', 'glug'], crowd: 'glug', gain: .21, reach: 4, wet: .35, world: true, fire: s => s.add('plop', { rate: lower(s, 2) }) },
  glug: { uses: ['glug'], gain: .22, reach: 4, wet: .4, world: true, fire: s => s.add('glug', { rate: lower(s, 1.6) }) },
  drip: { uses: ['drip'], gain: .15, reach: 1.5, wet: .4, fire: (s, e) => s.tone('drip', e.score.near(93 - 14 * s.size)) },
  knock: { // polite: twice, then once more in case it was not heard
    uses: ['knock', 'glug'], gain: .25, reach: 3, wet: .45, hrtf: true, dark: 2600,
    fire(s) {
      [[0, 1, 1], [.33, .8, 1.015], [1.23, .55, .95]].forEach(([at, gain, rate]) => s.add('knock', { at, gain, rate: rate * lower(s, .8) }));
      s.add('glug', { at: 2, gain: .05, rate: .4 }); // whatever it is, it is standing in something thick
    },
  },
  ring: { uses: ['ring'], gain: .11, reach: 2, wet: .45, hrtf: true, fire: (s, e) => s.tone('ring', e.score.near(92 - 16 * s.size)) },
  chirp: { uses: [], gain: .09, reach: 5, wet: .35, hrtf: true, fire: (s, e) => s.count ? s.add(whistle(e.ctx)) : s.add(twitter(e.ctx), { rate: lower(s, .7) }) },
  wing: { uses: ['wing'], gain: .13, reach: 2.5, wet: .2, world: true, hrtf: true, dark: 5200, fire: s => s.add('wing', { rate: lower(s, 1) }) },
  stroke: { uses: ['stroke'], gain: .5, reach: 2.5, wet: .2, world: true, hrtf: true, dark: 5200, fire: (s, e) => s.add('stroke', { rate: lower(s, 1) }).connect(e.urn) },
  mouth: { // the rim of the vessel goes by. In (size 1): the music stays outside and the vessel says its two notes. Out (size 0): everybody, on the beat
    uses: ['stroke', 'por'], gain: .35, reach: 8, wet: .6,
    fire(s, e) {
      const into = s.size > .5; s.add('stroke', { rate: into ? .35 : .8 }).connect(e.urn);
      if (into) { e.duck(s.t, .06, .1, 9, .3); s.tone('por', 50, { at: .05, gain: .8 }); s.tone('por', 57, { at: .22, gain: .6 }); } else { e.duck(s.t, 1, .01, 0, .04); e.score.down(4); }
    },
  },
  hush: { uses: [], gain: 0, reach: 1, wet: 0, fire: (s, e) => e.duck(s.t, 0, .15, 8 * s.size, .3) }, // the music holds its breath, eight seconds at most
  under: { uses: [], gain: 0, reach: 1, wet: 0, fire(s, e) { SHOTS.hush.fire(s, e); e.fx.frequency.setTargetAtTime(320, s.t, .09); e.fx.frequency.setTargetAtTime(20700, s.t + 8 * s.size, .3); } }, // … and the ear goes under water until something breaks the surface
  bloom: {
    uses: ['petal', 'lock', 'cloud'], crowd: 'cloud', gain: .06, reach: 2, wet: .7,
    fire(s, e) { s.add('petal', { rate: lower(s, .8) }); if (R() < .6) s.tone('lock', e.score.near(104 - 14 * s.size), { at: .12, gain: .3 }); },
  },
  heart: { uses: ['heart'], gain: .8, reach: 20, wet: .25, dark: 1600, fire: s => s.add('heart', { rate: lower(s, .8) }) },
  swell: { uses: ['swell'], gain: .33, reach: 60, wet: .3, world: true, dark: 1800, fire: s => s.add('swell', { rate: lower(s, .8) }) },
  breach: {
    uses: ['breach', 'slab', 'spill'], gain: 1.7, reach: 120, wet: .4, world: true, dark: 7000,
    fire(s, e) {
      s.add('breach', { rate: lower(s, .5) }); s.add('slab', { rate: .55, gain: .6 }); s.add('spill', { i: 8, rate: .45, gain: .5, at: .1 });
      e.duck(s.t, .85, .01, .6, 1.5); e.fx.frequency.cancelScheduledValues(s.t); e.fx.frequency.setTargetAtTime(20700, s.t, .01);
    },
  },
  blow: { uses: ['blow'], gain: .43, reach: 70, wet: .5, world: true, dark: 9000, fire: s => s.add('blow', { rate: lower(s, .8) }) },
  song: { uses: ['whale'], gain: .22, reach: 120, wet: 1, hrtf: true, dark: 5000, fire: sing },
  moonlock: { uses: ['moonlock'], gain: .8, reach: 400, wet: .45, fire: (s, e) => s.tone('moonlock', e.score.root(45 - 14 * s.size)) },
  resonance: {
    uses: ['moon', 'moonlock', 'lock', 'cloud'], gain: 1, reach: 600, wet: .5,
    fire(s, e) {
      const { ctx } = e, t = s.t, T = 17, end = t + T;
      const src = new AudioBufferSourceNode(ctx, { buffer: e.bank.moon[0], loop: true });
      const open = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 90, Q: -3 }), amp = new GainNode(ctx, { gain: 0 });
      src.connect(open).connect(amp).connect(s.in);
      open.frequency.setValueAtTime(90, t); open.frequency.exponentialRampToValueAtTime(11000, t + 5.4); // the series lights up partial by partial, and closes again
      open.frequency.setTargetAtTime(140, t + 7, 3.2);
      amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(.25, t + 2.4); amp.gain.linearRampToValueAtTime(1, t + 5.4); amp.gain.setTargetAtTime(0, t + 7, 2.6);
      src.start(t); src.stop(end); s.until = end; s.src.push({ node: src, speed: 1 });
      s.tone('moonlock', 38, { gain: .4 });
      for (let k = 0; k < 60; k++) e.play('lock', { delay: 5.4 * (k / 60) ** .8, size: 1 - k / 62, gain: .25 + k / 90, pan: 2 * R() - 1, pos: s.pos });
      e.duck(t, .25, 2, 9, 5);
    },
  },
  whiteout: {
    uses: ['whiteout'], gain: .34, reach: 1e4, wet: .3, dark: 9000,
    fire(s, e) {
      s.add('whiteout', { rate: 2 }); e.duck(s.t, 0, 1.5, .1, .4); // loudest with the white, and gone before the last tune begins
      for (const o of [...e.strips, ...e.heads]) if (o !== s && o.until > s.t) { o.pos = null; o.fade(s.t + .4, .9); } // whatever still rings goes with it
    },
  },
};

function clink(s) {
  const k = s.size < .3 ? 0 : s.size < .65 ? 1 : 2; // small, middle, large
  s.add('clink', { i: k + 3 * (R() * 5 | 0), rate: 2 ** (([.17, .48, .8][k] - s.size) * 1.8) * near1(.08) });
}

/** A barn swallow: a hurried string of sweeps between 2 and 7 kHz, sometimes ending in a dry rattle. Never the same. */
function twitter(ctx) {
  const sr = ctx.sampleRate, o = new Float32Array(sr * 1.5);
  let t = .005, pitch = between(R, 3300, 4300);
  const shapes = [u => u, u => 1 - u, u => Math.sin(Math.PI * u), u => 1 - Math.sin(Math.PI * u), u => .5 + .5 * Math.sin(u * 19)];
  for (let n = 4 + R() * 6 | 0; n > 0 && t < 1; n--) {
    const len = between(R, .035, .1), f = pitch * between(R, .8, 1.25), span = f * between(R, .15, .6), shape = shapes[R() * 5 | 0], g = between(R, .5, 1);
    const freq = u => f - span / 2 + span * shape(u), amp = u => g * Math.sin(Math.PI * u ** .7) ** 1.5;
    glide(o, sr, t, len, freq, amp); glide(o, sr, t, len, u => 2 * freq(u), u => .13 * amp(u));
    t += len + between(R, .012, .06);
    pitch = Math.min(5200, Math.max(2700, pitch * between(R, .86, 1.17)));
  }
  if (R() < .4) for (let k = 0, n = 9 + R() * 8 | 0; k < n && t < 1.4; k++, t += .027) {
    strike(o, sr, t, .5 * Math.sin(Math.PI * (k + 1) / (n + 1)), plate(R, 2900 - 40 * k, 5, .02, .2)); hiss(o, sr, t, .2, 2500, 8000, .005, R);
  }
  const b = ctx.createBuffer(1, o.length, sr);
  b.copyToChannel(o, 0);
  return b;
}

/** The first three notes of the theme, A E D, as a swallow says them. */
function whistle(ctx) {
  const sr = ctx.sampleRate, o = new Float32Array(sr * 1.1), b = ctx.createBuffer(1, o.length, sr);
  for (const [t, d, f] of [[.005, .3, 1760], [.345, .13, 2637], [.485, .36, 2349]]) {
    const p = u => f * (1 + .06 * Math.exp(-u * 12) + .006 * Math.sin(u * d * 190)), a = u => .5 * Math.sin(Math.PI * u ** .55) ** 1.4;
    glide(o, sr, t, d, p, a); glide(o, sr, t, d, u => 2 * p(u), u => .13 * a(u));
  }
  b.copyToChannel(o, 0); return b;
}

/** A humpback phrase: moan, cry, answer. It glides between notes of the present harmony, through a throat of slow resonances. */
function sing(s, e) {
  const { ctx, score } = e, t = s.t, low = 62 - 14 * s.size, n = m => score.near(m);
  const a = n(low + 5), b = n(low - 2), c = n(low + 17), d = n(low + 12), g = n(low - 9);
  // [seconds, pitch, level]: time to get there, eased
  const line = [[0, a, 0], [.5, a + .3, .8], [1.6, b, .9], [.6, b - .4, 0], [.35, b, 0], [.3, b, .5], [.8, c, 1.1], [between(R, .5, 1), c - .2, 1], [.45, d, .6], [.4, d - 2, 0], [.6, g + 3, 0], [.4, g + 2, .55], [between(R, 1, 1.7), g, .7], [.9, g - 1, 0]];
  const T = line.reduce((x, p) => x + p[0], 0), N = Math.round(T * 160), pitch = new Float32Array(N), level = new Float32Array(N), sub = new Float32Array(N);
  for (let i = 0, k = 1, from = 0; i < N; i++) {
    const at = i / N * T;
    while (at > from + line[k][0] && k < line.length - 1) from += line[k++][0];
    const u = (at - from) / line[k][0], x = u * u * (3 - 2 * u), [, p0, l0] = line[k - 1], [, p1, l1] = line[k];
    const p = p0 + (p1 - p0) * x + .22 * Math.sin(at * 27) * (k === 7) + .05 * Math.sin(at * 9.7) + .04 * Math.sin(at * 23);
    pitch[i] = 2 ** ((p - 45) / 12); sub[i] = pitch[i] / 2;
    level[i] = (l0 + (l1 - l0) * x) * (k > 10 ? .72 + .28 * Math.sin(at * 6.283 * 21) : 1); // the last word is a growl
  }
  const amp = new GainNode(ctx, { gain: 0 });
  amp.gain.setValueCurveAtTime(level, t, T);
  for (const [curve, gain] of [[pitch, 1], [sub, .35]]) {
    const src = new AudioBufferSourceNode(ctx, { buffer: e.bank.whale[0], loop: true });
    src.playbackRate.setValueCurveAtTime(curve, t, T);
    src.connect(new GainNode(ctx, { gain })).connect(amp);
    src.start(t, R() * 2); src.stop(t + T); s.src.push({ node: src, speed: 1 });
  }
  for (const [f, Q, gain] of [[210, 2.5, 1.2], [430, 5, 1], [880, 6, .55], [1650, 5, .25], [90, 1, .5]]) {
    const throat = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: f, Q });
    for (let k = 1; k <= 4; k++) throat.frequency.linearRampToValueAtTime(f * between(R, .78, 1.25), t + T * k / 4);
    amp.connect(throat).connect(new GainNode(ctx, { gain })).connect(s.in);
  }
  s.until = t + T;
}

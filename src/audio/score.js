// The music. One idea: three fixed notes, A E D, around which everything else moves. The fourth note of the theme tells
// night (F) from day (F#), and its last note stays missing until the page is whole.
import { LOOPS, ZONES, hz, zone } from './bank.js';

const R = Math.random;
const notes = s => s.trim().split(/\s+/).map(n => 'C D EF G A B'.indexOf(n[0]) + (n[1] === '#') - (n[1] === 'b') + 12 * (+n.at(-1) + 1));
/** 'bass notes | pad notes | more notes that belong' */
const chord = s => { const [low, high, more = []] = s.split('|').map(notes); return { low, high, pcs: new Set([...low, ...high, ...more].map(n => n % 12)) }; };

// Bars of three slow beats: note:beat
const THEME = ['A4:0 E5:1.5 D5:2', 'F#5:0', 'C#5:0 D5:1.5 A4:2', 'B4:0', 'A4:0 E5:1.5 D5:2', 'A5:0', 'G#5:0 F#5:1 E5:2', 'C#5:0']
  .map(bar => bar.split(' ').map(n => n.split(':')).map(([p, b]) => [notes(p)[0], +b]));
const SONG = THEME.flatMap((bar, i) => bar.map(([m, b]) => [m, i * 3 + b])).map(([m, b], i, all) => [m, b, (all[i + 1]?.[1] ?? 24) - b]);

const DAY = [ // the theme's own harmony, a chord to a bar
  'D2 A2 | F#3 A3 E4', 'B1 F#2 | D3 A3 C#4 F#4', 'G1 D2 | D3 B3 F#4', 'E2 B2 | D3 G3 F#4',
  'B1 F#2 | D3 A3 E4', 'F#1 C#2 | E3 A3 C#4', 'D2 A2 | E3 G#3 B3 E4', 'G1 D2 | D3 B3 F#4'].map(chord);
const NIGHT = ['D2 A2 | D4 E4 A4 | F4', 'Bb1 F2 | D4 E4 A4', 'G1 D2 | Bb3 D4 E4 A4', 'F1 C2 | C4 E4 A4 | D4'].map(chord);
const DEEP = ['D2 A2 | A4 D5', 'Eb2 Bb2 | A4 D5', 'C2 G2 | A4 D5', 'F1 C2 | A4 D5', 'Ab1 Ab2 | A4 D5'].map(chord);
const STARS = [ // A and D stand still in all eight; a line falls through them, C# C B Bb A, and climbs back
  'D2 A2 | D3 F#3 C#4 E4 A4', 'Bb1 F2 | D3 A3 C4 E4 A4', 'G1 D2 | D3 A3 B3 F#4 A4', 'Eb2 Bb2 | D3 G3 Bb3 F4 A4 | C4',
  'F#1 C#2 | D3 A3 C#4 E4 A4', 'B1 F#2 | D3 A3 E4 F#4 A4', 'C2 G2 | D3 F#3 B3 E4 A4', 'A1 E2 | D3 A3 B3 E4 A4'].map(chord);
const WHOLE = chord('D2 A2 | D3 F#3 A3 E4 A4');

const JUST = [0, 12, 4, 16, -14, -2, -10, 2, 14, -16, 18, -12]; // cents that make each interval over the root beat-free
const LEVEL = { por: .15, gold: .15, bow: .042, choir: .05, bell: .12 };
const BEAT = [1.2, 1.3, .94, 1.2, 1.25, .98, .8, 1.35]; // by act

export class Score {
  act = 0; n = 0; bar = 0; next = 0; chord = NIGHT[0]; held = new Map(); verse = -1; rested = 9; hush = 0; giant = false; // hush: bars of silence left

  constructor(e) {
    this.e = e;
    this.seats = [-.7, -.35, 0, .35, .7].map(pan => e.bus(new StereoPannerNode(e.ctx, { pan }), .55)); // left to right, low to high
  }

  /** Pure intonation over the root of the present chord. */
  tune(midi) { return midi + JUST[(((midi - this.chord.low[0]) % 12) + 12) % 12] / 100; }

  root(midi) { return midi - ((midi - this.chord.low[0] + 6) % 12 + 12) % 12 + 6; }

  /** A note of the present harmony around `midi`, never the same twice in a row. */
  near(midi) {
    let best, score = 1e9;
    for (let m = Math.round(midi) - 6; m <= midi + 6; m++) {
      const s = Math.abs(m - midi) + 6 * R() + 6 * (m === this.last);
      if (this.chord.pcs.has(m % 12) && s < score) { best = m; score = s; }
    }
    return this.tune(this.last = best);
  }

  /** Bends a note of the theme to the chord under it: F# becomes F where the night comes back. */
  fit(midi) { const { pcs } = this.chord; return !pcs.has(midi % 12) && pcs.has((midi - 1) % 12) ? midi - 1 : midi; }

  /** The orchestra comes in now, not at the next bar line; the theme from its bar `verse`. */
  down(verse = 0) { this.n = 0; this.next = this.e.ctx.currentTime + .01; this.hush = 0; this.rested = 9; this.verse = verse - 1; if (this.act === 4) this.bar = 3; }

  cue(name) {
    if (name === 'seam' && this.e.state.act === 6) { this.act = 6; this.down(4); } // the bar line that turns the page may still be to come
    if (this.act === 6 && !this.hush && (name === 'ring' || name === 'resonance')) { this.chord = WHOLE; this.hush = 6; for (const [inst, m, vel] of [['por', 74, .9], ['por', 86, .4], ['gold', 50, .5], ['gold', 57, .35], ['bell', 38, .4]]) this.note(inst, m, this.e.ctx.currentTime, vel); }
    if (name === 'breach') this.giant = true;
    if (name === 'resonance' || name === 'whiteout') { this.hush = 6; this.verse = -1; this.chord = WHOLE; this.hold(this.e.ctx.currentTime, name === 'resonance' ? [['bow', WHOLE.high, .5]] : [], 3, 5); }
  }

  note(inst, midi, t, vel, sing = 0) {
    const { ctx, bank } = this.e, { i, rate } = zone(inst, this.tune(midi)), loop = LOOPS.has(inst);
    t = Math.max(ctx.currentTime, t + .012 * R()); vel *= .88 + .24 * R();
    const src = new AudioBufferSourceNode(ctx, { buffer: bank[inst][i], playbackRate: rate, loop }), amp = new GainNode(ctx, { gain: loop ? 0 : vel * LEVEL[inst] });
    // softly struck is also duller
    (loop ? src : src.connect(new BiquadFilterNode(ctx, { type: 'lowpass', Q: -3, frequency: hz(midi) * (2 + 6 * vel) + 900 + 6000 * vel }))).connect(amp);
    amp.connect(this.seats[Math.max(0, Math.min(4, Math.round(2 + (midi - 66) / 18 + 1.4 * (R() - .5))))]);
    src.start(t, loop ? R() * src.buffer.duration : 0);
    if (loop && sing) { amp.gain.setTargetAtTime(vel * LEVEL[inst], t, .11); amp.gain.setTargetAtTime(0, t + sing, .22); src.stop(t + sing + 1.4); }
    return { src, amp, i };
  }

  /** Sustains exactly these notes [[instrument, notes, level], …]: common tones sound on, the others cross-fade.
   *  Every voice leans in or out at each change, as in a choir: no note ever turns into a drone. */
  hold(t, parts, rise = 2.5, fall = 3.5) {
    const want = new Map(parts.flatMap(([inst, ms, vel]) => ms.map(m => [inst + m, { inst, m, vel }])));
    for (const [k, h] of this.held) if (!want.has(k)) { h.amp.gain.setTargetAtTime(0, t, fall / 4); h.src.stop(t + fall * 1.4); this.held.delete(k); }
    for (const [k, { inst, m, vel }] of want) {
      let h = this.held.get(k);
      if (!h) this.held.set(k, h = this.note(inst, m, t, vel));
      else h.src.playbackRate.setTargetAtTime(2 ** ((this.tune(m) - ZONES[inst][h.i]) / 12), t, .5);
      h.amp.gain.setTargetAtTime(vel * LEVEL[inst] * (.5 + .7 * R()), t, rise / 3);
    }
  }

  update(now, s) {
    if (this.next < now - .3) this.next = now + .1; // the beginning, or a long pause
    while (this.next < now + .25) {
      const t = this.next, b = this.n++ % 3;
      if (!b) this.open(t, s);
      if (!this.hush) this['act' + this.act]?.(t, b, s, this.len);
      this.next += this.len = BEAT[this.act] * (1 + .025 * Math.sin(this.n * .7)) * (this.act === 5 ? 1 - .12 * s.mend : this.act === 1 && s.lift ? .55 : 1);
    }
  }

  /** A bar line: the only place where acts, verses and most harmonies change. */
  open(t, s) {
    if (s.act !== this.act) { this.act = s.act; this.bar = 0; this.verse = -1; this.rested = 9; this.hush = 0; this.giant = false; if (!s.act || s.act === 6) this.hold(t, []); } else { this.bar++; this.hush = Math.max(0, this.hush - 1); }
    this.len ??= BEAT[this.act];
    if (this.verse >= 0 && ++this.verse >= 8) { this.verse = -1; this.rested = 0; } else if (this.verse < 0) this.rested++;
  }

  walk(list, limit = list.length) { let c; do c = list[R() * limit | 0]; while (c === this.chord); this.chord = c; }

  bell(t, vel, up = 0) { this.note('bell', this.chord.low[0] + up, t, vel); }

  /** The bar of the theme that is due, by several instruments: [name, octaves, velocity, delay]. */
  sing(t, b, parts) {
    for (const [m, at, len] of SONG) if (this.verse >= 0 && Math.floor(at) === this.verse * 3 + b)
      for (const [inst, oct, vel, late = 0] of parts) if (vel > .02) this.note(inst, m + 12 * oct, t + (at % 1 + late) * this.len, vel, len * this.len * .96);
  }

  /** Broken chords from `lo` (0: from the root of the chord) to `hi`; the denser, the more of the weak places are filled. */
  ripple(t, b, inst, lo, hi, density, vel, per = 2) {
    const tones = []; for (let m = lo || this.chord.low[0] + 12; m <= hi; m++) if (this.chord.pcs.has(m % 12)) tones.push(m);
    for (let j = 0; j < per; j++) {
      const weight = b + j ? j ? .75 - .25 * (b === 1) : .4 : 0;
      if (R() > density * 1.6 - weight) continue;
      this.at = b + j ? Math.abs((this.at ?? 0) + (R() < .74 ? 1 : R() < .5 ? 2 : -2)) % tones.length : 0;
      this.note(inst, tones[this.at], t + j / per * this.len, vel * (b + j ? .7 : 1));
    }
  }

  /** The swallow is in pieces and so is its tune: every five bars it starts again, and more of it is found. */
  act1(t, b, { mend, lift }) {
    if (lift) return this.crossing(t, b, lift);
    const bar = this.bar % 5, found = Math.ceil(mend * 7), day = mend > .93;
    if (!b && !bar) {
      if (day) this.chord = WHOLE; else if (this.bar) this.walk(NIGHT); else this.chord = NIGHT[0];
      this.hold(t, [['bow', this.chord.high, .15 + .35 * mend]], 5, 6);
      this.bell(t, .3 + .2 * mend);
    }
    if (bar < 3 && found > [0, 3, 4][bar]) {
      for (const [m, at] of SONG.slice(0, found)) if (Math.floor(at) === bar * 3 + b) this.note('por', m - (!day && (m % 12 === 6 || m % 12 === 1)), t + at % 1 * this.len, .5);
    } else if (R() < .36) {
      const m = Math.round(this.near(80 + 10 * R()));
      this.note('por', m, t + (R() < .3 ? .5 : 0) * this.len, .16 + .25 * R());
      if (R() < .35) this.note('por', m - 12, t + 1.5 * this.len, .12);
    }
  }

  /** Over the sea: the tune it was given back, fuller from bar to bar; beyond the wreck, everybody (k > 1). */
  crossing(t, b, k) {
    const all = k > 1, u = Math.min(1, k);
    if (!b) {
      if (this.verse < 0) this.verse = 0;
      this.chord = DAY[this.verse]; const { high } = this.chord;
      this.hold(t, [['bow', high, .15 + .65 * u], ['choir', u > .3 ? high.slice(0, 3) : [], .9 * u]], .8, 1.2); this.bell(t, .15 + .75 * u);
    }
    this.ripple(t, b, 'gold', 0, 86, .5 + .5 * u, .12 + .5 * u, u > .5 ? 4 : 2);
    this.sing(t, b, all ? [['por', 0, 1], ['por', 1, .5], ['bow', 1, 1], ['choir', 0, 1.3], ['gold', 0, .8]] : [['por', 0, .4 + .5 * u], ['gold', 0, .5 * u], ['bow', 0, 1.3 * u], ['por', 1, .5 * u]]);
  }

  act2(t, b, { mend }) {
    if (!b) {
      if (this.verse < 0 && mend > .25 && this.rested > 4) this.verse = 0;
      if (this.verse >= 0) this.chord = DAY[this.verse]; else if (this.bar % 2 === 0) this.walk(DAY);
      this.hold(t, [['bow', this.chord.high, .2 + .25 * mend], ['choir', mend > .4 ? this.chord.high.slice(0, 3) : [], .5 * mend]]);
      if (this.verse === 0 || this.bar % 4 === 0) this.bell(t, .35 + .25 * mend);
    }
    this.ripple(t, b, 'gold', 0, 78, .25 + .75 * mend, .3 + .25 * mend);
    if (mend > .55) this.ripple(t, b, 'por', 74, 93, mend - .4, .16, 4);
    this.sing(t, b, [['por', 0, .55 + .2 * mend], ['gold', 0, .3], ['bow', 0, mend > .5 ? .7 * mend : 0], ['por', 1, mend > .8 ? .22 : 0]]);
  }

  /** Below: bare fifths moving under two notes that do not. Then the creature is there, and the small tune was its own. */
  act3(t, b, { mend, tension }) {
    if (!b) {
      if (mend > .6) this.giant = true;
      if (this.giant && this.verse < 0 && this.rested > 4) this.verse = 0;
      if (this.verse >= 0) this.chord = DAY[this.verse]; else if (this.giant) { if (this.bar % 2 === 0) this.walk(DAY); } else if (this.bar % 2 === 0) this.walk(DEEP, tension > .6 ? 5 : 4);
      const { low, high } = this.chord, big = this.verse >= 0 ? 1 : .55;
      this.hold(t, this.giant ? [['choir', [...low.map(m => m + 12), ...high], 1.1 * big], ['bow', high, .8 * big]] : [['bow', low.map(m => m + 12), .5], ['choir', low.map(m => m + 12), .3 + .3 * tension], ['bow', high.map(m => m + 12), .12 + .15 * tension]], 2, 3);
      if (this.giant || this.bar % 2 === 0) { this.bell(t, this.verse >= 0 ? 1.7 : 1.1); if (this.giant) this.bell(t + .02, 1.1 * big, 12); }
    }
    if (this.giant) {
      this.sing(t, b, [['choir', 0, 2], ['choir', -1, 1.6], ['bow', 0, 1.8], ['bow', 1, .9], ['por', 1, .75], ['por', 0, 1.1], ['gold', 0, 1], ['bell', -1, b ? 0 : .7]]);
      this.ripple(t, b, 'gold', 0, 81, .9, .6);
    } else if (R() < .3 + .4 * tension) this.note('gold', this.chord.low[R() * 2 | 0] + 12 * (R() < .3), t + (R() < .5 ? .5 : 0) * this.len, .3 + .3 * tension);
  }

  /** Flight: the fixed stars. */
  act4(t, b, { mend }) { // out of the sea (giant) all three voices at once
    if (!b && this.bar % 2 === 0) {
      const k = STARS.indexOf(this.chord);
      this.chord = STARS[k < 0 ? 0 : k === 7 && R() < .4 ? 4 : (k + 1) % 8];
      this.hold(t, [['bow', this.chord.high, .5], ['choir', this.chord.high.slice(0, 4), .55], ['bow', this.chord.low, .3]], 4, 5);
      this.bell(t, .4);
    }
    // the theme at half speed, its first phrase only, passed from one voice to another
    const at = this.bar - 4, turn = Math.floor(at / 14), voice = [['bow', 1], ['choir', .9], ['por', .5]][Math.max(0, turn) % 3];
    if (at >= 0 && at % 14 < 8) for (const [m, beat, len] of SONG.slice(0, 8)) if (Math.floor(beat * 2) === at % 14 * 3 + b) for (const [inst, vel] of this.giant ? [['bow', 1.6], ['choir', 2], ['por', .9]] : [voice]) this.note(inst, this.fit(m), t, vel, len * 2 * this.len * .97);
    if (!b) this.stars = [[69, 74, 76], [69, 76, 74], [74, 69, 81], [69, 0, 74], [76, 74, 0], [69, 74, 0]][R() * 6 | 0];
    if (this.stars?.[b]) this.note('gold', this.fit(this.stars[b]), t + (b === 1 ? .5 : 0) * this.len, .2 + .1 * R());
    if (R() < .22) this.note('por', Math.round(this.near(88)), t + .5 * this.len * (R() < .5), .2);
    if (mend > .5 && !b && R() < .5) this.note('por', this.chord.high.at(-1 - (R() * 3 | 0)) + 12, t, .16);
  }

  /** The moon: every bar the same journey, every shard one more reason to join in. */
  act5(t, b, { mend }) {
    const on = x => Math.max(0, Math.min(1, (mend - x) * 6)); // each layer enters at its own moment
    if (!b) {
      if (this.verse < 0) this.verse = 0;
      this.chord = DAY[this.verse];
      const { high } = this.chord;
      this.hold(t, [['bow', high, .3 + .3 * mend], ['choir', on(.3) ? high : [], .25 + .7 * mend * on(.3)], ['bow', on(.6) ? high.slice(-2).map(m => m + 12) : [], .3 * on(.6)]], 1.6, 2.4);
      if (this.verse % (mend > .6 ? 1 : mend > .3 ? 2 : 4) === 0) this.bell(t, .35 + .5 * mend);
    }
    this.sing(t, b, [['por', 0, .4 + .25 * mend], ['bow', 0, on(.4) * .9], ['choir', 0, on(.7) * .9], ['gold', 1, on(.55) * .35], ['por', 1, on(.75) * .3, 1.5], ['bell', -1, b ? 0 : on(.85) * .25]]);
    if (on(.12)) this.ripple(t, b, 'gold', 0, 81, .35 + .65 * mend, .4 * on(.12));
    if (on(.35)) this.ripple(t, b, 'por', 74, 93, .3 + .5 * mend, .2 * on(.35), 3);
    if (on(.65)) this.ripple(t, b, 'gold', 74, 98, mend, .16 * on(.65), 4);
  }

  /** The page: the end of the tune, alone. It stops before its last note and asks for it until a finger gives it: see cue(). */
  act6(t, b) {
    if (b) return this.sing(t, b, [['por', 0, .5]]);
    if (this.verse >= 0) { this.chord = DAY[this.verse]; if (this.verse === 4) this.bell(t, .22, 12); this.sing(t, b, [['por', 0, .5]]); } else if (this.asked = (this.asked ?? 0) + 1, this.asked > 1 && this.asked % 2 === 1) this.note('por', 73, t, .28);
  }

  /** Afterwards, for as long as one stays: the whole tune now and then, and long rests. Break something and it stops short, the night harmonies come back; it starts again once all is mended. */
  act7(t, b, { mend }) {
    const day = mend === 1;
    if (!b) {
      if (!day) { this.verse = -1; this.rested = 6; } else if (this.verse < 0 && this.rested > 7) { this.verse = 0; this.round = (this.round ?? 0) + 1; }
      if (this.verse >= 0) this.chord = DAY[this.verse]; else if (this.bar % 2 === 0) this.walk(day ? DAY : NIGHT);
      this.hold(t, [['bow', this.chord.high, .32], ['choir', this.verse > 3 ? this.chord.high.slice(0, 3) : [], .35]], 4, 5);
      if (!this.verse || this.bar % 4 === 0) this.bell(t, .32);
    }
    this.ripple(t, b, 'gold', 0, 78, this.verse < 0 ? .28 : .5, .3);
    this.sing(t, b, [['por', 0, .5], ['gold', 0, .22], ['por', 1, this.round % 2 ? 0 : .2]]);
    if (this.verse < 0 && R() < .16) this.note('por', Math.round(this.near(85)), t + (R() < .5 ? .5 : 0) * this.len, .2);
  }
}

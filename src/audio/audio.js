import { build, zone } from './bank.js';
import { Beds } from './beds.js';
import { Score } from './score.js';
import { SHOTS } from './shots.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };

// Assemblies send up to 200 events a second. Time is cut in bins: the first events of a bin sound on their own,
// the others melt into one pre-rendered cloud.
const BIN = .06, ALONE = 2;
// Loudness of the two rooms, set by hand: a ConvolverNode would level each piece of a hall cut in four on its own.
const DRY = .025, HALL = .0132;

/** One pooled channel: air → direction → mix and room. Out of the graph, hence free, while it is silent. */
class Strip {
  until = 0; src = []; on = false;

  constructor(e, hrtf) { this.e = e; this.hrtf = hrtf; }

  #make(c) { // at first use: fifty of them would weigh on the very first click
    this.in = new BiquadFilterNode(c, { type: 'lowpass', Q: -3 });
    this.pan = this.hrtf ? new PannerNode(c, { panningModel: 'HRTF', rolloffFactor: 0 }) : new StereoPannerNode(c);
    this.dry = new GainNode(c); this.wet = new GainNode(c);
    this.in.connect(this.pan).connect(this.dry); this.pan.connect(this.wet);
  }

  plug(on) {
    if (on === this.on) return;
    this.on = on;
    if (on) { this.dry.connect(this.e.fx); this.wet.connect(this.e.verb); } else { this.dry.disconnect(); this.wet.disconnect(); }
  }

  open(shot, t, { pos, pan, size, gain, pitch, count }) {
    if (this.until > t) { // stolen while still sounding
      this.fade(t, .004);
      t += .02;
      for (const s of this.src) s.node.stop(t);
    }
    if (!this.in) this.#make(this.e.ctx);
    this.plug(true);
    Object.assign(this, { shot, t, pos: pos && [...pos], side: pan, size, count, gain: gain * shot.gain, pitch, src: [], until: t });
    this.place(t, 0);
    return this;
  }

  fade(t, tau) { for (const { gain } of [this.dry, this.wet]) gain.setTargetAtTime(0, t, tau); }

  /** Distance is compressed as film sound does: a shard at arm's length and a moon a kilometre away share one mix.
   *  What is far loses its highs to the air and leaves the room louder than itself. */
  place(t, glide) {
    const set = (p, v) => glide ? p.setTargetAtTime(v, t, glide) : p.setValueAtTime(v, t);
    const { ear } = this.e, rel = (this.pos ?? ear.pos).map((x, i) => x - ear.pos[i]), d = Math.hypot(...rel);
    const near = (1 + d / this.shot.reach) ** -.6, x = dot(rel, ear.right), y = dot(rel, ear.up), z = -dot(rel, ear.fwd);
    set(this.dry.gain, this.gain * near); set(this.wet.gain, this.gain * this.shot.wet * Math.sqrt(near));
    set(this.in.frequency, Math.min(this.shot.dark ?? 20000, 19000 / (1 + (d / 90) ** .75)));
    if (!this.hrtf) set(this.pan.pan, this.pos ? .85 * x / (d + .1) : this.side);
    else [x, y, z - .05].forEach((v, i) => set(this.pan['position' + 'XYZ'[i]], v / (d + .1)));
  }

  /** Starts a buffer of the bank (or any buffer) on this channel, `at` seconds after the event. */
  add(name, { i, rate = 1, gain = 1, at = 0 } = {}) {
    const { ctx, bank, slow } = this.e, take = name instanceof AudioBuffer ? name : bank[name][i ?? this.e.any(name)];
    const speed = rate * 2 ** (this.pitch / 12), now = speed * (this.shot.world ? slow : 1);
    const node = new AudioBufferSourceNode(ctx, { buffer: take, playbackRate: now });
    (gain === 1 ? node : node.connect(new GainNode(ctx, { gain }))).connect(this.in);
    node.start(this.t + at);
    this.src.push({ node, speed });
    this.until = Math.max(this.until, this.t + at + take.duration / now);
    return node;
  }

  tone(name, midi, o) { this.add(name, { ...zone(name, midi), ...o }); }
}

/** All the sound of the piece. Nothing exists before unlock() unless a context is given. */
export class AudioEngine {
  state = { act: 0, mend: 0, tension: 0, flow: 0, speed: 0, sea: 0, moon: 0, timeScale: 1, night: 0, inside: 0, lift: 0 };
  ear = { pos: [0, 0, 0], fwd: [0, 0, -1], up: [0, 1, 0], right: [1, 0, 0] };
  bank = {}; slow = 1; rain = [];
  #muted = false; #late = []; #bins = new Map(); #last = {}; #ready; #tock = 0;

  constructor(ctx = null) { if (ctx) this.#open(ctx); }

  async unlock() {
    try {
      if (!this.ctx) {
        this.#session(); // an iPhone on silent plays films, and this page
        this.#open(new AudioContext({ sampleRate: 48000 }));
        document.addEventListener('visibilitychange', () => document.hidden ? this.ctx.suspend() : this.ctx.resume());
      }
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); // refused outside a gesture: the next one will do
      await (this.#ready ??= this.#load());
    } catch (e) { console.warn('No sound:', e); }
  }

  setMuted(on) { this.#muted = on; if (this.ctx) this.#session(); this.#level(); }
  #session() { if (globalThis.navigator?.audioSession) navigator.audioSession.type = this.#muted ? 'ambient' : 'playback'; } // muted, it leaves the visitor their own music
  #level() { this.out?.gain.setTargetAtTime(this.#muted ? 0 : 1, this.ctx.currentTime, .04); }

  setListener(pos, fwd, up) {
    const f = unit(fwd), r = unit([f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]]);
    this.ear = { pos: [...pos], fwd: f, right: r, up: [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]] };
  }

  #open(c) {
    this.ctx = c;
    // mix → limiter → ceiling. The compressor adds its own make-up gain (Web Audio spec): `trim` takes it back.
    const T = -5, R = 20, curve = new Float32Array(8193);
    for (let i = 0; i < curve.length; i++) { // straight up to .6, then bends to an asymptote under -1 dBFS, for inputs up to ±8
      const v = (i / 4096 - 1) * 8, a = Math.abs(v);
      curve[i] = a < .6 ? v : Math.sign(v) * (.6 + .285 * Math.tanh((a - .6) / .285));
    }
    const mix = new GainNode(c), low = new BiquadFilterNode(c, { type: 'highpass', frequency: 22, Q: -3 });
    const comp = this.limiter = new DynamicsCompressorNode(c, { threshold: T, knee: 0, ratio: R, attack: .002, release: .24 });
    const trim = new GainNode(c, { gain: 10 ** (.03 * T * (1 - 1 / R)) / 8 }), ceiling = new WaveShaperNode(c, { curve });
    this.out = new GainNode(c, { gain: this.#muted ? 0 : 1 });
    mix.connect(low).connect(comp).connect(trim).connect(ceiling).connect(this.out).connect(c.destination);

    this.fx = new BiquadFilterNode(c, { type: 'lowpass', frequency: 20000, Q: -3 }); // time slowing down also muffles
    this.fx.connect(mix);
    this.verb = new BiquadFilterNode(c, { type: 'highpass', frequency: 130, Q: -3 }); // a hall this long turns lows into mud
    // a hollow vessel: two closed loops of air, D and A. Only breath may enter: a tuned sound on its own note would come out forty times louder
    this.urn = new GainNode(c, { gain: 0 });
    for (const [f, pan] of [[146.83, -.4], [220.25, .4]]) {
      const loop = new DelayNode(c, { delayTime: 1 / f - 7.5e-5, maxDelayTime: .02 }), out = new StereoPannerNode(c, { pan });
      this.urn.connect(loop).connect(new BiquadFilterNode(c, { type: 'lowpass', frequency: 3000, Q: -3 })).connect(new GainNode(c, { gain: 10 ** (-3 / f / 2.4) })).connect(loop); // 2.4 s to die away
      loop.connect(out).connect(mix); out.connect(new GainNode(c, { gain: .4 })).connect(this.verb);
    }
    this.rooms = [['dry', 1, DRY], ['hall', 4, HALL]].map(([name, parts, gain]) => {
      const send = new GainNode(c, { gain: 0 }), sum = new GainNode(c, { gain });
      this.verb.connect(send); sum.connect(mix);
      return { name, parts, send, sum };
    });
    this.under = [new GainNode(c), new GainNode(c)]; // music and ambience, dry and wet: what yields to the great events
    this.under[0].connect(mix); this.under[1].connect(this.verb);
    this.strips = Array.from({ length: 44 }, () => new Strip(this, false));
    this.heads = Array.from({ length: 6 }, () => new Strip(this, true));
    this.score = new Score(this);
  }

  /** Sends music or ambience to the mix and to the room; both yield to duck(). */
  bus(node, wet) {
    node.connect(this.under[0]);
    node.connect(new GainNode(this.ctx, { gain: wet })).connect(this.under[1]);
    return node;
  }

  duck(t, to, fall, hold, rise) {
    for (const { gain } of this.under) { gain.cancelScheduledValues(t); gain.setTargetAtTime(to, t, fall / 4); gain.setTargetAtTime(1, t + fall + hold, rise / 4); }
  }

  #load() {
    const sr = this.ctx.sampleRate, takes = {};
    const add = ({ name, i, count, rate, ch }) => {
      const b = this.ctx.createBuffer(ch.length, ch[0].length, rate);
      ch.forEach((c, k) => b.copyToChannel(c, k));
      (takes[name] ??= [])[i] = b; if (i === count - 1) this.bank[name] = [...takes[name]]; // whole groups only: a tuned sound may ask for any of its takes
      const room = this.rooms.find(r => r.name === name);
      if (room) for (let k = 0, n = Math.ceil(b.length / room.parts); k < room.parts; k++) setTimeout(() => { // in one piece the hall would block the page for 40 ms
        const part = this.ctx.createBuffer(ch.length, n, rate);
        ch.forEach((c, j) => part.copyToChannel(c.subarray(k * n, (k + 1) * n), j));
        // always stereo: a delay forgets what it holds when its input goes from two channels to one
        const wait = new DelayNode(this.ctx, { delayTime: k * n / rate, maxDelayTime: k * n / rate + .1, channelCount: 2, channelCountMode: 'explicit' });
        room.send.connect(wait).connect(new ConvolverNode(this.ctx, { disableNormalization: true, buffer: part })).connect(room.sum);
      }, 40 * k);
      const late = this.#late; this.#late = [];
      for (const [n, o] of late) this.play(n, o);
    };
    for (const r of build(sr, [['tick', 1, 1]])) if (r) add(r); // the very first touch must already sound
    return new Promise(done => {
      const sliced = () => { // no worker here: a few milliseconds at a time
        const it = build(sr);
        const go = () => {
          const t = performance.now(); let r;
          do { r = it.next(); if (r.value) add(r.value); } while (!r.done && !r.value && performance.now() - t < 3);
          r.done ? done() : setTimeout(go, 5);
        };
        go();
      };
      try {
        const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        w.onmessage = ({ data }) => data ? add(data) : (w.terminate(), done());
        w.onerror = () => { w.terminate(); sliced(); };
        w.postMessage(sr);
      } catch { sliced(); }
    }).then(() => { this.beds = new Beds(this); });
  }

  /** A variant of a buffer, never the same twice in a row. */
  any(name) {
    const n = this.bank[name].length;
    return this.#last[name] = n < 2 ? 0 : ((this.#last[name] ?? 0) + 1 + Math.floor(Math.random() * (n - 1))) % n;
  }

  play(name, o = {}) {
    const { pos = null, pan = 0, size = .5, gain = 1, delay = 0, pitch = 0, count } = o, shot = SHOTS[name];
    if (!shot) return console.warn(`No sound is called "${name}"`);
    if (!this.ctx) return;
    const now = this.ctx.currentTime, t = now + Math.max(0, delay), e = { pos, pan, size, gain, pitch, count };
    if (!shot.uses.every(n => this.bank[n])) { // still being made: worth waiting a moment for
      const asked = o.asked ?? now;
      if (now - asked < .4) this.#late.push([name, { ...o, asked }]);
      return;
    }
    if (shot.crowd && !this.#alone(shot.crowd, t, e)) return;
    this.score.cue(name);
    const pool = shot.hrtf && pos ? this.heads : this.strips;
    const spent = s => s.until <= t ? 2 : (t - s.t) / (s.until - s.t); // none is free: the one that has said most of what it had to say gives way
    shot.fire(pool.reduce((a, b) => spent(a) >= spent(b) ? a : b).open(shot, t, e), this);
  }

  #alone(crowd, t, { pos, pan, size, gain }) {
    const key = crowd + Math.floor(t / BIN);
    let b = this.#bins.get(key);
    if (!b) this.#bins.set(key, b = { crowd, end: (Math.floor(t / BIN) + 1) * BIN, n: 0, power: 0, size: 0, pan: 0, pos: null });
    if (b.n++ < ALONE) return true;
    const k = 1 / (b.n - ALONE); // running means
    b.power += gain * gain; b.size += (size - b.size) * k; b.pan += (pan - b.pan) * k;
    if (pos) b.pos = b.pos ? b.pos.map((x, i) => x + (pos[i] - x) * k) : [...pos];
    return false;
  }

  update(dt, s) {
    Object.assign(this.state, s, { act: Math.floor(s.act ?? this.state.act) });
    if (!this.ctx) return;
    const now = this.ctx.currentTime, { timeScale } = this.state;

    for (const [key, b] of this.#bins) if (b.end <= now + .01) {
      this.#bins.delete(key);
      if (b.n > ALONE) this.play(b.crowd, { pos: b.pos, pan: b.pan, size: b.size, gain: b.power ** .3, count: b.n - ALONE });
    }

    const slow = .42 + .58 * timeScale; // the world drags like a tape; what is tuned stays in tune
    if (Math.abs(slow - this.slow) > .004) {
      this.slow = slow;
      this.fx.frequency.setTargetAtTime(20000 * timeScale ** .6 + 700, now, .06);
      for (const strip of this.strips) if (strip.until > now && strip.shot.world) for (const { node, speed } of strip.src) node.playbackRate.setTargetAtTime(speed * slow, now, .05);
    }
    for (const r of this.rain) { // shards still falling, in the time of the scene
      r.t += dt * timeScale;
      while (r.drops.length && r.drops[0].t <= r.t) this.play('shard', { ...r, ...r.drops.shift() });
    }
    this.rain = this.rain.filter(r => r.drops.length);

    if (now < this.#tock) return;
    this.#tock = now + .045;
    for (const h of [...this.heads, ...this.strips]) if (h.until < now - .1) h.plug(false); else if (h.pos && h.t < now && (h.hrtf || h.until - h.t > 2.5)) h.place(now, .06);
    const { night, inside } = this.state;
    this.urn.gain.setTargetAtTime(.13 * inside, now, .04);
    this.rooms.forEach(({ send, name }) => send.gain.setTargetAtTime(name === 'hall' ? night : 1 - night, now, .8));
    if (!this.beds) return;
    this.score.update(now, this.state);
    this.beds.update(now, this.state);
  }
}

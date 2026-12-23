// Everything that never stops: sea, wind, running gold, the glow, the hum of the moon, the air of the museum.
// A few endless buffers through filters that wander, so that nothing is heard twice.

const R = Math.random;
/** An endless series of swells, each with its own length and height: 0…1. */
const swells = (shortest, longest) => {
  let a = R(), T = longest, h = .8;
  return dt => { if ((a += dt / T) > 1) { a = 0; T = shortest + (longest - shortest) * R(); h = .35 + .65 * R(); } return h * Math.sin(Math.PI * a ** .8) ** 2; };
};

export class Beds {
  constructor(e) {
    this.e = e;
    const c = e.ctx;
    const src = (name, rate, i = 0) => { const n = new AudioBufferSourceNode(c, { buffer: e.bank[name][i], loop: true, playbackRate: rate }); n.start(0, R() * n.buffer.duration); return n; };
    const filter = (type, frequency, Q = -3) => new BiquadFilterNode(c, { type, frequency, Q });
    /** A chain ending in a level; it leaves the graph, and costs nothing, while the level is zero. */
    const layer = (wet, ...nodes) => {
      const level = new GainNode(c, { gain: 0 }), last = nodes.reduce((a, b) => a.connect(b)), tone = nodes[1];
      e.bus(level, wet);
      let on = false, quiet = 0;
      return { tone, level, set: (v, t, tau = .15) => {
        if (v > 1e-4) quiet = t;
        const need = t - quiet < 6 * tau + .5;
        if (need !== on) { on = need; on ? last.connect(level) : last.disconnect(level); }
        if (on) level.gain.setTargetAtTime(v, t, tau);
      } };
    };
    const slowAir = src('air', .21), midAir = src('air', .47), fastAir = src('air', 1);
    const bowed = (rates, i) => { const all = new GainNode(c); rates.forEach(r => src('bow', r, i).connect(all)); return all; };
    this.waves = [swells(6, 11), swells(4, 9)]; this.gusts = [swells(1.2, 4), swells(3, 8), swells(.5, 1.6)]; this.slow = swells(5, 14);
    this.deep = layer(.25, slowAir, filter('bandpass', 90, .9), filter('lowpass', 400));
    this.skin = layer(.5, midAir, filter('bandpass', 380, 1.2));
    this.wind = layer(.25, fastAir, filter('bandpass', 400, .7));
    this.wind.level.connect(new GainNode(c, { gain: 8 })).connect(e.urn); // the same wind, in a hollow vessel, sings
    this.edge = layer(.6, fastAir, filter('bandpass', 900, 7)); // the air whistling on an edge of glaze
    this.room = layer(.1, midAir, filter('lowpass', 210));
    this.goldAir = layer(.3, fastAir, filter('highpass', 7000));
    this.gold = layer(.4, src('flow', 1), filter('lowpass', 9000));
    this.glow = layer(.5, bowed([1, 3]), filter('lowpass', 300)); // D and A, the two notes every harmony of the piece shares
    this.moon = layer(.9, bowed([1, 1.5, 2.002, 3.003], 2), filter('lowpass', 5000)); // the same two, high and glassy
    this.dread = layer(.5, bowed([.5, 1, 1.063]), filter('lowpass', 1500)); // a semitone, rubbing
    this.last = e.ctx.currentTime;
  }

  update(t, { mend, tension, flow, speed, sea, moon, night, timeScale }) {
    const { e } = this, dt = t - this.last, tone = (l, f) => l.tone.frequency.setTargetAtTime(f, t, .15);
    this.last = t;
    const [w1, w2] = this.waves.map(f => f(dt)), [g1, g2, g3] = this.gusts.map(f => f(dt)), slow = this.slow(dt);
    // a sea as thick as honey: it heaves, and its skin only follows
    tone(this.deep, 65 + 90 * w1); this.deep.set(sea * (.05 + .42 * w1), t);
    tone(this.skin, 170 + 420 * w2); this.skin.set(sea * (.008 + .11 * w2 * w2), t);
    const v = speed ** 1.3, gust = .4 + .45 * g1 + .4 * g2 + .15 * g3;
    tone(this.wind, 170 + 1000 * v * gust); this.wind.set(.42 * v * gust, t);
    tone(this.edge, 450 + 1100 * v * (.3 + g2)); this.edge.set(.4 * v * v * g2 * g1, t);
    this.room.set((1 - night) * .022, t, .5);
    tone(this.gold, 3500 + 6000 * flow); this.gold.set(.06 * flow * (.5 + .7 * slow), t); this.goldAir.set(.022 * flow * (.4 + .6 * w2), t);
    this.moon.set(.012 * moon * (.5 + .8 * slow), t, .8);
    const glow = night * Math.max(.75 * mend, flow, .5 * moon);
    tone(this.glow, 160 + 700 * glow * (.6 + .7 * slow)); this.glow.set(.045 * glow, t, .6);
    this.dread.set(.05 * tension * tension * (.7 + .5 * g2), t, .4);

    // things that happen far away on the lacquer
    const now = rate => R() < rate * dt * timeScale, away = () => { const q = R() * 6.283, r = 40 + 200 * R(); return e.ear.pos.map((x, i) => x + (i === 1 ? -2 : r * (i ? Math.cos(q) : Math.sin(q)))); };
    if (now(.22 * sea)) e.play(R() < .7 ? 'plop' : 'glug', { pos: away(), size: .6 + .4 * R(), gain: .7, count: 9 });
    if (now(.3 * sea)) e.play(R() < .7 ? 'tick' : 'clink', { pos: away(), size: .3 + .5 * R(), gain: .5 + R() });
    if (now(4 * flow)) e.play('drip', { size: R() * .7, gain: .06 + .4 * R() ** 4, pan: 1.6 * R() - .8, delay: R() * .05 });
  }
}

// Sample-level synthesis, shared by the page and the worker. Everything *adds* into Float32Arrays.
// Decays are given as T60 (seconds to fall by 60 dB).
const TAU = 2 * Math.PI;
const fall = (t60, sr) => 10 ** (-3 / (t60 * sr));

/** mulberry32 */
export const rng = a => () => {
  a = a + 0x6D2B79F5 | 0;
  let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};

export const between = (r, lo, hi) => lo + (hi - lo) * r();
export const among = (r, lo, hi) => lo * (hi / lo) ** r();

/** Samples until something of this gain and decay has sunk under -70 dB. */
const life = (gain, t60, sr) => Math.max(0, Math.ceil(t60 * sr * Math.log10(Math.abs(gain) / 3e-4) / 3));

/** Damped modes [[Hz, amplitude, T60], …] set off by one impact. */
export function strike(out, sr, at, gain, modes) {
  const i0 = Math.round(at * sr);
  for (const [f, a, t60] of modes) {
    if (f > sr * .46) continue;
    const n = Math.min(out.length, i0 + life(a * gain, t60, sr)), r = fall(t60, sr);
    const c = r * Math.cos(TAU * f / sr), s = r * Math.sin(TAU * f / sr);
    let x = a * gain, y = 0;
    for (let i = i0; i < n; i++) { out[i] += y; const x1 = x * c - y * s; y = x * s + y * c; x = x1; }
  }
}

/** The same modes under a softer hammer: they swell in over `rise` seconds. */
export const soft = (modes, rise) => modes.flatMap(([f, a, t]) => [[f, a, t], [f, -a, 1 / (1 / t + 1 / (6.9 * rise))]]);

/** Bending modes of an irregular thin plate: constant modal density (Weyl), losses growing with frequency.
 *  f1 lowest mode, n modes, `ring` T60 at 1 kHz, `tilt` how fast amplitude falls with frequency, `cap` longest T60. */
export function plate(r, f1, n, ring, tilt = .5, cap = .8) {
  const m = [];
  for (let i = 0, f = f1; i < n; i++, f += f1 * between(r, .22, .72))
    m.push([f, (r() < .5 ? -1 : 1) * between(r, .3, 1) * (f1 / f) ** tilt, Math.min(cap, ring * (1000 / f) ** .8) * between(r, .7, 1.3)]);
  return m;
}

/** Band-limited noise with an exponential tail: contacts, grit, slaps. */
export function hiss(out, sr, at, gain, lo, hi, t60, r) {
  const i0 = Math.round(at * sr), n = Math.min(out.length, i0 + life(gain, t60, sr)), d = fall(t60, sr);
  const a = 1 - Math.exp(-TAU * hi / sr), b = 1 - Math.exp(-TAU * lo / sr);
  let l = 0, h = 0;
  for (let i = i0, e = gain; i < n; i++, e *= d) { l += a * (r() * 2 - 1 - l); h += b * (l - h); out[i] += (l - h) * e; }
}

/** A cavity closing in a thick liquid: a decaying sine whose pitch rises as the bubble shrinks. */
export function bubble(out, sr, at, gain, f, t60, rise = .8) {
  const i0 = Math.round(at * sr), n = Math.min(out.length, i0 + life(gain, t60, sr)), d = fall(t60, sr);
  const up = 1 + rise / (t60 * sr), k = 1 - Math.exp(-1 / (.004 * sr));
  let p = 0, w = TAU * f / sr, on = 0;
  for (let i = i0, e = gain; i < n; i++, e *= d) { on += k * (1 - on); out[i] += Math.sin(p) * e * on; p += w; w *= up; }
}

/** A sine whose frequency and amplitude are functions of 0…1. */
export function glide(out, sr, at, dur, freq, amp) {
  const i0 = Math.round(at * sr), n = Math.min(Math.round(dur * sr), out.length - i0), N = dur * sr;
  let p = 0, w = TAU * freq(0) / sr, a = amp(0);
  for (let i = 0; i < n; i += 32) {
    const u = Math.min(1, (i + 32) / N), dw = (TAU * freq(u) / sr - w) / 32, da = (amp(u) - a) / 32;
    for (let j = i0 + i, end = i0 + Math.min(n, i + 32); j < end; j++) { out[j] += Math.sin(p) * a; p += w; w += dw; a += da; }
  }
}

/** Noise through a resonant state-variable band-pass that moves: centre, Q and amplitude are functions of 0…1. */
export function breath(out, sr, at, dur, freq, q, amp, r) {
  const i0 = Math.round(at * sr), n = Math.min(Math.round(dur * sr), out.length - i0), N = dur * sr;
  let lo = 0, bp = 0, g = 0, k = 1, a = 0;
  for (let i = 0; i < n; i++) {
    if (!(i & 31)) { const u = i / N; g = Math.tan(Math.PI * Math.min(freq(u), sr * .45) / sr); k = 1 / q; a = amp(u); }
    const v = r() * 2 - 1, h = (v - (k + g) * bp - lo) / (1 + g * (g + k));
    const b = g * h + bp; bp = g * h + b;
    const l = g * b + lo; lo = g * b + l;
    out[i0 + i] += b * k * a;
  }
}

const BREATH = 0x7fff; // samples between two pauses of the long loops

/** In-place radix-2 complex FFT; yields on the way so that a frame can pass. */
function* fft(re, im) {
  const n = re.length, cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(TAU * i / n); sin[i] = Math.sin(TAU * i / n); if (!(i & BREATH)) yield; }
  for (let i = 1, j = 0; i < n; i++) {
    if (!(i & BREATH)) yield;
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  yield;
  for (let h = 1, step = n / 2; h < n; h *= 2, step /= 2) {
    for (let i = 0; i < n; i += 2 * h) for (let k = 0, w = 0; k < h; k++, w += step) {
      const a = i + k, b = a + h, x = re[b] * cos[w] - im[b] * sin[w], y = re[b] * sin[w] + im[b] * cos[w];
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
    yield;
  }
}

/** Seamless stereo loop from a magnitude spectrum (amplitude per bin), random phases, sides independent (PADsynth). */
export function* loop(mag, r) {
  const n = mag.length * 2, re = new Float32Array(n), im = new Float32Array(n), rand = a => a && a * (2 * r() - 1);
  for (let k = 1; k < mag.length; k++) { re[k] = rand(mag[k]); im[k] = rand(mag[k]); re[n - k] = rand(mag[k]); im[n - k] = rand(mag[k]); if (!(k & BREATH)) yield; }
  yield;
  yield* fft(re, im);
  return [re, im];
}

/** Adds one partial, smeared over `cents`, to a magnitude spectrum of bin width hz. */
export function partial(mag, hz, f, amp, cents) {
  const bw = Math.max(f * cents / 1731, hz), a = amp / Math.sqrt(bw / hz);
  for (let k = Math.max(1, Math.floor((f - 3 * bw) / hz)); k < Math.min(mag.length, (f + 3 * bw) / hz); k++) mag[k] += a * Math.exp(-(((k * hz - f) / bw) ** 2));
}

/** Adds an octave of `noise` from i0 on, growing at rate `on` and falling by `d` per sample. */
function band(o, noise, i0, w, e, d, on) {
  w = Math.tan(w);
  const k = 1.1, q = 1 / (1 + w * (w + k)), n = o.length;
  let lo = 0, bp = 0, u = 0;
  for (let i = i0; i < n && e > 1e-4; i++, e *= d) {
    const g = w * (noise[i] - (k + w) * bp - lo) * q, b = g + bp, l = w * b + lo;
    bp = g + b; lo = w * b + l; u += on * (1 - u);
    o[i] += b * e * u;
  }
}

/** Impulse response of a room: diffuse noise decaying at its own speed in every octave, plus a few early echoes.
 *  t60: [[Hz, seconds, level], …] octave bands. */
export function* room(sr, sec, pre, build, t60, echoes, r) {
  const n = Math.round(sec * sr), i0 = Math.round(pre * sr), out = [new Float32Array(n), new Float32Array(n)], noise = new Float32Array(n);
  for (const o of out) {
    for (let i = 0; i < n; i++) { noise[i] = r() * 2 - 1; if (!(i & BREATH)) yield; }
    for (const [f, t, a] of t60) { band(o, noise, i0, Math.PI * f / sr, a, fall(t, sr), 1 - Math.exp(-1 / (build * sr))); yield; }
    for (let i = 0; i < echoes; i++) {
      const at = pre * .5 + (i + r()) / echoes * pre * 3;
      hiss(o, sr, at, between(r, .4, 1) * (r() < .5 ? -1 : 1) * 1.5 * pre / (pre + at), 200, 5000, .003, r);
    }
  }
  return out;
}

/** Scales channels together to a peak of 1. What is not a loop is cut where it has died away, and ends in silence. */
export function finish(ch, isLoop) {
  let top = 1e-9, end = 0;
  for (const o of ch) for (let i = 0; i < o.length; i++) top = Math.max(top, Math.abs(o[i]));
  for (const o of ch) for (let i = 0; i < o.length; i++) if (Math.abs(o[i] /= top) > 1e-3) end = Math.max(end, i);
  if (isLoop) return ch;
  const n = Math.min(ch[0].length, end + 64), tail = Math.round(n * .88);
  return ch.map(o => { o = o.slice(0, n); for (let i = tail; i < n; i++) o[i] *= .5 + .5 * Math.cos(Math.PI * (i - tail) / (n - tail)); return o; });
}

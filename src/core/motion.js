/** Critically damped follower of any dimension: arrives in about `lag` seconds, keeps its momentum when the goal changes. */
export class Follow {
  constructor(...x) { this.x = Float64Array.from(x); this.v = new Float64Array(x.length); }
  set(...x) { this.x.set(x); this.v.fill(0); return this; }
  to(goal, lag, dt) {
    const w = 4 / Math.max(lag, 1e-3), e = Math.exp(-w * dt);
    for (let i = 0; i < this.x.length; i++) { const d = this.x[i] - goal[i], c = this.v[i] + w * d; this.x[i] = goal[i] + (d + c * dt) * e; this.v[i] = (this.v[i] - w * c * dt) * e; }
    return this;
  }
}

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
/** Slow start, slow end, zero acceleration at both. */
export const swell = x => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10); };
/** Quiet drift in -1..1 that never repeats visibly. */
export const drift = (t, k = 0) => (Math.sin(t * .73 + k * 1.7) + .6 * Math.sin(t * 1.31 + k * 4.1) + .35 * Math.sin(t * 2.17 + k * 2.3)) / 1.95;

/** A story told by a generator. It yields seconds to wait, or a condition(dt) to wait for. */
export class Script {
  constructor(gen) { this.gen = gen; this.wait = 0; this.until = null; this.done = false; }
  step(dt) {
    for (let guard = 0; !this.done && guard < 50; guard++) {
      if (this.until) { if (!this.until(dt)) return; this.until = null; } else if ((this.wait -= dt) > 0) return;
      const { value, done } = this.gen.next(); dt = 0;
      if (done) this.done = true; else if (typeof value === 'function') this.until = value; else this.wait = value;
    }
  }
}
/** Condition that gives up after `limit` seconds. */
export const orAfter = (limit, cond) => dt => cond(dt) || (limit -= dt) <= 0;

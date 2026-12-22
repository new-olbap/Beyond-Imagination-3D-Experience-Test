/** What each tier pays for. pixels: largest rendered image; the rest is resolution or taps, never content. */
export const TIERS = {
  performance: { pixels: 1.3e6, samples: 2, shadow: 1024, mirror: .35, sea: 0, dust: 128, cobalt: 512, detail: .5, post: { ao: 0, dof: 1, bloom: 1, motion: 0, sharpen: .6 } },
  balanced: { pixels: 2.1e6, samples: 4, shadow: 2048, mirror: .5, sea: .5, dust: 192, cobalt: 1024, detail: 1, post: { ao: 1, dof: 1, bloom: 1, motion: 1, sharpen: .5 } },
  high: { pixels: 3.7e6, samples: 4, shadow: 2048, mirror: .5, sea: 1, dust: 256, cobalt: 1024, detail: 1, post: { ao: 2, dof: 2, bloom: 1, motion: 1, sharpen: .4 } },
  ultra: { pixels: 8.3e6, samples: 4, shadow: 4096, mirror: .75, sea: 1, dust: 512, cobalt: 1024, detail: 1, post: { ao: 2, dof: 2, bloom: 1, motion: 1, sharpen: .3 } },
};
export const ORDER = Object.keys(TIERS);

const BUDGET = 1000 / 60, WINDOW = 40;

/**
 * Automatic mode. Watches real frame intervals: a machine that stays late loses resolution, then a tier.
 * It climbs back only after a long calm, twice as long after every climb that did not last. When two steps down gain nothing, the picture was not to blame: it is given back.
 */
export class Governor {
  constructor(tier = 'high') { this.i = ORDER.indexOf(tier); this.scale = 1; this.t = []; this.sum = 0; this.mean = this.n = 0; this.late = 0; this.calm = 0; this.patience = 20; this.climbed = false; this.budget = BUDGET; this.falls = []; }
  get tier() { return ORDER[this.i]; }
  /** Feed one frame interval in ms; px: what the window could show, in pixels. Returns true when tier or scale changed. */
  frame(ms, px = Infinity) {
    this.t.push(ms); this.sum += ms; if (this.t.length < WINDOW && (this.sum < 2500 || this.t.length < 6)) return false;
    const changed = this.#judge(px); if (changed) this.n = 0; return changed;
  }
  #judge(px) {
    const t = this.t.sort((a, b) => a - b), n = t.length * .95 | 0, slow = t.slice(0, n).reduce((a, b) => a + b) / n, time = this.sum / 1000; this.t = []; this.sum = 0; // a screen shows an image after one refresh or two, never one and a quarter: only the mean tells how late a machine is
    this.mean += (slow - this.mean) / ++this.n; // of the late windows since the last change
    if (slow < this.budget * .8) this.budget = BUDGET; // the screen is no longer slow
    if (slow > this.budget * 1.12) {
      this.calm = 0; if ((this.late += Math.min(.25, slow / this.budget - 1)) < .5) return false; this.late = 0; // two windows when it is obvious, five when it could be chance
      if (this.mean > this.falls.at(-1)?.mean * 1.1) this.falls = []; // this place costs more than the last one: nothing to compare
      if (this.falls.length > 1 && slow < 45 && Math.abs(this.mean / this.falls.at(-2).mean - 1) < .06) { this.budget = this.mean * 1.02; [{ i: this.i, scale: this.scale }] = this.falls; this.falls = []; return true; } // a 30 Hz screen, a laptop saving its battery, a system busy with something else
      if (!this.i && this.scale <= .52) return false; // no step left: it would be compared with itself, and given back what it cannot carry
      this.falls.push({ mean: this.mean, i: this.i, scale: this.scale }); if (this.climbed) { this.patience = Math.min(this.patience * 2, 600); this.climbed = false; }
      const hard = slow > this.budget * 1.9;
      if (this.scale > .72 && !hard) this.scale = Math.max(.7, this.scale - .15); else if (this.i > 0) { this.i--; this.scale = hard ? .85 : 1; } else this.scale = Math.max(.5, this.scale - .15);
      return true;
    }
    this.late = this.n = 0; if (slow > this.budget * 1.08) { this.calm = 0; return false; }
    this.calm += time; if (this.calm > 5) this.falls = []; if (this.calm < this.patience || (this.budget === BUDGET && this.i === ORDER.length - 1 && this.scale === 1)) return false;
    this.calm = 0; if (this.budget > BUDGET) { this.budget = BUDGET; this.patience = Math.min(this.patience * 4, 600); return false; } // is it still that slow? ask again, less and less often: a slow screen and a slow machine look the same from here
    this.climbed = true; if (this.scale < 1) this.scale = Math.min(1, this.scale + .15); else { const cap = i => Math.min(px, TIERS[ORDER[i]].pixels), was = cap(this.i++); this.scale = Math.max(.85, Math.sqrt(was / cap(this.i))); } // never softer than the picture it had
    return true;
  }
}

const TAP = .3; // seconds of the story, which runs a quarter faster than the finger: shorter is a blow, longer is a hold
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

/** One hand, whatever it is made of: mouse, finger, pen or keyboard. x, y in -1..1; `lift` keeps the gold visible above a finger. */
export class Input {
  constructor(el) {
    this.el = el; this.x = 0; this.y = 0; this.down = false; this.held = 0; this.idle = 0; this.lift = 0; this.seen = false; this.keys = new Set(); this.onDown = this.onTap = this.onUp = null;
    const at = e => { const r = el.getBoundingClientRect(); this.lift = e.pointerType === 'touch' ? 130 / r.height : 0; this.x = (e.clientX - r.left) / r.width * 2 - 1; this.y = 1 - (e.clientY - r.top) / r.height * 2; this.idle = 0; this.seen = true; };
    const on = (t, k, f, o) => { t.addEventListener(k, f, o); this.off.push(() => t.removeEventListener(k, f, o)); }; this.off = [];
    on(el, 'pointermove', e => e.isPrimary && at(e));
    on(el, 'pointerdown', e => { if (!e.isPrimary || e.button > 0) return; at(e); try { el.setPointerCapture(e.pointerId); } catch { /* synthetic pointers cannot be captured */ } this.press(); });
    on(el, 'pointerup', e => { if (e.isPrimary) { at(e); this.release(); } }); on(el, 'pointercancel', () => this.release(true)); on(el, 'contextmenu', e => e.preventDefault()); on(el, 'touchstart', e => e.preventDefault(), { passive: false }); // a long press is ours, not the browser's
    on(window, 'blur', () => { this.keys.clear(); this.release(true); });
    on(window, 'keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || !(document.activeElement === el || document.activeElement === document.body)) return;
      if (ARROWS[e.key]) { this.keys.add(e.key); this.idle = 0; e.preventDefault(); } else if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { this.idle = 0; this.press(); e.preventDefault(); }
    });
    on(window, 'keyup', e => { this.keys.delete(e.key); if (e.key === ' ' || e.key === 'Enter') this.release(); });
  }
  press() { if (this.down) return; this.down = true; this.held = 0; this.x0 = this.x; this.y0 = this.y; this.onDown?.(); }
  release(lost = false) { if (!this.down) return; this.down = false; const tap = !lost && this.held < TAP; this.onUp?.(); if (tap) this.onTap?.(); }
  /** True once the press is long enough to be a hold. */
  get hold() { return this.down && this.held >= TAP; }
  update(dt) {
    this.idle += dt; if (this.down) { this.held += dt; this.idle = 0; }
    for (const k of this.keys) { this.x = Math.min(1, Math.max(-1, this.x + ARROWS[k][0] * dt * .9)); this.y = Math.min(1, Math.max(-1, this.y + ARROWS[k][1] * dt * 1.4)); this.idle = 0; this.seen = true; }
  }
  dispose() { this.off.forEach(f => f()); }
}

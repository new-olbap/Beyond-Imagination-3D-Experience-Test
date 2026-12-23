import { Script } from '../core/motion.js';
import { PageAct } from './acts/page.js';
import { SwallowAct } from './acts/swallow.js';
import { OrchardAct } from './acts/orchard.js';
import { IslandAct } from './acts/island.js';
import { FlightAct } from './acts/flight.js';
import { MoonAct } from './acts/moon.js';
import { EndAct } from './acts/end.js';
import { GalleryAct } from './acts/gallery.js';

const ACTS = [PageAct, SwallowAct, OrchardAct, IslandAct, FlightAct, MoonAct, EndAct, GalleryAct];

/**
 * Plays the acts one after the other, in one take. An act has enter(cold), *script(), and optional update(dt, now, real), down(), up(), tap(), resize(), leave().
 * `cold` means that nothing came before it: it has to put the world in the state the previous act would have left.
 */
export class Director {
  constructor(world) {
    this.w = world; world.direct = (dt, real) => this.step(dt, real);
    const i = world.input; i.onDown = () => { world.audio.unlock(); this.act?.down?.(); }; i.onUp = () => { world.audio.unlock(); this.act?.up?.(); }; i.onTap = () => this.act?.tap?.();
  }
  play(n, cold = true) {
    this.act?.leave?.(); this.n = Math.min(Math.max(n | 0, 0), ACTS.length - 1); const a = this.act = new ACTS[this.n](this.w); Object.assign(this.w.sound, { act: this.n, mend: 0, tension: 0, inside: 0, lift: 0 }); a.enter?.(cold); this.script = new Script(a.script());
  }
  /** Someone typed that they are sorry: it is heard, and every repair in the world lights up from its heart. */
  forgive() { const { w } = this; w.ui.aside('sorry'); w.hear('resonance', w.drop.pos, { size: .4 }); for (const b of [w.page, w.swallow, w.whale, w.moon, ...w.vessels.all, ...w.orchard.trees]) b?.set?.ring(b.set.root.p, 2.4); }

  /** The story runs on real seconds, the world on its own time. */
  step(dt, real) { this.act?.update?.(dt, this.w.now, real); this.script?.step(real); if (this.script?.done && this.n + 1 < ACTS.length) this.play(this.n + 1, false); }
}

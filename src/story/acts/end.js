import * as THREE from 'three';
import { Page, CENTRE } from '../../actors/page.js';
import { orAfter, smooth } from '../../core/motion.js';
import { stage } from './gallery.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Act 6. The page again. Everything the visitor broke is still there, in gold; one word is not. */
export class EndAct {
  constructor(w) { this.w = w; }

  enter(cold) {
    const { w } = this; if (!w.page) { const p = w.page = w.add(new Page(w)); p.fit(null); for (const t of [[.1, .05], [-.35, -.2], [.3, -.1]]) p.touch(t); } // whoever started later never broke it: somebody did
    this.page = w.page; if (cold) { w.white(1, 0); w.time(1, 0); } w.canHold = false;
  }

  down() {
    const { w, page } = this; if (!this.ready || this.opened) return; const [x, y] = page.hit(w.input.x, w.input.y), p = V(CENTRE.x + x, CENTRE.y + y, .012); page.set.ring(p, 2.6, 1.7, .10); page.set.shake(p.x, p.y, 0, .18, 1.6); w.hear('ring', p, { size: .3 }); this.at = [x, y];
  }

  update(dt) { const { w } = this; if (!this.opened) return; w.orchard.petals.u.uFall.value = .8 * smooth(1.2, 4.5, this.t = (this.t ?? 0) + dt); /* the petals come in through the opening */ w.whale.swim(w.ways.round, 17, dt); }

  *script() {
    const { w, page } = this;
    w.white(1, 3.2); w.hear('whiteout', w.moon.set.root.p, { size: 1 }); yield 3.4;
    w.night(false); w.ui.theme(0); w.light.go('studio', 0); w.rig.hand = .3; w.rig.parallax = .25; w.rig.shot({ ...Page.view }, true); w.engine.focus.set(0, 1.2, 0, 2.6); w.sea.clear(); w.sea.setWindow(0, .6, 7); w.grow(.0005, 0); w.drop.light = 0; w.reach = (o, d, out) => { const t = (.03 - o.z) / d.z; return out.copy(d).multiplyScalar(t).add(o); }; w.drop.reset(...CENTRE.toArray()); page.restore(1.6); w.white(0, 2.6); w.keep(page);
    w.hear('seam', CENTRE, { size: .6 }); yield 4.2; w.ui.caption({ title: 'end.title', note: ['end.note', { date: new Date() }] }); w.grow(.02, 1.4); w.drop.light = .12; w.drop.reset(...w.aim().toArray()); yield 2.4;
    // it says so itself
    this.ready = true; w.ui.say?.('end.touch'); yield orAfter(26, () => this.at); if (!this.at) { this.at = [0, 0]; page.set.ring(CENTRE, 2.6, 1.7, .1); } w.night(true); w.light.go('fall', .3); yield .55; // night has fallen behind the page before it opens
    this.opened = true; w.ui.clear(); page.set.ring(V(CENTRE.x + this.at[0], CENTRE.y + this.at[1], 0), 3.2, 1.1, .3); w.hear('resonance', CENTRE, { size: .7 }); stage(w, -15); w.light.go('gallery', 2.6); w.ui.theme(1); w.reach = null; page.open(this.at); w.drop.light = 1;
    w.rig.shot({ eye: V(CENTRE.x + this.at[0] * .6, CENTRE.y + this.at[1] * .5, 2.6), look: V(this.at[0] * .4, 1.5, -6), fov: 36, exact: true, fstop: 5.6, focus: 2.6, lag: 2.6 }); yield 1.7;
    w.grow(.05, 2); w.rig.shot({ eye: V(.2, 1.5, -2.4), look: V(1.5, 4.2, -30), fov: 46, fstop: 8, focus: 18, lag: 4.2 }); yield 3.6; page.gone = true; page.object.visible = false;
  }
}

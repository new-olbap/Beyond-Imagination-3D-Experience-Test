import * as THREE from 'three';
import { Page, CENTRE } from '../../actors/page.js';
import { orAfter } from '../../core/motion.js';

/** Act 0. A white web page asks for one thing only. */
export class PageAct {
  constructor(w) { this.w = w; }

  enter() {
    const { w } = this, page = this.page = w.page ??= w.add(new Page(w)), past = w.past; page.fit(past); w.night(false); w.white(0, 0); w.light.go('studio', 0); w.rig.hand = w.rig.parallax = 0; w.rig.shot({ ...Page.view }, true); w.time(1, 0);
    w.engine.focus.set(0, 1.2, 0, 2.6); w.sea.setWindow(0, .6, 7); w.grow(.0005, 0); w.drop.light = 0; w.ui.theme(0);
    w.reach = (o, d, out) => { const t = (.02 - o.z) / d.z; return out.copy(d).multiplyScalar(t).add(o); }; // the gold runs on the glaze
  }

  resize() { if (!this.page.touches.length) this.page.fit(); }
  down() { const { w, page } = this; if (this.ready && page.touches.length < 3 && !this.busy) this.strike(page.hit(w.input.x, w.input.y)); }

  strike(at) {
    const { w, page } = this, k = page.touches.length, p = new THREE.Vector3(CENTRE.x + at[0], CENTRE.y + at[1], .012); this.busy = true; this.last = w.real; page.near = 0; w.ui.hidePage(); if (!k) w.ui.clear(); w.rig.trauma = [.16, .34, .75][k]; w.hear('tick', p, { size: .3 }); page.touch(at); /* the finger is heard at once; the slab takes an image or two to cut, and cracks when it is seen to */ w.hear(k ? 'crack' : 'tick', p, { size: [.2, .5, .9][k], delay: .01 }); if (!k) w.hear('crack', p, { size: .15, gain: .7, delay: .02 });
    if (k === 0) { w.drop.reset(p.x, p.y, .004); w.rig.parallax = .35; w.rig.hand = .4; }
    if (k === 2) { w.time(0, 0); this.broken = true; }
  }

  update(dt, now, real) {
    const { w, page } = this; if (this.busy && !this.broken && w.real - this.last > .45) this.busy = false;
    if (w.input.down && w.input.held > .9 * page.touches.length + .1 && !this.busy && page.touches.length && page.touches.length < 3) this.down(); // leaning on it works too
  }

  *script() { // its first step runs in the first frame: until then the browser shows a plain page, and a blow would hit nothing
    const { w, page } = this, { past } = page, touched = n => () => page.touches.length >= n; this.ready = true;
    if (past) { w.ui.hidePage(); w.ui.caption({ title: 'end.title', note: ['end.note', { date: new Date(past.date) }] }); } else w.ui.page('page'); // whoever comes back finds the page as they left it: mended
    yield orAfter(24, touched(1));
    if (!touched(1)()) { w.ui.caption({ note: 'obeyed' }); yield orAfter(14, touched(1)); } // beside the label, not in its place: the porcelain underneath carries the same words
    if (!touched(1)()) { // nobody dares: something on the other side does
      const x = .52, y = .16, at = new THREE.Vector3(CENTRE.x + x, CENTRE.y + y, 0); w.ui.hidePage(); page.shade.set(x, y, 1, 0); page.near = .45; yield orAfter(1.6, touched(1));
      for (let n = 0; n < 2; n++) { // no browser lets a page be heard before it is touched: whoever knocks can be seen as well
        if (touched(1)()) break; w.hear('knock', at); for (const wait of [.33, .9, 2.6]) if (!touched(1)()) { page.near = 1; w.rig.trauma = .24; yield .1; if (!touched(1)()) page.near = .45; yield orAfter(wait - .1, touched(1)); }
      }
      yield orAfter(.4, touched(1)); if (!touched(1)()) this.strike([x, y]); yield orAfter(1.6, touched(2)); if (!touched(2)()) this.strike([x - .1, y + .05]); yield orAfter(1.5, touched(3)); if (!touched(3)()) this.strike([x - .05, y - .06]);
    } else {
      yield .5; w.grow(.021, 1.1); w.drop.light = .10; yield .7; w.ui.caption({ note: 'asked' });
      yield orAfter(22, touched(2)); w.drop.light = .16; w.grow(.026, .8); yield orAfter(12, touched(3));
      while (!touched(3)()) { this.strike([w.drop.pos.x - CENTRE.x, w.drop.pos.y - CENTRE.y]); yield orAfter(1.5, touched(3)); } // gravity is patient, not infinitely. Three blows, whoever strikes: a page that fell before the third could still be struck, and stood up again
    }
    // the blow hangs in the air, then the wall between here and there comes down
    const bird = w.swallow; w.ui.clear(); w.night(true); bird.hover(new THREE.Vector3(.16, 1.42, -1.15), .12); bird.goal = () => new THREE.Vector3(.02, 1.36, 2); bird.speed = 2.2; yield .09; page.fall(); w.time(.05, 0); w.reach = null; w.hear('shatter', new THREE.Vector3(0, 1.2, 0), { size: .9 }); w.light.go('fall', .9); w.ui.theme(1);
    w.rig.shot({ eye: new THREE.Vector3(.05, 1.16, 3.5), look: new THREE.Vector3(0, 1.05, -.6), fov: 31, exact: true, fstop: 2.8, lag: 3.4, focus: () => bird.set.mended === 1 ? bird.p : 3.9 }); w.rig.hand = 1; w.rig.parallax = 1; w.drop.light = 1;
    yield .35; w.time(.1, .4); yield 2.1;
    // it was there all along, flying towards the visitor. It meets the falling page.
    const p = bird.p.clone(); w.time(.03, 0); w.hear('crack', p, { size: .12 }); w.hear('shatter', p, { size: .15 }); bird.shatter(p.x + .05, p.y + .09, p.z + .12, 1.5); w.dust.emit({ x: p.x, y: p.y, z: p.z, n: 24, spread: .05, speed: .5, size: .0012, life: 2.5, heat: .2 }); yield .5; w.time(.2, .6); yield 1.3; w.time(.4, .8); yield .8; w.time(1, 1.2); w.light.go('night', 3.5); yield .8;
  }
}

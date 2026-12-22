import * as THREE from 'three';
import { G } from '../render/shared.js';
import { Follow } from '../core/motion.js';
import { RADIUS } from '../actors/moon.js';

/*
 * Light, act by act. Linear HDR. Everything is a plain number so that a mood can melt into the next one.
 * box: a studio soft box at infinity: direction, half width, half height, colour.
 */
const DARK = [0, 1, 0, .1, .1, 0, 0, 0];
const MOODS = {
  // the white page: a white room, measured so that the lit slab is as white as the paper of the web page
  studio: { moonDir: [-.25, .30, -.92], moonCol: [.5, .52, .58], moonAng: .12, zenith: [.792, .784, .776], horizon: [.66, .65, .637], ground: [.449, .436, .416], glow: [.02, .02, .02], fog: [0, .03, 0, 0], boxes: [[-.38, .55, .74, .62, .40, 3.04, 2.97, 2.88], [.8, .25, .55, .2, .7, 1.06, 1.10, 1.22], DARK], stars: 0, clouds: 0, ev: 0, auto: 0, sat: 1, vig: 0, grain: 0, bloom: .03 },
  // the instant of the fall: the room goes dark, the lamp stays on the porcelain
  fall: { moonDir: [-.30, .30, -.91], moonCol: [2.6, 2.75, 3.0], moonAng: .13, zenith: [.0035, .0052, .0105], horizon: [.014, .021, .036], ground: [.008, .007, .006], glow: [.075, .098, .14], fog: [.0009, .035, 0, 1], boxes: [[-.42, .50, .76, .62, .44, 5.6, 5.5, 5.25], [.85, .20, .48, .16, .8, 1.8, 1.95, 2.2], DARK], stars: 1, clouds: .8, ev: .2, auto: .1, sat: 1.02, vig: .25, grain: .3, bloom: .05 },
  // porcelain on black lacquer at the scale of a hand
  night: { moonDir: [-.36, .30, -.88], moonCol: [2.1, 2.25, 2.5], moonAng: .13, zenith: [.0026, .0042, .0092], horizon: [.015, .023, .040], ground: [.0035, .0028, .0026], glow: [.15, .18, .225], fog: [.0009, .035, 0, 1], boxes: [[.72, .52, .46, .20, .55, 1.15, 1.2, 1.3], [-.92, .22, .32, .10, .75, .45, .55, .75], DARK], stars: 1, clouds: .8, ev: .25, auto: .35, sat: 1.04, vig: .35, grain: .4, bloom: .06 },
  // low over the water behind the swallow
  crossing: { moonDir: [-.10, .24, -.97], moonCol: [2.3, 2.4, 2.6], moonAng: .16, zenith: [.0022, .0040, .0104], horizon: [.019, .029, .052], ground: [.0035, .0028, .0026], glow: [.19, .23, .32], fog: [.0016, .035, 0, 1], boxes: [[.5, .75, .43, .4, .4, .22, .24, .3], DARK, DARK], stars: 1, clouds: 1, ev: .4, auto: .5, sat: 1.05, vig: .35, grain: .4, bloom: .06 },
  // the orchard before and after spring
  winter: { moonDir: [-.30, .26, -.92], moonCol: [2.0, 2.2, 2.6], moonAng: .16, zenith: [.0020, .0040, .0112], horizon: [.013, .024, .050], ground: [.0032, .0030, .0032], glow: [.12, .17, .28], fog: [.0040, .06, 0, 1], boxes: [[.55, .6, .58, .5, .4, .20, .23, .30], DARK, DARK], stars: .8, clouds: 1, ev: .4, auto: .5, sat: .96, vig: .35, grain: .4, bloom: .06 },
  spring: { moonDir: [-.30, .30, -.90], moonCol: [2.9, 2.75, 2.5], moonAng: .17, zenith: [.0030, .0044, .0118], horizon: [.027, .025, .044], ground: [.0060, .0045, .0036], glow: [.23, .20, .24], fog: [.0036, .06, 0, 1], boxes: [[.55, .6, .58, .6, .5, .42, .38, .34], DARK, DARK], stars: .8, clouds: 1.1, ev: .3, auto: .5, sat: 1.08, vig: .35, grain: .4, bloom: .06 },
  // the whale: everything becomes silhouette and rim
  deep: { moonDir: [-.12, .22, -.97], moonCol: [2.9, 3.0, 3.2], moonAng: .18, zenith: [.0016, .0034, .0104], horizon: [.016, .027, .052], ground: [.0030, .0026, .0028], glow: [.18, .24, .36], fog: [.0022, .018, 0, 1], boxes: [[.6, .7, .4, .7, .5, .20, .22, .28], DARK, DARK], stars: 1, clouds: 1.1, ev: .35, auto: .55, sat: 1.05, vig: .35, grain: .4, bloom: .06 },
  // above the clouds, then next to the light itself
  heights: { moonDir: [0, .16, -.99], moonCol: [3.0, 3.0, 2.95], moonAng: .22, zenith: [.0014, .0030, .0098], horizon: [.014, .024, .048], ground: [.010, .010, .013], glow: [.18, .22, .32], fog: [.0004, .004, 0, .8], boxes: [[.6, .7, .4, .7, .5, .16, .18, .24], DARK, DARK], stars: 1.2, clouds: 1.2, ev: .3, auto: .5, sat: 1.05, vig: .35, grain: .4, bloom: .06 },
  moon: { moonDir: [.45, .52, .73], moonCol: [2.4, 2.35, 2.2], moonAng: .20, zenith: [.0018, .0032, .0088], horizon: [.014, .020, .034], ground: [.014, .013, .012], glow: [.07, .075, .085], fog: [.0001, .004, 0, .5], boxes: [[-.75, .35, .56, .5, .7, .28, .33, .45], DARK, DARK], stars: 1.3, clouds: .6, ev: .1, auto: .5, sat: 1.05, vig: .35, grain: .4, bloom: .06 },
  // the moon is whole: a night one can read in
  gallery: { moonDir: [.05, .20, -.98], moonCol: [3.3, 3.2, 2.95], moonAng: .19, zenith: [.0026, .0056, .0180], horizon: [.018, .033, .070], ground: [.030, .033, .044], glow: [.16, .22, .36], fog: [.0011, .022, 0, 1], boxes: [[-.52, .58, .62, .62, .46, 2.9, 2.75, 2.45], [.92, .26, .30, .14, .8, .50, .60, .80], DARK], stars: 1.1, clouds: 1.2, ev: .25, auto: .5, sat: 1.08, vig: .32, grain: .35, bloom: .07 },
};

const pack = m => [...m.moonDir, ...m.moonCol, m.moonAng, ...m.zenith, ...m.horizon, ...m.ground, ...m.glow, ...m.fog, ...m.boxes.flat(), m.stars, m.clouds, m.ev, m.auto, m.sat, m.vig, m.grain, m.bloom];
const right = new THREE.Vector3(), own = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

export class Light {
  constructor(engine, post) { this.engine = engine; this.post = post; this.lag = 1; this.goal = pack(MOODS.studio); this.now = new Follow(...this.goal); this.name = 'studio'; this.moonAt = null; this.sun = 0; this.halo = 0; }
  /** Melt into a mood in about `lag` seconds. moonAt: where the broken moon really hangs; it is the lamp, except when the visitor comes so close (sun: 0..1) that the mood's own lamp has to light it. */
  go(name, lag = 3) { this.name = name; this.goal = pack(MOODS[name]); this.lag = lag; if (!lag) this.now.set(...this.goal); }
  update(dt, eye) {
    if (this.moonAt) { const d = right.copy(this.moonAt).sub(eye).normalize(); this.engine.sky.uniforms.uHalo.value.set(d.x, d.y, d.z, this.sun * this.halo); d.lerp(own.fromArray(MOODS[this.name].moonDir), this.sun); this.goal[0] = d.x; this.goal[1] = d.y; this.goal[2] = d.z; }
    if (this.lag) this.now.to(this.goal, this.lag, dt); const x = this.now.x; let i = 0; const v = u => { u.value.set(x[i], x[i + 1], x[i + 2]); i += 3; };
    v(G.uMoonDir); G.uMoonDir.value.normalize(); v(G.uMoonCol); G.uMoonAng.value = x[i++]; v(G.uZenith); v(G.uHorizon); v(G.uGround); v(G.uGlow); G.uFog.value.set(x[i], x[i + 1], x[i + 2], x[i + 3]); i += 4;
    for (let b = 0; b < 3; b++, i += 8) {
      const d = G.uBoxDir.value[b].set(x[i], x[i + 1], x[i + 2]).normalize(); right.crossVectors(UP, d); if (right.lengthSq() < 1e-4) right.set(1, 0, 0); right.normalize();
      G.uBoxU.value[b].copy(right).multiplyScalar(x[i + 3]); G.uBoxV.value[b].crossVectors(d, right).multiplyScalar(x[i + 4]); G.uBoxCol.value[b].set(x[i + 5], x[i + 6], x[i + 7]);
    }
    const { uMoonAt, uGlade } = this.engine.lacquer.uniforms; if (this.moonAt) { uMoonAt.value.set(...this.moonAt, RADIUS); uGlade.value.copy(G.uMoonCol.value).multiplyScalar(Math.max(.5, 1.6 * this.halo)); } // a broken moon lights the water less than a whole one
    const s = this.engine.sky.uniforms, p = this.post.params; s.uStars.value = x[i++]; s.uClouds.value = x[i++]; p.exposure = x[i++]; p.autoExposure = x[i++]; p.saturation = x[i++]; p.vignette = x[i++]; p.grain = x[i++]; p.bloom = x[i];
  }
}

import * as THREE from 'three';
import { Slab } from '../sim/slab.js';
import { ShardSet, FREE, HIDDEN, REST } from '../sim/shards.js';
import { PAINT } from '../render/ceramic.js';
import { smooth, swell, clamp } from '../core/motion.js';

export const FOV = 28, HEIGHT = 2.1, CENTRE = new THREE.Vector3(0, 1.34, 0); // what the browser window shows of the slab, in metres
const DIST = HEIGHT / 2 / Math.tan(FOV * Math.PI / 360), PAPER = [1, .98, .93];
const COS = Array.from({ length: 16 }, (_, a) => Math.cos(a * Math.PI / 8));
const triangulate = p => THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q.x, q.y)), []);
const UP = new THREE.Vector3(0, 1, 0), FRONT = new THREE.Vector3(0, 0, 1), FACE_UP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), q = new THREE.Quaternion(), o = new THREE.Vector3(), d = new THREE.Vector3();

/** The web page, in porcelain. Exactly as large as the window, exactly as white, with the same words at the same place. */
export class Page {
  constructor(world) { this.w = world; this.object = new THREE.Group(); this.flat = 1; this.flatGoal = 1; this.touches = []; this.wave = null; this.afloat = []; this.shade = new THREE.Vector4(0, 0, 1, 0); this.near = 0; /* the shadow of whatever stands behind it, 1: against it */ }

  static view = { eye: new THREE.Vector3(0, CENTRE.y, DIST), look: CENTRE, fov: FOV, exact: true, fstop: 11, lag: 2.5 };

  /** Lay the slab behind the DOM page. Called again when the window changes before the first touch. `past`: seed and blows of an earlier visit, mended since. */
  fit(past = this.past, key = 'page') {
    const { w } = this, { w: W, h: H } = w.view, m = HEIGHT / H, L = this.label = w.ui.drawLabel(key, Math.min(4, devicePixelRatio * 2)), y = r => (H / 2 - r.y - r.h / 2) * m, x = r => (r.x + r.w / 2 - W / 2) * m;
    this.size = [Math.max(W * m * 1.3, 5.4), 2.62]; this.words = L.words.map(r => ({ x: x(r), y: y(r), w: r.w * m, h: r.h * m })); this.tex?.dispose();
    this.tex = Object.assign(new THREE.CanvasTexture(L.canvas), { colorSpace: THREE.NoColorSpace, generateMipmaps: false, minFilter: THREE.LinearFilter, anisotropy: 8 }); this.box = new THREE.Vector4(x(L.rect), y(L.rect), L.rect.w * m, L.rect.h * m);
    this.past = past; this.slab = new Slab(...this.size, this.words, this.seed = past?.seed ?? Math.random() * 1e9 | 0); if (past) { past.touches.forEach((t, k) => this.#blow(k, ...t, -100)); this.slab.heal(-50); this.flat = this.flatGoal = .45; } this.build();
  }
  #blow(k, x, y, time) { const { slab } = this; slab.touch(x, y, time, [{ rays: 9, reach: .26, duration: .13 }, { rays: 9, reach: .95, wake: .45, duration: .22 }, { rays: 11, reach: 1.6, wake: 3, duration: .16 }][k]); slab.refine(...[[1, 9], [.012, 50, .2, .5], []][k]); if (k === 2) slab.release(); }

  build(opts) {
    const old = this.set, flat = old?.mat.main.uniforms.uFlat.value ?? new THREE.Vector4(...PAPER, this.flat); if (old) { old.object.removeFromParent(); this.old?.dispose(); this.old = old; } // kept until the next one: three deletes the programs of a material nobody uses, and compiles them again in the middle of a blow
    const s = this.set = new ShardSet(this.slab.build(triangulate, opts), { mode: PAINT.PAGE, seed: 5, ceramic: { uLabel: { value: this.tex }, uPage: { value: this.box }, uFlat: { value: flat }, uShade: { value: this.shade }, uThin: { value: .35 }, uGilt: { value: 1 }, uSize: { value: .16 } }, seam: { uSeam: { value: new THREE.Vector4(.0060, .0034, 1.1, 14) }, uSize: { value: .16 } } });
    this.spans = this.lost = null; s.root.p.copy(CENTRE); s.now = this.w.now; s.mend(); this.object.add(s.object); this.w.wire(s, .35); return s;
  }

  /** Where the visitor's hand meets the slab, in slab coordinates. */
  hit(x, y) { this.w.rig.ray(x, y, o, d); const t = -o.z / d.z; return [o.x + d.x * t - CENTRE.x, o.y + d.y * t - CENTRE.y]; }

  /** One more blow. The first opens a star, the second runs across the page, the third brings it down. */
  touch([x, y]) {
    const { w } = this, k = this.touches.length, T = w.now; if (k > 2) return; this.touches.push([x, y]);
    this.#blow(k, x, y, T);
    const s = this.build({ bevel: .0016, bleed: [.17, .34, .5][k] }), b = s.bias = new Float32Array(s.n * 6), p = CENTRE; s.hot.fill(1); s.awake = true;
    for (let i = 0; i < s.n; i++) { const f = [.35, 1, 1.6][k] * Math.exp(-Math.hypot(s.C[i * 3] - x, s.C[i * 3 + 1] - y) * 1.3); for (let c = 0; c < 6; c++) b[i * 6 + c] = (s.R[(i * 7 + c) % s.R.length] - .5) * f * (c < 2 ? .0006 : c === 2 ? .0035 : c === 5 ? .001 : .011); }
    s.shake(p.x + x, p.y + y, 0, [.05, .22, .5][k], [.8, 1.8, 3][k]); this.flatGoal = [.55, .12, 0][k];
  }

  /** Let go: a wave of release runs out from the last blow. */
  fall() { const [x, y] = this.touches.at(-1), s = this.set; s.bias = null; this.wave = { x: x + CENTRE.x, y: y + CENTRE.y, r: .05 }; for (let i = 0; i < s.n; i++) s.buoy[i] = s.R[i * 4 + 1] < .5 && !s.asset.meta.words.includes(i) ? .4 : 1; }

  /** The end of the story: standing again, every crack filled with gold that runs out from the first blow. The word the sea kept is solid gold: it now says the opposite. */
  restore(delay = 1.2) {
    this.gone = false; this.wave = null; this.afloat = []; this.pushed = null; this.flat = this.flatGoal = .4; const s = this.build({ bevel: .0016, gold: true }), [x, y] = this.touches[0] ?? [0, 0]; s.bias = null; s.mend(delay); s.seamMat.uniforms.uFlow.value.set(x, y, 0, 2.4); s.seamMat.uniforms.uSeam.value.set(.0062, .0034, 1.1, 14);
    this.opening = 0; this.centre = null; this.object.visible = true; return s;
  }
  /** Not broken this time: it opens along the gold, like a flower around the visitor's finger. */
  open(at) {
    const s = this.set; this.centre = at; s.bias = new Float32Array(s.n * 6); s.hot.fill(1); s.awake = true; this.opening = 1e-6; this.flatGoal = 0;
  }
  #unfold(dt) {
    const { set: s, centre: [cx, cy] } = this, b = s.bias; this.opening += dt; s.hot.fill(1); s.awake = true; s.mat.main.uniforms.uLume.value.x = .75 * smooth(0, 1.1, this.opening); for (let i = 0; i < s.n; i++) {
      const x = s.C[i * 3] - cx, y = s.C[i * 3 + 1] - cy, d = Math.hypot(x, y) + 1e-4, r = s.R[i * 4], k = smooth(0, 2.6 + r * .8, this.opening - d * .85), j = i * 6, out = k * (.9 + .5 * r) * (1.5 - .45 * Math.min(d, 2)), ux = x / d, uy = y / d;
      b[j] = ux * out; b[j + 1] = uy * out; b[j + 2] = -k * (1 - k) * 1.4 + k * k * .55 * (s.R[i * 4 + 1] - .3); b[j + 3] = -uy * k * (1.2 + r * .7); b[j + 4] = ux * k * (1.2 + r * .7); b[j + 5] = (s.R[i * 4 + 2] - .5) * k;
    }
  }

  /** After the fall the words drift together, side by side on one line: [[word, how far off the line, turn]]. */
  gather(list, z = .10, gap = .014) {
    const { C, asset: { meta } } = this.set, S = this.spans ??= this.#reach(), row = list.filter(([w]) => meta.words[w] !== undefined).map(([w, off, turn]) => { const i = meta.words[w]; return { i, z: z + off + this.words[w].y - C[i * 3 + 1], turn, a: -S[i * 16 + 8], b: S[i * 16] }; });
    this.half = row.reduce((s, r) => s + r.b - r.a + gap, -gap) / 2; let x = -this.half; for (const r of row) { r.x = x - r.a; x += r.b - r.a + gap; } this.afloat = row;
  }

  /** The sea keeps one word. One end dips first, then the lacquer closes over it. */
  drown(word) {
    const { set: s } = this, i = s.asset.meta.words[word]; if (i === undefined) return; this.afloat = this.afloat.filter(a => a.i !== i); this.lost = { i, t: 0, p: s.at(i, new THREE.Vector3()), q: new THREE.Quaternion().fromArray(s.D, i * 8 + 4) };
  }
  #sink(dt) {
    const l = this.lost; l.t = Math.min(1, l.t + dt / 3); this.set.place(l.i, l.p.x, l.p.y - .20 * swell(l.t), l.p.z, q.setFromAxisAngle(FRONT, .30 * smooth(0, .5, l.t)).multiply(l.q), l.t < 1 ? REST : HIDDEN); this.w.sea.impulse(l.p.x - .1 + .2 * l.t, l.p.z, .05, -.05 * dt * 60 * (1 - l.t)); if (l.t === 1) this.lost = null;
  }

  /** How far every plate reaches from its centre, in sixteen directions. */
  #reach() {
    const { aPos, aShard, aInfo } = this.set.asset, S = new Float32Array(this.set.n * 16);
    for (let k = 0; k < aShard.length; k++) if (!aInfo[k * 4]) for (let a = 0; a < 16; a++) { const r = aPos[k * 3] * COS[a] + aPos[k * 3 + 1] * COS[a + 12 & 15], o = aShard[k] * 16 + a; if (r > S[o]) S[o] = r; } // the glazed face is enough
    return S;
  }
  /** The same for plate i towards (x, z), as it lies. */
  #span(i, x, z) {
    d.set(x, 0, z).applyQuaternion(q.fromArray(this.set.D, i * 8 + 4).conjugate()); return (this.spans ??= this.#reach())[i * 16 + (Math.round(Math.atan2(d.y, d.x) * 8 / Math.PI) & 15)];
  }

  /** Like ice on a lake: floating plates push one another aside, and leave the label and the bird a pool of black to lie in. */
  #jostle(dt) {
    const s = this.set, { D, mode, wet, radius, n, buoy } = s, words = new Set(s.asset.meta.words), ice = []; for (let i = 0; i < n; i++) if (buoy[i] === 1 && !words.has(i) && (mode[i] === REST || (mode[i] === FREE && wet[i]))) ice.push(i);
    for (const i of ice) {
      const x = D[i * 8], z = D[i * 8 + 2]; let u = 0, v = 0;
      for (const j of ice) { const dx = x - D[j * 8], dz = z - D[j * 8 + 2], r = (radius[i] + radius[j]) * .7, q = dx * dx + dz * dz; if (j !== i && q < r * r) { const e = Math.sqrt(q) + 1e-4, k = (r - e) / e * .5; u += dx * k; v += dz * k; } }
      let pools = 0; for (const [half, at, wide] of [[0, -.42, .27], [this.half - .06, .10, .19]]) { // the crowd never pushes anyone into a pool: people are reading
        const a = x - clamp(x, -half, half), b = z - at, l = Math.hypot(a, b) + 1e-4, out = l > wide + radius[i] ? 0 : wide + this.#span(i, -a, -b) - l; if (out > 0) { const k = (Math.max(0, -(u * a + v * b) / l) + out * 2 + .05) / l; u += a * k; v += b * k; pools++; }
      }
      if (pools > 1) u += Math.sign(x) * .3; // caught between the two: sideways
      s.tide(i, x + u, z + v, null, dt, 2.2);
    }
  }

  update(dt, now, pull, real) {
    const s = this.set; if (!s || this.gone) return; this.flat += (this.flatGoal - this.flat) * (1 - Math.exp(-real * 2.4)); s.mat.main.uniforms.uFlat.value.w = this.flat < .004 ? 0 : this.flat;
    const h = this.shade; h.w += (this.near - h.w) * (1 - Math.exp(-real * (this.near > h.w ? 14 : 3))); h.z = .46 - .30 * h.w; // the closer, the smaller and the darker
    const v = this.wave; if (v && v.r < 4) { v.r += dt * 6.5; s.burst(v.x, v.y, .28, .5 + 4.2 * Math.exp(-v.r / .5), v.r, .22); for (let i = 0; i < s.n; i++) if (s.mode[i] === FREE && !this.pushed?.[i]) { (this.pushed ??= new Uint8Array(s.n))[i] = 1; const r = s.R[i * 4 + 3], f = smooth(.3, 1.4, v.r); s.V[i * 3 + 2] += f * (r * 2.1 - .35); s.V[i * 3 + 1] += f * .3; s.A[i * 3] += f * (r - .3) * 5; } }
    if (this.opening) this.#unfold(dt);
    if (this.lost) this.#sink(dt); if (this.afloat.length) this.#jostle(dt); for (const a of this.afloat) s.tide(a.i, a.x, a.z, q.setFromAxisAngle(UP, a.turn).multiply(FACE_UP), dt); // floating things find each other
    s.update(dt, now);
  }
  dispose() { this.old?.dispose(); this.set?.dispose(); this.tex?.dispose(); this.object.removeFromParent(); }
}

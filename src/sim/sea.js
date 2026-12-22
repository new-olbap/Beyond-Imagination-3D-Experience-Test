import * as THREE from 'three';
import { pass, run, target } from '../core/fsq.js';

// The lacquer sea: a thick liquid (waves) carrying a crisp floating film (gold), on a square window of the world.
// Metres, seconds, y up, rest level y = 0. Everything scales with the window, so 15 m and 500 m seas move alike.

const H = 1 / 120;                                   // wave substep
const SPEED = .42, VISCOSITY = 1.2e-3, WAVE_DRAG = .1; // c = SPEED √side, ν = VISCOSITY c side, 1/s
const DRAG = .4, YIELD = 4e-4, THICKNESS = 3e-5, SWIRL = 1.1, PUSH = .6; // film flow: 1/s, side/s², viscosity side²/s, confinement, share of the wave drift
const SPREAD = 3, THIN = .01, THICK = 3, FLAKES = 150; // film thicker than 1 spreads (1/s); it wears off (1/s); thickest pour; flakes across the window, about
const EDGE = .3, SHARP = .5, REUSE = .022;                                    // shown from this thickness; steepening; share of the window the film travels between two bakes

export const SEA_GLSL = /* glsl */`
uniform highp sampler2D uSeaWave, uSeaGold;
uniform highp vec4 uSeaWindow;
highp vec2 seaUv(highp vec2 xz) { return (xz - uSeaWindow.xy) * uSeaWindow.z + .5; }
highp float seaEdge(highp vec2 uv) { highp vec2 e = smoothstep(0., .06, .5 - abs(uv - .5)); return e.x * e.y; }
// Cubic B-spline in 4 bilinear taps: a mirror shows every kink of a bilinear slope.
highp vec4 seaSpline(highp sampler2D t, highp vec2 uv) {
  highp vec2 n = vec2(textureSize(t, 0)), p = uv * n - .5, f = fract(p), g = 1. - f;
  highp vec2 w0 = g * g * g / 6., w1 = 2. / 3. - .5 * f * f * (2. - f), w3 = f * f * f / 6., a = w0 + w1, b = 1. - a;
  p = floor(p) + .5;
  highp vec2 l = (p - 1. + w1 / a) / n, r = (p + 1. + w3 / b) / n;
  return a.y * (a.x * textureLod(t, l, 0.) + b.x * textureLod(t, vec2(r.x, l.y), 0.))
       + b.y * (a.x * textureLod(t, vec2(l.x, r.y), 0.) + b.x * textureLod(t, r, 0.));
}
// (height, dh/dx, dh/dz, dh/dt), zero outside the window. Vertex and fragment shaders.
highp vec4 seaSample(highp vec2 xz) { highp vec2 uv = seaUv(xz); return seaSpline(uSeaWave, uv) * seaEdge(uv); }
// Gold cover 0..1. Close up the film edge is re-cut at pixel size, far away the mipmapped cover is used.
highp float seaGoldGrad(highp vec2 xz, highp vec2 dx, highp vec2 dy) {
  highp vec2 uv = seaUv(xz); dx *= uSeaWindow.z; dy *= uSeaWindow.z;
  highp float px = max(length(dx), length(dy)) * float(textureSize(uSeaGold, 0).x), w = clamp(.4 * px, .02, .25);
  highp float near = smoothstep(${EDGE} - w, ${EDGE} + w, seaSpline(uSeaGold, uv).r);
  return mix(near, textureGrad(uSeaGold, uv, dx, dy).g, smoothstep(.6, 1.6, px)) * seaEdge(uv);
}
#define seaGold(xz) seaGoldGrad(xz, dFdx(xz), dFdy(xz))
`;

// Catmull-Rom in 5 bilinear taps. Leaves the range of the taps in lo/hi and the slope per texel in slope.
const CUBIC = /* glsl */`
vec4 lo, hi; vec2 slope;
vec4 cubic(sampler2D s, vec2 uv) {
  vec2 n = vec2(textureSize(s, 0)), p = uv * n - .5, f = fract(p);
  vec2 w0 = -.5 * f * (1. - f) * (1. - f), w3 = -.5 * f * f * (1. - f), w = 1. - w0 - w3;
  p = floor(p) + .5;
  vec2 m = (p + f * (.5 + f * (2. - 1.5 * f)) / w) / n, a = (p - 1.) / n, b = (p + 2.) / n;
  vec4 C = textureLod(s, m, 0.), L = textureLod(s, vec2(a.x, m.y), 0.), R = textureLod(s, vec2(b.x, m.y), 0.),
       B = textureLod(s, vec2(m.x, a.y), 0.), T = textureLod(s, vec2(m.x, b.y), 0.);
  lo = min(C, min(min(L, R), min(B, T))); hi = max(C, max(max(L, R), max(B, T)));
  slope = vec2(R.x - L.x, T.x - B.x) / 3.;
  vec2 x = vec2(w0.x, w3.x) * w.y, y = vec2(w0.y, w3.y) * w.x; float c = w.x * w.y;
  return (C * c + L * x.x + R * x.y + B * y.x + T * y.y) / (c + x.x + x.y + y.x + y.y);
}
`;
// uFrom maps this window's uv to the one a field was last written for: old uv = uv * x + yz. Outside of the old window there
// was nothing: without the masks a splat that touched its border would be dragged along behind a moving window.
const FROM = /* glsl */`uniform vec4 uFrom; vec2 from(vec2 uv) { return uv * uFrom.x + uFrom.yz; }
float inside(vec2 uv) { vec2 e = smoothstep(0., .03, .496 - abs(uv - .5)); return e.x * e.y; }
`;

const ZERO = 'void main() { o = vec4(0.); }';
const MOVE = `${CUBIC}${FROM}uniform sampler2D uS; void main() { vec2 q = from(vUv); o = cubic(uS, q) * inside(q); }`;

// State: height (m), rise per substep (m).
const WAVE = /* glsl */`
uniform sampler2D uS; uniform vec4 uK; // (c H / dx)², ν H / dx², drag, border
vec2 S(int x, int y) { return texelFetch(uS, clamp(ivec2(gl_FragCoord.xy) + ivec2(x, y), ivec2(0), textureSize(uS, 0) - 1), 0).xy; }
void main() {
  vec2 c = S(0, 0), l = (4. * (S(1, 0) + S(-1, 0) + S(0, 1) + S(0, -1)) + S(1, 1) + S(-1, 1) + S(1, -1) + S(-1, -1) - 20. * c) / 6.;
  vec2 e = max(vec2(0.), abs(vUv - .5) - .38) / .12;
  float keep = 1. - uK.w * min(1., dot(e, e)), w = (c.y + dot(uK.xy, l)) * uK.z * keep;
  o = vec4((c.x + w) * keep, w, 0., 1.);
}`;
const PACK = /* glsl */`
uniform sampler2D uS; uniform vec3 uK; // time since the last substep / H, 1 / 2dx, 1 / H
vec2 S(int x, int y) { return texelFetch(uS, clamp(ivec2(gl_FragCoord.xy) + ivec2(x, y), ivec2(0), textureSize(uS, 0) - 1), 0).xy; }
float h(int x, int y) { return dot(S(x, y), vec2(1., uK.x)); }
void main() { vec2 c = S(0, 0); o = vec4(c.x + c.y * uK.x, (h(1, 0) - h(-1, 0)) * uK.y, (h(0, 1) - h(0, -1)) * uK.y, c.y * uK.z); }`;

// Film flow (m/s): self-advection, vorticity confinement, drag and a yield stress that really stops it.
const FLOW = /* glsl */`${CUBIC}${FROM}
uniform sampler2D uV; uniform vec4 uK; uniform float uNu; // dt / old side, confinement dt, drag, yield dt; viscosity dt / cell²
#define V(i, j) textureOffset(uV, q, ivec2(i, j)).xy
void main() {
  vec2 q = from(vUv), c = V(0, 0), n = V(1, 1), m = V(-1, 1), s = V(1, -1), t = V(-1, -1);
  vec2 e = V(1, 0), l = V(-1, 0), u = V(0, 1), d = V(0, -1);
  float w = e.y - l.y - u.x + d.x;
  vec2 g = vec2(abs(V(2, 0).y - c.y - n.x + s.x) - abs(c.y - V(-2, 0).y - m.x + t.x),
                abs(n.y - m.y - V(0, 2).x + c.x) - abs(s.y - t.y - c.x + V(0, -2).x));
  g /= length(g) + .02 * abs(w) + 1e-5;
  vec2 v = cubic(uV, q - c * uK.x).xy + uNu * (e + l + u + d - 4. * c) + uK.y * w * vec2(g.y, -g.x);
  v *= max(0., uK.z - uK.w / max(length(v), 1e-6)) * inside(vUv) * inside(q);
  o = vec4(v, 0., 1.);
}`;
const DIVERGENCE = /* glsl */`${FROM}
uniform sampler2D uV, uP, uGold; uniform vec4 uShown; uniform float uK; // window of the visible film; cell size * SPREAD
#define V(i, j) textureOffset(uV, vUv, ivec2(i, j))
void main() {
  float d = .5 * (V(1, 0).x - V(-1, 0).x + V(0, 1).y - V(0, -1).y);
  o = vec4(texture(uP, from(vUv)).x, d - uK * max(0., textureLod(uGold, vUv * uShown.x + uShown.yz, 2.).r - 1.), 0., 1.);
}`;
const PRESSURE = /* glsl */`
uniform sampler2D uP;
float P(int x, int y) { return texelFetch(uP, clamp(ivec2(gl_FragCoord.xy) + ivec2(x, y), ivec2(0), textureSize(uP, 0) - 1), 0).x; }
void main() { float d = texelFetch(uP, ivec2(gl_FragCoord.xy), 0).y; o = vec4(.25 * (P(1, 0) + P(-1, 0) + P(0, 1) + P(0, -1) - d), d, 0., 1.); }`;
const PROJECT = /* glsl */`
uniform sampler2D uP, uV;
#define P(i, j) textureOffset(uP, vUv, ivec2(i, j)).x
void main() { o = vec4(texture(uV, vUv).xy - .5 * vec2(P(1, 0) - P(-1, 0), P(0, 1) - P(0, -1)), 0., 1.); }`;

// Deferred advection. The film is not resampled every frame (that is what blurs it): the drift map says how far (m) the
// matter now at a point has come since the film texture was last baked, and one bicubic lookup goes straight back there.
// Its z is the log of how much that matter has spread meanwhile, so that thick gold thins exactly as it covers more.
const DRIFT = /* glsl */`${FROM}
uniform sampler2D uV, uD, uWave, uGold; uniform vec4 uK; // dt, dt / side, keep the old map, wave push
vec2 vel(vec2 uv) { vec4 w = texture(uWave, uv); return texture(uV, uv).xy - uK.w * w.w * w.yz; }
void main() {
  vec2 v = vel(vUv); v = vel(vUv - .5 * v * uK.y);
  vec2 q = from(vUv - v * uK.y);
  o = vec4(v, ${SPREAD.toFixed(1)} * max(0., textureLod(uGold, q, 2.).r - 1.), 0.) * uK.x + uK.z * texture(uD, q);
}`;
const BAKE = /* glsl */`${CUBIC}${FROM}
uniform sampler2D uRef, uD; uniform vec2 uK; uniform vec3 uCells; // age of the baked film (s), steepening; its uv to flakes, which stay put in the world
uvec2 pcg(uvec2 v) { v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; return v ^ (v >> 16u); }
float wear(vec2 p) { // leaf cracks along cells, then each flake lets go in its own time
  p += .45 * sin(p.yx * .9) + .2 * sin(p.yx * 2.3 + 1.); vec2 i = floor(p); float d1 = 9., d2 = 9., t = 0.;
  for (int k = 0; k < 9; k++) {
    vec2 c = i + vec2(k % 3 - 1, k / 3 - 1), h = vec2(pcg(uvec2(ivec2(c)))) / 4294967296.; float d = length(c + h - p);
    if (d < d1) { d2 = d1; d1 = d; t = fract(h.x * 57.31 + h.y * 113.7); } else d2 = min(d2, d);
  }
  return mix(2.6, .6 + t, smoothstep(0., .3, d2 - d1));
}
void main() {
  vec4 d = texture(uD, vUv); vec2 q = from(vUv) - d.xy * uFrom.w;
  float f = cubic(uRef, q).x, range = hi.x - lo.x + 1e-4, e = length(slope);
  f = clamp(f + (2. * (f - lo.x) / range - 1.) * uK.y * e * max(0., 1. - 3. * e / range), lo.x, hi.x); // steepen soft edges, but leave a ramp of 3 texels so that curves stay round
  f = min(f, ${THICK.toFixed(1)}) * exp(-d.z); vec2 b = abs(q - .5); if (max(b.x, b.y) > .4965) f = 0.;
  if (f > 0.) f = max(0., f - ${THIN} * uK.x * wear(q * uCells.x + uCells.yz)) * inside(vUv);
  o = vec4(f, smoothstep(${EDGE - .15}, ${EDGE + .15}, f), 0., 1.);
}`;

const plane = new THREE.PlaneGeometry(2, 2, 4, 4), camera = new THREE.Camera();
const SPLAT = /* glsl */`
precision highp sampler2D; in vec3 position; in vec4 a, b; flat out vec4 A, B; out vec2 X;
uniform vec4 uSeaWindow;
#ifdef WARP
uniform sampler2D uD; uniform vec4 uFrom;
#endif
void main() {
  A = a; B = b; X = a.xy + position.xy * a.z;
  vec2 uv = (X - uSeaWindow.xy) * uSeaWindow.z + .5;
  #ifdef WARP
  uv = uv * uFrom.x + uFrom.yz - textureLod(uD, uv, 0.).xy * uFrom.w; // draw where the film came from
  #endif
  gl_Position = vec4(uv * 2. - 1., 0., 1.);
}`;
/** Instanced blended quads: a = (x, z, half size, ·), b = free. */
class Splats {
  constructor(max, fs, uniforms, { over = false, defines = {} } = {}) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = plane.index; g.setAttribute('position', plane.attributes.position);
    this.data = new THREE.InstancedInterleavedBuffer(new Float32Array(max * 8), 8).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('a', new THREE.InterleavedBufferAttribute(this.data, 4, 0));
    g.setAttribute('b', new THREE.InterleavedBufferAttribute(this.data, 4, 4));
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms, defines, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: over ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
      vertexShader: SPLAT, fragmentShader: `precision highp float; flat in vec4 A, B; in vec2 X; out vec4 o;\n${fs}`,
    });
    const mesh = new THREE.Mesh(g, this.material); mesh.frustumCulled = false;
    this.geometry = g; this.scene = new THREE.Scene().add(mesh); this.max = max; this.n = 0;
  }
  push(...v) { if (this.n < this.max) this.data.array.set(v, 8 * this.n++); }
  draw(renderer, to) {
    if (!this.n) return;
    this.data.needsUpdate = true; this.geometry.instanceCount = this.n; this.n = 0;
    renderer.setRenderTarget(to); renderer.render(this.scene, camera);
  }
}

// Vertical kick without net volume: a dimple with its own rim.
const IMPULSE = 'void main() { vec2 d = (X - A.xy) / A.z * 3.; float q = dot(d, d); o = vec4(0., A.w * (1. - q) * exp(-q), 0., 0.); }';
const STIR = 'void main() { vec2 d = (X - A.xy) / A.z * 2.4; float w = A.w * exp(-dot(d, d)); o = vec4(B.xy * w, 0., w); }';
const POUR = 'void main() { o = vec4(A.w * smoothstep(1., B.x, length(X - A.xy) / A.z), 0., 0., 0.); }';

const make = (fs, names) => pass(fs, Object.fromEntries(names.split(' ').map(n => [n, { value: null }])));

export class Sea {
  /** quality 0..1 only selects resolutions. */
  constructor(renderer, quality = 1) {
    const n = 256 + 64 * Math.round(4 * THREE.MathUtils.clamp(quality, 0, 1)), m = n / 2;
    const F = ['EXT_float_blend', 'OES_texture_float_linear'].every(e => renderer.extensions.has(e)) ? THREE.FloatType : THREE.HalfFloatType;
    const pair = (size, type, o) => [0, 1].map(() => target(size, size, { format: THREE.RGFormat, type, ...o }));
    this.renderer = renderer;
    this.wave = pair(n, F); this.surface = target(n, n);
    this.flow = pair(m, THREE.HalfFloatType); this.press = pair(m, THREE.FloatType, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.drift = pair(m, THREE.HalfFloatType, { format: THREE.RGBAFormat });
    this.gold = pair(2 * n, THREE.HalfFloatType, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 });
    const uSeaWindow = { value: new THREE.Vector4(0, 0, 1 / 30, 30) };
    /** Share these with your material. uSeaWindow = (cx, cz, 1 / side, side). */
    this.uniforms = { uSeaWave: { value: this.surface.texture }, uSeaGold: { value: this.gold[0].texture }, uSeaWindow };
    this.m = {
      zero: make(ZERO, 'x'), move: make(MOVE, 'uS uFrom'), wave: make(WAVE, 'uS uK'), pack: make(PACK, 'uS uK'),
      flow: make(FLOW, 'uV uK uNu uFrom'), divergence: make(DIVERGENCE, 'uV uP uGold uK uFrom uShown'), pressure: make(PRESSURE, 'uP'),
      project: make(PROJECT, 'uP uV'), drift: make(DRIFT, 'uV uD uWave uGold uK uFrom'), bake: make(BAKE, 'uRef uD uK uCells uFrom'),
    };
    this.warp = { uSeaWindow, uD: { value: null }, uFrom: { value: null } };
    this.impulses = new Splats(256, IMPULSE, { uSeaWindow });
    this.stirs = new Splats(256, STIR, { uSeaWindow }, { over: true });
    this.pours = new Splats(256, POUR, this.warp, { defines: { WARP: 1 } });
    this.setWindow(0, 0, 30);
    this.clear();
  }

  get programs() { return [...Object.values(this.m), this.impulses.material, this.stirs.material, this.pours.material]; }

  /** Square of the world being simulated. Takes effect in the next step(); a pure translation is an exact texel shift. */
  setWindow(cx, cz, side) {
    const cell = side / this.flow[0].width, w = [Math.round(cx / cell) * cell, Math.round(cz / cell) * cell, side];
    if (!this.win || w.some((v, i) => v !== this.win[i])) this.win = w;
  }
  /** Kick the surface at `strength` m/s (negative = down, like something falling in). */
  impulse(x, z, radius, strength) {
    const r = Math.max(radius, 2 * this.win[2] / this.wave[0].width); // never thinner than the grid, same momentum
    this.impulses.push(x, z, 3 * r, strength * H * (radius / r) ** 2);
    this.#rise(Math.abs(strength) * radius / this.#speed());
  }
  /** Lay `amount` layers of gold (1 = a full film; more spreads and pushes what is there aside), flowing at (vx, vz) m/s. */
  pour(x, z, radius, amount, vx = 0, vz = 0) {
    const texel = this.win[2] / this.gold[0].width, r = Math.max(radius, 2.4 * texel); // a thinner thread breaks into beads
    this.pours.push(x, z, r + texel, amount, 1 - 2 * texel / (r + texel));
    this.life = 1.7 / THIN;
    this.stir(x, z, radius, vx, vz);
    this.speed = Math.max(this.speed, SPREAD * radius);
  }
  /** Drag the film along like a hand moving at (vx, vz) m/s. */
  stir(x, z, radius, vx, vz) {
    const v = Math.hypot(vx, vz), r = Math.max(radius, 1.5 * this.win[2] / this.flow[0].width);
    if (v) { this.stirs.push(x, z, 2.4 * r, Math.min(1, radius / r), vx, vz); this.speed = Math.max(this.speed, v); }
  }
  step(dt) {
    dt = Math.min(dt, .05); // a stall slows the sea down for a moment, it never blows it up
    if (!(dt > 0)) return;
    const { renderer: r, m, win, uniforms: u } = this, side = win[2], moved = win !== this.shown;
    const back = r.getRenderTarget(), autoClear = r.autoClear;
    r.autoClear = false;
    if (moved) { u.uSeaWindow.value.set(win[0], win[1], 1 / side, side); this.shown = win; }

    const waves = this.height > 3e-6 * side;
    if (waves) {
      const c = this.#speed(), n = this.wave[0].width, C = Math.min(.5, (c * H * n / side) ** 2);
      if (this.wave.win !== win) { this.#run(m.move, { uS: this.wave[0], uFrom: this.#from(this.wave) }, this.wave[1]); this.wave.reverse(); }
      this.wave.win = win;
      this.impulses.draw(r, this.wave[0]);
      this.clock += dt / H;
      const uK = [C, Math.min(.5 * (.74 - C), VISCOSITY * c * H * n * n / side), Math.exp(-WAVE_DRAG * H), 58 * c * H / side];
      for (; this.clock > .999; this.clock--) { this.#run(m.wave, { uS: this.wave[0], uK }, this.wave[1]); this.wave.reverse(); }
      this.#run(m.pack, { uS: this.wave[0], uK: [this.clock, .5 * n / side, 1 / H] }, this.surface);
      this.height *= Math.exp(-(WAVE_DRAG + 3 * c / side) * dt); // drag, and what leaves through the borders
    }

    const flows = this.speed > 1e-5 * side;
    if (flows) {
      const cells = this.flow[0].width, drag = Math.exp(-DRAG * dt);
      this.#run(m.flow, { uV: this.flow[0], uFrom: this.#from(this.flow), uK: [dt / this.flow.win[2], SWIRL * cells / 512 * dt, drag, YIELD * side * dt], uNu: Math.min(.2, THICKNESS * cells * cells * dt) }, this.flow[1]);
      this.flow.reverse(); this.flow.win = win;
      this.stirs.draw(r, this.flow[0]);
      this.#run(m.divergence, { uV: this.flow[0], uP: this.press[0], uGold: u.uSeaGold.value, uFrom: this.#from(this.press), uShown: this.#from(this.drift), uK: side / cells * SPREAD }, this.press[1]);
      this.press.reverse(); this.press.win = win;
      for (let i = cells / 16; i--;) { this.#run(m.pressure, { uP: this.press[0] }, this.press[1]); this.press.reverse(); }
      this.#run(m.project, { uP: this.press[0], uV: this.flow[0] }, this.flow[1]);
      this.flow.reverse();
      this.speed = Math.max(0, this.speed * drag - YIELD * side * dt);
    }

    if (this.life > 0) {
      this.life -= dt; this.age += dt; this.still += dt;
      const fresh = this.pours.n > 0;
      if (flows || waves || fresh || moved || this.still > .25) {
        // The picture on screen becomes the new reference once the film has moved a few texels, or before new gold joins an old one.
        const limit = REUSE * side, [gx, gz, gs] = this.gold.win, reset = this.path > limit || side !== gs || Math.abs(win[0] - gx) + Math.abs(win[1] - gz) > .1 * gs || (fresh && this.age > .5);
        if (reset) { this.gold.reverse(); this.gold.win = this.drift.win; this.age = dt; this.path = 0; }
        this.path += (this.speed + (waves ? .1 * this.#speed() : 0)) * dt;
        this.#run(m.drift, { uV: this.flow[0], uD: this.drift[0], uWave: this.surface, uGold: u.uSeaGold.value, uFrom: this.#from(this.drift), uK: [dt, dt / side, reset ? 0 : 1, PUSH] }, this.drift[1]);
        this.drift.reverse(); this.drift.win = win;
        const uFrom = this.#from(this.gold), [ref, show] = this.gold, [x, z, s] = this.gold.win, k = 2 ** Math.round(Math.log2(FLAKES / s)); // octaves: a slow zoom must not smear the cracks
        this.warp.uD.value = this.drift[0].texture; this.warp.uFrom.value = uFrom;
        ref.texture.mipmapsAutoUpdate = false; this.pours.draw(r, ref); ref.texture.mipmapsAutoUpdate = true;
        this.#run(m.bake, { uRef: ref, uD: this.drift[0], uFrom, uK: [this.age, SHARP * Math.min(1, this.path / limit)], uCells: [s * k, (x - .5 * s) * k, (z - .5 * s) * k] }, show);
        u.uSeaGold.value = show.texture; this.still = 0;
      }
    }
    this.impulses.n = this.stirs.n = this.pours.n = 0;
    r.setRenderTarget(back); r.autoClear = autoClear;
  }

  /** Go on from another sea, whatever its resolution: same waves, same gold. */
  adopt(old) {
    const { renderer: r } = this, back = r.getRenderTarget(), whole = new THREE.Vector4(1, 0, 0, 0);
    for (const k of ['wave', 'flow', 'drift', 'gold']) { old[k].forEach((t, i) => this.#run(this.m.move, { uS: t, uFrom: whole }, this[k][i])); this[k].win = old[k].win; }
    this.#run(this.m.move, { uS: old.surface, uFrom: whole }, this.surface); r.setRenderTarget(back);
    for (const k of ['win', 'height', 'speed', 'life', 'age', 'path', 'still', 'clock']) this[k] = old[k];
    this.uniforms.uSeaGold.value = this.gold[old.gold.findIndex(t => t.texture === old.uniforms.uSeaGold.value)].texture;
  }

  /** Flat, empty sea. */
  clear() {
    const { renderer: r } = this, back = r.getRenderTarget();
    for (const f of [this.wave, this.flow, this.press, this.drift, this.gold, [this.surface]]) { f.win = this.win; for (const t of f) this.#run(this.m.zero, {}, t); }
    r.setRenderTarget(back);
    this.height = this.speed = this.life = this.age = this.path = this.still = this.clock = 0; // bounds of what still moves: at 0 step() costs nothing
    this.impulses.n = this.stirs.n = this.pours.n = 0;
  }
  dispose() {
    for (const t of [...this.wave, ...this.flow, ...this.press, ...this.drift, ...this.gold, this.surface]) t.dispose();
    for (const m of this.programs) m.dispose(); for (const s of [this.impulses, this.stirs, this.pours]) s.geometry.dispose();
  }

  #speed() { return SPEED * Math.sqrt(this.win[2]); }
  #rise(h) { this.height = Math.max(this.height, h); }
  #from({ win: [x, z, side] }) { const [cx, cz, s] = this.win; return [s / side, (cx - x - .5 * (s - side)) / side, (cz - z - .5 * (s - side)) / side, 1 / side]; }
  #run(material, uniforms, to) {
    for (const k in uniforms) material.uniforms[k].value = uniforms[k].texture ?? uniforms[k];
    run(this.renderer, material, to);
  }
}

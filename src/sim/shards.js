import * as THREE from 'three';
import { ceramicMaterial } from '../render/ceramic.js';
import { seamMaterial } from '../render/gold.js';

export const HIDDEN = 0, REST = 1, FREE = 2, CALLED = 3, LOCKED = 4;
export const NEVER = 1e6; // seconds from now
export const LAYER = { MAIN: 0, SHADOW: 1, MIRROR: 2 };
const W = 512, V = THREE.MathUtils, rnd = V.seededRandom, CODE = [-2, -1, -1.4, -1.4]; // what the shader reads for shards that are not mended

/**
 * A broken body: thousands of rigid shards in one draw call, plus the gold that joins them.
 * The CPU owns one transform per shard, the GPU reads them from a texture. Mended shards are stored in the frame of the body, loose ones in the world.
 *   HIDDEN -> not drawn, REST -> lying still, FREE -> ballistic, floats on lacquer,
 *   CALLED -> flies home along a reversible path driven by `pull` (let go and it drifts back), LOCKED -> mended, follows root and rig on a spring.
 */
export class ShardSet {
  /** Sculptures are written with the zone of a triangle on its last corner. True: this context reads it on the first. */
  static first = false;

  constructor(asset, { scale = 1, mode, paint, uv, sway, ceramic = {}, seam = {}, rig = null, shadow = true, mirror = true, seed = 1, seamWidth = .035, seamHeight = .013 }) {
    const m = asset.meta, n = this.n = m.shards, crack = !!asset.aCrack; this.asset = asset; this.scale = scale; this.size = m.medianSize * scale; rnd(seed);
    this.root = { p: new THREE.Vector3(), q: new THREE.Quaternion() }; this.rig = rig; this.now = 0;
    this.V = new Float32Array(n * 3); this.A = new Float32Array(n * 3);                                   // velocity, spin
    this.from = new Float32Array(n * 8);                                                                  // where the call found them
    this.H = new Float32Array(n * 8);                                                                     // home in the body frame: position, -, rotation
    this.O = new Float32Array(n * 6); this.OV = new Float32Array(n * 6); this.hot = new Uint8Array(n); this.met = new Float32Array(n).fill(-9);    // spring offset from home (position, rotation vector); when something last ran into it
    this.bias = null;                                                                                     // where the springs settle: a body can stay a little out of joint
    this.mode = new Uint8Array(n).fill(HIDDEN); this.U = new Float32Array(n); this.rate = new Float32Array(n).fill(.5); this.delay = new Float32Array(n); this.wet = new Uint8Array(n); this.buoy = new Float32Array(n).fill(1);
    this.R = Float32Array.from({ length: n * 4 }, () => rnd());                                           // personal randomness
    this.C = Float32Array.from(asset.centroid, x => x * scale); this.radius = Float32Array.from(asset.radius, x => x * scale); this.N = asset.normal;
    this.locked = 0; this.pull = 0; this.clock = 0; this.awake = true; this.arc = 1; this.reach = null; this.gravity = 9.8; this.ground = null; /* (x, y, z, u): height of what lies below, its speed in u; without it, only the lacquer */ this.float = m.thick * scale * (crack ? .15 : .55); // how high it rides on the lacquer: a slab is measured from its middle, a shard from its glaze
    this.onLock = this.onSplash = null;
    const h = V.ceilPowerOfTwo(Math.ceil(n * 2 / W)), rest = new Float32Array(W * h * 4);
    for (let i = 0; i < n; i++) rest.set([asset.centroid[i * 3] / m.scale, asset.centroid[i * 3 + 1] / m.scale, asset.centroid[i * 3 + 2] / m.scale, this.R[i * 4], asset.normal[i * 3], asset.normal[i * 3 + 1], asset.normal[i * 3 + 2], asset.area[i]], i * 8);
    const tex = d => Object.assign(new THREE.DataTexture(d, W, h, THREE.RGBAFormat, THREE.FloatType), { needsUpdate: true });
    this.D = new Float32Array(W * h * 4); this.tex = tex(this.D); this.restTex = tex(rest); // D: per shard x y z state, qx qy qz qw
    const U = this.uniforms = { uShards: { value: this.tex }, uRest: { value: this.restTex }, uScale: { value: m.scale * scale }, uSize: { value: this.size }, uRaft: { value: new THREE.Vector2(this.float, this.size * .4) }, uSeed: { value: seed * 977 }, uRootP: { value: this.root.p }, uRootQ: { value: this.root.q } };
    const geo = new THREE.BufferGeometry(), shared = asset.gpu ??= {}, at = (k, c, norm) => shared[k] ??= k === 'aUv' ? new THREE.Float16BufferAttribute(asset[k], c) : new THREE.BufferAttribute(asset[k], c, norm); // twelve trees, three sets of buffers
    geo.setAttribute('aPos', at('aPos', 3, true)); geo.setAttribute('aNrm', at('aNrm', 2, true)); geo.setAttribute('aShard', at('aShard', 1, false)); geo.setAttribute('aInfo', at('aInfo', 4, false));
    if (paint) geo.setAttribute('aPaint', at('aPaint', 4, true));
    if (uv) geo.setAttribute('aUv', at('aUv', 2));
    if (crack) geo.setAttribute('aCrack', at('aCrack', 3, false));
    if (ShardSet.first && !shared.index) { const I = asset.index; for (let i = 0; i < I.length; i += 3) { const last = I[i + 2]; I[i + 2] = I[i + 1]; I[i + 1] = I[i]; I[i] = last; } }
    geo.setIndex(at('index', 1, false)); this.geo = geo; this.groups = m.groups;
    const mat = this.mat = ceramicMaterial(mode, { ...U, ...ceramic }, { paint, uv, sway, crack });
    this.mesh = new THREE.Mesh(geo, mat.main); this.object = new THREE.Group().add(this.mesh); this.bound = new THREE.Sphere(this.root.p, Infinity);
    const skin = (material, layer) => { const g = new THREE.BufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); g.setIndex(geo.index); g.setDrawRange(0, m.groups[0]); const o = new THREE.Mesh(g, material); o.layers.set(layer); this.object.add(o); return o; };
    if (shadow) this.caster = skin(mat.depth, LAYER.SHADOW); if (mirror) this.image = skin(mat.image, LAYER.MIRROR); // shadows and reflections only need the glaze
    if (asset.sIndex) {
      const s = new THREE.BufferGeometry(); s.setAttribute('sPos', at('sPos', 3, true)); s.setAttribute('sNrm', at('sNrm', 2, true)); s.setAttribute('sDir', at('sDir', 3, true)); s.setAttribute('sShard', at('sShard', 2, false)); s.setAttribute('sInfo', at('sInfo', 2, true));
      if (crack) s.setAttribute('sBirth', at('sBirth', 1, false));
      s.setIndex(at('sIndex', 1, false));
      this.seamMat = seamMaterial({ ...U, uSeam: { value: new THREE.Vector4(this.size * seamWidth, this.size * seamHeight, .7, 9) }, ...(sway && { uSway: mat.main.uniforms.uSway }), ...seam }, { sway, crack });
      this.seam = new THREE.Mesh(s, this.seamMat); if (mirror) this.seam.layers.enable(LAYER.MIRROR); this.object.add(this.seam); this.gold = false;
    }
    for (const o of this.object.children) { o.geometry.boundingSphere = this.bound; o.matrixAutoUpdate = false; }
    this.detail(4);
    this.home(); for (let i = 0; i < n; i++) { this.D.set(this.H.subarray(i * 8, i * 8 + 8), i * 8); this.D[i * 8 + 3] = -2; }
  }

  /** What is worth drawing. deep: the water sees the inside too. k: 1 glaze, 2 and bevels (all an intact body ever shows), 3 and broken edges, 4 and the inside; share: thick parts first. */
  detail(k, share = 1) { this.level = k; this.share = share; const n = Math.min(k, this.intact ? 2 : 4); let c = 0; for (let i = 0; i < n; i++) c += this.groups[i]; const cut = x => Math.ceil(x * share / 3) * 3; this.geo.setDrawRange(0, share < 1 ? cut(this.groups[0]) : c); for (const o of [this.caster, this.image]) o?.geometry.setDrawRange(0, this.deep && o === this.image ? c : cut(this.groups[0])); }
  /** Before the gold there is nothing to draw between the shards. */
  set gold(on) { if (this.seam) this.seam.userData.gold = this.seam.visible = on; }

  /** Home of every shard in the body frame: rest pose moved by the bones (dual-quaternion blend of up to four). */
  home() {
    const { C, H, n, asset: { bone, boneW }, rig } = this, s = this.scale;
    if (!rig) { for (let i = 0, k = 0; i < n; i++, k += 8) { H[k] = C[i * 3]; H[k + 1] = C[i * 3 + 1]; H[k + 2] = C[i * 3 + 2]; H[k + 7] = 1; } return; }
    rig.pose(rig.params, rig.T, rig.Q); const T = rig.T, B = rig.Q;
    for (let i = 0, k = 0; i < n; i++, k += 8) {
      const x = C[i * 3], y = C[i * 3 + 1], z = C[i * 3 + 2]; let ax = 0, ay = 0, az = 0, aw = 0, dx = 0, dy = 0, dz = 0, dw = 0, rx = 0, ry = 0, rz = 0, rw = 0;
      for (let c = 0; c < 4; c++) {
        let w = boneW[i * 4 + c]; if (w < .002) continue;
        const b = bone[i * 4 + c], qx = B[b * 4], qy = B[b * 4 + 1], qz = B[b * 4 + 2], qw = B[b * 4 + 3], tx = T[b * 3], ty = T[b * 3 + 1], tz = T[b * 3 + 2];
        if (c === 0) { rx = qx; ry = qy; rz = qz; rw = qw; } else if (rx * qx + ry * qy + rz * qz + rw * qw < 0) w = -w;
        ax += w * qx; ay += w * qy; az += w * qz; aw += w * qw; w *= .5;
        dx += w * (tx * qw + ty * qz - tz * qy); dy += w * (ty * qw + tz * qx - tx * qz); dz += w * (tz * qw + tx * qy - ty * qx); dw -= w * (tx * qx + ty * qy + tz * qz);
      }
      const l = 1 / Math.sqrt(ax * ax + ay * ay + az * az + aw * aw); ax *= l; ay *= l; az *= l; aw *= l; dx *= l; dy *= l; dz *= l; dw *= l;
      const cx = 2 * (ay * z - az * y), cy = 2 * (az * x - ax * z), cz = 2 * (ax * y - ay * x);
      H[k] = x + aw * cx + ay * cz - az * cy + 2 * (dx * aw - dw * ax + ay * dz - az * dy) * s; H[k + 1] = y + aw * cy + az * cx - ax * cz + 2 * (dy * aw - dw * ay + az * dx - ax * dz) * s; H[k + 2] = z + aw * cz + ax * cy - ay * cx + 2 * (dz * aw - dw * az + ax * dy - ay * dx) * s;
      H[k + 4] = ax; H[k + 5] = ay; H[k + 6] = az; H[k + 7] = aw;
    }
  }

  /** World position of shard i. */
  at(i, out = new THREE.Vector3()) { out.fromArray(this.D, i * 8); return this.mode[i] === LOCKED ? out.applyQuaternion(this.root.q).add(this.root.p) : out; }

  #loose(i, mode) { // body frame -> world
    const D = this.D, k = i * 8; if (this.mode[i] === LOCKED) { this.locked--; this.at(i, tv).toArray(D, k); tq.fromArray(D, k + 4).premultiply(this.root.q).toArray(D, k + 4); }
    this.mode[i] = mode; D[k + 3] = CODE[mode]; this.wet[i] = 0; this.awake = true;
  }

  /** Put shard i somewhere, at rest or moving. */
  place(i, x, y, z, q, mode = REST) {
    this.#loose(i, mode); const k = i * 8, D = this.D; D[k] = x; D[k + 1] = y; D[k + 2] = z; q.toArray(D, k + 4); this.V.fill(0, i * 3, i * 3 + 3); this.A.fill(0, i * 3, i * 3 + 3); this.U[i] = 0;
  }
  hide(i) { this.#loose(i, HIDDEN); }

  /** World transform of shard i: what stands on it moves with it. */
  frame(i, p, q) { q.fromArray(this.D, i * 8 + 4); if (this.mode[i] === LOCKED) q.premultiply(this.root.q); return this.at(i, p); }

  /** Everything in place, right now. `since` dates the gold: old seams are cold, seams to come (NEVER) are only cracks. */
  mend(since = -100) {
    this.home(); this.O.fill(0); this.OV.fill(0); this.hot.fill(this.bias ? 1 : 0); this.mode.fill(LOCKED); this.locked = this.n; this.awake = true;
    for (let i = 0, k = 0; i < this.n; i++, k += 8) { this.D.set(this.H.subarray(k, k + 8), k); this.D[k + 3] = Math.max(this.now + since, .001); }
    this.gold = since < NEVER;
  }

  /** Pour gold between shards that already are in place, after delay(i) seconds. */
  gild(delay = () => 0) { for (let i = 0; i < this.n; i++) if (this.mode[i] === LOCKED && this.D[i * 8 + 3] > this.now) this.D[i * 8 + 3] = this.now + delay(i); this.awake = this.gold = true; }

  /** Light runs along the gold from world point p: strength, speed in metres per second, width of the front. */
  ring(p, k = 1, speed = this.size * 20, width = this.size * 3) { if (!this.seamMat) return; const u = this.seamMat.uniforms; tv.copy(p).sub(this.root.p).applyQuaternion(tq.copy(this.root.q).conjugate()); u.uRing.value.set(tv.x, tv.y, tv.z, this.now); u.uRingK.value.set(k, speed, width); }

  /** Ask loose shards to come home. delay/time: seconds of holding, as functions of the shard index. */
  call(delay, time, filter = null) {
    for (let i = 0; i < this.n; i++) {
      if (this.mode[i] === LOCKED || this.mode[i] === CALLED || (filter && !filter(i))) continue;
      this.from.set(this.D.subarray(i * 8, i * 8 + 8), i * 8); this.mode[i] = CALLED; this.D[i * 8 + 3] = this.D[i * 8 + 3] < -1.5 ? -2 : CODE[CALLED]; this.U[i] = 0; this.delay[i] = this.clock + delay(i); this.rate[i] = 1 / time(i);
    }
    this.awake = true;
  }

  /** The hand lets go: what was on its way home falls again, with the speed it had. */
  drop() { for (let i = 0; i < this.n; i++) if (this.mode[i] === CALLED && this.U[i] < .85) this.#loose(i, FREE); }

  /** A slow current: floating shard i drifts towards (x, z) and, given a rotation, towards it. */
  tide(i, x, z, q, dt, k = 2.6) {
    const D = this.D, a = i * 3, o = i * 8, { V, A } = this; if (this.mode[i] === REST) { if (Math.hypot(D[o] - x, D[o + 2] - z) < this.size * .02) return; this.mode[i] = FREE; D[o + 3] = CODE[FREE]; this.wet[i] = 1; this.awake = true; }
    if (this.mode[i] !== FREE || !this.wet[i]) return;
    V[a] += ((x - D[o]) * k * k * 1.6 - V[a] * k) * dt; V[a + 2] += ((z - D[o + 2]) * k * k * 1.6 - V[a + 2] * k) * dt;
    if (q) { tq.fromArray(D, o + 4).conjugate().premultiply(q); const s = (tq.w < 0 ? -16 : 16) * dt; A[a] += tq.x * s; A[a + 1] += tq.y * s; A[a + 2] += tq.z * s; }
  }

  /** Break: mended or called shards within `radius` leave with the velocity of an impact at (x,y,z), on top of the body's own (vx,vy,vz). */
  burst(x, y, z, power, radius = Infinity, spread = .35, vx = 0, vy = 0, vz = 0) {
    const { V, A, R } = this; let n = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.mode[i] < CALLED) continue;
      this.at(i, tv); const dx = tv.x - x, dy = tv.y - y, dz = tv.z - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6; if (d > radius) continue;
      this.#loose(i, FREE); const f = power / (1 + d / (radius === Infinity ? this.size * 12 : radius)) / d, a = i * 3, b = i * 4;
      V[a] = vx + dx * f + (R[b] - .5) * power * spread; V[a + 1] = vy + dy * f + (R[b + 1] - .5) * power * spread; V[a + 2] = vz + dz * f + (R[b + 2] - .5) * power * spread;
      for (let c = 0; c < 3; c++) A[a + c] = (R[(b + c + 5) % R.length] - .5) * power / this.size * .7;
      n++;
    }
    return n;
  }

  /** A blow that does not break: mended shards rattle on their gold. */
  shake(x, y, z, power, radius) {
    for (let i = 0; i < this.n; i++) {
      if (this.mode[i] !== LOCKED) continue;
      this.at(i, tv); const d = Math.hypot(tv.x - x, tv.y - y, tv.z - z); if (d > radius) continue;
      const f = power * (1 - d / radius) ** 2; for (let c = 0; c < 6; c++) this.OV[i * 6 + c] += (this.R[(i * 4 + c) % this.R.length] - .5) * f * (c < 3 ? 1 : .6 / this.size);
      this.hot[i] = 1;
    }
    this.awake = true;
  }

  /** The outermost corners of every shard, before `scale`: how far it really reaches, whichever way it lies. */
  get corners() {
    const { n, asset: { aPos: P, aShard, meta } } = this, w = WAYS.length; if (this.asset.corners) return this.asset.corners; const E = this.asset.corners = new Float32Array(n * w), most = new Float32Array(n * w / 3);
    for (let v = 0; v < aShard.length; v++) { const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], o = aShard[v] * w; for (let c = 0; c < w; c += 3) { const r = x * WAYS[c] + y * WAYS[c + 1] + z * WAYS[c + 2]; if (r > most[(o + c) / 3]) { most[(o + c) / 3] = r; E[o + c] = x; E[o + c + 1] = y; E[o + c + 2] = z; } } }
    for (let i = 0; i < E.length; i++) E[i] *= meta.scale / 32767; return E;
  }

  /** A body runs into the shards: loose ones are thrown out of its way and spin, called ones slide around it, mended ones rattle. hit(i, x, y, z, speed): where it struck, and how hard. */
  strike(hull, hit) {
    const { n, mode, D, V, A, OV, from, U, radius, scale, corners, root: { q: rq } } = this, inv = tq.copy(rq).conjugate(), s = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const m = mode[i], k = i * 8, a = i * 3; if (m === HIDDEN) continue; this.at(i, tv); const { x, y, z } = tv, far = hull.reach + radius[i]; if ((x - hull.c.x) ** 2 + (y - hull.c.y) ** 2 + (z - hull.c.z) ** 2 > far * far || hull.skin(x, y, z, true).d > radius[i]) continue;
      this.frame(i, tv, tr); tr.toArray(Z); for (let c = 0, o = i * WAYS.length; c < WAYS.length; c += 3) { rotate(Z, corners[o + c] * scale, corners[o + c + 1] * scale, corners[o + c + 2] * scale); E[c] = X[0]; E[c + 1] = X[1]; E[c + 2] = X[2]; }
      const o = hull.skin(x, y, z, true, radius[i], E), deep = -o.d; if (deep <= 0) continue; const { x: nx, y: ny, z: nz, px: cx, py: cy, pz: cz } = o;
      hull.speed(s); const l = m === LOCKED; if (l) tv.fromArray(OV, i * 6).applyQuaternion(rq); else tv.fromArray(V, a); const vx = tv.x - s.x, vy = tv.y - s.y, vz = tv.z - s.z, vn = vx * nx + vy * ny + vz * nz;
      if (l) { if (vn < -1) { s.set(nx, ny, nz).multiplyScalar(-vn).applyQuaternion(inv); for (let b = 0; b < 3; b++) OV[i * 6 + b] += s.getComponent(b); this.hot[i] = 1; } }
      else if (m === CALLED) { const u = U[i], e = u * u * u * (u * (u * 6 - 15) + 10); if (e < .9) { const f = deep / (1 - e); from[k] += nx * f; from[k + 1] += ny * f; from[k + 2] += nz * f; } }
      else {
        if (m === REST) { mode[i] = FREE; D[k + 3] = CODE[FREE]; } D[k] += nx * deep; D[k + 1] += ny * deep; D[k + 2] += nz * deep;
        if (vn < 0) { // it bounces off, dragged along a little, and turns about the place where it was hit
          const j = -1.2 * vn, jx = nx * j - (vx - nx * vn) * .3, jy = ny * j - (vy - ny * vn) * .3, jz = nz * j - (vz - nz * vn) * .3, I = 10 / radius[i] ** 2;
          V[a] += jx; V[a + 1] += jy; V[a + 2] += jz; A[a] += (cy * jz - cz * jy) * I; A[a + 1] += (cz * jx - cx * jz) * I; A[a + 2] += (cx * jy - cy * jx) * I; const spin = Math.hypot(A[a], A[a + 1], A[a + 2]); if (spin > 1.3) for (let b = 0; b < 3; b++) A[a + b] *= 1.3 / spin; // something this large turns slowly
        }
      }
      this.awake = true; if (vn < -1) { if (this.now - this.met[i] > .4) hit?.(i, x + cx + nx * deep, y + cy + ny * deep, z + cz + nz * deep, -vn); this.met[i] = this.now; } // what stays in touch is heard once
    }
    if (this.awake) this.tex.needsUpdate = true;
  }

  update(dt, now) {
    while (this.awake && dt > .03) { this.update(dt / 2, now - dt / 2); dt /= 2; } // with longer steps the smallest pieces hop on the lacquer for ever
    this.now = now; this.clock += dt * this.pull; if (!this.awake && !this.rig) return;
    const { n, D, H, V, A, from, O, OV, hot, bias, mode, U, R, radius, N, size, root: { p: rp, q: rq } } = this; if (this.rig) this.home();
    let busy = 0, far = 0; const back = (1 - this.pull) * .3, g = this.gravity, damp = Math.exp(-dt * .35), wetDamp = Math.exp(-dt * 5.5), K = 900, C = 17, steps = Math.ceil(dt * 90), h = dt / Math.max(steps, 1);
    for (let i = 0; i < n; i++) {
      const a = i * 3, b = i * 4, k = i * 8, m = mode[i];
      if (m !== HIDDEN) { const l = m === LOCKED, x = D[k] - (l ? 0 : rp.x), y = D[k + 1] - (l ? 0 : rp.y), z = D[k + 2] - (l ? 0 : rp.z), d = Math.sqrt(x * x + y * y + z * z) + radius[i]; if (d > far) far = d; }
      if (m === LOCKED) {
        if (!hot[i]) { if (this.rig) { D[k] = H[k]; D[k + 1] = H[k + 1]; D[k + 2] = H[k + 2]; D[k + 4] = H[k + 4]; D[k + 5] = H[k + 5]; D[k + 6] = H[k + 6]; D[k + 7] = H[k + 7]; } continue; }
        const o = i * 6; let e = 0; busy++;
        for (let c = 0; c < 6; c++) { const j = o + c, goal = bias ? bias[j] : 0; for (let s = 0; s < steps; s++) { OV[j] += (K * (goal - O[j]) - C * OV[j]) * h; O[j] += OV[j] * h; } e += (Math.abs(O[j] - goal) + Math.abs(OV[j]) * .03) * (c < 3 ? 1 : size); }
        D[k] = H[k] + O[o]; D[k + 1] = H[k + 1] + O[o + 1]; D[k + 2] = H[k + 2] + O[o + 2]; turn(D, k + 4, H, k + 4, O[o + 3], O[o + 4], O[o + 5]);
        if (e < size * 2e-4 && (!bias || !this.rig)) { hot[i] = 0; if (!bias) { O.fill(0, o, o + 6); OV.fill(0, o, o + 6); } }
      } else if (m === CALLED) {
        busy++; let w = this.clock > this.delay[i] ? 1 : 0;
        if (this.reach) { const r = this.reach, d = Math.hypot(D[k] - r.x, D[k + 1] - r.y, D[k + 2] - r.z); w = V_smooth(r.w - d, 0, r.w * .6); }
        const u = U[i] = Math.max(0, U[i] + dt * this.rate[i] * (this.pull * w - (U[i] < .85 ? back : -1)));
        if (u >= 1) { this.#lock(i, now); continue; }
        // home in the world
        let x = H[k], y = H[k + 1], z = H[k + 2], cx = 2 * (rq.y * z - rq.z * y), cy = 2 * (rq.z * x - rq.x * z), cz = 2 * (rq.x * y - rq.y * x); const hx = rp.x + x + rq.w * cx + rq.y * cz - rq.z * cy, hy = rp.y + y + rq.w * cy + rq.z * cx - rq.x * cz, hz = rp.z + z + rq.w * cz + rq.x * cy - rq.y * cx;
        const ax = H[k + 4], ay = H[k + 5], az = H[k + 6], aw = H[k + 7]; Z[0] = rq.w * ax + rq.x * aw + rq.y * az - rq.z * ay; Z[1] = rq.w * ay - rq.x * az + rq.y * aw + rq.z * ax; Z[2] = rq.w * az + rq.x * ay - rq.y * ax + rq.z * aw; Z[3] = rq.w * aw - rq.x * ax - rq.y * ay - rq.z * az;
        const e = u * u * u * (u * (u * 6 - 15) + 10), l = 4 * u * (1 - u), out = (1 - e) * V_smooth(u, .45, .8) * size * 3.5, r1 = R[b], r2 = R[b + 1], r3 = R[b + 2];
        x = from[k] + (hx - from[k]) * e; y = from[k + 1] + (hy - from[k + 1]) * e; z = from[k + 2] + (hz - from[k + 2]) * e;
        const x0 = D[k], y0 = D[k + 1], z0 = D[k + 2], s = l * this.arc * (r1 - .35) * 1.7, cs = Math.cos(s), sn = Math.sin(s), qx = x - rp.x, qz = z - rp.z; rotate(Z, N[a], N[a + 1], N[a + 2]); // arc around the body, then come in from outside, like a hand would
        D[k] = rp.x + qx * cs - qz * sn + out * X[0]; D[k + 1] = y + l * size * (1.5 + 5 * r2) * this.arc + Math.sin(now * (1.3 + r3) + r1 * 40) * size * .12 * (1 - e) * (u > 0 ? 1 : 0) + out * X[1]; D[k + 2] = rp.z + qx * sn + qz * cs + out * X[2]; if (dt > 0) { V[a] = (D[k] - x0) / dt; V[a + 1] = (D[k + 1] - y0) / dt; V[a + 2] = (D[k + 2] - z0) / dt; }
        nlerp(D, k + 4, from, k + 4, Z, 0, e); const sp = l * (1 - e) * 7; turn(D, k + 4, D, k + 4, sp * (r2 - .5), sp * (r3 - .5), sp * (r1 - .5)); if (u > 0) D[k + 3] = CODE[CALLED];
      } else if (m === FREE) {
        busy++; const r = radius[i], u = go; u.x = u.z = 0; const fl = this.ground?.(D[k], D[k + 1], D[k + 2], u) ?? 0, sub = fl + this.float + r / 3 - D[k + 1];
        if (sub > 0) { // thick lacquer: caught, pushed up, laid flat
          if (!this.wet[i]) { this.wet[i] = 1; this.onSplash?.(i, D[k], D[k + 2], r, -V[a + 1], fl); }
          V[a + 1] += (g * Math.min(sub / r * 3, 2.2) * this.buoy[i] - g) * dt; V[a] = u.x + (V[a] - u.x) * wetDamp; V[a + 1] *= wetDamp; V[a + 2] = u.z + (V[a + 2] - u.z) * wetDamp; A[a] *= wetDamp; A[a + 1] *= wetDamp; A[a + 2] *= wetDamp;
          Z[0] = D[k + 4]; Z[1] = D[k + 5]; Z[2] = D[k + 6]; Z[3] = D[k + 7]; rotate(Z, N[a], N[a + 1], N[a + 2]); const f = (X[1] < 0 ? -1 : 1) * 9 * dt; A[a] -= X[2] * f; A[a + 2] += X[0] * f;
          if (this.buoy[i] === 1 && Math.abs(V[a]) + Math.abs(V[a + 1]) + Math.abs(V[a + 2]) < size * .02 && Math.abs(X[1]) > .97) { mode[i] = REST; D[k + 3] = CODE[REST]; }
          else if (sub > r * 6) { mode[i] = HIDDEN; D[k + 3] = -2; } // swallowed
        } else { V[a] *= damp; V[a + 1] = (V[a + 1] - g * dt) * damp; V[a + 2] *= damp; if (sub < -r * 2) this.wet[i] = 0; }
        D[k] += V[a] * dt; D[k + 1] += V[a + 1] * dt; D[k + 2] += V[a + 2] * dt; turn(D, k + 4, D, k + 4, A[a] * dt, A[a + 1] * dt, A[a + 2] * dt);
      }
    }
    const intact = this.locked === n && !busy && !bias; if (intact !== this.intact) { this.intact = intact; this.detail(this.level, this.share); }
    this.bound.radius = far * 1.05 + size; this.awake = busy > 0; this.tex.needsUpdate = true;
  }

  #lock(i, now) {
    const o = i * 6, k = i * 8; this.mode[i] = LOCKED; this.locked++; this.hot[i] = 1; this.gold = true; this.D.set(this.H.subarray(k, k + 8), k); this.D[k + 3] = now;
    for (let c = 0; c < 3; c++) { this.O[o + c] = this.O[o + 3 + c] = 0; this.OV[o + c] = -this.N[i * 3 + c] * this.size * 1.6; this.OV[o + 3 + c] = (this.R[i * 4 + c] - .5) * 1.6; } // it arrives with momentum: overshoot, settle
    if (this.onLock) { this.at(i, tv); this.onLock(i, tv.x, tv.y, tv.z, this.radius[i]); }
  }

  /** Nearest visible shard under a ray (bounding spheres): returns {i, t} or null. */
  pick(o, d, slack = .75) {
    let best = null; const q = tq.copy(this.root.q).conjugate(), lo = o.clone().sub(this.root.p).applyQuaternion(q), ld = d.clone().applyQuaternion(q);
    for (let i = 0; i < this.n; i++) {
      const m = this.mode[i]; if (m === HIDDEN) continue; const O = m === LOCKED ? lo : o, E = m === LOCKED ? ld : d, D = this.D, k = i * 8;
      const x = D[k] - O.x, y = D[k + 1] - O.y, z = D[k + 2] - O.z, t = x * E.x + y * E.y + z * E.z, r = this.radius[i] * slack;
      if (t > 0 && x * x + y * y + z * z - t * t < r * r && (!best || t < best.t)) best = { i, t };
    }
    return best;
  }

  get mended() { return this.locked / this.n; }
  dispose() { this.object.removeFromParent(); for (const o of this.object.children) { o.geometry.dispose(); o.material.dispose(); } this.tex.dispose(); this.restTex.dispose(); }
}

const go = { x: 0, z: 0 }, tv = new THREE.Vector3(), tq = new THREE.Quaternion(), tr = new THREE.Quaternion(), Z = new Float32Array(4), X = new Float32Array(3), WAYS = [-1, 0, 1].flatMap(x => [-1, 0, 1].flatMap(y => [-1, 0, 1].flatMap(z => x || y || z ? [x, y, z] : []))), E = new Float32Array(WAYS.length); // the 26 ways out of a cube
function V_smooth(x, a, b) { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }
/** X = q * (x, y, z) */
function rotate(q, x, y, z) { const cx = 2 * (q[1] * z - q[2] * y), cy = 2 * (q[2] * x - q[0] * z), cz = 2 * (q[0] * y - q[1] * x); X[0] = x + q[3] * cx + q[1] * cz - q[2] * cy; X[1] = y + q[3] * cy + q[2] * cx - q[0] * cz; X[2] = z + q[3] * cz + q[0] * cy - q[1] * cx; }
/** out = exp(rotation vector) * q */
function turn(O, o, Q, i, x, y, z) {
  const a = Math.sqrt(x * x + y * y + z * z), s = a > 1e-6 ? Math.sin(a / 2) / a : .5, w = Math.cos(a / 2), qx = Q[i], qy = Q[i + 1], qz = Q[i + 2], qw = Q[i + 3]; x *= s; y *= s; z *= s;
  O[o] = w * qx + x * qw + y * qz - z * qy; O[o + 1] = w * qy - x * qz + y * qw + z * qx; O[o + 2] = w * qz + x * qy - y * qx + z * qw; O[o + 3] = w * qw - x * qx - y * qy - z * qz;
}
function nlerp(O, o, A, a, B, b, t) {
  const s = A[a] * B[b] + A[a + 1] * B[b + 1] + A[a + 2] * B[b + 2] + A[a + 3] * B[b + 3] < 0 ? -t : t, u = 1 - t; let l = 0;
  for (let c = 0; c < 4; c++) { O[o + c] = A[a + c] * u + B[b + c] * s; l += O[o + c] ** 2; }
  l = 1 / Math.sqrt(l || 1); for (let c = 0; c < 4; c++) O[o + c] *= l;
}

import * as THREE from 'three';
import { ShardSet, REST, NEVER } from '../sim/shards.js';
import { PAINT, SWAY } from '../render/ceramic.js';
import { G, NOISE, LIGHT, SHARD_VERT } from '../render/shared.js';
import { GOLD_GLSL } from '../render/gold.js';
import { Follow, clamp } from '../core/motion.js';

const UP = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p = new THREE.Vector3(), e = new THREE.Euler();
// variant, along the back, across it, heading, size: an old orchard has gaps, a tall one in front, one that leans away
const PLAN = [[1, 6, -1.5, .4, 1.06], [0, 22, 3.5, 2.6, .95], [2, 17, -5.5, 4.1, .9], [0, -9, 2.2, 5.4, 1], [2, -19, -3.4, 1.2, 1.02], [1, 36, -2.6, 3.3, .92], [2, 33, 5.2, .2, .82], [0, 49, 1.6, 1.9, .86], [1, -5, -7.2, 2.2, .74], [2, 10, 7.4, 5.1, .72], [0, -27, 1.4, 3.9, .78]];

/** Opens like a flower: every petal turns on its own hinge. `e` 0 closed .. 1 open. */
const BLOOM = (json) => /* glsl */`
const vec3 HP[5] = vec3[5](${json.petals.map(p => `vec3(${p.point.map(x => x.toFixed(5))})`)}), HA[5] = vec3[5](${json.petals.map(p => `vec3(${p.axis.map(x => x.toFixed(5))})`)}); const float HC[5] = float[5](${json.petals.map(p => p.closed.toFixed(4))});
void bloom(inout vec3 p, inout vec3 n, float part, float hinge, float e){
  if(part < 4.5){ int i = int(part + .5); float a = HC[i]*(1. - e)*hinge, c = cos(a), s = sin(a); vec3 k = HA[i]; p = (p - HP[i])*mix(${json.closedScale}, 1., e); p = HP[i] + p*c + cross(k, p)*s + k*dot(k, p)*(1. - c); n = n*c + cross(k, n)*s + k*dot(k, n)*(1. - c); }
  else if(part > 5.5) p = vec3(0., ${json.stamenBase[1]}, 0.) + (p - vec3(0., ${json.stamenBase[1]}, 0.))*mix(vec3(${json.stamenClosed.map(x => x.toFixed(3))}), vec3(1.), e);
}`;

const PETAL_SURFACE = /* glsl */`
vec3 petal(vec3 P, vec3 n, float part, float r, float seed){
  vec3 v = normalize(uEye - P); if(dot(n, v) < 0.) n = -n; bool gold = part > 6.5, stem = part > 4.5 && part < 5.5;
  vec3 alb = gold ? vec3(0) : stem ? vec3(.30, .035, .028) : mix(vec3(.88, .36, .44), vec3(.98, .92, .92), smoothstep(.0, .55, r + seed*.35)); /* white porcelain, a breath of iron red where the petal begins */
  return fogged(lit(Surf(P, n, v, alb, gold ? GOLD_F0 : vec3(.045), gold ? .3 : .22, .85, gold ? 0. : 1., .35, gold ? vec3(0) : uMoonCol*alb*vec3(.75, .60, .75)*max(.2 - .8*dot(n, uMoonDir), 0.)/PI)), P); /* the moon shines through a whole crown, not only through its first petal */
}`;

/** One plum tree: a broken trunk, its flowers, and the plate of the island it grows from. */
class Tree {
  constructor(world, whale, lods, [v, z, x, yaw, size], n) {
    const a = world.assets['tree' + v], s = this.set = world.wire(new ShardSet(a, { scale: size, mode: PAINT.UV, uv: true, sway: true, seed: 20 + n, seamWidth: .075, seamHeight: .028, ceramic: { uPaintScale: { value: .42 }, uTiles: { value: new THREE.Vector4(13, 0, 0, 0) }, uThin: { value: .05 }, uSway: { value: new THREE.Vector4(.012, .9, .13, n * 2.1) } } }), .35, .18);
    const g = whale.ground(x, z), f = g.i * 3; this.whale = whale; this.plate = g.i; s.ground = (...at) => whale.deck(...at); this.lp = new THREE.Vector3(x - whale.set.C[f], g.y - whale.set.C[f + 1], z - whale.set.C[f + 2]); this.lq = new THREE.Quaternion().setFromUnitVectors(UP, g.n.clone().lerp(UP, .55).normalize()).multiply(q.setFromAxisAngle(UP, yaw));
    this.n = n; this.open = false; this.dist = a.dist; this.far = a.meta.distMax; this.object = s.object; this.follow();
    // flowers live in the same texture as the shards: they hold on as long as their branch does
    const u = this.u = { ...G, uShards: { value: s.tex }, uRest: { value: s.restTex }, uScale: s.uniforms.uScale, uRootP: s.uniforms.uRootP, uRootQ: s.uniforms.uRootQ, uSway: s.mat.main.uniforms.uSway, uBloomAt: { value: NEVER }, uSize: { value: size } }, inst = (k, c, norm) => new THREE.InstancedBufferAttribute(a[k], c, norm), shared = a.flowers ??= { iPos: inst('bPos', 3), iNrm: inst('bNrm', 2, true), iInfo: inst('bInfo', 3), iShard: inst('bShard', 1) };
    const mat = this.mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: u, vertexShader: lods.vert, fragmentShader: lods.frag });
    this.flowers = lods.geo.map((base, l) => { const geo = new THREE.InstancedBufferGeometry(); geo.setIndex(base.index); for (const k in base.attributes) geo.setAttribute(k, base.attributes[k]); for (const k in shared) geo.setAttribute(k, shared[k]); geo.instanceCount = a.bShard.length; geo.boundingSphere = s.bound; const m = new THREE.Mesh(geo, mat); m.matrixAutoUpdate = false; m.visible = false; if (l === 2) m.layers.enable(2); this.object.add(m); return m; });
    this.caster = new THREE.Mesh(this.flowers[2].geometry, lods.shade(u)); this.caster.layers.set(1); this.caster.visible = false; this.object.add(this.caster);
  }

  /** Rooted in a plate: when the island moves, so does the tree. */
  follow() { const { p: P, q: Q } = this.set.root; this.whale.set.frame(this.plate, P, Q); P.add(p.copy(this.lp).applyQuaternion(Q)); Q.multiply(this.lq); }

  /** Dead: a stump still stands, limbs and twigs lie where they fell. */
  ruin() {
    const { set: s, whale: w } = this, R = s.root; s.mend(NEVER); this.u.uBloomAt.value = NEVER; const snap = 1.1 + 2.2 * s.R[3];
    for (let i = 0; i < s.n; i++) {
      const r = k => s.R[(i * 4 + k) % s.R.length], y = s.C[i * 3 + 1]; if (y < snap + (r(0) - .5) * .9 && s.radius[i] > s.size * .5) continue;
      const a = r(1) * 6.283, d = .8 + 4.6 * Math.sqrt(r(2)), x = R.p.x + s.C[i * 3] * .5 + Math.cos(a) * d, z = R.p.z + s.C[i * 3 + 2] * .5 + Math.sin(a) * d, h = w.height(x, z);
      s.place(i, x, h < 0 ? s.float : h + s.radius[i] * .10, z, q.setFromUnitVectors(p.fromArray(s.N, i * 3), UP).premultiply(q2.setFromEuler(e.set((r(5) - .5) * .5, r(6) * 6.28, (r(7) - .5) * .5))), REST);
    }
  }

  /** Gold climbs from the roots; what it reaches comes back. */
  call(delay, time) { const { set: s } = this; this.delay = delay; s.arc = .8; s.gild(i => delay + Math.max(0, this.dist[i]) * .35); s.call(i => delay + clamp(this.dist[i] / this.far) * time * .66 + s.R[i * 4] * time * .06, i => time * (.16 + .10 * s.R[i * 4 + 1])); }
  bloom(at) { this.u.uBloomAt.value = at; this.open = true; }
  /** The ground it stood on is gone. */
  scatter(p) { const { set: s } = this; s.gravity = 1.6; s.burst(p.x, p.y, p.z, 16, Infinity, .9, 0, 2, 6); }

  update(dt, now, pull, eye) {
    this.follow(); const s = this.set; s.pull = pull; s.update(dt, now); 
    const d = eye.distanceTo(p.copy(s.root.p).addScaledVector(UP, 4)), l = d < 9 ? 0 : d < 42 ? 1 : 2; this.flowers.forEach((f, i) => { f.visible = this.open && i === l; }); this.caster.visible = this.open; if (s.seam.userData.gold) s.seam.visible = d < 95; s.seam.layers[d < 26 ? 'enable' : 'disable'](2); const [k, share] = d < 26 ? [4, 1] : d < 70 ? [s.intact ? 1 : 3, 1] : d < 150 ? [1, .55] : [1, .3]; if (k !== s.level || share !== s.share) s.detail(k, share); // far away a seam is thinner than a pixel, and so is a twig
  }
  dispose() { this.set.dispose(); this.mat.dispose(); for (const f of this.flowers) f.geometry.dispose(); }
}

/** The trees on the back of the whale, and the petals they let go. */
export class Orchard {
  constructor(world, whale) {
    this.w = world; this.wind = 0; this.gust = new Follow(0); this.object = new THREE.Group(); const b = world.assets.blossom, json = b.meta.rig, at = (k, c, norm) => new THREE.BufferAttribute(b[k], c, norm);
    const geo = [0, 1, 2].map(l => new THREE.BufferGeometry().setAttribute('aPos', at(`l${l}Pos`, 3)).setAttribute('aNrm', at(`l${l}Nrm`, 2, true)).setAttribute('aPart', at(`l${l}Part`, 2)).setIndex(at(`l${l}Index`, 1)));
    const head = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; uniform mat4 viewMatrix, projectionMatrix; uniform float uTime, uBloomAt, uSize; uniform highp sampler2D uRest;
in vec3 aPos, iPos, iInfo; in vec2 aNrm, iNrm, aPart; in float iShard; out vec3 vP, vN; out vec2 vK; flat out float vPart;
${NOISE}${SHARD_VERT}${SWAY}${BLOOM(json)}
void main(){
  vec4 a, r; uint id = uint(iShard + .5); shardXf(id, a, r); int k = int(id)*2; vec3 c = texelFetch(uRest, ivec2(k & 511, k >> 9), 0).xyz*uScale; float s0 = h1(uint(gl_InstanceID)*7u), s1 = h1(uint(gl_InstanceID)*13u + 5u);
  float t = uTime - max(uBloomAt + max(iInfo.y, 0.)*.16 + s0*2.6, a.w + .8), kind = iInfo.z < .5 ? 1. : iInfo.z < 1.5 ? .5 : .06, e = t <= 0. || a.w < 0. ? 0. : kind*(1. - pow(max(1. - t*.55, 0.), 2.2)*cos(3.2*t*.55)), g = t <= 0. || a.w < 0. ? 0. : 1. - exp(-t*3.2)*cos(t*7.);
  if(g <= 0.){ gl_Position = vec4(2., 2., 2., 1.); return; }
  vec3 p = aPos, n = deoct(aNrm); bloom(p, n, aPart.x, aPart.y, e); float w = 6.2831*s1, y = .06*sin(uTime*(1.1 + s0) + s1*9.); vec3 N = normalize(deoct(iNrm) + vec3(y, 0., y*.6)), T = normalize(cross(N, abs(N.y) < .9 ? vec3(0,1,0) : vec3(1,0,0))), B = cross(N, T); mat3 M = mat3(cos(w)*T + sin(w)*B, N, cos(w)*B - sin(w)*T);
  p = M*p*iInfo.x*g*uSize; n = M*n; vec3 l = iPos*uSize - c; vP = uRootP + rot(uRootQ, sway(a.xyz + rot(r, l)) + rot(r, p)); vN = rot(uRootQ, rot(r, n)); vK = vec2(length(aPos.xz)/.158, s0); vPart = aPart.x; gl_Position = projectionMatrix*viewMatrix*vec4(vP, 1.);
}`;
    const lods = { geo, vert: head, frag: `precision highp float; precision highp int; precision highp sampler2DShadow; in vec3 vP, vN; in vec2 vK; flat in float vPart; out vec4 o;\n${NOISE}${LIGHT}${GOLD_GLSL}${PETAL_SURFACE}\nvoid main(){ o = vec4(petal(vP, normalize(vN), vPart, vK.x, vK.y), 1.); }`,
      shade: u => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, colorWrite: false, uniforms: u, vertexShader: head, fragmentShader: 'precision mediump float; void main(){}' }) };
    this.trees = PLAN.map((a, n) => { const t = new Tree(world, whale, lods, a, n); this.object.add(t.object); t.ruin(); return t; }); this.object.add((this.petals = this.#petals(world.assets.petal)).mesh);
  }

  /** Falling petals: a box of air that travels with the eye and grows with the focus distance. A petal keeps its place as a fraction of the box: when the box grows, it only moves away along the line of sight. */
  #petals(a) {
    const n = 4000, geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('aPos', new THREE.BufferAttribute(a.l0Pos, 3)); geo.setAttribute('aNrm', new THREE.BufferAttribute(a.l0Nrm, 2, true)); geo.setIndex(new THREE.BufferAttribute(a.l0Index, 1)); geo.instanceCount = n;
    let hinge = 0; for (let i = 0; i < a.l0Pos.length; i += 3) hinge = Math.min(hinge, a.l0Pos[i]); // it turns about its middle, but it grew from there
    const u = { ...G, uFall: { value: 0 }, uBox: { value: new THREE.Vector4(0, 0, 0, 12) }, uDrift: { value: new THREE.Vector4() } };
    const mesh = new THREE.Mesh(geo, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: u, vertexShader: /* glsl */`
precision highp float; precision highp int; uniform mat4 viewMatrix, projectionMatrix; uniform float uTime, uFall; uniform vec4 uBox, uDrift; in vec3 aPos; in vec2 aNrm; out vec3 vP, vN; out vec2 vS;
${NOISE}
vec3 deoct(vec2 e){ vec3 v = vec3(e, 1. - abs(e.x) - abs(e.y)); if(v.z < 0.) v.xy = (1. - abs(v.yx))*vec2(v.x >= 0. ? 1. : -1., v.y >= 0. ? 1. : -1.); return normalize(v); }
void main(){
  uint i = uint(gl_InstanceID); vec4 r = vec4(h1(i*3u), h1(i*5u + 1u), h1(i*7u + 2u), h1(i*11u + 3u)); float S = uBox.w, t = uTime*(.8 + .5*r.w) + r.x*50.; vec3 L = vec3(S, S*.6, S)*2.;
  vec3 p = uBox.xyz + (fract(r.xyz + uDrift.xyz - vec3(0., uDrift.w*(.42 + .3*r.w), 0.) + vec3(sin(t*1.1 + r.y*9.), 0., cos(t*.9 + r.z*9.))*.45/L) - .5)*L; float edge = 1. - smoothstep(.72, 1., max(max(abs(p.x - uBox.x)/S, abs(p.z - uBox.z)/S), abs(p.y - uBox.y)/(S*.6))), on = smoothstep(r.w, r.w + .1, uFall*1.1)*edge*step(.02, p.y);
  vec3 ax = normalize(r.yzx - .5), n = deoct(aNrm), q = aPos*(.8 + .6*r.y)*on; float a = t*2.3 + r.z*6., c = cos(a), s = sin(a); q = q*c + cross(ax, q)*s + ax*dot(ax, q)*(1. - c); n = n*c + cross(ax, n)*s + ax*dot(ax, n)*(1. - c);
  vP = p + q; vN = n; vS = vec2(aPos.x - (${hinge.toFixed(5)}), aPos.z)/.14; gl_Position = on < .01 ? vec4(2., 2., 2., 1.) : projectionMatrix*viewMatrix*vec4(vP, 1.);
}`, fragmentShader: `precision highp float; precision highp int; precision highp sampler2DShadow; in vec3 vP, vN; in vec2 vS; out vec4 o;\n${NOISE}${LIGHT}${GOLD_GLSL}${PETAL_SURFACE}
void main(){
  float r = length(vS), a = atan(vS.y, vS.x), near = 1. - smoothstep(.02, .06, fwidth(r)); vec3 n = normalize(vN), x = dFdx(vP), y = dFdy(vP), u = cross(y, n), v = cross(n, x); /* veins that fork on their way to the rim, pressed into the paste */
  float h = near*.0005*smoothstep(.10, .35, r)*mix(cos(a*22.), cos(a*44.), smoothstep(.45, .75, r)), d = dot(x, u); n = normalize(abs(d)*n - sign(d)*(dFdx(h)*u + dFdy(h)*v));
  o = vec4(petal(vP, n, r < .075 ? 7. : 0., r, .1), 1.);
}` }));
    mesh.frustumCulled = false; mesh.visible = false; mesh.layers.enable(2); return { mesh, u };
  }

  update(dt, now, pull) {
    const eye = this.w.camera.position, { petals: { mesh, u } } = this; for (const t of this.trees) t.update(dt, now, this.asleep ? 0 : pull, eye);
    mesh.visible = u.uFall.value > .001; const S = clamp(this.w.rig.focus * 1.1, 5, 60), b = u.uBox.value, d = u.uDrift.value, on = (x, by) => { x += by / (S * 2); return x - Math.floor(x); };
    const g = this.gust.to([this.wind], 2, dt).x[0]; d.set(on(d.x, (.5 + 1.5 * g) * dt + b.x - eye.x), on(d.y, (b.y - eye.y) / .6), on(d.z, (.25 - 4 * g) * dt + b.z - eye.z), d.w + dt / (S * 1.2)); b.set(eye.x, eye.y, eye.z, S); // a light wind, and the air does not travel with the eye
  }
  get mended() { return this.trees.reduce((a, t) => a + t.set.mended, 0) / this.trees.length; }
  dispose() { for (const t of this.trees) t.dispose(); this.petals.mesh.geometry.dispose(); this.petals.mesh.material.dispose(); }
}

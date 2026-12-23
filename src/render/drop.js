import * as THREE from 'three';
import { G, NOISE, LIGHT } from './shared.js';
import { GOLD_GLSL } from './gold.js';

const RING = 2048, PER = 6, BEAD = 1.08, THREAD = .12; // thread samples kept, samples per bead, thread per bead and thread radius (in radii)
const PATH = 256;                                     // substeps of the head remembered for the satellites
const HOLDS = 1.15, LIFE = 2.45;                      // seconds before a thread breaks, seconds before its droplets are gone
const W = 15, Z = .62, TAIL = 17;                     // the spring between hand and drop: rad/s, damping ratio; the spring of its tail
const STREAM = .94;                                   // how much of the shot's own speed the air takes along: in a chase the thread streams, it is not left behind like a rail
const TIPS = 4, FAN = 2, NT = TIPS * FAN;             // tendrils: a main one and a companion per attractor

const LIMBS = /* glsl */`
uniform vec4 uB[8], uTip[${NT}]; uniform vec3 uBend[${NT}]; uniform vec2 uGirth; /* uB: the head (w: radius) and the seven satellites of its tail */
/* radius of the tail, u = 0..7: rooted inside the head, a teardrop that ends as a thread */
float girth(float u){ return uGirth.y*(1.2 - .4*smoothstep(4.5, 7., u)) + .62*exp(-u*u/8.)*uGirth.x; }
`;

const LIQUID = /* glsl */`
uniform vec4 uHead; uniform float uGain, uHold;
/* What the metal mirrors: the night, exposed for the hero and white-balanced so that gold stays gold; clouds of gold dust;
   a lacquer sea that is black right under the bright horizon (that edge is what reads as metal) and shows the drop its own image. */
vec3 seen(vec3 d, vec3 p, float rough){
  float up = abs(d.y); vec3 m = vec3(d.x, up, d.z), sky = skyBase(m, rough), lamps = envSpec(m, rough) - sky; sky = mix(vec3(dot(sky, vec3(.3, .5, .2)))*vec3(1.12, 1., .8), sky, .15)*uGain;
  float cloud = smoothstep(.45, .72, vnoise(vec3(d.x*1.9, up*6. + vnoise(m*2.3)*2., d.z*1.9 + uTime*.02)))*smoothstep(.7, .1, up);
  vec3 c = (sky*(1. + 1.3*cloud) + lamps*2.2)*(d.y > 0. ? 1. : .06 + .94*pow(max(1. - up, 0.), 14.));
  vec3 q = vec3(uHead.x, -uHead.y, uHead.z) - p; float l = length(q), a = min(uHead.w/l, 1.); /* the mirror image: a warm disc straight below */
  return c + vec3(1., .47, .13)*(.05*smoothstep(-.2, -1., d.y) + .55*smoothstep(1. - a*a*.5 - .22, 1. - a*a*.5 + .12, dot(q, d)/l)*exp(-.06*l/uHead.w));
}
/* px: radius of the whole drop and of this piece, in pixels. Up close a mirror, from afar a lamp. */
vec3 liquid(vec3 p, vec3 n, vec3 v, float heat, vec2 px, float self){
  float nv = clamp(dot(n, v), 0., 1.), far = smoothstep(40., 5., px.x), rough = .06 + .5*smoothstep(5., .8, px.y); vec3 hot = molten(heat*mix(1.1, .2 + .12*uHold + .5*far, smoothstep(0., .6, nv)));
  /* where the metal sees itself it turns deep orange: that is what makes a neck look like gold */
  return mix(seen(reflect(-v, n), p, rough), vec3(.50, .19, .035) + hot, self)*(GOLD_F0 + (1. - GOLD_F0)*(1. - rough)*(1. - rough)*pow(1. - nv, 5.)) + hot;
}
`;

const BODY_VERT = /* glsl */`
precision highp float; precision highp int;
uniform mat4 viewMatrix, projectionMatrix; uniform vec4 uHead; uniform float uHold; out vec3 vRay;
${LIMBS}
vec4 box = vec4(9e9, 9e9, -9e9, -9e9);
/* exact screen bounds of a sphere, as tangents of the view angle */
void grow(vec3 c, float r){
  vec3 q = (viewMatrix*vec4(uHead.xyz + c*uHead.w, 1.)).xyz; r *= uHead.w; if(-q.z < -r) return;
  vec2 l = sqrt(q.xy*q.xy + q.z*q.z), a = asin(min(r/l, vec2(1.))), m = atan(q.xy, vec2(-q.z)); if(min(l.x, l.y) <= r){ a = vec2(1.5); m = vec2(0.); }
  box = vec4(min(box.xy, tan(max(m - a, -1.5))), max(box.zw, tan(min(m + a, 1.5))));
}
void main(){
  for(int i = 0; i < 8; i++) grow(uB[i].xyz, i == 0 ? uB[0].w*1.42 + .04 : girth(float(i)) + .14);
  if(uHold > .01) for(int i = 0; i < ${NT}; i++){ grow(uTip[i].xyz, .12); grow(uTip[i].xyz*.5 + uBend[i], .35); }
  vec2 P = vec2(projectionMatrix[0][0], projectionMatrix[1][1]), J = projectionMatrix[2].xy, n = clamp(mix(box.xy, box.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1))*P - J, -1., 1.);
  vRay = transpose(mat3(viewMatrix))*vec3((n + J)/P, -1.); gl_Position = box.x > box.z ? vec4(2., 2., 2., 1.) : vec4(n, 0., 1.);
}`;

const BODY_FRAG = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
in vec3 vRay; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uOct; uniform mat3 uQ; uniform float uHeat, uNow; out vec4 o;
${NOISE}${LIGHT}${GOLD_GLSL}${LIQUID}${LIMBS}
float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.)/k; return min(a, b) - h*h*h*k/6.; } /* cubic: mirrors betray anything less smooth */
/* smooth curve through the satellites, u in 0..7 */
vec3 spine(float u){ int j = clamp(int(u), 0, 6); float t = u - float(j); vec3 a = uB[max(j - 1, 0)].xyz, b = uB[j].xyz, c = uB[j + 1].xyz, d = uB[min(j + 2, 7)].xyz; return b + .5*t*(c - a + t*(2.*a - 5.*b + 4.*c - d + t*(3.*(b - c) + d - a))); }
/* everything in radii, around the head */
float map(vec3 p){
  vec3 q = p - uB[0].xyz; float l = length(q); vec3 n = q/max(l, 1e-4); float c = dot(n, uOct);
  float d = l - uB[0].w*(1. + dot(n, uQ*n) + c*(2.5*c*c/max(dot(uOct, uOct), 1e-9) - 1.5));
  float s = uNow*2.1, u = 0., sum = 0.; d += .03*sin(p.x*3.1 + uNow*.9)*sin(p.y*2.7 - uNow*.7)*sin(p.z*3.3 + uNow*.6) + uHold*.010*(sin(p.x*8.3 + s*1.9)*sin(p.y*7.1 - s*1.3) + sin(p.z*9.1 + s*1.6)*sin(p.y*6.3 + p.x*4.7 + s));
  /* the tail. Its nearest point is a blend over the links, then one projection step: no crease where links meet or fold */
  for(int i = 0; i < 7; i++){ vec3 A = uB[i].xyz, T = uB[i + 1].xyz - A; float t = clamp(dot(p - A, T)/(dot(T, T) + 1e-6), 0., 1.), w = exp2(-14.*min(length(p - A - T*t), 6.)); u += w*(float(i) + t); sum += w; }
  u /= sum; vec3 q0 = spine(u), dq = (spine(min(u + .05, 7.)) - spine(max(u - .05, 0.)))/(min(u + .05, 7.) - max(u - .05, 0.)); u += dot(p - q0, dq)/(dot(dq, dq) + 1e-4); u = min(.5*(u + sqrt(u*u + .8)), 7.); /* a soft clamp: the root has no edge */
  d = smin(d, length(p - spine(u)) - girth(u), .42);
  if(uHold > .01) for(int i = 0; i < ${NT}; i++){ vec3 T = uTip[i].xyz; float t = clamp(dot(p, T)/dot(T, T), 0., 1.), v = 1. - t; d = smin(d, length(p - T*t - uBend[i]*4.*t*v) - uTip[i].w*v*v*sqrt(v)*(1. + .16*sin(t*11. - uNow*4.5 + float(i)*2.4)) - .011, .03 + .55*v); } /* the swellings run outwards: gold flows to what it calls */
  return d;
}
/* most of the quad is empty: march only where the ray runs within m of a limb A-B */
void span(vec3 ro, vec3 rd, vec3 A, vec3 B, float m, inout float a, inout float b){
  vec3 T = B - A, o = ro - A; float C = dot(T, T) + 1e-6, D = dot(rd, T), k = max(C - D*D, 1e-6), t = clamp((dot(T, o) - D*dot(rd, o))/k, 0., 1.), s = dot(T*t - o, rd);
  if(length(o + rd*s - T*t) < m){ m = min(m*1.1*sqrt(C/k), m + sqrt(C)); a = min(a, s - m); b = max(b, s + m); }
}
void main(){
  vec3 rd = normalize(vRay), ro = (uEye - uHead.xyz)/uHead.w; float pa = length(dFdx(vRay))/length(vRay), a = 1e9, b = -1e9;
  for(int i = 0; i < 8; i++) span(ro, rd, uB[max(i - 1, 0)].xyz, uB[i].xyz, i == 0 ? uB[0].w*1.42 + .04 : girth(float(i - 1)) + .14, a, b);
  if(uHold > .01) for(int i = 0; i < ${NT}; i++) span(ro, rd, vec3(0.), uTip[i].xyz, length(uBend[i]) + .34, a, b);
  if(b < 0.) discard;
  float t = max(a, 0.), near = 1e9, at = t; bool hit = false;
  for(int i = 0; i < 56 && t < b; i++){ float d = map(ro + rd*t), e = d/(t*pa); if(e < near){ near = e; at = t; } if(d < .0012 + t*pa*.15){ hit = true; break; } t += d*.86; }
  float cover = hit ? 1. : clamp(1. - near, 0., 1.); if(cover < (uDetail > 0. ? .06 : .5)) discard;
  vec3 p = ro + rd*at; vec2 e = vec2(1., -1.)*max(.006, at*pa*.5);
  vec3 n = normalize(e.xyy*map(p + e.xyy) + e.yyx*map(p + e.yyx) + e.yxy*map(p + e.yxy) + e.xxx*map(p + e.xxx));
  vec3 c = liquid(uHead.xyz + p*uHead.w, n, -rd, uHeat, vec2(1./(at*pa)), smoothstep(.40, .0, map(p + reflect(rd, n)*.42)));
  vec4 w = vec4(uHead.xyz + p*uHead.w, 1.), k = projectionMatrix*viewMatrix*w; gl_FragDepth = k.z/k.w*.5 + .5;
  o = vec4(fogged(c, w.xyz), cover);
}`;

const TRAIL_VERT = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uEye, uAir; uniform sampler2D uRing; uniform ivec2 uSpan; uniform vec4 uHead; uniform float uNow, uPixel; uniform vec2 uFeed; /* distance head - last sample, in samples; 1 when moving */
${NOISE}
const int PER = ${PER}; const float HALF = ${(BEAD / THREAD / 2).toFixed(4)}, HOLDS = ${HOLDS};
out vec3 vP, vT, vS, vQ; out float vAge; flat out vec4 vBead; flat out float vUnit; /* vQ: along, across, squared thread radius, all in thread radii */
void at(int i, out vec4 a, out vec4 b){
  if(i >= uSpan.y){ a = vec4(uHead.xyz - uAir, uNow); b = vec4(uHead.w*${THREAD}, 1., 0., 0.); return; }
  int j = (max(i, uSpan.x) & ${RING - 1})*2; ivec2 t = ivec2(j & 255, j >> 8); a = texelFetch(uRing, t, 0); b = texelFetch(uRing, t + ivec2(1, 0), 0); }
/* old thread is so light that the air curls it */
vec3 place(int i){ vec4 a, b; at(i, a, b); float t = uNow - a.w; vec3 q = a.xyz/b.x*.021; return uAir + a.xyz + b.x*t*t*(vec3(vnoise(q), vnoise(q + 17.3), vnoise(q + 31.9)) - vec3(.5, .62, .5))*3.2; }
float sq(float x){ return x*x; }
float tail(int i){ return i >= uSpan.y ? 0. : float(uSpan.y - 1 - i) + uFeed.x; }
void main(){
  int k = uSpan.x + (gl_VertexID >> 2), i = k + (gl_VertexID >> 1 & 1), c = k/PER*PER; vec4 a, b, m, mb, e, eb; at(i, a, b); at(c + PER/2, m, mb); at(c + PER, e, eb);
  float rnd = h1(uint(c)), s = (float(i - c)/float(PER) - .5)*2.*HALF - (rnd - .5)*1.6, age = uNow - a.w, fed = .62*uFeed.y, x = age/HOLDS*(1. - fed*exp(-sq(tail(i)/11.))), xc = (uNow - m.w)/HOLDS*(1. - fed*exp(-sq(tail(c + PER/2)/11.))), fall = max(uNow - e.w - HOLDS*1.02, 0.);
  /* capillary thinning; the bead of each cell drinks the thread (Plateau-Rayleigh), breaks off, falls, dies */
  float thin = 1. - x, thread = b.y*b.y*(thin > 0. ? thin*sqrt(thin) : thin*8.), grown = smoothstep(.12, 1., xc), left = 1. - smoothstep(.15, 1.2, fall), size = 1.89*pow(mb.y, .667)*(.78 + .44*h1(uint(c) + 77u))*left;
  float ripe = smoothstep(.45, 1.05, xc); vBead = vec4(size*size*pow(grown, 1.3), mix(HALF*.8, max(size, .01), sqrt(ripe)), 2.2 - 1.2*ripe, 0.); vQ.z = thread; /* height, half length, 2 = a swelling .. 1 = a sphere */
  vec3 P = place(i), C = place(c + PER/2), T = normalize(place(i + 1) - place(i - 1) + .01*(P - place(i - 2)) + 1e-9), V = normalize(uEye - C), D = normalize(place(c + PER/2 + 1) - place(c + PER/2 - 1) + 1e-9);
  /* a droplet is round from every side: its axis turns into the picture plane */
  float free = smoothstep(.7, 1.05, xc); D = normalize(D - V*dot(D, V)*free*.999 + 1e-9); float near = free*(1. - smoothstep(size, HALF, abs(s)));
  P = mix(P, C + D*s*mb.x, near); T = normalize(mix(T, D, near)); P.y -= .5*14.*sqrt(uHead.w)*fall*fall;
  V = uEye - P; float dist = length(V), px = dist*uPixel/b.x, w = sqrt(max(thread, 0.) + size*size)*1.05 + .05 + 1.5*px; vec3 S = cross(T, V/dist); S /= max(length(S), 1e-4);
  float side = float(gl_VertexID & 1)*2. - 1.; vP = P + S*side*w*b.x; vT = T; vS = S; vQ.xy = vec2(s, side*w); vAge = age; vUnit = mb.x;
  gl_Position = left <= 0. ? vec4(2., 2., 2., 1.) : projectionMatrix*viewMatrix*vec4(vP, 1.);
}`;

const TRAIL_FRAG = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
in vec3 vP, vT, vS, vQ; in float vAge; flat in vec4 vBead; flat in float vUnit; uniform float uHeat; uniform mat4 viewMatrix, projectionMatrix; out vec4 o;
${NOISE}${LIGHT}${GOLD_GLSL}${LIQUID}
void main(){
  /* the round profile r²(s) of a bead on a thread is evaluated here, so the outline never shows its segments */
  float s = vQ.x, y = vQ.y, px = max(length(vec2(dFdx(y), dFdy(y))), 1e-5), q = 1. - sq(s/vBead.y), r2 = q > 0. ? max(vQ.z, 0.) + vBead.x*pow(q, vBead.z) : vQ.z;
  if(r2 <= 0.) discard;
  float slope = q > 0. ? -vBead.x*vBead.z*pow(q, vBead.z - 1.)*s/sq(vBead.y) : 0., r = sqrt(r2), w = max(r, .7*px), cover = clamp(.5 - (y*y - w*w)/(2.*sqrt(y*y + slope*slope) + 1e-6)/px, 0., 1.)*r/w;
  if(cover < (uDetail > 0. ? .04 : fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))))) discard;
  vec3 v = normalize(uEye - vP), S = normalize(vS), T = normalize(vT), N = cross(S, T); if(dot(N, v) < 0.) N = -N; y *= r/w; float z = sqrt(max(r2 - y*y, 0.));
  vec3 n = normalize(S*y + N*z - T*slope), p = vP + N*z*vUnit; vec4 k = projectionMatrix*viewMatrix*vec4(p, 1.); gl_FragDepth = k.z/k.w*.5 + .5;
  o = vec4(fogged(liquid(p, n, v, uHeat*exp(-vAge*2.4), vec2(${(1 / THREAD).toFixed(4)}, r)/px, 0.), p), cover);
}`;

const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);

/** The visitor: a drop of molten gold on a spring, the thread it leaves behind, and the lamp of the scene. */
export class Drop {
  constructor() {
    this.target = new THREE.Vector3(); this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.scale = .012; this.carry = new THREE.Vector3(); this.hold = 0; this.light = 1; this.gain = 1; this.attractors = []; this.clear = null; // clear(p), as for the camera
    this.from = new THREE.Vector3(); this.dir = new THREE.Vector3(0, 1, 0); this.was = new THREE.Vector3(); this.moved = new THREE.Vector3(); this.h = 0; this.air = new THREE.Vector3(); this.rel = new THREE.Vector3(); this.run = new THREE.Vector3(); // how far the air has gone; place and speed of the drop in it
    this.Q = new Float64Array(6); this.dQ = new Float64Array(6); this.O = new THREE.Vector3(); this.dO = new THREE.Vector3(); // surface tension: quadrupole (xx yy zz xy xz yz) and octupole
    this.tips = Array.from({ length: TIPS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3() }));
    this.ring = new Float32Array(RING * 8); this.path = new Float64Array(PATH * 3); this.first = this.last = this.steps = this.feed = 0; this.tail = this.dTail = 0; // length of the tail, in radii
    const v4 = n => ({ value: Array.from({ length: n }, () => new THREE.Vector4(0, 1, 0, 0)) }), tex = this.tex = Object.assign(new THREE.DataTexture(this.ring, 256, RING / 128, THREE.RGBAFormat, THREE.FloatType), { needsUpdate: true });
    this.uniforms = { ...G, uHead: { value: new THREE.Vector4() }, uB: v4(8), uTip: v4(NT), uBend: { value: Array.from({ length: NT }, () => new THREE.Vector3()) }, uQ: { value: new THREE.Matrix3() }, uOct: { value: this.O }, uHold: { value: 0 }, uGirth: { value: new THREE.Vector2(1, THREAD) }, uGain: { value: 1 }, uHeat: { value: 0 }, uNow: { value: 0 }, uRing: { value: tex }, uSpan: { value: new THREE.Vector2() }, uAir: { value: this.air }, uPixel: { value: .001 }, uFeed: { value: new THREE.Vector2() } };
    const mesh = (n, vertexShader, fragmentShader) => {
      const idx = new Uint16Array(n * 6), geo = new THREE.BufferGeometry(); for (let i = 0; i < n; i++) idx.set([0, 1, 2, 2, 1, 3].map(k => k + i * 4), i * 6);
      const m = new THREE.Mesh(geo.setIndex(new THREE.BufferAttribute(idx, 1)), new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, alphaToCoverage: true, uniforms: this.uniforms, vertexShader, fragmentShader }));
      m.frustumCulled = m.matrixAutoUpdate = false; m.layers.enable(2); return m;
    };
    this.body = mesh(1, BODY_VERT, BODY_FRAG); this.trail = mesh(RING, TRAIL_VERT, TRAIL_FRAG); this.object = new THREE.Group().add(this.body, this.trail);
    this.trail.onBeforeRender = (r, s, cam) => { this.uniforms.uPixel.value = 2 / (cam.projectionMatrix.elements[5] * (r.getRenderTarget()?.height ?? r.domElement.height)); this.trail.material.uniformsNeedUpdate = true; };
    this.reset(0, 0, 0);
  }

  reset(x, y, z) {
    this.pos.set(x, y, z); for (const v of [this.target, this.from, this.was, this.rel]) v.copy(this.pos);
    for (const v of [this.air, this.run, this.vel, this.O, this.dO, ...this.tips.flatMap(t => [t.p, t.v])]) v.set(0, 0, 0);
    this.Q.fill(0); this.dQ.fill(0); this.first = this.last; this.steps = this.h = this.tail = this.dTail = 0;
  }

  off(i, q) { const { ring } = this, j = (i & RING - 1) * 8; return Math.hypot(ring[j] - q.x, ring[j + 1] - q.y, ring[j + 2] - q.z); }

  /** One more sample at the young end of the thread. Surface tension rounds the corners behind it. */
  lay(x, y, z, t, w) {
    const { ring } = this, i = (this.last++ & RING - 1) * 8; ring[i] = x; ring[i + 1] = y; ring[i + 2] = z; ring[i + 3] = t; ring[i + 4] = this.scale * THREAD; ring[i + 5] = w; this.tex.needsUpdate = true;
    for (let k = this.last - 2; k > this.first && k > this.last - 9; k--) for (let c = 0, m = (k & RING - 1) * 8, l = (k - 1 & RING - 1) * 8, r = (k + 1 & RING - 1) * 8; c < 3; c++) ring[m + c] = .5 * ring[m + c] + .25 * (ring[l + c] + ring[r + c]);
  }

  /** In the air, the head went from (p0, v0) to where it is now in e seconds: lay thread at equal distances along that arc. */
  thread(p0, v0, e, now, w) {
    const { rel: p, run: v, ring } = this, len = p0.distanceTo(p), step = this.scale * BEAD / PER; let d = step;
    if (Math.max(len, this.last > this.first ? this.off(this.last - 1, p0) : 0) > step * RING) { this.first = this.last; return; } // a leap longer than all the thread there is: it snaps
    while (this.last - this.first > 1 && (d = this.off(this.last - 1, p)) < this.scale * .8 && this.off(this.last - 2, p) < d) this.last--; // going back over its own thread, the body drinks it
    while (this.last > this.first && (d = this.off(this.last - 1, p0)) > step * 1.5) { const j = (this.last - 1 & RING - 1) * 8, f = step / d; this.lay(ring[j] + (p0.x - ring[j]) * f, ring[j + 1] + (p0.y - ring[j + 1]) * f, ring[j + 2] + (p0.z - ring[j + 2]) * f, now - e, w); }
    for (let at = Math.max(step - d, 0); at < len; at += step) {
      const f = at / len, g = 1 - f, h0 = g * g * (1 + 2 * f), h1 = f * f * (3 - 2 * f), k0 = f * g * g * e, k1 = -f * f * g * e;
      this.lay(p0.x * h0 + p.x * h1 + v0.x * k0 + v.x * k1, p0.y * h0 + p.y * h1 + v0.y * k0 + v.y * k1, p0.z * h0 + p.z * h1 + v0.z * k0 + v.z * k1, now - e * g, w);
    }
  }

  /** The point of the path l metres behind the head; ahead of it when l < 0. */
  behind(l, out) {
    const { path } = this; out.copy(this.rel); if (l <= 0) return out.addScaledVector(this.dir, -l);
    for (let i = this.steps - 1; i >= 0 && i >= this.steps - PATH; i--) {
      const j = (i & PATH - 1) * 3, x = path[j] - out.x, y = path[j + 1] - out.y, z = path[j + 2] - out.z, d = Math.hypot(x, y, z);
      if (d >= l) { const f = l / d; out.x += x * f; out.y += y * f; out.z += z * f; return out; }
      out.x += x; out.y += y; out.z += z; l -= d;
    }
    return out;
  }

  update(dt, now) {
    dt = Math.min(dt, .05); const { pos: p, vel: v, rel, run, air, target: t, from, dir, Q, dQ, O, dO, tips, uniforms: U } = this, R = this.scale, n = Math.max(1, Math.round(dt * 240)), e = dt / n;
    const slow = (R / .012) ** -.12, w2 = 18 * slow, w3 = w2 * 1.94; let sp = 0, width = 1; // big things ring slower
    this.h += (this.hold - this.h) * (1 - Math.exp(-dt * 4)); const h = this.h, breath = Math.sin(now * 1.45) * .6 + Math.sin(now * .83 + 1) * .4;
    for (let k = 1; k <= n && dt > 0; k++) {
      const f = k / n; a.copy(p).sub(air); b.copy(v).addScaledVector(this.carry, -STREAM); c.lerpVectors(from, t, f).sub(p).multiplyScalar(W * W).addScaledVector(d.copy(v).sub(this.carry), -2 * Z * W); v.addScaledVector(c, e); p.addScaledVector(v, e); rel.copy(p).sub(air.addScaledVector(this.carry, STREAM * e)); run.copy(v).addScaledVector(this.carry, -STREAM);
      sp = run.length() / R; width = .66 + .5 * Math.exp(-sp / 45); if (sp > .4) dir.copy(run).divideScalar(sp * R); // radii per second
      this.path.set([rel.x, rel.y, rel.z], (this.steps++ & PATH - 1) * 3); this.thread(a, b, e, now - dt * (1 - f), THREE.MathUtils.smoothstep(sp, .3, 2.5) * width);
      const s = .30 * (1 - Math.exp(-sp / 28)), g = (.045 + .016 * breath) * (1 - s / .3), { x, y, z } = dir, jolt = c.length() / R, soft = .9 / (1 + jolt / 900);
      for (let i = 0; i < 6; i++) { const eq = s * (1.5 * [x * x, y * y, z * z, x * y, x * z, y * z][i] - (i < 3 ? .5 : 0)) + g * [-.5, 1, -.5, 0, 0, 0][i]; dQ[i] += (w2 * w2 * (eq - Q[i]) - .22 * w2 * dQ[i]) * e; Q[i] = THREE.MathUtils.clamp(Q[i] + dQ[i] * e, -.34, .42); }
      dO.addScaledVector(c, soft * .12 / R * e).addScaledVector(O, -w3 * w3 * e).multiplyScalar(1 - .3 * w3 * e); O.addScaledVector(dO, e).clampLength(0, .13); dO.y -= w3 * w3 * (.030 + .010 * breath) * (1 - s / .3) * e; // hangs like a pear
      this.dTail += (TAIL * TAIL * slow * slow * (4.3 * (1 - Math.exp(-sp / 15)) - this.tail) - 1.1 * TAIL * slow * this.dTail) * e; this.tail = Math.max(0, Math.min(this.tail + this.dTail * e, this.tail + sp * e)); // it cannot grow faster than the head runs away
    }
    from.copy(t); this.clear?.(p); rel.copy(p).sub(air); // out of what it must not go through
    if (air.lengthSq() > 2.5e5) { for (const [x, step] of [[this.ring, 8], [this.path, 3]]) for (let i = 0; i < x.length; i += step) { x[i] += air.x; x[i + 1] += air.y; x[i + 2] += air.z; } this.was.add(air); rel.copy(p); air.set(0, 0, 0); this.tex.needsUpdate = true; } // half a kilometre: single precision would start to show
    while (this.first < this.last && now - this.ring[(Math.min(this.first + PER, this.last) - 1 & RING - 1) * 8 + 3] > LIFE || this.last - this.first > RING - 2 * PER) this.first = Math.min(this.first + PER, this.last);
    // the body: a sphere that hangs and breathes at rest, a teardrop along its own path when it moves
    const L = this.tail, out = Math.min(L / 3.4, 1), size = (1 - .13 * out) * (1 + .15 * h + .012 * breath);
    U.uB.value[0].set(0, 0, 0, size);
    for (let i = 1; i < 8; i++) { this.behind(L * R * i / 7, a).sub(rel).divideScalar(R); U.uB.value[i].set(a.x, a.y, a.z, 0); }
    const back = L * PER / BEAD, k = (Math.max(this.first, this.last - 1 - Math.round(back)) & RING - 1) * 8, thin = this.last > this.first ? this.ring[k + 5] * Math.max(0, 1 - (now - this.ring[k + 3]) / HOLDS * (1 - .62 * this.feed * Math.exp(-((back / 11) ** 2)))) ** .75 : width;
    const end = U.uB.value[7], open = THREE.MathUtils.smoothstep((Math.hypot(end.x, end.y, end.z) + .05) / (L + .05), .3, .7); // 0 when the tail is folded back on itself: the head takes it in
    U.uGirth.value.set(THREE.MathUtils.smoothstep(L, .2, 1.6) * open * (1 + .1 * h), THREAD * thin * .95 * open - .05 * (1 - open)); // it ends as thick as the thread it runs into
    // tendrils: each tip is a mass on its own spring, so it trails when the drop moves
    const moved = this.moved.copy(rel).sub(this.was).divideScalar(R); this.was.copy(rel);
    for (let j = 0; j < TIPS; j++) {
      const T = tips[j], A = this.attractors[j]; let L; T.p.sub(moved);
      if (A) { a.set(A.x, A.y, A.z).sub(p).divideScalar(R); L = Math.min(a.length(), 1 + 4.4 * h * A.w); a.setLength(h > .01 ? L : .3); } else a.set(0, 0, 0);
      T.v.addScaledVector(a.sub(T.p), 60 * dt).multiplyScalar(Math.exp(-8 * dt)); T.p.addScaledVector(T.v, dt).clampLength(0, 6); L = T.p.length();
      a.copy(T.p).addScaledVector(Y, 1e-3).normalize(); b.crossVectors(a, Math.abs(a.y) < .9 ? Y : X).normalize(); c.crossVectors(a, b);
      for (let k = 0; k < FAN; k++) {
        const f = now * .3 + j * 1.9, r = k * .55, len = L * (k ? .6 : 1), m = len * .14, i = j * FAN + k, s1 = m * Math.sin(now * 1.1 + j * 2.1 + k * .7), s2 = m * Math.cos(now * .87 + j * 1.3 + k * .9);
        d.copy(a).addScaledVector(b, r * Math.cos(f)).addScaledVector(c, r * Math.sin(f)).setLength(Math.max(len, .05)); U.uTip.value[i].set(d.x, d.y, d.z, k ? .40 : .52); const B = U.uBend.value[i].copy(b).multiplyScalar(s1).addScaledVector(c, s2); B.addScaledVector(d, -B.dot(d) / d.lengthSq()); // the shader projects on the chord: a bend must be square to it
      }
    }
    const live = 1 + .026 * Math.sin(now * 7.3) + .018 * Math.sin(now * 11.9 + 1.3) + .012 * Math.sin(now * 23.7), glow = this.light * (1 + 1.1 * h) * live;
    U.uHead.value.set(p.x, p.y, p.z, R); U.uQ.value.set(Q[0], Q[3], Q[4], Q[3], Q[1], Q[5], Q[4], Q[5], Q[2]); U.uHold.value = h; U.uNow.value = now; U.uHeat.value = Math.min(1, (.46 + .12 * h) * Math.sqrt(this.light) * live); U.uSpan.value.set(this.first, this.last); this.feed += (Math.min(1, sp / 2) - this.feed) * (1 - Math.exp(-dt * 5)); U.uFeed.value.set(this.last > this.first ? this.off(this.last - 1, rel) / R * PER / BEAD : 0, this.feed);
    const sky = G.uHorizon.value; U.uGain.value = Math.max(1, 1.1 / (sky.x * .3 + sky.y * .5 + sky.z * .2 + .02));
    this.trail.visible = this.last > this.first; this.trail.geometry.setDrawRange(0, (this.last - this.first) * 6);
    G.uGold.value.set(p.x, p.y, p.z, R * size); G.uGoldCol.value.set(9, 5.2, 1.7).multiplyScalar(glow * this.gain);
  }
}

import * as THREE from 'three';
import { G, NOISE, LIGHT } from '../render/shared.js';
import { GOLD_GLSL } from '../render/gold.js';
import { pass, run, target } from '../core/fsq.js';

const BURSTS = 64;   // per step
const LAYERS = 3;    // worst case: the sprites of one draw never cover more than this many screens (expected value)

const SIM = side => /* glsl */`
layout(location = 0) out vec4 oP; layout(location = 1) out vec4 oV; layout(location = 2) out vec4 oK; /* position, age | velocity, spin (< 0: lies on the lacquer) | size, heat, life, seed */
uniform sampler2D uP, uV, uK; uniform vec4 uBurst[${BURSTS * 3}], uVolume, uAttract, uGold; uniform vec3 uWind; uniform ivec4 uRing; /* first slot born now, flakes born, bursts, ambient flakes */ uniform int uAir; uniform float uDt, uTime;
${NOISE}
float sq(float x){ return x*x; }
uint seed; float rnd(){ seed = uh(seed); return float(seed >> 8u)/16777216.; }
vec3 ball(){ float z = rnd()*2. - 1., a = rnd()*6.2831853, r = pow(rnd(), 1./3.), s = sqrt(1. - z*z); return r*vec3(s*cos(a), z, s*sin(a)); }
vec3 grad(vec3 p){ vec3 f = floor(p); ivec3 i = ivec3(f); f = p - f; vec3 u = f*f*f*(f*(f*6. - 15.) + 10.), d = 30.*f*f*(f*(f - 2.) + 1.);
  float a = h3(i), b = h3(i + ivec3(1,0,0)), c = h3(i + ivec3(0,1,0)), e = h3(i + ivec3(1,1,0)), g = h3(i + ivec3(0,0,1)), h = h3(i + ivec3(1,0,1)), k = h3(i + ivec3(0,1,1)), l = h3(i + ivec3(1,1,1));
  float k1 = b - a, k2 = c - a, k3 = g - a, k4 = a - b - c + e, k5 = a - c - g + k, k6 = a - b - g + h, k7 = -a + b + c - e + g - h - k + l;
  return d*vec3(k1 + k4*u.y + k6*u.z + k7*u.y*u.z, k2 + k5*u.z + k4*u.x + k7*u.z*u.x, k3 + k6*u.x + k5*u.y + k7*u.x*u.y); }
/* divergence-free air: the cross product of two gradients */
vec3 curl(vec3 p){ return cross(grad(p), grad(p + 31.7)); }
void main(){
  ivec2 t = ivec2(gl_FragCoord.xy); int id = t.y*${side} + t.x; vec4 P = texelFetch(uP, t, 0), V = texelFetch(uV, t, 0), K = texelFetch(uK, t, 0); seed = uint(id)*2654435u ^ floatBitsToUint(uTime);
  float S = uVolume.w; bool dead = P.w >= K.z;
  if(id < uAir){
    if(id >= uRing.w) K.z = 0.; /* not wanted: dies where it is */
    else if(dead || distance(P.xyz, uVolume.xyz) > S*1.05){ P = vec4(uVolume.xyz + ball()*S, 0.); V = vec4(uWind, rnd()*6.28); K = vec4(.0019*pow(S, .9)*mix(.5, 1.9, pow(rnd(), 3.)), 0., mix(5., 14., rnd()), rnd()); }
  } else {
    int k = id - uAir - uRing.x; if(k < 0) k += ${side * side} - uAir;
    if(k < uRing.y){ int b = 0; for(int i = 1; i < uRing.z; i++) if(k >= int(uBurst[i*3].w)) b = i;
      vec4 A = uBurst[b*3], B = uBurst[b*3 + 1], C = uBurst[b*3 + 2]; P = vec4(A.xyz + ball()*B.w, 0.); V = vec4(B.xyz + ball()*C.x, rnd()*6.28); K = vec4(C.y*mix(.55, 1.7, sq(rnd())), C.w*mix(.6, 1., rnd()), C.z*mix(.6, 1.3, rnd()), rnd()); }
  }
  float r = K.w; vec3 n = vec3(fract(r*7.13), fract(r*31.7), fract(r*113.)), d = P.xyz - uAttract.xyz; float D = length(d) + 1e-6, call = K.y < 0. ? 0. : uAttract.w*smoothstep(1.8, .7, D/S);
  if(V.w < 0. && call > .15 + .7*n.x) V.w = -V.w; /* what lies on the lacquer takes off again when the gold calls */
  if(P.w < K.z && V.w >= 0.){
    float drag = 1./(6.*sqrt(K.x)), fall = 2.5*sqrt(K.x)*(id < uAir ? .35 : 1.); vec3 q = P.xyz*2.2/S + vec3(0., -uTime*.04, uTime*.025);
    /* a falling leaf swings in moving air */
    vec3 air = uWind + (curl(q) + .55*curl(q*2.7 + 5.))*.10*pow(S, .85), want = air + fall*vec3(.8*cos(V.w*.7), -1. + .5*sin(V.w*1.4), .8*sin(V.w*.7 + r*9.));
    if(K.y < 0.){ drag = K.w < .35 ? .22 : 1.1; want = uWind + vec3(0., -9.8/drag, 0.); } /* below zero degrees of gold: water. One part in three falls as drops, the rest hangs as mist */
    if(call > 0.){ /* the gold calls: spiral in, settle on tilted orbits around it, like the rings of a planet */
      vec3 A = normalize(vec3(.30 + .5*(n.y - .5), 1., .22 + .5*(n.z - .5))); float R = uGold.w, o = R*(1.9 + 8.*n.x*n.x), in_ = clamp((o - D)*1.6, -S*.6, S*.3), h = dot(A, d);
      want = mix(want, d/D*in_ + cross(A, d)/D*(5.5*pow(R/.012, -.12)*sqrt(R*o) + .6*abs(in_)) - A*h*1.6 + air*.3, call); drag += 6.*call; }
    V.xyz = mix(want, V.xyz, exp(-uDt*drag)); float y = P.y; P.xyz += V.xyz*uDt; V.w += uDt*(1.6 + 6.*n.y);
    if(P.y < 0. && K.y < 0.) P.w = K.z; else if(y >= 0. && P.y < 0.){ P.y = 0.; V = vec4(0., 0., 0., -1. - n.z); if(id < uAir) P.w = max(P.w, K.z*.7); } /* gold powder sprinkled on wet lacquer stays there */
  }
  P.w += uDt; oP = P; oV = V; oK = K;
}`;

const VERT = side => /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
uniform mat4 viewMatrix, projectionMatrix; uniform sampler2D uP, uV, uK; uniform vec4 uVolume, uLens; /* focus, blur radius in pixels at infinity, largest blur radius, sprite area allowed per flake */ uniform ivec4 uCount; /* ambient, all, first burst slot, - */ uniform vec2 uRes;
out vec4 vC; out vec2 vQ, vL; flat out vec4 vShape; flat out vec2 vZ; flat out uint vId;
${NOISE}${LIGHT.replace('gl_FragCoord.xy', 'vec2(0.)')}${GOLD_GLSL}
/* a leaf is flat: one mirror, so it is mostly dark, and flashes when it lines up */
vec3 glint(vec3 n, vec3 v, vec3 p){
  if(dot(n, v) < 0.) n = -n; vec3 c = envSpec(reflect(-v, n), .45); float m = dot(n, uMoonDir) > 0. ? dot(n, normalize(v + uMoonDir)) : 0.; c += uMoonCol*(60.*pow(m, 420.) + 2.5*pow(m, 32.));
  vec3 L = uGold.xyz - p; float D = dot(L, L), R = uGold.w*uGold.w; L /= sqrt(D); m = dot(n, L) > 0. ? max(dot(n, normalize(v + L)), 0.) : 0.;
  return (c + uGoldCol*R*60./(D + R*3.)*(2.2*pow(m, 220.) + .3*pow(m, 12.)))*GOLD_F0;
}
void main(){
  gl_Position = vec4(2., 2., 2., 1.); vC = vec4(0.); vQ = vL = vec2(0.); vShape = vec4(0.); vZ = vec2(0.); int n = gl_InstanceID; bool sea = n >= uCount.y; if(sea) n -= uCount.y;
  int id = n < uCount.x ? n : n - uCount.x + uCount.z; ivec2 t = ivec2(id % ${side}, id/${side}); vId = uint(id); vec4 P = texelFetch(uP, t, 0), K = texelFetch(uK, t, 0); if(P.w >= K.z) return;
  float x = P.w/K.z, size = K.x*smoothstep(0., .06, x)*smoothstep(1., .6, x), light = 1.;
  if(id < uCount.z) size *= min(float(uCount.x - id)/(.15*float(uCount.z)), 1.)*smoothstep(1., .8, distance(P.xyz, uVolume.xyz)/uVolume.w);
  bool water = K.y < 0., mist = water && K.w > .35; if(mist) size *= 5. + 13.*x;
  vec3 p = P.xyz, eye = uEye; if(sea){ if(p.y < size || eye.y <= 0.) return; p.y = -p.y; eye.y = -eye.y; }
  vec3 q = (viewMatrix*vec4(p, 1.)).xyz; float z = -q.z; if(size <= 0. || z < uLens.x*.04) return; vec4 clip = projectionMatrix*vec4(q, 1.); float zoom = projectionMatrix[1][1]*uRes.y*.5/z;
  vec4 V = texelFetch(uV, t, 0); float y = 6.2831853*h1(vId*3u + 1u) + V.w*.37, l = 2.*h1(vId*3u + 2u) - 1.; vec3 A = vec3(sqrt(1. - l*l)*vec2(cos(y), sin(y)), l).xzy, E = normalize(cross(A, abs(A.y) < .8 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))), N = cos(V.w)*E + sin(V.w)*cross(A, E);
  if(V.w < 0.){ N = normalize(vec3(A.x*.12, 1., A.z*.12)); A = normalize(cross(N, vec3(A.z, .01, A.x))); }
  vec3 B = cross(N, A); mat3 W = mat3(viewMatrix); if(sea) W = W*mat3(1., 0., 0., 0., -1., 0., 0., 0., 1.); float s = size*.5*zoom; vec2 du = (W*A).xy*s, dv = (W*B).xy*s*.78; float det = du.x*dv.y - du.y*dv.x, big = max(length(du), length(dv)), area = abs(det)*.83; /* area/pi of the leaf */
  /* thin lens; the disc keeps the energy of the leaf */
  float blur = min(uLens.y*abs(z - uLens.x)/z, uLens.z), R = sqrt(blur*blur + area + .3), disc = water ? 1. : max(smoothstep(.3, 1.1, blur/big), smoothstep(2.4, 1.5, big)), rad = mix(big*1.15 + blur, R, disc)*1.06 + 1.3;
  float keep = min(uLens.w*(mist ? (uDetail > .9 ? 40. : 10.) : 1.)/(4.*rad*rad), 1.); /* mist is made of large puffs, or it is not mist */ light *= clamp((1.25*keep - K.w)/(.25*keep), 0., 1.)/sqrt(keep); if(light <= 0.) return; /* too many big discs: draw fewer, brighter ones */
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1)*2. - 1.; vQ = c*rad; det = (det < 0. ? -1. : 1.)*max(abs(det), .03*big*big); vL = vec2(vQ.x*dv.y - vQ.y*dv.x, vQ.y*du.x - vQ.x*du.y)/det;
  /* at night a speck hardly hides what is behind it (gold powder, not dirt); in a white room it must, or it is lost */
  float veil = mix(.25, 1., max(smoothstep(2., 8., big), smoothstep(.12, .4, uHorizon.g))); vec3 col = water ? (uMoonCol*.16 + uGlow*1.1 + uHorizon*2.2)*light : min(glint(normalize(N + (A*c.x + B*c.y)*.13*(1. - disc)), normalize(eye - P.xyz), P.xyz) + molten(K.y*exp(-P.w*min(2.2, 5./K.z)))*3., vec3(90.))*light; vC = vec4(undim(fogged(col, p)) - fogged(vec3(0.), p)*(1. - veil), veil)*(mist ? .16*(1. - x) : 1.); /* drawn after the samples are resolved */
  vZ = vec2(z, z*.012 + size*3.); if(sea){ vZ = vec2(z*uEye.y/(uEye.y + P.y), -1.); vC *= fresnel(vec3(.055), normalize(uEye - p).y).x; }
  vShape = vec4(R, blur, water ? 2. : disc, area/(R*R)); gl_Position = clip; gl_Position.xy += vQ/uRes*2.*clip.w; gl_Position.z = 0.;
}`;

const FRAG = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
in vec4 vC; in vec2 vQ, vL; flat in vec4 vShape; flat in vec2 vZ; flat in uint vId; uniform sampler2D uDepth; uniform vec2 uRes, uClip; out vec4 o;
${NOISE}
void main(){
  float R = vShape.x, d = length(vQ) - R, w = .8 + .06*R, a = smoothstep(w, -w, d)*(1. + .16*smoothstep(-.4*R, -w, d)*smoothstep(3., 9., R))*vShape.w;
  if(vShape.z < 1.){ /* in focus: a torn leaf with five edges */
    float f = -9.; for(int k = 0; k < 5; k++){ float t = (float(k) + .7*h1(vId*5u + uint(k)))*1.2566; f = max(f, dot(vL, vec2(cos(t), sin(t))) - .62 - .38*h1(vId*11u + uint(k))); }
    float e = .6 + vShape.y; a = mix(smoothstep(e, -e, f/max(length(vec2(dFdx(f), dFdy(f))), 1e-4)), a, vShape.z); }
  if(vShape.z > 1.){ a = smoothstep(R, 0., d + R); a *= a*vShape.w; } /* water has no edge */
  float z = uClip.x*uClip.y/(uClip.y - textureLod(uDepth, gl_FragCoord.xy/uRes, 0.).r*(uClip.y - uClip.x)); a *= vZ.y > 0. ? smoothstep(-vZ.y, 0., z - vZ.x) : smoothstep(.12, .05, abs(z/vZ.x - 1.)); /* a reflection shows only where the lacquer is */
  if(a < 1e-4) discard; o = vC*a;
}`;

/** Gold leaf in the air: up to side² flakes simulated on the GPU, a quarter of them reserved for the ambient volume. */
export class Dust {
  constructor(renderer, side = 256) {
    this.renderer = renderer; this.side = side; this.air = side * side / 4; this.room = side * side - this.air;
    this.attract = new THREE.Vector4(); this.wind = new THREE.Vector3(); this.volume = { center: new THREE.Vector3(), radius: 1, density: 0 };
    this.now = this.until = this.cursor = this.used = this.born = this.batch = this.count = this.share = 0; this.bursts = new Float32Array(BURSTS * 12);
    const rt = () => target(side, side, { count: 3, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.front = rt(); this.back = rt(); this.front.scissorTest = this.back.scissorTest = true;
    const state = { uP: { value: null }, uV: { value: null }, uK: { value: null }, uVolume: { value: new THREE.Vector4() } };
    this.sim = pass(SIM(side), { ...state, uBurst: { value: this.bursts }, uAttract: { value: this.attract }, uGold: G.uGold, uWind: { value: this.wind }, uRing: { value: new THREE.Vector4() }, uAir: { value: this.air }, uDt: { value: 0 }, uTime: { value: 0 } });
    const geo = new THREE.InstancedBufferGeometry(); geo.setIndex([0, 1, 2, 2, 1, 3]);
    this.look = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT(side), fragmentShader: FRAG, uniforms: { ...G, ...state, uLens: { value: new THREE.Vector4() }, uCount: { value: new THREE.Vector4() }, uRes: { value: new THREE.Vector2() }, uClip: { value: new THREE.Vector2() }, uDepth: { value: null } },
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.mesh = new THREE.Mesh(geo, this.look); this.mesh.frustumCulled = false; this.scene = new THREE.Scene().add(this.mesh);
  }

  /** n flakes from a ball of radius `spread` (m) around x,y,z, thrown at v plus up to `speed` (m/s) any way. size: m, life: s, heat: 0..1, below 0 it is water. Ignored beyond 64 bursts per step. */
  emit({ x, y, z, vx = 0, vy = 0, vz = 0, n = 12, spread = 0, speed = 0, size = .001, life = 2, heat = 0 }) {
    n = Math.min(Math.round(n), this.room - this.born); if (n < 1 || this.batch === BURSTS) return;
    this.bursts.set([x, y, z, this.born, vx, vy, vz, spread, speed, size, life, heat], this.batch++ * 12); this.born += n; this.until = Math.max(this.until, this.now + life * 1.3 + .1);
  }

  step(dt, now) {
    const { side, air, room, volume: v, sim: { uniforms: U } } = this, ambient = Math.round(THREE.MathUtils.clamp(v.density, 0, 1) * air); this.now = now;
    if (!this.born && !ambient && now > this.until) { this.count = this.used = this.cursor = 0; return; }
    U.uRing.value.set(this.cursor, this.born, this.batch, ambient); U.uVolume.value.set(v.center.x, v.center.y, v.center.z, v.radius); U.uDt.value = Math.min(dt, .05); U.uTime.value = now;
    this.used = Math.min(room, Math.max(this.used, this.cursor + this.born)); this.cursor = (this.cursor + this.born) % room; this.born = this.batch = 0; this.ambient = ambient; this.count = ambient + this.used;
    const row = ambient ? 0 : air / side; this.back.scissor.set(0, row, side, Math.ceil((air + this.used) / side) - row); // only the rows in use
    this.bind(U); run(this.renderer, this.sim, this.back); [this.front, this.back] = [this.back, this.front]; this.bind(this.look.uniforms);
  }

  bind(U) { [U.uP.value, U.uV.value, U.uK.value] = this.front.textures; }

  /** After the depth of field, on the full-size HDR image. Lengths in metres. */
  draw(renderer, camera, depthTexture, { focus, aperture, focalLength, sensorHeight }, target) {
    if (!this.count) { this.share = 0; return; }
    const U = this.look.uniforms, w = target?.width ?? renderer.domElement.width, h = target?.height ?? renderer.domElement.height, n = this.count * (G.uEye.value.y > 0 ? 2 : 1), share = LAYERS * w * h / n;
    this.share += (share - this.share) * (this.share && share > this.share ? .1 : 1); U.uRes.value.set(w, h); U.uClip.value.set(camera.near, camera.far); U.uDepth.value = depthTexture; U.uCount.value.set(this.ambient, this.count, this.air, 0);
    U.uLens.value.set(focus, .5 * aperture * focalLength / (focus - focalLength) / sensorHeight * h, h * .05, Math.min(this.share, h * h * .012)); this.mesh.geometry.instanceCount = n;
    renderer.setRenderTarget(target); renderer.render(this.scene, camera);
  }
}

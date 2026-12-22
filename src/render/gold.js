import * as THREE from 'three';
import { G, NOISE, LIGHT, SHARD_VERT } from './shared.js';
import { SWAY } from './ceramic.js';

export const GOLD_GLSL = /* glsl */`
const vec3 GOLD_F0 = vec3(1., .69, .29);
/* cooling metal: white-yellow, orange, then nothing */
vec3 molten(float h){ h = clamp(h, 0., 1.); return vec3(3.4, 1.55, .42)*h*h + vec3(2.4, 2.0, 1.2)*pow(h, 5.); }
`;

/** Kintsugi seams. Each half bead belongs to a shard, its crest to both neighbours, so the gold stretches like tissue. */
export function seamMaterial(own, { sway = false, crack = false } = {}) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, side: THREE.DoubleSide, defines: { ...(sway && { SWAYS: 1 }), ...(crack && { HAS_CRACK: 1 }) },
    uniforms: { ...G, uSeam: { value: new THREE.Vector4(.004, .0016, .7, 8) }, uFlow: { value: new THREE.Vector4(0, 0, 0, 0) }, uRing: { value: new THREE.Vector4(0, 0, 0, -1e3) }, uRingK: { value: new THREE.Vector3(0, 1, .1) }, uSize: { value: 1 }, uSway: { value: new THREE.Vector4() }, ...own },
    vertexShader: /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
uniform mat4 viewMatrix, projectionMatrix; uniform float uTime; uniform highp sampler2D uRest;
uniform vec4 uSeam; /* half width, height, seconds to grow, widest gap that still holds (in widths) */
uniform vec4 uFlow; /* rest-space point the gold came from, seconds per metre */
${SHARD_VERT}
in vec3 sPos, sDir; in vec2 sNrm, sShard, sInfo;
#ifdef HAS_CRACK
in float sBirth;
#endif
#ifdef SWAYS
${SWAY}
#endif
out vec3 vP, vL; centroid out vec3 vN; centroid out float vHeat; out float vS;
void main(){
  uint i = uint(sShard.x + .5), j = uint(sShard.y + .5); vec4 a, qa, b, qb; shardXf(i, a, qa); shardXf(j, b, qb);
  ivec2 ti = ivec2(int(i)*2 & 511, int(i)*2 >> 9), tj = ivec2(int(j)*2 & 511, int(j)*2 >> 9); vec3 ci = texelFetch(uRest, ti, 0).xyz*uScale, cj = texelFetch(uRest, tj, 0).xyz*uScale;
  float s = sInfo.x, w = sInfo.y*2.5; vec3 l = sPos*uScale, n = deoct(sNrm), d = sDir*2.;
  float x = -1.; if(a.w >= 0. && b.w >= 0.) x = (uTime -
#ifdef HAS_CRACK
    max(sBirth, max(a.w, b.w))
#else
    max(a.w, b.w)
#endif
    - distance(ci + l, uFlow.xyz)*uFlow.w)/uSeam.z;
  float g = x <= 0. ? 0. : 1. - exp(-5.*x)*cos(7.*x);
  vec3 base = a.xyz + rot(qa, l), other = b.xyz + rot(qb, l + ci - cj); float gap = distance(base, other)/uSeam.x; g *= smoothstep(uSeam.w, uSeam.w*.6, gap);
  float on = step(.01, g); /* no gold: the bead closes on its own line. Sending single vertices off screen would drag their triangles along */
  vec3 off = d*uSeam.x*w*s*(.35 + .65*g) + n*uSeam.y*w*(s < .3 ? 1. : s < .8 ? .74 : -.35)*g/(1. + gap*.35); off *= on;
  vec3 pa = a.xyz + rot(qa, l + off), pb = b.xyz + rot(qb, l + ci - cj + off); float k = on*(s < .3 ? .5 : s < .8 ? .16 : 0.);
  vP = mix(pa, pb, k);
#ifdef SWAYS
  vP = sway(vP);
#endif
  vP = uRootP + rot(uRootQ, vP); vN = rot(uRootQ, rot(qa, normalize(n*(1.25 - s*.75) + d*s*.8))); vL = ci + l + off; vS = s;
  vHeat = x <= 0. ? 0. : exp(-x*.9) + min(gap*.05, .25);
  gl_Position = projectionMatrix*viewMatrix*vec4(vP, 1.);
}`,
    fragmentShader: /* glsl */`
precision highp float; precision highp int; precision highp sampler2DShadow;
in vec3 vP, vL; centroid in vec3 vN; centroid in float vHeat; in float vS; uniform float uSize; out vec4 o;
uniform vec4 uRing; uniform vec3 uRingK; /* light running along the seams: rest-space origin and start; strength, metres per second, width */
${NOISE}${LIGHT}${GOLD_GLSL}
void main(){
  vec3 v = normalize(uEye - vP), n = normalize(vN); if(dot(n, v) < 0.) n = normalize(n - 2.*dot(n, v)*v*.6); vec3 q = vL/uSize;
  /* powder on a brush stroke: fine grain, a few slow swells where the lacquer pooled */
  vec3 k = mat3(0., .8, .6, -.8, .36, -.48, -.6, -.48, .64)*q; /* turned, or the lattice of the noise shows as little squares */
  float g = vnoise(k*110.), h = vnoise(q*22. - uTime*.35*vHeat), near = uDetail*smoothstep(.03, .008, length(fwidth(q)));
  n = normalize(n + (vec3(vnoise(k*131.), vnoise(k.yzx*97. + 9.), vnoise(k.zxy*173. + 23.)) - .5)*.24*near*(1. - vHeat*.7) + (vec3(h, vnoise(q*9. + 5.), vnoise(q*9. + 11.)) - .5)*(.10 + .25*clamp(vHeat, 0., 1.)));
  vec3 dx = dFdx(n), dy = dFdy(n); float rough = mix(.17 + .17*g, .08, clamp(vHeat*1.4, 0., 1.)); rough = sqrt(sqrt(min(pow(rough, 4.) + min((dot(dx, dx) + dot(dy, dy))*.5, .3) + .16*smoothstep(.12, .7, fwidth(vS)), 1.))); /* a seam thinner than a few pixels hides its curvature: matt, or it sparkles */
  float age = uTime - uRing.w, front = (age*uRingK.y - distance(vL, uRing.xyz))/uRingK.z, pulse = age < 0. ? 0. : uRingK.x*smoothstep(-.35, 0., front)*exp(-max(front, 0.))*exp(-age*.35);
  /* gold powder scatters: a broad lobe keeps the seam golden where a mirror would only show the night */
  vec3 f0 = GOLD_F0*vec3(1., .9, .7); /* a blue night turns pure gold khaki: the leaf is alloyed redder than the drop */
  Surf s = Surf(vP, n, v, f0*vec3(.40, .34, .28)*(.8 + .3*g), f0*(.92 + .08*g), rough, .9, 0., .35, molten(clamp(vHeat, 0., 1.))*(.8 + .5*h) + vec3(1.2, .62, .17)*pulse);
  o = vec4(fogged(lit(s), vP), 1.);
}`,
  });
}

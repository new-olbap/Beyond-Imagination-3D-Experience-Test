import * as THREE from 'three';

const v3 = (x = 0, y = 0, z = 0) => ({ value: new THREE.Vector3(x, y, z) });
const f = value => ({ value });

/** Uniforms shared by reference between every material of the world. Colours are linear HDR. */
export const G = {
  uTime: f(0),
  uEye: v3(),
  uMoonDir: v3(0, .3, -1),        // towards the light
  uMoonCol: v3(1.7, 1.85, 2.1),
  uMoonAng: f(.12),               // apparent radius of the moon in reflections (radians)
  uZenith: v3(.0028, .0045, .0095),
  uHorizon: v3(.016, .024, .040),
  uGround: v3(.0035, .0028, .0026),
  uGlow: v3(.15, .18, .225),       // haze lit by the moon around its direction
  uHalo: { value: new THREE.Vector4(0, 0, -1, 0) }, // where the mended moon is, how bright the mist around it
  uGold: { value: new THREE.Vector4(0, 1, 0, .02) }, // the visitor: position, radius
  uGoldCol: v3(0, 0, 0),
  uSeaWave: f(null), uSeaWindow: f(null), // the waves, for whatever floats on them
  uBoxDir: { value: [new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0)] }, // studio soft boxes at infinity
  uBoxU: { value: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)] },    // axis * half extent
  uBoxV: { value: [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 1)] },
  uBoxCol: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
  uFog: { value: new THREE.Vector4(.0009, .035, 0, 1) }, // density, height falloff, base height, amount
  uShadow: f(null),
  uShadowMat: { value: new THREE.Matrix4() },
  uShadowTexel: { value: new THREE.Vector3(1 / 2048, .02, 1) }, // texel, world size of a texel, strength
  uCobalt: f(null),
  uDetail: f(1),                  // 0 in the mirror pass, .5 on the lowest tier: no micro detail
};

export const NOISE = /* glsl */`
uint uh(uint x){ x = x * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return (x >> 22u) ^ x; }
float h1(uint x){ return float(uh(x) >> 8u) / 16777216.; }
float h3(ivec3 p){ return h1(uint(p.x) * 73856093u ^ uint(p.y) * 19349663u ^ uint(p.z) * 83492791u); }
float h2(ivec2 p){ return h1(uint(p.x) * 73856093u ^ uint(p.y) * 19349663u); }
float vnoise(vec3 p){ vec3 f = floor(p); ivec3 i = ivec3(f); f = p - f; f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(h3(i),h3(i+ivec3(1,0,0)),f.x),mix(h3(i+ivec3(0,1,0)),h3(i+ivec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+ivec3(0,0,1)),h3(i+ivec3(1,0,1)),f.x),mix(h3(i+ivec3(0,1,1)),h3(i+ivec3(1,1,1)),f.x),f.y),f.z); }
float vnoise(vec2 p){ vec2 f = floor(p); ivec2 i = ivec2(f); f = p - f; f = f*f*(3.-2.*f);
  return mix(mix(h2(i),h2(i+ivec2(1,0)),f.x),mix(h2(i+ivec2(0,1)),h2(i+ivec2(1,1)),f.x),f.y); }
float fbm(vec3 p){ return vnoise(p)*.533 + vnoise(p*2.03+7.1)*.267 + vnoise(p*4.1+3.3)*.133 + vnoise(p*8.3+1.7)*.067; }
float fbm(vec2 p){ return vnoise(p)*.533 + vnoise(p*2.03+7.1)*.267 + vnoise(p*4.1+3.3)*.133 + vnoise(p*8.3+1.7)*.067; }
/* distance to the nearest cell border: craze lines, ice cracks */
float cells(vec2 p, out float id){ ivec2 n = ivec2(floor(p)); vec2 f = p - floor(p); float d = 9.; vec2 mr; ivec2 mg;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ ivec2 g = ivec2(i,j); vec2 r = vec2(g) + vec2(h2(n+g), h2(n+g+ivec2(37,17)))*.9 - f; float q = dot(r,r); if(q<d){ d=q; mr=r; mg=g; } }
  id = h2(n+mg+5); d = 9.;
  for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ ivec2 g = mg + ivec2(i,j); vec2 r = vec2(g) + vec2(h2(n+g), h2(n+g+ivec2(37,17)))*.9 - f; if(dot(mr-r,mr-r)>1e-5) d = min(d, dot(.5*(mr+r), normalize(r-mr))); }
  return d; }
`;

/** Analytic light rig: no environment map, so moods can change every frame at no cost. */
/** The hardware averages the samples of a pixel before the lens sees them: what is brighter than white is compressed first, or one blinding sample swallows a smooth edge. */
export const DAZZLE = /* glsl */`
vec3 dim(vec3 c){ c = min(vec3(1e4), max(vec3(0), c)); /* one pixel that is not a number would spread through every blur and mip */ float m = max(c.r, max(c.g, c.b)); return m > 1. ? c*(2. - 1./m)/m : c; }
vec3 undim(vec3 c){ float m = max(c.r, max(c.g, c.b)); return m > 1. ? c/(m*(2. - min(m, 1.998))) : c; }
`;

export const LIGHT = /* glsl */`${DAZZLE}
#define PI 3.14159265
uniform float uTime; uniform vec3 uEye;
uniform vec3 uMoonDir, uMoonCol, uZenith, uHorizon, uGround, uGlow, uGoldCol; uniform float uMoonAng; uniform vec4 uGold;
uniform vec3 uBoxDir[3], uBoxU[3], uBoxV[3], uBoxCol[3];
uniform vec4 uFog, uHalo; uniform highp sampler2DShadow uShadow; uniform mat4 uShadowMat; uniform vec3 uShadowTexel; uniform float uDetail;

float sq(float x){ return x*x; }
/* sky without the moon body; blur 0..1 widens every feature */
vec3 skyBase(vec3 d, float blur){
  float y = d.y; vec3 c = mix(uHorizon, uZenith, pow(clamp(y / (1. + blur*.6) + blur*.12, 0., 1.), .42));
  float m = max(dot(d, uMoonDir), 0.); c += uGlow * (pow(m, mix(26., 3., blur)) * .55 + pow(m, 5.) * .16) * smoothstep(-.35, .12, y);
  return mix(uGround, c, smoothstep(-.03 - blur*.75, .03 + blur*.75, y));
}
/* the mist around the mended moon, once it no longer is the lamp of the scene but a body in it */
vec3 halo(vec3 d){ float m = max(dot(d, uHalo.xyz), 0.); return uHalo.w*(vec3(.17, .24, .42)*pow(m, 22.)*.30 + vec3(.08, .13, .27)*pow(m, 6.)*.13); }
/* what a polished thing sees: sky, moon disc, soft boxes, the horizon */
vec3 envSpec(vec3 r, float rough){
  float b = rough*rough; vec3 c = skyBase(r, sqrt(b));
  float a = acos(clamp(dot(r, uMoonDir), -1., 1.)), s = .012 + b*1.1, A = uMoonAng;
  c += uMoonCol * .55 * smoothstep(A + s, A - s, a) * (A*A) / sq(A + s*.7);
  for(int i=0;i<3;i++){ float k = dot(r, uBoxDir[i]); if(k > .02){ vec3 p = r/k; vec2 e = vec2(length(uBoxU[i]), length(uBoxV[i])), q = abs(vec2(dot(p, uBoxU[i]), dot(p, uBoxV[i])))/e; float w = .02 + b*1.6;
    vec2 t = smoothstep(e + w, e - w, q); c += uBoxCol[i] * t.x*t.y * (e.x*e.y)/((e.x + w*.8)*(e.y + w*.8)); } }
  return c;
}
vec3 envDiff(vec3 n){
  vec3 c = mix(uGround*.8 + uHorizon*.12, mix(uHorizon, uZenith, .45), smoothstep(-.9, .9, n.y)) + uGlow * .09 * sq(max(dot(n, uMoonDir)*.5 + .5, 0.));
  for(int i=0;i<3;i++){ float e = 4.*length(uBoxU[i])*length(uBoxV[i]); c += uBoxCol[i] * e/(PI*(1. + e*.6)) * sq(max(dot(n, uBoxDir[i])*.6 + .4, 0.)); }
  return c;
}
float shadowAt(vec3 p, vec3 n){
  vec3 q = (uShadowMat * vec4(p + n*uShadowTexel.y*(.6 + 3.2*sqrt(max(1. - sq(dot(n, uMoonDir)), 0.))), 1.)).xyz; /* the flatter the light, the further the filter reaches into the surface */ vec2 e = abs(q.xy*2. - 1.); if(max(e.x, e.y) > 1. || q.z > 1.) return 1.;
  float a = 6.2831*fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), s = 0.; mat2 R = mat2(cos(a), sin(a), -sin(a), cos(a));
  for(int i=0;i<9;i++){ float r = sqrt((float(i)+.5)/9.), t = float(i)*2.399963; s += texture(uShadow, vec3(q.xy + R*vec2(cos(t), sin(t))*r*uShadowTexel.x*2.6, q.z - .0002)); }
  float f = smoothstep(1., .85, max(e.x, e.y)); return mix(1., s/9., f*uShadowTexel.z);
}
vec3 fresnel(vec3 F0, float c){ c = max(1. - c, 0.); return F0 + (1. - F0)*(c*c)*(c*c)*c; } /* the cosine of two unit vectors can be 1.0000001, and pow() of a negative number is not a number */
float ggx(float nh, float a){ float d = nh*nh*(a*a - 1.) + 1.; return a*a/(PI*d*d); }
float vis(float nl, float nv, float a){ return .5/max(nl*sqrt(nv*nv*(1.-a*a)+a*a) + nv*sqrt(nl*nl*(1.-a*a)+a*a), 1e-4); }
vec3 envBRDF(vec3 F0, float rough, float nv){ vec4 r = rough*vec4(-1,-.0275,-.572,.022) + vec4(1,.0425,1.04,-.04); float a = min(r.x*r.x, exp2(-9.28*nv))*r.x + r.y; return F0*(-1.04*a + r.z) + 1.04*a + r.w - .04*(1.-F0)*0.; }

struct Surf { vec3 p, n, v, albedo, F0; float rough, ao, thin, wrap; vec3 emit; };
vec3 lit(Surf s){
  float nv = clamp(dot(s.n, s.v), .03, 1.), a = max(s.rough*s.rough, .002); vec3 c = s.emit;
  vec3 L = uGold.xyz - s.p; float D2 = dot(L, L), R = uGold.w; vec3 Ln = L/sqrt(D2); s.ao *= 1. - .8*clamp(dot(s.n, Ln)*R*R/D2, 0., 1.); /* what the gold drop nearly touches sees less of the sky */
  vec3 r = reflect(-s.v, s.n); float so = clamp(pow(nv + s.ao, exp2(-16.*s.rough - 1.)) - 1. + s.ao, 0., 1.);
  c += s.albedo * envDiff(s.n) * s.ao * mix(vec3(1), s.albedo*.6 + .4, 1. - s.ao);
  float metal = step(.3, s.F0.r), room = metal*smoothstep(.2, .5, uHorizon.g); /* in a white room gold is only gold where it mirrors something darker than the walls */
  c += envSpec(r, s.rough) * envBRDF(s.F0, s.rough, nv) * so * mix(1., .22 + .9*smoothstep(-.4, .3, r.y + .5*r.x), room);
  if(metal > 0.) c += (1. - room) * s.F0 * (uMoonCol*.045 + uGlow*.22 + uHorizon*1.4) * (.14 + 1.75*smoothstep(-.30, .38, r.y)*(1. - .62*smoothstep(.45, .97, r.y))) * (.45 + .55*s.ao); /* gold leaf is a thousand small mirrors, some of them always see the light: brightest towards the horizon, dark towards the ground. Without this the seams turn brown at night */
  /* moon: the only light that casts shadows */
  float sh = shadowAt(s.p, s.n), nl = dot(s.n, uMoonDir), d = max((nl + s.wrap)/sq(1. + s.wrap), 0.);
  vec3 h = normalize(s.v + uMoonDir); float sa = max(a, uMoonAng*.35);
  c += uMoonCol * sh * (s.albedo * d / PI + (nl > 0. ? fresnel(s.F0, max(dot(s.v, h), 0.)) * ggx(max(dot(s.n, h), 0.), sa) * vis(nl, nv, sa) * nl * .35 : vec3(0)));
  c += uMoonCol * s.albedo * s.thin * max(-nl*.8 + .2, 0.) / PI * vec3(1., .82, .62) * mix(sh, 1., .35);
  /* the gold drop: a small warm sphere light that never leaves the visitor's hand */
  vec3 cr = dot(L, r)*r - L, Lr = normalize(L + cr*clamp(R/max(length(cr), 1e-6), 0., 1.));
  float at = R*R*60./(D2 + R*R*8.), gl = dot(s.n, Ln), gr = max(dot(s.n, Lr), 0.), ga = clamp(a + R*.5/sqrt(D2), 0., 1.); h = normalize(s.v + Lr);
  c += uGoldCol * at * (s.albedo * max((gl + s.wrap*.5)/(1. + s.wrap*.5), 0.) / PI * mix(1., s.ao, .7) + s.albedo * s.thin * max(-gl, 0.) * .3 + fresnel(s.F0, max(dot(s.v, h), 0.)) * ggx(max(dot(s.n, h), 0.), ga) * vis(max(gr, .001), nv, ga) * gr * sq(a/ga));
  return c;
}
/* height fog lit by the moon, integrated along the view ray */
vec3 fogged(vec3 c, vec3 p){
  vec3 d = p - uEye; float t = length(d); d /= max(t, 1e-4); float k = uFog.y*d.y, e = uFog.x*exp(-uFog.y*max(uEye.y - uFog.z, 0.))*(abs(k*t) > 1e-3 ? (1. - exp(-k*t))/k : t);
  float f = 1. - exp(-max(e, 0.)*uFog.w); vec3 far = normalize(vec3(d.x, abs(d.y)*.5 + .015, d.z)), fc = skyBase(far, .25) + halo(far);
  return dim(mix(c, fc, f));
}
`;

export const SHARD_VERT = /* glsl */`
uniform highp sampler2D uShards, uSeaWave; uniform highp vec4 uSeaWindow; uniform float uScale; uniform vec2 uRaft; /* how high a loose shard floats, how far from its middle it feels the water */ uniform vec3 uRootP; uniform vec4 uRootQ; /* mended shards live in the frame of their body, loose ones in the world */
float swell(vec2 x){ vec2 u = (x - uSeaWindow.xy)*uSeaWindow.z + .5, e = smoothstep(0., .06, .5 - abs(u - .5)); return textureLod(uSeaWave, u, 0.).x*e.x*e.y; }
void shardXf(uint id, out vec4 a, out vec4 q){
  int i = int(id)*2; ivec2 t = ivec2(i & 511, i >> 9); a = texelFetch(uShards, t, 0); q = texelFetch(uShards, t + ivec2(1, 0), 0);
  if(a.w < 0. && a.w > -1.5 && a.y < uRaft.x*5.){ /* it rides the waves, and leans with them */
    vec2 r = vec2(uRaft.y, 0.); vec4 h = vec4(swell(a.xz + r), swell(a.xz - r), swell(a.xz + r.yx), swell(a.xz - r.yx))*(1. - smoothstep(1.5, 5., a.y/uRaft.x));
    vec3 k = vec3(h.w - h.z, 0., h.x - h.y)*.25/r.x; a.y += dot(h, vec4(.25)); q = normalize(vec4(q.xyz + q.w*k + cross(k, q.xyz), q.w - dot(k, q.xyz)));
  }
}
vec3 rot(vec4 q, vec3 v){ return v + 2.*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
vec3 deoct(vec2 e){ vec3 v = vec3(e, 1. - abs(e.x) - abs(e.y)); if(v.z < 0.) v.xy = (1. - abs(v.yx))*vec2(v.x >= 0. ? 1. : -1., v.y >= 0. ? 1. : -1.); return normalize(v); }
`;

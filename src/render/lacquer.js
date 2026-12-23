import * as THREE from 'three';
import { G, NOISE, LIGHT } from './shared.js';
import { GOLD_GLSL } from './gold.js';

/* The wind over open water: seven trains of waves that run through each other. Wave vector (1/m), speed of its phase (deep water), slope. */
const WIND = [0, .9, -.7, .35, -1.15, 1.3, -.2].map((a, i) => { const k = .19 * 1.52 ** i; return `vec4(${[k * Math.cos(a + .5), k * Math.sin(a + .5), Math.sqrt(9.8 * k), .016].map(x => x.toFixed(4))})`; });

/** The sea: black urushi, with gold flakes hanging in its depth and poured gold floating on it. Smooth as a mirror at the scale of a hand, and an ocean at the scale of a whale. */
export class Lacquer {
  constructor(seaUniforms, seaGLSL) {
    // log-polar: every cell has the same size on screen, and no huge triangle passes under the camera (their depth is garbage)
    const rings = 170, seg = 240, pos = new Float32Array((rings + 1) * (seg + 1) * 3), idx = [];
    for (let r = 0, k = 0; r <= rings; r++) for (let s = 0; s <= seg; s++, k += 3) { const a = s / seg * Math.PI * 2; pos.set([Math.cos(a), r ? (r - 1) / (rings - 1) : -1, Math.sin(a)], k); }
    for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) { const a = r * (seg + 1) + s, b = a + seg + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx);
    this.uniforms = { ...G, ...seaUniforms, uMirror: { value: null }, uMirrorMat: { value: new THREE.Matrix4() }, uCentre: { value: new THREE.Vector4(0, 0, 5000, .1) }, uSwell: { value: new THREE.Vector4(.004, 1, 0, 0) }, uFilm: { value: 1 }, uFlake: { value: 1 }, uMoonAt: { value: new THREE.Vector4(0, 1, 0, 1) }, uGlade: { value: new THREE.Vector3() } };
    this.mesh = new THREE.Mesh(geo, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.uniforms,
      vertexShader: /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
in vec3 position; uniform mat4 viewMatrix, projectionMatrix; uniform vec4 uCentre; out vec3 vP; ${seaGLSL}
void main(){ float d = position.y < 0. ? 0. : uCentre.w*pow(uCentre.z/uCentre.w, position.y); vec3 p = vec3(position.x*d + uCentre.x, 0., position.z*d + uCentre.y); p.y = seaSample(p.xz).x; vP = p; gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }`,
      fragmentShader: /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DShadow;
in vec3 vP; uniform sampler2D uMirror; uniform mat4 uMirrorMat; uniform vec4 uSwell; uniform float uFilm, uFlake; uniform vec4 uMoonAt; uniform vec3 uGlade; out vec4 o;
const vec4 WIND[7] = vec4[](${WIND});
${seaGLSL}${NOISE}${LIGHT}${GOLD_GLSL}
/* one layer of flakes on a grid whose cell follows the pixel size, so there is gold at every distance */
vec3 nashiji(vec2 p, vec3 v, float cell, float seed){
  vec2 q = p/cell; ivec2 c = ivec2(floor(q)) + int(seed*977.); if(h2(c) > .30) return vec3(0); vec2 f = q - floor(q) - (vec2(h2(c + 3), h2(c + 7))*.6 + .2);
  float a = h2(c + 13)*6.28, r = mix(.07, .17, h2(c + 19)); f = mat2(cos(a), sin(a), -sin(a), cos(a))*f; float m = smoothstep(r, r*.5, max(abs(f.x)*1.3, abs(f.y) + .35*abs(f.x)));
  vec3 n = normalize(vec3(h2(c + 29) - .5, 1.7, h2(c + 41) - .5)); vec3 h = normalize(v + uMoonDir), l = normalize(uGold.xyz - vP); float D = distance(uGold.xyz, vP);
  return m*vec3(1., .66, .27)*(.02 + uMoonCol*.35*pow(max(dot(n, h), 0.), 160.) + uHorizon*.7*pow(max(dot(n, v), 0.), 6.) + uGoldCol*uGold.w*uGold.w*9./(D*D + uGold.w*uGold.w*3.)*(.25 + pow(max(dot(n, normalize(v + l)), 0.), 40.)));
}
/* two noises around 0 whose cells keep about the same size on screen: octaves cross-fade, or the pattern beats against the pixels */
vec2 ripples(vec2 p, float cell){ float o = log2(cell), a = exp2(-floor(o)); p = mat2(.8, .6, -.6, .8)*p*a; return mix(vec2(vnoise(p), vnoise(p + 31.7)), vec2(vnoise(p*.5), vnoise(p*.5 + 31.7)), fract(o)) - .5; }
/* the mirror is smaller than the picture: a B-spline hides its pixels, polished lacquer is never quite glass anyway */
vec3 soft(vec2 u, float lod){
  vec2 z = vec2(textureSize(uMirror, int(lod))), p = u*z - .5, f = fract(p), i = p - f + .5; vec2 w0 = (1. - f)*(1. - f)*(1. - f)/6., w1 = 2./3. - .5*f*f*(2. - f), w3 = f*f*f/6., w2 = 1. - w0 - w1 - w3, a = w0 + w1, b = w2 + w3, s = (i - 1. + w1/a)/z, t = (i + 1. + w3/b)/z;
  return undim((textureLod(uMirror, s, lod).rgb*a.x + textureLod(uMirror, vec2(t.x, s.y), lod).rgb*b.x)*a.y + (textureLod(uMirror, vec2(s.x, t.y), lod).rgb*a.x + textureLod(uMirror, t, lod).rgb*b.x)*b.y);
}
void main(){
  vec3 d = uEye - vP; float t = length(d); vec3 v = d/t; vec4 w = seaSample(vP.xz); vec2 fp = fwidth(vP.xz); float px = max(max(fp.x, fp.y), 1e-6);
  /* slow breathing swell, always there */
  vec2 q = vP.xz; float T = uTime*uSwell.y; vec2 s = w.yz; float fade = 1./(1. + t*.004);
  s += uSwell.x*fade*vec2(cos(q.x*.9 + q.y*.35 + T*.7) + .6*cos(q.x*.31 - q.y*.52 - T*.45), sin(q.y*.8 - q.x*.3 + T*.6) + .6*sin(q.y*.37 + q.x*.41 + T*.38));
  /* each train fades before it is finer than the pixels; what is lost that way (the variance of the slope) comes back in the light of the moon */
  float far = smoothstep(3., 25., t), lost = 0.;
  if(far > 0.){ float wa = 5.*vnoise(q*.017 + uTime*.03); vec2 dx = dFdx(q), dy = dFdy(q); for(int i = 0; i < 7; i++){ vec4 k = WIND[i]; float seen = smoothstep(2.6, .8, abs(dot(k.xy, dx)) + abs(dot(k.xy, dy))); s += far*seen*k.w*normalize(k.xy)*cos(dot(k.xy, q) - k.z*uTime + wa*float(i % 3 + 1)*.6); lost += .5*far*k.w*k.w*(1. - seen*seen); } }
  vec3 n = normalize(vec3(-s.x, 1., -s.y)); float nv = clamp(dot(n, v), .015, 1.);
  /* close up the picture in the mirror only shifts; far away it is looked up where the ray really goes, which draws it out towards the viewer */
  vec3 r = reflect(-v, n); r.y = max(r.y, .02); vec4 c = uMirrorMat*vec4(mix(vP + vec3(n.x, 0., n.z)*min(t*.55, 30.), vP + r*min(t, 260.), far), 1.); float lod = clamp(log2(1. + length(s)*9. + sqrt(lost)*60.), 0., 3.); vec3 m = soft(c.xy/c.w, lod);
  float F = .055 + .945*pow(1. - nv, 5.); vec3 col = vec3(.0030, .0017, .0013) + vec3(.030, .0085, .004)*pow(1. - nv, 2.2)*.35;
  /* refracted view into the depth: three sheets of flakes */
  if(uFlake > 0.){ vec3 rd = refract(-v, n, 1./1.55); float base = exp2(ceil(log2(px*9.))); for(int i=0;i<3;i++){ float cell = base*exp2(float(i)), k = i == 0 ? smoothstep(base, base*.5, px*9.) : 1.; vec2 at = vP.xz + rd.xz/max(-rd.y, .2)*cell*(1.5 + float(i)*2.); col += uFlake*nashiji(at, v, cell, float(i) + 1.)*k*(1. - F)*(1. - .22*float(i)); } }
  col = mix(col, m, F);
  /* where a crest is thin the night shines through it, amber like lacquer against a lamp */
  col += vec3(.105, .040, .010)*far*smoothstep(.2, 5., w.x)*(.25 + .75*clamp(length(w.yz)*3., 0., 1.));
  /* the path of the moon: wavelets too small to be drawn, each holding a piece of it */
  if(far > 0. && dot(uGlade, vec3(1.)) > 0.){ vec3 L = uMoonAt.xyz - vP; float D = length(L), a = uMoonAt.w/D*.5; vec3 h = normalize(v + L/D), M = uMoonAt.xyz - uEye, k = normalize(v + normalize(M)); float A = uMoonAt.w/length(M)*.5; /* it hangs so near that its true path would stop halfway: the road is lit as if it were a real moon, far away */ vec2 e = -h.xz/h.y - s, g = -k.xz/k.y - s + ripples(q*vec2(.45, 1.) + uTime*.6, px*5.)*(.06 + sqrt(lost)*7.); float near = dot(e, e)/(a*a), hit = .5*smoothstep(1.2, .5, length(g)/A); col += uGlade*far*hit*smoothstep(.5, 1.6, near)*(.055 + .945*pow(max(1. - dot(v, h), 0.), 5.)); }
  float g = seaGold(vP.xz)*uFilm;
  if(g > .002){
    /* leaf on lacquer: a thick rim, slow wrinkles, fine grain; it mirrors the same night, in gold */
    vec2 su = seaUv(vP.xz), tx = 1./vec2(textureSize(uSeaGold, 0)); float th = seaSpline(uSeaGold, su).r; vec2 rim = vec2(seaSpline(uSeaGold, su + vec2(tx.x, 0.)).r, seaSpline(uSeaGold, su + vec2(0., tx.y)).r) - th;
    vec2 wr = ripples(vP.xz, px*34.), fg = ripples(vP.xz, px*5.); vec3 gn = normalize(n + vec3(wr.x, 0., wr.y)*.95 + vec3(fg.x, 0., fg.y)*.30 - vec3(rim.x, 0., rim.y)*2.6);
    vec3 film = lit(Surf(vP, gn, v, vec3(0), GOLD_F0, .26 + .22*abs(fg.x), 1., 0., 0., vec3(0)))*.62 + vec3(1., .60, .19)*soft(c.xy/c.w + (gn.xz - n.xz)*.16, 2.)*.9; col = mix(col, film, smoothstep(.10, .34, g + wr.x*.12));
  }
  o = vec4(fogged(col, vP), 1.);
}`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
}

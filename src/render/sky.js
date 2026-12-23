import * as THREE from 'three';
import { G, NOISE, LIGHT } from './shared.js';

/** Gold flakes scattered in lacquer (nashiji), addressed by direction: they are the stars. */
export const FLAKES = /* glsl */`
float flakes(vec3 d, float cells, float density, out float hue){
  vec3 a = abs(d); vec2 u; int f; if(a.x > a.y && a.x > a.z){ u = d.yz/a.x; f = d.x > 0. ? 0 : 1; } else if(a.y > a.z){ u = d.zx/a.y; f = d.y > 0. ? 2 : 3; } else { u = d.xy/a.z; f = d.z > 0. ? 4 : 5; }
  vec2 p = u*cells, w = fwidth(p); if(max(w.x, w.y) > .9){ hue = .5; return 0.; } ivec2 c = ivec2(floor(p)) + f*7919; float r = h2(c); hue = h2(c + 31); if(r > density) return 0.;
  vec2 o = vec2(h2(c + 11), h2(c + 23))*.7 + .15; float px = max(max(w.x, w.y), 1e-5), size = mix(.018, .055, pow(h2(c + 57), 6.)), rad = max(size, px*.75);
  return smoothstep(rad, rad*.25, length(p - floor(p) - o)) * size*size/(rad*rad) * (.35 + .65*h2(c + 71));
}
`;

export class Sky {
  constructor() {
    this.uniforms = { ...G, uStars: { value: 1 }, uClouds: { value: 1 }, uAura: { value: new THREE.Vector4(0, 1e4, 0, 0) }, uInv: { value: new THREE.Matrix4() } };
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, 3, -1, 1, -1, 3, 1]), 3));
    this.mesh = new THREE.Mesh(geo, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, depthWrite: false, depthFunc: THREE.LessEqualDepth, uniforms: this.uniforms,
      vertexShader: 'in vec3 position; uniform mat4 uInv; out vec3 vD; void main(){ vD = (uInv*vec4(position.xy, 1., 1.)).xyz; gl_Position = vec4(position.xy, 1., 1.); }',
      fragmentShader: /* glsl */`
precision highp float; precision highp int; precision highp sampler2DShadow; in vec3 vD; uniform float uStars, uClouds; uniform vec4 uAura; out vec4 o;
${NOISE}${LIGHT}${FLAKES}
void main(){
  vec3 d = normalize(vD), c = skyBase(normalize(vec3(d.x, max(d.y, .03), d.z)), 0.); /* the horizon colour goes on below: from high up the sea ends a little lower */ float h1_, h2_, h3_, up = smoothstep(-.02, .22, d.y);
  /* a river of gold dust across the night, sprinkled by hand like maki-e */
  vec3 q = d + .18*(vec3(fbm(d*2.3), fbm(d*2.3 + 5.), fbm(d*2.3 + 9.)) - .5); float band = exp(-sq(dot(q, normalize(vec3(.797, -.50, -.31))))*22.), dust = fbm(q*6.5), river = band*smoothstep(.36, .72, dust);
  c += halo(d);
  vec3 am = uAura.xyz - uEye; float ar = asin(min(130./length(am), 1.)), aw = max(acos(clamp(dot(d, normalize(am)), -1., 1.)) - ar, 0.)/ar; c += uAura.w*vec3(1., .80, .52)*(.17*exp(-6.*aw) + .015*exp(-1.2*aw)); /* and a warm ring that hugs it, seen from this eye: the water has its own */
  float tw = .75 + .25*sin(uTime*1.7 + d.x*90. + d.z*70.);
  float s = flakes(d, 62., .16, h1_)*2.6 + flakes(d.yzx, 150., .10 + .42*river, h2_)*1.3 + flakes(d.zxy, 330., .05 + .75*river, h3_)*mix(.3, 1.1, river);
  vec3 g = mix(vec3(1., .72, .34), vec3(1., .93, .78), h1_*h1_);
  c += uStars*up*(g*s*tw*1.15 + vec3(.075, .052, .026)*river*dust*3.4*(1. - .9*min(uHalo.w, 1.)));
  /* long gold clouds near the horizon, the way Rimpa screens hide what is not said */
  float y = d.y*5.5 + fbm(vec3(d.xz*1.8, uTime*.006))*1.3, b = fbm(vec3(d.x*2.6 + uTime*.004, y*1.7, d.z*2.6)); float cl = smoothstep(.54, .66, b)*smoothstep(.42, .02, abs(d.y - .07))*smoothstep(-.01, .05, d.y);
  float lit_ = pow(max(dot(d, uMoonDir), 0.), 3.); c = mix(c, c*.55 + (mix(uHorizon*.55 + vec3(.006, .004, .002), vec3(.20, .15, .085)*.7, pow(lit_, 3.))*(1. - .7*uHalo.w) + uGlow*.42*lit_ + uHalo.w*vec3(.22, .26, .34)*.4*pow(max(dot(d, uHalo.xyz), 0.), 4.)), cl*uClouds*.8); /* the mended moon turns them to silver */
  o = vec4(dim(c), 1.);
}`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.layers.enable(2);
    this.mesh.onBeforeRender = (r, s, cam) => { this.uniforms.uInv.value.copy(cam.projectionMatrixInverse); const e = cam.matrixWorld.clone().setPosition(0, 0, 0); this.uniforms.uInv.value.premultiply(e); this.mesh.material.uniformsNeedUpdate = true; };
  }
}

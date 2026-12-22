import * as THREE from 'three';
import { G, NOISE, LIGHT } from '../render/shared.js';
import { GOLD_GLSL } from '../render/gold.js';

/** One swallow does not make a spring; these do. Flight, banking and wing beats are all computed on the GPU from the time. */
export class Flock {
  constructor(world, n = 140) {
    const a = world.assets.swallow, geo = new THREE.InstancedBufferGeometry(); this.w = world;
    geo.setAttribute('aPos', new THREE.BufferAttribute(a.lodPos, 3)); geo.setAttribute('aNrm', new THREE.BufferAttribute(a.lodNrm, 2, true)); geo.setAttribute('aInk', new THREE.BufferAttribute(a.lodPaint, 4, true)); geo.setAttribute('aFlap', new THREE.BufferAttribute(a.lodFlap, 2)); geo.setIndex(new THREE.BufferAttribute(a.lodIndex, 1)); geo.instanceCount = n;
    const u = this.u = { ...G, uAt: { value: new THREE.Vector4(0, 40, -260, 40) }, uGo: { value: new THREE.Vector4(0, 0, 1, 0) }, uSpan: { value: 1.6 }, uHere: { value: 0 } }; // centre and size of the swarm; heading and how much it streams that way; size of a bird; how many came
    this.mesh = new THREE.Mesh(geo, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: u, vertexShader: /* glsl */`
precision highp float; precision highp int; uniform mat4 viewMatrix, projectionMatrix; uniform float uTime, uSpan, uHere; uniform vec4 uAt, uGo; in vec3 aPos; in vec4 aInk; in vec2 aNrm, aFlap; out vec3 vP; centroid out vec3 vN, vK;
${NOISE}
vec3 deoct(vec2 e){ vec3 v = vec3(e, 1. - abs(e.x) - abs(e.y)); if(v.z < 0.) v.xy = (1. - abs(v.yx))*vec2(v.x >= 0. ? 1. : -1., v.y >= 0. ? 1. : -1.); return normalize(v); }
/* a murmuration: everybody follows the same knot, a little late, a little to the side */
vec3 path(float t, vec4 r){ float s = t*(.30 + .05*r.w) - r.x*2.2; vec3 p = vec3(sin(s) + .45*sin(s*2.3 + 1.), .42*sin(s*1.7 + 2.) + .16*sin(s*3.1), cos(s*.9) + .35*sin(s*1.9 + 4.))*.62;
  p += (r.yzw - .5)*vec3(.55, .40, .55)*(1. + .5*sin(t*.4 + r.y*6.)); return uAt.xyz + p*uAt.w; }
void main(){
  uint i = uint(gl_InstanceID); vec4 r = vec4(h1(i*3u + 1u), h1(i*5u + 2u), h1(i*7u + 3u), h1(i*11u + 4u)); if(r.w > uHere){ gl_Position = vec4(2., 2., 2., 1.); return; }
  float e = .25; /* shorter, and after an hour of play the rounding of uTime makes them shiver */ vec3 a = path(uTime - e, r), b = path(uTime, r), c = path(uTime + e, r), v = (c - a)/(2.*e) + uGo.xyz*uGo.w, g = (c - 2.*b + a)/(e*e); vec3 z = normalize(v), up = normalize(vec3(0, 9.8, 0) + g*2.2), x = normalize(cross(up, z)); up = cross(z, x);
  float ph = uTime*(30. + 6.*r.y) + r.x*40., glide = smoothstep(.1, .5, sin(uTime*1.3 + r.z*20.)), k = aFlap.x, an = (.08 + (1. - glide)*(.62*sin(ph) + .1))*sign(k)*smoothstep(0., .25, abs(k)) + (1. - glide)*.35*sin(ph - 1.1)*k*abs(k);
  vec3 p = aPos, n = deoct(aNrm); float cs = cos(an), sn = sin(an); p.xy = mat2(cs, sn, -sn, cs)*p.xy; n.xy = mat2(cs, sn, -sn, cs)*n.xy; p *= uSpan*(.8 + .4*r.y); mat3 M = mat3(x, up, z);
  vP = b + M*p; vN = M*n; vK = aInk.rgb; gl_Position = projectionMatrix*viewMatrix*vec4(vP, 1.);
}`, fragmentShader: `precision highp float; precision highp int; precision highp sampler2DShadow; in vec3 vP; centroid in vec3 vN, vK; uniform float uSpan; out vec4 o;\n${NOISE}${LIGHT}${GOLD_GLSL}
void main(){ vec3 v = normalize(uEye - vP), n = normalize(vN); if(dot(n, v) < 0.) n = -n; vec3 alb = vec3(.86, .85, .82)*exp(-vec3(4.3, 2.8, .84)*vK.r - vec3(.42, 3.1, 3.8)*vK.g); o = vec4(fogged(lit(Surf(vP, n, v, mix(alb, vec3(0), vK.b), mix(vec3(.045), GOLD_F0, vK.b), mix(.16, .7, smoothstep(.004, .05, length(fwidth(vP))/uSpan)), 1., .5, .2, vec3(0))), vP), 1.); }` }));
    this.mesh.frustumCulled = false; this.mesh.layers.enable(2); this.mesh.visible = false; this.object = new THREE.Group().add(this.mesh); this.follow = null; this.size = 40; this.span = 1.6;
  }
  /** They are never seen appearing: they come from afar, or from behind the visitor. */
  arrive(x, y, z, size, follow) { this.u.uAt.value.set(x, y, z, size); this.u.uHere.value = 1; this.size = size; this.follow = follow; }
  /** Where they gather: around whatever they follow. */
  update(dt, now) {
    const { u } = this; this.mesh.visible = u.uHere.value > 0; if (!this.follow || !this.mesh.visible) return;
    const p = this.follow(), o = this.last === this.follow ? this.was : p, at = u.uAt.value, k = Math.exp(-dt * .8), x = at.x, y = at.y, z = at.z; this.last = this.follow; this.was = p; // they join it slowly, but what moves takes them along: nobody trails behind a whale
    at.x = p.x + (x - o.x) * k; at.y = p.y + (y - o.y) * k; at.z = p.z + (z - o.z) * k; at.w = this.size + (at.w - this.size) * k; u.uSpan.value = this.span + (u.uSpan.value - this.span) * k; if (dt > 0) u.uGo.value.set((at.x - x) / dt, (at.y - y) / dt, (at.z - z) / dt, 1);
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

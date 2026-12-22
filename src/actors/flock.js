import * as THREE from 'three';
import { G, NOISE, LIGHT } from '../render/shared.js';
import { GOLD_GLSL } from '../render/gold.js';
import { Follow } from '../core/motion.js';

const { sin, cos } = Math, P = new THREE.Vector3(), V = new THREE.Vector3(), A = new THREE.Vector3(), goal = new Float64Array(3), HOME = [0, 0, 0];

/** One swallow does not make a spring; these do. A murmuration: everybody follows the same knot, a little late, a little to the side, and parts around the whale. The wing beats are computed on the GPU. */
export class Flock {
  constructor(world, n = 140) {
    const a = world.assets.swallow, geo = new THREE.InstancedBufferGeometry(); this.w = world;
    geo.setAttribute('aPos', new THREE.BufferAttribute(a.lodPos, 3)); geo.setAttribute('aNrm', new THREE.BufferAttribute(a.lodNrm, 2, true)); geo.setAttribute('aInk', new THREE.BufferAttribute(a.lodPaint, 4, true)); geo.setAttribute('aFlap', new THREE.BufferAttribute(a.lodFlap, 2)); geo.setIndex(new THREE.BufferAttribute(a.lodIndex, 1)); geo.instanceCount = n;
    const each = name => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; }; this.iAt = each('iAt'); this.iGo = each('iGo'); this.iUp = each('iUp'); // where every bird is, how fast it flies, where its back points
    this.birds = Array.from({ length: n }, () => ({ r: [0, 0, 0, 0].map(Math.random), f: new Follow(0, 0, 0) /* from the middle of the swarm */, g: new THREE.Vector3() })); this.at = new THREE.Vector4(); this.go = new THREE.Vector3(); this.way = new Follow(0, 0, 0); // the middle of the swarm, and its size; how fast it goes; how far it still is from what it follows
    const u = this.u = { ...G, uSpan: { value: 1.6 } }; // size of a bird
    this.mesh = new THREE.Mesh(geo, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: u, vertexShader: /* glsl */`
precision highp float; precision highp int; uniform mat4 viewMatrix, projectionMatrix; uniform float uTime, uSpan; in vec3 aPos, iAt, iGo, iUp; in vec4 aInk; in vec2 aNrm, aFlap; out vec3 vP; centroid out vec3 vN, vK;
${NOISE}
vec3 deoct(vec2 e){ vec3 v = vec3(e, 1. - abs(e.x) - abs(e.y)); if(v.z < 0.) v.xy = (1. - abs(v.yx))*vec2(v.x >= 0. ? 1. : -1., v.y >= 0. ? 1. : -1.); return normalize(v); }
void main(){
  uint i = uint(gl_InstanceID); vec3 r = vec3(h1(i*3u + 1u), h1(i*5u + 2u), h1(i*7u + 3u)), z = normalize(iGo), x = normalize(cross(iUp, z)), up = cross(z, x);
  float ph = uTime*(30. + 6.*r.y) + r.x*40., glide = smoothstep(.1, .5, sin(uTime*1.3 + r.z*20.)), k = aFlap.x, an = (.08 + (1. - glide)*(.62*sin(ph) + .1))*sign(k)*smoothstep(0., .25, abs(k)) + (1. - glide)*.35*sin(ph - 1.1)*k*abs(k);
  vec3 p = aPos, n = deoct(aNrm); float cs = cos(an), sn = sin(an); p.xy = mat2(cs, sn, -sn, cs)*p.xy; n.xy = mat2(cs, sn, -sn, cs)*n.xy; p *= uSpan*(.8 + .4*r.y); mat3 M = mat3(x, up, z);
  vP = iAt + M*p; vN = M*n; vK = aInk.rgb; gl_Position = projectionMatrix*viewMatrix*vec4(vP, 1.);
}`, fragmentShader: `precision highp float; precision highp int; precision highp sampler2DShadow; in vec3 vP; centroid in vec3 vN, vK; uniform float uSpan; out vec4 o;\n${NOISE}${LIGHT}${GOLD_GLSL}
void main(){ vec3 v = normalize(uEye - vP), n = normalize(vN); if(dot(n, v) < 0.) n = -n; vec3 alb = vec3(.86, .85, .82)*exp(-vec3(4.3, 2.8, .84)*vK.r - vec3(.42, 3.1, 3.8)*vK.g); o = vec4(fogged(lit(Surf(vP, n, v, mix(alb, vec3(0), vK.b), mix(vec3(.045), GOLD_F0, vK.b), mix(.16, .7, smoothstep(.004, .05, length(fwidth(vP))/uSpan)), 1., .5, .2, vec3(0))), vP), 1.); }` }));
    this.mesh.frustumCulled = false; this.mesh.layers.enable(2); this.mesh.visible = false; this.object = new THREE.Group().add(this.mesh); this.follow = null; this.size = 40; this.span = 1.6;
  }
  /** They are never seen appearing: they come from afar, or from behind the visitor. */
  arrive(x, y, z, size, follow) { this.at.set(x, y, z, size); this.go.set(0, 0, 0); this.size = size; this.follow = follow; this.last = null; }
  /** Where they gather: around whatever they follow. */
  update(dt, now) {
    const { u, at, go, way, birds, w: { whale } } = this; this.mesh.visible = !!this.follow; if (!this.follow || !(dt > 0)) return; const fresh = !this.last, p = this.follow(), k = Math.exp(-dt * .8);
    if (this.last !== this.follow) { this.last = this.follow; this.new = true; way.x[0] = at.x + go.x * dt - p.x; way.x[1] = at.y + go.y * dt - p.y; way.x[2] = at.z + go.z * dt - p.z; } // something else to follow: straight on for one image, it takes two to see how fast that moves
    else { if (this.new) { this.new = false; V.copy(p).sub(this.was).divideScalar(dt); way.v[0] = go.x - V.x; way.v[1] = go.y - V.y; way.v[2] = go.z - V.z; } way.to(HOME, 3.5, dt); } // they join it slowly, but it takes them along: nobody trails behind a whale
    this.was = p; go.set(p.x + way.x[0] - at.x, p.y + way.x[1] - at.y, p.z + way.x[2] - at.z); at.x += go.x; at.y += go.y; at.z += go.z; go.divideScalar(dt); at.w = this.size + (at.w - this.size) * k; u.uSpan.value = this.span + (u.uSpan.value - this.span) * k;
    birds.forEach(({ r: [a, b, c, d], f, g }, i) => {
      const s = now * (.30 + .05 * d) - a * 2.2, m = 1 + .5 * sin(now * .4 + b * 6), R = at.w; goal[0] = R * ((sin(s) + .45 * sin(s * 2.3 + 1)) * .62 + (b - .5) * .55 * m); goal[1] = R * ((.42 * sin(s * 1.7 + 2) + .16 * sin(s * 3.1)) * .62 + (c - .5) * .40 * m); goal[2] = R * ((cos(s * .9) + .35 * sin(s * 1.9 + 4)) * .62 + (d - .5) * .55 * m);
      if (fresh) f.set(...goal); f.to(goal, 2, dt); P.fromArray(f.x).add(at); V.fromArray(f.v).add(go); if (whale.solid) { whale.hull.glance(P, V, 5); P.sub(at).toArray(f.x); P.add(at); V.sub(go).toArray(f.v); V.add(go); }
      if (!fresh) g.lerp(A.fromBufferAttribute(this.iGo, i).sub(V).divideScalar(-dt).clampLength(0, 20), 1 - Math.exp(-dt * 4)); this.iAt.setXYZ(i, P.x, P.y, P.z); this.iGo.setXYZ(i, V.x, V.y, V.z); this.iUp.setXYZ(i, g.x * 2.2, 9.8 + g.y * 2.2, g.z * 2.2); // it leans into its turns
    });
    this.iAt.needsUpdate = this.iGo.needsUpdate = this.iUp.needsUpdate = true;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

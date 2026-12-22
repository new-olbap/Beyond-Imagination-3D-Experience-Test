import * as THREE from 'three';
import { createWhaleRig } from '../creatures/whale-rig.js';
import { ShardSet, REST, LOCKED, NEVER } from '../sim/shards.js';
import { PAINT } from '../render/ceramic.js';
import { G, NOISE, LIGHT } from '../render/shared.js';
import { GOLD_GLSL } from '../render/gold.js';
import { Follow, clamp } from '../core/motion.js';

export const ISLAND = new THREE.Vector3(20, 0, -230); // where it has been asleep, long enough to be taken for land
const EMERGED = 5, UP = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), v = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4();

/** An eye of black lacquer and gold leaf, with its porcelain lids: one sphere, everything drawn on it. */
class Eye {
  constructor({ center, radius, dir }) {
    this.u = { ...G, uOpen: { value: 0 }, uPupil: { value: .5 }, uLook: { value: new THREE.Vector2() } }; this.c = new THREE.Vector3(...center); this.radius = radius; const z = new THREE.Vector3(...dir).normalize(), x = new THREE.Vector3().crossVectors(UP, z).normalize(); this.q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 40), new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.u,
      vertexShader: 'precision highp float; in vec3 position, normal; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; out vec3 vP, vN, vL; void main(){ vec4 p = modelMatrix*vec4(position, 1.); vP = p.xyz; vN = mat3(modelMatrix)*normal; vL = normal; gl_Position = projectionMatrix*viewMatrix*p; }',
      fragmentShader: /* glsl */`
precision highp float; precision highp int; precision highp sampler2DShadow; in vec3 vP, vN, vL; uniform float uOpen, uPupil; uniform vec2 uLook; out vec4 o;
${NOISE}${LIGHT}${GOLD_GLSL}
void main(){
  vec3 n = normalize(vN), l = normalize(vL), v = normalize(uEye - vP); float e = atan(l.y, max(l.z, .001)), up = mix(-.12, .80, uOpen) - l.x*l.x*.25*uOpen, lo = mix(-.12, -.62, uOpen) + l.x*l.x*.2*uOpen, px = fwidth(e) + 1e-4;
  float lid = max(smoothstep(up - px, up + px, e), smoothstep(lo + px, lo - px, e)), edge = min(abs(e - up), abs(e - lo));
  if(lid > .5){ float line = smoothstep(.045, .03, edge); vec3 alb = mix(vec3(.80, .785, .76), vec3(0), line); o = vec4(fogged(lit(Surf(vP, n, v, alb*(.75 + .25*smoothstep(.05, .3, edge)), mix(vec3(.045), GOLD_F0, line), mix(.12, .26, line), 1., .1, .16, vec3(0))), vP), 1.); return; }
  /* the iris turns towards whoever is there */
  vec3 g = normalize(vec3(uLook, 1.)); vec3 a = normalize(cross(vec3(0, 1, 0), g)), b = cross(g, a); vec2 q = vec2(dot(l, a), dot(l, b))/max(dot(l, g), .05); float r = length(q), th = atan(q.y, q.x), pr = length(q*vec2(1., 1.45)), P = mix(.13, .30, uPupil);
  float fib = vnoise(vec2(th*16., r*5.)) * .6 + vnoise(vec2(th*47., r*9. + 7.))*.4, iris = smoothstep(.60, .56, r)*smoothstep(P - .02, P + .03, pr);
  vec3 F0 = mix(vec3(.05), GOLD_F0*mix(.35, 1.1, fib*fib)*mix(vec3(1.), vec3(1.1, .62, .35), smoothstep(.25, .6, r)), iris), nn = normalize(n + iris*(.35*(fib - .5))*(b*sin(th) + a*cos(th)));
  vec3 c = lit(Surf(vP, nn, v, vec3(.010, .007, .006), F0, mix(.05, .34, iris), 1., 0., 0., vec3(.55, .28, .07)*iris*fib*.35));
  /* wet: one clear coat over everything, with the window of the night and the visitor in it */
  float f = fresnel(vec3(.04), max(dot(n, v), 0.)).x; vec3 L = normalize(uGold.xyz - vP); c += envSpec(reflect(-v, n), .03)*f*1.6 + uGoldCol*pow(max(dot(n, normalize(v + L)), 0.), 900.)*.5; c *= .45 + .55*smoothstep(0., .22, edge);
  o = vec4(fogged(c, vP), 1.);
}` }));
    this.mesh.layers.enable(2); this.mesh.frustumCulled = false;
  }
}

/** The island. A humpback whale of 180 metres made of the shards of every vessel that ever broke. */
export class Whale {
  constructor(world) {
    const a = world.assets.whale, m = this.meta = a.meta.rig, rig = createWhaleRig(m); this.w = world;
    this.rig = { pose: rig.pose, params: {}, T: new Float32Array(rig.count * 3), Q: new Float32Array(rig.count * 4) };
    const s = this.set = world.wire(new ShardSet(a, { mode: PAINT.YOBI, rig: this.rig, seed: 4, seamWidth: .034, seamHeight: .012, ceramic: { uPaintScale: { value: .42 }, uAccent: { value: .42 }, uThin: { value: .08 } } }), .85, .6); this.object = s.object;
    this.p = s.root.p; this.q = s.root.q; this.top = Math.max(...m.ridge.map(r => r[1])); this.phase = 0; this.beat = .55; this.was = new THREE.Vector3(); this.v = new THREE.Vector3(); this.head = this.spin = 0; /* where it was, how fast it goes and turns */ this.goal = { amp: 0, turn: 0, arch: 0, flap: 0, sweep: .2, breathe: 0 }; this.pose = new Follow(0, 0, 0, 0, .2, 0); this.lag = 4;
    this.eyes = m.eyes.map(e => { const y = new Eye(e); y.i = this.nearest(...e.center); this.object.add(y.mesh); return y; }); this.gaze = null; this.open = new Follow(0); this.awake = 0; this.still = 0; /* 1: holds its pose, the flippers no longer row */
    this.map = Int16Array.from({ length: 14 * 60 }, (_, c) => this.ground((c % 14 - 6.5) * 2, (c / 14 | 0) * 2 - 46).i); // of its back, two metres a cell: a plate is twice that
    this.sink();
  }

  /** Index of the shard closest to a point of the resting body. */
  nearest(x, y, z) { const { C, n } = this.set; let b = 0, d = 1e9; for (let i = 0; i < n; i++) { const e = (C[i * 3] - x) ** 2 + (C[i * 3 + 1] - y) ** 2 + (C[i * 3 + 2] - z) ** 2; if (e < d) { d = e; b = i; } } return b; }

  /** The ground of the island, in body coordinates: which plate, how high, which way is up. */
  ground(x, z) {
    const { C, N, n } = this.set; let b = 0, d = 1e9; for (let i = 0; i < n; i++) if (N[i * 3 + 1] > .5) { const e = (C[i * 3] - x) ** 2 + (C[i * 3 + 2] - z) ** 2; if (e < d) { d = e; b = i; } }
    const j = b * 3; return { i: b, y: C[j + 1] - ((x - C[j]) * N[j] + (z - C[j + 2]) * N[j + 2]) / N[j + 1], n: new THREE.Vector3(N[j], N[j + 1], N[j + 2]) };
  }
  /** Same, from the world: height of the island under (x, z) while it sleeps, or -1 at sea. */
  height(x, z) { v.set(x, 0, z).sub(this.p).applyQuaternion(q.copy(this.q).conjugate()); const g = this.ground(v.x, v.z); return Math.hypot(v.x - this.set.C[g.i * 3], v.z - this.set.C[g.i * 3 + 2]) > this.set.radius[g.i] * 1.3 ? -1 : g.y + this.p.y; }

  /** What falls on the back stays there for a while: height of the plate under a point of the world, its speed in u. 0 where only the sea lies below. */
  deck(x, y, z, u) {
    const { set: s, p, v: V, spin, map } = this; if (!s.locked) return 0;
    v.set(x, y, z).sub(p).applyQuaternion(q.copy(this.q).conjugate()); const a = Math.round(v.x / 2 + 6.5), b = Math.round((v.z + 46) / 2), i = map[b * 14 + a]; if (a < 0 || a > 13 || i === undefined || s.mode[i] !== LOCKED) return 0;
    const { D, N } = s, j = i * 3, k = i * 8, dx = v.x - D[k], dz = v.z - D[k + 2], top = D[k + 1] - (dx * N[j] + dz * N[j + 2]) / N[j + 1]; if (Math.hypot(dx, dz) > s.radius[i] * 1.3 || v.y < top - 2) return 0;
    u.x = V.x + spin * (z - p.z); u.z = V.z - spin * (x - p.x); return y + top - v.y;
  }

  /** Asleep: only the back shows, cracked but in place. The rest of the body floats around, a sea of broken plates. */
  sink() {
    const s = this.set; this.q.setFromAxisAngle(UP, Math.PI / 2); this.p.copy(ISLAND).setY(EMERGED - this.top); s.mend(NEVER); this.deep = [];
    for (let i = 0; i < s.n; i++) {
      s.at(i, v); if (v.y > -.6 - s.radius[i] * .1) continue; this.deep.push(i); const r = k => s.R[i * 4 + k], a = r(0) * Math.PI * 2, d = 1 + 1.9 * r(1) ** .7, x = Math.cos(a) * d * 62, z = Math.sin(a) * d * 30; // an ellipse of flotsam around the island
      s.place(i, ISLAND.x + x, s.float * .7, ISLAND.z + z, q.setFromUnitVectors(v.fromArray(s.N, i * 3), UP).premultiply(new THREE.Quaternion().setFromAxisAngle(UP, r(2) * 6.3)), REST);
    }
  }

  /** The body calls its pieces: nearest parts first, everything home after `time` seconds of holding. */
  gather(time) { const s = this.set; s.arc = .5; s.call(i => time * .72 * clamp(.5 - s.C[i * 3 + 1] / this.top * .32 + (s.R[i * 4] - .5) * .5, 0, 1), i => time * (.20 + .10 * s.R[i * 4 + 1])); }

  /** World position of a point given in the resting body, carried by the nearest shard. */
  point(i, x, y, z, out) { this.set.frame(i, out, q); const j = i * 3, C = this.set.C; return out.add(v.set(x - C[j], y - C[j + 1], z - C[j + 2]).applyQuaternion(q)); }

  /** Swim along a curve; u = 0..1. It leans into the turns, slowly. */
  follow(curve, u, dt) {
    const on = x => curve.closed ? x % 1 : Math.min(x, 1); curve.getPointAt(on(u), this.p); curve.getTangentAt(on(u), Z); curve.getTangentAt(on(u + .04), v); const turn = clamp(v.sub(Z).dot(X.crossVectors(UP, Z).normalize()) * 5, -1, 1); this.goal.turn = turn;
    Y.copy(UP).addScaledVector(X, turn * .55); X.crossVectors(Y, Z).normalize(); Y.crossVectors(Z, X); this.q.slerp(q.setFromRotationMatrix(M.makeBasis(X, Y, Z)), 1 - Math.exp(-dt * 1.4));
  }

  /** A breath of gold dust, sixty metres high. */
  breathe(k) { const b = this.meta.blowhole, i = this.blow ??= this.nearest(...b.pos), p = this.point(i, ...b.pos, new THREE.Vector3()); for (let c = 0; c < 6; c++) this.w.dust.emit({ x: p.x, y: p.y, z: p.z, vx: (c - 2.5) * .9, vy: 24 * k + c * 2.2, vz: 0, n: 70 * k, spread: 1.4, speed: 5.5, size: .10, life: 7, heat: .9 }); }

  update(dt, now, pull, real) {
    const { set: s, goal: g, rig: { params: o } } = this; if (dt > 0) { const to = Z.set(0, 0, 1).applyQuaternion(this.q), head = Math.atan2(to.x, to.z); this.v.copy(this.p).sub(this.was).divideScalar(dt); this.was.copy(this.p); this.spin = Math.sin(head - this.head) / dt; this.head = head; } this.phase += dt * this.beat; this.pose.to([g.amp, g.turn, g.arch, g.flap, g.sweep, g.breathe], this.lag, dt); [o.amp, o.turn, o.arch, o.flap, o.sweep, o.breathe] = this.pose.x; o.phase = this.phase; const oar = o.amp * .32 * (1 - this.still); o.flap += Math.sin(this.phase * .8 + .6) * oar; o.flapRate = Math.cos(this.phase * .8 + .6) * oar; o.breathe += (Math.sin(now * .55) * .5 + .5) * this.awake * .6;
    s.rig = this.awake > 0 ? this.rig : null; s.pull = pull; s.update(dt, now); const k = s.awake ? 4 : this.w.camera.position.distanceTo(this.p) < 120 ? 3 : 2; if (k !== s.level) s.detail(k); /* plates that lie flat never show their underside */ this.open.to([this.awake > .5 ? this.lids ?? 1 : 0], 1.6, dt);
    for (const e of this.eyes) { this.point(e.i, e.c.x, e.c.y, e.c.z, e.mesh.position); s.frame(e.i, v, q); e.mesh.quaternion.copy(q).multiply(e.q); e.mesh.visible = s.mode[e.i] === LOCKED && e.mesh.position.y > -e.radius; const u = e.u; u.uOpen.value = this.open.x[0] * (1 - this.#blink(now)); if (this.gaze) { v.copy(this.gaze).sub(e.mesh.position).applyQuaternion(q.copy(e.mesh.quaternion).conjugate()).normalize(); u.uLook.value.x += (clamp(v.x / Math.max(v.z, .3), -.5, .5) - u.uLook.value.x) * (1 - Math.exp(-dt * 2.2)); u.uLook.value.y += (clamp(v.y / Math.max(v.z, .3), -.3, .35) - u.uLook.value.y) * (1 - Math.exp(-dt * 2.2)); } }
  }
  #blink(now) { const t = (now * .11) % 1; return t < .045 ? Math.sin(t / .045 * Math.PI) ** 2 : 0; }
  dispose() { this.set.dispose(); for (const e of this.eyes) { e.mesh.geometry.dispose(); e.mesh.material.dispose(); } }
}

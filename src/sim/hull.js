import * as THREE from 'three';

const v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion();

/** A body as the world feels it: a tapered capsule round every bone, as thick as the plates that cover it. */
export class Hull {
  /** set: the shards of the body. bones: [{ name, head, tail }] at rest. more: capsules [bone, head, tail, radius] that only solid things feel. */
  constructor({ C, n, asset: { bone, boneW } }, bones, more = []) {
    const cover = bones.map(() => []);
    for (let i = 0; i < n; i++) { let c = 0; for (let k = 1; k < 4; k++) if (boneW[i * 4 + k] > boneW[i * 4 + c]) c = k; cover[bone[i * 4 + c]].push(i); }
    const parts = bones.map((b, j) => { // a straight line through the distances of its plates: how thick it is at either end
      const a = new THREE.Vector3(...b.head), t = new THREE.Vector3(...b.tail), d = t.clone().sub(a), l = d.lengthSq(); let s = 0, su = 0, sr = 0, suu = 0, sur = 0;
      for (const i of cover[j]) { v.fromArray(C, i * 3).sub(a); const u = Math.min(1, Math.max(0, v.dot(d) / l)), r = v.addScaledVector(d, -u).length(); s++; su += u; sr += r; suu += u * u; sur += u * r; }
      const k = (s * sur - su * sr) / (s * suu - su * su || 1), r0 = Math.max(.5, (sr - k * su) / s), r1 = Math.max(.5, r0 + k); d.normalize();
      if (j === 0) a.addScaledVector(d, r0); else if (!bones.some(o => o.parent === j)) t.addScaledVector(d, -r1); return [j, a, t, r0, r1]; // the snout and the tips end where the plates do
    });
    this.n = parts.length; this.all = [...parts, ...more.map(([j, a, t, r]) => [j, new THREE.Vector3(...a), new THREE.Vector3(...t), r, r])];
    this.P = new Float64Array(this.all.length * 6); this.V = new Float64Array(this.all.length * 6); this.c = new THREE.Vector3(); this.reach = 0; this.near = { d: 0, e: 0, x: 0, y: 1, z: 0, i: 0, t: 0 }; // both ends of every part: where, how fast; the sphere around them; the last answer
  }

  /** The bones have moved: T, Q as the rig writes them, inside a body at p, q. */
  update({ T, Q }, p, r, dt) {
    const { P, V, c, all } = this; c.set(0, 0, 0);
    for (let i = 0, k = 0; i < all.length; i++) for (let e = 1; e < 3; e++, k += 3) {
      const j = all[i][0]; v.copy(all[i][e]).applyQuaternion(q.fromArray(Q, j * 4)); v.x += T[j * 3]; v.y += T[j * 3 + 1]; v.z += T[j * 3 + 2]; v.applyQuaternion(r).add(p); const x = v.x - P[k], y = v.y - P[k + 1], z = v.z - P[k + 2], ok = dt > 0 && x * x + y * y + z * z < 400; // further than that in one image, it did not swim
      V[k] = ok ? x / dt : 0; V[k + 1] = ok ? y / dt : 0; V[k + 2] = ok ? z / dt : 0; P[k] = v.x; P[k + 1] = v.y; P[k + 2] = v.z; if (i < this.n) c.add(v);
    }
    c.divideScalar(this.n * 2); let far = 0; for (let i = 0; i < all.length * 2; i++) far = Math.max(far, (P[i * 3] - c.x) ** 2 + (P[i * 3 + 1] - c.y) ** 2 + (P[i * 3 + 2] - c.z) ** 2); this.reach = Math.sqrt(far) + 24;
  }

  /**
   * The skin closest to a point: how far it is (negative inside), which way is out, and which part it belongs to.
   * N, half, R: the point is the middle of a flat shard, square to N, this thick and this wide. Then it is the part the shard is deepest in, and e tells how far the shard reaches towards it.
   */
  skin(x, y, z, solid = false, N = null, half = 0, R = 0) {
    const { P, all, near: o } = this; let best = Infinity;
    for (let i = 0, k = 0, n = solid ? all.length : this.n; i < n; i++, k += 6) {
      const bx = P[k + 3] - P[k], by = P[k + 4] - P[k + 1], bz = P[k + 5] - P[k + 2], ax = x - P[k], ay = y - P[k + 1], az = z - P[k + 2], t = Math.min(1, Math.max(0, (ax * bx + ay * by + az * bz) / (bx * bx + by * by + bz * bz))), dx = ax - bx * t, dy = ay - by * t, dz = az - bz * t, l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, d = l - all[i][3] - (all[i][4] - all[i][3]) * t;
      const c = N ? (dx * N[0] + dy * N[1] + dz * N[2]) / l : 0, e = N ? Math.min(R, half * Math.abs(c) + .8 * R * Math.sqrt(Math.max(0, 1 - c * c))) : 0; // thin on its face, wide on its edge
      if (d - e < best) { best = d - e; o.d = d; o.e = e; o.x = dx / l; o.y = dy / l; o.z = dz / l; o.i = i; o.t = t; }
    }
    return o;
  }
  /** How fast the skin found last goes. */
  speed(out) { const { V, near: { i, t } } = this, k = i * 6; return out.set(V[k] + (V[k + 3] - V[k]) * t, V[k + 1] + (V[k + 4] - V[k + 1]) * t, V[k + 2] + (V[k + 5] - V[k + 2]) * t); }

  /** Nothing goes through: a point closer than `margin` to the skin slides around it. */
  clear(p, margin) { const o = this.skin(p.x, p.y, p.z); if (o.d >= margin) return false; const k = margin * Math.exp(o.d / margin - 1) - o.d; p.x += o.x * k; p.y += o.y * k; p.z += o.z * k; return true; }
  /** The same for something that flies with speed u: it glances off, and the skin that hits it takes it along. */
  glance(p, u, margin) { if (!this.clear(p, margin)) return; const o = this.near, into = this.speed(w).sub(u).dot(o); if (into > 0) { u.x += o.x * into; u.y += o.y * into; u.z += o.z * into; } }
}

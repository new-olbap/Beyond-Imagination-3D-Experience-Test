import * as THREE from 'three';

const v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion(), clip = x => Math.min(1, Math.max(0, x)), part = new Float64Array(26);
/** Where the skin of a part is closest: a = square to its axis, 0..1 from head to tail; then a little towards the end where it is thicker. h2: squared distance to the axis, B l2: squared length, both as the part counts them. */
const lean = (a, h2, l2, [, , , r0, r1, r2, , , B]) => { const s = r1 - r0 + r2 * (1 - 2 * clip(a)); return clip(a + s * Math.sqrt(h2 / (B * l2 * (B * l2 - s * s)))); };

/** A body as the world feels it: a capsule along every bone, as thick and as flat as the plates that cover it. */
export class Hull {
  /** set: the shards of the body. bones: [{ name, head, tail }] at rest, none upright. more: what stands on it [bone, head, tail, half its height, half its width], that only solid things feel. */
  constructor({ C, n, asset: { bone, boneW } }, bones, more = []) {
    const cover = bones.map(() => []);
    for (let i = 0; i < n; i++) { let c = 0; for (let k = 1; k < 4; k++) if (boneW[i * 4 + k] > boneW[i * 4 + c]) c = k; cover[bone[i * 4 + c]].push(i); }
    this.all = bones.map((b, j) => { // its axis, how thick it is at either end and how much more in between, the way in which it is wide, and what a metre that way and a metre across count
      const a = new THREE.Vector3(...b.head), t = new THREE.Vector3(...b.tail), d = t.clone().sub(a).normalize(), X = new THREE.Vector3(d.z, 0, -d.x).normalize(), r = [1, 1, 0], R = u => r[0] * (1 - u) + r[1] * u + r[2] * u * (1 - u); let A = 1, B = 1;
      for (let turn = 0; turn < 4; turn++) {
        if (turn && j === 0) a.fromArray(b.head).addScaledVector(d, r[0] / Math.sqrt(B)); else if (turn && !bones.some(o => o.parent === j)) t.fromArray(b.tail).addScaledVector(d, -r[1] / Math.sqrt(B)); // the snout and the tips end where the plates do
        const l = t.distanceTo(a), at = cover[j].map(i => { const u = clip(v.fromArray(C, i * 3).sub(a).dot(d) / l), x = v.addScaledVector(d, -u * l).dot(X) ** 2; return [u, x, v.lengthSq() - x]; });
        if (turn) { let x = 0, y = 0; for (const p of at) { x += p[1] / R(p[0]) ** 2; y += p[2] / R(p[0]) ** 2; } A = at.length / 2 / x; B = at.length / 2 / y; }
        for (let k = 0, m = j ? 2 : 3; k < 90; k++) { let e = 0, f = 0; for (const [u, x, y] of at) { const g = [1 - u, u, u * (1 - u)][k % m]; e += (Math.sqrt(x * A + y * B) - R(u)) * g; f += g * g; } r[k % m] += e / f; } // least squares, one unknown after the other; only the head is long and round enough to need the third
      }
      const k = Math.sqrt(1 - (r[1] - r[0]) ** 2 / (B * t.distanceToSquared(a))); return [j, a, t, ...r.map(x => x * k), X, A, B]; // balls that touch a slope from within are smaller than it is high
    }).concat(more.map(([j, a, t, r, w]) => [j, new THREE.Vector3(...a), new THREE.Vector3(...t), r, r, 0, new THREE.Vector3(1, 0, 0), (r / w) ** 2, 1]));
    this.n = bones.length; this.P = new Float64Array(this.all.length * 6); this.V = new Float64Array(this.all.length * 6); this.X = new Float64Array(this.all.length * 3); this.c = new THREE.Vector3(); this.reach = 0; this.near = { d: Infinity, x: 0, y: 1, z: 0, px: 0, py: 0, pz: 0, i: 0, t: 0 }; // both ends of every part: where, how fast; which way it is wide; the sphere around them; the last answer
  }

  /** The bones have moved: T, Q as the rig writes them, inside a body at p, q. */
  update({ T, Q }, p, r, dt) {
    const { P, V, X, c, all } = this; c.set(0, 0, 0); for (let i = 0; i < all.length; i++) v.copy(all[i][6]).applyQuaternion(q.fromArray(Q, all[i][0] * 4)).applyQuaternion(r).toArray(X, i * 3);
    for (let i = 0, k = 0; i < all.length; i++) for (let e = 1; e < 3; e++, k += 3) {
      const j = all[i][0]; v.copy(all[i][e]).applyQuaternion(q.fromArray(Q, j * 4)); v.x += T[j * 3]; v.y += T[j * 3 + 1]; v.z += T[j * 3 + 2]; v.applyQuaternion(r).add(p); const x = v.x - P[k], y = v.y - P[k + 1], z = v.z - P[k + 2], ok = dt > 0 && x * x + y * y + z * z < 400; // further than that in one image, it did not swim
      V[k] = ok ? x / dt : 0; V[k + 1] = ok ? y / dt : 0; V[k + 2] = ok ? z / dt : 0; P[k] = v.x; P[k + 1] = v.y; P[k + 2] = v.z; if (i < this.n) c.add(v);
    }
    c.divideScalar(this.n * 2); let far = 0; for (let i = 0; i < all.length * 2; i++) far = Math.max(far, (P[i * 3] - c.x) ** 2 + (P[i * 3 + 1] - c.y) ** 2 + (P[i * 3 + 2] - c.z) ** 2); this.reach = Math.sqrt(far) + 24;
  }

  /**
   * The skin closest to a point: how far it is (negative inside), which way is out, and which part it belongs to.
   * R, corners: a shard around that point, no wider than R. Then the answer is about the place where it comes closest, px py pz from its middle.
   */
  skin(x, y, z, solid = false, R = 0, corners = null) {
    const { P, X, all, near: o } = this; let best = Infinity;
    for (let i = 0, k = 0, n = solid ? all.length : this.n; i < n; i++, k += 6) {
      const p = all[i], A = p[7], B = p[8], ux = X[k / 2], uy = X[k / 2 + 1], uz = X[k / 2 + 2], bx = P[k + 3] - P[k], by = P[k + 4] - P[k + 1], bz = P[k + 5] - P[k + 2], l2 = bx * bx + by * by + bz * bz; let px = 0, py = 0, pz = 0, d, g, t, gx, gy, gz;
      for (let step = 0; ; step++) {
        const ax = x + px - P[k], ay = y + py - P[k + 1], az = z + pz - P[k + 2], a = (ax * bx + ay * by + az * bz) / l2, dx = ax - bx * a, dy = ay - by * a, dz = az - bz * a, m = dx * ux + dy * uy + dz * uz, h2 = (dx * dx + dy * dy + dz * dz) * B + m * m * (A - B); t = lean(a, h2, l2, p);
        const h = Math.sqrt(h2 + B * l2 * (a - t) ** 2) || 1e-9, e = m * (A - B); gx = (dx * B + ux * e + bx * B * (a - t)) / h; gy = (dy * B + uy * e + by * B * (a - t)) / h; gz = (dz * B + uz * e + bz * B * (a - t)) / h; // square to the skin
        g = Math.sqrt(gx * gx + gy * gy + gz * gz); d = (h - p[3] * (1 - t) - p[4] * t - p[5] * t * (1 - t)) / g; if (!corners || (step && d < 0) || d > R || step > 40) break;
        // outside, and near enough: weight goes from the corner that lies furthest behind to the one that lies furthest ahead
        let c = 0, b = 0, low = Infinity, high = -Infinity; for (let j = 0; j < corners.length; j += 3) { const e = corners[j] * gx + corners[j + 1] * gy + corners[j + 2] * gz; if (e < low) { low = e; c = j; } if (step && part[j / 3] > 0 && e > high) { high = e; b = j; } }
        if (!step) { part.fill(0); part[c / 3] = 1; px = corners[c]; py = corners[c + 1]; pz = corners[c + 2]; continue; } if (high - low < .1 * g) break;
        const ex = corners[c] - corners[b], ey = corners[c + 1] - corners[b + 1], ez = corners[c + 2] - corners[b + 2], w = ex * ux + ey * uy + ez * uz, f = Math.min(part[b / 3], (high - low) * h / ((ex * ex + ey * ey + ez * ez) * B + w * w * (A - B))); part[b / 3] -= f; part[c / 3] += f; px += ex * f; py += ey * f; pz += ez * f;
      }
      if (d < best) { best = d; o.d = d; o.px = px; o.py = py; o.pz = pz; o.x = gx / g; o.y = gy / g; o.z = gz / g; o.i = i; o.t = t; }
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

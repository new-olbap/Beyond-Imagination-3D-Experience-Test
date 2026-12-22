import * as THREE from 'three';

const STEP = 12, BANK = 60, UP = new THREE.Vector3(0, 1, 0), V = () => new THREE.Vector3(), a = V(), b = V(), X = V(), Y = V(), Z = V(), M = new THREE.Matrix4(), q = new THREE.Quaternion();

/**
 * A way to swim: a curve without a corner or a jerk (uniform cubic B-spline, one point every STEP metres) and, everywhere on it, the side the back is turned to.
 * A body on it does not slide: every joint passes where the snout has passed.
 */
export class Way {
  /** Through `keys` (Vector3), in metres. closed: a round. The back leans into the turns, as far as something that heavy would at `BANK` metres (speed squared over gravity). */
  constructor(keys, { closed = false, soften = 5 } = {}) {
    const c = new THREE.CatmullRomCurve3(keys, closed, 'centripetal'); c.arcLengthDivisions = 1200; const n = Math.round(c.getLength() / STEP); this.closed = closed; this.P = c.getSpacedPoints(n); if (closed) this.P.pop();
    for (let k = 0; k < soften; k++) this.P = this.#blur(this.P, 1); this.U = this.P.map(() => V()); this.#lean();
  }
  #at(list, i) { const n = list.length; return list[this.closed ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i))]; }
  #blur(list, r) { return list.map((p, i) => { if (!this.closed && (i < r || i >= list.length - r)) return p; const o = V(); for (let k = -r; k <= r; k++) o.add(this.#at(list, i + k)); return o.divideScalar(2 * r + 1); }); }
  #lean() { this.U = this.P.map((p, i) => { const u = V().copy(this.#at(this.P, i + 1)).add(this.#at(this.P, i - 1)).addScaledVector(p, -2).multiplyScalar(BANK / STEP / STEP).setY(0); if (!this.closed && (i < 1 || i > this.P.length - 2)) u.set(0, 0, 0); return u.add(UP); }); for (let k = 0; k < 4; k++) this.U = this.#blur(this.U, 2); }

  get length() { return (this.P.length - (this.closed ? 0 : 1)) * STEP; }

  /** Where it is after s metres; also which way it goes (z) and where its back points (u), not yet at right angles. */
  at(s, p, z = null, u = null) {
    const x = s / STEP, i = Math.floor(x), t = x - i, r = 1 - t, w0 = r * r * r / 6, w1 = (3 * t * t * t - 6 * t * t + 4) / 6, w3 = t * t * t / 6, w2 = 1 - w0 - w1 - w3, P = this.P, A = this.#at(P, i - 1), B = this.#at(P, i), C = this.#at(P, i + 1), D = this.#at(P, i + 2);
    if (z) { const d0 = -r * r / 2, d1 = (3 * t * t - 4 * t) / 2, d3 = t * t / 2, d2 = -d0 - d1 - d3; z.set(0, 0, 0).addScaledVector(A, d0).addScaledVector(B, d1).addScaledVector(C, d2).addScaledVector(D, d3).normalize(); }
    if (u) { const U = this.U; u.set(0, 0, 0).addScaledVector(this.#at(U, i - 1), w0).addScaledVector(this.#at(U, i), w1).addScaledVector(this.#at(U, i + 1), w2).addScaledVector(this.#at(U, i + 2), w3); }
    return p.set(0, 0, 0).addScaledVector(A, w0).addScaledVector(B, w1).addScaledVector(C, w2).addScaledVector(D, w3);
  }

  /** Between two marks it rolls over, until its back is turned to `u`. */
  roll(from, to, u) { this.U.forEach((o, i) => { const x = Math.min(1, Math.max(0, (i * STEP - from) / (to - from))); o.normalize().lerp(u, x * x * (3 - 2 * x)); }); return this; }

  /** Upright frame of a direction and a back. */
  static frame(z, u, out) { X.crossVectors(u, z).normalize(); Y.crossVectors(z, X); return out.setFromRotationMatrix(M.makeBasis(X, Y, Z.copy(z))); }
}

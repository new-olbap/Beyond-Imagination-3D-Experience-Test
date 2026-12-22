// Porcelain humpback, 180 m. pose() writes, for every bone, the skinning transform x' = rotate(Q[b], x) + T[b] of rest-space points.
// Rest space: metres, y up, snout on +Z, left flipper on +X. Limbs are computed on the left and mirrored to the right.
const { sin, cos, atan, acos, atan2, sqrt, min, max, PI } = Math, DEG = PI / 180;
const ramp = (a, b, x) => { x = min(1, max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

// Quaternions are xyzw. Scratch arrays are created once, so pose() never allocates.
const quat = () => new Float64Array(4), vec = () => new Float64Array(3);
function spin(o, x, y, z, angle) { const s = sin(angle / 2); o[0] = x * s; o[1] = y * s; o[2] = z * s; o[3] = cos(angle / 2); return o; }
function mul(o, a, b) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3], bx = b[0], by = b[1], bz = b[2], bw = b[3];
  o[0] = aw * bx + ax * bw + ay * bz - az * by; o[1] = aw * by - ax * bz + ay * bw + az * bx;
  o[2] = aw * bz + ax * by - ay * bx + az * bw; o[3] = aw * bw - ax * bx - ay * by - az * bz; return o;
}
function rotate(o, q, v) {
  const x = v[0], y = v[1], z = v[2], a = 2 * (q[1] * z - q[2] * y), b = 2 * (q[2] * x - q[0] * z), c = 2 * (q[0] * y - q[1] * x);
  o[0] = x + q[3] * a + q[1] * c - q[2] * b; o[1] = y + q[3] * b + q[2] * a - q[0] * c; o[2] = z + q[3] * c + q[0] * b - q[1] * a; return o;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = sqrt(dot(a, a)); return a.map(v => v / l); };
const lerp = (table, x) => { let i = 1; while (i < table.length - 1 && x < table[i][0]) i++; const [a, u] = table[i - 1], [b, v] = table[i]; return u + (v - u) * min(1, max(0, (x - a) / (b - a))); };

// The stroke: a heave (metres, at amp 1) that travels from the snout to the tail and grows on its way. LAG is its phase per metre.
const HEAVE = [[90, 3.2], [62, 1.7], [42, 1], [20, .8], [0, 1.4], [-20, 3], [-40, 5.9], [-60, 9.8], [-79, 14.2]], LAG = .026;
const HUB = 3; // the spine is laid out from this joint, under the lungs
const FLUKE = { pitch: [27, 31], late: [2.75, 3.2], cup: [4, 13] }; // degrees, phase behind the hub, degrees the tips trail behind the beat
// flippers, shoulder to tip: degrees of a full flap, how late each bone follows, feathering, and where a folded flipper points, leading edge down
const FLAP = [30, 37, 42, 46], LATE = [0, .3, .65, 1.05], FEATHER = [3, 6, 10, 14], SCULL = [1.5, 2.2, 3.2, 4.5];
const FOLD = [[.42, -.14, -.90], [.03, -.05, -1], [-.13, .01, -.99], [-.20, .05, -.98]], EDGE = [-.40, -.91, .05], TWIST = [.45, .85, 1, 1];

/**
 * Parameters, all optional: phase (radians of the swim cycle), amp 0..1.5 (stroke), turn -1..1 (+ bends towards its left, +X), arch -1..1 (+ back hollow, as in
 * a breach), flap -1..1 (flippers down .. up), flapRate -1..1 (speed of that beat, cos when flap is sin: the tips trail and the wings feather), sweep 0..1
 * (flippers fold back along the body), breathe 0..1 (the head lifts, the throat stretches). bend: Float64Array of yaw, pitch and roll (radians) for each of the
 * twelve spine bones, on top of the rest: the way the body follows. steer -1..1: the flippers tilt into a turn towards its left.
 */
export function createWhaleRig({ bones }) {
  const count = bones.length, index = name => bones.findIndex(b => b.name === name);
  const chain = (name, n) => Array.from({ length: n + 1 }, (_, i) => Float64Array.from(i < n ? bones[index(name + i)].head : bones[index(name + (n - 1))].tail));
  const S = chain('spine', 12), W = chain('flipL', 4), K = chain('flukeL', 2), N = 12, gap = (J, i) => Float64Array.from(J[i], (v, k) => J[i + 1][k] - v);
  const waveS = S.map(j => lerp(HEAVE, j[2]) * cos(LAG * (S[HUB][2] - j[2]))), waveC = S.map(j => -lerp(HEAVE, j[2]) * sin(LAG * (S[HUB][2] - j[2])));
  const step = S.slice(0, N).map((_, i) => gap(S, i)), long = step.map(v => sqrt(dot(v, v))), from = step.map((v, i) => S[i][2] + v[2] / 2 - S[HUB][2]); // from: metres ahead of the hub
  const yaw = from.map(m => .28 * DEG * m), bow = from.map(m => .42 * DEG * m), nod = from.map((_, i) => ([1.8, .9][i] ?? 0) * DEG);
  const wing = FOLD.map((f, i) => { // swing of each flipper bone from rest to folded, then the twist that turns its leading edge down
    const d = unit(Array.from(gap(W, i))), e = unit(f), axis = unit(cross(d, e)), angle = acos(dot(d, e)), front = a => unit([0, 1, 2].map(k => a[k] - d[k] * dot(a, d))), q = spin(quat(), ...axis, -angle);
    const now = front([0, 0, 1]), then = front(Array.from(rotate(vec(), q, EDGE))); return { d, axis, angle, twist: TWIST[i] * atan2(dot(cross(now, then), d), dot(now, then)) };
  });
  const flipStep = [0, 1, 2, 3].map(i => gap(W, i)), flukeStep = [0, 1].map(i => gap(K, i)), flip = [index('flipL0'), index('flipR0')], fluke = [index('flukeL0'), index('flukeR0')], root = bones[flip[0]].parent;
  const J = S.map(vec), pitch = new Float64Array(N), L = [quat(), quat(), quat(), quat()], q = quat(), r = quat(), h = quat(), v = vec(), t = vec(), at = vec();

  // Limb: bones from..from+n hang at joint J[0] of bone `on`, turned by L[k] in its rest space. side -1 is the mirror image.
  function hang(T, Q, on, from, J, step, side) {
    at.set(J[0]); for (let i = 0; i < 4; i++) r[i] = Q[4 * on + i];
    for (let k = 0; k < step.length; k++) {
      const b = from + k; rotate(v, L[k], J[k]); t[0] = side * (at[0] - v[0]); t[1] = at[1] - v[1]; t[2] = at[2] - v[2]; rotate(v, L[k], step[k]); at[0] += v[0]; at[1] += v[1]; at[2] += v[2];
      rotate(t, r, t); for (let i = 0; i < 3; i++) T[3 * b + i] = t[i] + T[3 * on + i];
      q[0] = L[k][0]; q[1] = side * L[k][1]; q[2] = side * L[k][2]; q[3] = L[k][3]; mul(q, r, q); for (let i = 0; i < 4; i++) Q[4 * b + i] = q[i];
    }
  }

  function pose(p, T, Q) {
    const { phase = 0, amp = 0, turn = 0, arch = 0, flap = 0, flapRate = 0, sweep = 0, breathe = 0, bend = null, steer = 0 } = p, s = amp * sin(phase), c = amp * cos(phase), hollow = arch + (bend ? min(1, max(-1, (bend[1] - bend[N * 3 - 2]) / (bow[0] - bow[N - 1]))) : 0); // a back bent by its way is as hollow as one that arches
    // spine: joints ride the wave, bones keep their length
    J[HUB].set(S[HUB]); J[HUB][1] += s * waveS[HUB] + c * waveC[HUB];
    for (let i = 0; i < N; i++) {
      const a = pitch[i] = atan((s * (waveS[i] - waveS[i + 1]) + c * (waveC[i] - waveC[i + 1])) / long[i]) + arch * bow[i] + breathe * nod[i] + (bend ? bend[i * 3 + 1] : 0);
      spin(q, 0, 1, 0, turn * yaw[i] + (bend ? bend[i * 3] : 0)); mul(q, q, spin(h, 1, 0, 0, -a)); if (bend) mul(q, q, spin(h, 0, 0, 1, bend[i * 3 + 2])); for (let k = 0; k < 4; k++) Q[4 * i + k] = q[k];
    }
    for (let i = HUB; i < N; i++) { for (let k = 0; k < 4; k++) q[k] = Q[4 * i + k]; rotate(v, q, step[i]); for (let k = 0; k < 3; k++) J[i + 1][k] = J[i][k] + v[k]; }
    for (let i = HUB - 1; i >= 0; i--) { for (let k = 0; k < 4; k++) q[k] = Q[4 * i + k]; rotate(v, q, step[i]); for (let k = 0; k < 3; k++) J[i][k] = J[i + 1][k] - v[k]; }
    for (let i = 0; i < N; i++) { for (let k = 0; k < 4; k++) q[k] = Q[4 * i + k]; rotate(v, q, S[i]); for (let k = 0; k < 3; k++) T[3 * i + k] = J[i][k] - v[k]; }

    // flippers: each bone follows the one before it a little later
    const open = 1 - .85 * ramp(0, 1, sweep), roll = ramp(.1, 1, sweep);
    for (let side = 1; side > -2; side -= 2) {
      for (let k = 0; k < 4; k++) {
        const w = wing[k], a = open * DEG * (FLAP[k] * (flap * cos(LATE[k]) - flapRate * sin(LATE[k])) + SCULL[k] * amp * sin(phase + .9 - LATE[k]) - 5 * side * turn - 8 * side * steer), f = open * DEG * 9 * side * steer - open * DEG * FEATHER[k] * (flapRate * cos(LATE[k]) + flap * sin(LATE[k]));
        spin(L[k], 0, 0, 1, a); mul(L[k], L[k], spin(h, w.axis[0], w.axis[1], w.axis[2], w.angle * sweep)); mul(L[k], L[k], spin(h, w.d[0], w.d[1], w.d[2], w.twist * roll + f));
      }
      hang(T, Q, root, flip[side > 0 ? 0 : 1], W, flipStep, side);
    }

    // flukes: they turn into the stroke later than the stock, and their tips later still
    for (let k = 0; k < 2; k++) {
      const beat = s * sin(FLUKE.late[k]) + c * cos(FLUKE.late[k]), a = atan((s * (waveS[N - 1] - waveS[N]) + c * (waveC[N - 1] - waveC[N])) / long[N - 1]);
      spin(L[k], 1, 0, 0, a - DEG * (FLUKE.pitch[k] * beat + hollow * -9 * (k + 1))); mul(L[k], L[k], spin(h, 0, 0, 1, -DEG * FLUKE.cup[k] * beat));
    }
    hang(T, Q, N - 1, fluke[0], K, flukeStep, 1); hang(T, Q, N - 1, fluke[1], K, flukeStep, -1);
  }
  return { count, pose, joints: S, hub: HUB };
}

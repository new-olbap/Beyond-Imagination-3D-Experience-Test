// Porcelain barn swallow. pose() writes, for every bone, the skinning transform x' = rotate(Q[b], x) + T[b] of rest-space points.
// Rest space: metres, y up, perched and facing +Z, left wing on +X. The left side is computed and mirrored to the right.
const { sin, cos, PI, max, min, floor } = Math;
const mix = (a, b, t) => a + (b - a) * t;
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

/**
 * Parameters, all optional: open 0..1, flap (rad, + up), twist (rad, + leading edge down), wristFold 0..1, headYaw (+ to its left), headPitch (+ up),
 * headRoll (+ crown to its right), crouch 0..1, tailSpread 0..1, tailPitch (+ up), legsTuck 0..1, ruffle 0..1, bodyPitch 0 perched .. 1 level.
 */
export function createSwallowRig(json) {
  const { bones, rig: g } = json, count = bones.length, joint = i => Float64Array.from(bones[i].head);
  const HIP = joint(0), NECK = joint(1), SKULL = joint(2), STERN = joint(3), ANKLE = joint(g.legs[0]), TUCK = Float64Array.of(ANKLE[0] - .0024, ANKLE[1] + .016, ANKLE[2] - .008), [fx, fy, fz] = g.forward, [dx, dy, dz] = g.dorsal;
  const plane = Float64Array.from(g.plane), planeInv = Float64Array.from([-plane[0], -plane[1], -plane[2], plane[3]]), shoulder = Float64Array.from(g.shoulder);
  const flat = f => ({ ...f, base: Float64Array.from(f.base), L: f.bones[0], R: f.bones[1] }), feathers = g.feathers.map(flat), rectrices = g.rectrices.map(flat);
  const qBody = quat(), qHead = quat(), qNeck = quat(), qTail = quat(), qWing = quat(), q = quat(), h = quat(), tBody = vec(), at = vec(), v = vec(), wrist = vec(), J = new Float64Array(6), A = new Float64Array(3);

  // bone b turns by q around `pivot`, which travels to `to`; mirrored to bone r when given
  function put(T, Q, b, r, q, pivot, to) {
    rotate(v, q, pivot); const i = 3 * b, j = 4 * b; T[i] = to[0] - v[0]; T[i + 1] = to[1] - v[1]; T[i + 2] = to[2] - v[2]; Q[j] = q[0]; Q[j + 1] = q[1]; Q[j + 2] = q[2]; Q[j + 3] = q[3];
    if (r === undefined) return; const k = 3 * r, l = 4 * r; T[k] = -T[i]; T[k + 1] = T[i + 1]; T[k + 2] = T[i + 2]; Q[l] = q[0]; Q[l + 1] = -q[1]; Q[l + 2] = -q[2]; Q[l + 3] = q[3];
  }
  function carry(o, q, t, p) { rotate(o, q, p); o[0] += t[0]; o[1] += t[1]; o[2] += t[2]; return o; }

  function pose(p, T, Q) {
    const { open = 0, flap = 0, twist = 0, wristFold = 0, headYaw = 0, headPitch = 0, headRoll = 0, crouch = 0, tailSpread = 0, tailPitch = 0, legsTuck = 0, ruffle = 0, bodyPitch = 0 } = p;
    // trunk: tips around the hip while the head stays level; the neck shares the bend
    spin(qBody, 1, 0, 0, g.pitch * bodyPitch); rotate(tBody, qBody, HIP); tBody[0] = HIP[0] - tBody[0]; tBody[1] = HIP[1] - tBody[1] - .0065 * crouch; tBody[2] = HIP[2] - tBody[2];
    carry(at, qBody, tBody, HIP); put(T, Q, 0, undefined, qBody, HIP, at);
    spin(qHead, 0, 1, 0, headYaw); mul(qHead, qHead, spin(h, 1, 0, 0, -headPitch)); mul(qHead, qHead, spin(h, 0, 0, 1, headRoll));
    let n = 0; for (let i = 0; i < 4; i++) { qNeck[i] = qBody[i] + qHead[i]; n += qNeck[i] * qNeck[i]; } n = 1 / Math.sqrt(n); for (let i = 0; i < 4; i++) qNeck[i] *= n;
    carry(at, qBody, tBody, NECK); put(T, Q, 1, undefined, qNeck, NECK, at);
    rotate(at, qNeck, SKULL); at[0] += T[3]; at[1] += T[4]; at[2] += T[5]; put(T, Q, 2, undefined, qHead, SKULL, at);
    for (let k = 0; k < 2; k++) { const e = g.eyes[k]; for (let i = 0; i < 3; i++) T[3 * e + i] = T[6 + i]; for (let i = 0; i < 4; i++) Q[4 * e + i] = Q[8 + i]; }

    // tail: every rectrix fans around the dorsal axis
    mul(qTail, qBody, spin(h, 1, 0, 0, tailPitch)); carry(at, qBody, tBody, STERN); put(T, Q, 3, undefined, qTail, STERN, at);
    for (let k = 0; k < rectrices.length; k++) {
      const f = rectrices[k]; mul(q, qTail, spin(h, dx, dy, dz, -f.fan * tailSpread)); mul(q, q, spin(h, f.lateral[0], f.lateral[1], f.lateral[2], ruffle * f.lift * .35));
      rotate(at, qTail, f.base); at[0] += T[9]; at[1] += T[10]; at[2] += T[11]; put(T, Q, f.L, f.R, q, f.base, at);
    }

    // legs: planted, or folded forwards into the belly feathers
    const tuck = ramp(0, 1, legsTuck); spin(q, 1, 0, 0, (g.pitch * bodyPitch - 1.31) * tuck); carry(at, qBody, tBody, TUCK);
    for (let i = 0; i < 3; i++) at[i] = mix(ANKLE[i], at[i], tuck); put(T, Q, g.legs[0], g.legs[1], q, ANKLE, at);

    // wing: the plane swings from the flank to level while elbow and wrist straighten; feathers hang from the bones and fan with them
    const eArm = open, eFore = open * (1 - .22 * wristFold), eHand = open * (1 - .55 * wristFold), free = ramp(0, .5, open), o = g.planeTurn, B = g.bone;
    A[0] = mix(g.angle[0][0], g.angle[0][1], eArm); A[1] = mix(g.angle[1][0], g.angle[1][1], eFore); A[2] = mix(g.angle[2][0], g.angle[2][1], eHand);
    J[2] = B[0] * sin(A[0]); J[3] = B[0] * cos(A[0]); J[4] = J[2] + B[1] * sin(A[1]); J[5] = J[3] + B[1] * cos(A[1]);
    spin(qWing, fx, fy, fz, flap * free); mul(qWing, qBody, qWing); mul(qWing, qWing, plane); mul(qWing, qWing, spin(h, o[0], o[1], o[2], o[3] * ramp(0, .8, open))); mul(qWing, qWing, spin(h, 0, 1, 0, .4 * twist * free));
    const droop = -.35 * wristFold * open, turn = .6 * twist * free; carry(wrist, qBody, tBody, shoulder);
    for (let m = 0; m < feathers.length; m++) {
      const f = feathers[m], s = f.seg, w = f.hand, e = s === 0 ? eArm : mix(eFore, eHand, w), sa = sin(A[s]), ca = cos(A[s]), a = f.folded, b = f.spread, u = mix(a[0], b[0], e), k = mix(a[1], b[1], e), t = f.turn, l = f.lateral;
      at[0] = J[2 * s] + u * sa + k * ca; at[1] = J[2 * s + 1] + u * ca - k * sa; at[2] = mix(a[2], b[2], e); spin(q, 0, 0, 0, 0);
      if (w > 0) { spin(q, 1, 0, 0, droop * w); mul(q, q, spin(h, 0, 1, 0, turn * w)); at[0] -= J[4]; at[1] -= J[5]; rotate(at, q, at); at[0] += J[4]; at[1] += J[5]; }
      carry(at, qWing, wrist, at);
      mul(q, qWing, q); mul(q, q, spin(h, t[0], t[1], t[2], t[3] * e)); mul(q, q, planeInv); mul(q, q, spin(h, l[0], l[1], l[2], ruffle * f.lift * .35)); put(T, Q, f.L, f.R, q, f.base, at);
    }
  }
  return { count, pose };
}

const hash = n => { const x = sin(n * 127.1 + 311.7) * 43758.5453; return x - floor(x); };
const beat = 2 * PI;

/** Flap, flap, flap, glide. Continuous in t (seconds); speed 1 is about 5.5 beats a second. */
export function swallowFlight(t, speed = 1, out = {}) {
  const BEATS = 3, CYCLE = 1.18, WORK = .58, c = ((t * speed) % CYCLE + CYCLE) % CYCLE, s = min(1, c / WORK), power = ramp(0, .16, s) * ramp(1, .80, s), a = beat * BEATS * s, up = max(0, cos(a));
  out.open = 1 - .07 * (1 - power); out.flap = .10 + power * (.12 + .78 * sin(a)); out.wristFold = .16 * (1 - power) + power * up * up; out.twist = -.32 * power * cos(a);
  out.bodyPitch = 1; out.legsTuck = 1; out.tailSpread = .14 * (1 - power); out.tailPitch = -.05 + .05 * power * sin(a - .9); out.headPitch = .03 * power * sin(a + .5); out.headYaw = out.headRoll = out.crouch = out.ruffle = 0;
  return out;
}

/** Perched: quick glances with rests in between, breathing, weight shifts, a tail flick, and now and then it shakes its feathers. */
export function swallowIdle(t, seed = 0, out = {}) {
  const jump = (len, quick, salt) => {  // holds a random value in -1..1 and darts to the next one once per `len` seconds
    const i = floor(t / len), r = n => hash(n * 7.31 + salt + seed * 17.17), start = .75 * r(i + .5) * len; return mix(r(i - 1), r(i), ramp(start, start + quick, t - i * len)) * 2 - 1;
  };
  const shake = ((t + 13 * hash(seed + 3)) % 13) / .8, r = shake < 1 ? sin(PI * shake) ** 2 : 0, flick = (t + 5 * hash(seed + 9)) % 5.3, f = flick < .5 ? sin(PI * flick / .5) * sin(3 * PI * flick / .5) : 0;
  out.headYaw = .85 * jump(1.15, .10, 1); out.headPitch = .20 * jump(1.7, .12, 2); out.headRoll = .22 * jump(2.3, .14, 3) + r * .35 * sin(shake * beat * 5);
  out.crouch = .22 + .16 * jump(4.1, .7, 4) + .05 * sin(t * beat * 1.4) + .3 * r; out.tailPitch = .05 * jump(3.7, .5, 5) + .16 * f; out.tailSpread = .05 + .25 * r + .10 * max(0, f); out.ruffle = r;
  out.open = .035 * r; out.flap = out.twist = out.wristFold = out.legsTuck = out.bodyPitch = 0;
  return out;
}

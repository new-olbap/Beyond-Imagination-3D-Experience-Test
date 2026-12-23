import * as THREE from 'three';
import { ShardSet, REST, FREE, LOCKED } from '../sim/shards.js';
import { PAINT } from '../render/ceramic.js';
import { clamp } from '../core/motion.js';

export const RADIUS = 130, AT = new THREE.Vector3(60, 190, -690);
const LAST = 61; // of all that the whale gives, one deep blue piece near its heart arrives alone, when the others are home
const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e = new THREE.Euler(), ax = new THREE.Vector3();

/** The missing light. An old blow left a crescent in place and hung the rest across the sky; one piece, whale-shaped, is not its own. */
export class Moon {
  constructor(world) {
    const a = world.assets.moon; this.own = []; this.gift = []; a.part.forEach((p, i) => (p ? this.gift : this.own).push(i));
    this.lume = new THREE.Vector2(.5, 0); this.light = world.light;
    this.set = new ShardSet(a, { scale: RADIUS, mode: PAINT.MOON, paint: true, seed: 9, seamWidth: .026, seamHeight: .009, ceramic: { uGilt: { value: 1 }, uPaintScale: { value: 1.6 }, uTiles: { value: new THREE.Vector4(12, 0, 0, 0) }, uLume: { value: this.lume }, uMoonR: { value: RADIUS }, uAccent: { value: .55 } } });
    this.object = this.set.object; this.set.root.p.copy(AT); this.set.gravity = 0; this.scatter(); this.rung = -1;
    this.set.onLock = (i, x, y, z, r) => { const bell = world.real - this.rung > .24; if (bell) this.rung = world.real; world.hear(bell ? 'moonlock' : 'lock', ax.set(x, y, z), { size: clamp(r / 26), gain: bell ? .7 : .9 }); /* sixty a second: a few great bells, and porcelain for the others */ world.dust.emit({ x, y, z, n: 6, spread: r * .6, speed: r * .5, size: .35, life: 2.4, heat: .8 }); };
    const g = a.meta.whale; this.pose = { p: new THREE.Vector3(g.p[0], g.p[1], g.p[2] + .91).multiplyScalar(RADIUS).add(AT), q: new THREE.Quaternion(...g.q), params: g.params }; // where, and how, the whale fits the hole like a key: the hole was cut along z, and the shell is that far in front of the middle
  }

  /** What held reads as a crescent. What broke away hangs in a long veil, the lightest pieces furthest. */
  scatter() {
    const { set: s, own } = this, R = RADIUS, c = s.C, far = own.filter(i => Math.hypot(c[i * 3] / R - .40, c[i * 3 + 1] / R - .26) < .97).sort((a, b) => s.radius[b] - s.radius[a]);
    s.home(); for (const i of own) s.place(i, AT.x + c[i * 3] * 1.012, AT.y + c[i * 3 + 1] * 1.012, AT.z + c[i * 3 + 2] * 1.012, q.identity());
    far.forEach((i, n) => {
      const t = n / far.length, r = k => s.R[(i * 4 + k) % s.R.length] - .5, d = (.10 + 3.6 * t ** 1.5) * R, w = (.25 + 1.1 * Math.sin(Math.PI * Math.min(1, t * 1.15 + .08))) * R, k = (1 - t) ** 2;
      s.place(i, AT.x + c[i * 3] * k + d * .90 + r(0) * w, AT.y + c[i * 3 + 1] * k + d * .52 - d * d / R * .11 + r(1) * w * .8, AT.z + c[i * 3 + 2] * k + d * .5 + r(2) * w * 1.6, q.setFromEuler(e.set(r(5) * 7 * Math.min(1, t * 3), r(6) * 7 * Math.min(1, t * 3), r(7) * 7 * Math.min(1, t * 3))), REST);
    });
  }
  /** The visitor passes through the veil: pieces drift aside, turn over, and lean after the gold when it calls. */
  stir(p, dt, pull, now) {
    const { set: s, own } = this, D = s.D, r = 46; for (const i of own) {
      if (s.mode[i] !== REST && s.mode[i] !== FREE) continue; const k = i * 8, x = D[k] - p.x, y = D[k + 1] - p.y, z = D[k + 2] - p.z, d = Math.sqrt(x * x + y * y + z * z); if (d > r || d < 1e-3) continue;
      const f = (1 - d / r) ** 2 * dt * (pull > .1 ? -7 * pull : 9) / d; D[k] += x * f; D[k + 1] += y * f; D[k + 2] += z * f; q2.setFromAxisAngle(ax.set(s.R[i * 4] - .5, s.R[i * 4 + 1] - .5, s.R[i * 4 + 2] - .5).normalize(), (1 - d / r) * dt * 1.4); q.fromArray(D, k + 4).premultiply(q2).toArray(D, k + 4); this.moved = true;
    }
    if (this.moved) { s.tex.needsUpdate = true; this.moved = false; }
  }
  /** Struck lightly: the piece turns over once and rings. */
  knock(i) { const s = this.set; if (s.mode[i] === LOCKED) s.shake(...s.at(i).toArray(), 22, RADIUS * .3); else { if (s.mode[i] === REST) { s.frame(i, ax, q); s.place(i, ax.x, ax.y, ax.z, q, FREE); } if (s.mode[i] === FREE) s.A[i * 3 + 1] += 1.2; } }

  /** Everything that belongs to the moon comes home; the far end of the veil last. */
  call(time) { const s = this.set, own = new Set(this.own); s.arc = .35; s.call(i => { const d = s.at(i).distanceTo(AT) / RADIUS; return d < 1.1 ? s.R[i * 4] * time * .3 : time * (.06 + .62 * clamp((d - .6) / 3.6)) + s.R[i * 4] * time * .1; }, i => time * (.16 + .1 * s.R[i * 4 + 1]), i => own.has(i)); }
  /** The gift: shards of the whale, still in the air where it broke. */
  offer(p) { const s = this.set, C = s.C; for (const i of this.gift) { const r = k => s.R[(i * 4 + k) % s.R.length] - .5; s.place(i, AT.x + C[i * 3] * 1.05 + r(0) * 60, AT.y + C[i * 3 + 1] + r(1) * 50, AT.z + C[i * 3 + 2] + 30 + r(2) * 60, q.setFromEuler(e.set(r(4) * 2.4, r(5) * 2.4, r(6) * 6)), REST); } } // most of them show their glaze
  take(time) { const s = this.set; s.arc = .6; s.call(i => time * (i === LAST ? .82 : s.R[i * 4] * .6), i => time * (i === LAST ? .42 : .3 + .1 * s.R[i * 4 + 1])); }
  glow(x, dt) { this.lume.x += (x - this.lume.x) * (1 - Math.exp(-dt * 1.5)); this.lume.y = Math.max(0, this.lume.x - .5) * .6; this.light.halo = this.lume.y * 3.5; }

  update(dt, now, pull) { this.set.pull = pull; this.set.update(dt, now); }
  dispose() { this.set.dispose(); }
}

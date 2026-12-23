import * as THREE from 'three';
import { G } from '../render/shared.js';
import { Engine } from '../core/engine.js';
import { Post } from '../render/post.js';
import { Drop } from '../render/drop.js';
import { Dust } from '../sim/dust.js';
import { AudioEngine } from '../audio/audio.js';
import { Input } from '../core/input.js';
import { cast, compile } from '../core/fsq.js';
import { Follow, clamp } from '../core/motion.js';
import { loadBin, loadCobalt } from '../core/assets.js';
import { Rig } from './rig.js';
import { Light } from './moods.js';
import { Moon, AT } from '../actors/moon.js';
import { Vessels } from '../actors/vessels.js';
import { Whale } from '../actors/whale.js';
import { Orchard } from '../actors/orchard.js';
import { Swallow } from '../actors/swallow.js';
import { Flock } from '../actors/flock.js';
import { ways } from './journey.js';

const STORE = 'please-do-not-touch.page', BINS = ['swallow', 'tree0', 'tree1', 'tree2', 'blossom', 'petal', 'whale', 'moon', 'meiping', 'moonjar', 'bottle', 'bowl'];
const COBALT = '00-karakusa 01-seigaiha 02-peony 03-lotus 04-clouds 05-landscape 06-koi 07-cranes 08-iceplum 09-keyfret 10-asanoha 11-shippo 12-breakers 13-bark 14-delft 15-scales'.split(' ');
const O = new THREE.Vector3(), D = new THREE.Vector3(), F = new THREE.Vector3(), P = new THREE.Vector3(), ZERO = new THREE.Vector3();

/** Everything that exists, and the frame. Acts tell it what to do; it knows nothing about the story. */
export class World {
  constructor(canvas, ui, tier) {
    this.ui = ui; this.tier = tier; this.engine = new Engine(canvas, tier.sea); this.renderer = this.engine.renderer; this.scene = this.engine.scene; this.camera = this.engine.camera; this.sea = this.engine.sea;
    this.post = new Post(this.renderer); this.rig = new Rig(this.camera); this.light = new Light(this.engine, this.post); this.input = new Input(canvas); this.audio = new AudioEngine();
    this.drop = new Drop(); this.dust = new Dust(this.renderer, tier.dust); this.scene.add(this.drop.object); this.drop.light = 0; this.gold = 200; this.haste = this.tow = 1; /* the clock of the gold; how fast its thread ages, how much of the shot's speed carries it */
    this.now = 200; // gold older than this is cold
    this.real = 0; this.slow = new Follow(1); this.slowGoal = 1; this.slowLag = .3; this.pull = new Follow(0); this.size = new Follow(Math.log(.012)); this.sizeGoal = .012; this.actors = []; this.sound = {}; this.reach = null; this.plops = 0; this.fade = new Follow(0); this.fadeGoal = 0;
    this.post.params.focalLength = 100;
  }

  async load(step) {
    const [tex, ...bins] = await Promise.all([loadCobalt(this.renderer, COBALT.map(n => `./assets/cobalt/${n}.webp`), this.tier.cobalt, step), ...BINS.map(async n => [n, await loadBin(`./assets/${n}.bin`, step)])]);
    G.uCobalt.value = tex; this.assets = Object.fromEntries(bins); // the whole night exists from the start: its broken moon is there to be seen as soon as the page falls
    this.moon = this.add(new Moon(this)); this.vessels = this.add(new Vessels(this)); this.whale = this.add(new Whale(this)); this.orchard = this.add(new Orchard(this, this.whale)); this.swallow = this.add(new Swallow(this)); this.flock = this.add(new Flock(this)); this.light.moonAt = AT; this.ways = ways(this); const clear = (p, w, v) => { this.vessels.clear(p, v); if (this.whale.solid) this.whale.hull.clear(p, w); }; this.rig.clear = p => clear(p, 2.5, .45); this.drop.clear = p => clear(p, this.drop.scale * 2, this.drop.scale * 2); this.night(false);
  }
  /** Show or hide everything that waits behind the page. */
  night(on) { for (const a of [this.moon, this.vessels, this.whale, this.orchard, this.swallow, this.flock]) a.object.visible = on; this.sound.night = +on; }
  /** The state the third act leaves behind: for whoever starts later. */
  awaken() {
    const { whale: a, orchard: o, swallow: s, flock: f } = this; a.set.mend(-20); a.awake = a.lids = 1; a.solid = true; a.p.y = 9; a.goal.breathe = .5; for (const t of o.trees) { t.set.mend(-20); t.bloom(-100); } o.petals.u.uFall.value = .55;
    s.set.mend(-20); f.arrive(a.p.x, 50, a.p.z, 40, () => P.copy(a.p).setY(a.p.y + 46)); s.p.copy(a.p).setY(40); s.air.set(1); s.flying = true; s.goal = () => f.follow(); s.speed = 45;
  }

  /** Compile every program and draw with it once, behind the white page: nothing may be left to build in the middle of the story. The first true frame is on the canvas when this returns. */
  async warm() {
    const { renderer: r, scene, sea, dust, direct } = this, was = []; for (const s of [this.moon, ...this.vessels.all]) s.set.corners; /* what the whale may run into: measured now, not at the first blow */ await Promise.all([compile(r, scene), compile(r, cast([...sea.programs, dust.sim])), compile(r, dust.scene), this.post.warmup()]);
    this.sea.impulse(0, 0, 1, 1); this.sea.pour(0, 0, 1, 1, 1, 0); dust.emit({ x: 0, y: -1, z: 0, n: 1, life: .01 }); this.direct = null; this.frame(1 / 60); this.direct = direct; this.sea.clear(); // a still sea and an empty air skip their passes: stir them. The story waits, and says nothing yet
    scene.traverse(o => { was.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; }); this.engine.render(1 / 60); for (const [o, visible, frustumCulled] of was) Object.assign(o, { visible, frustumCulled });
    const gl = r.getContext(), drawn = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); do await new Promise(f => setTimeout(f, 20)); while (gl.getSyncParameter(drawn, gl.SYNC_STATUS) === gl.UNSIGNALED); gl.deleteSync(drawn); // "Please wait." lasts until the first blow can be answered at once
  }

  resize(w, h, dpr = devicePixelRatio) {
    const t = this.tier, full = [Math.round(w * dpr), Math.round(h * dpr)], k = Math.min(1, Math.sqrt(t.pixels / (full[0] * full[1]))), out = full.map(x => Math.round(x * Math.max(k, t.upscale ? .5 : 0))), scale = clamp(this.scale ?? 1, .5, 1), render = out.map(x => Math.max(16, Math.round(x * scale)));
    this.renderer.setSize(...out, false); this.engine.resize(...render); this.post.resize(...render, ...out); this.view = { w, h, out, render }; this.full = full[0] * full[1];
  }

  /** Slow motion: k = 1 is real time. */
  time(k, lag = .3) { this.slowGoal = k; this.slowLag = lag; if (!lag) this.slow.set(k); }
  /** Radius of the visitor, in metres. */
  grow(r, lag = 1.5) { this.sizeGoal = r; this.sizeLag = lag; if (!lag) this.size.set(Math.log(r)); }

  /**
   * For a script to wait on: true once `done`. Whoever does not hold, or rests too much, is shown how: the gold carries on without them.
   * Shards come home three times as fast as they drift back, so a second of holding makes up for three of rest.
   */
  mending(done, patience = 12) { let rest = this.input.hold ? 0 : Infinity; return dt => { rest = this.input.hold ? Math.max(0, Math.min(rest, patience) - dt * 3) : rest + dt; const end = done(); this.auto = !end && rest > patience; return end; }; }

  /** The picture dissolves into light, or comes out of it. */
  white(k, lag = 2) { this.fadeGoal = k; this.fadeLag = lag; if (!lag) this.fade.set(k); }

  /** The page remembers: next time it opens with today's cracks in gold. */
  keep(page) { try { localStorage.setItem(STORE, JSON.stringify({ seed: page.seed, touches: page.touches, date: Date.now() })); } catch { /* a sandboxed frame forgets */ } }
  get past() { try { const p = JSON.parse(localStorage.getItem(STORE)); return Number.isInteger(p?.seed) && p.touches?.length === 3 && p.touches.flat().every(Number.isFinite) ? p : null; } catch { return null; } }

  add(actor) { this.actors.push(actor); if (actor.object) this.scene.add(actor.object); return actor; }
  remove(actor) { const i = this.actors.indexOf(actor); if (i >= 0) this.actors.splice(i, 1); actor.dispose?.(); }

  /** Sounds are heard at the scale of the picture: the focus distance is always about an arm's length away. */
  hear(name, p, o = {}) { const c = this.camera.position, k = 1.3 / Math.max(this.rig.focus, .05); this.audio.play(name, { ...o, pos: [c.x + (p.x - c.x) * k, c.y + (p.y - c.y) * k, c.z + (p.z - c.z) * k] }); }

  /** Give a broken body its voice, its splash and its gold dust. size: 0 a feather, 1 a mountain. gain: the mends grow louder from act to act, up to the moon. */
  wire(set, size = .2, gain = 1) {
    set.onSplash = (i, x, z, r, v, y) => { if (y) return void this.hear('clink', P.set(x, y, z), { size: size + r / set.size * .1, gain: gain * .6 }); this.sea.impulse(x, z, r * .9, -clamp(v * .16, 0, r * 2.2)); if (this.plops++ < 3) this.hear('plop', P.set(x, 0, z), { size: size + r / set.size * .1, gain: clamp(v / Math.sqrt(r * 9.8) * .12, .05, 1) * gain }); };
    set.onLock = (i, x, y, z, r) => { this.hear('lock', P.set(x, y, z), { size: size + r / set.size * .12, gain }); this.dust.emit({ x, y, z, vx: 0, vy: r * .8, vz: 0, n: 10, spread: r * .5, speed: r * 3, size: r * .012, life: 1.6, heat: .8 }); };
    return set;
  }

  /** The shard of a body that the visitor points at: {i, t} or null. */
  pick(set) { const { input: i } = this; this.rig.ray(i.x, i.y, O, D); return set.object.visible ? set.pick(O, D) : null; }

  /** What stands in the distance answers too: a vessel breaks, the moon rings. */
  poke() { if (this.vessels.strike()) return true; const { moon: m } = this, h = this.pick(m.set); if (!h) return false; this.hear('ring', m.set.at(h.i), { size: .9 }); m.knock(h.i); return true; }

  /** How large the gold is at `s` metres from the eye: close to the lens it shrinks, or it would hide what it mends. */
  #gold(s, k = Math.min(1, this.camera.aspect)) { return Math.min(Math.exp(this.size.x[0]), s * .13 * k * Math.tan(this.camera.fov * Math.PI / 360)); } // a tall window sees less at the sides, and there it hides as much

  /** The visitor's hand in the world: at focus distance, or skimming whatever is in front. */
  aim(out = F) {
    const { input: i, rig } = this; rig.ray(clamp(i.x, -1.05, 1.05), clamp(i.y + i.lift, -1.05, 1.05), O, D); if (this.reach) return this.reach(O, D, out);
    let t = rig.focus * .9; if (D.y < -1e-3) t = Math.min(t, (O.y - this.drop.scale * 1.7) / -D.y);
    if (this.whale.solid) { let s = 0; for (let i = 0, d = 1; i < 40 && d > .05 && s < t; i++) { P.copy(D).multiplyScalar(s).add(O); d = this.whale.hull.skin(P.x, P.y, P.z).d - this.#gold(s) * 5; s += Math.max(d, 0) * .75; } t = Math.min(t, s); } // it stops before the skin of the whale
    return out.copy(D).multiplyScalar(t).add(O);
  }

  frame(dt) {
    const { input, rig, drop, sea, audio, light, post, engine, camera } = this; this.real += dt; this.plops = 0;
    input.update(dt); this.slow.to([this.slowGoal], this.slowLag, dt); const speed = clamp(this.slow.x[0], 0, 2), d = dt * speed, now = this.now += d; G.uTime.value = now;
    const pull = this.pull.to([(input.hold && this.canHold) || this.auto ? 1 : 0], input.hold ? .35 : .55, dt).x[0];
    this.direct?.(d, dt); for (const a of this.actors) a.update(d, now, pull, dt); // first everybody moves, then the camera looks: the other way round, what it follows is one image ahead, near or far as the image was short or long
    const cut = !rig.aim; rig.update(dt, now, input.seen ? input.x : 0, input.seen ? input.y : 0); camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    this.size.to([Math.log(this.sizeGoal)], this.sizeLag ?? 1.5, dt); drop.target.copy(this.aim()); if (cut) drop.reset(...drop.target); /* it does not have to fly there */ const near = camera.position.distanceTo(P.copy(drop.vel).multiplyScalar(dt).add(drop.pos)); drop.scale = this.#gold(near); drop.gain = Math.min(2, (this.#gold(near, 1) / drop.scale) ** 2); /* smaller, it still lights as much */ drop.hold = pull; const h = Math.max(d, dt * .35); /* the gold is alive even when time is not */ drop.carry.copy(rig.goal.carry?.() ?? ZERO).multiplyScalar(this.tow * d / Math.max(h, 1e-6)); drop.update(h, this.gold += dt * this.haste, camera);
    this.wake(d); light.update(dt, camera.position); this.owed = (this.owed ?? 0) + d; this.fade.to([this.fadeGoal], this.fadeLag ?? 2, dt);
    const e = camera.matrixWorld.elements; audio.setListener(camera.position.toArray(), [-e[8], -e[9], -e[10]], [e[4], e[5], e[6]]); audio.update(dt, { ...this.sound, timeScale: speed, ...this.#heard(dt, pull) });
    if (this.blind) return; // the lab skips pictures nobody will see
    sea.step(Math.min(this.owed, .25)); this.dust.step(this.owed, now); this.owed = 0;
    const p = post.params; p.whiteFade = clamp(this.fade.x[0]); p.focus = rig.focus; p.fstop = rig.fstop; p.motionBlur = clamp(this.air / rig.focus * 4 - .3); /* nothing to blur, nothing to pay */ p.aoRadius = clamp(rig.focus * .09, .01, 6); p.focalLength = clamp(12 / Math.tan(camera.fov * Math.PI / 360), 20, 300);
    engine.render(); post.render(engine.main.texture, engine.main.depthTexture, camera, dt, null, this.dust.count ? t => this.dust.draw(this.renderer, camera, engine.main.depthTexture, this.optics(), t) : null);
  }

  /** What the ear learns from the picture: the wind of the take, the sea under it, and the gold when it is moved or runs into a mend. */
  #heard(dt, pull) {
    const { drop, camera: { position: c }, rig } = this, air = this.air = (this.seat ??= c.clone()).distanceTo(c) / Math.max(dt, 1e-3); this.seat.copy(c);
    return { speed: clamp(air / (18 + rig.focus * .25)), sea: this.sound.night * Math.exp(-c.y / 60), flow: Math.max(pull, clamp(drop.light) * .4 * clamp(P.copy(drop.vel).sub(drop.carry).length() / (drop.scale * 40))) };
  }

  /** The lens, in metres, for the dust: it blurs its own flakes. */
  optics() { const p = this.post.params, f = p.focalLength / 1000, aperture = f / p.fstop; return { focus: p.focus, aperture, focalLength: f, sensorHeight: .024 }; }

  /** Gold that skims the lacquer leaves some of itself behind. */
  wake(dt) {
    const { drop, sea } = this, s = drop.scale, h = drop.pos.y; if (!dt || drop.light < .05 || h > s * 7) return;
    const near = 1 - h / (s * 7), v = Math.hypot(drop.vel.x, drop.vel.z), run = Math.min(1, v / (s * 14)); sea.stir(drop.pos.x, drop.pos.z, s * 1.6, drop.vel.x * .5, drop.vel.z * .5);
    if (run > .04) { sea.pour(drop.pos.x, drop.pos.z, s * (.5 + near * .5), near * run * 16 * dt, drop.vel.x * .35, drop.vel.z * .35); sea.impulse(drop.pos.x, drop.pos.z, s * 1.4, -near * run * s * 72 * dt); }
  }

  dispose() { for (const a of [...this.actors]) this.remove(a); this.input.dispose(); this.post.dispose(); this.dust.dispose?.(); this.sea.dispose(); this.renderer.dispose(); }
}

// The whole experience without a picture: real story, real physics, real sound score; the GPU, the page and the speakers are deaf-mutes.
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
const ROOT = new URL('../../', import.meta.url);
registerHooks({ resolve: (s, c, next) => s === 'three' ? { url: new URL('vendor/three/three.module.min.js', ROOT).href, shortCircuit: true } : next(s, c) });

const GL = { 7936: 'none', 7937: 'none', 7938: 'WebGL 2.0', 35724: 'WebGL GLSL ES 3.00', 3088: [0, 0, 1280, 720], 2978: [0, 0, 1280, 720], 3386: [16384, 16384] };
const gl = new Proxy({}, { get: (o, k) => o[k] ??= typeof k !== 'string' ? undefined : /^[A-Z][A-Z0-9_]+$/.test(k) ? [...k].reduce((h, c) => h * 31 + c.charCodeAt(0) | 0, 7) >>> 8 : ({
  getParameter: p => GL[p] ?? (p === gl.VERSION ? 'WebGL 2.0' : p === gl.SHADING_LANGUAGE_VERSION ? 'WebGL GLSL ES 3.00' : p === gl.SCISSOR_BOX || p === gl.VIEWPORT ? [0, 0, 1280, 720] : 16384), getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
  getContextAttributes: () => ({ antialias: false, alpha: false }), getExtension: n => n === 'WEBGL_provoking_vertex' ? null : {}, getSupportedExtensions: () => [], isContextLost: () => false, getProgramParameter: (_, p) => p === gl.LINK_STATUS, getShaderParameter: () => true, getProgramInfoLog: () => '', getShaderInfoLog: () => '', getError: () => 0, checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
})[k] ?? (/^(create|fence)/.test(k) ? () => ({}) : () => undefined) });
const deaf = extra => ({ addEventListener() {}, removeEventListener() {}, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }), ...extra }), canvas = (w = 1280, h = 720) => deaf({ width: w, height: h, getContext: k => k === '2d' ? new Proxy({}, { get: () => () => ({ data: [], width: 10 }) }) : gl });
Object.assign(globalThis, { window: globalThis, self: globalThis, document: deaf({ createElement: () => canvas(), createElementNS: () => canvas(), body: {} }), innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {}, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, createImageBitmap: async () => ({ close() {} }) });
globalThis.fetch = async u => { try { return new Response(await readFile(new URL(u, ROOT))); } catch { return /cobalt/.test(u) ? new Response('') : new Response(null, { status: 404 }); } };

// A sound card that plays nothing but refuses, like a real one, any number that is not finite.
class Param { constructor(value = 0) { this.value = value; } }
for (const k of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'cancelScheduledValues', 'setValueCurveAtTime']) Param.prototype[k] = function (...x) { if (!x.every(v => v.length ? v.every(Number.isFinite) : Number.isFinite(v))) throw new TypeError(`${k}(${x})`); this.value = x[0]; return this; };
const node = kind => class { constructor(c, o = {}) { this.kind = kind; const own = {}; return new Proxy(this, { get: (t, k) => k in t ? t[k] : own[k] ??= new Param(o[k]) }); } connect(n) { return n; } disconnect() {} start(t = 0) { if (!Number.isFinite(t)) throw new TypeError(`start(${t})`); } stop() {} };
for (const k of ['BiquadFilter', 'Panner', 'StereoPanner', 'Gain', 'AudioBufferSource', 'DynamicsCompressor', 'WaveShaper', 'Delay', 'Convolver', 'Oscillator', 'ConstantSource', 'ChannelMerger', 'ChannelSplitter']) globalThis[k + 'Node'] = node(k);
globalThis.AudioBuffer = class { constructor(c, length, rate) { Object.assign(this, { numberOfChannels: c, length, sampleRate: rate, duration: length / rate }); } copyToChannel() {} getChannelData() { return new Float32Array(this.length); } };
globalThis.AudioContext = class { constructor() { this.sampleRate = 48000; this.state = 'running'; this.destination = {}; this.born = null; } get currentTime() { return globalThis.__clock?.() ?? 0; } createBuffer(c, n, r) { return new AudioBuffer(c, n, r); } resume() { return Promise.resolve(); } suspend() {} };

/** A world, a director and a label that remembers what it said. */
export async function boot({ act = 0, tier = 'performance' } = {}) {
  const [{ World }, { Director }, { TIERS }] = await Promise.all(['src/story/world.js', 'src/story/director.js', 'src/core/quality.js'].map(p => import(new URL(p, ROOT)))), said = [], text = a => typeof a === 'string' ? a : JSON.stringify(a, (_, v) => v === undefined ? 'undefined' : v), say = kind => a => { said.push([+W.real.toFixed(1), director.n, kind, text(a)]); };
  const word = (x, w) => ({ x, y: 340, w, h: 40 }), ui = { state: {}, page: say('page'), caption: say('caption'), update: a => { if (/null|undefined/.test(text(a))) say('update')(a); } /* a count is remembered only when it is wrong */, say: say('say'), clear() {}, hidePage() {}, theme() {}, idle() {}, drawLabel: () => ({ canvas: canvas(400, 60), rect: { x: 440, y: 330, w: 400, h: 60 }, words: [word(450, 120), word(585, 110), word(710, 120)] }) };
  const warn = console.warn; console.warn = () => {}; const W = new World(canvas(), ui, TIERS[tier]), director = new Director(W); W.resize(1280, 720); await W.load(); console.warn = warn; director.play(act); W.blind = true; globalThis.__clock = () => W.real; await W.audio.unlock(); return { W, director, said };
}

/** How high p is above the nearest plate of the whale; negative: inside. Infinity when it is nowhere near. */
export function above({ set: s }, p) {
  const at = p.clone(), q = s.root.q.clone(); let near = 14, out = Infinity;
  for (let i = 0; i < s.n; i++) if (s.mode[i] === 4 /* LOCKED */) { s.frame(i, at, q); const d = at.distanceTo(p); if (d < near) { near = d; out = p.clone().sub(at).dot(at.fromArray(s.N, i * 3).applyQuaternion(q)); } }
  return out;
}

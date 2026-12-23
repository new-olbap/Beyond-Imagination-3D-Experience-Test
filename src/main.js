import { UI } from './ui/ui.js';
import { World } from './story/world.js';
import { Director } from './story/director.js';
import { TIERS, ORDER, Governor } from './core/quality.js';
import { WEIGHT } from './core/assets.js';
import { G } from './render/shared.js';

const canvas = document.getElementById('stage'), ui = new UI(document.getElementById('ui')), query = new URLSearchParams(location.search), lab = query.has('lab');
const kept = (() => { try { return sessionStorage.getItem('tier'); } catch { return null; } })(), START = TIERS[kept] ? kept : matchMedia('(pointer: coarse)').matches ? 'balanced' : 'high'; // a phone starts modestly, and climbs by itself
const TEMPO = 1.25; // the acts are written a little slower than people like to watch them: the whole world runs a quarter faster
let world, director, governor = null, raf = 0, last = 0; const drawing = []; // pictures the graphics card has not finished
const fit = () => { const { width, height } = canvas.getBoundingClientRect(); world.resize(width, height); /* and empties the canvas: the next picture may not be skipped */ drawing.length = Math.min(drawing.length, 3); }; // innerWidth is rounded: at 125 % the picture would be a pixel off

function apply(name, scale = 1) {
  const t = world.tier = TIERS[name], e = world.engine, resea = t.sea !== world.seaQuality; world.scale = scale; e.samples = t.samples; e.mirrorScale = t.mirror; e.setShadow(t.shadow); G.uDetail.value = t.detail; world.post.quality = { ...t.post };
  if (resea) { world.seaQuality = t.sea; e.setSea(t.sea); world.sea = e.sea; } fit();
}
function quality(id) { governor = id === 'auto' ? new Governor(governor?.tier ?? START) : null; apply(governor?.tier ?? id); }

function frame(t) {
  raf = requestAnimationFrame(frame); const gl = world.renderer.getContext(); while (drawing.length && gl.getSyncParameter(drawing[0], gl.SYNC_STATUS) !== gl.UNSIGNALED) gl.deleteSync(drawing.shift());
  if (drawing.length > 3) return; // without a real graphics card nothing holds the browser back: pictures pile up by the hundred, and the visitor's hand waits behind them all
  const ms = Math.max(0, t - last); last = t; /* the first image can be dated from before the shaders were ready, and springs explode when time runs backwards */ if (governor?.frame(ms, world.full)) apply(governor.tier, governor.scale);
  world.frame(Math.min(ms / 1000, 1 / 15) * TEMPO); // a hiccup slows the world down for an instant, it never teleports it
  drawing.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)); gl.flush(); // a fence that is never sent is never passed
}
const stop = () => { cancelAnimationFrame(raf); raf = 0; }, go = () => { if (!raf && !lab) { last = performance.now(); raf = requestAnimationFrame(frame); } };

async function boot() {
  const probe = document.createElement('canvas').getContext('webgl2'); if (!probe) return ui.fatal('nogl'); probe.getExtension('WEBGL_lose_context')?.loseContext();
  while (!innerWidth || !innerHeight) await new Promise(r => setTimeout(r, 200)); // a frame that is still folded has no page to lay out
  await ui.ready.catch(() => {}); // a blocked font: the stylesheet has others
  const id = query.get('quality') ?? (kept ? 'auto' : ui.state.quality), name = TIERS[id] ? id : START;
  world = new World(canvas, ui, TIERS[name]); world.seaQuality = TIERS[name].sea; director = new Director(world); quality(TIERS[id] ? id : 'auto'); world.rig.calm = ui.state.motion; world.audio.setMuted(!ui.state.sound);
  // whoever turns the phone or opens the menu while it loads is heard too
  let wait = 0; addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => { if (!innerWidth || !innerHeight) return; fit(); director.act?.resize?.(); }, 80); });
  Object.assign(ui.onChange, { sound: on => world.audio.setMuted(!on), quality: id => { try { sessionStorage.removeItem('tier'); } catch { /* a sandboxed frame has no storage */ } quality(id); } /* whoever chooses, chooses for the restarts too */, motion: calm => { world.rig.calm = calm; }, restart: () => location.reload(), lang: () => director.act?.resize?.() });
  canvas.addEventListener('webglcontextlost', e => { // the browser took the GPU back: start again rather than show a dead picture, and lighter if it happened soon, or it would happen again and again
    e.preventDefault(); stop(); if (performance.now() < 6e4) { const low = ORDER[Object.values(TIERS).indexOf(world.tier) - 1]; if (!low) { world.audio.setMuted(true); return ui.fatal('lost'); } try { sessionStorage.setItem('tier', low); } catch { /* nor here */ } } location.reload();
  });
  let got = 0; await world.load(n => ui.progress((got += n) / WEIGHT * .9)); director.play(+(query.get('act') ?? 0)); await world.warm(); if (director.n) ui.hidePage(); // whoever starts later finds the page already gone
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : go());
  let typed = ''; addEventListener('keydown', e => { typed = (typed + e.key.toLowerCase()).slice(-6); if (/sorry$|pardon$/.test(typed)) director.forgive(); });
  if (lab) Object.assign(window, { W: world, director, __step: (n = 1, dt = 1 / 60) => { for (let i = 0; i < n; i++) { world.blind = i < n - 2; world.frame(dt); } world.renderer.getContext().finish(); }, __ready: true });
  go();
}
boot().catch(e => { console.error(e); ui.fatal(world ? 'lost' : 'nogl'); }); // with a world, it is a file that did not arrive

// Plays the story in headless Chromium with a simulated visitor, photographs it and reports what it cost.
//   node tools/play.mjs <outdir> [--act 0] [--until 7] [--every 2.5] [--from 0] [--max 90] [--size 960x540] [--dpr 1] [--quality performance] [--draw 2] [--sea] [--lang fr] [--page index.html] [--idle]
// Time is simulated (1/60 s steps) and only the last --draw images before a photograph are drawn, so the result does not depend on the speed of the machine. Two is the least (motion blur is measured against the image before); twelve show the anti-aliasing at rest, as a visitor sees it. --sea lets the waves and the spray run during the images nobody sees; without it waves are higher than they should be and drops hang in the air.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { serve } from '../serve.mjs';
import { visitor } from './visitor.mjs';

const { chromium } = createRequire(import.meta.url)('playwright'), [dir, ...rest] = process.argv.slice(2), opt = (k, d) => { const i = rest.indexOf('--' + k); return i < 0 ? d : rest[i + 1]; };
const [width, height] = opt('size', '960x540').split('x').map(Number), act = +opt('act', 0), until = +opt('until', 7), every = +opt('every', 2.5), from = +opt('from', 0), max = +opt('max', 90), lazy = rest.includes('--idle');
mkdirSync(dir, { recursive: true });
const server = await serve(), browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: +opt('dpr', 1), locale: opt('lang', 'en') === 'fr' ? 'fr-FR' : 'en-GB' }); let bad = 0;
page.on('console', m => { const t = m.text(); if (/GPU stall/.test(t)) return; if (m.type() === 'error' || /warn/.test(m.type())) { if (++bad < 15) console.log(`[${m.type()}]`, t.slice(0, 1200)); } else if (m.type() === 'log') console.log('[log]', t.slice(0, 300)); });
page.on('pageerror', e => { if (++bad < 15) console.log('[pageerror]', (e.stack || e.message).slice(0, 1200)); });

try {
  await page.goto(`http://127.0.0.1:${server.address().port}/${opt('page', 'index.html')}?lab&act=${act}&quality=${opt('quality', 'performance')}`); await page.waitForFunction(() => window.__ready === true, null, { timeout: 170000 });
  await page.evaluate(`window.__visit = (${visitor})(W, director, ${lazy}); W.post.params.adaptSpeed = 1e3`); // a photograph comes alone: its exposure cannot wait for the next frame
  await page.evaluate(`{
    window.__run = seconds => { let ms = 0, worst = 0, n = Math.round(seconds * 60); for (let k = 0; k < n; k++) { __visit(1 / 60); W.blind = k < n - ${+opt('draw', 2)}; const t0 = performance.now(); W.frame(1 / 60); if (W.blind) { const d = performance.now() - t0; ms += d; worst = Math.max(worst, d); if (${rest.includes('--sea')}) { if (k > n - 540) { W.sea.step(W.owed); W.dust.step(W.owed, W.now); } W.owed = 0; } } } W.renderer.getContext().finish();
      const r = W.renderer.info; return { act: director.n, name: director.act.constructor.name, cpu: +(ms / Math.max(1, n - 1)).toFixed(2), worst: +worst.toFixed(1), calls: r.render.calls, tris: r.render.triangles, geo: r.memory.geometries, tex: r.memory.textures, eye: W.camera.position.toArray().map(x => +x.toFixed(1)), focus: +W.rig.focus.toFixed(2), done: director.script.done }; };
  }`);
  let shot = 0, t = 0, last = -1, start = 0; if (from) { await page.evaluate(`__run(${from})`); t = from; } for (; t < max; t += every) {
    const t0 = Date.now(), s = await page.evaluate(`__run(${every})`); if (s.act !== last) { last = s.act; start = t; } if (s.act > until || (s.act === until && s.name === 'GalleryAct' && t - start > 40)) break;
    const f = `${dir}/${String(s.act)}-${String(shot++).padStart(3, '0')}.png`; await page.screenshot({ path: f, timeout: 170000 }); console.log(`${(t + every).toFixed(1)}s`, f.split('/').pop(), JSON.stringify(s), `(${((Date.now() - t0) / 1000).toFixed(0)} s to draw)`);
  }
  console.log('ended', JSON.stringify(await page.evaluate(() => { globalThis.gc?.(); return { act: director.n, heapMB: +(performance.memory.usedJSHeapSize / 1e6).toFixed(0) }; })));
} catch (e) { bad++; console.log('[play failed]', e.message.split('\n')[0]); }
await browser.close(); server.close(); process.exitCode = bad ? 1 : 0;

// The real page, the real loop and real clicks. Needs a browser: npm install --no-save playwright
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { serve } from '../../serve.mjs';

let chromium; try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { /* the other tests do without */ }

test('the page breaks as soon as it is touched, even without a graphics card or if the first image is dated two seconds too early', { skip: !chromium && 'playwright is not installed', timeout: 280000 }, async () => {
  const server = await serve(), browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 200 }, locale: 'en-GB' }), word = s => page.waitForFunction(s => document.querySelector('#ui').innerText.includes(s), s, { timeout: 200000 });
    page.on('pageerror', e => errors.push(e.stack)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await page.addInitScript(() => { const raf = requestAnimationFrame; let first = true; window.requestAnimationFrame = f => raf(t => { const early = first ? 2000 : 0; first = false; f(t - early); }); }); // what a browser does when the shaders have kept it busy
    await page.goto(`http://127.0.0.1:${server.address().port}/?quality=performance`); await word('Please do not touch.');
    await page.waitForTimeout(6000); /* reads it first */ const asked = Date.now(); await page.mouse.click(150, 90); await word('We did ask.'); assert.deepEqual(errors, []);
    const s = (Date.now() - asked) / 1000; assert.ok(s < 15, `the answer took ${s.toFixed(0)} s: pictures were waiting before it`); // 2 s for a processor that draws alone, 33 when they pile up
  } finally { await browser.close(); server.close(); }
});

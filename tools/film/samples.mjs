// Every instrument and noise of the piece, as raw 32-bit floats: node tools/film/samples.mjs <outdir>
import { mkdirSync, writeFileSync } from 'node:fs'; import { build, ZONES } from '../../src/audio/bank.js';
const dir = process.argv[2]; mkdirSync(dir, { recursive: true }); const index = [];
for (const b of build(48000)) if (b) { b.ch.forEach((c, k) => writeFileSync(`${dir}/${b.name}-${b.i}-${k}.f32`, Buffer.from(c.buffer, c.byteOffset, c.byteLength))); index.push({ name: b.name, i: b.i, rate: b.rate, ch: b.ch.length, midi: ZONES[b.name]?.[b.i] ?? null, sec: +(b.ch[0].length / b.rate).toFixed(2) }); }
writeFileSync(`${dir}/index.json`, JSON.stringify(index)); console.log(index.length, 'sounds'); console.log(index.map(x => `${x.name}${x.i}:${x.sec}s`).join(' '));

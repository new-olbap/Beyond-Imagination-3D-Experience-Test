import { build } from './bank.js';

onmessage = ({ data: sr }) => {
  for (const r of build(sr)) if (r) postMessage(r, r.ch.map(c => c.buffer));
  postMessage(null);
};

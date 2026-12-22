// Bone transforms of the whale in one pose, for moon.py: node pose.mjs <whale.json> '<rig parameters as JSON>'
import { readFileSync } from 'node:fs';
import { createWhaleRig } from '../../src/creatures/whale-rig.js';
const [, , json, params] = process.argv, rig = createWhaleRig(JSON.parse(readFileSync(json))), T = new Float32Array(rig.count * 3), Q = new Float32Array(rig.count * 4);
rig.pose(JSON.parse(params), T, Q); console.log(JSON.stringify({ T: [...T], Q: [...Q] }));

"""Sculptures (.npz) -> broken porcelain (assets/*.bin). usage: bake.py [name...]"""
import json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..'))
from fracture import build, save_bin, octa, i16, u8
BASE, OUT = os.path.join(HERE, 'base'), os.path.join(HERE, '../../assets')


def load(name):
    d = dict(np.load(f'{BASE}/{name}.npz')); f = f'{BASE}/{name}.json'; return d, json.load(open(f)) if os.path.exists(f) else {}


def tree(name, seed):
    d, j = load(name); V, dist = d['V'].astype(float), d['dist']; foot = V[np.argmin(np.abs(dist))]
    bloom = lambda parts, cols, C, m: {'bPos': d['BP'].astype(np.float32), 'bNrm': i16(octa(d['BN'].astype(float))), 'bInfo': np.c_[d['BS'], d['BD'], d['BK']].astype(np.float32), 'bShard': np.argmin(((d['BP'][:, None] - C[None]) ** 2).sum(2), 1).astype(np.uint16)}
    # large plates on the trunk, short lengths of branch above
    return build(d | {'part': np.zeros(len(V))}, f'{OUT}/{name}.bin', lambda p: 1. if p[1] < 2.5 else .85, .05, .006, seed, [(foot + [0, 1.2, 0], 2.5)], chips=.03, meta={'canopy': j.get('canopy')}, extra=bloom)


def swallow():
    """The body breaks like a cup; most feathers come off whole, the long ones snap."""
    d, j = load('swallow'); lod = np.load(f'{BASE}/swallow_lod.npz'); piece = d['piece'].astype(int); long = {p['id'] for p in j['pieces'] if p['name'][0] in 'PR' and p['id'] % 5 < 2}
    whole = np.array([p > 0 and p not in long for p in piece]); flock = lambda parts, cols, C, m: {'lodPos': lod['V'].astype(np.float32), 'lodNrm': i16(octa(lod['N'].astype(float))), 'lodPaint': u8(np.c_[lod['paint'], np.zeros(len(lod['V']))]), 'lodFlap': lod['flap'].astype(np.float32), 'lodIndex': lod['F'].astype(np.uint16)}
    return build(d | {'part': whole.astype(float)}, f'{OUT}/swallow.bin', lambda p: 2.2e-4 if abs(p[0]) < .018 else 6e-4, .0011, .00016, 7, [(np.array([0, .05, .03]), .03)], chips=.02, skip=lambda A, c: A[0, c['part']][0] > .5, meta={'rig': j}, extra=flock)


def whale():
    d, j = load('whale'); V = d['V']; blow = V[np.argmax(V[:, 1] + (V[:, 2] > 20) * 5)].astype(float)
    return build(d, f'{OUT}/whale.bin', lambda p: 12. if abs(p[0]) < 24 else 8., .8, .07, 5, [(blow, 16.)], chips=.02, meta={'rig': j})


def blossom():
    d, j = load('blossom'); G = {}
    for l in ('l0', 'l1', 'l2'): G |= {f'{l}Pos': d[f'{l}_V'].astype(np.float32), f'{l}Nrm': i16(octa(d[f'{l}_N'].astype(float))), f'{l}Part': np.c_[d[f'{l}_part'], d[f'{l}_hinge']].astype(np.float32), f'{l}Index': d[f'{l}_F'].astype(np.uint16)}
    return f"blossom.bin: {save_bin(f'{OUT}/blossom.bin', {'rig': j}, G)} bytes"


def petal():
    d, _ = load('petal'); return f"petal.bin: {save_bin(f'{OUT}/petal.bin', {}, {'l0Pos': d['V'].astype(np.float32), 'l0Nrm': i16(octa(d['N'].astype(float))), 'l0Index': d['F'].astype(np.uint16)})} bytes"


JOBS = {'tree0': lambda: tree('tree0', 31), 'tree1': lambda: tree('tree1', 32), 'tree2': lambda: tree('tree2', 33), 'swallow': swallow, 'whale': whale, 'blossom': blossom, 'petal': petal}

if __name__ == '__main__':
    for n in sys.argv[1:] or JOBS: print(JOBS[n](), flush=True)

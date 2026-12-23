# The sound of the film: python tools/film/mix.py <cut.json> <part> <pictures dir> <out.wav> --voice <dir> --samples <dir>
# The voice first. Under it the artwork's own instruments (bowed porcelain, a choir of glass, gold), its own noises where the pictures made them, a sea and a room. No drums.
import json, sys, os, subprocess, re, numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from voice import warm
a = sys.argv[1:]; opt = lambda k, d=None: a[a.index('--' + k) + 1] if '--' + k in a else d
P = json.load(open(a[0]))['parts'][a[1]]; src, out = a[2], a[3]; SR = 48000; T = P['end']; N = int((T + 6) * SR); R = np.random.default_rng(7)
BANK = opt('samples'); IDX = {(x['name'], x['i']): x for x in json.load(open(f'{BANK}/index.json'))}; COUNT = {}; [COUNT.__setitem__(n, COUNT.get(n, 0) + 1) for n, _ in IDX]; cache = {}
def smp(name, i=0, semis=0.):
    k = (name, i % COUNT[name], round(semis, 3))
    if k not in cache:
        x = IDX[k[:2]]; s = np.stack([np.fromfile(f"{BANK}/{name}-{k[1]}-{c}.f32", np.float32) for c in range(x['ch'])], 1); s = np.repeat(s, 2, 1) if x['ch'] == 1 else s; r = 2 ** (semis / 12) * x['rate'] / SR
        if abs(r - 1) > 1e-4: q = np.arange(int(len(s) / r)) * r; s = np.stack([np.interp(q, np.arange(len(s)), s[:, c]) for c in range(2)], 1).astype(np.float32)
        cache[k] = s
    return cache[k]
def note(name, midi): i, x = min(((i, x) for (n, i), x in IDX.items() if n == name), key=lambda q: abs(q[1]['midi'] - midi)); return smp(name, i, midi - x['midi']) # the nearest recorded note, bent to the one asked for
filt = lambda x, f, kind, o=2: sosfilt(butter(o, f, kind, fs=SR, output='sos'), x, 0); tt = lambda s: np.arange(int(s * SR)) / SR; two = lambda x: np.stack([x, x], 1).astype(np.float32); noise = lambda s: R.standard_normal((int(s * SR), 2)).astype(np.float32); ease = lambda u: np.clip(u, 0, 1) ** 2 * (3 - 2 * np.clip(u, 0, 1))
class Bus:
    def __init__(s): s.b = np.zeros((N, 2), np.float32)
    def put(s, x, t, g=1., p=0., up=0., down=0., long=None):
        """x from second t on: gain, side (-1 to 1), seconds of fade in, of fade out, length kept"""
        x = x[:int(long * SR)] if long else x; n = len(x); e = np.ones(n, np.float32)
        if up: m = min(n, int(up * SR)); e[:m] *= ease(np.arange(m) / m)
        if down: m = min(n, int(down * SR)); e[-m:] *= ease(np.arange(m, 0, -1) / m)
        y = x * e[:, None] * (np.array([np.cos((p + 1) * np.pi / 4), np.sin((p + 1) * np.pi / 4)]) * 1.414 * g); i = int(round(t * SR)); y, i = (y[-i:], 0) if i < 0 else (y, i); n = min(len(y), N - i)
        if n > 0: s.b[i:i + n] += y[:n].astype(np.float32)
music, fx, wet, bed = Bus(), Bus(), Bus(), Bus()
def boom(dur=2.6, f0=74, f1=34): t = tt(dur); ph = 2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t * 6)) / SR; return two(np.tanh(np.sin(ph) * 1.8) * np.exp(-t * 1.9) * np.minimum(1, t / .006)) * .6 + filt(noise(dur), [150, 900], 'band') * (np.exp(-t * 7))[:, None] * .7
def chirp(k=0): # a swallow: quick slides of a whistle
    o = np.zeros(int(.6 * SR)); at_ = 0
    for f0, f1, f2, d in ((3100, 4700, 3500, .07), (3600, 5200, 3900, .055), (2900, 4300, 5100, .10))[:3 - k % 2]: t = tt(d); u = t / d; f = f0 * (1 - u) ** 2 + 2 * f1 * u * (1 - u) * 1.15 + f2 * u ** 2; y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.sin(np.pi * u) ** .7; i = int(at_ * SR); o[i:i + len(y)] += y; at_ += d + .035
    return two(o * .5)
# --- music: sections { at, to, every, chords, bow, choir, bass, notes: [midi, …], step, with: 'por' | 'gold', g }
CH = dict(i=(38, [62, 69, 76, 65]), VI=(34, [62, 65, 69, 77]), iv=(31, [62, 67, 70, 74]), III=(29, [60, 65, 69, 76]), V=(33, [61, 64, 69, 76]), D=(38, [62, 66, 69, 76]), G=(31, [62, 67, 71, 74]), A=(33, [61, 64, 69, 73]), low=(38, [50, 57, 62, 69]))
now = [] # (from, chord): what `lock` and its like are tuned to
def held(name, m, t, d, g, p): # a note held as long as asked: the recording is laid end over end
    y = note(name, m); L = len(y) / SR; hop = max(L - 1.6, .8); k = 0
    while k * hop < d: q = min(L, d + 1.6 - k * hop); [b.put(y, t + k * hop, g * w, p, up=1.1 if k == 0 else 1.5, down=1.6, long=q) for b, w in ((music, 1), (wet, .8))]; k += 1
for s in P.get('music', []):
    t, k, j, G = s['at'], 0, 0, s.get('g', 1); every = s.get('every', 5.5)
    while t < s['to'] - .05:
        d = min(every, s['to'] - t); c = s['chords'][k % len(s['chords'])]; root, hi = CH[c]; now.append((t, c))
        for n, w in (('bow', .085), ('choir', .10)):
            if s.get(n): [held(n, m, t + .12 * q, d, w * s[n] * G * (1, .8, .62)[q], (-.4, .15, .5)[q]) for q, m in enumerate(hi[:3])]
        if s.get('bass'): x = two(np.sin(2 * np.pi * 440 * 2 ** ((root - 69) / 12) * tt(d + 1.4)) + .5 * np.sin(4 * np.pi * 440 * 2 ** ((root - 69) / 12) * tt(d + 1.4)) + .12 * np.sin(6 * np.pi * 440 * 2 ** ((root - 69) / 12) * tt(d + 1.4))); music.put(x, t, .075 * s['bass'] * G, 0, up=.7, down=1.5)
        if s.get('step'):
            q = 0.
            while q < d - .2: m = (s.get('notes') or hi)[j % len(s.get('notes') or hi)]; v = (1, .7, .84, .62)[j % 4] * G * s.get('soft', 1); [b.put(note(s.get('with', 'por'), m), t + q + R.uniform(-.018, .018), w * v, .5 * np.sin(j * 1.9)) for b, w in ((music, .17), (wet, .14))]; q += s['step']; j += 1
        t += every; k += 1
for q in P.get('theme', []): [b.put(note(q[2], q[1]), q[0], w * q[3], .25 * np.sin(q[1])) for b, w in ((music, .26), (wet, .22))] # [time, midi, voice, gain]
chord = lambda t: CH[([c for u, c in now if u <= t + .3] or ['i'])[-1]][1]; near = lambda m, t: min((n + 12 * o for n in chord(t) for o in range(-2, 4)), key=lambda q: abs(q - m))
# --- what the pictures let one hear: every contact written down while filming, at the second where it is seen
def hear(n, o, t, g, p):
    z = min(o.get('size', .4) or .4, 1); r = int(R.integers(99)); s = float(R.uniform(-1.2, 1.2)); v = .4 + .8 * z; both = lambda x, dt=0, w=1., d=.22, q=p, **k: (fx.put(x, t + dt, g * w, q, **k), wet.put(x, t + dt, g * w * d, q, **k))
    if n == 'crack': both(smp('crack', r, (.5 - z) * 6), 0, .3 + 1.1 * z, .2); z >= .5 and both(smp('slab', r, -2), 0, .9 * z, .3)
    elif n == 'shatter': both(smp('slab', 1, -2), 0, .5 + .8 * z); [both(smp('spill', i, x), d, w * (.35 + .75 * z), .3, q) for i, x, d, w, q in ((8, -1, .06, .9, 0), (5, 0, .34, .7, -.45), (2, -2, .8, .55, .45), (7, 1, 1.5, .4, -.2), (4, -3, 2.3, .28, .3))]; z > .5 and both(boom(), 0, .55)
    elif n in ('clink', 'shard'): both(smp('clink', r, s), 0, .085 * v)
    elif n == 'spill': both(smp('spill', r, s), 0, .16 * v)
    elif n == 'lock': both(note('lock', near(98 - 36 * z, t)), 0, .12 * v, .5)
    elif n == 'cloud': both(smp('cloud', r, near(82 - 20 * z, t) - 74), 0, .09 * v, .5)
    elif n == 'moonlock': both(smp('moonlock', r), 0, .26 * v, .5)
    elif n == 'chirp': both(chirp(r), 0, .22, .5)
    elif n == 'heart': both(smp('heart', 0, -1), 0, 1.0, .15)
    elif n == 'swell': both(smp('swell', r), 0, .30)
    elif n == 'breach': both(smp('breach'), 0, .8, .35); both(boom(3.2), 0, .6 * v)
    elif n == 'blow': both(smp('blow', r), 0, .5, .5)
    elif n == 'song': both(smp('whale', 0, 0), 0, .32, .9)
    elif n in ('stone', 'tick', 'plop', 'glug', 'drip', 'petal', 'wing', 'stroke', 'seam', 'knock'): both(smp(n, r, s), 0, dict(stone=.18, tick=.12, plop=.13, glug=.16, drip=.12, petal=.22, wing=.6, stroke=.22, seam=.35, knock=.4)[n] * v)
C = P['clips']
for k, c in enumerate(C):
    f = f"{src}/{c['shot']}.json"
    if c.get('back') or c.get('mute') or not os.path.exists(f): continue
    L = json.load(open(f)); many = {}; full = c['len'] - (C[k + 1]['fade'] if k + 1 < len(C) else 0)
    for j, e in enumerate(L['log']):
        t = j / L['fps']
        if t >= c['len']: break
        g = min(1, .15 + t / max(c['fade'], .05)) * min(1, max(0, 1 - (t - full) / .8)) * c.get('fx', 1)
        for n, o in e['heard']:
            slot = (n, int(t * 12)); many[slot] = many.get(slot, 0) + 1
            if many[slot] <= 2 and n not in c.get('skip', []): hear(n, o, c['at'] + t + R.uniform(0, 1 / L['fps']) * (n not in ('crack', 'shatter', 'breach')), g, float(np.clip((o.get('pan') or 0) + R.uniform(-.4, .4), -.8, .8)))
for q in P.get('cues', []): # { at, s, i, semis, g, p, up, down, long, wet }
    x = boom(q.get('long', 2.6)) if q['s'] == 'boom' else chirp(q.get('i', 0)) if q['s'] == 'chirp' else note(q['s'], q['midi']) if 'midi' in q else smp(q['s'], q.get('i', 0), q.get('semis', 0)); [b.put(x, q['at'], q.get('g', 1) * w, q.get('p', 0), q.get('up', 0), q.get('down', 0), q.get('long')) for b, w in ((fx, 1), (wet, q.get('wet', .3)))]
# --- a sea and its wind, or a quiet room: keys [second, sea, room]
t = np.arange(N) / SR; keys = np.array(P.get('bed', [[0, .5, 0]]), float); sea, room = (np.interp(t, keys[:, 0], keys[:, c]) for c in (1, 2)); w = noise(N / SR + .01)[:N]; slow = lambda s: .62 + .38 * np.sin(2 * np.pi * t * .093 + s) * np.sin(2 * np.pi * t * .041 + s * 2.1)
bed.b += (filt(w, [90, 520], 'band') * (slow(0) * sea * .26)[:, None] + filt(w[::-1], [500, 2600], 'band') * (slow(1.7) ** 2 * sea * .085)[:, None] + filt(w, [120, 900], 'band') * (room * .03)[:, None]).astype(np.float32)
hall = filt(smp('hall'), 140, 'high'); hall = hall / np.sqrt((hall ** 2).sum(0).mean()); rev = np.stack([fftconvolve(wet.b[:, c], hall[:int(3.6 * SR), c])[:N] for c in range(2)], 1) * .5
voice, talk = np.zeros((N, 2), np.float32), np.zeros(N, np.float32)
for v in P['voice']: x = warm(f"{opt('voice')}/{v['id']}.wav"); i = int(v['at'] * SR); n = min(len(x), N - i); voice[i:i + n] += x[:n]; talk[max(0, i - int(.25 * SR)):i + n - int(.35 * SR)] = 1
m = int(.35 * SR); talk = np.clip(uniform_filter1d(talk, m), 0, 1); duck = lambda db: (10 ** (-db * talk / 20))[:, None]
back = (music.b * .62 + rev * .62) * duck(7) + fx.b * .85 * duck(5) + bed.b * duck(3)
swell = 10 * np.log10(uniform_filter1d((back ** 2).mean(1), int(.5 * SR)) + 1e-12); back *= (10 ** (-np.maximum(swell + 20, 0) * .65 / 20))[:, None].astype(np.float32) # nothing is ever louder than the voice
mixd = (back + voice * 1.25)[:int(T * SR)]; e = np.minimum(1, (T - t[:len(mixd)]) / P.get('dark', 1.2)); mixd = filt(mixd * ease(e)[:, None], 34, 'high'); mixd[:240] *= np.linspace(0, 1, 240)[:, None]
db = lambda x: 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9); on = talk[:len(mixd)] > .9; print(f'voice {db(voice[:len(mixd)][on]) + 1.9:.1f} dB, all the rest under it {db(back[:len(mixd)][on]):.1f} dB, in the silences {db(back[:len(mixd)][~on]):.1f} dB; music {db(music.b):.1f}, noises {db(fx.b):.1f}, hall {db(rev):.1f}, sea {db(bed.b):.1f}')
def level(f): s = subprocess.run(['ffmpeg', '-hide_banner', '-i', f, '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True).stderr; return [float(re.findall(p, s)[-1]) for p in (r'I:\s+(-?[\d.]+) LUFS', r'Peak:\s+(-?[\d.]+) dBFS', r'LRA:\s+(-?[\d.]+) LU')]
x = mixd / np.abs(mixd).max() * .9; sf.write(out, x, SR, 'FLOAT')
for k in range(4): # up to the level, with a soft ceiling for the true peaks, the ones between the samples
    y = x * 10 ** ((float(opt('level', -14)) - level(out)[0]) / 20); pk = np.abs(resample_poly(y, 4, 1)).max(1).reshape(-1, 4).max(1); w = int(.005 * SR); gr = uniform_filter1d(minimum_filter1d(np.minimum(1, .80 / np.maximum(pk, 1e-9)), 2 * w + 1), 2 * w + 1); x = np.clip(y * gr[:, None], -.84, .84); sf.write(out, x, SR, 'FLOAT')
'--table' in a and print(' '.join(f'{k}:{db(voice[k * SR:(k + 2) * SR]):.0f}/{db(music.b[k * SR:(k + 2) * SR]) - 4:.0f}/{db(fx.b[k * SR:(k + 2) * SR]):.0f}/{db(rev[k * SR:(k + 2) * SR]) - 4:.0f}/{db(bed.b[k * SR:(k + 2) * SR]):.0f}' for k in range(0, int(T), 2)))
sf.write(out, x, SR, 'PCM_24'); print('part', a[1], '%.1f s, %.1f LUFS, peak %.1f dBFS, range %.1f LU' % (T, *level(out)))

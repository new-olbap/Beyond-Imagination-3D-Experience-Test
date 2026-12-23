# The film told by a voice, in three parts: what is said and when, what is filmed under it (shots.json), how it is cut and heard (cut.json).
# python tools/film/story.py <dir of the read lines> <out dir>. Everything hangs on the voice: S(id) is the second a line starts, E(id) the second it ends.
import json, os, sys, soundfile as sf
VOICE, OUT = sys.argv[1:3]; FPS = 12 # calm shots are filmed at 12 pictures a second and every other picture is computed; quick ones say fps=24
shots, parts = [], {}
class Part:
    def __init__(s, name, lines, end): # lines: [id, seconds of silence before it]
        s.name, s.voice, s.clips, s.at, s.to, t = name, [], [], {}, {}, 0.
        for i, gap in lines: t += gap; s.at[i] = t; s.voice.append(dict(id=i, at=round(t, 3))); t += sf.info(f'{VOICE}/{i}.wav').duration; s.to[i] = t
        s.end = t + end; parts[name] = s
    def clip(s, id, at, act, frm, speed=1, fade=.8, **k): s.clips.append(dict(shot=id, at=round(max(at, 0), 3), fade=fade if s.clips else 0, act=act, frm=frm, speed=speed, k=k))
    def close(s, **more):
        for c, n in zip(s.clips, s.clips[1:] + [None]):
            c['len'] = round((n['at'] + n['fade'] if n else s.end) - c['at'], 3); k = c.pop('k'); a, f, v = c.pop('act'), c.pop('frm'), c.pop('speed'); back = k.pop('back', 0); shots.append(dict(id=c['shot'], act=a, **{'from': f}, len=c['len'] + .1, speed=v, fps=k.pop('fps', FPS), **k)); c.update(back=1) if back else 0
        s.plan = dict(end=round(s.end, 3), clips=s.clips, voice=s.voice, **more)
        for c in s.clips: x = [q for q in shots if q['id'] == c['shot']][0]; v = x['speed']; print(f"{s.name}  {c['at']:6.2f} {c['len']:5.2f} s  {c['shot']:8s} act {x['act']} from {x['from']:5.2f}" + (f" to {x['from'] + v * c['len']:5.2f}" if not isinstance(v, list) else ''))
        print(f'part {s.name}: {s.end:.1f} s,', sum(1 for _ in s.clips), 'shots')
AWAY = [.95, -1.5, 0]; GAZE = 'W.whale.gaze = W.camera.position'
LAMP = [[28.4, .2, -.7, 0], [29.2, .02, -.46, 0]] # act 3: the drop of gold lights the eye from below, and stays out of it
CALM = [[28, *AWAY]] # act 5: from second 28 nobody touches the whale any more

# ------------------------------------------------------------------ 1. The swallow
p = Part('1', [('a01', .7), ('a02', 1.6), ('a03', .45), ('a04', 1.0), ('a05', 1.5), ('a06', .75), ('a07', 3.7), ('a08', 1.6), ('a09', 1.4), ('a10', .6), ('a11', 1.6), ('a12', 1.3), ('a13', .7), ('a14', 4.0), ('a15', .8), ('a16', 1.7), ('a17', .5), ('a18', 5.2)], 3.4); S, E = p.at, p.to
p.clip('moon', 0, 2, .6, .8, lens=[[0, 1.06, .5, .42], [5, 1.3, .5, .36]])
t0, f0 = E['a01'] + .5, .4; A = lambda t: t - t0 + f0 # a second of the film -> a second of act 0
b1, b2, b3 = A(E['a04'] + .1), A(E['a06'] + .15), A(E['a06'] + 1.25)
HAND = [[0, .7, -1.5, 0], [b1 - 1.2, .5, -.9, 0], [b1 - .25, .13, .05, 0], [b1, .12, .05, 1], [b1 + .15, .12, .05, 0], [b1 + 1.4, .14, .02, 0], [b2 - 1.2, .1, -.05, 0], [b2 - .2, -.44, -.23, 0], [b2, -.45, -.24, 1], [b2 + .15, -.45, -.24, 0], [b3 - .75, -.4, -.2, 0], [b3 - .15, .40, -.13, 0], [b3, .41, -.13, 1], [b3 + .15, .41, -.13, 0], [b3 + 1.2, .5, -.3, 0], [b3 + 3, .95, -1.5, 0]]
p.clip('page', t0, 0, f0, fade=1.0, hand=HAND, before='W.ui.hidePage()', lens=[[0, 1.0, .5, .48], [b2 - f0 + .3, 1.13, .5, .47]])
p.clip('fall', E['a06'] + .12, 0, A(E['a06'] + .12), fade=0, hand=HAND, early='W.ui.hidePage()', lens=[[0, 1.13, .5, .47], [1.1, 1.13, .5, .47], [3.2, 1.0, .5, .5]]) # the cut hides in the second blow
p.clip('after', S['a08'] - .5, 1, .5, .9, fade=1.0)
p.clip('pieces', S['a09'] - .7, 1, 9.2, .8, fade=1.0, lens=[[0, 1.0, .5, .5], [3.5, 1.05, .55, .52], [9, 1.7, .74, .62]])
p.clip('bird', S['a11'] - .7, 1, 17.8, .95, lens=[[0, 1.1, .5, .52], [5.5, 1.3, .5, .5]])
p.clip('flight', S['a12'] - .5, 1, 23.7, 1.05, fade=.7, hand=[[25.6, .42, -.3, 0], [27, .46, -.34, 0]], lens=[[0, 1.1, .5, .52], [2.6, 1.35, .58, .6], [5.6, 1.0, .5, .5]], fps=24)
p.clip('tree', S['a14'] - .7, 2, 3.1, 1.2, fade=1.0, lens=[[0, 1.25, .52, .42], [5, 1.0, .5, .5]], fps=24)
p.clip('bloom', S['a15'] - .4, 2, 15.8, 1.1, fps=24)
p.clip('alibi', S['a16'] - .6, 3, .9, .75, fade=1.0)
p.clip('rise', E['a17'] + .6, 3, 15.1, 1.0, fade=.6)
p.clip('eye', S['a18'] - 1.2, 3, 25.2, 1.0, fade=.9, each=f'if (__t > 1.5) {GAZE}', lens=[[0, 1.0, .5, .5], [7, 1.3, .5, .5]])
p.close(dark=.9, bed=[[0, .5, 0], [t0, .5, 0], [t0 + 1, 0, 1], [E['a06'] + 1.25, 0, 1], [E['a06'] + 1.25 + 1.5, .35, 0], [S['a12'], .5, 0], [S['a13'], .75, 0], [S['a14'], .45, 0], [E['a17'], .5, 0], [E['a17'] + 2, 1.1, 0], [S['a18'], .6, 0], [p.end, .5, 0]],
    music=[dict(at=0, to=t0 + .6, chords=['low'], choir=.9, bass=.9), dict(at=t0 + .9, to=E['a04'] - .3, chords=['i'], bow=.35, step=2.6, notes=[69, 62, 76, 65], soft=.5, every=9), dict(at=E['a04'] + .9, to=S['a06'], chords=['i'], bow=.3, every=9),
        dict(at=S['a07'] - .8, to=S['a09'] - .9, chords=['low', 'VI'], choir=.9, bass=1, every=4.6), dict(at=S['a09'] - .9, to=S['a11'] - .7, chords=['i', 'VI'], every=4.7, bow=.55, bass=.7, step=1.15, notes=[69, 76, 74, 65, 69, 77, 74, 69], soft=.55), dict(at=S['a11'] - .7, to=S['a12'] - .4, chords=['iv'], bow=.5, choir=.5, bass=.6, step=1.3, notes=[74, 70, 79, 77], soft=.5, **{'with': 'gold'}),
        dict(at=S['a12'] - .4, to=S['a14'] - .7, chords=['III', 'VI', 'i'], every=(S['a14'] - S['a12'] - .3) / 3, bow=.95, choir=.75, bass=1, step=.62, soft=.7), dict(at=S['a14'] - .7, to=S['a15'] - .4, chords=['VI'], bow=.7, choir=.6, bass=.7, step=1.0, soft=.6, **{'with': 'gold'}), dict(at=S['a15'] - .4, to=S['a16'] - .6, chords=['III'], choir=1, bow=.8, bass=.9, step=.9, soft=.7, **{'with': 'gold'}),
        dict(at=S['a16'] - .6, to=E['a17'] + .4, chords=['i'], bow=.4, bass=.4, step=1.7, soft=.45), dict(at=S['a18'] - 1.4, to=p.end, chords=['low'], choir=1, bass=1.1, every=6)],
    cues=[dict(at=E['a04'] + .1, s='crack', i=0, semis=3, g=.7, wet=.5), dict(at=E['a04'] + .1, s='tick', i=1, g=.5, wet=.6), dict(at=E['a17'] + .5, s='moon', g=.55, up=2.5, down=1.5, long=4.6), dict(at=E['a17'] + 1.0, s='swell', g=.4), dict(at=S['a18'] - 1.3, s='breach', g=.35, down=4, long=5), dict(at=S['a18'] + 1.1, s='heart', g=1.0), dict(at=E['a18'] + .35, s='whale', g=.5, wet=.9), dict(at=E['a18'] + .4, s='heart', g=.9)])

# ------------------------------------------------------------------ 2. The whale
p = Part('2', [('b01', .6), ('b02', .7), ('b03', 1.3), ('b04', 1.2), ('b05', 1.0), ('b06', .5), ('b07', 1.6), ('b08', 7.6), ('b09', 1.4), ('b10', 2.2), ('b11', .8), ('b12', 1.9), ('b13', 1.6), ('b14', .7), ('b15', 1.8)], 3.4); S, E = p.at, p.to
p.clip('wide', 0, 3, 19.6, .7)
p.clip('eye2', S['b02'] - .5, 3, 29.2, .8, hand=LAMP, lens=[[0, 1.1, .5, .5], [4, 1.25, .5, .5]], each=GAZE)
p.clip('skin', S['b03'] - .5, 3, 23.8, .5, lens=[[0, 1.3, .5, .62], [6, 1.7, .5, .6]])
p.clip('shard', S['b04'] - .6, 3, 30.6, .5, hand=[[28.4, .2, -.7, 0], [30, .3, -.25, 0]], lens=[[0, 2.2, .86, .43], [4.5, 2.8, .86, .43]], each=GAZE)
p.clip('side', S['b05'] - .5, 4, 1.6, .8)
p.clip('fear', S['b07'] - .8, 4, 8.0, .9)
p.clip('breach', E['b07'] + 1.1, 4, 14.9, .92, fade=.6, fps=24)
p.clip('back', S['b08'] - .5, 4, 21.6, .8, fps=24)
p.clip('ride', S['b09'] - .5, 4, 25.0, .62, fps=24)
p.clip('home', S['b10'] - .8, 5, 4.2, .9, fade=1.0, lens=[[0, 1.0, .5, .42], [8, 1.12, .5, .4]])
p.clip('hole', S['b12'] - .8, 5, 11.2, .4, fade=1.0, lens=[[0, 1.1, .5, .42], [10.5, 2.0, .6, .32]])
p.clip('hers', S['b15'] - .7, 3, 29.5, .5, hand=LAMP, each=f"{{ const g = W.camera.position.clone(), u = Math.min(Math.max((__t - 1.6) / 1.2, 0), 1); g.y -= 3.2 * u * u * (3 - 2 * u); W.whale.gaze = g; }}", lens=[[0, 1.1, .5, .5], [7, 1.4, .5, .5]])
p.close(dark=.9, bed=[[0, .6, 0], [S['b05'], .8, 0], [E['b07'], .7, 0], [E['b07'] + 2, 1.25, 0], [S['b08'], .7, 0], [S['b10'], .4, 0], [S['b12'], .3, 0], [p.end, .45, 0]],
    music=[dict(at=0, to=S['b03'] - .5, chords=['low'], choir=.9, bass=1), dict(at=S['b03'] - .5, to=S['b05'] - .5, chords=['i', 'VI'], every=4.5, bow=.5, choir=.4, bass=.7, step=1.25, soft=.5, **{'with': 'gold'}), dict(at=S['b05'] - .5, to=S['b07'] - .8, chords=['iv'], every=7, bow=.6, bass=.7, step=1.5, soft=.45), dict(at=S['b07'] - .8, to=E['b07'] + .8, chords=['V'], every=9, bow=.4, bass=.8),
        dict(at=E['b07'] + 1.3, to=S['b08'] - .4, chords=['i', 'VI'], every=(S['b08'] - E['b07'] - 1.7) / 2, bow=1.1, choir=1.3, bass=1.2, step=.62, soft=.9, **{'with': 'gold'}), dict(at=S['b08'] - .4, to=S['b10'] - .8, chords=['III', 'VI', 'iv'], every=2.9, bow=.8, choir=.7, bass=.8, step=.9, soft=.6), dict(at=S['b10'] - .8, to=S['b12'] - .8, chords=['VI', 'V'], every=3.6, bow=.7, choir=.6, bass=.7, step=.62, soft=.55),
        dict(at=S['b12'] - .8, to=S['b15'] - .7, chords=['i', 'iv'], every=5.2, bow=.35, bass=.6, step=1.9, soft=.4), dict(at=S['b15'] - .7, to=p.end, chords=['low'], every=7, choir=1, bass=1.1)],
    cues=[dict(at=E['b07'] + 1.0, s='breach', g=.75), dict(at=E['b07'] + 1.0, s='boom', g=.6), dict(at=E['b07'] + 4.6, s='whale', g=.7, wet=1), dict(at=S['b02'] - .1, s='heart', g=.9), dict(at=S['b15'] - .3, s='heart', g=.9), dict(at=E['b15'] + .4, s='whale', g=.5, wet=.9), dict(at=E['b15'] + .5, s='heart', g=.9)])

# ------------------------------------------------------------------ 3. The gift
p = Part('3', [('c01', .6), ('c02', .5), ('c03', 1.4), ('c04', 1.7), ('c05', 1.4), ('c06', 1.9), ('c07', 3.8), ('c08', 2.2), ('c09', 1.7), ('c10', 3.6), ('c11', .8), ('c12', 1.3), ('c13', .9), ('c14', 2.4), ('c15', 1.3)], 2.8); S, E = p.at, p.to
T0 = 39.3; tap = E['c06'] + .15; Q = lambda t: T0 + t - tap # a second of the film -> a second of act 5
GIVE = CALM + [[T0 - 1.6, .9, -1.2, 0], [T0 - .5, .16, -.02, 0], [T0 - .02, .1, .06, 0], [T0, .1, .07, 1], [T0 + .15, .1, .07, 0], [T0 + .8, .16, 0, 0], [T0 + 2, *AWAY]]
p.clip('leap', 0, 5, 16.6, .86, lens=[[0, 1.35, .55, .4], [8, 1.15, .52, .4]])
p.clip('lie', S['c03'] - .6, 5, 23.6, .86, lens=[[0, 1.15, .52, .4], [5, 1.3, .54, .42]])
p.clip('still', S['c04'] - .7, 5, 29.8, .8, hand=CALM, lens=[[0, 1.45, .55, .43], [5, 1.7, .56, .43]])
p.clip('closes', S['c05'] - .7, 3, 26.1, .6, back=1, each=GAZE, lens=[[0, 2.3, .55, .5], [5.4, 1.25, .5, .5]])
p.clip('touch', S['c06'] - 1.0, 5, Q(S['c06'] - 1.0), hand=GIVE, lens=[[0, 1.2, .5, .44], [6, 1.45, .52, .43]])
p.clip('cloud', S['c07'] - .6, 5, Q(S['c07'] - .6), hand=GIVE, lens=[[0, 1.9, .56, .42], [5, 1.5, .54, .42]])
p.clip('lock', S['c08'] - .6, 5, Q(S['c08'] - .6), hand=GIVE, lens=[[0, 1.35, .52, .42], [5.2, 2.6, .487, .371], [7, 2.8, .488, .369]]) # closer and closer to the one hole that is left
p.clip('whole', S['c09'] - .2, 5, Q(S['c09'] - .2), hand=GIVE, lens=[[0, 1.25, .5, .43], [7, 1.0, .5, .5]])
p.clip('mending', S['c10'] - 1.4, 6, 2.0, .82, fade=1.3, lens=[[0, 1.0, .5, .48], [12, 1.1, .5, .48]])
p.clip('opens', S['c13'] - .7, 6, 11.9, [[0, 1], [2.0, 1], [2.6, .47]])
p.clip('last', S['c15'] - 1.1, 6, 7.6, .8, fade=1.2, lens=[[0, 1.0, .5, .48], [6, 1.1, .5, .48]])
last = tap + 12.8 # the second the last piece, the blue one, finds its place
p.close(dark=1.1, bed=[[0, .8, 0], [S['c03'], .45, 0], [S['c06'], .35, 0], [S['c10'] - 1.4, .4, 0], [S['c10'], 0, 1], [S['c13'], 0, 1], [S['c13'] + 1.5, .35, 0], [S['c15'] - 1.1, .35, 0], [S['c15'], 0, 1], [p.end, 0, 1]],
    music=[dict(at=.3, to=S['c03'] - .6, chords=['i', 'VI'], every=4.0, bow=.8, choir=.9, bass=1, step=.9, soft=.6, **{'with': 'gold'}), dict(at=S['c03'] - .6, to=S['c04'] - .7, chords=['iv'], every=8, choir=.6, bow=.5, bass=.7), dict(at=S['c04'] - .7, to=S['c06'] - 1.2, chords=['VI', 'V'], every=4.3, bow=.45, choir=.4, bass=.6, step=1.5, soft=.45),
        dict(at=tap + .7, to=S['c08'] - .6, chords=['low', 'i'], every=3.6, choir=.9, bass=.7, step=1.15, soft=.45, **{'with': 'gold'}), dict(at=S['c08'] - .6, to=last, chords=['iv', 'V'], every=(last - S['c08'] + .6) / 2, bow=.8, choir=.8, bass=.9, step=.6, soft=.65), dict(at=last, to=S['c10'] - 1.0, chords=['D', 'G'], every=(S['c10'] - 1.0 - last) / 2, bow=1, choir=1.3, bass=1.1, step=.72, soft=.85, **{'with': 'gold'}),
        dict(at=S['c10'] - 1.0, to=S['c13'] - .7, chords=['G', 'D', 'A'], every=(S['c13'] + .3 - S['c10']) / 3, bow=.3, choir=.3, step=1.0, soft=.5), dict(at=S['c13'] - .7, to=S['c15'] - 1.1, chords=['G', 'D'], every=4.9, choir=1, bow=.8, bass=.9, step=.9, soft=.7, **{'with': 'gold'}), dict(at=S['c15'] - 1.1, to=p.end, chords=['D'], every=8, choir=.6, bow=.3, step=1.25, soft=.5)],
    cues=[dict(at=S['c04'] - .4 + k * 1.4, s='heart', g=.9) for k in range(3)] + [dict(at=S['c05'] + 1.2, s='whale', g=.45, semis=-2, wet=1), dict(at=last, s='bell', g=.5, down=4, long=8, wet=.6), dict(at=last, s='boom', g=.35)])
os.makedirs(OUT, exist_ok=True); json.dump(shots, open(f'{OUT}/shots.json', 'w')); json.dump(dict(fps=24, parts={k: v.plan for k, v in parts.items()}), open(f'{OUT}/cut.json', 'w'), ensure_ascii=False)

# Please do not touch

A real-time interactive 3D piece for the browser. It opens as a blank white web page with a museum label in the middle. The label asks for one thing only.

![The page after the second touch: the white is porcelain, and it is cracking](docs/1-page.jpg)

The page is not a page. It is a slab of glazed porcelain, exactly as large as your window. Touch it and it cracks; insist and it shatters, and there is a world behind it, made of four materials only: **porcelain**, **cobalt**, **black lacquer** and **gold**. You are the gold. What you break, you can mend, and the mend stays visible: this is *kintsugi*, the Japanese art of repairing ceramics with gold instead of hiding the damage.

| | |
|---|---|
| ![The swallow, half mended](docs/2-swallow.jpg) | ![The orchard in bloom](docs/3-orchard.jpg) |
| ![The island opens an eye](docs/4-whale.jpg) | ![The whale leaves the sea](docs/5-flight.jpg) |
| ![Through the pieces of the broken moon](docs/6-moon.jpg) | ![The leap from the sea to the moon](docs/7-leap.jpg) |
| ![The page, mended, opens like a flower](docs/8-page.jpg) | ![The permanent collection](docs/9-gallery.jpg) |

All pictures are photographs of the running piece.

## Run it

Nothing to install, nothing to build. With [Node.js](https://nodejs.org) 18 or later:

```bash
node serve.mjs
```

Then open <http://localhost:5173>. If the port is taken: `node serve.mjs 5174`. Any static file server does the job too; opening `index.html` directly from the disk does not, because browsers refuse to load modules that way.

It needs a browser with WebGL 2 (Chrome or Edge 111, Firefox 121, Safari 16.4 or later), a graphics card, and, if you can, headphones. The first visit downloads 25 MB.

## Controls

There are three, and the piece teaches them itself.

| | Mouse, finger or pen | Keyboard |
|---|---|---|
| **The gold follows you** | move | arrow keys |
| **Break** | tap | <kbd>Space</kbd> or <kbd>Enter</kbd> |
| **Mend** | hold | hold <kbd>Space</kbd> or <kbd>Enter</kbd> |

The small crack in the upper right corner is the menu: sound, picture quality, full screen, calm motion, language, begin again. <kbd>M</kbd> mutes, <kbd>F</kbd> goes full screen, <kbd>Esc</kbd> closes.

If you do nothing at all, you are a perfect visitor, and the piece finds a way.

### En français

Lancez `node serve.mjs`, puis ouvrez <http://localhost:5173>. Déplacez-vous : l'or vous suit. Touchez : cela casse. Maintenez appuyé : cela se répare. La petite fissure en haut à droite ouvre le menu (son, qualité, plein écran, mouvements calmes, langue, recommencer). L'œuvre parle français si votre navigateur est en français.

<details>
<summary><b>What happens</b> (this spoils it)</summary>

One continuous take of about three minutes, then a place where you can stay.

| | |
|---|---|
| **The page** | Three touches. The cracks start where you touch, creep, and cut the words apart. The page falls out of its frame in slow motion, and something that was flying towards you is in the way. |
| **The swallow** | The label floats on lacquer. Two of its words sink: "Please touch." You mend the bird you have just hit; it shakes itself, sings, and leaves over the sea, through a broken jar as tall as a house. |
| **The orchard** | Dead trees of blue and white porcelain on a small island. Gold climbs from the roots, and it is spring. |
| **The island** | "This is not an island." A whale of 180 metres, made of the shards of every vessel that ever broke. |
| **The flight** | It dives, leaves the sea with the orchard on its back, and ploughs through the pieces of a broken moon while a whole flock of swallows overtakes you. |
| **The moon** | You call its pieces home. Some are missing. The whale has seen it too: it goes back into the sea, takes a run-up, and leaps. |
| **The page again** | Your own cracks, mended in gold, with the date. One word has changed. |
| **Permanent collection** | Everything stays there. Tap to break, hold to mend, or only look: the whale swims its rounds, petals fall, the camera wanders from place to place. |

Hidden things: say you are *sorry* (type it) and see what the label answers. The vessels adrift on the sea can be broken as you pass, and the whale's label keeps count. The moon rings when you tap it. The page remembers your first visit.
</details>

## How it is made

Hand-written ES modules, GLSL and Python, about 5,700 lines of JavaScript and shaders in `src/`. The only library is [three.js](https://threejs.org) r187, for its scene graph and maths; every material, effect and simulation below is written for this piece.

**Breaking and mending**
- *Shard solver* (`src/sim/shards.js`): every body is one mesh cut into up to 2,805 rigid shards with real thickness, bevels and raw clay inside. The CPU owns one transform per shard, the GPU reads them from a texture, so a whole whale is one draw call. Pieces fly, splash, float and ride the waves; called back, they arrive with momentum, overshoot and settle.
- *Live fracture of the page* (`src/sim/slab.js`): the cracks are computed from where and when you touch. They creep along a planar map, meet each other, stop there, and leave the words legible.
- *Gold seams* (`src/render/gold.js`): beads of metal between neighbouring shards, stretched while the pieces move, poured from the point you hold.

**The whale**
- *It swims, it is not moved* (`src/creatures/way.js`, `src/actors/whale.js`): every joint of its spine passes where its snout has passed, so nothing slides sideways. Only over the last ninety metres of the leap does it also close in on the moon, straight away from the eye. It leans into the turns, beats its tail as hard as the climb and the speed ask for, gains speed with each sweep, and glides on the way down.
- *It is solid* (`src/sim/hull.js`): a capsule around every bone, tapered, flattened and fitted to the plates on it. The pieces of the moon meet it with their own corners, so they stay where they are until it touches them; then they are knocked aside, spin and chime, and none of them flies through you while you ride. Vessels are pushed away, heel over and drift back; birds part around it; your gold and the camera slide along its skin.
- *It is wet*: every part that crosses the surface pushes a wave, throws up drops and mist where it hits hard, leaves a lace of gold behind, and streams for a while once it is out.

**Light and matter**
- Layered ceramics (`src/render/ceramic.js`): clay, glaze that pools and thins, cobalt under it, gilding over it, crackle, pinholes, warm translucency on thin edges, sixteen painted motifs. A shard shows the drawing of the vessel it came from.
- Black lacquer (`src/render/lacquer.js`, `src/sim/sea.js`): planar reflections bent by a GPU wave simulation, gold flakes in depth, and a fluid simulation of the gold you spill on it. Smooth as a mirror near a hand, an ocean near a whale: from a few metres out, seven trains of wind waves run through each other. Each fades before it is finer than a pixel, and what is lost that way comes back as the path of the moon on the water.
- The visitor (`src/render/drop.js`): a ray-marched drop of liquid metal on a spring. Its thread thins and breaks into beads, as real liquid threads do.
- Analytic studio lights instead of an environment map, so that the mood can change in every frame; one shadow map; the drop is a lamp.
- The lens (`src/render/post.js`): horizon-based ambient occlusion, two-layer depth of field with separate discs for bright specks and cat's-eye bokeh, camera motion blur, eye adaptation, a small bloom, a tone curve made for gold and cobalt, sharpening, edge-aware upscaling, dithering.

**Everything else**
- Sculptures (`tools/`): signed distance fields and lathes written in Python, meshed, painted and fractured by the scripts in this repository. The motifs are painted by a brush engine. There is no downloaded model, texture, photograph or sound.
- Sound (`src/audio/`): synthesised when you arrive, in a worker. Breaking, chiming, wings, whale song and an adaptive score, placed in space, all on one harmony, following what you do.
- Camera (`src/story/rig.js`): one operator on springs. Acts only move its goals, so nothing ever cuts or snaps, and it behaves the same at 30 and at 120 images a second. On a screen taller than wide, some shots have a framing of their own and the others open their angle.
- Story (`src/story/`): each act is a generator that waits for you, with a way forward if you do nothing.

*Why not WebGPU?* It would have brought nothing you can see here, and one code path that could be checked from beginning to end was worth more than two. WebGL 2 it is, everywhere.

## Picture quality

*Automatic* starts at High (at Balanced on a phone), watches the real pace of the images, and gives up resolution first, then a tier. It climbs back after a long calm. Content never changes.

| | Largest picture | Shadows | Reflections | Ambient occlusion | Depth of field | Motion blur |
|---|---|---|---|---|---|---|
| **Ultra** | 8.3 Mpx (4K) | 4096 | 75 % | fine | fine | yes |
| **High** | 3.7 Mpx (1440p) | 2048 | 50 % | fine | fine | yes |
| **Balanced** | 2.1 Mpx (1080p) | 2048 | 50 % | light | light | yes |
| **Performance** | 1.3 Mpx | 1024 | 35 % | no | light | no |

`?quality=ultra` (or `high`, `balanced`, `performance`) forces a tier, `?act=0` to `?act=7` starts at an act.

## What was measured, and what was not

Everything was built and checked on a small server (four cores of a 2.1 GHz Xeon) that has **no graphics card**. So there is one thing missing here: **the number of images per second on real hardware**. The aim was 60 on a MacBook Air M5 and on an RTX 4060; nobody has checked it yet. *Automatic* is there for that reason: it looks at the real pace and adapts.

What could be measured there, over a whole visit at *High*, per image. These numbers belong to the version of 22 December 2026 (`b482b2a`); the light, the framings and the levels of the sound have changed since, and they were not taken again:

| | Triangles | Draw calls | Script time: mean / 90 % under |
|---|---|---|---|
| The page | 0.1 – 2.2 M | 34 – 81 | 4.0 ms / 6.4 ms |
| The swallow | 0.9 – 3.4 M | 41 – 83 | 3.4 ms / 5.5 ms |
| The orchard | 3.7 – 5.3 M | 62 – 99 | 4.1 ms / 5.1 ms |
| The island | 3.5 – 5.9 M | 83 – 132 | 5.5 ms / 7.0 ms |
| The flight | 2.7 – 4.8 M | 85 – 129 | 5.8 ms / 6.6 ms |
| The moon | 2.3 – 3.9 M | 41 – 112 | 5.7 ms / 7.5 ms |
| The page again | 0.2 – 4.1 M | 34 – 129 | 3.8 ms / 4.9 ms |
| Permanent collection | 3.1 – 3.7 M | 94 – 120 | 4.3 ms / 5.2 ms |

- **Processor**: at 60 images a second there are 16.7 ms for each; this slow machine needs 4.7 on average for everything written in JavaScript, drawing commands included. Story, physics and camera alone take 1.0 ms, and went over 8 ms in 10 images out of 16,368. The worst of these (68 ms) rebuilds the page from your own cracks, behind a white screen.
- **Memory**: 244 MB of graphics memory in *Performance*, 475 in *Balanced*, 660 in *High*, 997 in *Ultra*, on a screen of 2880 × 1800, added up from every texture, buffer and target, the canvas included.
- **Nothing late, nothing lost**: the 54 shader programs are compiled before the first image and none after it, in the whole story. After four rounds through the tiers, 44 resizes and four minutes in the collection there are exactly as many textures and buffers as before.
- **Three browser engines**: every act was opened in Chromium, in Firefox 162 and in WebKit 2.52, the engine of Safari, without an error, and the pictures compared.
- **Two graphics drivers**: it runs on SwiftShader and on Mesa. On the stricter one, Mesa, the intermediate images (light, reflections, waves, dust) of 200 moments in four acts were read back: not one undefined value.
- **Sound**: −16.6 LUFS over the visit, true peak −2.4 dBFS, so nothing clips.

## Known limits

- Not yet seen on a real graphics card (see above). If it is slow on yours, choose *Balanced* in the menu.
- The shaders are compiled before the first image so that nothing stutters later; on Windows this can take some seconds under "Please wait."
- Phones: the shots that need it have a second framing for a tall screen, the others open their angle, and the piece starts at *Balanced* there. It was checked in a browser that imitates one, never on a real phone.
- Shards do not collide with each other, only with the lacquer and with the whale. What it touches is felt to about a metre on its porcelain, to five in the crowns of its trees, where there is air between the branches.
- Reflections on the lacquer are true; porcelain and gold mirror the lights, the drop and the night, not each other.
- If the browser takes the graphics card away (driver reset, laptop waking up), the page reloads and the story starts again.

## For the curious

```bash
npm test
```

runs 55 tests in about two minutes (Node 22.15 or later): the whole story played without a picture by a curious visitor and by one who touches nothing, the camera at several image rates, the fracture, the quality control, and the whale: that it never slides, turns on the spot or jumps, that what it meets gives way when it is touched and not before, and that nothing goes through it, or through you. One test opens the real page in Chromium and touches it; it needs the line below, and is skipped without it.

```bash
npm install --no-save playwright && npx playwright install chromium
```

```bash
node tools/play.mjs shots --quality high --draw 12 --sea
```

plays the story in headless Chromium with a simulated visitor and photographs it.

`tools/film/` holds the vertical film for phones: the same story, told by a voice in three parts of about a minute, with no text on the pictures. `lines.json` is what the voice says and `say.py` reads it aloud; `story.py` hangs every shot, dissolve and chord on the seconds of that voice. `capture.mjs` films the quick shots at 24 pictures a second and the calm ones at 12, `between.py` computes the pictures that are missing, `mix.py` lays the voice over the instruments and noises of the piece, `cut.py` puts it together (`pip install numpy scipy soundfile opencv-python-headless sherpa-onnx`, ffmpeg, and the voice: `sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2`, from the [models of sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models), unpacked here):

```bash
node tools/film/samples.mjs shots/film/samples
```

```bash
python tools/film/say.py sherpa-onnx-supertonic-3-tts-int8-2026-05-11 shots/film/voice && python tools/film/story.py shots/film/voice shots/film
```

```bash
node tools/film/capture.mjs shots/film/shots.json shots/film/pictures --size 900x1600 && python tools/film/between.py shots/film/pictures
```

```bash
python tools/film/mix.py shots/film/cut.json 1 shots/film/pictures shots/film/1.wav --voice shots/film/voice --samples shots/film/samples
```

```bash
python tools/film/cut.py shots/film/cut.json 1 shots/film/pictures part1.mp4 --audio shots/film/1.wav
```

`tools/assets/` holds the sculptures, in Python 3.13 (`pip install numpy scipy numba scikit-image pillow bpy`): `whale.py`, `swallow.py` and `trees.py` carve them, `bake.py` breaks them into `assets/*.bin`; `vessels.py` and `moon.py` do both; `cobalt.py` paints the motifs.

## Credits

- [three.js](https://threejs.org), MIT licence (`vendor/three/LICENSE`).
- [Shippori Mincho](https://github.com/fontdasu/ShipporiMincho) by FONTDASU, SIL Open Font License 1.1 (`assets/fonts/OFL.txt`), cut down to the letters used here.
- The voice of the film: [Supertonic 3](https://github.com/supertone-inc/supertonic) by Supertone, code under the MIT licence, model under OpenRAIL-M, run with [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), Apache 2.0. It is a synthetic voice. Neither is needed by the piece itself.
- In homage to the anonymous menders of *kintsugi* and *yobitsugi* (mending with pieces from other vessels), to the painters of blue and white porcelain, and to the white *qingbai* ware of Jingdezhen.

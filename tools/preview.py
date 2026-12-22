"""Cycles contact-sheet preview of a base mesh (.npz with V,F and optional N, C[0..1 grey or rgb]).

python tools/preview.py mesh.npz out.png [--views side,top,front,q] [--focus x,y,z,dist,az,el ...] [--size 640x400] [--spp 24]
Several .npz files may be given separated by commas; they are drawn together.
"""
import argparse, math, os, sys, tempfile
import numpy as np, bpy
from mathutils import Vector
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('mesh'); ap.add_argument('out')
ap.add_argument('--views', default='side,top,front,q'); ap.add_argument('--focus', action='append', default=[])
ap.add_argument('--size', default='640x400'); ap.add_argument('--spp', type=int, default=24); ap.add_argument('--cols', type=int, default=2)
a = ap.parse_args()
W, H = map(int, a.size.split('x'))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
allV = []
for f in a.mesh.split(','):
    d = np.load(f); V = d['V'].astype(np.float64); F = d['F']; allV.append(V)
    me = bpy.data.meshes.new('m'); me.from_pydata(V[:, [0, 2, 1]] * [1, -1, 1], [], F.tolist()); me.update()  # y-up -> blender z-up
    me.shade_smooth()
    if 'N' in d: me.normals_split_custom_set_from_vertices((d['N'][:, [0, 2, 1]] * [1, -1, 1]).astype(float).tolist())
    ob = bpy.data.objects.new('o', me); sc.collection.objects.link(ob)
    m = bpy.data.materials.new('p'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (.82, .82, .80, 1); b.inputs['Roughness'].default_value = .18
    if 'C' in d:
        C = d['C'].astype(np.float32); C = np.repeat(C[:, None], 3, 1) if C.ndim == 1 else C
        at = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', np.c_[C, np.ones(len(C))].astype(np.float32).ravel())
        n = m.node_tree.nodes.new('ShaderNodeVertexColor'); n.layer_name = 'Col'; m.node_tree.links.new(n.outputs[0], b.inputs['Base Color'])
    me.materials.append(m)
V = np.concatenate(allV); lo, hi = V.min(0), V.max(0); c = (lo + hi) / 2; R = np.linalg.norm(hi - lo) / 2
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.05, .06, .09, 1)
def light(dirv, size, power):
    l = bpy.data.lights.new('l', 'AREA'); l.size = size * R; l.energy = power * R * R; o = bpy.data.objects.new('l', l); sc.collection.objects.link(o)
    p = Vector((c[0], -c[2], c[1])) + Vector(dirv).normalized() * R * 2.4; o.location = p; o.rotation_euler = (Vector((c[0], -c[2], c[1])) - p).to_track_quat('-Z', 'Y').to_euler()
light((-.6, -.7, 1), 1.2, 90); light((1, .8, .5), .7, 50); light((.9, -1, -.1), 1.5, 12)
sc.render.engine = 'CYCLES'; sc.cycles.samples = a.spp; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 3
sc.render.resolution_x, sc.render.resolution_y = W, H; sc.view_settings.view_transform = 'AgX'
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co; cam.clip_end = R * 50; cam.clip_start = R * .001
AZEL = {'side': (0, 4), 'top': (0, 89), 'front': (90, 4), 'back': (-90, 4), 'q': (40, 22), 'q2': (140, 18), 'under': (35, -35), 'left': (180, 4)}
shots = [(c, R / math.tan(cam.angle / 2) * 1.02, *AZEL[v]) for v in a.views.split(',') if v]  # az 0 looks at the +X side, 90 looks at the +Z (front)
for f in a.focus:
    x, y, z, dist, az, el = map(float, f.split(',')); shots.append((np.array([x, y, z]), dist, az, el))
ims = []
for tgt, dist, az, el in shots:
    A, E = math.radians(az), math.radians(el)
    d = np.array([math.cos(A) * math.cos(E), math.sin(E), math.sin(A) * math.cos(E)]); p = tgt + d * dist
    co.location = (p[0], -p[2], p[1]); co.rotation_euler = (-Vector((d[0], -d[2], d[1]))).to_track_quat('-Z', 'Y').to_euler()
    t = tempfile.mktemp(suffix='.png'); sc.render.filepath = t; bpy.ops.render.render(write_still=True); ims.append(Image.open(t).convert('RGB')); os.unlink(t)
cols = min(a.cols, len(ims)); rows = -(-len(ims) // cols); sheet = Image.new('RGB', (W * cols, H * rows))
for i, im in enumerate(ims): sheet.paste(im, ((i % cols) * W, (i // cols) * H))
sheet.save(a.out); print('wrote', a.out, sheet.size)

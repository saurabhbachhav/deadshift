"""Procedural office-worker zombie for Deadshift.

Run headless from the repo root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/build_zombie.py -- \
        [--out public/models/zombie-blender.glb] [--preview tools/blender/zombie-preview.png]

Conventions
- Blender space: Z up, the character faces -Y, its left side is +X, origin between the feet.
- The glTF exporter converts to Y up, so in three.js the model faces +Z with feet at y = 0.
- Materials: ZombieSkin, ZombieShirt, ZombieTrousers, ZombieShoes, ZombieHair, ZombieWound,
  ZombieMouth, ZombieTie, ZombieEye (emissive red; the game finds it by "eye" in the name).
- Actions (exact names): Idle, Walk, Attack, Death. All are in place (no root motion).
"""

import math
import os
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TARGET_HEIGHT = 1.78
FPS = 30
SUBSURF_LEVELS = 2


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = os.path.join(REPO, "public", "models", "zombie-blender.glb")
    preview = os.path.join(REPO, "tools", "blender", "zombie-preview.png")
    i = 0
    while i < len(argv):
        if argv[i] == "--out":
            out = os.path.abspath(argv[i + 1])
            i += 2
        elif argv[i] == "--preview":
            preview = os.path.abspath(argv[i + 1]) if argv[i + 1] != "none" else None
            i += 2
        else:
            i += 1
    return out, preview


# ---------------------------------------------------------------- skeleton graph

CENTER = {
    "hip_c": ((0.0, 0.0, 0.95), 0.16),
    "waist": ((0.0, -0.02, 1.12), 0.15),
    "chest": ((0.0, -0.09, 1.30), 0.18),
    "uchest": ((0.0, -0.165, 1.41), 0.175),
    "neck0": ((0.0, -0.225, 1.48), 0.07),
    "neck1": ((0.0, -0.285, 1.535), 0.072),
    "head_m": ((0.0, -0.33, 1.615), 0.125),
    "head_t": ((0.0, -0.345, 1.71), 0.097),
}
SIDE = {
    "sh": ((0.215, -0.18, 1.41), 0.066),
    "ua": ((0.245, -0.19, 1.27), 0.056),
    "el": ((0.27, -0.2, 1.13), 0.047),
    "fa": ((0.285, -0.22, 1.0), 0.044),
    "wr": ((0.295, -0.24, 0.86), 0.036),
    "hd": ((0.3, -0.255, 0.77), 0.05),
    "ft": ((0.303, -0.265, 0.665), 0.03),
    "hp": ((0.095, 0.0, 0.90), 0.088),
    "th": ((0.105, -0.035, 0.71), 0.082),
    "kn": ((0.115, -0.07, 0.51), 0.064),
    "sn": ((0.12, -0.04, 0.30), 0.058),
    "an": ((0.125, 0.0, 0.10), 0.048),
    "toe": ((0.13, -0.15, 0.04), 0.042),
}

# (node a, node b, bone, part)
CENTER_SEGS = [
    ("hip_c", "waist", "Hips", "pelvis"),
    ("waist", "chest", "Spine", "torso"),
    ("chest", "uchest", "Chest", "torso"),
    ("uchest", "neck0", "Neck", "neck"),
    ("neck0", "neck1", "Neck", "neck"),
    ("neck1", "head_m", "Head", "head"),
    ("head_m", "head_t", "Head", "head"),
]
SIDE_SEGS = [
    ("uchest", "sh", "Chest", "torso"),
    ("sh", "ua", "UpperArm", "upperarm"),
    ("ua", "el", "UpperArm", "upperarm"),
    ("el", "fa", "LowerArm", "forearm"),
    ("fa", "wr", "LowerArm", "forearm"),
    ("wr", "hd", "Hand", "hand"),
    ("hd", "ft", "Hand", "hand"),
    ("hip_c", "hp", "Hips", "pelvis"),
    ("hp", "th", "UpperLeg", "leg"),
    ("th", "kn", "UpperLeg", "leg"),
    ("kn", "sn", "LowerLeg", "leg"),
    ("sn", "an", "LowerLeg", "leg"),
    ("an", "toe", "Foot", "foot"),
]


def build_nodes():
    nodes = {k: (Vector(p), r) for k, (p, r) in CENTER.items()}
    for side, sx in (("L", 1.0), ("R", -1.0)):
        for k, (p, r) in SIDE.items():
            nodes[f"{k}.{side}"] = (Vector((p[0] * sx, p[1], p[2])), r)
    segs = list(CENTER_SEGS)
    for side in ("L", "R"):
        for a, b, bone, part in SIDE_SEGS:
            a2 = a if a in CENTER else f"{a}.{side}"
            segs.append((a2, f"{b}.{side}", f"{bone}.{side}", part))
    return nodes, segs


def seg_closest(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return a + ab * t, t


def nearest_seg(p, nodes, segs):
    best = None
    for s in segs:
        q, t = seg_closest(p, nodes[s[0]][0], nodes[s[1]][0])
        d = (p - q).length
        if best is None or d < best[0]:
            best = (d, s, t, q)
    return best


# ---------------------------------------------------------------- helpers

def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgb(h):
    return tuple(((h >> s) & 255) / 255 for s in (16, 8, 0))


def hash01(v):
    x = math.sin(v.x * 127.1 + v.y * 311.7 + v.z * 74.7) * 43758.5453
    return x - math.floor(x)


def select_only(*objs, active=None):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


def fbm(size, rng, cells=(4, 8, 16, 32, 64), gain=0.55):
    acc = np.zeros((size, size))
    amp, total = 1.0, 0.0
    for n in cells:
        g = rng.random((n + 1, n + 1))
        c = np.linspace(0, n, size, endpoint=False)
        i0 = np.floor(c).astype(int)
        f = c - i0
        f = f * f * (3 - 2 * f)
        rows = g[i0] * (1 - f)[:, None] + g[i0 + 1] * f[:, None]
        val = rows[:, i0] * (1 - f)[None, :] + rows[:, i0 + 1] * f[None, :]
        acc += amp * val
        total += amp
        amp *= gain
    acc /= total
    return (acc - acc.min()) / max(acc.max() - acc.min(), 1e-6)


def splats(size, rng, count, rmin, rmax):
    out = np.zeros((size, size))
    yy, xx = np.mgrid[0:size, 0:size]
    for _ in range(count):
        cx, cy = rng.random(2) * size
        r = rng.uniform(rmin, rmax) * size
        d = np.hypot(xx - cx, yy - cy) / r
        out = np.maximum(out, np.clip(1 - d, 0, 1) ** 0.6)
    return out


def write_texture(name, rgb, tmpdir):
    size = rgb.shape[0]
    rgba = np.concatenate([np.clip(rgb, 0, 1), np.ones((size, size, 1))], axis=2).astype(np.float32)
    img = bpy.data.images.new(name, size, size, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    path = os.path.join(tmpdir, f"{name}.png")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return bpy.data.images.load(path)


def shirt_texture(tmpdir, size=512):
    rng = np.random.default_rng(11)
    base = np.array(hex_rgb(0xCFCABB))
    grime = np.array(hex_rgb(0x6E6450))
    blood = np.array(hex_rgb(0x4A1712))
    n = fbm(size, rng)
    fine = fbm(size, rng, cells=(64, 128), gain=0.6)
    g = np.clip((n - 0.45) * 2.2, 0, 1)[..., None]
    rgb = base * (1 - g) + grime * g
    rgb *= (0.92 + 0.12 * fine)[..., None]
    b = splats(size, rng, 7, 0.02, 0.07)[..., None] * 0.85
    return write_texture("ZombieShirtTex", rgb * (1 - b) + blood * b, tmpdir)


def skin_texture(tmpdir, size=512):
    rng = np.random.default_rng(23)
    base = np.array(hex_rgb(0x8E998A))
    dark = np.array(hex_rgb(0x56604F))
    bruise = np.array(hex_rgb(0x6A5868))
    n = fbm(size, rng)
    v = fbm(size, rng, cells=(16, 32, 64), gain=0.7)
    g = np.clip((n - 0.4) * 1.8, 0, 1)[..., None]
    rgb = base * (1 - g) + dark * g
    veins = np.clip(1 - np.abs(v - 0.5) * 18, 0, 1)[..., None] * 0.35
    return write_texture("ZombieSkinTex", rgb * (1 - veins) + bruise * veins, tmpdir)


def make_material(name, hex_color, roughness, image=None, emissive=None, strength=0.0, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    rgb = hex_rgb(hex_color)
    bsdf.inputs["Base Color"].default_value = (*[srgb_to_linear(c) for c in rgb], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if image is not None:
        tex = m.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        m.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if emissive is not None:
        bsdf.inputs["Emission Color"].default_value = (*[srgb_to_linear(c) for c in hex_rgb(emissive)], 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    return m


# ---------------------------------------------------------------- body

def build_body(nodes, segs):
    names = list(nodes)
    me = bpy.data.meshes.new("ZombieBody")
    me.from_pydata([tuple(nodes[n][0]) for n in names], [(names.index(a), names.index(b)) for a, b, _, _ in segs], [])
    obj = bpy.data.objects.new("ZombieBody", me)
    bpy.context.collection.objects.link(obj)
    skin = obj.modifiers.new("Skin", "SKIN")
    skin.branch_smoothing = 0.4
    skin.use_smooth_shade = True
    for i, n in enumerate(names):
        sv = me.skin_vertices[0].data[i]
        sv.radius = (nodes[n][1], nodes[n][1])
        sv.use_root = n == "hip_c"
    select_only(obj)
    bpy.ops.object.modifier_apply(modifier=skin.name)

    # Flatten torso front-to-back, head side-to-side, hands across the palm.
    flat = {"pelvis": (1.0, 0.72), "torso": (1.0, 0.7), "head": (0.88, 1.0), "hand": (0.6, 1.0)}
    for v in obj.data.vertices:
        p = v.co.copy()
        wsum, fx, fy = 0.0, 0.0, 0.0
        for a, b, _, part in segs:
            q, _ = seg_closest(p, nodes[a][0], nodes[b][0])
            w = 1.0 / ((p - q).length ** 4 + 1e-7)
            sx, sy = flat.get(part, (1.0, 1.0))
            wsum += w
            fx += w * sx
            fy += w * sy
        _, s, _, q = nearest_seg(p, nodes, segs)
        off = p - q
        v.co = q + Vector((off.x * fx / wsum, off.y * fy / wsum, off.z))

    sub = obj.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = SUBSURF_LEVELS
    sub.render_levels = SUBSURF_LEVELS
    bpy.ops.object.modifier_apply(modifier=sub.name)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj


def normalize(obj, nodes):
    zs = [v.co.z for v in obj.data.vertices]
    lo, hi = min(zs), max(zs)
    s = TARGET_HEIGHT / (hi - lo)
    m = Matrix.Translation((0, 0, -lo * s)) @ Matrix.Scale(s, 4)
    obj.data.transform(m)
    for k, (p, r) in list(nodes.items()):
        nodes[k] = (m @ p, r * s)


def tear_points(bvh, nodes):
    pts = []
    for origin, d in (
        ("chest", (0.55, -1.0, 0.1)),
        ("chest", (-0.4, -1.0, -0.35)),
        ("waist", (0.7, -1.0, -0.2)),
        ("uchest", (-0.9, -0.4, 0.2)),
        ("chest", (0.3, 1.0, 0.2)),
    ):
        hit = bvh.ray_cast(nodes[origin][0], Vector(d).normalized())
        if hit[0] is not None:
            pts.append(hit[0])
    return pts


def assign_body_materials(obj, nodes, segs, mats):
    slot = {n: i for i, n in enumerate(mats)}
    for m in mats.values():
        obj.data.materials.append(m)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bvh = BVHTree.FromBMesh(bm)
    tears = tear_points(bvh, nodes)
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        c = f.calc_center_median()
        _, (a, b, bone, part), t, _ = nearest_seg(c, nodes, segs)
        h = hash01(c)
        hem = 0.885 * TARGET_HEIGHT / 1.8 + 0.022 * math.sin(c.x * 55 + 1.3) + 0.018 * math.sin(c.y * 47 + c.x * 13) + 0.02 * (h - 0.5)
        if c.y < -0.02:
            hem -= 0.035
        if part in ("pelvis", "torso"):
            name = "ZombieShirt" if c.z > hem else "ZombieTrousers"
            neck_front = nodes["neck0"][0]
            if c.z > neck_front.z - 0.12 and c.y < neck_front.y + 0.02 and abs(c.x) < 0.035 + (c.z - (neck_front.z - 0.12)) * 0.7:
                name = "ZombieSkin"
            ragged = 0.6 + 0.4 * math.sin(c.x * 230 + c.z * 170) * math.sin(c.z * 190 - c.y * 150) + 0.3 * h
            if any((c - tp).length < 0.05 * ragged for tp in tears):
                name = "ZombieWound"
        elif part == "upperarm":
            name = "ZombieShirt"
        elif part == "forearm":
            name = "ZombieShirt" if (a.startswith("el") and t < 0.55 + 0.25 * (h - 0.5)) else "ZombieSkin"
        elif part == "leg":
            name = "ZombieTrousers"
        elif part == "foot":
            name = "ZombieShoes"
        elif part == "head":
            top = nodes["head_t"][0]
            hair_line = top.z - 0.05 + 0.03 * math.sin(c.x * 60) + 0.02 * (h - 0.5)
            name = "ZombieHair" if (c.z > hair_line and (c.y > top.y - 0.04 or c.z > top.z + 0.03) and h > 0.18) else "ZombieSkin"
        else:
            name = "ZombieSkin"
        f.material_index = slot[name]
        ax = max(range(3), key=lambda i: abs(f.normal[i]))
        u_ax, v_ax = [(1, 2), (0, 2), (0, 1)][ax]
        for loop in f.loops:
            co = loop.vert.co
            loop[uv].uv = (co[u_ax] * 1.6, co[v_ax] * 1.6)
    bm.to_mesh(obj.data)
    bm.free()


# ---------------------------------------------------------------- accessories

def surface_hit(bvh, origin, direction):
    hit = bvh.ray_cast(origin, Vector(direction).normalized())
    return hit[0], hit[1]


def add_ellipsoid(name, center, radii, mat, segments=12, rings=8):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=rings, radius=1.0)
    bmesh.ops.scale(bm, vec=radii, verts=bm.verts)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def add_cone(name, base, tip, radius, mat):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    axis = tip - base
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=radius, radius2=radius * 0.25, depth=axis.length)
    rot = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation((base + tip) / 2) @ rot, verts=bm.verts)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def build_tie(bvh, nodes, mat):
    uc = nodes["uchest"][0]
    knot, _ = surface_hit(bvh, uc, (0, -1.0, 0.25))
    knot = knot + Vector((0.008, -0.012, -0.03))
    rows = [  # (drop from knot, half width)
        (0.0, 0.022), (0.035, 0.024), (0.05, 0.018), (0.12, 0.028), (0.22, 0.034),
        (0.32, 0.039), (0.38, 0.041), (0.42, 0.0),
    ]
    thick = 0.007
    front, back = [], []
    for i, (drop, hw) in enumerate(rows):
        z = knot.z - drop
        sway = 0.035 * (drop / 0.42) ** 1.5
        x = knot.x + sway
        y = knot.y - 0.015 * (drop / 0.42)
        hit, _ = surface_hit(bvh, Vector((x, nodes["chest"][0].y, z)), (0, -1, 0))
        if hit is not None:
            y = min(y, hit.y - 0.012)
        tip = hw == 0.0
        if i <= 1:
            hw, y = hw * 1.0, y - 0.006
        pts = [(x, y, z)] if tip else [(x - hw, y, z), (x + hw, y, z)]
        front.append([Vector(p) for p in pts])
        back.append([Vector((p[0], p[1] + thick, p[2])) for p in pts])
    me = bpy.data.meshes.new("ZombieTie")
    bm = bmesh.new()
    fv = [[bm.verts.new(p) for p in r] for r in front]
    bv = [[bm.verts.new(p) for p in r] for r in back]
    for layer, flip in ((fv, False), (bv, True)):
        for r0, r1 in zip(layer, layer[1:]):
            vs = r0 + list(reversed(r1)) if len(r1) == 2 else r0 + r1
            if flip:
                vs = list(reversed(vs))
            bm.faces.new(vs)
    for side in (0, -1):
        for i in range(len(rows) - 1):
            a, b = fv[i][side], fv[i + 1][side if len(fv[i + 1]) == 2 else 0]
            c, d = bv[i + 1][side if len(bv[i + 1]) == 2 else 0], bv[i][side]
            if b == a or c == d:
                continue
            bm.faces.new((a, d, c, b) if side == 0 else (a, b, c, d))
    bm.faces.new((fv[0][0], fv[0][1], bv[0][1], bv[0][0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new("ZombieTie", me)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    return obj


def build_face(bvh, nodes, mats):
    hm = nodes["head_m"][0]
    parts = []
    eye_z = hm.z + 0.022
    for sx, side in ((1, "L"), (-1, "R")):
        p, n = surface_hit(bvh, Vector((0.0, hm.y, eye_z)), (0.33 * sx, -1.0, 0.0))
        parts.append(add_ellipsoid(f"ZombieEyeSocket.{side}", p - n * 0.006, (0.024, 0.012, 0.017), mats["ZombieMouth"]))
        parts.append(add_ellipsoid(f"ZombieEye.{side}", p + n * 0.001, (0.0135, 0.009, 0.0115), mats["ZombieEye"], 10, 6))
        ep, en = surface_hit(bvh, Vector((0.0, hm.y + 0.01, hm.z)), (sx, 0.05, 0.0))
        parts.append(add_ellipsoid(f"ZombieEar.{side}", ep + en * 0.004, (0.012, 0.022, 0.03), mats["ZombieSkin"], 8, 6))
    thumbs = []
    for sx, side in ((1, "L"), (-1, "R")):
        hd = nodes[f"hd.{side}"][0]
        base = hd + Vector((-0.006 * sx, -0.03, 0.03))
        thumbs.append((add_cone(f"ZombieThumb.{side}", base, base + Vector((-0.008 * sx, -0.022, -0.05)), 0.014, mats["ZombieSkin"]), f"Hand.{side}"))
    p, n = surface_hit(bvh, Vector((0.0, hm.y, hm.z - 0.004)), (0, -1.0, -0.05))
    parts.append(add_cone("ZombieNose", p - n * 0.006, p + n * 0.024 + Vector((0, 0, -0.012)), 0.014, mats["ZombieSkin"]))
    p, n = surface_hit(bvh, Vector((0.0, hm.y, hm.z - 0.05)), (0, -1.0, -0.15))
    parts.append(add_ellipsoid("ZombieMouth", p - n * 0.004, (0.026, 0.012, 0.016), mats["ZombieMouth"], 10, 6))
    return [(o, "Head") for o in parts] + thumbs


# ---------------------------------------------------------------- armature

BONES = [  # name, head node, tail node, parent
    ("Hips", "hip_c", "waist", None),
    ("Spine", "waist", "chest", "Hips"),
    ("Chest", "chest", "neck0", "Spine"),
    ("Neck", "neck0", "neck1", "Chest"),
    ("Head", "neck1", "head_t", "Neck"),
]
SIDE_BONES = [
    ("UpperArm", "sh", "el", "Chest"),
    ("LowerArm", "el", "wr", "UpperArm"),
    ("Hand", "wr", "ft", "LowerArm"),
    ("UpperLeg", "hp", "kn", "Hips"),
    ("LowerLeg", "kn", "an", "UpperLeg"),
    ("Foot", "an", "toe", "LowerLeg"),
]


def build_armature(nodes):
    data = bpy.data.armatures.new("ZombieRig")
    arm = bpy.data.objects.new("ZombieRig", data)
    bpy.context.collection.objects.link(arm)
    select_only(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    specs = list(BONES)
    for side in ("L", "R"):
        for n, h, t, p in SIDE_BONES:
            specs.append((f"{n}.{side}", f"{h}.{side}", f"{t}.{side}", p if p in ("Chest", "Hips") else f"{p}.{side}"))
    for name, h, t, parent in specs:
        eb = data.edit_bones.new(name)
        eb.head = nodes[h][0]
        eb.tail = nodes[t][0]
        eb.align_roll(Vector((0, 0, 1)) if name.startswith("Foot") else Vector((0, -1, 0)))
        if parent:
            eb.parent = data.edit_bones[parent]
            eb.use_connect = (eb.parent.tail - eb.head).length < 1e-4
    hip = data.edit_bones["Hips"]
    hip.head = hip.head + Vector((0, 0, -0.04))
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    return arm


def skin_to_armature(body, accessories, arm, nodes, segs):
    select_only(body, arm, active=arm)
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    groups = {g.index: g.name for g in body.vertex_groups}
    unweighted = [v.index for v in body.data.vertices if sum(g.weight for g in v.groups if g.group in groups) < 0.05]
    method = "automatic (bone heat)"
    if unweighted:
        method = f"automatic, {len(unweighted)} verts patched by nearest bone"
        for vi in unweighted:
            _, s, _, _ = nearest_seg(body.data.vertices[vi].co, nodes, segs)
            g = body.vertex_groups.get(s[2]) or body.vertex_groups.new(name=s[2])
            g.add([vi], 1.0, "REPLACE")
    for obj, bone in accessories:
        g = obj.vertex_groups.new(name=bone)
        g.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")
    select_only(body, *[o for o, _ in accessories], active=body)
    bpy.ops.object.join()
    return method


# ---------------------------------------------------------------- animation

AXES = {"X": Vector((1, 0, 0)), "Y": Vector((0, 1, 0)), "Z": Vector((0, 0, 1))}
LR = ("L", "R")


def key_pose(arm, frame, pose, keyed):
    for pb in arm.pose.bones:
        spec = pose.get(pb.name, {})
        r = Quaternion()
        for axis, ang in spec.get("rot", []):
            r = Quaternion(AXES[axis], ang) @ r
        m = pb.bone.matrix_local.to_3x3()
        q = (m.inverted() @ r.to_matrix() @ m).to_quaternion()
        prev = keyed.get(pb.name)
        if prev is not None and prev.dot(q) < 0:
            q.negate()
        keyed[pb.name] = q
        pb.rotation_quaternion = q
        pb.keyframe_insert("rotation_quaternion", frame=frame, group=pb.name)
        if pb.name == "Hips":
            pb.location = m.inverted() @ Vector(spec.get("loc", (0, 0, 0)))
            pb.keyframe_insert("location", frame=frame, group=pb.name)


def legs_flat(pose, side, thigh, knee, extra_rot=()):
    pose[f"UpperLeg.{side}"] = {"rot": [("X", thigh), *extra_rot]}
    pose[f"LowerLeg.{side}"] = {"rot": [("X", knee)]}
    pose[f"Foot.{side}"] = {"rot": [("X", -(thigh + knee) * 0.85)]}


def idle_pose(p):
    s = math.sin(p)
    pose = {
        "Hips": {"rot": [("Y", 0.03 * s)], "loc": (0.015 * s, 0, 0)},
        "Spine": {"rot": [("X", 0.03 * math.sin(2 * p))]},
        "Chest": {"rot": [("Y", -0.03 * s), ("X", 0.02 * math.sin(2 * p + 0.4))]},
        "Neck": {"rot": [("X", 0.03 * math.sin(p + 0.8))]},
        "Head": {"rot": [("Y", 0.12 + 0.06 * math.sin(p + 1.0)), ("X", 0.05 * math.sin(2 * p))]},
    }
    for side, sx in (("L", 1), ("R", -1)):
        ph = p + (0.0 if side == "L" else 1.7)
        pose[f"UpperArm.{side}"] = {"rot": [("X", -0.06 + 0.06 * math.sin(ph + 0.5)), ("Y", -0.06 * sx)]}
        pose[f"LowerArm.{side}"] = {"rot": [("X", -0.12 + 0.05 * math.sin(ph + 1.1))]}
        pose[f"Hand.{side}"] = {"rot": [("X", 0.08 * math.sin(ph + 1.6))]}
        legs_flat(pose, side, -0.05 + 0.02 * s * sx, 0.12 + 0.02 * s * sx)
    return pose


def walk_pose(p):
    s, c = math.sin(p), math.cos(p)
    pose = {
        "Hips": {"rot": [("Y", 0.07 * s), ("Z", 0.08 * s)], "loc": (0.02 * s, 0, 0)},
        "Spine": {"rot": [("Z", -0.06 * s), ("X", 0.03 * math.sin(2 * p))]},
        "Chest": {"rot": [("Y", -0.05 * s)]},
        "Neck": {"rot": [("X", 0.05 * math.sin(2 * p + 0.5))]},
        "Head": {"rot": [("Y", 0.1 + 0.13 * math.sin(p + 0.6)), ("X", 0.06 * math.sin(2 * p + 1.0))]},
    }
    legs_flat(pose, "L", -0.38 * s, 0.12 + 0.5 * max(0.0, c))
    legs_flat(pose, "R", 0.28 * s - 0.04, 0.14 + 0.32 * max(0.0, -c), extra_rot=[("Z", 0.12)])
    pose["UpperArm.L"] = {"rot": [("X", -0.18 - 0.16 * s), ("Y", -0.1)]}
    pose["UpperArm.R"] = {"rot": [("X", -0.32 + 0.12 * math.sin(p + 0.4)), ("Y", 0.08)]}
    pose["LowerArm.L"] = {"rot": [("X", -0.2 - 0.1 * math.sin(2 * p + 0.8))]}
    pose["LowerArm.R"] = {"rot": [("X", -0.28 - 0.08 * math.sin(2 * p))]}
    pose["Hand.L"] = {"rot": [("X", 0.1 * math.sin(2 * p + 1.4))]}
    pose["Hand.R"] = {"rot": [("X", 0.1 * math.sin(2 * p + 0.6))]}
    return pose


def attack_poses():
    base = idle_pose(0.0)
    windup = dict(base)
    windup.update({
        "Spine": {"rot": [("X", -0.12)]},
        "Chest": {"rot": [("X", -0.1)]},
        "Head": {"rot": [("X", -0.25), ("Y", 0.06)]},
    })
    for side, sx in (("L", 1), ("R", -1)):
        windup[f"UpperArm.{side}"] = {"rot": [("X", -1.4), ("Z", 0.15 * sx)]}
        windup[f"LowerArm.{side}"] = {"rot": [("X", -0.3)]}
        windup[f"Hand.{side}"] = {"rot": [("X", -0.25)]}
    lunge = dict(windup)
    lunge.update({
        "Hips": {"loc": (0, -0.14, 0)},
        "Spine": {"rot": [("X", 0.25)]},
        "Chest": {"rot": [("X", 0.12)]},
        "Head": {"rot": [("X", 0.1)]},
    })
    legs_flat(lunge, "L", -0.4, 0.45)
    legs_flat(lunge, "R", 0.22, 0.25)
    for side, sx in (("L", 1), ("R", -1)):
        lunge[f"UpperArm.{side}"] = {"rot": [("X", -1.15), ("Z", -0.28 * sx)]}
        lunge[f"LowerArm.{side}"] = {"rot": [("X", -0.15)]}
    swipe = dict(lunge)
    swipe.update({"Spine": {"rot": [("X", 0.32)]}, "Chest": {"rot": [("X", 0.15)]}})
    for side, sx in (("L", 1), ("R", -1)):
        swipe[f"UpperArm.{side}"] = {"rot": [("X", -0.55), ("Z", -0.35 * sx)]}
        swipe[f"LowerArm.{side}"] = {"rot": [("X", -0.45)]}
    return [(0, base), (8, windup), (14, lunge), (20, swipe), (30, base)]


def death_poses():
    base = idle_pose(0.0)
    jerk = dict(base)
    jerk.update({
        "Hips": {"loc": (0, 0.04, 0)},
        "Spine": {"rot": [("X", -0.18)]},
        "Chest": {"rot": [("X", -0.1)]},
        "Head": {"rot": [("X", -0.4), ("Y", 0.2)]},
    })
    for side, sx in (("L", 1), ("R", -1)):
        jerk[f"UpperArm.{side}"] = {"rot": [("X", -0.35), ("Y", -0.3 * sx)]}
    buckle = dict(base)
    buckle.update({
        "Hips": {"rot": [("X", 0.25)], "loc": (0, -0.05, -0.3)},
        "Spine": {"rot": [("X", 0.2)]},
        "Head": {"rot": [("X", 0.35), ("Y", 0.25)]},
    })
    legs_flat(buckle, "L", -1.0, 1.55)
    legs_flat(buckle, "R", -0.85, 1.45)
    fall = dict(buckle)
    fall.update({
        "Hips": {"rot": [("X", 0.95)], "loc": (0, -0.35, -0.5)},
        "Spine": {"rot": [("X", 0.1)]},
        "Head": {"rot": [("X", -0.2), ("Z", 0.4)]},
    })
    legs_flat(fall, "L", -0.5, 1.1)
    legs_flat(fall, "R", -0.4, 1.0)
    for side, sx in (("L", 1), ("R", -1)):
        fall[f"UpperArm.{side}"] = {"rot": [("X", -1.0), ("Y", -0.25 * sx)]}
        fall[f"LowerArm.{side}"] = {"rot": [("X", -0.3)]}
    prone = {
        "Hips": {"rot": [("X", 1.5)], "loc": (0, -0.6, -0.75)},
        "Spine": {"rot": [("X", -0.25)]},
        "Chest": {"rot": [("X", -0.15)]},
        "Neck": {"rot": [("X", -0.2)]},
        "Head": {"rot": [("X", -0.2), ("Z", 1.0)]},
    }
    for side, sx in (("L", 1), ("R", -1)):
        prone[f"UpperArm.{side}"] = {"rot": [("X", 0.15), ("Y", -0.45 * sx)]}
        prone[f"LowerArm.{side}"] = {"rot": [("X", -0.35)]}
        prone[f"Foot.{side}"] = {"rot": [("X", 0.7)]}
    prone["UpperLeg.L"] = {"rot": [("X", -0.05), ("Y", -0.12)]}
    prone["UpperLeg.R"] = {"rot": [("X", 0.0), ("Y", 0.1)]}
    prone["LowerLeg.L"] = {"rot": [("X", 0.35)]}
    prone["LowerLeg.R"] = {"rot": [("X", 0.2)]}
    return [(0, base), (12, jerk), (22, buckle), (34, fall), (48, prone)]


def min_z(body):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(dg)
    me = ev.to_mesh()
    z = min((body.matrix_world @ v.co).z for v in me.vertices)
    ev.to_mesh_clear()
    return z


def ground_lock(arm, body, keys, mode):
    """Shift Hips so the lowest vertex touches (mode='touch') or never sinks below (mode='above') the floor."""
    scene = bpy.context.scene
    for frame, pose, keyed in keys:
        scene.frame_set(frame)
        z = min_z(body)
        if mode == "above" and z >= 0.0:
            continue
        hips = dict(pose.get("Hips", {}))
        loc = Vector(hips.get("loc", (0, 0, 0)))
        loc.z -= z
        hips["loc"] = tuple(loc)
        pose = dict(pose)
        pose["Hips"] = hips
        key_pose(arm, frame, pose, keyed)


def make_action(arm, body, name, keys, lock):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    keyed = {}
    stamped = []
    for frame, pose in keys:
        key_pose(arm, frame, pose, keyed)
        stamped.append((frame, pose, dict(keyed)))
    if lock:
        ground_lock(arm, body, [(f, p, dict(k)) for f, p, k in stamped], "touch")
    else:
        ground_lock(arm, body, [(f, p, dict(k)) for f, p, k in stamped[1:-1]], "above")
        ground_lock(arm, body, [stamped[-1]], "touch")
    act.use_frame_range = True
    act.frame_start = keys[0][0]
    act.frame_end = keys[-1][0]
    track = arm.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, int(keys[0][0]), act)
    track.mute = True
    arm.animation_data.action = None
    return act


def build_actions(arm, body):
    loop = lambda fn, frames, step: [(f, fn(2 * math.pi * f / frames)) for f in range(0, frames + 1, step)]
    make_action(arm, body, "Idle", loop(idle_pose, 72, 6), lock=True)
    make_action(arm, body, "Walk", loop(walk_pose, 48, 3), lock=True)
    make_action(arm, body, "Attack", attack_poses(), lock=True)
    make_action(arm, body, "Death", death_poses(), lock=False)
    for pb in arm.pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()


# ---------------------------------------------------------------- export / preview

def export_glb(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    want = {
        "filepath": path,
        "export_format": "GLB",
        "use_selection": False,
        "export_yup": True,
        "export_apply": True,
        "export_animations": True,
        "export_animation_mode": "ACTIONS",
        "export_force_sampling": True,
        "export_frame_range": False,
        "export_skins": True,
        "export_morph": False,
        "export_cameras": False,
        "export_lights": False,
        "export_image_format": "JPEG",
        "export_jpeg_quality": 82,
        "export_materials": "EXPORT",
        "export_texcoords": True,
        "export_normals": True,
        "export_def_bones": False,
        "export_anim_single_armature": True,
    }
    bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in props})


def render_preview(path, arm, body):
    scene = bpy.context.scene
    ad = arm.animation_data
    ad.action = bpy.data.actions["Walk"]
    for t in ad.nla_tracks:
        t.mute = True
    scene.frame_set(9)

    floor_me = bpy.data.meshes.new("PreviewFloor")
    floor_me.from_pydata([(-4, -4, 0), (4, -4, 0), (4, 4, 0), (-4, 4, 0)], [], [(0, 1, 2, 3)])
    floor = bpy.data.objects.new("PreviewFloor", floor_me)
    floor.data.materials.append(make_material("PreviewFloorMat", 0x2B2B2E, 0.7))
    scene.collection.objects.link(floor)

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 55
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (1.55, -2.75, 1.3)
    target = Vector((0.0, -0.12, 0.9))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    def light(name, kind, loc, energy, color, size=1.0):
        ld = bpy.data.lights.new(name, kind)
        ld.energy = energy
        ld.color = color
        if kind == "AREA":
            ld.size = size
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = (Vector((0, 0, 1.0)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)

    light("Key", "AREA", (2.0, -2.2, 2.8), 320, (0.92, 0.95, 1.0), 1.5)
    light("Fill", "AREA", (-2.4, -1.6, 1.4), 70, (0.7, 0.78, 0.9), 2.0)
    light("Rim", "AREA", (-0.6, 2.2, 2.2), 260, (1.0, 0.25, 0.2), 1.0)

    world = bpy.data.worlds.new("PreviewWorld")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.012, 0.012, 0.015, 1)
    scene.world = world

    scene.render.resolution_x = 720
    scene.render.resolution_y = 960
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = path
    engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES"):
        if eng not in engines:
            continue
        scene.render.engine = eng
        if eng == "CYCLES":
            scene.cycles.samples = 48
            scene.cycles.device = "CPU"
        try:
            bpy.ops.render.render(write_still=True)
            return eng
        except RuntimeError as err:
            print(f"[zombie] render with {eng} failed: {err}")
    return None


# ---------------------------------------------------------------- main

def main():
    out, preview = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    tmpdir = tempfile.mkdtemp(prefix="deadshift-zombie-")

    nodes, segs = build_nodes()
    body = build_body(nodes, segs)
    normalize(body, nodes)

    mats = {
        "ZombieSkin": make_material("ZombieSkin", 0x8E998A, 0.78, skin_texture(tmpdir)),
        "ZombieShirt": make_material("ZombieShirt", 0xCFCABB, 0.92, shirt_texture(tmpdir)),
        "ZombieTrousers": make_material("ZombieTrousers", 0x2A2B2E, 0.9),
        "ZombieShoes": make_material("ZombieShoes", 0x141414, 0.55),
        "ZombieHair": make_material("ZombieHair", 0x1E1B18, 0.85),
        "ZombieWound": make_material("ZombieWound", 0x3A201C, 0.7),
    }
    assign_body_materials(body, nodes, segs, mats)
    mats["ZombieMouth"] = make_material("ZombieMouth", 0x220807, 0.6)
    mats["ZombieTie"] = make_material("ZombieTie", 0x1C1D21, 0.55)
    mats["ZombieEye"] = make_material("ZombieEye", 0xFF3A22, 0.3, emissive=0xFF2A10, strength=2.5)

    bm = bmesh.new()
    bm.from_mesh(body.data)
    bvh = BVHTree.FromBMesh(bm)
    tie = build_tie(bvh, nodes, mats["ZombieTie"])
    face = build_face(bvh, nodes, mats)
    bm.free()

    arm = build_armature(nodes)
    method = skin_to_armature(body, [(tie, "Chest")] + face, arm, nodes, segs)
    build_actions(arm, body)
    scene.frame_set(0)
    export_glb(out)

    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    print("[zombie] ---------------------------------------------")
    print(f"[zombie] blender {bpy.app.version_string}")
    print(f"[zombie] weights: {method}")
    print(f"[zombie] triangles: {tris}  vertices: {len(body.data.vertices)}")
    print(f"[zombie] bones: {len(arm.data.bones)}")
    print(f"[zombie] actions: {', '.join(a.name for a in bpy.data.actions)}")
    print(f"[zombie] glb: {out}  {os.path.getsize(out) / 1024:.0f} KB")
    if preview:
        eng = render_preview(preview, arm, body)
        print(f"[zombie] preview: {preview if eng else 'FAILED'}  engine={eng}")


main()

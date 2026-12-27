"""Procedural office-worker zombie for Deadshift.

Run headless from the repo root:

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python tools/blender/build_zombie.py -- \
        [--out public/models/zombie-blender.glb] [--preview tools/blender/zombie-preview.png]

Pipeline
- Body: skin-modifier skeleton graph, subdivided, with cloth displacement on shirt/trousers.
- Head: separate dense mesh sculpted with analytic features (sunken sockets, brow ridge, hollow
  cheeks, rotted nose, gaping mouth, jaw), plus teeth and emissive eyes.
- Clothing: open torn collar, untucked shredded shirt tails, loose tie, lanyard with ID card.
- Textures: per-vertex region masks drive a procedural Cycles shader that is baked into
  base colour, roughness and tangent-space normal maps on a Smart-UV atlas.

Conventions
- Blender space: Z up, the character faces -Y, its left side is +X, origin between the feet.
- The glTF exporter converts to Y up, so in three.js the model faces +Z with feet at y = 0.
- Materials: ZombieBody (baked atlas), ZombieEye (emissive red; the game finds it by "eye"),
  ZombieTeeth, ZombieTie, ZombieLanyard, ZombieIdCard.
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
TARGET_HEIGHT = 1.8
FPS = 30
SUBSURF_LEVELS = 2
ATLAS = 2048
NORMAL_SIZE = 1024
ROUGH_SIZE = 512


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
    "hip_c": ((0.0, 0.0, 0.95), 0.165),
    "waist": ((0.0, -0.025, 1.12), 0.152),
    "chest": ((0.0, -0.09, 1.30), 0.185),
    "uchest": ((0.0, -0.165, 1.41), 0.18),
    "neck0": ((0.0, -0.215, 1.49), 0.062),
    "neck1": ((0.0, -0.26, 1.55), 0.058),
    "head_m": ((0.0, -0.3, 1.64), 0.05),
    "head_t": ((0.0, -0.31, 1.76), 0.04),
}
SIDE = {
    "tr": ((0.12, -0.2, 1.455), 0.075),
    "sh": ((0.228, -0.175, 1.405), 0.072),
    "ua": ((0.25, -0.19, 1.27), 0.058),
    "el": ((0.27, -0.2, 1.13), 0.046),
    "fa": ((0.283, -0.22, 1.01), 0.045),
    "wr": ((0.293, -0.24, 0.87), 0.033),
    "hd": ((0.298, -0.252, 0.8), 0.045),
    "ft": ((0.3, -0.258, 0.74), 0.03),
    "hp": ((0.098, 0.0, 0.90), 0.092),
    "th": ((0.108, -0.035, 0.71), 0.085),
    "kn": ((0.115, -0.07, 0.51), 0.062),
    "cf": ((0.12, -0.04, 0.36), 0.064),
    "an": ((0.125, 0.0, 0.10), 0.045),
    "toe": ((0.13, -0.16, 0.04), 0.045),
}

CENTER_SEGS = [
    ("hip_c", "waist", "Hips", "pelvis"),
    ("waist", "chest", "Spine", "torso"),
    ("chest", "uchest", "Chest", "torso"),
    ("uchest", "neck0", "Neck", "neck"),
    ("neck0", "neck1", "Neck", "neck"),
    ("neck1", "head_m", "Head", "head"),
]
SIDE_SEGS = [
    ("uchest", "tr", "Chest", "torso"),
    ("tr", "sh", "Chest", "torso"),
    ("sh", "ua", "UpperArm", "upperarm"),
    ("ua", "el", "UpperArm", "upperarm"),
    ("el", "fa", "LowerArm", "forearm"),
    ("fa", "wr", "LowerArm", "forearm"),
    ("wr", "hd", "Hand", "hand"),
    ("hd", "ft", "Hand", "hand"),
    ("hip_c", "hp", "Hips", "pelvis"),
    ("hp", "th", "UpperLeg", "leg"),
    ("th", "kn", "UpperLeg", "leg"),
    ("kn", "cf", "LowerLeg", "leg"),
    ("cf", "an", "LowerLeg", "leg"),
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
            segs.append((a2, f"{b}.{side}", bone if bone in ("Hips", "Chest") else f"{bone}.{side}", part))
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


def lin(h):
    return (*[srgb_to_linear(c) for c in hex_rgb(h)], 1.0)


def hash01(v):
    x = math.sin(v.x * 127.1 + v.y * 311.7 + v.z * 74.7) * 43758.5453
    return x - math.floor(x)


def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def select_only(*objs, active=None):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


def new_object(name, bm, mat=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def solidify(obj, thickness):
    mod = obj.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = thickness
    mod.offset = 0.0
    select_only(obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def shade_smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


# Region masks, stored as two per-vertex colour attributes and consumed by the bake shader.
#   MaskA: R shirt, G trousers, B leather (shoes/belt)
#   MaskB: R hair,  G blood,    B dark (wound cores, sockets, mouth)
def write_masks(obj, masks):
    for name, idx in (("MaskA", 0), ("MaskB", 1)):
        attr = obj.data.color_attributes.get(name) or obj.data.color_attributes.new(name, "FLOAT_COLOR", "POINT")
        for i, m in enumerate(masks):
            vals = m[idx]
            attr.data[i].color = (vals[0], vals[1], vals[2], 1.0)


def const_masks(obj, a=(0, 0, 0), b=(0, 0, 0)):
    write_masks(obj, [(a, b)] * len(obj.data.vertices))


def mark_group(obj, name):
    g = obj.vertex_groups.new(name=name)
    g.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")


def make_material(name, hex_color, roughness, image=None, emissive=None, strength=0.0, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = lin(hex_color)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if image is not None:
        tex = m.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        m.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if emissive is not None:
        bsdf.inputs["Emission Color"].default_value = lin(emissive)
        bsdf.inputs["Emission Strength"].default_value = strength
    return m


def save_image(img, tmpdir):
    path = os.path.join(tmpdir, f"{img.name}.png")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    return path


# ---------------------------------------------------------------- body

def build_body(nodes, segs):
    names = list(nodes)
    used = {n for s in segs for n in s[:2]}
    names = [n for n in names if n in used]
    me = bpy.data.meshes.new("ZombieBody")
    me.from_pydata([tuple(nodes[n][0]) for n in names], [(names.index(a), names.index(b)) for a, b, _, _ in segs], [])
    obj = bpy.data.objects.new("ZombieBody", me)
    bpy.context.collection.objects.link(obj)
    skin = obj.modifiers.new("Skin", "SKIN")
    skin.branch_smoothing = 0.45
    skin.use_smooth_shade = True
    for i, n in enumerate(names):
        sv = me.skin_vertices[0].data[i]
        sv.radius = (nodes[n][1], nodes[n][1])
        sv.use_root = n == "hip_c"
    select_only(obj)
    bpy.ops.object.modifier_apply(modifier=skin.name)

    # Flatten torso front-to-back, hands across the palm; give the chest and buttocks some mass.
    flat = {"pelvis": (1.0, 0.74), "torso": (1.0, 0.7), "hand": (0.55, 1.0), "neck": (0.95, 1.0)}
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
    shade_smooth(obj)
    return obj


def tear_points(bvh, nodes):
    pts = []
    for origin, d, r in (
        ("chest", (0.55, -1.0, 0.1), 0.06),
        ("chest", (-0.4, -1.0, -0.35), 0.05),
        ("waist", (0.7, -1.0, -0.2), 0.055),
        ("uchest", (-0.9, -0.4, 0.2), 0.045),
        ("chest", (0.3, 1.0, 0.2), 0.07),
        ("waist", (-0.6, 1.0, 0.1), 0.05),
    ):
        hit = bvh.ray_cast(nodes[origin][0], Vector(d).normalized())
        if hit[0] is not None:
            pts.append((hit[0], r))
    return pts


def body_masks(obj, nodes, segs):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bvh = BVHTree.FromBMesh(bm)
    bm.free()
    tears = tear_points(bvh, nodes)
    wounds = [
        (nodes["fa.R"][0] + Vector((0.0, -0.03, 0.02)), 0.045),
        (nodes["neck0"][0] + Vector((-0.055, -0.01, -0.015)), 0.04),
        (nodes["th.L"][0] + Vector((0.03, -0.07, -0.05)), 0.04),
    ]
    hem = 0.9
    neck = nodes["neck0"][0]
    waist, uchest = nodes["waist"][0], nodes["uchest"][0]
    masks, push = [], []
    for v in obj.data.vertices:
        c = v.co
        _, (a, b, bone, part), t, _ = nearest_seg(c, nodes, segs)
        h = hash01(c)
        hem_z = hem + 0.02 * math.sin(c.x * 55 + 1.3) + 0.015 * math.sin(c.y * 47 + c.x * 13) - (0.03 if c.y < -0.02 else 0.0)
        shirt = trousers = leather = hair = blood = dark = 0.0
        if part in ("pelvis", "torso", "neck"):
            if c.z > hem_z:
                shirt = 1.0
            elif c.z > hem_z - 0.04:
                leather = 1.0
            else:
                trousers = 1.0
            # Open collar: a V of skin under the throat.
            if c.z > neck.z - 0.16 and c.y < neck.y + 0.03 and abs(c.x) < 0.03 + max(0.0, c.z - (neck.z - 0.16)) * 0.75:
                shirt = 0.0
            if part == "neck" and c.z > neck.z - 0.02:
                shirt = 0.0
            if shirt and c.y < -0.05:
                ctr = 0.012 + 0.018 * math.sin(c.z * 21)
                w = max(0.0, 1 - abs(c.x - ctr) / 0.085)
                blood = max(blood, 0.85 * w * smooth(waist.z - 0.12, uchest.z, c.z))
        elif part == "upperarm":
            shirt = 1.0
        elif part == "forearm":
            limit = 0.55 if a.endswith(".L") else 0.12
            shirt = 1.0 if (a.startswith("el") and t < limit + 0.2 * (h - 0.5)) else 0.0
            if a.endswith(".R"):
                blood = 0.35
        elif part == "leg":
            trousers = 1.0
            if (c - nodes["kn.L"][0]).length < 0.09 or (c - nodes["kn.R"][0]).length < 0.07:
                blood = max(blood, 0.45)
        elif part == "foot":
            leather = 1.0
        elif part == "hand":
            blood = 0.62
        for tp, r in tears:
            d = (c - tp).length
            if d < r and shirt:
                shirt = 0.0
                dark = max(dark, smooth(r * 0.75, r * 0.2, d))
                blood = max(blood, 0.9)
            elif d < r * 1.6 and shirt:
                blood = max(blood, 0.85 * smooth(r * 1.6, r, d))
        for wp, r in wounds:
            d = (c - wp).length
            if d < r * 1.7:
                if d < r:
                    shirt = trousers = 0.0
                dark = max(dark, smooth(r * 0.9, r * 0.25, d))
                blood = max(blood, smooth(r * 1.7, r * 0.6, d))
        masks.append(((shirt, trousers, leather), (hair, blood, dark)))
        fold = 0.5 + 0.5 * math.sin(c.x * 41 + c.z * 9) * math.sin(c.z * 23 + c.y * 31)
        if shirt:
            push.append(0.008 + 0.007 * fold)
        elif trousers:
            push.append(0.006 + 0.005 * (0.5 + 0.5 * math.sin(c.z * 34 + c.x * 19)))
        elif leather:
            push.append(0.009)
        else:
            push.append(0.0)
    normals = [v.normal.copy() for v in obj.data.vertices]
    for v, n, d in zip(obj.data.vertices, normals, push):
        v.co += n * d
    write_masks(obj, masks)
    return tears


# ---------------------------------------------------------------- head

HEAD_A, HEAD_F, HEAD_H = 0.078, 0.1, 0.12  # half width, half depth, half height


def head_features(px, pf, pz, fwd):
    """Signed surface offset (m) plus hair/blood/dark masks for a head point in head space."""
    front = smooth(0.05, 0.45, fwd)
    side = smooth(-0.35, 0.35, fwd)

    def g(cx, cz, rx, rz):
        return math.exp(-((px - cx) / rx) ** 2 - ((pz - cz) / rz) ** 2)

    d = 0.0
    socket = 0.0
    for sx in (1, -1):
        s = g(sx * 0.031, 0.014, 0.019, 0.015) * front
        socket = max(socket, s)
        d -= 0.019 * s
        d += 0.0065 * g(sx * 0.031, 0.04, 0.025, 0.009) * front
        d += 0.0075 * g(sx * 0.051, -0.01, 0.015, 0.012) * front
        d -= 0.012 * g(sx * 0.044, -0.043, 0.016, 0.021) * front
        d -= 0.006 * g(sx * 0.066, 0.035, 0.012, 0.022) * side
        d += 0.013 * g(sx * HEAD_A, 0.0, 0.01, 0.024) * math.exp(-(pf / 0.022) ** 2)
    d += 0.016 * g(0, -0.002, 0.0085, 0.019) * front
    d += 0.005 * g(0, 0.022, 0.007, 0.012) * front
    nostril = g(0, -0.021, 0.009, 0.005) * front
    d -= 0.006 * nostril
    mouth = g(0, -0.053, 0.022, 0.011) * front
    d -= 0.022 * mouth
    d += 0.006 * g(0, -0.093, 0.02, 0.012) * front
    d -= 0.003 * g(0, 0.045, 0.012, 0.006) * front

    zn = pz / HEAD_H
    hairline = 0.55 - 0.8 * max(0.0, -fwd) + 0.05 * math.sin(px * 160)
    hair = 0.75 if (zn > hairline and abs(px) < HEAD_A * 0.97) else 0.0
    blood = min(1.0, 1.1 * g(0, -0.07, 0.032, 0.045) * front + 0.6 * g(0.03, 0.06, 0.02, 0.02) * front)
    dark = max(smooth(0.35, 0.75, socket), smooth(0.3, 0.7, mouth), smooth(0.4, 0.8, nostril))
    return d, hair, blood, dark


def build_head(nodes):
    c = nodes["head_m"][0]
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=44, radius=1.0)
    masks = []
    for v in bm.verts:
        u = v.co.normalized()
        # Superellipsoid cranium: flatter crown and sides, squarer jaw than an egg.
        box = (abs(u.x) ** 2.6 + abs(u.y) ** 2.6 + abs(u.z) ** 2.6) ** (-1 / 2.6)
        u = u * (1 + (box - 1) * 0.8)
        fwd, x, z = -u.y, u.x, u.z
        j = smooth(-0.15, -0.85, z)
        px = x * HEAD_A * (1 - 0.24 * j)
        pf = fwd * HEAD_F * (1.07 if fwd < 0 else 1.0)
        pf = pf * (1 - 0.15 * j) + 0.016 * j * max(fwd, 0.0)
        if fwd < 0:
            pf *= 1 - 0.3 * j
        if fwd > 0:
            pf *= 1 - 0.07 * smooth(0.3, 0.9, z)
        pz = z * HEAD_H - 0.012 * j
        n = Vector((px / HEAD_A ** 2, -pf / HEAD_F ** 2, pz / HEAD_H ** 2)).normalized()
        d, hair, blood, dark = head_features(px, pf, pz, fwd)
        v.co = c + Vector((px, -pf, pz)) + n * d
        masks.append(((0, 0, 0), (hair, blood, dark)))
    obj = new_object("ZombieHead", bm)
    shade_smooth(obj)
    write_masks(obj, masks)
    mark_group(obj, "mk_Head")
    mark_group(obj, "Head")
    return obj


def build_fingers(nodes):
    objs = []
    for side, sx in (("L", 1), ("R", -1)):
        hd = nodes[f"hd.{side}"][0]
        bm = bmesh.new()
        for i, (dy, length, r) in enumerate(((-0.022, 0.07, 0.0085), (-0.007, 0.078, 0.0088), (0.008, 0.074, 0.0084), (0.021, 0.062, 0.0075))):
            base = hd + Vector((0.0, dy, -0.03))
            mid = base + Vector((-0.004 * sx, -0.012, -length * 0.55))
            tip = mid + Vector((-0.012 * sx, -0.02, -length * 0.38))
            for a, b, ra, rb in ((base, mid, r, r * 0.85), (mid, tip, r * 0.85, r * 0.45)):
                axis = b - a
                ret = bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=ra, radius2=rb, depth=axis.length)
                rot = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix().to_4x4()
                bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ rot, verts=ret["verts"])
                ret = bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=ra * 1.02)
                bmesh.ops.translate(bm, vec=a, verts=ret["verts"])
        thumb_base = hd + Vector((-0.012 * sx, -0.03, 0.01))
        for a, b, ra, rb in ((thumb_base, thumb_base + Vector((-0.006 * sx, -0.018, -0.035)), 0.011, 0.009),
                             (thumb_base + Vector((-0.006 * sx, -0.018, -0.035)), thumb_base + Vector((-0.014 * sx, -0.028, -0.058)), 0.009, 0.005)):
            axis = b - a
            ret = bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=ra, radius2=rb, depth=axis.length)
            rot = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix().to_4x4()
            bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ rot, verts=ret["verts"])
        obj = new_object(f"ZombieFingers.{side}", bm)
        shade_smooth(obj)
        const_masks(obj, b=(0, 0.7, 0))
        mark_group(obj, f"Hand.{side}")
        objs.append(obj)
    return objs


# ---------------------------------------------------------------- clothing

def build_collar(bvh, nodes):
    n0, n1 = nodes["neck0"][0], nodes["uchest"][0]
    axis = (nodes["neck1"][0] - n0).normalized()
    centre = n0 - axis * 0.025
    side = Vector((1, 0, 0))
    fwd = side.cross(axis).normalized()  # points roughly -Y
    bm = bmesh.new()
    rows = []
    count = 22
    for k in range(count + 1):
        a = math.radians(35) + (math.radians(290) * k / count)  # gap at the front (angle 0 = forward)
        d = (fwd * math.cos(a) + side * math.sin(a)).normalized()
        hit = bvh.ray_cast(centre, d)
        reach = min((hit[0] - centre).length, 0.075) if hit[0] is not None else 0.07
        p = centre + d * reach
        flare = 0.006 + 0.006 * abs(math.cos(a))
        rag = 0.005 * math.sin(k * 2.7)
        lo = p + d * 0.004 - axis * 0.01
        hi = p + d * (0.004 + flare) + axis * (0.028 + rag)
        rows.append((bm.verts.new(lo), bm.verts.new(hi)))
    for (a0, b0), (a1, b1) in zip(rows, rows[1:]):
        bm.faces.new((a0, a1, b1, b0))
    obj = new_object("ZombieCollar", bm)
    solidify(obj, 0.004)
    shade_smooth(obj)
    const_masks(obj, a=(1, 0, 0), b=(0, 0.35, 0))
    return obj


def build_shirt_tails(bvh, nodes):
    objs = []
    hip = nodes["hip_c"][0]
    for i, (ang, width, length) in enumerate(((-0.55, 0.09, 0.15), (0.35, 0.1, 0.12), (1.9, 0.08, 0.1), (3.4, 0.11, 0.14), (-2.4, 0.07, 0.11))):
        d = Vector((math.sin(ang), -math.cos(ang), 0.0))
        top_z = 0.95
        origin = Vector((hip.x, hip.y, top_z + 0.02))
        hit = bvh.ray_cast(origin, d)
        if hit[0] is None:
            continue
        p, n = hit[0], Vector((d.x, d.y, 0)).normalized()
        tan = Vector((0, 0, 1)).cross(n).normalized()
        bm = bmesh.new()
        cols = 6
        top, bot = [], []
        for k in range(cols + 1):
            u = k / cols - 0.5
            off = tan * (u * width)
            top.append(bm.verts.new(p + off + n * 0.013 + Vector((0, 0, 0.02))))
            jag = length * (0.55 + 0.45 * abs(math.sin(k * 2.3 + i * 1.7)))
            bot.append(bm.verts.new(p + off + n * (0.02 + 0.03 * jag) - Vector((0, 0, jag))))
        for k in range(cols):
            bm.faces.new((top[k], top[k + 1], bot[k + 1], bot[k]))
        obj = new_object(f"ZombieShirtTail.{i}", bm)
        solidify(obj, 0.004)
        shade_smooth(obj)
        const_masks(obj, a=(1, 0, 0), b=(0, 0.5 if i in (0, 1) else 0.2, 0))
        objs.append(obj)
    return objs


def build_tie(bvh, nodes, mat):
    uc = nodes["uchest"][0]
    knot, _ = bvh.ray_cast(uc, Vector((0, -1.0, 0.25)).normalized())[:2]
    knot = knot + Vector((0.014, -0.012, -0.075))
    rows = [(0.0, 0.02), (0.03, 0.023), (0.045, 0.016), (0.12, 0.027), (0.22, 0.033),
            (0.32, 0.038), (0.38, 0.04), (0.42, 0.0)]
    thick = 0.007
    front, back = [], []
    for drop, hw in rows:
        z = knot.z - drop
        sway = 0.045 * (drop / 0.42) ** 1.5
        x = knot.x + sway
        y = knot.y - 0.015 * (drop / 0.42)
        hit = bvh.ray_cast(Vector((x, nodes["chest"][0].y, z)), Vector((0, -1, 0)))[0]
        if hit is not None:
            y = min(y, hit.y - 0.013)
        pts = [(x, y, z)] if hw == 0.0 else [(x - hw, y, z), (x + hw, y, z)]
        front.append([Vector(p) for p in pts])
        back.append([Vector((p[0], p[1] + thick, p[2])) for p in pts])
    bm = bmesh.new()
    fv = [[bm.verts.new(p) for p in r] for r in front]
    bv = [[bm.verts.new(p) for p in r] for r in back]
    for layer, flip in ((fv, False), (bv, True)):
        for r0, r1 in zip(layer, layer[1:]):
            vs = r0 + list(reversed(r1)) if len(r1) == 2 else r0 + r1
            bm.faces.new(list(reversed(vs)) if flip else vs)
    for side in (0, -1):
        for i in range(len(rows) - 1):
            a, b = fv[i][side], fv[i + 1][side if len(fv[i + 1]) == 2 else 0]
            c, d = bv[i + 1][side if len(bv[i + 1]) == 2 else 0], bv[i][side]
            bm.faces.new((a, d, c, b) if side == 0 else (a, b, c, d))
    bm.faces.new((fv[0][0], fv[0][1], bv[0][1], bv[0][0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_object("ZombieTie", bm, mat)


def ribbon(name, pts, normals, width, mat):
    bm = bmesh.new()
    rows = []
    for i, (p, n) in enumerate(zip(pts, normals)):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        s = t.cross(n).normalized() * (width / 2)
        rows.append((bm.verts.new(p - s), bm.verts.new(p + s)))
    for (a0, b0), (a1, b1) in zip(rows, rows[1:]):
        bm.faces.new((a0, b0, b1, a1))
    obj = new_object(name, bm, mat)
    solidify(obj, 0.002)
    return obj


def build_lanyard(bvh, nodes, mat_strap, mat_card):
    neck, uc, chest = nodes["neck0"][0], nodes["uchest"][0], nodes["chest"][0]
    card_x, card_z = 0.075, chest.z + 0.0
    objs = []
    for sx in (1, -1):
        pts, nrm = [], []
        for k in range(9):
            a = math.pi - (math.pi - 0.75) * k / 8
            z = neck.z - 0.035 - 0.025 * k / 8
            o = Vector((0.0, neck.y + (uc.y - neck.y) * (k / 8) * 0.3, z))
            d = Vector((sx * math.sin(a), -math.cos(a), 0.0))
            hit, n = bvh.ray_cast(o, d)[:2]
            if hit is None:
                continue
            if (hit - o).length > 0.075:
                hit, n = o + d * 0.075, d
            pts.append(hit + n * 0.006)
            nrm.append(n)
        start = pts[-1]
        for k in range(1, 9):
            u = k / 8
            x = start.x + (card_x + sx * 0.012 - start.x) * u
            z = start.z + (card_z + 0.02 - start.z) * u
            hit, n = bvh.ray_cast(Vector((x, chest.y + 0.05, z)), Vector((0, -1, 0)))[:2]
            if hit is None:
                continue
            pts.append(hit + n * 0.016)
            nrm.append(n)
        objs.append(ribbon(f"ZombieLanyard.{sx}", pts, nrm, 0.012, mat_strap))
    hit, n = bvh.ray_cast(Vector((card_x, chest.y + 0.05, card_z - 0.03)), Vector((0, -1, 0)))[:2]
    centre = hit + n * 0.02 + Vector((0, 0, -0.025))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.056, 0.003, 0.085), verts=bm.verts)
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            loop[uv].uv = (co.x / 0.056 + 0.5, co.z / 0.085 + 0.5)
    tilt = Matrix.Rotation(0.18, 4, "Y") @ Matrix.Rotation(-0.12, 4, "X")
    bmesh.ops.transform(bm, matrix=Matrix.Translation(centre) @ tilt, verts=bm.verts)
    objs.append(new_object("ZombieIdCard", bm, mat_card))
    return objs


def id_card_image(tmpdir):
    w, h = 192, 288
    img = np.ones((h, w, 3)) * np.array(hex_rgb(0xE8E4D8))
    img[h - 64:, :] = hex_rgb(0x1E4E8C)
    img[h - 190:h - 82, 22:110] = hex_rgb(0x8A8F88)
    img[h - 160:h - 100, 46:86] = hex_rgb(0x5A6152)
    for row in (60, 82, 104):
        img[row:row + 9, 22:22 + (150 if row != 104 else 90)] = hex_rgb(0x2A2A2A)
    img[24:40, 22:170] = (np.arange(148)[None, :, None] % 6 < 3) * 0.15 + 0.1
    rng = np.random.default_rng(5)
    yy, xx = np.mgrid[0:h, 0:w]
    for _ in range(5):
        cx, cy, r = rng.random() * w, rng.random() * h * 0.7, rng.uniform(8, 26)
        blot = np.clip(1 - np.hypot(xx - cx, yy - cy) / r, 0, 1) ** 0.5
        img = img * (1 - blot[..., None] * 0.85) + np.array(hex_rgb(0x4A0C08)) * blot[..., None] * 0.85
    rgba = np.concatenate([np.clip(img, 0, 1), np.ones((h, w, 1))], axis=2)[::-1].astype(np.float32)
    im = bpy.data.images.new("ZombieIdCardTex", w, h, alpha=False)
    im.pixels.foreach_set(rgba.ravel())
    save_image(im, tmpdir)
    return im


def build_face_parts(head, nodes, mats):
    bm = bmesh.new()
    bm.from_mesh(head.data)
    bvh = BVHTree.FromBMesh(bm)
    bm.free()
    c = nodes["head_m"][0]
    parts = []
    for sx, side in ((1, "L"), (-1, "R")):
        o = c + Vector((sx * 0.031, -0.02, 0.014))
        hit, n = bvh.ray_cast(o, Vector((0, -1, 0)))[:2]
        eb = bmesh.new()
        bmesh.ops.create_uvsphere(eb, u_segments=14, v_segments=10, radius=0.0115)
        bmesh.ops.translate(eb, vec=hit + n * 0.0075, verts=eb.verts)
        eye = new_object(f"ZombieEye.{side}", eb, mats["ZombieEye"])
        shade_smooth(eye)
        parts.append((eye, "Head"))
    tb = bmesh.new()
    for row, z, h in (("u", -0.0465, 0.009), ("l", -0.06, 0.008)):
        for k in range(7):
            x = -0.018 + 0.036 * k / 6
            o = c + Vector((x, -0.02, z))
            hit, n = bvh.ray_cast(o, Vector((0, -1, 0)))[:2]
            if hit is None:
                continue
            ret = bmesh.ops.create_cube(tb, size=1.0)
            tall = h * (0.7 + 0.6 * abs(math.sin(k * 2.1 + (0 if row == "u" else 1))))
            bmesh.ops.scale(tb, vec=(0.0048, 0.004, tall), verts=ret["verts"])
            tilt = Matrix.Rotation(0.25 * math.sin(k * 1.7), 4, "Y")
            pos = hit + n * 0.001 + Vector((0, 0, -tall * 0.25 if row == "u" else tall * 0.25))
            bmesh.ops.transform(tb, matrix=Matrix.Translation(pos) @ tilt, verts=ret["verts"])
    parts.append((new_object("ZombieTeeth", tb, mats["ZombieTeeth"]), "Head"))
    return parts


# ---------------------------------------------------------------- bake

class Nodes:
    def __init__(self, mat):
        self.nt = mat.node_tree
        self.nt.nodes.clear()
        self.tc = self.nt.nodes.new("ShaderNodeTexCoord").outputs["Object"]

    def new(self, kind, **kw):
        n = self.nt.nodes.new(kind)
        for k, v in kw.items():
            setattr(n, k, v)
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def feed(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.link(v, sock)
        else:
            sock.default_value = v

    def noise(self, scale, detail=6.0, rough=0.55, distortion=0.0, stretch=None):
        n = self.new("ShaderNodeTexNoise")
        vec = self.tc
        if stretch:
            m = self.new("ShaderNodeMapping")
            m.inputs["Scale"].default_value = stretch
            self.link(self.tc, m.inputs["Vector"])
            vec = m.outputs["Vector"]
        self.link(vec, n.inputs["Vector"])
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough
        n.inputs["Distortion"].default_value = distortion
        return n.outputs["Fac"]

    def voronoi(self, scale):
        n = self.new("ShaderNodeTexVoronoi")
        self.link(self.tc, n.inputs["Vector"])
        n.inputs["Scale"].default_value = scale
        return n.outputs["Distance"]

    def math(self, op, a, b=0.0, clamp=False):
        n = self.new("ShaderNodeMath", operation=op, use_clamp=clamp)
        self.feed(n.inputs[0], a)
        self.feed(n.inputs[1], b)
        return n.outputs[0]

    def ramp(self, x, lo, hi):
        n = self.new("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP", clamp=True)
        self.feed(n.inputs[0], x)
        n.inputs[1].default_value = lo
        n.inputs[2].default_value = hi
        return n.outputs[0]

    def mix(self, fac, a, b, blend="MIX"):
        n = self.new("ShaderNodeMix", data_type="RGBA", blend_type=blend)
        fs = next(s for s in n.inputs if s.name == "Factor" and s.type == "VALUE")
        sa = next(s for s in n.inputs if s.name == "A" and s.type == "RGBA")
        sb = next(s for s in n.inputs if s.name == "B" and s.type == "RGBA")
        self.feed(fs, fac)
        self.feed(sa, a)
        self.feed(sb, b)
        return next(s for s in n.outputs if s.type == "RGBA")

    def fmix(self, fac, a, b):
        n = self.new("ShaderNodeMix", data_type="FLOAT")
        fs = next(s for s in n.inputs if s.name == "Factor" and s.type == "VALUE")
        sa = next(s for s in n.inputs if s.name == "A" and s.type == "VALUE")
        sb = next(s for s in n.inputs if s.name == "B" and s.type == "VALUE")
        self.feed(fs, fac)
        self.feed(sa, a)
        self.feed(sb, b)
        return next(s for s in n.outputs if s.type == "VALUE")

    def mask(self, name):
        a = self.new("ShaderNodeAttribute", attribute_name=name)
        s = self.new("ShaderNodeSeparateColor")
        self.link(a.outputs["Color"], s.inputs["Color"])
        return s.outputs["Red"], s.outputs["Green"], s.outputs["Blue"]


def build_bake_material():
    mat = bpy.data.materials.new("ZombieBake")
    mat.use_nodes = True
    g = Nodes(mat)
    shirt_m, trousers_m, leather_m = g.mask("MaskA")
    hair_m, blood_m, dark_m = g.mask("MaskB")
    big = g.noise(3.5, 6, 0.55)
    mid = g.noise(13, 8, 0.6)
    fine = g.noise(70, 4, 0.6)
    pores = g.noise(240, 2, 0.5)
    edge = g.math("MULTIPLY", g.math("SUBTRACT", mid, 0.5), 0.7)

    shirt = g.ramp(g.math("ADD", shirt_m, edge), 0.42, 0.52)
    trousers = g.ramp(g.math("ADD", trousers_m, g.math("MULTIPLY", edge, 0.4)), 0.45, 0.55)
    leather = g.ramp(leather_m, 0.4, 0.6)
    hair = g.ramp(g.math("ADD", hair_m, g.math("MULTIPLY", g.math("SUBTRACT", fine, 0.5), 1.4)), 0.5, 0.62)
    drips = g.ramp(g.noise(6, 6, 0.6, 0.4, (4, 4, 0.5)), 0.6, 0.68)
    splat = g.math("MULTIPLY", drips, g.ramp(g.noise(1.7), 0.5, 0.58))
    blood_raw = g.math("ADD", g.math("ADD", blood_m, g.math("MULTIPLY", g.math("SUBTRACT", mid, 0.5), 0.8)),
                       g.math("MULTIPLY", g.math("SUBTRACT", big, 0.5), 0.35))
    blood_raw = g.math("ADD", blood_raw, g.math("MULTIPLY", g.math("SUBTRACT", g.noise(5, 6, 0.6, 0.0, (3, 3, 0.4)), 0.5), 0.5))
    blood = g.math("MAXIMUM", g.ramp(blood_raw, 0.47, 0.6), g.math("MULTIPLY", splat, shirt))
    dark = g.ramp(g.math("ADD", dark_m, g.math("MULTIPLY", g.math("SUBTRACT", mid, 0.5), 0.35)), 0.3, 0.7)

    skin = g.mix(g.ramp(big, 0.3, 0.75), lin(0x7E8A74), lin(0x4A5541))
    skin = g.mix(g.math("MULTIPLY", g.ramp(g.noise(2.6, 4), 0.55, 0.7), 0.8), skin, lin(0x5E4658))
    skin = g.mix(g.math("MULTIPLY", g.ramp(g.noise(8, 5), 0.62, 0.75), 0.6), skin, lin(0x6B6A3A))
    veins = g.ramp(g.math("ABSOLUTE", g.math("SUBTRACT", g.noise(7, 2, 0.4, 1.2), 0.5)), 0.018, 0.0)
    skin = g.mix(g.math("MULTIPLY", veins, 0.35), skin, lin(0x34405A))
    skin = g.mix(1.0, skin, g.math("ADD", 0.78, g.math("MULTIPLY", fine, 0.36)), "MULTIPLY")
    cloth_shirt = g.mix(g.ramp(big, 0.35, 0.8), lin(0xBDB6A2), lin(0x6E6048))
    cloth_shirt = g.mix(g.ramp(g.noise(5, 5, 0.6, 0.0, (1, 1, 0.35)), 0.5, 0.78), cloth_shirt, lin(0x7D7563))
    cloth_shirt = g.mix(1.0, cloth_shirt, g.math("ADD", 0.86, g.math("MULTIPLY", fine, 0.22)), "MULTIPLY")
    pants = g.mix(mid, lin(0x34363C), lin(0x1A1B1E))
    pants = g.mix(g.ramp(big, 0.55, 0.8), pants, lin(0x4A4234))
    gore = g.mix(g.ramp(mid, 0.35, 0.75), lin(0x7A0E0A), lin(0x2C0504))

    col = g.mix(shirt, skin, cloth_shirt)
    col = g.mix(trousers, col, pants)
    col = g.mix(leather, col, lin(0x141110))
    col = g.mix(hair, col, lin(0x15110E))
    col = g.mix(blood, col, gore)
    col = g.mix(dark, col, lin(0x0E0302))

    rough = g.fmix(shirt, 0.62, 0.9)
    rough = g.fmix(trousers, rough, 0.82)
    rough = g.fmix(leather, rough, 0.42)
    rough = g.fmix(hair, rough, 0.88)
    rough = g.fmix(blood, rough, g.math("ADD", 0.28, g.math("MULTIPLY", mid, 0.3)))
    rough = g.fmix(dark, rough, 0.3)

    skin_h = g.math("ADD", g.math("MULTIPLY", fine, 0.5), g.math("MULTIPLY", pores, 0.25))
    weave = g.noise(420, 1, 0.5, 0.0, (1, 1, 3))
    cloth_h = g.math("ADD", g.math("MULTIPLY", g.noise(9, 4, 0.5, 0.0, (1, 1, 0.4)), 0.8), g.math("MULTIPLY", weave, 0.15))
    height = g.fmix(g.math("MAXIMUM", shirt, trousers), skin_h, cloth_h)
    height = g.math("SUBTRACT", height, g.math("MULTIPLY", dark, 0.8))
    height = g.math("ADD", height, g.math("MULTIPLY", blood, g.math("MULTIPLY", mid, 0.25)))

    bump = g.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.55
    bump.inputs["Distance"].default_value = 0.004
    g.link(height, bump.inputs["Height"])
    bsdf = g.new("ShaderNodeBsdfPrincipled")
    g.link(bump.outputs["Normal"], bsdf.inputs["Normal"])
    emit = g.new("ShaderNodeEmission")
    out = g.new("ShaderNodeOutputMaterial")
    return mat, {"col": col, "rough": rough, "emit": emit, "bsdf": bsdf, "out": out, "g": g}


def uv_unwrap(obj):
    head_idx = obj.vertex_groups["mk_Head"].index
    head = [v for v in obj.data.vertices if any(gr.group == head_idx for gr in v.groups)]
    centre = sum((v.co for v in head), Vector()) / max(len(head), 1)
    saved = [(v.index, v.co.copy()) for v in head]
    for v in head:  # bigger islands for the face: more texels where players look
        v.co = centre + (v.co - centre) * 1.9
    if not obj.data.uv_layers:
        obj.data.uv_layers.new(name="UVMap")
    select_only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")
    verts = obj.data.vertices
    for i, co in saved:
        verts[i].co = co


def bake_textures(obj, tmpdir):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 4
    scene.render.bake.margin = 12
    mat, s = build_bake_material()
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    g = s["g"]

    def image(name, size, data):
        im = bpy.data.images.new(name, size, size, alpha=False)
        if data:
            im.colorspace_settings.name = "Non-Color"
        node = g.new("ShaderNodeTexImage")
        node.image = im
        g.nt.nodes.active = node
        return im

    select_only(obj)
    col_img = image("ZombieBodyColor", ATLAS, False)
    g.link(s["col"], s["emit"].inputs["Color"])
    g.link(s["emit"].outputs["Emission"], s["out"].inputs["Surface"])
    bpy.ops.object.bake(type="EMIT")
    save_image(col_img, tmpdir)

    rough_img = image("ZombieBodyRough", ROUGH_SIZE, True)
    g.link(s["rough"], s["emit"].inputs["Color"])
    bpy.ops.object.bake(type="EMIT")
    save_image(rough_img, tmpdir)

    nrm_img = image("ZombieBodyNormal", NORMAL_SIZE, True)
    g.link(s["bsdf"].outputs["BSDF"], s["out"].inputs["Surface"])
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")
    save_image(nrm_img, tmpdir)

    final = bpy.data.materials.new("ZombieBody")
    final.use_nodes = True
    nt = final.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = 0.0
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = col_img
    nt.links.new(tc.outputs["Color"], bsdf.inputs["Base Color"])
    tr = nt.nodes.new("ShaderNodeTexImage")
    tr.image = rough_img
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tr.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = nrm_img
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nm.inputs["Strength"].default_value = 1.0
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    obj.data.materials.clear()
    obj.data.materials.append(final)
    for name in ("MaskA", "MaskB"):
        obj.data.color_attributes.remove(obj.data.color_attributes[name])
    bpy.data.materials.remove(mat)
    return final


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


def auto_weight(body, arm, nodes, segs):
    select_only(body, arm, active=arm)
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    bones = {b.name for b in arm.data.bones}
    groups = {g.index: g.name for g in body.vertex_groups if g.name in bones}
    unweighted = [v.index for v in body.data.vertices if sum(g.weight for g in v.groups if g.group in groups) < 0.05]
    method = "automatic (bone heat)"
    if unweighted:
        method = f"automatic, {len(unweighted)} verts patched by nearest bone"
        for vi in unweighted:
            _, s, _, _ = nearest_seg(body.data.vertices[vi].co, nodes, segs)
            g = body.vertex_groups.get(s[2]) or body.vertex_groups.new(name=s[2])
            g.add([vi], 1.0, "REPLACE")
    return method


def transfer_weights(src, objs):
    for o in objs:
        mod = o.modifiers.new("Weights", "DATA_TRANSFER")
        mod.object = src
        mod.use_vert_data = True
        mod.data_types_verts = {"VGROUP_WEIGHTS"}
        mod.vert_mapping = "POLYINTERP_NEAREST"
        mod.layers_vgroup_select_src = "ALL"
        mod.layers_vgroup_select_dst = "NAME"
        select_only(o)
        bpy.ops.object.datalayout_transfer(modifier=mod.name)
        bpy.ops.object.modifier_apply(modifier=mod.name)


def skin_to_armature(body, accessories, arm):
    bones = {b.name for b in arm.data.bones}
    for marker in [g for g in body.vertex_groups if g.name.startswith("mk_")]:
        body.vertex_groups.remove(marker)
    for obj, bone in accessories:
        g = obj.vertex_groups.new(name=bone)
        g.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")
    select_only(body, *[o for o, _ in accessories], active=body)
    bpy.ops.object.join()
    bone_groups = {g.index for g in body.vertex_groups if g.name in bones}
    loose = [v for v in body.data.vertices if sum(g.weight for g in v.groups if g.group in bone_groups) < 0.01]
    if loose:
        names = {g.index: g.name for g in body.vertex_groups}
        raise RuntimeError(f"{len(loose)} vertices have no bone weights, e.g. {tuple(loose[0].co)} "
                           f"{[(names[g.group], round(g.weight, 3)) for g in loose[0].groups]}")


# ---------------------------------------------------------------- animation

AXES = {"X": Vector((1, 0, 0)), "Y": Vector((0, 1, 0)), "Z": Vector((0, 0, 1))}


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


# Positive X leans forward / swings a limb back; negative X lifts arms and legs forward.
HUNCH_SPINE, HUNCH_CHEST, HUNCH_HEAD = 0.16, 0.14, -0.2


def idle_pose(p):
    s = math.sin(p)
    pose = {
        "Hips": {"rot": [("Y", 0.04 * s), ("Z", 0.05)], "loc": (0.018 * s, 0, 0)},
        "Spine": {"rot": [("X", HUNCH_SPINE + 0.04 * math.sin(2 * p)), ("Z", -0.06)]},
        "Chest": {"rot": [("Y", -0.04 * s), ("X", HUNCH_CHEST + 0.03 * math.sin(2 * p + 0.4))]},
        "Neck": {"rot": [("X", -0.04 + 0.04 * math.sin(p + 0.8))]},
        "Head": {"rot": [("Y", 0.22 + 0.08 * math.sin(p + 1.0)), ("X", HUNCH_HEAD + 0.06 * math.sin(2 * p)), ("Z", 0.12)]},
    }
    for side, sx in (("L", 1), ("R", -1)):
        ph = p + (0.0 if side == "L" else 1.7)
        pose[f"UpperArm.{side}"] = {"rot": [("X", -0.22 + 0.07 * math.sin(ph + 0.5)), ("Y", -0.08 * sx)]}
        pose[f"LowerArm.{side}"] = {"rot": [("X", -0.35 + 0.06 * math.sin(ph + 1.1))]}
        pose[f"Hand.{side}"] = {"rot": [("X", -0.2 + 0.1 * math.sin(ph + 1.6))]}
        legs_flat(pose, side, -0.12 + 0.02 * s * sx, 0.24 + 0.02 * s * sx)
    return pose


def walk_pose(p):
    s, c = math.sin(p), math.cos(p)
    pose = {
        "Hips": {"rot": [("Y", 0.09 * s), ("Z", 0.1 * s)], "loc": (0.03 * s, 0, 0)},
        "Spine": {"rot": [("Z", -0.08 * s), ("X", HUNCH_SPINE + 0.05 * math.sin(2 * p))]},
        "Chest": {"rot": [("Y", -0.07 * s), ("X", HUNCH_CHEST)]},
        "Neck": {"rot": [("X", -0.03 + 0.06 * math.sin(2 * p + 0.5))]},
        "Head": {"rot": [("Y", 0.15 + 0.16 * math.sin(p + 0.6)), ("X", HUNCH_HEAD + 0.08 * math.sin(2 * p + 1.0)), ("Z", 0.14 * s)]},
    }
    # Left leg strides, right leg drags with a turned-out foot.
    legs_flat(pose, "L", -0.42 * s - 0.08, 0.2 + 0.55 * max(0.0, c))
    legs_flat(pose, "R", 0.26 * s - 0.1, 0.22 + 0.25 * max(0.0, -c), extra_rot=[("Z", 0.14)])
    pose["UpperArm.L"] = {"rot": [("X", -0.35 - 0.18 * s), ("Y", -0.12)]}
    pose["UpperArm.R"] = {"rot": [("X", -1.05 + 0.12 * math.sin(p + 0.4)), ("Z", 0.12)]}
    pose["LowerArm.L"] = {"rot": [("X", -0.3 - 0.12 * math.sin(2 * p + 0.8))]}
    pose["LowerArm.R"] = {"rot": [("X", -0.32 - 0.1 * math.sin(2 * p))]}
    pose["Hand.L"] = {"rot": [("X", 0.15 * math.sin(2 * p + 1.4))]}
    pose["Hand.R"] = {"rot": [("X", -0.2 + 0.12 * math.sin(2 * p + 0.6))]}
    return pose


def attack_poses():
    base = idle_pose(0.0)
    windup = dict(base)
    windup.update({
        "Spine": {"rot": [("X", -0.05)]},
        "Chest": {"rot": [("X", -0.06)]},
        "Head": {"rot": [("X", -0.35), ("Y", 0.06)]},
    })
    for side, sx in (("L", 1), ("R", -1)):
        windup[f"UpperArm.{side}"] = {"rot": [("X", -1.55), ("Z", 0.18 * sx)]}
        windup[f"LowerArm.{side}"] = {"rot": [("X", -0.35)]}
        windup[f"Hand.{side}"] = {"rot": [("X", -0.3)]}
    lunge = dict(windup)
    lunge.update({
        "Hips": {"loc": (0, -0.16, 0)},
        "Spine": {"rot": [("X", 0.32)]},
        "Chest": {"rot": [("X", 0.18)]},
        "Head": {"rot": [("X", -0.1)]},
    })
    legs_flat(lunge, "L", -0.45, 0.5)
    legs_flat(lunge, "R", 0.22, 0.28)
    for side, sx in (("L", 1), ("R", -1)):
        lunge[f"UpperArm.{side}"] = {"rot": [("X", -1.2), ("Z", -0.3 * sx)]}
        lunge[f"LowerArm.{side}"] = {"rot": [("X", -0.15)]}
    swipe = dict(lunge)
    swipe.update({"Spine": {"rot": [("X", 0.4)]}, "Chest": {"rot": [("X", 0.2)]}})
    for side, sx in (("L", 1), ("R", -1)):
        swipe[f"UpperArm.{side}"] = {"rot": [("X", -0.55), ("Z", -0.38 * sx)]}
        swipe[f"LowerArm.{side}"] = {"rot": [("X", -0.5)]}
    return [(0, base), (8, windup), (14, lunge), (20, swipe), (30, base)]


def death_poses():
    base = idle_pose(0.0)
    jerk = dict(base)
    jerk.update({
        "Hips": {"loc": (0, 0.04, 0)},
        "Spine": {"rot": [("X", -0.18)]},
        "Chest": {"rot": [("X", -0.1)]},
        "Head": {"rot": [("X", -0.45), ("Y", 0.2)]},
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
        "export_jpeg_quality": 84,
        "export_materials": "EXPORT",
        "export_texcoords": True,
        "export_normals": True,
        "export_tangents": False,
        "export_vertex_color": "NONE",
        "export_colors": False,
        "export_def_bones": False,
        "export_anim_single_armature": True,
    }
    bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in props})


def render_preview(path, arm):
    scene = bpy.context.scene
    ad = arm.animation_data
    ad.action = bpy.data.actions["Walk"]
    for t in ad.nla_tracks:
        t.mute = True
    scene.frame_set(36)

    floor_me = bpy.data.meshes.new("PreviewFloor")
    floor_me.from_pydata([(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], [], [(0, 1, 2, 3)])
    floor = bpy.data.objects.new("PreviewFloor", floor_me)
    floor.data.materials.append(make_material("PreviewFloorMat", 0x1A1A1C, 0.35))
    scene.collection.objects.link(floor)
    wall_me = bpy.data.meshes.new("PreviewWall")
    wall_me.from_pydata([(-6, 2.5, 0), (6, 2.5, 0), (6, 2.5, 4), (-6, 2.5, 4)], [], [(0, 1, 2, 3)])
    wall = bpy.data.objects.new("PreviewWall", wall_me)
    wall.data.materials.append(make_material("PreviewWallMat", 0x1C1F1E, 0.8))
    scene.collection.objects.link(wall)

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 70
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (1.7, -3.9, 1.15)
    target = Vector((0.0, -0.15, 0.92))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    def light(name, kind, loc, energy, color, size=1.0, aim=(0, 0, 1.0)):
        ld = bpy.data.lights.new(name, kind)
        ld.energy = energy
        ld.color = color
        if kind == "AREA":
            ld.size = size
        if kind == "SPOT":
            ld.spot_size = math.radians(40)
            ld.spot_blend = 0.6
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)

    light("Key", "SPOT", (1.6, -2.4, 3.0), 520, (0.75, 0.85, 1.0), aim=(0, -0.2, 1.3))
    light("Fill", "AREA", (-2.4, -2.0, 1.2), 30, (0.45, 0.55, 0.6), 2.0)
    light("Rim", "AREA", (-0.9, 1.6, 2.2), 380, (1.0, 0.12, 0.08), 0.8, aim=(0, -0.2, 1.2))
    light("Rim2", "AREA", (1.1, 1.4, 1.8), 70, (0.45, 0.7, 0.75), 0.8, aim=(0, -0.2, 1.2))
    light("Exit", "POINT", (0.4, 2.3, 2.6), 60, (1.0, 0.1, 0.05))

    world = bpy.data.worlds.new("PreviewWorld")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.004, 0.005, 0.006, 1)
    scene.world = world

    scene.render.resolution_x = 900
    scene.render.resolution_y = 1200
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = path
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Punchy"
    except TypeError:
        pass
    for eng in ("CYCLES", "BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        try:
            scene.render.engine = eng
        except TypeError:
            continue
        if eng == "CYCLES":
            scene.cycles.samples = 96
            scene.cycles.use_denoising = True
            scene.cycles.device = "CPU"
        try:
            bpy.ops.render.render(write_still=True)
            return eng
        except RuntimeError as err:
            print(f"[zombie] render with {eng} failed: {err}")
    return None


# ---------------------------------------------------------------- main

def normalize(objs, nodes):
    zs = [v.co.z for o in objs for v in o.data.vertices]
    lo, hi = min(zs), max(zs)
    s = TARGET_HEIGHT / (hi - lo)
    m = Matrix.Translation((0, 0, -lo * s)) @ Matrix.Scale(s, 4)
    for o in objs:
        o.data.transform(m)
    for k, (p, r) in list(nodes.items()):
        nodes[k] = (m @ p, r * s)


def mesh_bvh(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bvh = BVHTree.FromBMesh(bm)
    bm.free()
    return bvh


def main():
    out, preview = parse_args()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    tmpdir = tempfile.mkdtemp(prefix="deadshift-zombie-")

    nodes, segs = build_nodes()
    body = build_body(nodes, segs)
    body_masks(body, nodes, segs)
    head = build_head(nodes)
    fingers = build_fingers(nodes)
    normalize([body, head, *fingers], nodes)

    bvh = mesh_bvh(body)
    collar = build_collar(bvh, nodes)
    tails = build_shirt_tails(bvh, nodes)
    arm = build_armature(nodes)
    method = auto_weight(body, arm, nodes, segs)
    transfer_weights(body, [collar, *tails])
    select_only(body, head, *fingers, collar, *tails, active=body)
    bpy.ops.object.join()

    mats = {
        "ZombieEye": make_material("ZombieEye", 0xFF3A22, 0.25, emissive=0xFF2A10, strength=6.0),
        "ZombieTeeth": make_material("ZombieTeeth", 0x9A8A62, 0.45),
        "ZombieTie": make_material("ZombieTie", 0x2A1416, 0.6),
        "ZombieLanyard": make_material("ZombieLanyard", 0x1B3C78, 0.7),
        "ZombieIdCard": make_material("ZombieIdCard", 0xFFFFFF, 0.35, image=id_card_image(tmpdir)),
    }
    head_obj = bpy.data.objects.new("HeadProbe", bpy.data.meshes.new("HeadProbe"))
    bm = bmesh.new()
    bm.from_mesh(body.data)
    hidx = body.vertex_groups["mk_Head"].index
    deform = bm.verts.layers.deform.verify()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if hidx not in v[deform].keys()], context="VERTS")
    bm.to_mesh(head_obj.data)
    bm.free()
    face = build_face_parts(head_obj, nodes, mats)
    bpy.data.objects.remove(head_obj)

    uv_unwrap(body)
    bake_textures(body, tmpdir)

    bvh = mesh_bvh(body)
    tie = build_tie(bvh, nodes, mats["ZombieTie"])
    lanyard = build_lanyard(bvh, nodes, mats["ZombieLanyard"], mats["ZombieIdCard"])

    rigid = [(tie, "Chest")] + [(o, "Chest") for o in lanyard] + face
    skin_to_armature(body, rigid, arm)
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
        eng = render_preview(preview, arm)
        print(f"[zombie] preview: {preview if eng else 'FAILED'}  engine={eng}")


main()

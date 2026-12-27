"""Convert the "Thin Zombie" asset (Rosswet Mobile, CC-BY 3.0) into public/models/zombie-pro.glb.

Source: https://opengameart.org/content/thin-zombie-awake-zombie-asset
(download new_thin_zom.zip and unzip it; it contains new_thin_zombie.blend + new_thin_zombie.png)

Usage (from office-party-game/):
    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        -P tools/blender/convert_zombie_pro.py -- --src /path/to/new_thin_zombie.blend \
        [--out public/models/zombie-pro.glb] [--preview tools/blender/zombie-pro-preview.png]

What it does: rebuilds the legacy material as PBR with a regraded skin texture (grey-green rot,
kept blood, baked sparkle highlights flattened), adds emissive red eyes skinned to the head bone,
scales to 1.8 m with feet on the floor, keeps the useful hand-made clips under game-facing names,
and exports a GLB with sampled (IK-baked) animation.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TARGET_HEIGHT = 1.8

CLIPS = {
    "idle": "Idle",
    "walk": "Walk",
    "walk2": "Shamble",
    "run": "Run",
    "attack1_r": "Attack",
    "attack2": "Attack2",
    "dead1": "Death",
    "dead2": "Death2",
    "hurt": "Hurt",
}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    opts = {
        "--src": None,
        "--out": os.path.join(REPO, "public", "models", "zombie-pro.glb"),
        "--preview": os.path.join(REPO, "tools", "blender", "zombie-pro-preview.png"),
    }
    for i in range(0, len(argv) - 1, 2):
        opts[argv[i]] = argv[i + 1]
    if not opts["--src"]:
        sys.exit("convert_zombie_pro: pass --src /path/to/new_thin_zombie.blend")
    preview = None if opts["--preview"] == "none" else os.path.abspath(opts["--preview"])
    return os.path.abspath(opts["--src"]), os.path.abspath(opts["--out"]), preview


def regrade_skin(src_path):
    img = bpy.data.images.load(src_path)
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
    rgb = px[..., :3]
    lum = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    blood = np.clip((rgb[..., 0] - np.maximum(rgb[..., 1], rgb[..., 2])) * 5.0, 0.0, 1.0)[..., None]

    # Flatten the baked specular crosses / sheen: compress bright, low-saturation texels.
    sat = (rgb.max(-1) - rgb.min(-1))[..., None]
    bright = np.clip((lum[..., None] - 0.34) * 3.0, 0.0, 1.0) * np.clip(1.0 - sat * 6.0, 0.0, 1.0)
    lum_c = np.where(lum > 0.34, 0.34 + (lum - 0.34) * 0.25, lum)[..., None]

    rot = lum_c * np.array([0.86, 0.98, 0.80], dtype=np.float32) * 1.08
    skin = rgb * (1 - 0.6) + rot * 0.6
    skin = skin * (1 - bright) + rot * bright
    gore = rgb * np.array([1.18, 0.72, 0.70], dtype=np.float32)
    out = skin * (1 - blood) + gore * blood

    # White canvas outside the UV islands would bleed into seams when mip-mapped.
    background = (lum > 0.93)[..., None]
    out = np.where(background, np.array([0.07, 0.075, 0.065], dtype=np.float32), out)

    px[..., :3] = np.clip(out, 0.0, 1.0)
    px[..., 3] = 1.0
    graded = bpy.data.images.new("ZombieProSkin", w, h, alpha=False)
    graded.pixels.foreach_set(px.ravel())
    graded.file_format = "JPEG"
    graded.pack()
    return graded


def skin_material(image):
    m = bpy.data.materials.new("ZombieProSkin")
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.68
    bsdf.inputs["Metallic"].default_value = 0.0
    return m


def eye_material():
    m = bpy.data.materials.new("ZombieProEye")
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.6, 0.04, 0.02, 1)
    bsdf.inputs["Emission Color"].default_value = (1.0, 0.09, 0.03, 1)
    bsdf.inputs["Emission Strength"].default_value = 6.0
    bsdf.inputs["Roughness"].default_value = 0.25
    return m


def head_frame(mesh_obj):
    """Front-of-face extents from the vertices bound to the head bone (rest pose, mesh-local)."""
    gi = mesh_obj.vertex_groups["head"].index
    pts = [v.co for v in mesh_obj.data.vertices if any(g.group == gi and g.weight > 0.5 for g in v.groups)]
    xs, ys, zs = [p.x for p in pts], [p.y for p in pts], [p.z for p in pts]
    return min(xs), max(xs), min(ys), max(ys), min(zs), max(zs)


def add_eyes(mesh_obj, mat):
    x0, x1, y0, y1, z0, z1 = head_frame(mesh_obj)
    width, height = x1 - x0, z1 - z0
    cx = (x0 + x1) / 2
    z = z0 + height * EYE_HEIGHT
    r = width * 0.07
    me = mesh_obj.data
    me.materials.append(mat)
    slot = len(me.materials) - 1
    bm = bmesh.new()
    bm.from_mesh(me)
    deform = bm.verts.layers.deform.verify()
    head_idx = mesh_obj.vertex_groups["head"].index
    for side in (-1, 1):
        x = cx + side * width * EYE_SPREAD
        front = min((v.co.y for v in bm.verts if abs(v.co.x - x) < r * 1.5 and abs(v.co.z - z) < r * 1.5), default=y0)
        res = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=r)
        for v in res["verts"]:
            v.co = Vector((v.co.x + x, v.co.y * 0.6 + front + r * 0.35, v.co.z * 0.8 + z))
            v[deform].clear()
            v[deform][head_idx] = 1.0
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = slot
            f.smooth = True
    bm.to_mesh(me)
    bm.free()


EYE_HEIGHT = 0.58
EYE_SPREAD = 0.17


def prune_actions(arm):
    for a in list(bpy.data.actions):
        if a.name in CLIPS:
            a.name = CLIPS[a.name]
            a.use_fake_user = True
        else:
            bpy.data.actions.remove(a)
    arm.animation_data.action = bpy.data.actions["Idle"]


def normalize(arm, mesh_obj):
    arm.data.pose_position = "REST"
    bpy.context.view_layer.update()
    pts = [mesh_obj.matrix_world @ v.co for v in mesh_obj.data.vertices]
    lo = min(p.z for p in pts)
    hi = max(p.z for p in pts)
    hips = arm.matrix_world @ arm.data.bones["hips"].head_local
    s = TARGET_HEIGHT / (hi - lo)
    arm.scale = [c * s for c in arm.scale]
    arm.location = (
        (arm.location.x - hips.x) * s,
        (arm.location.y - hips.y) * s,
        (arm.location.z - lo) * s,
    )
    arm.data.pose_position = "POSE"
    bpy.context.view_layer.update()
    return s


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
        "export_jpeg_quality": 86,
        "export_materials": "EXPORT",
        "export_texcoords": True,
        "export_normals": True,
        "export_tangents": False,
        "export_vertex_color": "NONE",
        "export_colors": False,
        "export_def_bones": False,
        "export_anim_single_armature": True,
        "export_optimize_animation_size": True,
    }
    bpy.ops.export_scene.gltf(**{k: v for k, v in want.items() if k in props})


def render_preview(path, arm, clip="Attack", frame=14):
    scene = bpy.context.scene
    arm.animation_data.action = bpy.data.actions[clip]
    try:
        arm.animation_data.action_slot = arm.animation_data.action_suitable_slots[0]
    except (AttributeError, IndexError):
        pass
    scene.frame_set(frame)

    def flat(name, rgb, rough):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*rgb, 1)
        b.inputs["Roughness"].default_value = rough
        return m

    def quad(name, verts, mat):
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], [(0, 1, 2, 3)])
        me.materials.append(mat)
        o = bpy.data.objects.new(name, me)
        scene.collection.objects.link(o)

    quad("PreviewFloor", [(-6, -6, 0), (6, -6, 0), (6, 6, 0), (-6, 6, 0)], flat("Floor", (0.012, 0.012, 0.014), 0.3))
    quad("PreviewWall", [(-6, 2.2, 0), (6, 2.2, 0), (6, 2.2, 4), (-6, 2.2, 4)], flat("Wall", (0.014, 0.016, 0.016), 0.8))

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 60
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (1.9, -4.1, 1.35)
    target = Vector((0.0, -0.2, 0.95))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    def light(name, kind, loc, energy, color, size=1.0, aim=(0, 0, 1.0)):
        ld = bpy.data.lights.new(name, kind)
        ld.energy = energy
        ld.color = color
        if kind == "AREA":
            ld.size = size
        if kind == "SPOT":
            ld.spot_size = math.radians(42)
            ld.spot_blend = 0.7
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lo)

    light("Key", "SPOT", (1.8, -2.6, 3.1), 900, (0.55, 0.7, 1.0), aim=(0, -0.2, 1.2))
    light("Fill", "AREA", (-2.6, -2.2, 1.3), 25, (0.35, 0.45, 0.7), 2.0)
    light("Rim", "AREA", (-1.0, 1.5, 2.2), 420, (1.0, 0.1, 0.06), 0.8, aim=(0, -0.2, 1.2))
    light("Rim2", "AREA", (1.2, 1.4, 1.8), 120, (0.3, 0.45, 1.0), 0.8, aim=(0, -0.2, 1.2))
    light("Exit", "POINT", (0.3, 2.0, 2.7), 80, (1.0, 0.08, 0.04))

    world = bpy.data.worlds.new("PreviewWorld")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.003, 0.004, 0.006, 1)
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
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.cycles.device = "CPU"
    bpy.ops.render.render(write_still=True)


def main():
    src, out, preview = parse_args()
    bpy.ops.wm.open_mainfile(filepath=src)
    scene = bpy.context.scene
    for o in list(bpy.data.objects):
        if o.type not in {"ARMATURE", "MESH"}:
            bpy.data.objects.remove(o)
    arm = bpy.data.objects["Armature"]
    body = bpy.data.objects["new_thin_zombie"]
    body.name = "ZombiePro"
    arm.name = "ZombieProRig"

    skin_png = os.path.join(os.path.dirname(src), "new_thin_zombie.png")
    body.data.materials.clear()
    body.data.materials.append(skin_material(regrade_skin(skin_png)))
    for p in body.data.polygons:
        p.material_index = 0
    add_eyes(body, eye_material())

    prune_actions(arm)
    s = normalize(arm, body)
    scene.frame_set(0)
    export_glb(out)

    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    print("[zombie-pro] ---------------------------------------------")
    print(f"[zombie-pro] blender {bpy.app.version_string}  scale {s:.4f}")
    print(f"[zombie-pro] triangles: {tris}  bones: {len(arm.data.bones)}")
    print(f"[zombie-pro] actions: {', '.join(a.name for a in bpy.data.actions)}")
    print(f"[zombie-pro] glb: {out}  {os.path.getsize(out) / 1024:.0f} KB")
    if preview:
        render_preview(preview, arm)
        print(f"[zombie-pro] preview: {preview}")


main()

"""
Blender furniture sprite baker.

Models simple top-down furniture in real geometry, renders an orthographic
top-down sprite per piece on a transparent background, and writes PNGs into
public/tex/furn/. The 2D game draws these instead of flat canvas shapes so
furniture reads as real 3D objects lit from above.

Run:  blender --background --python tools/blender-furniture.py -- <outdir>
"""
import bpy
import math
import os
import sys

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "public/tex/furn"
os.makedirs(OUT, exist_ok=True)

RES = 512


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_render(scene):
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = RES
    scene.render.resolution_y = RES
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    # AgX rolls off highlights and mutes colour; the photo's furniture is flat
    # and bright, so Standard keeps the painted white/cream reading.
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError:
        pass
    scene.view_settings.exposure = 0


def mat(name, color, rough=0.85):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1)
        bsdf.inputs["Roughness"].default_value = rough
    return m


def light_and_cam(scene, cam_size):
    # Painted-white furniture, but not blown out: enough ambient to read the
    # base colour, enough key/fill ratio that sides and seams still fall into
    # shade so the forms read instead of going flat white.
    world = bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (1, 1, 1, 1)
        bg.inputs[1].default_value = 0.30

    # Soft overhead key so tops read bright and sides fall into shade.
    key = bpy.data.lights.new("key", "AREA")
    key.energy = 900
    key.size = 5
    ko = bpy.data.objects.new("key", key)
    ko.location = (2, -2, 8)
    ko.rotation_euler = (math.radians(20), math.radians(15), 0)
    scene.collection.objects.link(ko)

    fill = bpy.data.lights.new("fill", "AREA")
    fill.energy = 180
    fill.size = 8
    fo = bpy.data.objects.new("fill", fill)
    fo.location = (-4, 3, 6)
    scene.collection.objects.link(fo)

    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = cam_size
    cam = bpy.data.objects.new("cam", cam_data)
    # Enough tilt to see the front/side faces so the forms read as 3D furniture
    # instead of flat top-down rectangles.
    cam.location = (0, -cam_size * 0.5, cam_size * 1.25)
    cam.rotation_euler = (math.radians(26), 0, 0)
    scene.collection.objects.link(cam)
    scene.camera = cam


def box(name, loc, scale, m):
    bpy.ops.mesh.primitive_cube_add(location=loc, scale=scale)
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(m)
    return o


def shade(o, amt):
    """Bevel-free soft shading: nudge normals via a slight subsurf."""
    mod = o.modifiers.new("sub", "SUBSURF")
    mod.levels = 1
    mod.render_levels = 2


# ---------------------------------------------------------------------------
# furniture builders — each returns the objects to keep in the scene
# ---------------------------------------------------------------------------
def build_sofa():
    frame = mat("sofa_frame", (0.74, 0.70, 0.63))
    cushion = mat("sofa_cushion", (0.86, 0.83, 0.77))
    box("base", (0, 0, 0.16), (0.9, 0.42, 0.16), frame)
    box("back", (0, -0.34, 0.42), (0.9, 0.10, 0.30), frame)
    box("armL", (-0.82, 0, 0.34), (0.10, 0.42, 0.22), frame)
    box("armR", (0.82, 0, 0.34), (0.10, 0.42, 0.22), frame)
    for i, x in enumerate((-0.44, 0, 0.44)):
        box(f"seat{i}", (x, 0.02, 0.36), (0.40, 0.36, 0.09), cushion)
        box(f"backc{i}", (x, -0.30, 0.52), (0.40, 0.09, 0.20), cushion)


def build_bed():
    frame = mat("bed_frame", (0.66, 0.60, 0.52))
    sheet = mat("sheet", (0.88, 0.86, 0.83))
    blanket = mat("blanket", (0.56, 0.60, 0.54))
    pillow = mat("pillow", (0.93, 0.92, 0.89))
    box("frame", (0, 0, 0.14), (0.62, 0.95, 0.14), frame)
    box("mattress", (0, 0.05, 0.32), (0.56, 0.86, 0.10), sheet)
    box("blanket", (0, 0.30, 0.40), (0.56, 0.50, 0.06), blanket)
    box("pillowL", (-0.26, -0.62, 0.42), (0.22, 0.16, 0.06), pillow)
    box("pillowR", (0.26, -0.62, 0.42), (0.22, 0.16, 0.06), pillow)
    box("headboard", (0, -0.92, 0.5), (0.62, 0.06, 0.34), frame)


def build_table():
    wood = mat("table_wood", (0.66, 0.52, 0.38))
    box("top", (0, 0, 0.42), (0.7, 0.45, 0.05), wood)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f"leg{sx}{sy}", (sx * 0.6, sy * 0.36, 0.2), (0.05, 0.05, 0.2), wood)


def build_stool():
    wood = mat("stool_wood", (0.70, 0.56, 0.42))
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.3, depth=0.08, location=(0, 0, 0.42))
    o = bpy.context.active_object
    o.data.materials.append(wood)
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.06, depth=0.4, location=(0, 0, 0.2))
    leg = bpy.context.active_object
    leg.data.materials.append(wood)


def build_wardrobe():
    wood = mat("wardrobe", (0.86, 0.83, 0.78))
    box("body", (0, 0, 0.6), (0.55, 0.24, 0.6), wood)
    box("doorL", (-0.27, 0.25, 0.6), (0.26, 0.02, 0.55), mat("wd", (0.90, 0.87, 0.82)))
    box("doorR", (0.27, 0.25, 0.6), (0.26, 0.02, 0.55), mat("wd", (0.90, 0.87, 0.82)))


def build_chair():
    wood = mat("chair", (0.74, 0.66, 0.56))
    box("seat", (0, 0, 0.3), (0.26, 0.26, 0.04), wood)
    box("back", (0, -0.24, 0.55), (0.26, 0.03, 0.26), wood)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(f"leg{sx}{sy}", (sx * 0.22, sy * 0.22, 0.15), (0.03, 0.03, 0.15), wood)


BUILDERS = {
    "sofa": (build_sofa, 2.4),
    "bed": (build_bed, 2.4),
    "table": (build_table, 2.0),
    "stool": (build_stool, 1.2),
    "chair": (build_chair, 1.2),
    "wardrobe": (build_wardrobe, 1.8),
}


def bake_all():
    for name, (build, cam_size) in BUILDERS.items():
        reset()
        scene = bpy.context.scene
        setup_render(scene)
        build()
        light_and_cam(scene, cam_size)
        scene.render.filepath = os.path.join(OUT, f"{name}.png")
        bpy.ops.render.render(write_still=True)
        print("wrote", scene.render.filepath)


bake_all()
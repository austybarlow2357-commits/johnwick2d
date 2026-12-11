"""
Blender house-texture baker.

Renders two things the 2D game cannot draw itself:

1. A soft contact-shadow sprite (radial, warm-dark) used under every prop so
   furniture sits ON the floor instead of floating over it.
2. A baked ambient-occlusion detail tile — real geometry AO — stamped over the
   floor plates so corners, walls and furniture feet darken the way a real
   room does.

Run:  blender --background --python tools/blender-bake.py -- <outdir>
"""
import bpy
import math
import sys
import os

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "public/tex"
os.makedirs(OUT, exist_ok=True)

SIZE = 512


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ---------------------------------------------------------------------------
# 1. contact shadow sprite
# ---------------------------------------------------------------------------
def bake_contact_shadow():
    reset_scene()
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = SIZE
    scene.render.resolution_y = SIZE
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # A disc that fades to nothing — the soft pool every prop casts.
    bpy.ops.mesh.primitive_circle_add(vertices=64, radius=1.0, fill_type="NGON")
    disc = bpy.context.active_object

    # Gradient material: opaque centre, transparent rim.
    mat = bpy.data.materials.new("shadow")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    mix = nt.nodes.new("ShaderNodeMixShader")
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    emit = nt.nodes.new("ShaderNodeEmission")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    grad = nt.nodes.new("ShaderNodeTexGradient")
    mapping = nt.nodes.new("ShaderNodeMapping")
    texco = nt.nodes.new("ShaderNodeTexCoord")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (1, 1, 1, 1)
    ramp.color_ramp.elements[1].position = 1.0
    ramp.color_ramp.elements[1].color = (0, 0, 0, 1)
    nt.links.new(texco.outputs["Generated"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], grad.inputs["Vector"])
    nt.links.new(grad.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], emit.inputs["Strength"])
    nt.links.new(ramp.outputs["Color"], mix.inputs["Fac"])
    nt.links.new(transp.outputs["BSDF"], mix.inputs[1])
    nt.links.new(emit.outputs["Emission"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    disc.data.materials.append(mat)

    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 2.2
    cam = bpy.data.objects.new("cam", cam_data)
    cam.location = (0, 0, 5)
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.filepath = os.path.join(OUT, "shadow.png")
    bpy.ops.render.render(write_still=True)
    print("wrote", scene.render.filepath)


# ---------------------------------------------------------------------------
# 2. AO detail tile — a grid of soft boxes, real AO baked
# ---------------------------------------------------------------------------
def bake_ao_tile():
    reset_scene()
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = SIZE
    scene.render.resolution_y = SIZE
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # A few low blocks — their contact darkening is the AO pattern.
    for (x, y, s) in [(-0.5, -0.5, 0.5), (0.5, -0.4, 0.4), (-0.4, 0.5, 0.45), (0.55, 0.55, 0.35)]:
        bpy.ops.mesh.primitive_cube_add(location=(x, y, s * 0.5), scale=(s, s, s * 0.5))

    mat = bpy.data.materials.new("ao")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    # Ambient occlusion node drives the emission: dark in creases, light open.
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.inputs["Distance"].default_value = 0.6
    inv = nt.nodes.new("ShaderNodeInvert")
    nt.links.new(ao.outputs["Color"], inv.inputs["Color"])
    nt.links.new(inv.outputs["Color"], emit.inputs["Strength"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    for obj in scene.objects:
        if obj.type == "MESH":
            obj.data.materials.append(mat)

    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = 2.4
    cam = bpy.data.objects.new("cam", cam_data)
    cam.location = (0, 0, 6)
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.filepath = os.path.join(OUT, "ao.png")
    bpy.ops.render.render(write_still=True)
    print("wrote", scene.render.filepath)


bake_contact_shadow()
bake_ao_tile()
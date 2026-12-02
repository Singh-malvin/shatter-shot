"""
Blender 5.3 script: Build the Phase 1 Soda Bottle character and export to GLB.
Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_soda_bottle.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

# Clear existing scene objects safely (works in both headless & live MCP)
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for mesh in list(bpy.data.meshes):
    bpy.data.meshes.remove(mesh)
for mat in list(bpy.data.materials):
    bpy.data.materials.remove(mat)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
EXPORT_PATH = os.path.join(REPO_ROOT, "public", "assets", "models", "characters", "soda_bottle.glb")
os.makedirs(os.path.dirname(EXPORT_PATH), exist_ok=True)


def make_mat(name, color, roughness=0.4, metallic=0.0, alpha=1.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Alpha" in bsdf.inputs and alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        if hasattr(mat, "blend_method"):
            try:
                mat.blend_method = "BLEND"
            except Exception:
                pass
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    mat.diffuse_color = (*color, alpha)
    return mat


def create_lathe(name, profile, segments=24, mat=None, smooth=True):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()

    rings = []
    for r, z in profile:
        if r <= 1e-4:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for i in range(segments):
                ang = 2.0 * math.pi * i / segments
                ring.append(bm.verts.new((r * math.cos(ang), r * math.sin(ang), z)))
            rings.append(ring)

    for idx in range(len(rings) - 1):
        r0 = rings[idx]
        r1 = rings[idx + 1]
        if len(r0) == 1 and len(r1) > 1:
            c = r0[0]
            for i in range(segments):
                bm.faces.new((c, r1[(i + 1) % segments], r1[i]))
        elif len(r0) > 1 and len(r1) == 1:
            c = r1[0]
            for i in range(segments):
                bm.faces.new((r0[i], r0[(i + 1) % segments], c))
        elif len(r0) > 1 and len(r1) > 1:
            for i in range(segments):
                ni = (i + 1) % segments
                bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    if mat:
        obj.data.materials.append(mat)
    return obj


# Stylized bright cartoon materials
mat_glass = make_mat("Mat_SodaGlass", (0.16, 0.82, 0.78), roughness=0.12, metallic=0.05, alpha=0.52)
mat_liquid = make_mat("Mat_SodaLiquid", (1.0, 0.38, 0.10), roughness=0.22, emission=(1.0, 0.32, 0.06), emission_strength=0.22)
mat_foam = make_mat("Mat_SodaFoam", (1.0, 0.94, 0.80), roughness=0.6)
mat_cap = make_mat("Mat_SodaCap", (0.94, 0.14, 0.22), roughness=0.32, metallic=0.28)
mat_label = make_mat("Mat_SodaLabel", (1.0, 0.82, 0.14), roughness=0.45)
mat_label_stripe = make_mat("Mat_SodaStripe", (0.94, 0.16, 0.24), roughness=0.42)
mat_eye_white = make_mat("Mat_EyeWhite", (0.99, 0.99, 1.0), roughness=0.14)
mat_eye_pupil = make_mat("Mat_EyePupil", (0.03, 0.03, 0.05), roughness=0.08)
mat_arm = make_mat("Mat_BottleArm", (0.14, 0.58, 0.56), roughness=0.45)
mat_glove = make_mat("Mat_CartoonGlove", (0.97, 0.97, 0.99), roughness=0.48)
mat_nozzle_metal = make_mat("Mat_NozzleMetal", (0.92, 0.72, 0.20), roughness=0.28, metallic=0.65)
mat_nozzle_tip = make_mat("Mat_NozzleTip", (0.95, 0.16, 0.22), roughness=0.32)

root = bpy.data.objects.new("SodaBottle_Root", None)
bpy.context.collection.objects.link(root)

# 1. Outer contoured glass body (0.0m -> 1.61m)
glass_profile = [
    (0.0, 0.0),
    (0.28, 0.0),
    (0.35, 0.05),
    (0.37, 0.20),
    (0.35, 0.40),
    (0.30, 0.58),   # pinched soda waist
    (0.34, 0.78),
    (0.365, 0.98),  # chest bulge
    (0.31, 1.15),   # shoulder taper
    (0.195, 1.29),
    (0.14, 1.43),   # neck
    (0.14, 1.54),
    (0.168, 1.57),  # lip ring
    (0.155, 1.61),
    (0.11, 1.61),
    (0.0, 1.58),
]
bottle_glass = create_lathe("Bottle_Glass", glass_profile, segments=24, mat=mat_glass)
bottle_glass.parent = root

# 2. Fizzy orange soda inside + foam head
liquid_profile = [
    (0.0, 0.04),
    (0.26, 0.04),
    (0.32, 0.20),
    (0.305, 0.40),
    (0.262, 0.58),
    (0.298, 0.78),
    (0.318, 0.96),
    (0.282, 1.07),
    (0.0, 1.07),
]
bottle_liquid = create_lathe("Bottle_Liquid", liquid_profile, segments=20, mat=mat_liquid)
bottle_liquid.parent = root

foam_profile = [
    (0.0, 1.065),
    (0.286, 1.065),
    (0.272, 1.12),
    (0.0, 1.13),
]
bottle_foam = create_lathe("Bottle_Foam", foam_profile, segments=20, mat=mat_foam)
bottle_foam.parent = root

# 3. Red crown bottle cap (headshot / cap-shot zone)
cap_profile = [
    (0.0, 1.58),
    (0.19, 1.58),
    (0.20, 1.63),
    (0.185, 1.69),
    (0.155, 1.72),
    (0.0, 1.725),
]
bottle_cap = create_lathe("Bottle_Cap", cap_profile, segments=18, mat=mat_cap, smooth=False)
bottle_cap.parent = root

# 4. Bright cartoon label band + red stripe
label_profile = [
    (0.348, 0.42),
    (0.314, 0.58),
    (0.348, 0.74),
]
bottle_label = create_lathe("Bottle_Label", label_profile, segments=24, mat=mat_label)
bottle_label.parent = root

stripe_profile = [
    (0.326, 0.53),
    (0.320, 0.58),
    (0.330, 0.63),
]
bottle_stripe = create_lathe("Bottle_LabelStripe", stripe_profile, segments=24, mat=mat_label_stripe)
bottle_stripe.parent = root


def add_sphere(name, loc, scale, mat, segs=16, rings=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.shade_smooth()
    o.data.materials.append(mat)
    o.parent = root
    return o


def add_cylinder(name, loc, rot, radius, depth, mat, verts=12):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.shade_smooth()
    o.data.materials.append(mat)
    o.parent = root
    return o


# 5. Expressive asymmetric googly eyes facing -Y
add_sphere("Eye_White_L", (-0.13, -0.345, 0.99), (0.12, 0.068, 0.125), mat_eye_white)
add_sphere("Eye_White_R", (0.13, -0.345, 1.005), (0.108, 0.068, 0.112), mat_eye_white)
add_sphere("Eye_Pupil_L", (-0.108, -0.402, 0.985), (0.05, 0.032, 0.054), mat_eye_pupil, 12, 10)
add_sphere("Eye_Pupil_R", (0.108, -0.402, 1.015), (0.045, 0.032, 0.048), mat_eye_pupil, 12, 10)
add_sphere("Eye_Shine_L", (-0.092, -0.43, 1.012), (0.017, 0.01, 0.017), mat_eye_white, 8, 6)
add_sphere("Eye_Shine_R", (0.122, -0.43, 1.036), (0.015, 0.01, 0.015), mat_eye_white, 8, 6)

# 6. Little arms + white cartoon mittens
add_cylinder("Arm_L", (-0.43, -0.05, 0.72), (math.radians(15), math.radians(52), math.radians(-10)), 0.055, 0.30, mat_arm)
add_sphere("Hand_L", (-0.53, -0.10, 0.62), (0.088, 0.088, 0.088), mat_glove, 12, 10)

add_cylinder("Arm_R", (0.41, -0.14, 0.74), (math.radians(65), math.radians(-22), math.radians(12)), 0.055, 0.32, mat_arm)
add_sphere("Hand_R", (0.46, -0.29, 0.72), (0.088, 0.088, 0.088), mat_glove, 12, 10)

# 7. Built-in fizzy bubble blaster nozzle pointing forward (-Y)
add_cylinder("Weapon_FizzBarrel", (0.47, -0.46, 0.73), (math.radians(90), 0, 0), 0.052, 0.36, mat_nozzle_metal, 14)
add_cylinder("Weapon_FizzMuzzle", (0.47, -0.65, 0.73), (math.radians(90), 0, 0), 0.076, 0.075, mat_nozzle_tip, 14)
add_sphere("Weapon_FizzTank", (0.47, -0.38, 0.81), (0.062, 0.085, 0.062), mat_liquid, 12, 10)

# Export clean GLB
bpy.ops.export_scene.gltf(
    filepath=EXPORT_PATH,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_materials="EXPORT",
)

size_kb = os.path.getsize(EXPORT_PATH) / 1024.0
print(f"[build_soda_bottle] Exported {EXPORT_PATH} ({size_kb:.1f} KB)")

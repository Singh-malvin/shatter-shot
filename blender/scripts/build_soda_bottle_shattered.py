"""
Blender 5.3 script: Build the pre-fractured Shattered Soda Bottle GLB for Phase 2 death physics.

Creates 14 chunky stylized translucent glass shards + 1 flying crimson bottle cap +
2 popping googly eyes, each as its own mesh node centered near its local origin so
Babylon.js + Havok can launch each piece independently as a rigid body on shatter!

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_soda_bottle_shattered.py
"""
import math
import os
import random
import bpy
import bmesh

for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for mesh in list(bpy.data.meshes):
    bpy.data.meshes.remove(mesh)
for mat in list(bpy.data.materials):
    bpy.data.materials.remove(mat)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
EXPORT_PATH = os.path.join(REPO_ROOT, "public", "assets", "models", "characters", "soda_bottle_shattered.glb")
os.makedirs(os.path.dirname(EXPORT_PATH), exist_ok=True)


def make_mat(name, color, roughness=0.15, metallic=0.05, alpha=1.0):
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
    mat.diffuse_color = (*color, alpha)
    return mat


mat_glass = make_mat("Mat_ShardGlass", (0.20, 0.86, 0.82), roughness=0.10, metallic=0.08, alpha=0.72)
mat_glass_bright = make_mat("Mat_ShardGlassLight", (0.58, 0.96, 0.94), roughness=0.08, metallic=0.10, alpha=0.78)
mat_cap = make_mat("Mat_ShardCap", (0.94, 0.14, 0.22), roughness=0.32, metallic=0.25)
mat_label = make_mat("Mat_ShardLabel", (1.0, 0.82, 0.14), roughness=0.45)
mat_eye = make_mat("Mat_ShardEye", (0.98, 0.98, 1.0), roughness=0.15)

root = bpy.data.objects.new("SodaShattered_Root", None)
bpy.context.collection.objects.link(root)

rng = random.Random(42)

def create_glass_shard(name, pos, width, height, thickness, mat):
    """Create a jagged low-poly triangular/pentagonal glass shard centered at local origin."""
    mesh = bpy.data.meshes.new(f"Mesh_{name}")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()

    # Irregular 5-point shard polygon extruded thinly
    pts = []
    n_pts = 5
    for i in range(n_pts):
        ang = (2.0 * math.pi * i / n_pts) + rng.uniform(-0.25, 0.25)
        rx = width * rng.uniform(0.42, 0.68)
        rz = height * rng.uniform(0.42, 0.68)
        pts.append((math.cos(ang) * rx, math.sin(ang) * rz))

    front_verts = [bm.verts.new((x, -thickness * 0.5, z)) for (x, z) in pts]
    back_verts = [bm.verts.new((x, thickness * 0.5, z)) for (x, z) in pts]

    bm.faces.new(front_verts)
    bm.faces.new(list(reversed(back_verts)))
    for i in range(n_pts):
        ni = (i + 1) % n_pts
        bm.faces.new((front_verts[i], front_verts[ni], back_verts[ni], back_verts[i]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj.location = pos
    # Orient shard outward around bottle cylinder
    ang_out = math.atan2(pos[1], pos[0])
    obj.rotation_euler = (rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), ang_out + math.pi * 0.5)
    obj.data.materials.append(mat)
    obj.parent = root
    return obj

# Arrange 14 glass shards in 3 vertical tiers matching the Soda Bottle silhouette
tiers = [
    (0.28, 0.34, 5, 0.24, 0.30),  # lower body
    (0.68, 0.32, 5, 0.22, 0.28),  # waist/label band
    (1.12, 0.28, 4, 0.20, 0.26),  # shoulder/neck
]
idx = 0
for z_tier, radius, count, w, h in tiers:
    for i in range(count):
        ang = (2.0 * math.pi * i / count) + z_tier * 1.1
        pos = (math.cos(ang) * radius, math.sin(ang) * radius, z_tier)
        mat = mat_label if (z_tier == 0.68 and i % 2 == 0) else (mat_glass if idx % 2 == 0 else mat_glass_bright)
        create_glass_shard(f"Shard_Glass_{idx:02d}", pos, w, h, 0.045, mat)
        idx += 1

# Flying Red Bottle Cap shard
bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.18, depth=0.13, location=(0.0, 0.0, 1.64))
cap = bpy.context.active_object
cap.name = "Shard_Cap"
cap.data.name = "Mesh_Shard_Cap"
cap.data.materials.append(mat_cap)
cap.parent = root

# Two popping Googly Eye shards for cartoon comedy!
for side, sx in (("L", -0.13), ("R", 0.13)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.10, location=(sx, -0.34, 1.0))
    eye = bpy.context.active_object
    eye.name = f"Shard_Eye_{side}"
    eye.data.name = f"Mesh_Shard_Eye_{side}"
    eye.data.materials.append(mat_eye)
    eye.parent = root

bpy.ops.export_scene.gltf(
    filepath=EXPORT_PATH,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_materials="EXPORT",
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=6,
)

size_kb = os.path.getsize(EXPORT_PATH) / 1024.0
print(f"[build_soda_bottle_shattered] Exported Draco GLB: {EXPORT_PATH} ({size_kb:.1f} KB)")

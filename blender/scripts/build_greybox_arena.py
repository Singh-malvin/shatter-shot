"""
Blender 5.3 script: Build the Phase 1 Greybox Test Arena and export to GLB.

Naming conventions parsed by MapLoader.ts:
  - COL_*          -> Invisible static Havok collision meshes
  - SPAWN_CRATE_*  -> Named empties for bottle drop-in spawn points
  - COVER_*        -> Named empties marking cover positions (used by Bot AI in Phase 5)
  - OBJ_*          -> Named empties marking objective areas

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_greybox_arena.py
"""
import math
import os
import bpy

# Clear scene safely
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for mesh in list(bpy.data.meshes):
    bpy.data.meshes.remove(mesh)
for mat in list(bpy.data.materials):
    bpy.data.materials.remove(mat)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
EXPORT_PATH = os.path.join(REPO_ROOT, "public", "assets", "models", "maps", "greybox_arena.glb")
os.makedirs(os.path.dirname(EXPORT_PATH), exist_ok=True)


def make_mat(name, color, roughness=0.72, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    mat.diffuse_color = (*color, 1.0)
    return mat


# Bright, readable Shell-Shockers-style greybox palette
mat_floor = make_mat("Mat_GreyboxFloor", (0.78, 0.82, 0.86), roughness=0.85)
mat_floor_lane = make_mat("Mat_LaneAccent", (0.64, 0.72, 0.79), roughness=0.8)
mat_wall = make_mat("Mat_Wall", (0.28, 0.34, 0.44), roughness=0.75)
mat_wall_trim = make_mat("Mat_WallTrim", (0.96, 0.56, 0.16), roughness=0.5)
mat_platform = make_mat("Mat_Platform", (0.22, 0.62, 0.68), roughness=0.65)
mat_ramp = make_mat("Mat_Ramp", (0.95, 0.76, 0.24), roughness=0.65)
mat_crate_wood = make_mat("Mat_CrateWood", (0.86, 0.58, 0.26), roughness=0.7)
mat_crate_blue = make_mat("Mat_CrateBlue", (0.24, 0.52, 0.88), roughness=0.6)
mat_crate_red = make_mat("Mat_CrateRed", (0.88, 0.26, 0.30), roughness=0.6)
mat_collider = make_mat("Mat_Collider", (0.1, 0.9, 0.1), roughness=1.0)

map_root = bpy.data.objects.new("GreyboxArena_Root", None)
bpy.context.collection.objects.link(map_root)


def add_box(name, center, size, mat, with_collider=True, rot_euler=(0.0, 0.0, 0.0)):
    """Create a visual box mesh plus an optional matching COL_ collision box."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=center, rotation=rot_euler)
    vis = bpy.context.active_object
    vis.name = name
    vis.scale = size
    vis.data.materials.append(mat)
    vis.parent = map_root

    if with_collider:
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=center, rotation=rot_euler)
        col = bpy.context.active_object
        col.name = f"COL_{name}"
        col.scale = size
        col.data.materials.append(mat_collider)
        col.parent = map_root
    return vis


def add_ramp(name, x_center, y_center, width, run_len, height, facing_axis="+Y", mat=mat_ramp):
    """Create a clean wedge ramp with matching COL_ collider."""
    import bmesh

    def build_wedge(obj_name, use_mat):
        mesh = bpy.data.meshes.new(obj_name)
        obj = bpy.data.objects.new(obj_name, mesh)
        bpy.context.collection.objects.link(obj)
        bm = bmesh.new()

        hw = width / 2.0
        hl = run_len / 2.0
        # Base rectangle z=0, high edge at +Y local
        v0 = bm.verts.new((-hw, -hl, 0.0))
        v1 = bm.verts.new((hw, -hl, 0.0))
        v2 = bm.verts.new((hw, hl, 0.0))
        v3 = bm.verts.new((-hw, hl, 0.0))
        v4 = bm.verts.new((hw, hl, height))
        v5 = bm.verts.new((-hw, hl, height))

        bm.faces.new((v0, v3, v2, v1))  # bottom
        bm.faces.new((v0, v1, v4, v5))  # slope
        bm.faces.new((v2, v3, v5, v4))  # back vertical
        bm.faces.new((v1, v2, v4))      # right tri
        bm.faces.new((v3, v0, v5))      # left tri

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()

        obj.location = (x_center, y_center, 0.0)
        rot_z = {"+Y": 0.0, "-Y": math.pi, "+X": -math.pi / 2.0, "-X": math.pi / 2.0}[facing_axis]
        obj.rotation_euler = (0.0, 0.0, rot_z)
        obj.data.materials.append(use_mat)
        obj.parent = map_root
        return obj

    vis = build_wedge(name, mat)
    build_wedge(f"COL_{name}", mat_collider)
    return vis


def add_empty(name, loc, rot_z=0.0):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = "ARROWS"
    e.empty_display_size = 1.0
    e.location = loc
    e.rotation_euler = (0.0, 0.0, rot_z)
    bpy.context.collection.objects.link(e)
    e.parent = map_root
    return e


# ---------------------------------------------------------------------------
# 1. Floor (48m x 40m symmetric 3-lane test arena)
# ---------------------------------------------------------------------------
add_box("Floor_Main", (0, 0, -0.5), (48, 40, 1.0), mat_floor, with_collider=True)

# Subtle visual lane markings (non-colliding thin strips slightly above floor)
add_box("LaneStrip_Mid", (0, 0, 0.01), (6, 36, 0.02), mat_floor_lane, with_collider=False)
add_box("LaneStrip_West", (-15, 0, 0.01), (5, 34, 0.02), mat_floor_lane, with_collider=False)
add_box("LaneStrip_East", (15, 0, 0.01), (5, 34, 0.02), mat_floor_lane, with_collider=False)

# ---------------------------------------------------------------------------
# 2. Perimeter Walls + bright orange trim stripe
# ---------------------------------------------------------------------------
add_box("Wall_North", (0, 20.5, 4.0), (50, 1.0, 8.0), mat_wall)
add_box("Wall_South", (0, -20.5, 4.0), (50, 1.0, 8.0), mat_wall)
add_box("Wall_West", (-24.5, 0, 4.0), (1.0, 40, 8.0), mat_wall)
add_box("Wall_East", (24.5, 0, 4.0), (1.0, 40, 8.0), mat_wall)

add_box("Trim_North", (0, 19.95, 2.2), (48, 0.15, 0.35), mat_wall_trim, with_collider=False)
add_box("Trim_South", (0, -19.95, 2.2), (48, 0.15, 0.35), mat_wall_trim, with_collider=False)
add_box("Trim_West", (-23.95, 0, 2.2), (0.15, 40, 0.35), mat_wall_trim, with_collider=False)
add_box("Trim_East", (23.95, 0, 2.2), (0.15, 40, 0.35), mat_wall_trim, with_collider=False)

# ---------------------------------------------------------------------------
# 3. Central Elevated Bridge (verticality + mid chokepoint!)
# ---------------------------------------------------------------------------
# Deck at z = 2.6m (4m wide x 10m long along X)
add_box("Bridge_CenterDeck", (0, 0, 2.4), (10.0, 4.8, 0.4), mat_platform)
# Supporting pillars leaving clear underpass through mid
add_box("Bridge_Pillar_W", (-4.4, 0, 1.1), (1.2, 4.4, 2.2), mat_wall)
add_box("Bridge_Pillar_E", (4.4, 0, 1.1), (1.2, 4.4, 2.2), mat_wall)
# Low half-cover parapet walls on top of the bridge
add_box("Bridge_Rail_N", (0, 2.25, 3.1), (6.0, 0.3, 1.0), mat_wall_trim)
add_box("Bridge_Rail_S", (0, -2.25, 3.1), (6.0, 0.3, 1.0), mat_wall_trim)

# Smooth ramps on West and East leading up to the central bridge (height 2.6m, run 6.5m -> gentle ~21 deg slope)
add_ramp("Ramp_Bridge_W", -8.25, 0.0, width=4.4, run_len=6.5, height=2.6, facing_axis="+X")
add_ramp("Ramp_Bridge_E", 8.25, 0.0, width=4.4, run_len=6.5, height=2.6, facing_axis="-X")

# ---------------------------------------------------------------------------
# 4. Lane Dividers (creating distinct West, Mid, and East lanes with flanks)
# ---------------------------------------------------------------------------
add_box("Divider_NW", (-11.0, 9.5, 2.2), (1.4, 8.0, 4.4), mat_wall)
add_box("Divider_SW", (-11.0, -9.5, 2.2), (1.4, 8.0, 4.4), mat_wall)
add_box("Divider_NE", (11.0, 9.5, 2.2), (1.4, 8.0, 4.4), mat_wall)
add_box("Divider_SE", (11.0, -9.5, 2.2), (1.4, 8.0, 4.4), mat_wall)

# ---------------------------------------------------------------------------
# 5. Jumpable Crates & Tactical Cover Blocks (waist-high & stacked)
# ---------------------------------------------------------------------------
# Team / Spawn side cover (Blue = South, Red = North)
add_box("Cover_Blue_Mid", (0, -11.5, 0.9), (3.8, 1.2, 1.8), mat_crate_blue)
add_box("Cover_Blue_CrateStep", (-2.6, -11.5, 0.55), (1.4, 1.4, 1.1), mat_crate_wood)

add_box("Cover_Red_Mid", (0, 11.5, 0.9), (3.8, 1.2, 1.8), mat_crate_red)
add_box("Cover_Red_CrateStep", (2.6, 11.5, 0.55), (1.4, 1.4, 1.1), mat_crate_wood)

# West & East flank lane crates (great for jump testing & peek fights)
add_box("Crate_West_Low", (-17.5, 0, 0.65), (2.4, 2.4, 1.3), mat_crate_wood)
add_box("Crate_West_Tall", (-19.8, 2.4, 1.25), (2.0, 2.0, 2.5), mat_crate_blue)
add_box("Crate_West_Step", (-19.8, -0.2, 0.6), (1.8, 1.6, 1.2), mat_crate_wood)

add_box("Crate_East_Low", (17.5, 0, 0.65), (2.4, 2.4, 1.3), mat_crate_wood)
add_box("Crate_East_Tall", (19.8, -2.4, 1.25), (2.0, 2.0, 2.5), mat_crate_red)
add_box("Crate_East_Step", (19.8, 0.2, 0.6), (1.8, 1.6, 1.2), mat_crate_wood)

# Mid angled cover crates
add_box("Crate_Mid_SW", (-5.5, -6.5, 0.8), (1.8, 1.8, 1.6), mat_crate_wood, rot_euler=(0, 0, math.radians(22)))
add_box("Crate_Mid_NE", (5.5, 6.5, 0.8), (1.8, 1.8, 1.6), mat_crate_wood, rot_euler=(0, 0, math.radians(22)))

# Elevated side platforms in NW and SE corners (for vertical jump/sprint exploration)
add_box("Platform_NW", (-18.5, 14.5, 1.1), (7.0, 5.0, 2.2), mat_platform)
add_ramp("Ramp_NW", -18.5, 9.5, width=3.6, run_len=5.0, height=2.2, facing_axis="+Y")

add_box("Platform_SE", (18.5, -14.5, 1.1), (7.0, 5.0, 2.2), mat_platform)
add_ramp("Ramp_SE", (18.5), -9.5, width=3.6, run_len=5.0, height=2.2, facing_axis="-Y")

# ---------------------------------------------------------------------------
# 6. Named Empties: Spawns, Cover Markers, Objective Zone
# ---------------------------------------------------------------------------
add_empty("SPAWN_CRATE_01", (0.0, -16.5, 1.0), rot_z=0.0)
add_empty("SPAWN_CRATE_02", (0.0, 16.5, 1.0), rot_z=math.pi)
add_empty("SPAWN_CRATE_03", (-17.0, -15.0, 1.0), rot_z=0.0)
add_empty("SPAWN_CRATE_04", (17.0, 15.0, 1.0), rot_z=math.pi)

add_empty("COVER_01", (0.0, -10.2, 0.0))
add_empty("COVER_02", (0.0, 10.2, 0.0))
add_empty("COVER_03", (-16.0, 0.0, 0.0))
add_empty("COVER_04", (16.0, 0.0, 0.0))

add_empty("OBJ_CENTER", (0.0, 0.0, 2.6))

# Export GLB
bpy.ops.export_scene.gltf(
    filepath=EXPORT_PATH,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_materials="EXPORT",
)

size_kb = os.path.getsize(EXPORT_PATH) / 1024.0
print(f"[build_greybox_arena] Exported {EXPORT_PATH} ({size_kb:.1f} KB, objects={len(bpy.data.objects)})")

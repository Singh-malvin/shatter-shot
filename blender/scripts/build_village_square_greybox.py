"""
Blender 5.3 script: Build the Village Square GREYBOX competitive map and export as Draco-compressed GLB.

Map Design ("Village Square" — Cozy Bottle-Scale Storybook Village):
  - Three-lane competitive layout (56m x 48m):
      * West Lane: Cobble Alley + climbable Bell Tower sniper perch (Z = 4.4m)
      * Center Lane: Open Market Square anchored by the contested Fountain (OBJ_FOUNTAIN)
      * East Lane: Market Arcade + elevated Wooden Balcony Walk (Z = 2.6m)
  - Flank alleyways between cork-roofed village shops linking lanes cleanly
  - Bottle-scale natural cover: fountain rim, crate stalls, hay bales, carts, barrels, stone walls, fences, well
  - Separate COL_* collision meshes and SPAWN_CRATE_* / COVER_* / OBJ_* empties
  - Exported with Draco compression (< 5 MB) + top-down preview render for layout approval

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python blender/scripts/build_village_square_greybox.py
"""
import math
import os
import bpy
import bmesh
from mathutils import Vector

# Safely clear scene (compatible with both live MCP and headless Blender)
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
for mesh in list(bpy.data.meshes):
    bpy.data.meshes.remove(mesh)
for mat in list(bpy.data.materials):
    bpy.data.materials.remove(mat)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
EXPORT_PATH = os.path.join(REPO_ROOT, "public", "assets", "models", "maps", "village_square_greybox.glb")
PREVIEW_DIR = os.path.join(REPO_ROOT, "docs", "maps")
PREVIEW_TOPDOWN = os.path.join(PREVIEW_DIR, "village_square_greybox_topdown.png")
PREVIEW_ISO = os.path.join(PREVIEW_DIR, "village_square_greybox_iso.png")
os.makedirs(os.path.dirname(EXPORT_PATH), exist_ok=True)
os.makedirs(PREVIEW_DIR, exist_ok=True)


def make_mat(name, color, roughness=0.78, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    mat.diffuse_color = (*color, 1.0)
    return mat


# Cozy warm-daytime storybook greybox palette (readable silhouettes & lane clarity)
mat_cobble = make_mat("Mat_CobbleGround", (0.76, 0.72, 0.65), roughness=0.88)
mat_plaza = make_mat("Mat_PlazaStone", (0.85, 0.80, 0.70), roughness=0.84)
mat_grass = make_mat("Mat_VillageGrass", (0.42, 0.70, 0.34), roughness=0.90)
mat_stucco_warm = make_mat("Mat_StuccoWarm", (0.94, 0.86, 0.72), roughness=0.82)
mat_stucco_cream = make_mat("Mat_StuccoCream", (0.90, 0.88, 0.80), roughness=0.82)
mat_cork_roof = make_mat("Mat_CorkRoof", (0.72, 0.48, 0.28), roughness=0.85)
mat_terracotta = make_mat("Mat_Terracotta", (0.82, 0.36, 0.24), roughness=0.75)
mat_timber = make_mat("Mat_Timber", (0.46, 0.30, 0.18), roughness=0.80)
mat_plank_ramp = make_mat("Mat_PlankRamp", (0.68, 0.48, 0.26), roughness=0.76)
mat_stone_wall = make_mat("Mat_StoneWall", (0.56, 0.57, 0.58), roughness=0.85)
mat_water = make_mat("Mat_FountainWater", (0.24, 0.76, 0.92), roughness=0.18)
mat_hay = make_mat("Mat_HayBale", (0.92, 0.76, 0.28), roughness=0.92)
mat_stall_blue = make_mat("Mat_AwningBlue", (0.22, 0.54, 0.86), roughness=0.72)
mat_stall_red = make_mat("Mat_AwningRed", (0.86, 0.26, 0.26), roughness=0.72)
mat_stall_green = make_mat("Mat_AwningGreen", (0.24, 0.68, 0.44), roughness=0.72)
mat_barrel = make_mat("Mat_WineBarrel", (0.52, 0.28, 0.16), roughness=0.72)
mat_bell = make_mat("Mat_BellGold", (0.94, 0.76, 0.24), roughness=0.35, metallic=0.65)
mat_collider = make_mat("Mat_Collider", (0.1, 0.9, 0.1), roughness=1.0)

map_root = bpy.data.objects.new("VillageSquare_Root", None)
bpy.context.collection.objects.link(map_root)


def add_box(name, center, size, mat, with_collider=True, rot_euler=(0.0, 0.0, 0.0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=center, rotation=rot_euler)
    vis = bpy.context.active_object
    vis.name = name
    vis.data.name = f"Mesh_{name}"
    vis.scale = size
    vis.data.materials.append(mat)
    vis.parent = map_root

    if with_collider:
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=center, rotation=rot_euler)
        col = bpy.context.active_object
        col.name = f"COL_{name}"
        col.data.name = f"Mesh_COL_{name}"
        col.scale = size
        col.data.materials.append(mat_collider)
        col.parent = map_root
    return vis


def add_cylinder(name, center, radius, depth, mat, verts=16, with_collider=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=center)
    vis = bpy.context.active_object
    vis.name = name
    vis.data.name = f"Mesh_{name}"
    vis.data.materials.append(mat)
    vis.parent = map_root

    if with_collider:
        bpy.ops.mesh.primitive_cylinder_add(vertices=max(8, verts // 2), radius=radius, depth=depth, location=center)
        col = bpy.context.active_object
        col.name = f"COL_{name}"
        col.data.name = f"Mesh_COL_{name}"
        col.data.materials.append(mat_collider)
        col.parent = map_root
    return vis


def add_ramp(name, x_center, y_center, z_base, width, run_len, height, facing_axis="+Y", mat=mat_plank_ramp):
    """Create a clean wedge ramp with matching COL_ collider."""
    def build_wedge(obj_name, use_mat):
        mesh = bpy.data.meshes.new(f"Mesh_{obj_name}")
        obj = bpy.data.objects.new(obj_name, mesh)
        bpy.context.collection.objects.link(obj)
        bm = bmesh.new()

        hw = width / 2.0
        hl = run_len / 2.0
        v0 = bm.verts.new((-hw, -hl, 0.0))
        v1 = bm.verts.new((hw, -hl, 0.0))
        v2 = bm.verts.new((hw, hl, 0.0))
        v3 = bm.verts.new((-hw, hl, 0.0))
        v4 = bm.verts.new((hw, hl, height))
        v5 = bm.verts.new((-hw, hl, height))

        bm.faces.new((v0, v3, v2, v1))
        bm.faces.new((v0, v1, v4, v5))
        bm.faces.new((v2, v3, v5, v4))
        bm.faces.new((v1, v2, v4))
        bm.faces.new((v3, v0, v5))

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()

        obj.location = (x_center, y_center, z_base)
        rot_z = {"+Y": 0.0, "-Y": math.pi, "+X": -math.pi / 2.0, "-X": math.pi / 2.0}[facing_axis]
        obj.rotation_euler = (0.0, 0.0, rot_z)
        obj.data.materials.append(use_mat)
        obj.parent = map_root
        return obj

    vis = build_wedge(name, mat)
    build_wedge(f"COL_{name}", mat_collider)
    return vis


def add_cottage(name, cx, cy, sx, sy, wall_h, wall_mat, roof_mat):
    """Chunky storybook greybox village house with solid collider and cork-style pitched roof."""
    add_box(f"{name}_Body", (cx, cy, wall_h / 2.0), (sx, sy, wall_h), wall_mat, with_collider=True)
    # Pitched cork/terracotta roof prism (visual only, high enough above players)
    mesh = bpy.data.meshes.new(f"Mesh_{name}_Roof")
    roof = bpy.data.objects.new(f"{name}_Roof", mesh)
    bpy.context.collection.objects.link(roof)
    bm = bmesh.new()
    oh = 0.45  # chunky storybook roof overhang
    hx = sx / 2.0 + oh
    hy = sy / 2.0 + oh
    rh = 2.4
    v0 = bm.verts.new((-hx, -hy, 0.0))
    v1 = bm.verts.new((hx, -hy, 0.0))
    v2 = bm.verts.new((hx, hy, 0.0))
    v3 = bm.verts.new((-hx, hy, 0.0))
    if sx >= sy:
        r0 = bm.verts.new((-hx, 0.0, rh))
        r1 = bm.verts.new((hx, 0.0, rh))
        bm.faces.new((v0, v1, r1, r0))
        bm.faces.new((v2, v3, r0, r1))
        bm.faces.new((v3, v0, r0))
        bm.faces.new((v1, v2, r1))
    else:
        r0 = bm.verts.new((0.0, -hy, rh))
        r1 = bm.verts.new((0.0, hy, rh))
        bm.faces.new((v0, r0, r1, v3))
        bm.faces.new((v1, v2, r1, r0))
        bm.faces.new((v0, v1, r0))
        bm.faces.new((v2, v3, r1))
    bm.faces.new((v0, v3, v2, v1))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    roof.location = (cx, cy, wall_h)
    roof.data.materials.append(roof_mat)
    roof.parent = map_root


def add_market_stall(name, cx, cy, rot_z, awning_mat):
    """Bottle-scale crate market stall: solid waist-high counter (cover) + high visual canopy."""
    # Waist-high crate counter (1.25m high, great for crouch/peek gunfights)
    add_box(f"{name}_Counter", (cx, cy, 0.625), (3.0, 1.35, 1.25), mat_timber, with_collider=True, rot_euler=(0, 0, rot_z))
    # Visual canopy posts + pitched awning roof overhead (no head-bonk collider)
    dx = math.cos(rot_z) * 1.35
    dy = math.sin(rot_z) * 1.35
    add_box(f"{name}_PostL", (cx - dx, cy - dy, 1.6), (0.18, 0.18, 3.2), mat_timber, with_collider=False)
    add_box(f"{name}_PostR", (cx + dx, cy + dy, 1.6), (0.18, 0.18, 3.2), mat_timber, with_collider=False)
    add_box(f"{name}_Awning", (cx, cy, 3.2), (3.4, 2.0, 0.22), awning_mat, with_collider=False, rot_euler=(0.15, 0, rot_z))


def add_barrel_cluster(name, cx, cy):
    """Cluster of 2-3 wine barrels serving as natural waist-high cover."""
    add_cylinder(f"{name}_A", (cx, cy, 0.65), 0.52, 1.3, mat_barrel, verts=12, with_collider=True)
    add_cylinder(f"{name}_B", (cx + 0.95, cy + 0.45, 0.55), 0.46, 1.1, mat_barrel, verts=12, with_collider=True)


def add_hay_bales(name, cx, cy, rot_z=0.0):
    """Chunky stacked hay bales (step-up + waist cover)."""
    add_box(f"{name}_Base", (cx, cy, 0.55), (2.2, 1.3, 1.1), mat_hay, with_collider=True, rot_euler=(0, 0, rot_z))
    add_box(f"{name}_Top", (cx + 0.35, cy, 1.45), (1.2, 1.1, 0.7), mat_hay, with_collider=True, rot_euler=(0, 0, rot_z + 0.18))


def add_empty(name, loc, rot_z=0.0):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = "ARROWS"
    e.empty_display_size = 1.1
    e.location = loc
    e.rotation_euler = (0.0, 0.0, rot_z)
    bpy.context.collection.objects.link(e)
    e.parent = map_root
    return e


# ===========================================================================
# 1. GROUND: Cobblestone Village Floor + Central Market Plaza + Outer Meadow
# ===========================================================================
add_box("Floor_VillageMain", (0, 0, -0.5), (56.0, 48.0, 1.0), mat_cobble, with_collider=True)
# Subtle raised stone plaza pad in center square (visual)
add_cylinder("Plaza_StoneCircle", (0, 0, 0.02), 11.5, 0.04, mat_plaza, verts=28, with_collider=False)
# Outer decorative green meadow skirting beyond perimeter walls
add_box("Outer_Meadow", (0, 0, -0.65), (96.0, 88.0, 0.5), mat_grass, with_collider=False)

# ===========================================================================
# 2. PERIMETER STONE VILLAGE WALLS & GATE ARCHWAYS
# ===========================================================================
add_box("Wall_North", (0, 24.5, 3.0), (58.0, 1.2, 6.0), mat_stone_wall)
add_box("Wall_South", (0, -24.5, 3.0), (58.0, 1.2, 6.0), mat_stone_wall)
add_box("Wall_West", (-28.5, 0, 3.0), (1.2, 48.0, 6.0), mat_stone_wall)
add_box("Wall_East", (28.5, 0, 3.0), (1.2, 48.0, 6.0), mat_stone_wall)

# Decorative timber gate frames on North & South spawn walls
add_box("Gate_SouthBeam", (0, -23.6, 4.6), (8.0, 0.7, 0.8), mat_timber, with_collider=False)
add_box("Gate_NorthBeam", (0, 23.6, 4.6), (8.0, 0.7, 0.8), mat_timber, with_collider=False)

# Wine-Barrel Water Tower landmark outside NE wall (bottle-world storytelling!)
add_box("WaterTower_Leg1", (24.5, 21.5, 3.0), (0.5, 0.5, 6.0), mat_timber, with_collider=False)
add_box("WaterTower_Leg2", (26.5, 21.5, 3.0), (0.5, 0.5, 6.0), mat_timber, with_collider=False)
add_cylinder("WaterTower_Barrel", (25.5, 21.5, 7.6), 2.1, 3.6, mat_barrel, verts=16, with_collider=False)
add_cylinder("WaterTower_CorkCap", (25.5, 21.5, 9.8), 2.25, 0.8, mat_cork_roof, verts=16, with_collider=False)

# ===========================================================================
# 3. CENTER LANE — CONTESTED VILLAGE FOUNTAIN (OBJ_FOUNTAIN) & MARKET STALLS
# ===========================================================================
# Chunky circular stone fountain rim (1.15m tall -> great mid cover + jumpable!)
add_cylinder("Fountain_BasinRim", (0, 0, 0.55), 3.4, 1.1, mat_stone_wall, verts=20, with_collider=True)
add_cylinder("Fountain_Water", (0, 0, 0.85), 2.95, 0.45, mat_water, verts=20, with_collider=False)
# Central tiered bottle-spout pillar (breaks direct spawn-to-spawn sniper sightline)
add_cylinder("Fountain_Pillar", (0, 0, 1.85), 0.95, 2.5, mat_stone_wall, verts=14, with_collider=True)
add_cylinder("Fountain_TopBowl", (0, 0, 2.7), 1.55, 0.45, mat_plaza, verts=16, with_collider=True)
add_cylinder("Fountain_TopWater", (0, 0, 2.85), 1.3, 0.2, mat_water, verts=16, with_collider=False)

# 4 angled Market Crate Stalls framing the Fountain Square
add_market_stall("Stall_SW", -6.8, -7.2, math.radians(32), mat_stall_blue)
add_market_stall("Stall_SE", 6.8, -7.2, math.radians(-32), mat_stall_green)
add_market_stall("Stall_NW", -6.8, 7.2, math.radians(-32), mat_stall_red)
add_market_stall("Stall_NE", 6.8, 7.2, math.radians(32), mat_stall_blue)

# Spawn-exit low stone walls protecting spawns while keeping mid sightlines clean
add_box("LowWall_SouthMid", (0, -14.8, 0.65), (5.2, 0.9, 1.3), mat_stone_wall)
add_box("LowWall_NorthMid", (0, 14.8, 0.65), (5.2, 0.9, 1.3), mat_stone_wall)

# ===========================================================================
# 4. VILLAGE SHOP BLOCKS (Create 3-Lane Chokepoints + Mid Flank Alleyways!)
# ===========================================================================
# West-side shops (leaving a 5.5m mid-connector alleyway around Y = 0 and outer West Lane at X = -22..-15)
add_cottage("Shop_SW", -13.2, -9.8, 5.4, 7.6, 5.0, mat_stucco_warm, mat_cork_roof)
add_cottage("Shop_NW", -13.2, 9.8, 5.4, 7.6, 5.0, mat_stucco_cream, mat_terracotta)

# East-side shops (mirroring clean 3-lane rhythm with distinct arcade feel)
add_cottage("Shop_SE", 13.2, -9.8, 5.4, 7.6, 5.0, mat_stucco_cream, mat_terracotta)
add_cottage("Shop_NE", 13.2, 9.8, 5.4, 7.6, 5.0, mat_stucco_warm, mat_cork_roof)

# ===========================================================================
# 5. WEST LANE — BELL TOWER SNIPER PERCH (Verticality!) & COBBLE ALLEY
# ===========================================================================
# Bell Tower base & mid landing at X = -23.5, Y = 0
# Open archway pass-through underneath on ground floor (pillars at corners), sniper deck at Z = 4.2m!
tower_x, tower_y = -23.0, 0.0
# Corner stone pillars of Bell Tower (height 7.6m)
for px in (-2.4, 2.4):
    for py in (-2.4, 2.4):
        add_box(f"BellTower_Pillar_{px:.0f}_{py:.0f}", (tower_x + px, tower_y + py, 3.8), (0.9, 0.9, 7.6), mat_stone_wall)

# Bell Tower sniper floor deck at Z = 4.2m (5.6m x 5.6m)
add_box("BellTower_Deck", (tower_x, tower_y, 4.0), (5.8, 5.8, 0.4), mat_timber)
# Waist-high stone parapet railing facing Center Square (+X) & North/South with shooting gaps
add_box("BellTower_Rail_E", (tower_x + 2.65, tower_y, 4.75), (0.4, 3.6, 1.1), mat_stone_wall)
add_box("BellTower_Rail_W", (tower_x - 2.65, tower_y, 4.75), (0.4, 5.2, 1.1), mat_stone_wall)
# Bell Tower cork-spire roof & golden bell overhead!
add_box("BellTower_Roof", (tower_x, tower_y, 7.8), (6.4, 6.4, 0.7), mat_cork_roof, with_collider=False)
add_cylinder("BellTower_Bell", (tower_x, tower_y, 6.7), 0.75, 1.1, mat_bell, verts=12, with_collider=False)

# Two-stage walkable ramp up to the Bell Tower sniper deck:
# Stage 1: South ramp up from ground (Y=-11 -> -5) to Mid Landing (Z=2.1m)
add_box("BellTower_MidLanding", (tower_x, -4.6, 1.9), (4.6, 3.4, 0.4), mat_timber)
add_ramp("Ramp_BellTower_Low", tower_x, -9.8, 0.0, width=3.2, run_len=7.0, height=2.1, facing_axis="+Y")
# Stage 2: Ramp from Mid Landing (Y=-3 -> +1.5 along West side? No, go straight North into Deck!)
# Actually keep it super clean: South ramp -> Mid Landing at Y=-5 (Z=2.1m), then North ramp from Y=+11 -> +4.6 (Z=2.1m) OR second flight up from Mid Landing!
# Let's make a clean switchback on the West wall side:
# Ground -> Mid Landing at (-23.0, -5.2, Z=2.1m) via ramp from Y=-12.2..-6.8
# Wait: Mid Landing at (-23.0, -5.2) is right next to BellTower_Deck (-23.0, 0.0, Z=4.2m)!
# Let's connect them with a gentle ramp along X or Y: place Mid Landing at (-23.0, -7.2, Z=2.1m) and second ramp from Y=-5.6..-2.9 up to Deck Z=4.2m!
# Better yet, let's reposition cleanly without overlapping!
for obj in list(bpy.data.objects):
    if obj.name.startswith("BellTower_MidLanding") or obj.name.startswith("COL_BellTower_MidLanding") or obj.name.startswith("Ramp_BellTower_Low") or obj.name.startswith("COL_Ramp_BellTower_Low"):
        bpy.data.objects.remove(obj, do_unlink=True)

# Clean South-to-North staircase/ramp climb into Bell Tower:
# Ramp 1 (South): climbs along +Y from Y=-15.5 to Y=-9.5 (height 0 -> 2.1m) at X=-23.0
add_ramp("Ramp_Tower_Lower", -23.0, -12.5, 0.0, width=3.4, run_len=6.0, height=2.1, facing_axis="+Y")
# Mid Landing platform: Y=-9.5 to -7.3 (Z=2.1m)
add_box("Tower_Landing_Mid", (-23.0, -8.4, 1.9), (3.8, 2.2, 0.4), mat_timber)
# Ramp 2 (Upper): climbs along +Y from Y=-7.3 to Y=-2.9 (height 2.1 -> 4.2m) right onto BellTower_Deck!
add_ramp("Ramp_Tower_Upper", -23.0, -5.1, 2.1, width=3.4, run_len=4.4, height=2.1, facing_axis="+Y")
# Also a fast North drop-down / flank ramp on the North side (Y=+2.9 to +12.5) so you can rotate BOTH ways!
add_ramp("Ramp_Tower_NorthExit", -23.0, 7.7, 0.0, width=3.2, run_len=9.6, height=4.2, facing_axis="-Y")

# Natural West Lane cover (hay bales, wine barrels, stone fence)
add_hay_bales("Hay_West_Mid", -17.5, -2.5, math.radians(12))
add_barrel_cluster("Barrels_West_N", -18.5, 11.5)
add_barrel_cluster("Barrels_West_S", -18.5, -14.5)

# ===========================================================================
# 6. EAST LANE — ELEVATED WOODEN BALCONY WALK & VILLAGE WELL
# ===========================================================================
# Elevated Wooden Balcony Deck along outer East Lane (X = +22.5, Y = -6..+6, Z = 2.6m)
add_box("EastBalcony_Deck", (22.5, 0.0, 2.4), (5.0, 12.0, 0.4), mat_timber)
# Balcony railing facing Center (+West side) with peek gap in middle
add_box("EastBalcony_Rail_N", (20.15, 3.8, 3.15), (0.3, 4.0, 1.1), mat_timber)
add_box("EastBalcony_Rail_S", (20.15, -3.8, 3.15), (0.3, 4.0, 1.1), mat_timber)
# Support pillars underneath balcony (players can fight under the arcade!)
add_box("EastBalcony_Post1", (20.3, -5.5, 1.1), (0.55, 0.55, 2.2), mat_timber)
add_box("EastBalcony_Post2", (20.3, 5.5, 1.1), (0.55, 0.55, 2.2), mat_timber)
add_box("EastBalcony_Post3", (24.6, -5.5, 1.1), (0.55, 0.55, 2.2), mat_timber)
add_box("EastBalcony_Post4", (24.6, 5.5, 1.1), (0.55, 0.55, 2.2), mat_timber)

# Smooth ramps on both South & North ends up onto the East Balcony
add_ramp("Ramp_EastBalcony_S", 22.5, -9.25, 0.0, width=3.8, run_len=6.5, height=2.6, facing_axis="+Y")
add_ramp("Ramp_EastBalcony_N", 22.5, 9.25, 0.0, width=3.8, run_len=6.5, height=2.6, facing_axis="-Y")

# Village Well + Cart + Hay Bales in East Lane
add_cylinder("Village_Well", (16.8, 0.0, 0.65), 1.15, 1.3, mat_stone_wall, verts=14, with_collider=True)
add_box("Well_Roof", (16.8, 0.0, 2.85), (2.4, 2.4, 0.35), mat_cork_roof, with_collider=False)
add_hay_bales("Hay_East_S", 18.2, -15.5, math.radians(-18))
add_barrel_cluster("Barrels_East_N", 18.0, 15.2)

# Wooden Carts in North & South courtyards for instant silhouette charm & cover
add_box("Cart_South_Body", (-7.5, -18.0, 0.65), (3.0, 1.6, 1.0), mat_timber, with_collider=True, rot_euler=(0, 0, math.radians(15)))
add_box("Cart_North_Body", (7.5, 18.0, 0.65), (3.0, 1.6, 1.0), mat_timber, with_collider=True, rot_euler=(0, 0, math.radians(-15)))

# ===========================================================================
# 7. NAMED EMPTIES: Spawns, Cover Anchors, Objective Zones
# ===========================================================================
add_empty("SPAWN_CRATE_01", (0.0, -19.5, 1.0))      # South Plaza Center (Player default spawn)
add_empty("SPAWN_CRATE_02", (0.0, 19.5, 1.0))       # North Plaza Center
add_empty("SPAWN_CRATE_03", (-14.5, -19.5, 1.0))    # South-West Alley Spawn
add_empty("SPAWN_CRATE_04", (14.5, 19.5, 1.0))      # North-East Alley Spawn
add_empty("SPAWN_CRATE_05", (-18.0, 18.5, 1.0))     # North-West Flank Spawn
add_empty("SPAWN_CRATE_06", (18.0, -18.5, 1.0))     # South-East Flank Spawn

add_empty("COVER_01", (0.0, -4.4, 0.0))             # Fountain South Rim
add_empty("COVER_02", (0.0, 4.4, 0.0))              # Fountain North Rim
add_empty("COVER_03", (-6.2, -5.6, 0.0))            # SW Market Stall
add_empty("COVER_04", (6.2, 5.6, 0.0))              # NE Market Stall
add_empty("COVER_05", (-16.2, -2.5, 0.0))           # West Hay Bales
add_empty("COVER_06", (16.8, -1.8, 0.0))            # East Village Well
add_empty("COVER_07", (-21.0, 0.0, 4.2))            # Bell Tower Perch
add_empty("COVER_08", (21.2, 0.0, 2.6))             # East Balcony Perch

add_empty("OBJ_FOUNTAIN", (0.0, 0.0, 1.4))
add_empty("OBJ_BELL_TOWER", (-23.0, 0.0, 4.2))

# ===========================================================================
# 8. EXPORT DRACO-COMPRESSED GLB (< 5 MB)
# ===========================================================================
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
print(f"[build_village_square_greybox] Exported Draco GLB: {EXPORT_PATH} ({size_kb:.1f} KB, objects={len(bpy.data.objects)})")

# ===========================================================================
# 9. RENDER TOP-DOWN & ISOMETRIC PREVIEWS FOR USER APPROVAL
# ===========================================================================
for obj in list(bpy.data.objects):
    if obj.name.startswith("COL_"):
        obj.hide_render = True
        obj.hide_viewport = True

light_data = bpy.data.lights.new("WarmSun", type="SUN")
light_data.energy = 3.4
light_data.color = (1.0, 0.94, 0.84)
light = bpy.data.objects.new("WarmSun", light_data)
bpy.context.collection.objects.link(light)
light.rotation_euler = (math.radians(38), math.radians(15), math.radians(30))

world = bpy.context.scene.world or bpy.data.worlds.new("VillageWorld")
bpy.context.scene.world = world
world.use_nodes = True
bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
if bg:
    bg.inputs["Color"].default_value = (0.52, 0.78, 0.98, 1.0)
    bg.inputs["Strength"].default_value = 0.85

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 16
scene.cycles.use_denoising = True
scene.render.resolution_x = 960
scene.render.resolution_y = 760

def render_view(out_path, cam_loc, target_loc, ortho_scale=None):
    cam_data = bpy.data.cameras.new("PreviewCam")
    if ortho_scale:
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = ortho_scale
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = Vector(cam_loc)
    direction = Vector(target_loc) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)

render_view(PREVIEW_TOPDOWN, (0.0, -0.01, 58.0), (0.0, 0.0, 0.0), ortho_scale=68.0)
render_view(PREVIEW_ISO, (28.0, -44.0, 34.0), (0.0, 0.0, 1.0))
print(f"[build_village_square_greybox] Saved previews to {PREVIEW_DIR}")

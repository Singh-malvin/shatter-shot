"""
Blender 5.3 script: Build the GRAND REWORKED Village Square GREYBOX live in Blender.

Scale & Design:
  - Playable village: ~280m (N-S) x 240m (E-W), surrounded by sculpted natural hills,
    forest edge, fields, and an eastern river (~380m x 340m terrain total) — NO box walls!
  - Spawn-to-spawn run time: ~45–55 seconds at bottle walk speed across cobblestone streets.
  - 3 Competitive Lanes:
      * WEST LANE:   Church Hill, enterable Stone Church & 27m Church Bell Tower sniper perch
      * CENTER LANE: Spacious Market Square (48m x 52m), multi-tiered Fountain, spaced stalls
      * EAST LANE:   Winding Small River, Arched Stone Bridge + 2 footbridges, Riverfront & Gardens
  - Varied 2- and 3-storey village buildings (gabled, hipped, L-shaped, balconies), 4 with
    ENTERABLE ground floors for indoor flanking and close-quarters fights.
  - Real cover shapes: wooden carts with wheels, low stone walls, stacked crates, hay bales,
    barrels, market stalls, wooden fences, and village wells.
  - Safe for live Blender MCP (never calls read_factory_settings).
"""
import math
import os
import random
import bpy
import bmesh
from mathutils import Vector

REPO_ROOT = "/Users/singh_ma/.gemini/antigravity/scratch/shatter-shot"
PREVIEW_DIR = os.path.join(REPO_ROOT, "docs", "maps")
os.makedirs(PREVIEW_DIR, exist_ok=True)


def clear_scene_safely():
    if bpy.context.active_object and bpy.context.active_object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act)
    for col in list(bpy.data.collections):
        bpy.data.collections.remove(col)


def get_or_create_collection(name):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c


def make_mat(name, color, roughness=0.80, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    mat.diffuse_color = (*color, 1.0)
    return mat


# ---------------------------------------------------------------------------
# Mathematical sculpted terrain heightfield (uneven hills, church rise, river valley)
# ---------------------------------------------------------------------------
def river_center_x(y):
    """Meandering small river running N-S along the East side of the village."""
    return 72.0 + math.sin(y * 0.022) * 11.0 + math.cos(y * 0.011) * 5.0


def terrain_height(x, y):
    # Base gentle organic rolling undulation
    h = 0.45 * math.sin(x * 0.032) * math.cos(y * 0.028)

    # Keep central market square fairly level (radius ~36m around origin)
    r_center = math.hypot(x, y)
    center_flat = max(0.0, min(1.0, (r_center - 28.0) / 22.0))
    h *= center_flat

    # Gentle rise up to West Church Hill around (-62, 6)
    d_church = math.hypot((x + 62.0) / 38.0, (y - 6.0) / 48.0)
    if d_church < 1.35:
        t = max(0.0, 1.0 - d_church / 1.35)
        h += 3.6 * (t * t * (3.0 - 2.0 * t))

    # Gentle North agricultural hillside & South garden rise
    if y > 78.0:
        t = min(1.0, (y - 78.0) / 55.0)
        h += 2.8 * (t * t)
    elif y < -78.0:
        t = min(1.0, (-78.0 - y) / 55.0)
        h += 2.2 * (t * t)

    # Carved eastern river channel
    rx = river_center_x(y)
    dist_river = abs(x - rx)
    if dist_river < 14.0:
        t = max(0.0, 1.0 - dist_river / 14.0)
        # Smooth V/U riverbed dip down to -2.6m
        h -= 2.8 * (t * t * (3.0 - 2.0 * t))

    # Natural steep perimeter hills framing the village (NO box walls!)
    # Playable village spans X: [-108, +106], Y: [-132, +132]
    edge_x = max(0.0, abs(x) - 106.0)
    edge_y = max(0.0, abs(y) - 130.0)
    edge = math.hypot(edge_x, edge_y)
    if edge > 0.0:
        h += min(22.0, (edge * 0.28) + (edge * edge) * 0.0045)

    return h


def build_village_greybox():
    clear_scene_safely()

    col_env = get_or_create_collection("01_Terrain_Streets")
    col_bld = get_or_create_collection("02_Buildings_Landmarks")
    col_cov = get_or_create_collection("03_Cover_Props")
    col_nat = get_or_create_collection("04_Nature_Boundary")
    col_emp = get_or_create_collection("05_Empties_Spawns")
    col_col = get_or_create_collection("06_Colliders")

    # Readable architectural greybox materials
    mat_grass = make_mat("GB_Grass", (0.36, 0.54, 0.27), 0.92)
    mat_field = make_mat("GB_CropField", (0.58, 0.56, 0.30), 0.92)
    mat_cobble = make_mat("GB_Cobblestone", (0.56, 0.54, 0.50), 0.86)
    mat_plaza = make_mat("GB_PlazaStone", (0.68, 0.65, 0.58), 0.84)
    mat_dirt = make_mat("GB_DirtPath", (0.52, 0.42, 0.30), 0.92)
    mat_water = make_mat("GB_RiverWater", (0.16, 0.48, 0.68), 0.16)
    mat_stone = make_mat("GB_WeatheredStone", (0.52, 0.52, 0.51), 0.86)
    mat_stone_dark = make_mat("GB_DarkStone", (0.36, 0.37, 0.39), 0.86)

    mat_plaster_1 = make_mat("GB_PlasterCream", (0.86, 0.81, 0.72), 0.85)
    mat_plaster_2 = make_mat("GB_PlasterOchre", (0.84, 0.72, 0.54), 0.85)
    mat_plaster_3 = make_mat("GB_PlasterSage", (0.74, 0.78, 0.70), 0.85)
    mat_plaster_4 = make_mat("GB_PlasterRose", (0.82, 0.68, 0.62), 0.85)

    mat_roof_terra = make_mat("GB_RoofTerracotta", (0.68, 0.30, 0.20), 0.78)
    mat_roof_slate = make_mat("GB_RoofSlate", (0.30, 0.34, 0.40), 0.74)
    mat_roof_cork = make_mat("GB_RoofCork", (0.62, 0.42, 0.24), 0.84)
    mat_timber = make_mat("GB_AgedTimber", (0.40, 0.26, 0.16), 0.82)
    mat_wood_light = make_mat("GB_CrateWood", (0.66, 0.48, 0.28), 0.78)
    mat_hay = make_mat("GB_HayBale", (0.84, 0.68, 0.26), 0.92)
    mat_barrel = make_mat("GB_Barrel", (0.46, 0.25, 0.14), 0.76)

    mat_awning_red = make_mat("GB_AwningRed", (0.76, 0.22, 0.20), 0.76)
    mat_awning_blue = make_mat("GB_AwningBlue", (0.20, 0.44, 0.72), 0.76)
    mat_awning_green = make_mat("GB_AwningGreen", (0.22, 0.56, 0.36), 0.76)
    mat_awning_gold = make_mat("GB_AwningGold", (0.84, 0.64, 0.18), 0.76)

    mat_trunk = make_mat("GB_TreeTrunk", (0.30, 0.20, 0.12), 0.90)
    mat_foliage_1 = make_mat("GB_FoliageOak", (0.20, 0.44, 0.18), 0.88)
    mat_foliage_2 = make_mat("GB_FoliagePine", (0.14, 0.32, 0.16), 0.88)
    mat_bell = make_mat("GB_BellGold", (0.90, 0.72, 0.22), 0.32, metallic=0.72)
    mat_col = make_mat("GB_Collider", (0.1, 0.9, 0.1), 1.0)

    def link_obj(obj, collection):
        for c in list(obj.users_collection):
            c.objects.unlink(obj)
        collection.objects.link(obj)

    def make_box(name, center, size, mat, collection, rot=(0, 0, 0), collider=True):
        mesh = bpy.data.meshes.new(f"Mesh_{name}")
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(name, mesh)
        obj.location = center
        obj.scale = size
        obj.rotation_euler = rot
        obj.data.materials.append(mat)
        link_obj(obj, collection)

        if collider:
            cmesh = mesh.copy()
            cmesh.name = f"Mesh_COL_{name}"
            cobj = bpy.data.objects.new(f"COL_{name}", cmesh)
            cobj.location = center
            cobj.scale = size
            cobj.rotation_euler = rot
            cobj.data.materials.clear()
            cobj.data.materials.append(mat_col)
            link_obj(cobj, col_col)
        return obj

    def make_cyl(name, center, radius, depth, mat, collection, verts=14, rot=(0, 0, 0), collider=True):
        mesh = bpy.data.meshes.new(f"Mesh_{name}")
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=radius, radius2=radius, depth=depth)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(name, mesh)
        obj.location = center
        obj.rotation_euler = rot
        obj.data.materials.append(mat)
        link_obj(obj, collection)

        if collider:
            cmesh = mesh.copy()
            cmesh.name = f"Mesh_COL_{name}"
            cobj = bpy.data.objects.new(f"COL_{name}", cmesh)
            cobj.location = center
            cobj.rotation_euler = rot
            cobj.data.materials.clear()
            cobj.data.materials.append(mat_col)
            link_obj(cobj, col_col)
        return obj

    def make_ramp(name, x, y, z_base, width, run_len, height, yaw, mat, collection, collider=True):
        def build(oname, use_mat, target_col):
            mesh = bpy.data.meshes.new(f"Mesh_{oname}")
            bm = bmesh.new()
            hw, hl = width * 0.5, run_len * 0.5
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
            o = bpy.data.objects.new(oname, mesh)
            o.location = (x, y, z_base)
            o.rotation_euler = (0, 0, yaw)
            o.data.materials.append(use_mat)
            link_obj(o, target_col)
            return o
        vis = build(name, mat, collection)
        if collider:
            build(f"COL_{name}", mat_col, col_col)
        return vis

    # =========================================================================
    # 1. SCULPTED UNEVEN TERRAIN (380m x 340m) + NATURAL RIVER WATER
    # =========================================================================
    def build_terrain():
        mesh = bpy.data.meshes.new("Mesh_VillageTerrain")
        bm = bmesh.new()
        nx, ny = 84, 76
        w, l = 360.0, 380.0
        verts_grid = []
        for iy in range(ny + 1):
            row = []
            y = -l * 0.5 + (l * iy / ny)
            for ix in range(nx + 1):
                x = -w * 0.5 + (w * ix / nx)
                row.append(bm.verts.new((x, y, terrain_height(x, y))))
            verts_grid.append(row)
        for iy in range(ny):
            for ix in range(nx):
                bm.faces.new((
                    verts_grid[iy][ix],
                    verts_grid[iy][ix + 1],
                    verts_grid[iy + 1][ix + 1],
                    verts_grid[iy + 1][ix],
                ))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        for p in mesh.polygons:
            p.use_smooth = True
        obj = bpy.data.objects.new("Terrain_Village", mesh)
        obj.data.materials.append(mat_grass)
        link_obj(obj, col_env)

        # Low-poly matching terrain collider
        cmesh = bpy.data.meshes.new("Mesh_COL_Terrain")
        cbm = bmesh.new()
        cnx, cny = 44, 42
        cgrid = []
        for iy in range(cny + 1):
            row = []
            y = -l * 0.5 + (l * iy / cny)
            for ix in range(cnx + 1):
                x = -w * 0.5 + (w * ix / cnx)
                row.append(cbm.verts.new((x, y, terrain_height(x, y))))
            cgrid.append(row)
        for iy in range(cny):
            for ix in range(cnx):
                cbm.faces.new((cgrid[iy][ix], cgrid[iy][ix + 1], cgrid[iy + 1][ix + 1], cgrid[iy + 1][ix]))
        bmesh.ops.recalc_face_normals(cbm, faces=cbm.faces)
        cbm.to_mesh(cmesh)
        cbm.free()
        cobj = bpy.data.objects.new("COL_Terrain_Village", cmesh)
        cobj.data.materials.append(mat_col)
        link_obj(cobj, col_col)

    build_terrain()

    # Shimmering winding river strip along East Valley (Z = -1.25m)
    def build_river_ribbon():
        mesh = bpy.data.meshes.new("Mesh_VillageRiver")
        bm = bmesh.new()
        steps = 48
        half_w = 10.5
        prev = None
        for i in range(steps + 1):
            y = -155.0 + (310.0 * i / steps)
            cx = river_center_x(y)
            vL = bm.verts.new((cx - half_w, y, -1.25))
            vR = bm.verts.new((cx + half_w, y, -1.25))
            if prev:
                bm.faces.new((prev[0], prev[1], vR, vL))
            prev = (vL, vR)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new("River_Water", mesh)
        obj.data.materials.append(mat_water)
        link_obj(obj, col_env)

    build_river_ribbon()

    # =========================================================================
    # 2. DRAPED COBBLESTONE STREETS, PLAZA, BACK ALLEYS & DIRT PATHS
    # =========================================================================
    def add_road_strip(name, points, width, mat, z_bias=0.08):
        """Build a clean road ribbon draped smoothly over terrain_height(x, y)."""
        mesh = bpy.data.meshes.new(f"Mesh_{name}")
        bm = bmesh.new()
        sampled = []
        for i in range(len(points) - 1):
            p0 = Vector(points[i])
            p1 = Vector(points[i + 1])
            seg_len = (p1 - p0).length
            n_sub = max(2, int(seg_len / 5.0))
            for s in range(n_sub if i < len(points) - 2 else n_sub + 1):
                t = s / n_sub
                sampled.append(p0.lerp(p1, t))

        rings = []
        for i, p in enumerate(sampled):
            if i == 0:
                tang = (sampled[1] - sampled[0]).normalized()
            elif i == len(sampled) - 1:
                tang = (sampled[-1] - sampled[-2]).normalized()
            else:
                tang = (sampled[i + 1] - sampled[i - 1]).normalized()
            perp = Vector((-tang.y, tang.x)) * (width * 0.5)
            pL = p - perp
            pR = p + perp
            vL = bm.verts.new((pL.x, pL.y, terrain_height(pL.x, pL.y) + z_bias))
            vC = bm.verts.new((p.x, p.y, terrain_height(p.x, p.y) + z_bias))
            vR = bm.verts.new((pR.x, pR.y, terrain_height(pR.x, pR.y) + z_bias))
            rings.append((vL, vC, vR))

        for i in range(len(rings) - 1):
            aL, aC, aR = rings[i]
            bL, bC, bR = rings[i + 1]
            bm.faces.new((aL, aC, bC, bL))
            bm.faces.new((aC, aR, bR, bC))

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(name, mesh)
        obj.data.materials.append(mat)
        link_obj(obj, col_env)

    # Central Grand Cobblestone Market Square Plaza (52m x 56m)
    plaza_mesh = bpy.data.meshes.new("Mesh_MarketPlaza")
    pbm = bmesh.new()
    px_n, py_n = 16, 16
    pgrid = []
    for iy in range(py_n + 1):
        row = []
        y = -28.0 + 56.0 * iy / py_n
        for ix in range(px_n + 1):
            x = -26.0 + 52.0 * ix / px_n
            row.append(pbm.verts.new((x, y, terrain_height(x, y) + 0.11)))
        pgrid.append(row)
    for iy in range(py_n):
        for ix in range(px_n):
            pbm.faces.new((pgrid[iy][ix], pgrid[iy][ix + 1], pgrid[iy + 1][ix + 1], pgrid[iy + 1][ix]))
    bmesh.ops.recalc_face_normals(pbm, faces=pbm.faces)
    pbm.to_mesh(plaza_mesh)
    pbm.free()
    plaza_obj = bpy.data.objects.new("Market_Square_Plaza", plaza_mesh)
    plaza_obj.data.materials.append(mat_plaza)
    link_obj(plaza_obj, col_env)

    # Main Center Avenue (South Spawn -> Market Square -> North Spawn)
    add_road_strip("Street_Center_South", [(0, -126), (-3, -84), (0, -28)], 12.0, mat_cobble)
    add_road_strip("Street_Center_North", [(0, 28), (4, 82), (0, 126)], 12.0, mat_cobble)

    # West Lane — Church Street + Scenic Forest Back Alley
    add_road_strip("Street_West_Main", [(0, -118), (-42, -98), (-56, -54), (-44, 6), (-56, 56), (-42, 98), (0, 118)], 9.5, mat_cobble)
    add_road_strip("Alley_West_Forest", [(-68, -88), (-88, -42), (-90, 12), (-86, 58), (-66, 94)], 6.0, mat_dirt)

    # East Lane — Riverfront Promenade + East Bank Garden/Field Path
    add_road_strip("Street_East_Promenade", [(0, -118), (42, -96), (52, -52), (50, 0), (54, 52), (44, 96), (0, 118)], 9.5, mat_cobble)
    add_road_strip("Path_East_Bank", [(48, -68), (92, -62), (96, 0), (94, 64), (50, 70)], 6.5, mat_dirt)

    # Cross-Streets & Connector Alleys linking all 3 lanes cleanly!
    add_road_strip("Cross_Mid_West", [(-52, 2), (-26, 0)], 9.0, mat_cobble)
    add_road_strip("Cross_Mid_East", [(26, 0), (96, 0)], 9.0, mat_cobble)
    add_road_strip("Alley_South_Link", [(-56, -56), (0, -60), (52, -56)], 6.5, mat_cobble)
    add_road_strip("Alley_North_Link", [(-56, 56), (0, 60), (52, 56)], 6.5, mat_cobble)

    # Agricultural crop field patches in North village edge (visual landmarks)
    for fx, fy, fw, fl in [(-54, 112, 34, 22), (52, 114, 36, 22), (-78, 96, 22, 20)]:
        fz = terrain_height(fx, fy)
        make_box(f"Field_Patch_{fx}_{fy}", (fx, fy, fz - 0.1), (fw, fl, 0.35), mat_field, col_env, collider=False)

    # =========================================================================
    # 3. THREE BRIDGES OVER THE EASTERN RIVER (Arched Main Stone Bridge + 2 Footbridges)
    # =========================================================================
    def add_bridge(name, y_pos, width, is_stone=True):
        cx = river_center_x(y_pos)
        span = 26.0
        deck_z = 0.65 if is_stone else 0.15
        deck_mat = mat_stone if is_stone else mat_timber
        # Main deck + smooth approach ramps on both banks
        make_box(f"{name}_Deck", (cx, y_pos, deck_z - 0.35), (span * 0.65, width, 0.7), deck_mat, col_bld, collider=True)
        # Side stone/timber parapets (waist-high cover while crossing!)
        for sy in (-width * 0.46, width * 0.46):
            make_box(f"{name}_Rail_{sy:.1f}", (cx, y_pos + sy, deck_z + 0.65), (span * 0.72, 0.65, 1.3), deck_mat, col_bld, collider=True)
        # West & East bridge approach ramps flush to banks
        z_w = terrain_height(cx - span * 0.52, y_pos)
        z_e = terrain_height(cx + span * 0.52, y_pos)
        make_ramp(f"{name}_ApproachW", cx - span * 0.42, y_pos, min(z_w, deck_z - 0.2), width, 6.5, max(0.3, deck_z - z_w + 0.2), -math.pi * 0.5, deck_mat, col_bld)
        make_ramp(f"{name}_ApproachE", cx + span * 0.42, y_pos, min(z_e, deck_z - 0.2), width, 6.5, max(0.3, deck_z - z_e + 0.2), math.pi * 0.5, deck_mat, col_bld)
        # Support piers into riverbed
        for px in (-5.5, 5.5):
            make_box(f"{name}_Pier_{px:.0f}", (cx + px, y_pos, -1.4), (1.8, width * 0.9, 3.2), mat_stone_dark, col_bld, collider=False)

    add_bridge("Bridge_MainStone", 0.0, 9.2, is_stone=True)
    add_bridge("Bridge_SouthFoot", -64.0, 6.2, is_stone=False)
    add_bridge("Bridge_NorthFoot", 64.0, 6.2, is_stone=False)

    # =========================================================================
    # 4. CENTRAL CONTESTED LANDMARK — MULTI-TIERED VILLAGE FOUNTAIN (OBJ_FOUNTAIN)
    # =========================================================================
    fz0 = terrain_height(0, 0)
    make_cyl("Fountain_StepBase", (0, 0, fz0 + 0.25), 6.2, 0.5, mat_stone, col_bld, verts=12, collider=True)
    make_cyl("Fountain_BasinRim", (0, 0, fz0 + 0.95), 5.2, 1.25, mat_stone, col_bld, verts=16, collider=True)
    make_cyl("Fountain_WaterPool", (0, 0, fz0 + 1.25), 4.5, 0.35, mat_water, col_bld, verts=16, collider=False)
    make_cyl("Fountain_Pedestal", (0, 0, fz0 + 2.6), 1.45, 3.2, mat_stone_dark, col_bld, verts=12, collider=True)
    make_cyl("Fountain_MidBowl", (0, 0, fz0 + 3.8), 2.55, 0.65, mat_stone, col_bld, verts=14, collider=True)
    make_cyl("Fountain_TopSpire", (0, 0, fz0 + 5.2), 0.72, 2.4, mat_stone_dark, col_bld, verts=10, collider=False)

    # =========================================================================
    # 5. MAIN LANDMARK & SNIPER PERCH — ST. CORK'S VILLAGE CHURCH & BELL TOWER
    # =========================================================================
    def build_church_and_bell_tower(cx, cy):
        cz = terrain_height(cx, cy)
        # Raised stone church terrace plinth
        make_box("Church_Terrace", (cx, cy, cz - 0.6), (32.0, 22.0, 2.2), mat_stone_dark, col_bld, collider=True)
        floor_z = cz + 0.5

        # Enterable Stone Church Nave (22m E-W x 14m N-S, 10.5m wall height, wide portals E, N, S!)
        # West altar end wall (solid)
        make_box("Church_Wall_West", (cx - 10.5, cy, floor_z + 5.2), (1.2, 14.0, 10.4), mat_stone, col_bld)
        # East front facade facing Market Square with wide arched entry (4.4m gap in center!)
        make_box("Church_Wall_East_N", (cx + 10.5, cy + 4.6, floor_z + 5.2), (1.2, 4.8, 10.4), mat_stone, col_bld)
        make_box("Church_Wall_East_S", (cx + 10.5, cy - 4.6, floor_z + 5.2), (1.2, 4.8, 10.4), mat_stone, col_bld)
        make_box("Church_Wall_East_Lintel", (cx + 10.5, cy, floor_z + 7.8), (1.2, 4.6, 5.2), mat_stone, col_bld)
        # North & South side walls with flank side doorways (4m gaps!)
        for sy, label in ((7.0, "N"), (-7.0, "S")):
            make_box(f"Church_Wall_{label}_W", (cx - 5.5, cy + sy, floor_z + 5.2), (9.5, 1.1, 10.4), mat_stone, col_bld)
            make_box(f"Church_Wall_{label}_E", (cx + 6.2, cy + sy, floor_z + 5.2), (8.2, 1.1, 10.4), mat_stone, col_bld)
            make_box(f"Church_Wall_{label}_Lintel", (cx + 0.8, cy + sy, floor_z + 7.8), (4.6, 1.1, 5.2), mat_stone, col_bld)

        # Interior stone pillars (CQB cover inside the church!)
        for px in (-4.5, 3.5):
            for py in (-3.2, 3.2):
                make_cyl(f"Church_Pillar_{px:.0f}_{py:.0f}", (cx + px, cy + py, floor_z + 5.0), 0.65, 10.0, mat_stone_dark, col_bld, verts=10)

        # Steep pitched slate Nave roof
        mesh = bpy.data.meshes.new("Mesh_Church_Roof")
        bm = bmesh.new()
        hx, hy, rh = 11.8, 7.9, 5.8
        v0, v1 = bm.verts.new((-hx, -hy, 0)), bm.verts.new((hx, -hy, 0))
        v2, v3 = bm.verts.new((hx, hy, 0)), bm.verts.new((-hx, hy, 0))
        r0, r1 = bm.verts.new((-hx, 0, rh)), bm.verts.new((hx, 0, rh))
        bm.faces.new((v0, v1, r1, r0))
        bm.faces.new((v2, v3, r0, r1))
        bm.faces.new((v3, v0, r0))
        bm.faces.new((v1, v2, r1))
        bm.faces.new((v0, v3, v2, v1))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        roof = bpy.data.objects.new("Church_Nave_Roof", mesh)
        roof.location = (cx, cy, floor_z + 10.4)
        roof.data.materials.append(mat_roof_slate)
        link_obj(roof, col_bld)

        # SOARING CHURCH BELL TOWER (East-North corner overlooking Market Square & Fountain!)
        tx, ty = cx + 11.5, cy + 8.5
        tower_deck_z = floor_z + 9.2  # ~13.3m world Z sniper perch!
        # Lower stone shaft up to sniper perch
        make_box("BellTower_Shaft_Base", (tx, ty, floor_z + 4.5), (7.4, 7.4, 9.0), mat_stone, col_bld)
        # Sniper Balcony Deck (8.8m x 8.8m overhanging wooden/stone belfry floor)
        make_box("BellTower_SniperDeck", (tx, ty, tower_deck_z), (9.0, 9.0, 0.55), mat_timber, col_bld)
        # Parapet walls with clear sniper embrasures facing Market Square (+X & -Y)
        make_box("BellTower_Rail_W", (tx - 4.2, ty, tower_deck_z + 0.85), (0.55, 8.6, 1.3), mat_stone, col_bld)
        make_box("BellTower_Rail_N", (tx, ty + 4.2, tower_deck_z + 0.85), (8.6, 0.55, 1.3), mat_stone, col_bld)
        make_box("BellTower_Rail_E_S", (tx + 4.2, ty - 2.6, tower_deck_z + 0.85), (0.55, 3.0, 1.3), mat_stone, col_bld)
        make_box("BellTower_Rail_E_N", (tx + 4.2, ty + 2.6, tower_deck_z + 0.85), (0.55, 3.0, 1.3), mat_stone, col_bld)
        # Open belfry corner columns + golden bell + steep octagonal spire (total height ~27m!)
        for bx in (-3.2, 3.2):
            for by in (-3.2, 3.2):
                make_box(f"BellTower_Col_{bx:.0f}_{by:.0f}", (tx + bx, ty + by, tower_deck_z + 3.8), (0.9, 0.9, 7.4), mat_stone_dark, col_bld)
        make_cyl("BellTower_GoldenBell", (tx, ty, tower_deck_z + 5.2), 1.3, 1.8, mat_bell, col_bld, verts=12, collider=False)

        spire_mesh = bpy.data.meshes.new("Mesh_BellTower_Spire")
        sbm = bmesh.new()
        bmesh.ops.create_cone(sbm, cap_ends=True, segments=8, radius1=4.8, radius2=0.18, depth=10.5)
        sbm.to_mesh(spire_mesh)
        sbm.free()
        spire = bpy.data.objects.new("BellTower_Spire", spire_mesh)
        spire.location = (tx, ty, tower_deck_z + 12.6)
        spire.data.materials.append(mat_roof_slate)
        link_obj(spire, col_bld)

        # Clean walkable 2-stage stone/timber ramp climbing from Church Courtyard up to Bell Tower Sniper Deck!
        # Stage 1: South-side ramp along North wall of church from X = tx-15 to tx-4 (Z: floor_z -> floor_z + 4.6)
        make_ramp("Ramp_ChurchTower_1", tx - 10.5, ty + 2.2, floor_z, 3.8, 12.0, 4.6, -math.pi * 0.5, mat_timber, col_bld)
        make_box("Landing_ChurchTower_Mid", (tx - 2.6, ty + 5.4, floor_z + 4.4), (5.0, 6.2, 0.45), mat_timber, col_bld)
        # Stage 2: Ramp climbing up into the South-West side of Sniper Deck!
        make_ramp("Ramp_ChurchTower_2", tx + 3.2, ty + 6.4, floor_z + 4.6, 3.6, 11.2, 4.6, -math.pi * 0.5, mat_timber, col_bld)
        make_box("Landing_ChurchTower_Top", (tx + 9.2, ty + 3.2, tower_deck_z), (3.4, 7.2, 0.45), mat_timber, col_bld)

        # Front wide stone steps up onto Church Terrace facing Market Square
        make_ramp("Steps_Church_Front", cx + 17.5, cy, terrain_height(cx + 19.0, cy), 8.0, 4.5, max(0.4, floor_z - terrain_height(cx + 19.0, cy)), math.pi * 0.5, mat_stone, col_bld)

    build_church_and_bell_tower(-66.0, 6.0)

    # =========================================================================
    # 6. VARIED 2- & 3-STOREY VILLAGE BUILDINGS (4 WITH ENTERABLE GROUND FLOORS!)
    # =========================================================================
    def add_roof(name, cx, cy, z_base, sx, sy, rh, roof_style, roof_mat, rot_z=0.0):
        mesh = bpy.data.meshes.new(f"Mesh_{name}")
        bm = bmesh.new()
        oh = 0.75
        hx, hy = sx * 0.5 + oh, sy * 0.5 + oh
        v0, v1 = bm.verts.new((-hx, -hy, 0)), bm.verts.new((hx, -hy, 0))
        v2, v3 = bm.verts.new((hx, hy, 0)), bm.verts.new((-hx, hy, 0))
        if roof_style == "hip":
            rx = max(0.5, hx - hy * 0.65) if sx >= sy else 0.3
            ry = max(0.5, hy - hx * 0.65) if sy > sx else 0.3
            if sx >= sy:
                r0, r1 = bm.verts.new((-rx, 0, rh)), bm.verts.new((rx, 0, rh))
                bm.faces.new((v0, v1, r1, r0))
                bm.faces.new((v2, v3, r0, r1))
                bm.faces.new((v3, v0, r0))
                bm.faces.new((v1, v2, r1))
            else:
                r0, r1 = bm.verts.new((0, -ry, rh)), bm.verts.new((0, ry, rh))
                bm.faces.new((v0, r0, r1, v3))
                bm.faces.new((v1, v2, r1, r0))
                bm.faces.new((v0, v1, r0))
                bm.faces.new((v2, v3, r1))
        else:  # gabled
            if sx >= sy:
                r0, r1 = bm.verts.new((-hx, 0, rh)), bm.verts.new((hx, 0, rh))
                bm.faces.new((v0, v1, r1, r0))
                bm.faces.new((v2, v3, r0, r1))
                bm.faces.new((v3, v0, r0))
                bm.faces.new((v1, v2, r1))
            else:
                r0, r1 = bm.verts.new((0, -hy, rh)), bm.verts.new((0, hy, rh))
                bm.faces.new((v0, r0, r1, v3))
                bm.faces.new((v1, v2, r1, r0))
                bm.faces.new((v0, v1, r0))
                bm.faces.new((v2, v3, r1))
        bm.faces.new((v0, v3, v2, v1))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        o = bpy.data.objects.new(name, mesh)
        o.location = (cx, cy, z_base)
        o.rotation_euler = (0, 0, rot_z)
        o.data.materials.append(roof_mat)
        link_obj(o, col_bld)

    def add_townhouse(name, cx, cy, sx, sy, storeys, wall_mat, roof_mat, roof_style="gable", rot_z=0.0, enterable=True, balcony_side=None):
        """Varied 2- to 3-storey bottle-scale townhouse. EVERY building is enterable with wide doors, clean corners, and hillside skirt!"""
        # Sample highest corner around footprint so the interior floor never clips under sloping grass
        sample_pts = [
            (cx, cy),
            (cx - sx * 0.45, cy - sy * 0.45),
            (cx + sx * 0.45, cy - sy * 0.45),
            (cx - sx * 0.45, cy + sy * 0.45),
            (cx + sx * 0.45, cy + sy * 0.45),
        ]
        z_floor = max(terrain_height(px, py) for px, py in sample_pts) + 0.15
        z0 = z_floor
        floor_h = 4.8
        total_h = storeys * floor_h

        cos_r, sin_r = math.cos(rot_z), math.sin(rot_z)
        def to_w(lx, ly, lz):
            return (cx + lx * cos_r - ly * sin_r, cy + lx * sin_r + ly * cos_r, lz)

        if enterable:
            gf_h = floor_h
            t = 0.85
            # Deep stone foundation plinth extending 2.6m down into any hillside slope (no floating corners!)
            make_box(f"{name}_Floor", to_w(0, 0, z0 - 1.25), (sx + 0.4, sy + 0.4, 2.5), mat_cobble, col_bld, rot=(0, 0, rot_z))
            # Smooth wide entry ramps on all 4 doorways so walking into any building on a hill is seamless!
            for lx, ly, rw, ryaw in [
                (0.0, -sy * 0.5 - 1.5, 4.4, 0.0),
                (0.0,  sy * 0.5 + 1.5, 4.4, math.pi),
                (-sx * 0.5 - 1.5, 0.0, 4.4, -math.pi * 0.5),
                ( sx * 0.5 + 1.5, 0.0, 4.4,  math.pi * 0.5),
            ]:
                wx, wy, _ = to_w(lx, ly, z0)
                z_out = terrain_height(wx, wy) - 0.15
                rise = max(0.28, z0 - z_out)
                make_ramp(f"{name}_Step_{lx:.0f}_{ly:.0f}", wx, wy, z_out, rw, 3.2, rise, rot_z + ryaw, mat_stone, col_bld)

            # 4 perimeter walls with wide 4.2m doors on ALL 4 sides & clean non-overlapping corners (zero z-fighting!)
            door_w = min(4.2, min(sx, sy) * 0.36)
            pw = max(1.4, (sx - door_w) * 0.5)
            pl = max(1.4, (sy - door_w) * 0.5 - t)
            for sx_dir in (-1, 1):
                for sy_dir in (-1, 1):
                    # North/South wall segments run full corner width
                    lx1 = sx_dir * (sx * 0.5 - pw * 0.5)
                    ly1 = sy_dir * (sy * 0.5 - t * 0.5)
                    make_box(f"{name}_GF_WallX_{sx_dir}_{sy_dir}", to_w(lx1, ly1, z0 + gf_h * 0.5), (pw, t, gf_h), mat_stone, col_bld, rot=(0, 0, rot_z))
                    # East/West wall segments cleanly inset by `t` so corners NEVER overlap!
                    lx2 = sx_dir * (sx * 0.5 - t * 0.5)
                    ly2 = sy_dir * (sy * 0.5 - t - pl * 0.5)
                    if pl > 0.35:
                        make_box(f"{name}_GF_WallY_{sx_dir}_{sy_dir}", to_w(lx2, ly2, z0 + gf_h * 0.5), (t, pl, gf_h), mat_stone, col_bld, rot=(0, 0, rot_z))
            # Interior ceiling slab + cozy wooden interior props (crate & barrel inside!)
            make_box(f"{name}_Ceiling", to_w(0, 0, z0 + gf_h - 0.15), (sx - 0.4, sy - 0.4, 0.35), mat_timber, col_bld, rot=(0, 0, rot_z))
            make_box(f"{name}_IntTable", to_w(sx * 0.18, sy * 0.16, z0 + 0.65), (2.2, 1.3, 1.3), mat_wood_light, col_cov, rot=(0, 0, rot_z))
            make_cyl(f"{name}_IntBarrel", to_w(-sx * 0.24, -sy * 0.20, z0 + 0.72), 0.56, 1.44, mat_barrel, col_cov, verts=10)

            # Upper storeys above the enterable ground floor
            upper_h = max(4.2, total_h - gf_h)
            make_box(f"{name}_Upper", to_w(0, 0, z0 + gf_h + upper_h * 0.5), (sx + 0.5, sy + 0.5, upper_h), wall_mat, col_bld, rot=(0, 0, rot_z))
        else:
            make_box(f"{name}_Base", to_w(0, 0, z0 + 2.2), (sx, sy, 4.4), mat_stone, col_bld, rot=(0, 0, rot_z))
            upper_h = max(4.2, total_h - 4.4)
            make_box(f"{name}_Upper", to_w(0, 0, z0 + 4.4 + upper_h * 0.5), (sx + 0.45, sy + 0.45, upper_h), wall_mat, col_bld, rot=(0, 0, rot_z))

        # Roof + chunky chimney
        roof_h = 3.6 + storeys * 0.55
        add_roof(f"{name}_Roof", cx, cy, z0 + total_h, sx + 0.5, sy + 0.5, roof_h, roof_style, roof_mat, rot_z)
        make_box(f"{name}_Chimney", to_w(sx * 0.22, -sy * 0.18, z0 + total_h + roof_h * 0.65), (1.4, 1.4, 3.2), mat_stone_dark, col_bld, rot=(0, 0, rot_z), collider=False)

        # Optional playable 2nd-storey wooden balcony + gentle, lip-free ramp staircase!
        if balcony_side in ("E", "W", "N", "S"):
            bz = z0 + floor_h + 0.1
            if balcony_side == "E":
                bx, by = cx + sx * 0.5 + 1.8, cy
                make_box(f"{name}_Balcony", (bx, by, bz), (3.4, sy * 0.82, 0.45), mat_timber, col_bld)
                make_box(f"{name}_BalcRail", (bx + 1.5, by, bz + 0.7), (0.3, sy * 0.78, 1.1), mat_timber, col_bld)
                sz_foot = terrain_height(bx, by - sy * 0.41 - 11.0) - 0.25
                make_ramp(f"{name}_Stair", bx, by - sy * 0.41 - 5.5, sz_foot, 3.0, 11.2, (bz + 0.22) - sz_foot, 0.0, mat_timber, col_bld)
            elif balcony_side == "W":
                bx, by = cx - sx * 0.5 - 1.8, cy
                make_box(f"{name}_Balcony", (bx, by, bz), (3.4, sy * 0.82, 0.45), mat_timber, col_bld)
                make_box(f"{name}_BalcRail", (bx - 1.5, by, bz + 0.7), (0.3, sy * 0.78, 1.1), mat_timber, col_bld)
                sz_foot = terrain_height(bx, by + sy * 0.41 + 11.0) - 0.25
                make_ramp(f"{name}_Stair", bx, by + sy * 0.41 + 5.5, sz_foot, 3.0, 11.2, (bz + 0.22) - sz_foot, math.pi, mat_timber, col_bld)
            elif balcony_side == "N":
                bx, by = cx, cy + sy * 0.5 + 1.8
                make_box(f"{name}_Balcony", (bx, by, bz), (sx * 0.82, 3.4, 0.45), mat_timber, col_bld)
                make_box(f"{name}_BalcRail", (bx, by + 1.5, bz + 0.7), (sx * 0.78, 0.3, 1.1), mat_timber, col_bld)
                sz_foot = terrain_height(bx + sx * 0.41 + 11.0, by) - 0.25
                make_ramp(f"{name}_Stair", bx + sx * 0.41 + 5.5, by, sz_foot, 3.0, 11.2, (bz + 0.22) - sz_foot, math.pi * 0.5, mat_timber, col_bld)
            elif balcony_side == "S":
                bx, by = cx, cy - sy * 0.5 - 1.8
                make_box(f"{name}_Balcony", (bx, by, bz), (sx * 0.82, 3.4, 0.45), mat_timber, col_bld)
                make_box(f"{name}_BalcRail", (bx, by - 1.5, bz + 0.7), (sx * 0.78, 0.3, 1.1), mat_timber, col_bld)
                sz_foot = terrain_height(bx - sx * 0.41 - 11.0, by) - 0.25
                make_ramp(f"{name}_Stair", bx - sx * 0.41 - 5.5, by, sz_foot, 3.0, 11.2, (bz + 0.22) - sz_foot, -math.pi * 0.5, mat_timber, col_bld)

    # 4 CORE MARKET-RING BUILDINGS (ENTERABLE GROUND FLOORS + BALCONIES!)
    add_townhouse("Bld_SW_Bakery",     -34, -40, 15, 18, 2, mat_plaster_2, mat_roof_terra, "hip",   enterable=True, balcony_side="E")
    add_townhouse("Bld_SE_MarketInn",   34, -38, 16, 20, 3, mat_plaster_1, mat_roof_cork,  "gable", enterable=True, balcony_side="W")
    add_townhouse("Bld_NW_Guildhouse", -34,  40, 15, 19, 3, mat_plaster_3, mat_roof_slate, "gable", enterable=True, balcony_side="E")
    add_townhouse("Bld_NE_Warehouse",   36,  40, 17, 18, 2, mat_plaster_4, mat_roof_terra, "hip",   enterable=True, balcony_side="W")

    # MID-LANE SIDE BUILDINGS (Framing wide alleys & street corners — NOT crammed!)
    add_townhouse("Bld_MidW_Cottage",  -36, -12, 12, 13, 2, mat_plaster_1, mat_roof_cork,  "gable")
    add_townhouse("Bld_MidW_Manor",    -36,  16, 13, 14, 3, mat_plaster_4, mat_roof_terra, "hip")
    add_townhouse("Bld_MidE_ShopS",     35, -14, 13, 12, 2, mat_plaster_3, mat_roof_slate, "gable")
    add_townhouse("Bld_MidE_ShopN",     35,  14, 13, 13, 3, mat_plaster_2, mat_roof_cork,  "hip")

    # SOUTH HAMLET CLUSTER (Framing South Spawn courtyard & garden lanes)
    add_townhouse("Bld_South_W1",      -26, -84, 14, 16, 2, mat_plaster_1, mat_roof_terra, "gable", rot_z=0.12)
    add_townhouse("Bld_South_W2",      -58, -76, 13, 14, 2, mat_plaster_3, mat_roof_cork,  "hip",   rot_z=-0.18)
    add_townhouse("Bld_South_E1",       26, -84, 15, 16, 3, mat_plaster_2, mat_roof_slate, "gable", rot_z=-0.10)
    add_townhouse("Bld_South_GateW",   -22, -114, 14, 12, 2, mat_plaster_4, mat_roof_terra, "hip",  rot_z=0.08)
    add_townhouse("Bld_South_GateE",    22, -114, 14, 12, 2, mat_plaster_1, mat_roof_cork,  "gable", rot_z=-0.08)

    # NORTH VILLAGE & FARMSTEAD CLUSTER (Framing North Spawn & crop fields)
    add_townhouse("Bld_North_W1",      -26,  84, 15, 16, 3, mat_plaster_2, mat_roof_slate, "gable", rot_z=-0.10)
    add_townhouse("Bld_North_W2",      -62,  74, 14, 13, 2, mat_plaster_1, mat_roof_terra, "hip",   rot_z=0.15)
    add_townhouse("Bld_North_E1",       26,  84, 14, 16, 2, mat_plaster_3, mat_roof_cork,  "gable", rot_z=0.12)
    add_townhouse("Bld_North_Barn",     18, 114, 18, 13, 2, mat_timber,    mat_roof_terra, "gable", rot_z=-0.06)
    add_townhouse("Bld_North_Farmhouse", -22, 114, 14, 13, 2, mat_plaster_4, mat_roof_cork, "hip",  rot_z=0.06)

    # EAST BANK RIVERSIDE COTTAGES (Across the stone bridges!)
    add_townhouse("Bld_River_South",    96, -34, 12, 14, 2, mat_plaster_1, mat_roof_terra, "hip",   rot_z=-0.14)
    add_townhouse("Bld_River_North",    98,  34, 13, 15, 2, mat_plaster_2, mat_roof_cork,  "gable", rot_z=0.12)

    # =========================================================================
    # 7. SPACED MARKET STALLS & REAL BOTTLE-SCALE COVER (CARTS, WALLS, CRATES, HAY, BARRELS)
    # =========================================================================
    def add_market_stall(name, x, y, yaw, awning_mat):
        z = terrain_height(x, y)
        make_box(f"{name}_Counter", (x, y, z + 0.72), (4.6, 2.0, 1.45), mat_wood_light, col_cov, rot=(0, 0, yaw))
        dx, dy = math.cos(yaw) * 2.1, math.sin(yaw) * 2.1
        make_box(f"{name}_PostL", (x - dx, y - dy, z + 1.9), (0.24, 0.24, 3.8), mat_timber, col_cov, collider=False)
        make_box(f"{name}_PostR", (x + dx, y + dy, z + 1.9), (0.24, 0.24, 3.8), mat_timber, col_cov, collider=False)
        make_box(f"{name}_Awning", (x, y, z + 3.85), (5.2, 2.8, 0.26), awning_mat, col_cov, rot=(0.14, 0, yaw), collider=False)

    def add_cart(name, x, y, yaw):
        z = terrain_height(x, y)
        make_box(f"{name}_Bed", (x, y, z + 1.05), (4.6, 2.2, 1.25), mat_timber, col_cov, rot=(0, 0, yaw))
        # Visual wooden spoked wheels & hitch shafts
        for sx in (-1.5, 1.5):
            for sy in (-1.2, 1.2):
                wx = x + sx * math.cos(yaw) - sy * math.sin(yaw)
                wy = y + sx * math.sin(yaw) + sy * math.cos(yaw)
                make_cyl(f"{name}_Wheel_{sx:.0f}_{sy:.0f}", (wx, wy, z + 0.65), 0.65, 0.22, mat_wood_light, col_cov, verts=12, rot=(math.pi * 0.5, 0, yaw), collider=False)

    def add_crate_stack(name, x, y, yaw=0.0):
        z = terrain_height(x, y)
        make_box(f"{name}_BaseA", (x, y, z + 0.75), (1.7, 1.7, 1.5), mat_wood_light, col_cov, rot=(0, 0, yaw))
        make_box(f"{name}_BaseB", (x + 1.85, y + 0.35, z + 0.65), (1.4, 1.4, 1.3), mat_wood_light, col_cov, rot=(0, 0, yaw + 0.22))
        make_box(f"{name}_Top", (x + 0.45, y + 0.15, z + 2.05), (1.3, 1.3, 1.15), mat_timber, col_cov, rot=(0, 0, yaw - 0.18))

    def add_hay_stack(name, x, y, yaw=0.0):
        z = terrain_height(x, y)
        make_box(f"{name}_A", (x, y, z + 0.7), (2.6, 1.6, 1.4), mat_hay, col_cov, rot=(0, 0, yaw))
        make_box(f"{name}_B", (x + 2.1, y - 0.5, z + 0.65), (2.2, 1.5, 1.3), mat_hay, col_cov, rot=(0, 0, yaw + 0.35))
        make_box(f"{name}_Top", (x + 0.8, y - 0.2, z + 1.85), (1.9, 1.4, 1.1), mat_hay, col_cov, rot=(0, 0, yaw - 0.15))

    def add_stone_wall(name, x, y, length, yaw=0.0):
        z = terrain_height(x, y)
        make_box(name, (x, y, z + 0.78), (length, 1.05, 1.55), mat_stone, col_cov, rot=(0, 0, yaw))

    def add_barrel_group(name, x, y):
        z = terrain_height(x, y)
        make_cyl(f"{name}_1", (x, y, z + 0.75), 0.62, 1.5, mat_barrel, col_cov, verts=12)
        make_cyl(f"{name}_2", (x + 1.25, y + 0.4, z + 0.68), 0.56, 1.35, mat_barrel, col_cov, verts=12)
        make_cyl(f"{name}_3", (x + 0.55, y - 1.1, z + 0.68), 0.56, 1.35, mat_barrel, col_cov, verts=12)

    # 8 Spaced Market Stalls around the spacious 52m x 56m Market Square
    add_market_stall("Stall_SW1", -15.5, -16.5, math.radians(28),  mat_awning_blue)
    add_market_stall("Stall_SW2", -17.5,  -6.5, math.radians(82),  mat_awning_gold)
    add_market_stall("Stall_SE1",  15.5, -16.5, math.radians(-28), mat_awning_green)
    add_market_stall("Stall_SE2",  17.5,  -6.5, math.radians(-82), mat_awning_red)
    add_market_stall("Stall_NW1", -15.5,  16.5, math.radians(-28), mat_awning_red)
    add_market_stall("Stall_NW2", -17.5,   6.5, math.radians(-82), mat_awning_blue)
    add_market_stall("Stall_NE1",  15.5,  16.5, math.radians(28),  mat_awning_gold)
    add_market_stall("Stall_NE2",  17.5,   6.5, math.radians(82),  mat_awning_green)

    # Street Carts, Stone Walls, Crates, Hay Bales & Barrels across all 3 lanes
    add_cart("Cart_SouthAve", -4.5, -52.0, math.radians(16))
    add_cart("Cart_NorthAve",  5.5,  52.0, math.radians(-18))
    add_cart("Cart_EastBridge", 54.0, 4.5, math.radians(78))
    add_cart("Cart_ChurchRoad", -48.0, -34.0, math.radians(-24))
    add_cart("Cart_RiverNorth", 88.0, 18.0, math.radians(10))

    add_stone_wall("Wall_SouthPlaza", 0.0, -96.0, 12.0, 0.0)
    add_stone_wall("Wall_NorthPlaza", 0.0,  96.0, 12.0, 0.0)
    add_stone_wall("Wall_ChurchGardenS", -48.0, -16.0, 9.5, math.radians(12))
    add_stone_wall("Wall_ChurchGardenN", -50.0,  34.0, 9.5, math.radians(-14))
    add_stone_wall("Wall_EastPromenadeS", 52.0, -28.0, 10.0, math.radians(86))
    add_stone_wall("Wall_EastPromenadeN", 52.0,  28.0, 10.0, math.radians(94))

    add_crate_stack("Crates_MidS", 8.5, -36.0, 0.2)
    add_crate_stack("Crates_MidN", -8.5, 36.0, -0.3)
    add_crate_stack("Crates_WestAlley", -78.0, -24.0, 0.4)
    add_crate_stack("Crates_EastWarehouse", 50.0, 48.0, -0.2)

    add_hay_stack("Hay_NorthFieldW", -38.0, 104.0, 0.15)
    add_hay_stack("Hay_NorthFieldE",  38.0, 102.0, -0.25)
    add_hay_stack("Hay_SouthGarden", -36.0, -104.0, 0.3)
    add_hay_stack("Hay_ChurchAlley", -82.0,  32.0, -0.2)
    add_hay_stack("Hay_EastBank",     94.0, -14.0, 0.1)

    add_barrel_group("Barrels_MarketInn", 22.0, -26.0)
    add_barrel_group("Barrels_Bakery",   -22.0, -26.0)
    add_barrel_group("Barrels_Guild",    -22.0,  26.0)
    add_barrel_group("Barrels_River",     56.0, -48.0)

    # Village Wells in South & North Courtyards
    for wname, wx, wy in (("Well_SouthCourtyard", 12.0, -72.0), ("Well_NorthCourtyard", -12.0, 72.0)):
        wz = terrain_height(wx, wy)
        make_cyl(f"{wname}_Base", (wx, wy, wz + 0.8), 1.4, 1.6, mat_stone, col_cov, verts=12)
        make_box(f"{wname}_Roof", (wx, wy, wz + 3.4), (3.0, 3.0, 0.45), mat_roof_cork, col_cov, collider=False)

    # =========================================================================
    # 8. NATURAL BOUNDARY: FOREST EDGE TREES & HILLSIDE BOULDERS (NO BOX WALL!)
    # =========================================================================
    rng = random.Random(108)

    def add_tree(idx, x, y, scale=1.0, pine=False):
        z = terrain_height(x, y)
        trunk_h = (4.2 if pine else 3.8) * scale
        make_cyl(f"TreeTrunk_{idx}", (x, y, z + trunk_h * 0.5 - 0.4), 0.46 * scale, trunk_h + 0.8, mat_trunk, col_nat, verts=7, collider=True)
        if pine:
            # Multi-tiered realistic spruce/pine crown (3 overlapping bough cones!)
            mesh = bpy.data.meshes.new(f"Mesh_Pine_{idx}")
            bm = bmesh.new()
            for tier, (r1, h, dz) in enumerate([(3.1, 4.4, 0.0), (2.4, 3.8, 2.4), (1.6, 3.2, 4.6)]):
                ret = bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=r1 * scale, radius2=0.18 * scale, depth=h * scale)
                bmesh.ops.translate(bm, verts=ret["verts"], vec=(0, 0, dz * scale))
            bm.to_mesh(mesh)
            bm.free()
            o = bpy.data.objects.new(f"TreeCanopy_{idx}", mesh)
            o.location = (x, y, z + trunk_h + 0.8 * scale)
            o.data.materials.append(mat_foliage_2)
            link_obj(o, col_nat)
        else:
            # Organic multi-cluster oak foliage canopy (4 overlapping leafy lobes!)
            mesh = bpy.data.meshes.new(f"Mesh_Oak_{idx}")
            bm = bmesh.new()
            for (ox, oy, oz, rad) in [(0, 0, 1.2, 2.7), (1.4, 0.6, 0.4, 2.0), (-1.3, 0.8, 0.5, 2.1), (0.2, -1.4, 0.3, 2.0)]:
                ret = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rad * scale)
                bmesh.ops.translate(bm, verts=ret["verts"], vec=(ox * scale, oy * scale, oz * scale))
            bm.to_mesh(mesh)
            bm.free()
            o = bpy.data.objects.new(f"TreeCanopy_{idx}", mesh)
            o.location = (x, y, z + trunk_h + 1.0 * scale)
            o.data.materials.append(mat_foliage_1)
            link_obj(o, col_nat)

    tree_idx = 0
    # Dense natural forest ring along West hill, East far riverbank, and North/South village edges
    for y in range(-148, 152, 13):
        # West forest edge
        add_tree(tree_idx, -106 + rng.uniform(-14, 4), y + rng.uniform(-4, 4), rng.uniform(0.95, 1.45), pine=(tree_idx % 2 == 0))
        tree_idx += 1
        add_tree(tree_idx, -124 + rng.uniform(-10, 6), y + rng.uniform(-5, 5), rng.uniform(1.1, 1.65), pine=True)
        tree_idx += 1
        # East far bank forest edge
        add_tree(tree_idx, 114 + rng.uniform(-4, 14), y + rng.uniform(-4, 4), rng.uniform(0.95, 1.5), pine=(tree_idx % 3 != 0))
        tree_idx += 1

    for x in range(-96, 108, 15):
        if abs(x) < 16:
            # Keep slight opening framing spawn gates, ring behind them
            add_tree(tree_idx, x + rng.uniform(-3, 3), -144 + rng.uniform(-6, 2), rng.uniform(1.0, 1.4), pine=False)
            tree_idx += 1
            add_tree(tree_idx, x + rng.uniform(-3, 3), 144 + rng.uniform(-2, 6), rng.uniform(1.0, 1.4), pine=False)
            tree_idx += 1
        else:
            add_tree(tree_idx, x + rng.uniform(-4, 4), -134 + rng.uniform(-8, 4), rng.uniform(0.95, 1.5), pine=(tree_idx % 2 == 0))
            tree_idx += 1
            add_tree(tree_idx, x + rng.uniform(-4, 4), 134 + rng.uniform(-4, 8), rng.uniform(0.95, 1.5), pine=(tree_idx % 2 == 1))
            tree_idx += 1

    # Decorative courtyard/riverside trees inside village gardens
    for tx, ty in [(-18, -68), (18, -68), (-18, 68), (20, 68), (60, -34), (60, 34), (86, -48), (86, 48), (-82, -62), (-82, 62)]:
        add_tree(tree_idx, tx, ty, rng.uniform(0.85, 1.15), pine=False)
        tree_idx += 1

    # =========================================================================
    # 9. NAMED EMPTIES: SPAWNS, OBJECTIVES & COVER ANCHORS
    # =========================================================================
    def add_empty(name, x, y, z_offset=1.0):
        e = bpy.data.objects.new(name, None)
        e.empty_display_type = "ARROWS"
        e.empty_display_size = 2.5
        e.location = (x, y, terrain_height(x, y) + z_offset)
        link_obj(e, col_emp)
        return e

    # Team / FFA Spawns (~248m apart N-S -> 45-55s bottle run across streets!)
    add_empty("SPAWN_CRATE_SOUTH_01",   0.0, -122.0, 1.2)
    add_empty("SPAWN_CRATE_SOUTH_02", -14.0, -120.0, 1.2)
    add_empty("SPAWN_CRATE_SOUTH_03",  14.0, -120.0, 1.2)

    add_empty("SPAWN_CRATE_NORTH_01",   0.0,  122.0, 1.2)
    add_empty("SPAWN_CRATE_NORTH_02", -14.0,  120.0, 1.2)
    add_empty("SPAWN_CRATE_NORTH_03",  14.0,  120.0, 1.2)

    add_empty("SPAWN_CRATE_WEST_FLANK", -86.0, -6.0, 1.2)
    add_empty("SPAWN_CRATE_EAST_FLANK",  94.0,  0.0, 1.2)

    # Objective Landmarks
    add_empty("OBJ_FOUNTAIN", 0.0, 0.0, 2.0)
    e_tower = bpy.data.objects.new("OBJ_BELL_TOWER", None)
    e_tower.location = (-54.5, 14.5, terrain_height(-66.0, 6.0) + 10.2)
    link_obj(e_tower, col_emp)
    add_empty("OBJ_STONE_BRIDGE", river_center_x(0.0), 0.0, 1.5)

    # Cover Markers (for Phase 5 AI Bot pathing)
    for idx, (cx, cy) in enumerate([
        (-14, -14), (14, -14), (-14, 14), (14, 14),
        (-48, -32), (52, -26), (52, 26), (-50, 32),
        (0, -52), (0, 52), (88, -14), (-80, 28),
    ], start=1):
        add_empty(f"COVER_{idx:02d}", cx, cy, 0.2)

    # Hide COL_ collection in viewport so the greybox looks super clean in Blender!
    for o in col_col.objects:
        o.hide_viewport = True
        o.hide_render = True

    print(
        f"[build_village_square_large_greybox] Built 280m x 240m Village Square Greybox live in Blender! "
        f"Total objects={len(bpy.data.objects)} (Colliders={len(col_col.objects)}, Empties={len(col_emp.objects)})"
    )


if __name__ == "__main__":
    build_village_greybox()

"""
Blender 5.3 script: Build all 6 distinct stylized bottle characters for Shatter Shot,
export each individually as a Draco-compressed .glb with simple idle/waddle animation,
and arrange all 6 in a showcase lineup in the active Blender viewport.

Safe for live Blender MCP (never calls read_factory_settings).
"""
import math
import os
import bpy
import bmesh

REPO_ROOT = "/Users/singh_ma/.gemini/antigravity/scratch/shatter-shot"
CHAR_DIR = os.path.join(REPO_ROOT, "public", "assets", "models", "characters")
os.makedirs(CHAR_DIR, exist_ok=True)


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


def create_lathe(name, profile, parent, segments=22, mat=None, smooth=True):
    mesh = bpy.data.meshes.new(f"Mesh_{name}")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()

    rings = []
    for r, z in profile:
        if r <= 1e-4:
            rings.append([bm.verts.new((0.0, 0.0, z))])
        else:
            ring = []
            for i in range(segments):
                ang = 2.0 * math.pi * i / segments
                ring.append(bm.verts.new((r * math.cos(ang), r * math.sin(ang), z)))
            rings.append(ring)

    for idx in range(len(rings) - 1):
        r0, r1 = rings[idx], rings[idx + 1]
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
    obj.parent = parent
    return obj


def add_sphere(name, loc, scale, mat, parent, segs=14, rings=10):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.data.name = f"Mesh_{name}"
    o.scale = scale
    bpy.ops.object.shade_smooth()
    o.data.materials.append(mat)
    o.parent = parent
    return o


def add_cyl(name, loc, rot, radius, depth, mat, parent, verts=14, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.data.name = f"Mesh_{name}"
    if smooth:
        bpy.ops.object.shade_smooth()
    o.data.materials.append(mat)
    o.parent = parent
    return o


def add_box(name, loc, scale, rot, mat, parent):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.data.name = f"Mesh_{name}"
    o.scale = scale
    o.data.materials.append(mat)
    o.parent = parent
    return o


def add_googly_eyes(parent, y_front, z_eye, spread, eye_r, mat_white, mat_pupil, quirk=0.0):
    add_sphere("Eye_White_L", (-spread, y_front, z_eye), (eye_r * 1.06, eye_r * 0.58, eye_r * 1.1), mat_white, parent)
    add_sphere("Eye_White_R", (spread, y_front, z_eye + quirk), (eye_r * 0.96, eye_r * 0.58, eye_r * 1.0), mat_white, parent)
    py = y_front - eye_r * 0.52
    add_sphere("Eye_Pupil_L", (-spread * 0.86, py, z_eye - quirk * 0.3), (eye_r * 0.44, eye_r * 0.28, eye_r * 0.46), mat_pupil, parent, 10, 8)
    add_sphere("Eye_Pupil_R", (spread * 0.86, py, z_eye + quirk * 1.2), (eye_r * 0.40, eye_r * 0.28, eye_r * 0.42), mat_pupil, parent, 10, 8)
    sy = py - eye_r * 0.24
    add_sphere("Eye_Shine_L", (-spread * 0.74, sy, z_eye + eye_r * 0.18), (eye_r * 0.14, eye_r * 0.08, eye_r * 0.14), mat_white, parent, 6, 6)
    add_sphere("Eye_Shine_R", (spread * 0.98, sy, z_eye + quirk + eye_r * 0.20), (eye_r * 0.13, eye_r * 0.08, eye_r * 0.13), mat_white, parent, 6, 6)


def add_cartoon_arms(parent, body_r, z_arm, mat_arm, mat_glove):
    add_cyl("Arm_L", (-(body_r + 0.07), -0.05, z_arm), (math.radians(15), math.radians(52), math.radians(-10)), 0.052, 0.28, mat_arm, parent, 10)
    add_sphere("Hand_L", (-(body_r + 0.17), -0.10, z_arm - 0.10), (0.085, 0.085, 0.085), mat_glove, parent, 10, 8)
    add_cyl("Arm_R", (body_r + 0.06, -0.14, z_arm + 0.02), (math.radians(68), math.radians(-20), math.radians(12)), 0.052, 0.30, mat_arm, parent, 10)
    add_sphere("Hand_R", (body_r + 0.11, -0.29, z_arm), (0.085, 0.085, 0.085), mat_glove, parent, 10, 8)


def add_idle_waddle_anim(root):
    """Add a snappy 24-frame looping cartoon idle bob & gentle waddle to root."""
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 24
    keyframes = [
        (1, 0.0, 0.0),
        (7, 0.05, 0.06),
        (13, 0.0, 0.0),
        (19, 0.05, -0.06),
        (25, 0.0, 0.0),
    ]
    for frame, dz, roll in keyframes:
        root.location.z = dz
        root.rotation_euler = (0.0, roll, 0.0)
        root.keyframe_insert(data_path="location", index=2, frame=frame)
        root.keyframe_insert(data_path="rotation_euler", index=1, frame=frame)
    root.location.z = 0.0
    root.rotation_euler = (0.0, 0.0, 0.0)


def export_hierarchy(root, filename):
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    for child in root.children_recursive:
        child.select_set(True)
    bpy.context.view_layer.objects.active = root

    out_path = os.path.join(CHAR_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        use_selection=True,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_animations=True,
        export_materials="EXPORT",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    return os.path.getsize(out_path) / 1024.0


def build_all():
    clear_scene_safely()

    mat_eye_white = make_mat("Mat_EyeWhite", (0.99, 0.99, 1.0), roughness=0.14)
    mat_eye_pupil = make_mat("Mat_EyePupil", (0.03, 0.03, 0.05), roughness=0.08)
    mat_glove = make_mat("Mat_Glove", (0.97, 0.97, 0.99), roughness=0.45)
    mat_brass = make_mat("Mat_Brass", (0.92, 0.72, 0.22), roughness=0.28, metallic=0.68)
    mat_dark_metal = make_mat("Mat_DarkMetal", (0.18, 0.20, 0.24), roughness=0.35, metallic=0.6)
    mat_cork = make_mat("Mat_Cork", (0.76, 0.54, 0.30), roughness=0.82)

    roots = []
    report = []

    # -----------------------------------------------------------------------
    # 1. SODA BOTTLE (3 cracks, medium speed) — Classic pinched-waist teal/orange
    # -----------------------------------------------------------------------
    soda = bpy.data.objects.new("SodaBottle_Root", None)
    bpy.context.collection.objects.link(soda)
    m_s_glass = make_mat("Mat_SodaGlass", (0.16, 0.84, 0.80), roughness=0.10, alpha=0.46)
    m_s_liq = make_mat("Mat_SodaLiq", (1.0, 0.38, 0.08), roughness=0.22, emission=(1.0, 0.32, 0.05), emission_strength=0.25)
    m_s_foam = make_mat("Mat_SodaFoam", (1.0, 0.94, 0.82), roughness=0.6)
    m_s_cap = make_mat("Mat_SodaCap", (0.94, 0.14, 0.22), roughness=0.32, metallic=0.25)
    m_s_lbl = make_mat("Mat_SodaLabel", (1.0, 0.82, 0.14), roughness=0.45)
    m_s_arm = make_mat("Mat_SodaArm", (0.14, 0.58, 0.56), roughness=0.45)

    create_lathe("Bottle_Glass", [(0,0),(0.28,0),(0.35,0.06),(0.37,0.20),(0.35,0.40),(0.30,0.58),(0.34,0.78),(0.365,0.98),(0.31,1.15),(0.195,1.29),(0.14,1.43),(0.14,1.55),(0.165,1.59),(0.11,1.61),(0,1.58)], soda, 22, m_s_glass)
    create_lathe("Bottle_Liquid", [(0,0.04),(0.26,0.04),(0.32,0.20),(0.305,0.40),(0.262,0.58),(0.298,0.78),(0.318,0.96),(0.28,1.07),(0,1.07)], soda, 18, m_s_liq)
    create_lathe("Bottle_Foam", [(0,1.065),(0.284,1.065),(0.27,1.12),(0,1.13)], soda, 18, m_s_foam)
    create_lathe("Bottle_Cap", [(0,1.58),(0.19,1.58),(0.20,1.63),(0.185,1.69),(0.15,1.72),(0,1.725)], soda, 16, m_s_cap, smooth=False)
    create_lathe("Bottle_Label", [(0.348,0.42),(0.314,0.58),(0.348,0.74)], soda, 22, m_s_lbl)
    add_googly_eyes(soda, -0.345, 0.99, 0.13, 0.115, mat_eye_white, mat_eye_pupil, quirk=0.015)
    add_cartoon_arms(soda, 0.36, 0.72, m_s_arm, mat_glove)
    add_cyl("Weapon_FizzBarrel", (0.47, -0.46, 0.73), (math.radians(90),0,0), 0.052, 0.36, mat_brass, soda)
    add_cyl("Weapon_FizzMuzzle", (0.47, -0.65, 0.73), (math.radians(90),0,0), 0.076, 0.075, m_s_cap, soda)
    add_sphere("Weapon_FizzTank", (0.47, -0.38, 0.81), (0.06,0.085,0.06), m_s_liq, soda, 10, 8)
    add_idle_waddle_anim(soda)
    report.append(("soda_bottle.glb", export_hierarchy(soda, "soda_bottle.glb")))
    roots.append(soda)

    # -----------------------------------------------------------------------
    # 2. WINE BOTTLE (2 cracks, slow sniper) — Tall slender emerald silhouette + long sniper barrel
    # -----------------------------------------------------------------------
    wine = bpy.data.objects.new("WineBottle_Root", None)
    bpy.context.collection.objects.link(wine)
    m_w_glass = make_mat("Mat_WineGlass", (0.10, 0.42, 0.24), roughness=0.12, alpha=0.62)
    m_w_liq = make_mat("Mat_WineLiq", (0.52, 0.06, 0.18), roughness=0.2, emission=(0.45, 0.04, 0.14), emission_strength=0.15)
    m_w_foil = make_mat("Mat_WineFoil", (0.94, 0.74, 0.22), roughness=0.26, metallic=0.75)
    m_w_lbl = make_mat("Mat_WineLabel", (0.96, 0.92, 0.82), roughness=0.55)
    m_w_arm = make_mat("Mat_WineArm", (0.10, 0.34, 0.20), roughness=0.45)

    create_lathe("Bottle_Glass", [(0,0),(0.24,0),(0.28,0.04),(0.285,0.95),(0.26,1.12),(0.16,1.28),(0.115,1.42),(0.115,1.72),(0.135,1.76),(0.11,1.78),(0,1.75)], wine, 20, m_w_glass)
    create_lathe("Bottle_Liquid", [(0,0.04),(0.245,0.04),(0.245,0.94),(0.21,1.10),(0,1.10)], wine, 16, m_w_liq)
    create_lathe("Bottle_Foil", [(0.122,1.46),(0.122,1.72),(0.14,1.76)], wine, 18, m_w_foil)
    create_lathe("Bottle_Cap", [(0,1.74),(0.105,1.74),(0.115,1.84),(0.105,1.90),(0,1.90)], wine, 14, mat_cork, smooth=False)
    create_lathe("Bottle_Label", [(0.292,0.34),(0.292,0.72)], wine, 20, m_w_lbl)
    add_googly_eyes(wine, -0.275, 0.96, 0.105, 0.098, mat_eye_white, mat_eye_pupil, quirk=-0.01)
    add_cartoon_arms(wine, 0.29, 0.72, m_w_arm, mat_glove)
    # Long Cork Sniper Rifle + scope!
    add_cyl("Weapon_SniperBarrel", (0.40, -0.64, 0.74), (math.radians(90),0,0), 0.042, 0.78, mat_dark_metal, wine)
    add_cyl("Weapon_SniperCorkTip", (0.40, -1.04, 0.74), (math.radians(90),0,0), 0.056, 0.09, mat_cork, wine)
    add_cyl("Weapon_SniperScope", (0.40, -0.46, 0.83), (math.radians(90),0,0), 0.036, 0.28, mat_brass, wine)
    add_idle_waddle_anim(wine)
    report.append(("wine_bottle.glb", export_hierarchy(wine, "wine_bottle.glb")))
    roots.append(wine)

    # -----------------------------------------------------------------------
    # 3. HOT SAUCE BOTTLE (3 cracks, close-quarters shotgun) — Fiery red chili silhouette
    # -----------------------------------------------------------------------
    hot = bpy.data.objects.new("HotSauceBottle_Root", None)
    bpy.context.collection.objects.link(hot)
    m_h_glass = make_mat("Mat_HotGlass", (0.96, 0.24, 0.14), roughness=0.14, alpha=0.52)
    m_h_liq = make_mat("Mat_HotLiq", (0.90, 0.04, 0.06), roughness=0.22, emission=(0.95, 0.16, 0.02), emission_strength=0.32)
    m_h_cap = make_mat("Mat_HotCap", (0.10, 0.10, 0.12), roughness=0.35)
    m_h_lbl = make_mat("Mat_HotLabel", (1.0, 0.74, 0.08), roughness=0.45)
    m_h_arm = make_mat("Mat_HotArm", (0.76, 0.12, 0.10), roughness=0.45)

    create_lathe("Bottle_Glass", [(0,0),(0.32,0),(0.38,0.06),(0.39,0.78),(0.35,0.96),(0.21,1.18),(0.135,1.46),(0.135,1.56),(0,1.56)], hot, 20, m_h_glass)
    create_lathe("Bottle_Liquid", [(0,0.04),(0.34,0.04),(0.345,0.76),(0.30,0.94),(0.18,1.14),(0,1.14)], hot, 16, m_h_liq)
    create_lathe("Bottle_Cap", [(0,1.53),(0.155,1.53),(0.15,1.69),(0.13,1.72),(0,1.72)], hot, 14, m_h_cap, smooth=False)
    create_lathe("Bottle_Label", [(0.398,0.28),(0.398,0.66)], hot, 20, m_h_lbl)
    add_googly_eyes(hot, -0.37, 0.88, 0.135, 0.12, mat_eye_white, mat_eye_pupil, quirk=0.022)
    # Angry-funny flame eyebrows
    add_box("Eyebrow_L", (-0.13, -0.43, 1.01), (0.19, 0.04, 0.045), (0, math.radians(-18), 0), m_h_cap, hot)
    add_box("Eyebrow_R", (0.13, -0.43, 1.01), (0.19, 0.04, 0.045), (0, math.radians(18), 0), m_h_cap, hot)
    add_cartoon_arms(hot, 0.38, 0.66, m_h_arm, mat_glove)
    # Wide-bore Flame Spray Nozzle
    add_cyl("Weapon_FlameBody", (0.49, -0.44, 0.68), (math.radians(90),0,0), 0.075, 0.34, mat_dark_metal, hot)
    add_cyl("Weapon_FlameCone", (0.49, -0.65, 0.68), (math.radians(90),0,0), 0.115, 0.12, m_h_lbl, hot)
    add_idle_waddle_anim(hot)
    report.append(("hot_sauce_bottle.glb", export_hierarchy(hot, "hot_sauce_bottle.glb")))
    roots.append(hot)

    # -----------------------------------------------------------------------
    # 4. MILK BOTTLE (4 cracks, BIGGEST CHUNKIEST TANK) — Wide stout dairy jug + Splash Cannon
    # -----------------------------------------------------------------------
    milk = bpy.data.objects.new("MilkBottle_Root", None)
    bpy.context.collection.objects.link(milk)
    m_m_glass = make_mat("Mat_MilkGlass", (0.86, 0.95, 1.0), roughness=0.12, alpha=0.45)
    m_m_liq = make_mat("Mat_MilkLiq", (0.98, 0.98, 0.96), roughness=0.35, emission=(0.95, 0.96, 1.0), emission_strength=0.14)
    m_m_cap = make_mat("Mat_MilkCap", (0.14, 0.44, 0.92), roughness=0.35)
    m_m_lbl = make_mat("Mat_MilkLabel", (0.22, 0.56, 0.96), roughness=0.45)
    m_m_arm = make_mat("Mat_MilkArm", (0.72, 0.86, 0.96), roughness=0.45)

    create_lathe("Bottle_Glass", [(0,0),(0.38,0),(0.46,0.07),(0.48,0.92),(0.45,1.12),(0.32,1.32),(0.24,1.46),(0.26,1.56),(0.22,1.60),(0,1.56)], milk, 22, m_m_glass)
    create_lathe("Bottle_Liquid", [(0,0.04),(0.42,0.04),(0.435,0.90),(0.40,1.08),(0.28,1.24),(0,1.24)], milk, 18, m_m_liq)
    create_lathe("Bottle_Cap", [(0,1.54),(0.28,1.54),(0.29,1.62),(0.26,1.68),(0,1.69)], milk, 18, m_m_cap, smooth=False)
    create_lathe("Bottle_Label", [(0.488,0.34),(0.488,0.68)], milk, 22, m_m_lbl)
    add_googly_eyes(milk, -0.465, 0.98, 0.16, 0.135, mat_eye_white, mat_eye_pupil, quirk=0.0)
    add_cartoon_arms(milk, 0.47, 0.72, m_m_arm, mat_glove)
    # Chunky Heavy Splash Cannon!
    add_cyl("Weapon_CannonTube", (0.60, -0.50, 0.74), (math.radians(90),0,0), 0.125, 0.46, m_m_cap, milk)
    add_cyl("Weapon_CannonRim", (0.60, -0.75, 0.74), (math.radians(90),0,0), 0.155, 0.08, mat_brass, milk)
    add_idle_waddle_anim(milk)
    report.append(("milk_bottle.glb", export_hierarchy(milk, "milk_bottle.glb")))
    roots.append(milk)

    # -----------------------------------------------------------------------
    # 5. PERFUME BOTTLE (2 cracks, SMALLEST VERY FAST) — Faceted crystal diamond + atomizer
    # -----------------------------------------------------------------------
    perfume = bpy.data.objects.new("PerfumeBottle_Root", None)
    bpy.context.collection.objects.link(perfume)
    m_p_glass = make_mat("Mat_PerfumeGlass", (0.98, 0.40, 0.76), roughness=0.08, metallic=0.10, alpha=0.52)
    m_p_liq = make_mat("Mat_PerfumeLiq", (0.96, 0.12, 0.56), roughness=0.20, emission=(0.98, 0.18, 0.62), emission_strength=0.28)
    m_p_gold = make_mat("Mat_PerfumeGold", (0.96, 0.78, 0.24), roughness=0.22, metallic=0.80)
    m_p_bulb = make_mat("Mat_PerfumeBulb", (1.0, 0.56, 0.82), roughness=0.55)
    m_p_arm = make_mat("Mat_PerfumeArm", (0.86, 0.24, 0.60), roughness=0.45)

    # Faceted 8-sided crystal prism bottle (flat-shaded facets for instant silhouette clarity!)
    create_lathe("Bottle_Glass", [(0,0),(0.24,0),(0.33,0.22),(0.35,0.68),(0.27,0.98),(0.14,1.12),(0.14,1.24),(0,1.24)], perfume, 8, m_p_glass, smooth=False)
    create_lathe("Bottle_Liquid", [(0,0.05),(0.28,0.22),(0.295,0.64),(0.22,0.88),(0,0.88)], perfume, 8, m_p_liq, smooth=False)
    create_lathe("Bottle_Cap", [(0,1.22),(0.16,1.22),(0.16,1.38),(0.11,1.44),(0,1.44)], perfume, 12, m_p_gold, smooth=False)
    # Iconic side squeeze-bulb atomizer!
    add_sphere("Perfume_Bulb", (-0.28, 0.0, 1.34), (0.12, 0.12, 0.10), m_p_bulb, perfume, 12, 10)
    add_cyl("Perfume_Tube", (-0.17, 0.0, 1.34), (0, math.radians(90), 0), 0.025, 0.16, m_p_gold, perfume, 8)
    add_googly_eyes(perfume, -0.32, 0.74, 0.11, 0.105, mat_eye_white, mat_eye_pupil, quirk=0.02)
    add_cartoon_arms(perfume, 0.34, 0.56, m_p_arm, mat_glove)
    # Sleek gold Mist SMG sprayer
    add_cyl("Weapon_MistSMG", (0.45, -0.44, 0.58), (math.radians(90),0,0), 0.048, 0.32, m_p_gold, perfume)
    add_cyl("Weapon_MistTip", (0.45, -0.62, 0.58), (math.radians(90),0,0), 0.068, 0.06, m_p_bulb, perfume)
    add_idle_waddle_anim(perfume)
    report.append(("perfume_bottle.glb", export_hierarchy(perfume, "perfume_bottle.glb")))
    roots.append(perfume)

    # -----------------------------------------------------------------------
    # 6. MESSAGE IN A BOTTLE (3 cracks, fast scout/support) — Bulbous sea-glass + scroll inside!
    # -----------------------------------------------------------------------
    msg = bpy.data.objects.new("MessageBottle_Root", None)
    bpy.context.collection.objects.link(msg)
    m_msg_glass = make_mat("Mat_SeaGlass", (0.24, 0.78, 0.94), roughness=0.10, alpha=0.42)
    m_msg_scroll = make_mat("Mat_Parchment", (0.98, 0.88, 0.58), roughness=0.65, emission=(0.95, 0.80, 0.35), emission_strength=0.18)
    m_msg_wax = make_mat("Mat_WaxSeal", (0.86, 0.12, 0.18), roughness=0.35)
    m_msg_arm = make_mat("Mat_SeaArm", (0.16, 0.58, 0.74), roughness=0.45)

    create_lathe("Bottle_Glass", [(0,0),(0.30,0),(0.41,0.22),(0.43,0.52),(0.38,0.82),(0.24,1.06),(0.14,1.24),(0.14,1.44),(0.17,1.48),(0.13,1.51),(0,1.48)], msg, 22, m_msg_glass)
    # Rolled parchment scroll & crimson wax seal visibly nested inside the glass!
    add_cyl("Bottle_Scroll", (0.0, 0.02, 0.58), (math.radians(14), math.radians(-18), 0), 0.13, 0.78, m_msg_scroll, msg, 14)
    add_cyl("Bottle_ScrollRibbon", (0.0, 0.02, 0.58), (math.radians(14), math.radians(-18), 0), 0.142, 0.10, m_msg_wax, msg, 14)
    create_lathe("Bottle_Cap", [(0,1.46),(0.13,1.46),(0.155,1.62),(0.135,1.66),(0,1.66)], msg, 14, mat_cork, smooth=False)
    add_googly_eyes(msg, -0.37, 0.80, 0.13, 0.115, mat_eye_white, mat_eye_pupil, quirk=-0.015)
    add_cartoon_arms(msg, 0.40, 0.62, m_msg_arm, mat_glove)
    # Compact nautical Scroll Launcher Pistol
    add_cyl("Weapon_ScrollPistol", (0.50, -0.44, 0.64), (math.radians(90),0,0), 0.048, 0.30, mat_brass, msg)
    add_cyl("Weapon_ScrollTip", (0.50, -0.60, 0.64), (math.radians(90),0,0), 0.062, 0.06, m_msg_scroll, msg)
    add_idle_waddle_anim(msg)
    report.append(("message_bottle.glb", export_hierarchy(msg, "message_bottle.glb")))
    roots.append(msg)

    # Arrange all 6 bottles side-by-side in the live Blender viewport so we can inspect them!
    spacing = 1.65
    start_x = -spacing * 2.5
    for idx, r in enumerate(roots):
        r.location = (start_x + idx * spacing, 0.0, 0.0)

    print("Exported all 6 bottle GLBs (Draco):")
    for fname, kb in report:
        print(f"  - {fname}: {kb:.1f} KB")


if __name__ == "__main__":
    build_all()

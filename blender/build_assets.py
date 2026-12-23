"""
DUSTLINE — Blender 5.3.1 Procedural PBR Asset Builder
Generates smooth, beveled, real-world-proportioned .glb assets in public/models/.
Blender coords: X=right, Y=forward, Z=up -> glTF exporter maps to Three.js X=right, Y=up, Z=back (-Z forward).
So building every weapon facing +Y in Blender automatically faces -Z (straight downrange!) in Three.js!
"""

import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "models"))
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, metallic=0.0, roughness=0.5, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if emission and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def set_smooth(obj):
    if obj.type != "MESH" or not obj.data.polygons:
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def add_bevel(obj, width=0.004, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    set_smooth(obj)


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.003, segs=2):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size[0], size[1], size[2])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        add_bevel(obj, width=bevel, segments=segs)
    obj.data.materials.append(mat)
    return obj


def add_cyl(name, radius, depth, loc, mat, rot=(math.pi / 2, 0, 0), verts=20, r2=None, bevel=0.0):
    if r2 is not None and abs(r2 - radius) > 1e-5:
        bpy.ops.mesh.primitive_cone_add(
            vertices=verts, radius1=radius, radius2=r2, depth=depth, location=loc, rotation=rot
        )
    else:
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot
        )
    obj = bpy.context.active_object
    obj.name = name
    set_smooth(obj)
    if bevel > 0:
        add_bevel(obj, width=bevel, segments=2)
    obj.data.materials.append(mat)
    return obj


def add_torus(name, major_r, minor_r, loc, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=24,
        minor_segments=10,
        location=loc,
        rotation=rot,
    )
    obj = bpy.context.active_object
    obj.name = name
    set_smooth(obj)
    obj.data.materials.append(mat)
    return obj


def export_glb(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    size_kb = os.path.getsize(path) / 1024
    print(f"[EXPORTED] {filename} ({size_kb:.1f} KB)")


def common_materials():
    return {
        # Authentic matte parkerized dark gunmetal (NOT shiny chrome iron!)
        "gunmetal": make_mat("Gunmetal", (0.075, 0.080, 0.088), metallic=0.62, roughness=0.56),
        "dark_steel": make_mat("DarkSteel", (0.045, 0.048, 0.054), metallic=0.58, roughness=0.62),
        "chrome": make_mat("Chrome", (0.58, 0.62, 0.66), metallic=0.92, roughness=0.26),
        "walnut": make_mat("Walnut", (0.31, 0.14, 0.055), metallic=0.0, roughness=0.54),
        "rubber": make_mat("Rubber", (0.06, 0.06, 0.065), metallic=0.0, roughness=0.88),
        "polymer": make_mat("Polymer", (0.10, 0.11, 0.12), metallic=0.04, roughness=0.68),
        "olive": make_mat("OliveChassis", (0.20, 0.27, 0.17), metallic=0.08, roughness=0.58),
        "brass": make_mat("Brass", (0.82, 0.62, 0.20), metallic=0.94, roughness=0.24),
        "skin": make_mat("HumanSkin", (0.74, 0.54, 0.40), metallic=0.0, roughness=0.58),
        "glove": make_mat("TacGlove", (0.11, 0.115, 0.12), metallic=0.02, roughness=0.76),
        "sleeve": make_mat("TacSleeve", (0.16, 0.22, 0.28), metallic=0.0, roughness=0.88),
        "lens": make_mat("OpticLens", (0.12, 0.56, 0.88), metallic=0.9, roughness=0.06, emission=(0.08, 0.45, 0.85), emission_strength=0.45),
        "red_dot": make_mat("RedDot", (0.95, 0.18, 0.15), metallic=0.0, roughness=0.2, emission=(1.0, 0.18, 0.14), emission_strength=3.0),
        "truck_olive": make_mat("TruckOlive", (0.22, 0.27, 0.18), metallic=0.28, roughness=0.62),
        "canvas": make_mat("TruckCanvas", (0.48, 0.43, 0.32), metallic=0.0, roughness=0.92),
        "glass": make_mat("CabGlass", (0.09, 0.16, 0.22), metallic=0.85, roughness=0.08),
        "headlight": make_mat("Headlight", (1.0, 0.94, 0.76), metallic=0.1, roughness=0.1, emission=(1.0, 0.94, 0.74), emission_strength=1.4),
        "crate_wood": make_mat("CrateWood", (0.48, 0.31, 0.15), metallic=0.0, roughness=0.80),
        "crate_trim": make_mat("CrateTrim", (0.32, 0.19, 0.09), metallic=0.0, roughness=0.84),
        "corner_iron": make_mat("CornerIron", (0.16, 0.18, 0.20), metallic=0.80, roughness=0.46),
    }


def add_organic_limb(name, p1, p2, r1, r2, mat):
    v1 = Vector(p1)
    v2 = Vector(p2)
    d = v2 - v1
    mid = (v1 + v2) * 0.5
    length = max(0.01, d.length)
    rot_quat = Vector((0, 0, 1)).rotation_difference(d.normalized())
    bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=r1, radius2=r2, depth=length, location=mid)
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = rot_quat
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    set_smooth(obj)
    obj.data.materials.append(mat)
    return obj


def add_fp_hands(m, grip_y=-0.01, grip_z=-0.075, fore_y=0.31, fore_z=-0.018, two_handed=True):
    """Sculpts realistic gloved human hands with curled fingers & forearms gripping the weapon."""
    # Right palm wrapping around pistol grip
    add_box("r_palm", (0.048, 0.068, 0.078), (0.008, grip_y, grip_z), m["glove"], bevel=0.014, segs=3)
    # Index finger resting along trigger
    add_organic_limb("r_index", (0.022, grip_y + 0.01, grip_z + 0.022), (0.012, grip_y + 0.056, grip_z + 0.024), 0.009, 0.007, m["skin"])
    # Curled middle, ring, pinky fingers gripping front of pistol grip
    for fi, fz in enumerate([-0.002, -0.020, -0.038]):
        add_organic_limb(
            f"r_finger_{fi}",
            (0.022, grip_y + 0.012, grip_z + fz),
            (-0.018, grip_y + 0.026, grip_z + fz - 0.004),
            0.0095, 0.0075, m["glove"],
        )
    # Right thumb wrapping over left side of grip
    add_organic_limb("r_thumb", (-0.018, grip_y - 0.01, grip_z + 0.018), (-0.022, grip_y + 0.032, grip_z + 0.026), 0.010, 0.008, m["skin"])
    # Right wrist + natural skin forearm + rolled sleeve cuff
    add_organic_limb("r_wrist", (0.016, grip_y - 0.04, grip_z - 0.01), (0.055, grip_y - 0.16, grip_z - 0.055), 0.032, 0.038, m["skin"])
    add_organic_limb("r_sleeve", (0.055, grip_y - 0.16, grip_z - 0.055), (0.11, grip_y - 0.34, grip_z - 0.12), 0.042, 0.048, m["sleeve"])

    if two_handed:
        # Left support hand cupping underneath handguard / pump
        add_box("l_palm", (0.064, 0.078, 0.038), (-0.008, fore_y, fore_z - 0.022), m["glove"], bevel=0.012, segs=3)
        # Left thumb & curled fingers gripping side of handguard
        add_organic_limb("l_thumb", (-0.030, fore_y - 0.01, fore_z), (-0.028, fore_y + 0.04, fore_z + 0.022), 0.010, 0.008, m["skin"])
        for fi, fy in enumerate([-0.024, -0.006, 0.012, 0.030]):
            add_organic_limb(
                f"l_finger_{fi}",
                (-0.026, fore_y + fy, fore_z - 0.018),
                (0.026, fore_y + fy, fore_z - 0.006),
                0.009, 0.007, m["glove"],
            )
        # Left wrist + forearm + wristwatch + sleeve
        add_organic_limb("l_wrist", (-0.028, fore_y - 0.04, fore_z - 0.028), (-0.085, fore_y - 0.22, fore_z - 0.095), 0.031, 0.037, m["skin"])
        add_cyl("watch", 0.034, 0.022, (-0.044, fore_y - 0.09, fore_z - 0.046), m["dark_steel"], rot=(math.pi * 0.42, 0, -0.25), verts=16)
        add_organic_limb("l_sleeve", (-0.085, fore_y - 0.22, fore_z - 0.095), (-0.17, fore_y - 0.42, fore_z - 0.17), 0.041, 0.048, m["sleeve"])


def build_ak47():
    clear_scene()
    m = common_materials()
    # Weapon faces +Y in Blender -> -Z in Three.js
    # Receiver & top dust cover (beveled, rounded)
    add_box("receiver", (0.048, 0.30, 0.068), (0, 0.08, 0.0), m["gunmetal"], bevel=0.006, segs=3)
    add_box("dust_cover", (0.044, 0.26, 0.024), (0, 0.065, 0.038), m["dark_steel"], bevel=0.007, segs=3)
    # Charging handle + safety selector
    add_box("bolt", (0.032, 0.048, 0.016), (0.03, 0.11, 0.012), m["chrome"], bevel=0.003)
    add_box("selector", (0.008, 0.055, 0.012), (0.027, 0.02, -0.004), m["chrome"], bevel=0.002)
    # Wooden buttstock + rubber pad
    add_box("stock", (0.042, 0.23, 0.068), (0, -0.17, -0.014), m["walnut"], bevel=0.008, segs=3)
    add_box("buttpad", (0.044, 0.018, 0.074), (0, -0.292, -0.015), m["rubber"], bevel=0.004)
    # Wooden handguard (lower & upper)
    add_box("handguard_low", (0.050, 0.19, 0.044), (0, 0.31, -0.004), m["walnut"], bevel=0.007, segs=3)
    add_box("handguard_top", (0.044, 0.14, 0.028), (0, 0.30, 0.030), m["walnut"], bevel=0.006, segs=3)
    # Barrel + gas tube + cleaning rod + slanted muzzle brake
    add_cyl("barrel", 0.010, 0.38, (0, 0.56, 0.012), m["dark_steel"], verts=20)
    add_cyl("gas_tube", 0.011, 0.22, (0, 0.38, 0.038), m["gunmetal"], verts=16)
    add_cyl("gas_block", 0.015, 0.042, (0, 0.48, 0.025), m["dark_steel"], verts=16)
    add_cyl("clean_rod", 0.0035, 0.30, (0, 0.52, -0.006), m["chrome"], verts=10)
    add_cyl("muzzle", 0.013, 0.042, (0, 0.755, 0.012), m["gunmetal"], verts=16)
    # Front & rear sights
    add_box("rear_sight", (0.026, 0.052, 0.022), (0, 0.19, 0.048), m["dark_steel"], bevel=0.003)
    add_box("front_sight_base", (0.016, 0.024, 0.048), (0, 0.69, 0.034), m["dark_steel"], bevel=0.002)
    # Pistol grip (straight ergonomic) + trigger guard
    add_box("grip", (0.032, 0.044, 0.105), (0, -0.01, -0.08), m["walnut"], bevel=0.006, segs=3)
    add_box("trigger_guard", (0.010, 0.058, 0.026), (0, 0.045, -0.044), m["dark_steel"], bevel=0.002)
    # Curved authentic AK-47 banana magazine
    for mi in range(5):
        ang = mi * 0.085
        my = 0.145 + math.sin(ang) * 0.09
        mz = -0.052 - mi * 0.032
        add_box(f"mag_{mi}", (0.030, 0.054, 0.038), (0, my, mz), m["dark_steel"], rot=(-ang, 0, 0), bevel=0.004, segs=2)
    add_fp_hands(m, grip_y=-0.01, grip_z=-0.075, fore_y=0.31, fore_z=-0.015, two_handed=True)
    export_glb("ak47.glb")


def build_shotgun():
    clear_scene()
    m = common_materials()
    # M870 12-gauge pump shotgun
    add_box("receiver", (0.054, 0.28, 0.072), (0, 0.08, 0.004), m["gunmetal"], bevel=0.008, segs=3)
    add_box("eject_port", (0.008, 0.085, 0.024), (0.028, 0.10, 0.014), m["chrome"], bevel=0.002)
    # Walnut stock + recoil pad
    add_box("stock", (0.046, 0.26, 0.076), (0, -0.17, -0.016), m["walnut"], bevel=0.009, segs=3)
    add_box("buttpad", (0.048, 0.02, 0.08), (0, -0.305, -0.017), m["rubber"], bevel=0.005)
    # Top heavy barrel + lower tubular magazine + barrel clamp
    add_cyl("barrel", 0.0155, 0.54, (0, 0.48, 0.024), m["dark_steel"], verts=24)
    add_cyl("tube_mag", 0.014, 0.46, (0, 0.44, -0.014), m["gunmetal"], verts=20)
    add_box("clamp", (0.036, 0.024, 0.066), (0, 0.62, 0.005), m["dark_steel"], bevel=0.003)
    # Ribbed walnut pump forend
    add_box("pump", (0.052, 0.22, 0.048), (0, 0.34, -0.02), m["walnut"], bevel=0.008, segs=3)
    for ry in [0.27, 0.31, 0.35, 0.39, 0.43]:
        add_box(f"pump_rib_{ry}", (0.055, 0.01, 0.046), (0, ry, -0.022), m["crate_trim"], bevel=0.002)
    # Straight grip + trigger guard + brass bead sight
    add_box("grip", (0.034, 0.046, 0.102), (0, -0.02, -0.075), m["walnut"], bevel=0.006, segs=3)
    add_box("trigger_guard", (0.012, 0.058, 0.026), (0, 0.035, -0.044), m["dark_steel"], bevel=0.002)
    add_cyl("bead", 0.0045, 0.012, (0, 0.735, 0.042), m["brass"], rot=(0, 0, 0), verts=12)
    add_fp_hands(m, grip_y=-0.02, grip_z=-0.072, fore_y=0.34, fore_z=-0.028, two_handed=True)
    export_glb("shotgun.glb")


def build_awp():
    clear_scene()
    m = common_materials()
    # Accuracy International AWP Sniper
    add_box("chassis", (0.054, 0.50, 0.068), (0, 0.08, -0.008), m["olive"], bevel=0.008, segs=3)
    add_box("stock", (0.048, 0.24, 0.088), (0, -0.24, -0.018), m["olive"], bevel=0.009, segs=3)
    add_box("cheek_rest", (0.044, 0.14, 0.026), (0, -0.22, 0.032), m["rubber"], bevel=0.006, segs=2)
    add_box("buttpad", (0.050, 0.022, 0.092), (0, -0.365, -0.018), m["rubber"], bevel=0.005)
    # Receiver + bolt handle + magazine
    add_cyl("receiver", 0.022, 0.26, (0, 0.10, 0.024), m["dark_steel"], verts=20)
    add_cyl("bolt_handle", 0.006, 0.055, (0.032, 0.02, 0.014), m["chrome"], rot=(0, math.pi / 2, 0), verts=12)
    add_box("mag", (0.034, 0.064, 0.085), (0, 0.12, -0.065), m["dark_steel"], bevel=0.004)
    # Heavy barrel + multi-chamber muzzle brake
    add_cyl("barrel", 0.0145, 0.58, (0, 0.56, 0.024), m["dark_steel"], verts=24, r2=0.012)
    add_box("muzzle_brake", (0.036, 0.082, 0.034), (0, 0.87, 0.024), m["chrome"], bevel=0.004)
    # Folded bipod legs
    add_cyl("bipod_l", 0.007, 0.24, (-0.03, 0.44, -0.026), m["gunmetal"], verts=12)
    add_cyl("bipod_r", 0.007, 0.24, (0.03, 0.44, -0.026), m["gunmetal"], verts=12)
    # Picatinny rail + dual scope rings + optic scope + glowing coated lenses
    add_box("rail", (0.028, 0.22, 0.012), (0, 0.11, 0.048), m["gunmetal"], bevel=0.002)
    for ry in [0.05, 0.17]:
        add_box(f"ring_{ry}", (0.038, 0.026, 0.042), (0, ry, 0.072), m["gunmetal"], bevel=0.004)
    add_cyl("scope_tube", 0.020, 0.30, (0, 0.11, 0.084), m["dark_steel"], verts=24)
    add_cyl("scope_bell", 0.029, 0.078, (0, 0.275, 0.084), m["dark_steel"], verts=24, r2=0.021)
    add_cyl("scope_eye", 0.024, 0.056, (0, -0.052, 0.084), m["rubber"], verts=20)
    add_cyl("scope_lens_f", 0.023, 0.008, (0, 0.313, 0.084), m["lens"], verts=20)
    add_cyl("scope_lens_b", 0.019, 0.008, (0, -0.079, 0.084), m["lens"], verts=20)
    add_fp_hands(m, grip_y=-0.01, grip_z=-0.068, fore_y=0.28, fore_z=-0.025, two_handed=True)
    export_glb("awp.glb")


def build_m4a1():
    clear_scene()
    m = common_materials()
    # M4A1-S tactical silenced carbine
    add_box("receiver", (0.048, 0.28, 0.068), (0, 0.08, 0.002), m["gunmetal"], bevel=0.006, segs=3)
    add_cyl("buffer", 0.016, 0.16, (0, -0.14, 0.012), m["dark_steel"], verts=16)
    add_box("stock", (0.044, 0.12, 0.084), (0, -0.22, -0.008), m["polymer"], bevel=0.007, segs=3)
    add_box("rail_top", (0.026, 0.44, 0.012), (0, 0.19, 0.042), m["chrome"], bevel=0.002)
    add_box("handguard", (0.050, 0.26, 0.052), (0, 0.34, 0.008), m["dark_steel"], bevel=0.006, segs=2)
    add_cyl("suppressor", 0.021, 0.26, (0, 0.60, 0.012), m["dark_steel"], verts=24)
    add_box("grip", (0.032, 0.044, 0.105), (0, -0.01, -0.078), m["polymer"], bevel=0.006, segs=3)
    add_box("mag", (0.030, 0.054, 0.15), (0, 0.15, -0.095), m["gunmetal"], bevel=0.004)
    # Tactical flashlight
    add_cyl("light", 0.013, 0.095, (0.035, 0.36, 0.006), m["chrome"], verts=14)
    add_cyl("light_lens", 0.011, 0.006, (0.035, 0.409, 0.006), m["lens"], verts=14)
    # Holographic optic
    add_box("holo", (0.038, 0.068, 0.042), (0, 0.08, 0.068), m["dark_steel"], bevel=0.004)
    add_box("holo_glass", (0.026, 0.006, 0.024), (0, 0.112, 0.069), m["lens"], bevel=0.001)
    add_box("holo_dot", (0.005, 0.005, 0.005), (0, 0.092, 0.069), m["red_dot"], bevel=0.0)
    add_fp_hands(m, grip_y=-0.01, grip_z=-0.074, fore_y=0.32, fore_z=-0.015, two_handed=True)
    export_glb("m4a1.glb")


def build_deagle():
    clear_scene()
    m = common_materials()
    # Desert Eagle brushed stainless steel
    add_box("slide", (0.044, 0.24, 0.046), (0, 0.10, 0.026), m["chrome"], bevel=0.006, segs=3)
    add_box("frame", (0.040, 0.22, 0.028), (0, 0.09, -0.006), m["dark_steel"], bevel=0.005, segs=2)
    add_box("grip", (0.036, 0.052, 0.115), (0, -0.01, -0.072), m["polymer"], bevel=0.006, segs=3)
    add_box("trigger_guard", (0.010, 0.052, 0.024), (0, 0.042, -0.036), m["dark_steel"], bevel=0.002)
    add_box("front_sight", (0.009, 0.014, 0.014), (0, 0.205, 0.054), m["dark_steel"], bevel=0.001)
    add_box("rear_sight", (0.026, 0.016, 0.014), (0, -0.002, 0.054), m["dark_steel"], bevel=0.001)
    add_cyl("barrel_hole", 0.009, 0.012, (0, 0.221, 0.028), m["rubber"], verts=16)
    add_fp_hands(m, grip_y=-0.01, grip_z=-0.068, fore_y=0.1, fore_z=-0.02, two_handed=False)
    export_glb("deagle.glb")


def build_tactical_truck():
    clear_scene()
    m = common_materials()
    # Matches shared/mapData.js truck footprint (~2.6m wide x 4.2m long, center y=0)
    # Chassis & axles
    add_box("chassis", (2.1, 3.9, 0.28), (0, 0, 0.56), m["dark_steel"], bevel=0.03)
    # Armored lower bed
    add_box("bed", (2.56, 2.55, 0.92), (0, -0.78, 1.16), m["truck_olive"], bevel=0.06, segs=2)
    # Side bed rails
    for sx in [-1.22, 1.22]:
        add_box(f"rail_{sx}", (0.10, 2.50, 0.35), (sx, -0.78, 1.78), m["truck_olive"], bevel=0.02)
    # Arched canvas canopy cover over truck bed
    add_box("canvas_main", (2.46, 2.48, 0.95), (0, -0.78, 2.15), m["canvas"], bevel=0.18, segs=3)
    # Cab body + roof bevel
    add_box("cab", (2.44, 1.48, 1.56), (0, 1.22, 1.46), m["truck_olive"], bevel=0.08, segs=3)
    # Hood + front grille + bullbar bumper + headlights + mirrors
    add_box("hood", (2.34, 0.72, 0.58), (0, 1.72, 1.05), m["truck_olive"], bevel=0.06, segs=2)
    add_box("windshield", (2.06, 0.08, 0.58), (0, 1.97, 1.76), m["glass"], bevel=0.02)
    add_box("grille", (1.28, 0.08, 0.38), (0, 2.10, 1.05), m["dark_steel"], bevel=0.02)
    add_box("bumper", (2.64, 0.28, 0.26), (0, 2.14, 0.68), m["dark_steel"], bevel=0.04)
    for sx in [-0.90, 0.90]:
        add_cyl(f"hl_{sx}", 0.14, 0.08, (sx, 2.10, 1.06), m["headlight"], verts=16)
        add_box(f"mirror_{sx}", (0.16, 0.10, 0.28), (sx * 1.44, 1.65, 1.76), m["dark_steel"], bevel=0.02)
    # 4 heavy off-road wheels with steel rims
    for wx in [-1.24, 1.24]:
        for wy in [-1.25, 1.32]:
            add_cyl(f"tire_{wx}_{wy}", 0.48, 0.34, (wx, wy, 0.48), m["rubber"], rot=(0, math.pi / 2, 0), verts=24)
            add_cyl(f"rim_{wx}_{wy}", 0.24, 0.36, (wx, wy, 0.48), m["gunmetal"], rot=(0, math.pi / 2, 0), verts=14)
    export_glb("tactical_truck.glb")


def build_wooden_crate():
    clear_scene()
    m = common_materials()
    # Unit 1x1x1 beveled military supply crate (scaled cleanly per instance in Three.js)
    add_box("core", (0.94, 0.94, 0.94), (0, 0, 0.5), m["crate_wood"], bevel=0.02, segs=2)
    # Raised outer framing strips
    for z in [0.06, 0.94]:
        for s in [-0.47, 0.47]:
            add_box(f"fx_{z}_{s}", (1.0, 0.08, 0.08), (0, s, z), m["crate_trim"], bevel=0.01)
            add_box(f"fy_{z}_{s}", (0.08, 1.0, 0.08), (s, 0, z), m["crate_trim"], bevel=0.01)
    for sx in [-0.47, 0.47]:
        for sy in [-0.47, 0.47]:
            add_box(f"post_{sx}_{sy}", (0.08, 0.08, 1.0), (sx, sy, 0.5), m["crate_trim"], bevel=0.01)
    # Steel corner L-brackets
    for sx in [-0.49, 0.49]:
        for sy in [-0.49, 0.49]:
            for sz in [0.05, 0.95]:
                add_box(f"cap_{sx}_{sy}_{sz}", (0.07, 0.07, 0.07), (sx, sy, sz), m["corner_iron"], bevel=0.008)
    export_glb("wooden_crate.glb")


if __name__ == "__main__":
    print("=== DUSTLINE BLENDER 5.3 PBR ASSET BUILD ===")
    build_ak47()
    build_shotgun()
    build_awp()
    build_m4a1()
    build_deagle()
    build_tactical_truck()
    build_wooden_crate()
    print("=== ALL ASSETS EXPORTED SUCCESSFULLY ===")

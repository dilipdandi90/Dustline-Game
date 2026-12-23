"""
DUSTLINE — Blender 5.3.1 Realistic Articulated Human Operator Builder
Exports smooth, anatomically proportioned tactical human operators:
  - public/models/operator_ct.glb  (CT / SWAT Navy)
  - public/models/operator_t.glb   (T / Desert Militia)

Separate named pivot objects (TorsoPivot, HeadPivot, LegLeft, LegRight, ArmsPivot)
let Three.js drive smooth walk, crouch, aim pitch, and death animations directly!
Blender coords: X=right, Y=forward, Z=up (boots grounded at Z=0)
glTF export (Y-up): Three.js X=right, Y=up, Z=back (-Z forward).
"""

import os
import math
import bpy

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "models"))
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, metallic=0.0, roughness=0.65, emission=None, emission_strength=0.0):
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
    if obj.type == "MESH" and obj.data.polygons:
        for p in obj.data.polygons:
            p.use_smooth = True


def add_empty(name, loc=(0, 0, 0), parent=None):
    bpy.ops.object.empty_add(type="PLAIN_AXES", location=loc)
    obj = bpy.context.active_object
    obj.name = name
    if parent:
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
    return obj


def attach(obj, parent, mat=None):
    if mat:
        obj.data.materials.append(mat)
    set_smooth(obj)
    if parent:
        obj.parent = parent
        obj.matrix_parent_inverse = parent.matrix_world.inverted()
    return obj


def add_capsule(name, radius_bottom, radius_top, height, loc, parent, mat, rot=(0, 0, 0), segs=20):
    bpy.ops.mesh.primitive_cone_add(
        vertices=segs, radius1=radius_bottom, radius2=radius_top, depth=height, location=loc, rotation=rot
    )
    obj = bpy.context.active_object
    obj.name = name
    # Round caps slightly with bevel modifier
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = min(radius_bottom, radius_top) * 0.28
    mod.segments = 2
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(40)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return attach(obj, parent, mat)


def add_ellipsoid(name, scale, loc, parent, mat, rot=(0, 0, 0), u=24, v=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=u, ring_count=v, radius=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return attach(obj, parent, mat)


def add_rounded_box(name, size, loc, parent, mat, rot=(0, 0, 0), bevel=0.015, segs=3):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = segs
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return attach(obj, parent, mat)


def make_camo_mat(name, base_rgb, patch1_rgb, patch2_rgb, roughness=0.88):
    """Generates a real woven tactical camo image texture and packs it into the .glb!"""
    img = bpy.data.images.new(f"{name}_tex", width=128, height=128)
    pixels = [0.0] * (128 * 128 * 4)
    for y in range(128):
        for x in range(128):
            idx = (y * 128 + x) * 4
            # Multi-frequency organic camo blotches + subtle fabric weave
            v = (
                math.sin(x * 0.14 + math.cos(y * 0.11) * 1.6)
                + math.cos(y * 0.16 - math.sin(x * 0.09) * 1.4)
                + math.sin((x + y) * 0.22) * 0.5
            )
            weave = ((x ^ y) & 1) * 0.025 - 0.012
            col = base_rgb if v < -0.25 else patch1_rgb if v < 0.7 else patch2_rgb
            pixels[idx] = max(0.0, min(1.0, col[0] + weave))
            pixels[idx + 1] = max(0.0, min(1.0, col[1] + weave))
            pixels[idx + 2] = max(0.0, min(1.0, col[2] + weave))
            pixels[idx + 3] = 1.0
    img.pixels.foreach_set(pixels)
    img.pack()

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def build_operator(team="ct"):
    clear_scene()
    is_ct = team == "ct"

    # Realistic PBR tactical camo & human skin palettes
    if is_ct:
        m_shirt = make_camo_mat("ShirtCamo", (0.11, 0.16, 0.23), (0.15, 0.22, 0.30), (0.08, 0.11, 0.16), roughness=0.88)
        m_pants = make_camo_mat("PantsCamo", (0.10, 0.14, 0.20), (0.14, 0.19, 0.27), (0.07, 0.10, 0.14), roughness=0.90)
    else:
        m_shirt = make_camo_mat("ShirtCamo", (0.38, 0.33, 0.22), (0.29, 0.26, 0.17), (0.48, 0.41, 0.29), roughness=0.90)
        m_pants = make_camo_mat("PantsCamo", (0.30, 0.26, 0.18), (0.24, 0.21, 0.14), (0.38, 0.32, 0.22), roughness=0.92)
    m_vest = make_mat("Vest", (0.08, 0.095, 0.115) if is_ct else (0.19, 0.17, 0.12), metallic=0.04, roughness=0.76)
    m_gear = make_mat("Gear", (0.10, 0.115, 0.14), metallic=0.30, roughness=0.55)
    m_boot = make_mat("Boot", (0.06, 0.06, 0.065), roughness=0.66)
    m_skin = make_mat("Skin", (0.76, 0.56, 0.42) if is_ct else (0.68, 0.48, 0.34), roughness=0.58)
    m_eye = make_mat("Eye", (0.05, 0.05, 0.06), roughness=0.15)
    m_brow = make_mat("Brow", (0.12, 0.09, 0.07), roughness=0.85)
    m_glove = make_mat("Glove", (0.09, 0.10, 0.11), roughness=0.78)
    m_accent = make_mat(
        "TeamPatch",
        (0.18, 0.68, 0.96) if is_ct else (0.94, 0.58, 0.12),
        roughness=0.45,
        emission=(0.14, 0.58, 0.92) if is_ct else (0.92, 0.52, 0.08),
        emission_strength=0.25,
    )
    m_lens = make_mat(
        "Lens",
        (0.14, 0.58, 0.88) if is_ct else (0.06, 0.08, 0.10),
        metallic=0.92,
        roughness=0.08,
    )
    m_scarf = make_mat("Scarf", (0.62, 0.49, 0.30), roughness=0.94)
    m_wrap = make_mat("Wrap", (0.48, 0.37, 0.22), roughness=0.92)
    m_led = make_mat("RadioLED", (0.12, 0.95, 0.35), emission=(0.12, 0.95, 0.35), emission_strength=2.5)
    m_brass = make_mat("Brass", (0.82, 0.64, 0.24), metallic=0.92, roughness=0.28)

    root = add_empty("OperatorRoot", (0, 0, 0))

    # ==================== LEGS (closer, muscular, natural human proportions!) ====================
    for side, sx in [("Left", -0.102), ("Right", 0.102)]:
        leg_pivot = add_empty(f"Leg{side}", (sx, 0, 0.90), root)
        # Sculpted thigh overlapping hip and knee seamlessly
        add_capsule(f"Thigh{side}", 0.088, 0.112, 0.48, (sx, 0, 0.68), leg_pivot, m_pants, segs=18)
        # Thigh tactical drop-leg holster/pouch hugging leg tightly
        if side == "Right":
            add_rounded_box("Holster", (0.042, 0.095, 0.145), (sx + 0.092, 0.01, 0.68), leg_pivot, m_vest, bevel=0.012)
        else:
            add_rounded_box("DropPouch", (0.038, 0.11, 0.125), (sx - 0.088, 0.0, 0.69), leg_pivot, m_vest, bevel=0.012)
        # Knee joint & molded ballistic kneepad
        add_ellipsoid(f"Knee{side}", (0.082, 0.084, 0.075), (sx, 0.012, 0.46), leg_pivot, m_pants, u=14, v=10)
        add_rounded_box(f"Kneepad{side}", (0.088, 0.045, 0.098), (sx, 0.082, 0.46), leg_pivot, m_gear, bevel=0.016)
        # Tapered shin / calf seamlessly tucked into boot
        add_capsule(f"Shin{side}", 0.068, 0.082, 0.40, (sx, -0.008, 0.27), leg_pivot, m_pants, segs=18)
        # Combat boot (ankle shaft + rounded sole + curved toe box + lace straps)
        add_capsule(f"BootAnkle{side}", 0.068, 0.074, 0.16, (sx, 0.0, 0.11), leg_pivot, m_boot, segs=16)
        add_rounded_box(f"BootSole{side}", (0.112, 0.255, 0.040), (sx, 0.052, 0.020), leg_pivot, m_boot, bevel=0.014)
        add_ellipsoid(f"BootToe{side}", (0.056, 0.118, 0.050), (sx, 0.082, 0.054), leg_pivot, m_boot, u=14, v=10)
        for lz in [0.082, 0.112, 0.142]:
            add_rounded_box(f"BootLace_{side}_{lz}", (0.082, 0.042, 0.012), (sx, 0.056, lz), leg_pivot, m_gear, bevel=0.004)

    # ==================== TORSO PIVOT (waist Z=0.90) ====================
    torso_pivot = add_empty("TorsoPivot", (0, 0, 0.90), root)

    # Pelvis & tactical duty belt
    add_ellipsoid("Pelvis", (0.195, 0.125, 0.11), (0, 0, 0.90), torso_pivot, m_pants)
    add_rounded_box("Belt", (0.41, 0.26, 0.065), (0, 0, 0.945), torso_pivot, m_vest, bevel=0.016)
    add_rounded_box("BeltBuckle", (0.065, 0.03, 0.058), (0, 0.132, 0.945), torso_pivot, m_gear, bevel=0.008)
    for bx in [-0.15, 0.15]:
        add_rounded_box(f"HipPouch_{bx}", (0.07, 0.09, 0.09), (bx, 0.08, 0.935), torso_pivot, m_vest, bevel=0.012)
    # Rear medical IFAK pouch & side grenade pouch on duty belt
    add_rounded_box("IFAKPouch", (0.14, 0.065, 0.095), (0.06, -0.145, 0.945), torso_pivot, m_gear, bevel=0.014)
    add_rounded_box("GrenadePouch", (0.068, 0.075, 0.105), (-0.18, 0.02, 0.945), torso_pivot, m_vest, bevel=0.014)

    # Tapered athletic torso (waist -> wide chest -> sculpted shoulders)
    add_capsule("Waist", 0.168, 0.188, 0.24, (0, 0, 1.07), torso_pivot, m_shirt, segs=22)
    add_ellipsoid("Chest", (0.215, 0.135, 0.20), (0, 0, 1.29), torso_pivot, m_shirt, u=24, v=16)

    # Ballistic plate carrier vest (front/back contoured plates + MOLLE webbing straps)
    add_rounded_box("VestFront", (0.31, 0.065, 0.31), (0, 0.115, 1.24), torso_pivot, m_vest, bevel=0.024, segs=3)
    add_rounded_box("VestBack", (0.31, 0.065, 0.32), (0, -0.115, 1.25), torso_pivot, m_vest, bevel=0.024, segs=3)
    for wz in [1.15, 1.21, 1.27, 1.33]:
        add_rounded_box(f"MolleF_{wz}", (0.28, 0.012, 0.018), (0, 0.148, wz), torso_pivot, m_gear, bevel=0.004)
        add_rounded_box(f"MolleB_{wz}", (0.28, 0.012, 0.018), (0, -0.148, wz), torso_pivot, m_gear, bevel=0.004)
    # Chest carabiner & PTT radio mic button
    add_rounded_box("Carabiner", (0.026, 0.016, 0.052), (0.095, 0.155, 1.32), torso_pivot, m_brass, bevel=0.005)
    add_rounded_box("PTTButton", (0.032, 0.024, 0.044), (-0.095, 0.155, 1.36), torso_pivot, m_gear, bevel=0.006)
    for sx in [-0.175, 0.175]:
        add_rounded_box(f"VestSide_{sx}", (0.055, 0.20, 0.21), (sx, 0, 1.18), torso_pivot, m_vest, bevel=0.015)
        add_rounded_box(f"Strap_{sx}", (0.068, 0.24, 0.032), (sx * 0.62, 0, 1.435), torso_pivot, m_vest, bevel=0.01)

    # Front rifle mag pouches
    for px in [-0.09, 0.0, 0.09]:
        add_rounded_box(f"MagPouch_{px}", (0.068, 0.048, 0.125), (px, 0.155, 1.16), torso_pivot, m_shirt if is_ct else m_vest, bevel=0.012)
        if not is_ct:
            # Subtle brass ammo bandolier detail across chest
            add_capsule(f"Bullet_{px}", 0.008, 0.006, 0.042, (px, 0.156, 1.28), torso_pivot, m_brass, segs=10)

    # Comms chest radio + glowing green LED
    add_rounded_box("Radio", (0.052, 0.035, 0.095), (-0.115, 0.145, 1.32), torso_pivot, m_gear, bevel=0.008)
    add_ellipsoid("RadioLED", (0.008, 0.008, 0.008), (-0.115, 0.165, 1.362), torso_pivot, m_led, u=10, v=8)

    # Team shoulder pads + subtle glowing ID patch
    for sx in [-0.235, 0.235]:
        add_ellipsoid(f"Shoulder_{sx}", (0.088, 0.092, 0.082), (sx, 0, 1.38), torso_pivot, m_shirt, u=18, v=14)
        add_rounded_box(f"Patch_{sx}", (0.018, 0.072, 0.052), (sx + (0.086 if sx > 0 else -0.086), 0.0, 1.365), torso_pivot, m_accent, bevel=0.005)

    # Slim fitted tactical hydration pack hugging back closely
    add_rounded_box("Backpack", (0.21, 0.082, 0.26), (0, -0.155, 1.27), torso_pivot, m_vest if is_ct else m_pants, bevel=0.022, segs=2)
    add_capsule("Antenna", 0.005, 0.003, 0.24, (-0.078, -0.155, 1.50), torso_pivot, m_gear, segs=8)
    # Natural trapezius neck slopes connecting shoulders to neck
    add_ellipsoid("Traps", (0.155, 0.095, 0.065), (0, 0, 1.445), torso_pivot, m_shirt, u=16, v=10)

    # ==================== HEAD PIVOT (neck base Z=1.46) ====================
    head_pivot = add_empty("HeadPivot", (0, 0, 1.46), torso_pivot)

    # Smooth sculpted neck & anatomical human head with eyes, brows, nose & ears
    add_capsule("Neck", 0.058, 0.054, 0.11, (0, 0, 1.49), head_pivot, m_vest if is_ct else m_skin, segs=18)
    add_ellipsoid("HeadSkull", (0.098, 0.112, 0.122), (0, 0.01, 1.615), head_pivot, m_skin, u=24, v=18)
    add_ellipsoid("Jaw", (0.078, 0.088, 0.068), (0, 0.022, 1.545), head_pivot, m_skin, u=20, v=14)
    add_ellipsoid("Nose", (0.018, 0.032, 0.026), (0, 0.116, 1.605), head_pivot, m_skin, u=12, v=10)
    for ex in [-0.034, 0.034]:
        add_ellipsoid(f"Eye_{ex}", (0.012, 0.010, 0.009), (ex, 0.106, 1.628), head_pivot, m_eye, u=10, v=8)
        add_rounded_box(f"Brow_{ex}", (0.032, 0.014, 0.008), (ex, 0.108, 1.644), head_pivot, m_brow, bevel=0.003)
    for ex in [-0.096, 0.096]:
        add_ellipsoid(f"Ear_{ex}", (0.016, 0.022, 0.032), (ex, 0.0, 1.605), head_pivot, m_skin, u=10, v=8)

    if is_ct:
        # Balaclava lower face mask
        add_ellipsoid("Balaclava", (0.096, 0.105, 0.082), (0, 0.018, 1.555), head_pivot, m_vest, u=22, v=14)
        # Sculpted high-cut FAST ballistic helmet with rails, strobe & goggle strap
        add_ellipsoid("HelmetShell", (0.126, 0.138, 0.112), (0, 0.0, 1.668), head_pivot, m_vest, u=26, v=18)
        add_rounded_box("NVGMount", (0.048, 0.028, 0.048), (0, 0.128, 1.682), head_pivot, m_gear, bevel=0.008)
        add_rounded_box("HelmetStrobe", (0.042, 0.056, 0.022), (0, -0.02, 1.775), head_pivot, m_gear, bevel=0.006)
        add_rounded_box("HelmetStripe", (0.036, 0.18, 0.016), (0, 0.0, 1.768), head_pivot, m_accent, bevel=0.006)
        for rx in [-0.122, 0.122]:
            add_rounded_box(f"HelmetRail_{rx}", (0.016, 0.11, 0.024), (rx, 0.025, 1.652), head_pivot, m_gear, bevel=0.004)
        add_rounded_box("GoggleStrap", (0.256, 0.24, 0.034), (0, -0.01, 1.64), head_pivot, m_vest, bevel=0.008)
        # Curved tactical goggles catching sky reflections
        add_rounded_box("GoggleFrame", (0.172, 0.056, 0.062), (0, 0.102, 1.635), head_pivot, m_gear, bevel=0.016, segs=3)
        add_rounded_box("GoggleLens", (0.152, 0.026, 0.046), (0, 0.126, 1.635), head_pivot, m_lens, bevel=0.01, segs=3)
        # Headset ear cups & boom mic
        for ex in [-0.118, 0.118]:
            add_ellipsoid(f"Earcup_{ex}", (0.032, 0.044, 0.048), (ex, 0.002, 1.608), head_pivot, m_gear, u=14, v=10)
        add_capsule("Mic", 0.005, 0.005, 0.095, (-0.065, 0.095, 1.565), head_pivot, m_gear, rot=(0, 1.25, 0.3), segs=8)
    else:
        # Layered desert shemagh scarf wrapping neck & jaw
        add_ellipsoid("ShemaghNeck", (0.118, 0.122, 0.088), (0, 0.008, 1.525), head_pivot, m_scarf, u=22, v=14)
        add_ellipsoid("ShemaghTail", (0.095, 0.065, 0.105), (0.04, 0.095, 1.465), head_pivot, m_scarf, u=16, v=12)
        # Desert wrapped cloth headscarf / cap
        add_ellipsoid("HeadWrap", (0.118, 0.132, 0.092), (0, 0.0, 1.675), head_pivot, m_wrap, u=24, v=16)
        add_ellipsoid("WrapBand", (0.124, 0.134, 0.036), (0, 0.006, 1.655), head_pivot, m_scarf, u=22, v=12)
        # Curved dark tactical sunglasses
        add_rounded_box("ShadesFrame", (0.165, 0.044, 0.044), (0, 0.106, 1.622), head_pivot, m_gear, bevel=0.012)
        add_rounded_box("ShadesLens", (0.148, 0.022, 0.034), (0, 0.124, 1.622), head_pivot, m_lens, bevel=0.008)

    # ==================== ARMS PIVOT (natural bent-elbow tactical rifle stance!) ====================
    arms_pivot = add_empty("ArmsPivot", (0, 0, 1.38), torso_pivot)

    def add_limb_seg(name, p1, p2, r1, r2, mat):
        from mathutils import Vector
        v1 = Vector(p1)
        v2 = Vector(p2)
        d = v2 - v1
        mid = (v1 + v2) * 0.5
        length = max(0.02, d.length)
        rot_quat = Vector((0, 0, 1)).rotation_difference(d.normalized())
        bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=r1, radius2=r2, depth=length, location=mid)
        obj = bpy.context.active_object
        obj.name = name
        obj.rotation_mode = "QUATERNION"
        obj.rotation_quaternion = rot_quat
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        return attach(obj, arms_pivot, mat)

    # Right arm: natural shoulder -> tucked elbow -> forward grip hand
    r_sh = (0.22, 0.01, 1.37)
    r_el = (0.25, 0.08, 1.19)
    r_ha = (0.19, 0.27, 1.27)
    add_limb_seg("BicepRight", r_sh, r_el, 0.064, 0.056, m_shirt)
    add_ellipsoid("ElbowRight", (0.056, 0.056, 0.056), r_el, arms_pivot, m_gear, u=12, v=10)
    add_limb_seg("ForearmRight", r_el, r_ha, 0.054, 0.045, m_shirt if is_ct else m_skin)
    add_ellipsoid("HandRight", (0.036, 0.044, 0.036), r_ha, arms_pivot, m_glove, u=12, v=10)
    add_rounded_box("KnuckleR", (0.042, 0.036, 0.018), (r_ha[0], r_ha[1] + 0.012, r_ha[2] + 0.022), arms_pivot, m_gear, bevel=0.005)

    # Left arm: natural shoulder -> lowered elbow across torso -> support hand under rifle handguard
    l_sh = (-0.22, 0.01, 1.37)
    l_el = (-0.16, 0.14, 1.18)
    l_ha = (0.16, 0.44, 1.28)
    add_limb_seg("BicepLeft", l_sh, l_el, 0.064, 0.056, m_shirt)
    add_ellipsoid("ElbowLeft", (0.056, 0.056, 0.056), l_el, arms_pivot, m_gear, u=12, v=10)
    add_limb_seg("ForearmLeft", l_el, l_ha, 0.054, 0.044, m_shirt if is_ct else m_skin)
    add_ellipsoid("HandLeft", (0.036, 0.044, 0.036), l_ha, arms_pivot, m_glove, u=12, v=10)
    add_rounded_box("KnuckleL", (0.042, 0.036, 0.018), (l_ha[0], l_ha[1] + 0.012, l_ha[2] + 0.022), arms_pivot, m_gear, bevel=0.005)
    # Tactical wristwatch on left wrist
    add_rounded_box("WristWatch", (0.058, 0.028, 0.058), (0.09, 0.36, 1.255), arms_pivot, m_gear, bevel=0.008)

    path = os.path.join(OUT_DIR, f"operator_{team}.glb")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=False,
        export_apply=False,  # preserve pivot empty hierarchy for live animation!
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    size_kb = os.path.getsize(path) / 1024
    print(f"[EXPORTED] operator_{team}.glb ({size_kb:.1f} KB)")


if __name__ == "__main__":
    print("=== DUSTLINE BLENDER 5.3 HUMAN OPERATOR BUILD ===")
    build_operator("ct")
    build_operator("t")
    print("=== OPERATORS EXPORTED SUCCESSFULLY ===")

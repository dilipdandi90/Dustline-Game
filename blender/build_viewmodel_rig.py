"""
DUSTLINE — Blender 5.3.1 Rigged FPS Viewmodel Builder (Single Armature + Child Of + NLA Actions)
Builds public/models/ak47_rigged.glb with:
  - Single Armature: root, gun_root, magazine (child of gun_root), bolt (child of gun_root), left_hand
  - Child Of bone constraint on 'magazine' targeting 'left_hand' (0.0 -> 1.0 -> 0.0 during Reload)
  - 4 Baked NLA Actions: Idle, Fire, Reload (2.2s, mag click-in at 1.45s!), Equip
"""

import os
import math
import bpy
from mathutils import Vector

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "models"))
os.makedirs(OUT_DIR, exist_ok=True)
FPS = 24


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = FPS


def make_mat(name, color, metallic=0.0, roughness=0.5):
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
    return mat


def set_smooth(obj):
    if obj.type == "MESH" and obj.data.polygons:
        for p in obj.data.polygons:
            p.use_smooth = True


def add_bevel(obj, width=0.004, segments=2):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    set_smooth(obj)


def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.003):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        add_bevel(obj, width=bevel, segments=2)
    obj.data.materials.append(mat)
    return obj


def add_cyl(name, r, d, loc, mat, rot=(math.pi / 2, 0, 0), verts=18):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=d, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    set_smooth(obj)
    obj.data.materials.append(mat)
    return obj


def add_limb(name, p1, p2, r1, r2, mat):
    v1, v2 = Vector(p1), Vector(p2)
    d = v2 - v1
    mid = (v1 + v2) * 0.5
    rot_q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=r1, radius2=r2, depth=max(0.01, d.length), location=mid)
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = rot_q
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    set_smooth(obj)
    obj.data.materials.append(mat)
    return obj


def join_to_bone(objs, arm_obj, bone_name, mesh_name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    merged = bpy.context.active_object
    merged.name = mesh_name
    merged.parent = arm_obj
    merged.parent_type = "BONE"
    merged.parent_bone = bone_name
    merged.matrix_parent_inverse = (arm_obj.matrix_world @ arm_obj.pose.bones[bone_name].matrix).inverted()
    return merged


def build_rigged_ak47():
    clear_scene()

    m_gun = make_mat("Gunmetal", (0.075, 0.080, 0.088), metallic=0.62, roughness=0.55)
    m_dark = make_mat("DarkSteel", (0.045, 0.048, 0.054), metallic=0.58, roughness=0.62)
    m_chrome = make_mat("Chrome", (0.58, 0.62, 0.66), metallic=0.92, roughness=0.26)
    m_wood = make_mat("Walnut", (0.31, 0.14, 0.055), metallic=0.0, roughness=0.54)
    m_rubber = make_mat("Rubber", (0.06, 0.06, 0.065), metallic=0.0, roughness=0.88)
    m_skin = make_mat("HumanSkin", (0.74, 0.54, 0.40), metallic=0.0, roughness=0.58)
    m_glove = make_mat("TacGlove", (0.11, 0.115, 0.12), metallic=0.02, roughness=0.76)
    m_sleeve = make_mat("TacSleeve", (0.16, 0.22, 0.28), metallic=0.0, roughness=0.88)

    # 1. Single Armature: root -> gun_root -> (magazine, bolt), plus left_hand
    bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))
    arm_obj = bpy.context.active_object
    arm_obj.name = "ViewmodelRig"
    arm = arm_obj.data
    # Rename default bone to root
    b_root = arm.edit_bones[0]
    b_root.name = "root"
    b_root.head = (0, 0, 0)
    b_root.tail = (0, 0.1, 0)

    b_gun = arm.edit_bones.new("gun_root")
    b_gun.head = (0, 0, 0)
    b_gun.tail = (0, 0.25, 0)
    b_gun.parent = b_root

    b_mag = arm.edit_bones.new("magazine")
    b_mag.head = (0, 0.145, -0.04)
    b_mag.tail = (0, 0.145, -0.20)
    b_mag.parent = b_gun

    b_bolt = arm.edit_bones.new("bolt")
    b_bolt.head = (0.028, 0.11, 0.012)
    b_bolt.tail = (0.028, 0.04, 0.012)
    b_bolt.parent = b_gun

    b_lhand = arm.edit_bones.new("left_hand")
    b_lhand.head = (-0.008, 0.31, -0.035)
    b_lhand.tail = (-0.008, 0.42, -0.035)
    b_lhand.parent = b_root

    bpy.ops.object.mode_set(mode="POSE")
    # Set Euler XYZ on pose bones for crisp keyframing
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    # Child Of constraint on magazine targeting left_hand!
    c_child = arm_obj.pose.bones["magazine"].constraints.new("CHILD_OF")
    c_child.name = "MagToHand"
    c_child.target = arm_obj
    c_child.subtarget = "left_hand"
    c_child.influence = 0.0

    bpy.ops.object.mode_set(mode="OBJECT")

    # 2. Build Gun Receiver + Right Hand -> attached to gun_root
    gun_parts = [
        add_box("rec", (0.048, 0.30, 0.068), (0, 0.08, 0), m_gun, bevel=0.006),
        add_box("cover", (0.044, 0.26, 0.024), (0, 0.065, 0.038), m_dark, bevel=0.007),
        add_box("sel", (0.008, 0.055, 0.012), (0.027, 0.02, -0.004), m_chrome, bevel=0.002),
        add_box("stock", (0.042, 0.23, 0.068), (0, -0.17, -0.014), m_wood, bevel=0.008),
        add_box("pad", (0.044, 0.018, 0.074), (0, -0.292, -0.015), m_rubber, bevel=0.004),
        add_box("hg_low", (0.050, 0.19, 0.044), (0, 0.31, -0.004), m_wood, bevel=0.007),
        add_box("hg_top", (0.044, 0.14, 0.028), (0, 0.30, 0.030), m_wood, bevel=0.006),
        add_cyl("barrel", 0.010, 0.38, (0, 0.56, 0.012), m_dark, verts=20),
        add_cyl("gas", 0.011, 0.22, (0, 0.38, 0.038), m_gun, verts=16),
        add_cyl("rod", 0.0035, 0.30, (0, 0.52, -0.006), m_chrome, verts=10),
        add_cyl("muzzle", 0.013, 0.042, (0, 0.755, 0.012), m_gun, verts=16),
        add_box("rsight", (0.026, 0.052, 0.022), (0, 0.19, 0.048), m_dark, bevel=0.003),
        add_box("fsight", (0.016, 0.024, 0.048), (0, 0.69, 0.034), m_dark, bevel=0.002),
        add_box("grip", (0.032, 0.044, 0.105), (0, -0.01, -0.08), m_wood, bevel=0.006),
        add_box("tguard", (0.010, 0.058, 0.026), (0, 0.045, -0.044), m_dark, bevel=0.002),
        # Right hand + forearm gripping pistol grip
        add_box("r_palm", (0.048, 0.068, 0.078), (0.008, -0.01, -0.075), m_glove, bevel=0.014),
        add_limb("r_idx", (0.022, 0.0, -0.053), (0.012, 0.046, -0.051), 0.009, 0.007, m_skin),
        add_limb("r_f0", (0.022, 0.002, -0.077), (-0.018, 0.016, -0.081), 0.0095, 0.0075, m_glove),
        add_limb("r_f1", (0.022, 0.002, -0.095), (-0.018, 0.016, -0.099), 0.0095, 0.0075, m_glove),
        add_limb("r_thumb", (-0.018, -0.02, -0.057), (-0.022, 0.022, -0.049), 0.010, 0.008, m_skin),
        add_limb("r_wrist", (0.016, -0.05, -0.085), (0.055, -0.17, -0.13), 0.032, 0.038, m_skin),
        add_limb("r_sleeve", (0.055, -0.17, -0.13), (0.11, -0.35, -0.195), 0.042, 0.048, m_sleeve),
    ]
    join_to_bone(gun_parts, arm_obj, "gun_root", "AK47_Body")

    # 3. Build Bolt -> attached to bolt bone
    bolt_parts = [add_box("bolt_handle", (0.034, 0.052, 0.016), (0.03, 0.11, 0.012), m_chrome, bevel=0.003)]
    join_to_bone(bolt_parts, arm_obj, "bolt", "AK47_Bolt")

    # 4. Build Curved Banana Magazine -> attached to magazine bone
    mag_parts = []
    for mi in range(5):
        ang = mi * 0.085
        my = 0.145 + math.sin(ang) * 0.09
        mz = -0.052 - mi * 0.032
        mag_parts.append(add_box(f"mag_{mi}", (0.030, 0.054, 0.038), (0, my, mz), m_dark, rot=(-ang, 0, 0), bevel=0.004))
    join_to_bone(mag_parts, arm_obj, "magazine", "AK47_Magazine")

    # 5. Build Left Hand + Forearm + Watch -> attached to left_hand bone
    lhand_parts = [
        add_box("l_palm", (0.064, 0.078, 0.038), (-0.008, 0.31, -0.037), m_glove, bevel=0.012),
        add_limb("l_thumb", (-0.030, 0.30, -0.015), (-0.028, 0.35, 0.007), 0.010, 0.008, m_skin),
        add_limb("l_f0", (-0.026, 0.286, -0.033), (0.026, 0.286, -0.021), 0.009, 0.007, m_glove),
        add_limb("l_f1", (-0.026, 0.304, -0.033), (0.026, 0.304, -0.021), 0.009, 0.007, m_glove),
        add_limb("l_f2", (-0.026, 0.322, -0.033), (0.026, 0.322, -0.021), 0.009, 0.007, m_glove),
        add_limb("l_wrist", (-0.028, 0.27, -0.043), (-0.085, 0.09, -0.11), 0.031, 0.037, m_skin),
        add_cyl("watch", 0.034, 0.022, (-0.044, 0.22, -0.061), m_dark, rot=(math.pi * 0.42, 0, -0.25), verts=14),
        add_limb("l_sleeve", (-0.085, 0.09, -0.11), (-0.17, -0.11, -0.185), 0.041, 0.048, m_sleeve),
    ]
    join_to_bone(lhand_parts, arm_obj, "left_hand", "LeftHand_Arm")

    # 6. Create 4 Distinct NLA Actions: Idle, Fire, Reload, Equip
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    pb_gun = arm_obj.pose.bones["gun_root"]
    pb_bolt = arm_obj.pose.bones["bolt"]
    pb_lhand = arm_obj.pose.bones["left_hand"]

    def reset_pose():
        for pb in arm_obj.pose.bones:
            pb.location = (0, 0, 0)
            pb.rotation_euler = (0, 0, 0)
        c_child.influence = 0.0

    def kf_all(frame):
        for pb in [pb_gun, pb_bolt, pb_lhand]:
            pb.keyframe_insert("location", frame=frame)
            pb.keyframe_insert("rotation_euler", frame=frame)
        c_child.keyframe_insert("influence", frame=frame)

    def push_action(name):
        act = bpy.data.actions.new(name=name)
        arm_obj.animation_data_create()
        arm_obj.animation_data.action = act
        return act

    def commit_nla(act, start_f, end_f):
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = act.name
        strip = track.strips.new(act.name, int(start_f), act)
        strip.action_frame_start = start_f
        strip.action_frame_end = end_f
        arm_obj.animation_data.action = None

    # --- Action 1: Idle (48 frames = 2.0s subtle breathing) ---
    act_idle = push_action("Idle")
    reset_pose()
    kf_all(1)
    pb_gun.location = (0, 0, 0.004)
    pb_lhand.location = (0, 0, 0.004)
    kf_all(24)
    reset_pose()
    kf_all(48)
    commit_nla(act_idle, 1, 48)

    # --- Action 2: Fire (6 frames = 0.25s crisp bolt blowback + kick) ---
    act_fire = push_action("Fire")
    reset_pose()
    kf_all(1)
    pb_gun.location = (0, -0.032, 0.008)
    pb_gun.rotation_euler = (0.045, 0, 0)
    pb_bolt.location = (0, -0.075, 0)
    pb_lhand.location = (0, -0.032, 0.008)
    pb_lhand.rotation_euler = (0.045, 0, 0)
    kf_all(2)
    reset_pose()
    kf_all(6)
    commit_nla(act_fire, 1, 6)

    # --- Action 3: Reload (53 frames = 2.2s, mag clicks in at frame 35 = 1.45s!) ---
    act_reload = push_action("Reload")
    reset_pose()
    kf_all(1)

    # Tilt gun slightly to expose magwell + left hand grabs mag (frame 10 = 0.42s)
    pb_gun.rotation_euler = (0.18, -0.24, 0.12)
    pb_lhand.location = (0.0, -0.16, -0.06)
    pb_lhand.rotation_euler = (0.1, -0.15, 0.0)
    c_child.influence = 0.0
    kf_all(10)

    # Grabbed! Influence = 1.0 (frame 11)
    c_child.influence = 1.0
    c_child.keyframe_insert("influence", frame=11)

    # Pull mag down out of gun (frame 22 = 0.92s)
    pb_lhand.location = (-0.04, -0.18, -0.28)
    pb_lhand.rotation_euler = (-0.22, -0.15, 0.0)
    kf_all(22)

    # Fresh mag clicks back into gun at frame 35 (1.458s == AMMO_COMMIT_TIME!)
    pb_gun.rotation_euler = (0.14, -0.18, 0.08)
    pb_lhand.location = (0.0, -0.16, -0.06)
    pb_lhand.rotation_euler = (0.1, -0.12, 0.0)
    c_child.influence = 1.0
    kf_all(34)
    c_child.influence = 0.0
    kf_all(35)

    # Left hand pulls bolt handle back (frame 42) & releases (frame 47)
    pb_gun.rotation_euler = (0.06, -0.12, 0.04)
    pb_lhand.location = (0.03, -0.22, 0.05)
    pb_bolt.location = (0, -0.07, 0)
    kf_all(42)

    pb_bolt.location = (0, 0, 0)
    kf_all(47)

    # Return cleanly to Idle (frame 53 = 2.2s)
    reset_pose()
    kf_all(53)
    commit_nla(act_reload, 1, 53)

    # --- Action 4: Equip (10 frames = 0.42s crisp raise) ---
    act_equip = push_action("Equip")
    reset_pose()
    pb_gun.location = (0, -0.06, -0.18)
    pb_gun.rotation_euler = (-0.38, 0.12, 0)
    pb_lhand.location = (0, -0.06, -0.18)
    pb_lhand.rotation_euler = (-0.38, 0.12, 0)
    kf_all(1)
    reset_pose()
    kf_all(10)
    commit_nla(act_equip, 1, 10)

    bpy.ops.object.mode_set(mode="OBJECT")

    out_path = os.path.join(OUT_DIR, "ak47_rigged.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_bake_animation=True,
        export_force_sampling=True,
        export_materials="EXPORT",
    )
    print(f"[EXPORTED] ak47_rigged.glb ({os.path.getsize(out_path)/1024:.1f} KB)")


if __name__ == "__main__":
    build_rigged_ak47()

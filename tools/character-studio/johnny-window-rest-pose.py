# SPDX-License-Identifier: GPL-3.0-only
"""Use the installer resting pose as the base for the window-edge idle."""
from math import atan2, cos, pi, sin, tau

import bpy
from mathutils import Matrix, Quaternion, Vector


UP = Vector((0, 0, 1))
WINDOW_CONTACT_Z = .62


def axes(direction, normal):
    x = direction.normalized()
    y = normal.cross(x).normalized()
    return Matrix((x, y, x.cross(y))).transposed()


def orient(bone, rotation):
    matrix = rotation.to_4x4() @ bone.matrix
    matrix.translation = bone.head
    bone.matrix = matrix
    bpy.context.view_layer.update()


def body_points(family):
    graph = bpy.context.evaluated_depsgraph_get()
    for source in bpy.data.collections['silverhand_riot__no_glasses'].all_objects:
        if source.type != 'MESH' or source.hide_render or source.users_collection[0].hide_render:
            continue
        if source.users_collection[0].name.startswith(family):
            obj = source.evaluated_get(graph)
            yield from (obj.matrix_world @ vertex.co for vertex in obj.data.vertices)


def support_leg(rig, side, floor, longitudinal):
    thigh, calf, foot = (rig.pose.bones[side + suffix] for suffix in ('UpLeg', 'Leg', 'Foot'))
    hip, knee, ankle = (bone.head.copy() for bone in (thigh, calf, foot))
    a, b = (knee - hip).length, (ankle - knee).length
    split = (rig.pose.bones['LeftFoot'].head + rig.pose.bones['RightFoot'].head).dot(longitudinal) / 2
    soles = [point.z for point in body_points('s1_')
             if (point.dot(longitudinal) > split) == (side == 'Left')]
    target = ankle.copy()
    target.z += floor - min(soles)
    # Keep heel contact within the leg's reach.
    horizontal = target - hip
    vertical = horizontal.z
    horizontal.z = 0
    reach = min(horizontal.length, ((a + b - .004) ** 2 - vertical ** 2) ** .5)
    target = hip + horizontal.normalized() * reach + UP * vertical
    axis = (target - hip).normalized()
    pole = knee - hip
    pole = (pole - axis * pole.dot(axis)).normalized()
    distance = (target - hip).length
    span = (a ** 2 - b ** 2 + distance ** 2) / (2 * distance)
    planted_knee = hip + axis * span + pole * (a ** 2 - span ** 2) ** .5
    orientation = foot.matrix.copy()
    orient(thigh, (knee - hip).rotation_difference(planted_knee - hip).to_matrix())
    orient(calf, (foot.head - calf.head).rotation_difference(target - calf.head).to_matrix())
    orientation.translation = foot.head
    foot.matrix = orientation
    bpy.context.view_layer.update()


def cradle_head(rig, side, head, longitudinal, out, wrist_reach, wrist_width, wrist_drop, elbow_raise):
    upper = rig.pose.bones[side + 'Arm']
    forearm = rig.pose.bones[side + 'ForeArm']
    palm = rig.pose.bones[side + 'Hand']
    shoulder, rest_elbow, rest_wrist = (bone.head.copy() for bone in (upper, forearm, palm))
    upper_length = (rest_elbow - shoulder).length
    lower_length = (rest_wrist - rest_elbow).length
    wrist = head - longitudinal * wrist_reach + out * wrist_width - UP * wrist_drop
    shoulder_line = wrist - shoulder
    distance = shoulder_line.length
    assert abs(upper_length - lower_length) < distance < upper_length + lower_length
    axis = shoulder_line.normalized()
    guide = out + UP * elbow_raise + longitudinal * .43
    pole = (guide - axis * guide.dot(axis)).normalized()
    span = (upper_length ** 2 - lower_length ** 2 + distance ** 2) / (2 * distance)
    elbow = shoulder + axis * span + pole * (upper_length ** 2 - span ** 2) ** .5
    upper_goal, lower_goal = elbow - shoulder, wrist - elbow
    old_upper, old_lower = rest_elbow - shoulder, rest_wrist - rest_elbow
    normal_goal = upper_goal.cross(lower_goal)
    orient(upper, axes(upper_goal, normal_goal) @ axes(old_upper, old_upper.cross(old_lower)).transposed())
    moved_forearm = palm.head - forearm.head
    moved_normal = (forearm.head - shoulder).cross(moved_forearm)
    orient(forearm, axes(lower_goal, normal_goal) @ axes(moved_forearm, moved_normal).transposed())
    assert (palm.head - wrist).length < .001

    p = lambda part: rig.pose.bones[side + 'Hand' + part].head
    forward = p('Middle1') - wrist
    across = p('Index1') - p('Pinky1')
    palm_direction = longitudinal * .46 - out + UP * .12
    orient(palm, axes(palm_direction, -UP) @ axes(forward, forward.cross(across)).transposed())
    for bone in palm.children_recursive:
        if bone.name.startswith(side + 'Hand'):
            translation, rotation, scale = bone.matrix_basis.decompose()
            bone.matrix_basis = Matrix.LocRotScale(translation, rotation.slerp(Quaternion(), .35), scale)
    bpy.context.view_layer.update()


def support_head(rig, floor):
    head = rig.pose.bones['Head']
    neck = rig.pose.bones['Neck']
    facing = head.matrix.copy()
    for _ in range(3):
        hair_base = min(point.z for point in body_points('hh_'))
        direction = head.head - neck.head
        correction = direction.rotation_difference(direction + UP * (floor - hair_base))
        orient(neck, correction.to_matrix())
        facing.translation = head.head
        head.matrix = facing
        bpy.context.view_layer.update()


def support_window_back(rig):
    # Place the back of the trousers on the window before settling the spine.
    pelvis = min(point.z for point in body_points('l1_') if -.09 < point.x < .08)
    root = rig.pose.bones['Root']
    root.matrix = Matrix.Translation(UP * (WINDOW_CONTACT_Z - pelvis)) @ root.matrix
    bpy.context.view_layer.update()

    # Articulate at the lumbar joint so the shoulder blades settle onto the
    # same plane without rocking the hips or raising either leg.
    spine = rig.pose.bones['Spine']
    for _ in range(3):
        back = min((point for point in body_points('t2_') if -.53 < point.x < -.27),
                   key=lambda point: point.z)
        lever = spine.head.x - back.x
        slope = (WINDOW_CONTACT_Z - back.z) / lever
        orient(spine, Quaternion((0, 1, 0), atan2(slope, 1)).to_matrix())


def installer_rest_pose(rig):
    """Pose the head, back and legs the same way for both surfaces."""
    animation = rig.animation_data
    animation.action = None
    for track in list(animation.nla_tracks):
        animation.nla_tracks.remove(track)
    for bone in rig.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    action = bpy.data.actions['johnny__lie_bed_180__lh_on_chest__01']
    animation.action = action
    animation.action_slot = action.slots[0]
    bpy.context.scene.frame_set(round(action.frame_range[0]) + 10)
    bpy.context.view_layer.update()
    baselines = {bone.name: bone.matrix_basis.copy() for bone in rig.pose.bones}
    animation.action = None
    for name, basis in baselines.items():
        rig.pose.bones[name].matrix_basis = basis
    bpy.context.view_layer.update()

    head_bone = rig.pose.bones['Head']
    head = head_bone.head.copy()
    feet = (rig.pose.bones['LeftFoot'].head + rig.pose.bones['RightFoot'].head) / 2
    longitudinal = feet - head
    longitudinal.z = 0
    longitudinal.normalize()
    camera_side = longitudinal.cross(UP)
    floor = min(point.z for point in body_points('t2_'))
    hair_base = min(point.z for point in body_points('hh_'))
    neck = rig.pose.bones['Neck']
    facing = head_bone.matrix.copy()
    direction = head - neck.head
    orient(neck, direction.rotation_difference(direction + UP * (floor - hair_base)).to_matrix())
    facing.translation = head_bone.head
    head_bone.matrix = facing
    bpy.context.view_layer.update()
    head = head_bone.head.copy()
    for side in ('Left', 'Right'):
        support_leg(rig, side, floor, longitudinal)
    feet = (rig.pose.bones['LeftFoot'].head + rig.pose.bones['RightFoot'].head) / 2
    cradle_head(rig, 'Left', head, longitudinal, -camera_side, .155, .102, .080, .22)
    cradle_head(rig, 'Right', head, longitudinal, camera_side, .133, .118, .079, .10)
    return head, feet, longitudinal, camera_side, floor


def window_rest_pose(rig, phase, target_limb):
    head, feet, longitudinal, _, floor = installer_rest_pose(rig)
    # The desktop view flips Blender X. Running head-to-feet along +X keeps the
    # feet on the screen left, with the back supported by the ledge.
    turn = Matrix.Rotation(-atan2(longitudinal.y, longitudinal.x), 4, 'Z')
    center = turn @ ((head + feet) / 2)
    shift = Matrix.Translation(Vector((-center.x, -center.y, WINDOW_CONTACT_Z - floor)))
    root = rig.pose.bones['Root']
    root.matrix = shift @ turn @ root.matrix
    bpy.context.view_layer.update()

    # Two breaths and one slower weight shift. Hips and both heel positions
    # remain planted and the two ends of the loop use the same resting pose.
    breath = (1 - cos(2 * tau * phase)) / 2
    weight_shift = sin(pi * ((phase - .25) / .55)) ** 2 if .25 < phase < .80 else 0
    orient(rig.pose.bones['Spine1'], Quaternion((0, 1, 0), .018 * breath).to_matrix())
    orient(rig.pose.bones['Spine2'], Quaternion((1, 0, 0), -.040 * weight_shift).to_matrix())
    if weight_shift > 0:
        side = max(('Left', 'Right'), key=lambda side: rig.pose.bones[side + 'Leg'].head.z)
        thigh, knee, foot = (rig.pose.bones[side + part] for part in ('UpLeg', 'Leg', 'Foot'))
        pole = knee.head - thigh.head + Vector((0, .10 * weight_shift, 0))
        target_limb(rig, [thigh.name, knee.name, foot.name], foot.head.copy(), pole, True)
    support_window_back(rig)
    support_head(rig, WINDOW_CONTACT_Z)
    for side in ('Left', 'Right'):
        support_leg(rig, side, WINDOW_CONTACT_Z, Vector((1, 0, 0)))

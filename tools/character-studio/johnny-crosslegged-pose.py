# SPDX-License-Identifier: GPL-3.0-only
"""Author Johnny's cross-legged desktop floor pose on the Studio body rig."""

import math

import bpy
from mathutils import Quaternion, Vector


def crosslegged_pose(rig, target_limb, body, graph):
    pelvis = rig.pose.bones['Hips']
    matrix = pelvis.matrix.copy()
    matrix.translation.z = .092
    pelvis.matrix = matrix
    bpy.context.view_layer.update()

    spine = rig.pose.bones['Spine']
    matrix = Quaternion((1., 0., 0.), -.15).to_matrix().to_4x4() @ spine.matrix
    matrix.translation = spine.head
    spine.matrix = matrix
    bpy.context.view_layer.update()

    # Make the left shin cross in front of the right one. The difference in
    # depth allows both knees to settle outwards without intersecting the boots.
    limbs = (
        ('Left', (.140, .565, .108), (-1., .0, .22), .98, (-.262, .354, .268)),
        ('Right', (-.148, .365, .0881), (1., -.04, .20), -.92, (.274, .326, .250)),
    )
    up = Vector((0., 0., 1.))
    for side, ankle, knee_pole, toe_yaw, wrist in limbs:
        target_limb(rig, [side + part for part in ('UpLeg', 'Leg', 'Foot')], ankle, knee_pole, True)
        boot = rig.pose.bones[side + 'Foot']
        toe = rig.pose.bones[side + 'ToeBase'].head - boot.head
        yaw = math.atan2(toe.x, toe.y) - toe_yaw
        outward = Vector((math.sin(toe_yaw), math.cos(toe_yaw), 0.))
        pitch = Quaternion(outward.cross(up), math.radians(60))
        matrix = (pitch @ Quaternion(up, yaw)).to_matrix().to_4x4() @ boot.matrix
        matrix.translation = boot.head
        boot.matrix = matrix
        bpy.context.view_layer.update()

        elbow_pole = (-1. if side == 'Left' else 1., -.36, -.66)
        target_limb(rig, [side + part for part in ('Arm', 'ForeArm', 'Hand')], wrist, elbow_pole)

    # After the cross, their positions on the X axis are reversed. Retarget
    # each ankle vertically to plant the rounded heel on the hip's support
    # plane while preserving the raised toe and the leg's bone lengths.
    shoes = next(obj for obj in body if obj.users_collection[0].name.startswith('s1_'))
    split = (rig.pose.bones['LeftFoot'].head.x + rig.pose.bones['RightFoot'].head.x) / 2
    for side, _, knee_pole, _, _ in limbs:
        ankle = rig.pose.bones[side + 'Foot'].head.copy()
        heel = min(vertex.co.z for vertex in shoes.evaluated_get(graph).data.vertices
                   if (vertex.co.x > split) == (side == 'Left'))
        ankle.z += -.005 - heel
        target_limb(rig, [side + part for part in ('UpLeg', 'Leg', 'Foot')], ankle, knee_pole, True)

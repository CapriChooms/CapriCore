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

    # Turn the knees out and fold the ankles in under the opposite shins.
    # Set the front and back shins at different depths to leave space to cross.
    limbs = (
        ('Left', (.040, .400, .092), (-1., .0, .40), 1.52, -.53, (-.326, .295, .314)),
        ('Right', (-.040, .235, .087), (1., .0, .31), -1.51, .49, (.345, .270, .308)),
    )
    up = Vector((0., 0., 1.))
    shoes = next(obj for obj in body if obj.users_collection[0].name.startswith('s1_'))
    for side, ankle, knee_pole, toe_yaw, boot_roll, wrist in limbs:
        leg = [side + part for part in ('UpLeg', 'Leg', 'Foot')]
        target_limb(rig, leg, ankle, knee_pole, True, hinge=True)
        boot = rig.pose.bones[side + 'Foot']
        toe = rig.pose.bones[side + 'ToeBase'].head - boot.head
        yaw = math.atan2(toe.x, toe.y) - toe_yaw
        outward = Vector((math.sin(toe_yaw), math.cos(toe_yaw), 0.))
        bank = Quaternion(outward, boot_roll)
        matrix = (bank @ Quaternion(up, yaw)).to_matrix().to_4x4() @ boot.matrix
        matrix.translation = boot.head
        boot.matrix = matrix
        bpy.context.view_layer.update()

        # Set the outer edge of each boot on the floor using its skin weights.
        boot_groups = {shoes.vertex_groups[side + part].index for part in ('Foot', 'ToeBase')}
        posed_shoes = shoes.evaluated_get(graph).data.vertices
        support = min(
            vertex.co.z for vertex in posed_shoes
            if any(weight.group in boot_groups and weight.weight > .5 for weight in vertex.groups)
        )
        planted = boot.head.copy()
        planted.z += -.005 - support
        target_limb(rig, leg, planted, knee_pole, True, hinge=True)

        elbow_pole = (-1. if side == 'Left' else 1., -.36, -.66)
        target_limb(rig, [side + part for part in ('Arm', 'ForeArm', 'Hand')], wrist, elbow_pole)

# SPDX-License-Identifier: GPL-3.0-only
"""Bake Johnny's floor pose and looped window rest from the Studio rig.

Open the studio scene in Blender and pass -- <current Rig> <output folder>.
The compact pose overlays leave the installed model and clips untouched.
"""
import gzip
import json
from pathlib import Path
import runpy
import struct
import sys

import bpy
from mathutils import Matrix, Vector
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from importlib.machinery import SourceFileLoader

studio = SourceFileLoader('desktop_body', str(Path(__file__).with_name('bake-johnny-gestures.py'))).load_module()
EDGE_FRAMES = 13
EDGE_RATE = 2


def mesh_reference(filename):
    payload = gzip.decompress(filename.read_bytes())
    start = 4 + struct.unpack_from('<I', payload)[0]
    header = json.loads(payload[4:start])
    count = header['vertices']
    attrs = np.frombuffer(payload, '<f4', offset=start, count=8 * count).reshape(count, 8)
    position = start + 32 * count + 2 * header['indices']
    planes = np.frombuffer(payload, np.uint8, offset=position, count=12 * count).reshape(2, 2, count, 3)
    words = planes[:, 0].astype(np.uint16) | (planes[:, 1].astype(np.uint16) << 8)
    neutral = np.cumsum((words >> 1) ^ -(words & 1), axis=0, dtype=np.uint16).view(np.int16)
    return header, attrs, neutral


def fingerprint(words):
    value = 2166136261
    for byte in words.tobytes():
        value = ((value ^ byte) * 16777619) & 0xFFFFFFFF
    return value


def orient(bone, before, after, hinge_axes=None):
    if hinge_axes:
        def frame(segment, hinge):
            direction = segment.normalized()
            return Matrix((direction, hinge, direction.cross(hinge))).transposed()

        old_hinge, new_hinge = hinge_axes
        rotation = frame(after, new_hinge) @ frame(before, old_hinge).transposed()
    else:
        rotation = before.rotation_difference(after).to_matrix()
    matrix = rotation.to_4x4() @ bone.matrix
    matrix.translation = bone.head
    bone.matrix = matrix
    bpy.context.view_layer.update()


def target_limb(rig, names, target, bend, preserve_tip=False, *, hinge=False):
    start, middle, end = [rig.pose.bones[name] for name in names]
    upper = middle.head - start.head
    lower = end.head - middle.head
    direction = Vector(target) - start.head
    distance = min(direction.length, upper.length + lower.length - .006)
    axis = direction.normalized()
    pole = Vector(bend)
    pole = (pole - axis * pole.dot(axis)).normalized()
    along = (upper.length_squared - lower.length_squared + distance ** 2) / (2 * distance)
    joint = start.head + axis * along + pole * (upper.length_squared - along ** 2) ** .5
    tip = end.matrix.copy()
    target = start.head + axis * distance
    upper_target = joint - start.head
    hinge_axes = None
    if hinge:
        # Align the thigh roll to the knee plane before flexing the shin.
        hinge_axes = (upper.cross(lower).normalized(), upper_target.cross(target - joint).normalized())
    orient(start, upper, upper_target, hinge_axes)
    orient(middle, end.head - middle.head, target - middle.head)
    if preserve_tip:
        tip.translation = end.head
        end.matrix = tip
        bpy.context.view_layer.update()


def sample_body(body, graph):
    points = []
    for obj in body:
        vertices = obj.evaluated_get(graph).data.vertices
        xyz = np.empty((len(vertices), 3), dtype=np.float32)
        vertices.foreach_get('co', xyz.ravel())
        points.append(xyz)
    return np.concatenate(points)


def seated_poses(reference, attrs):
    crosslegged_pose = runpy.run_path(str(Path(__file__).with_name('johnny-crosslegged-pose.py')))['crosslegged_pose']
    window_rest_pose = runpy.run_path(str(Path(__file__).with_name('johnny-window-rest-pose.py')))['window_rest_pose']
    body, graph = studio.desktop_body()
    scene = bpy.context.scene
    rig = bpy.data.objects['silverhand_rig']
    studio.apply_clip(scene, rig, bpy.data.actions['idle_stand_01'], 'body')
    studio.apply_clip(scene, rig, bpy.data.actions['Face · idle__neutral__male'], 'face')
    scene.frame_set(0)
    bpy.context.view_layer.update()
    mesh = attrs[:, 6] < 4
    glasses = ((attrs[:, 6] >= 4) & (attrs[:, 6] < 6))
    expected = reference[mesh]
    sampled = np.rint(sample_body(body, graph) * 10000).astype('<i2')
    if sampled.shape != expected.shape or np.max(np.abs(sampled.astype(np.int32) - expected)) > 1:
        raise ValueError('Studio body topology differs from the current desktop rig')
    neutral = {bone.name: bone.matrix_basis.copy() for bone in rig.pose.bones}
    old_head = rig.pose.bones['Head'].matrix.inverted()
    for track in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(track)
    rig.animation_data.action = None

    frames = []
    for frame in range(EDGE_FRAMES):
        for name, basis in neutral.items():
            rig.pose.bones[name].matrix_basis = basis
        bpy.context.view_layer.update()
        if frame == 0:
            crosslegged_pose(rig, target_limb, body, graph)
        else:
            window_rest_pose(rig, (frame - 1) / (EDGE_FRAMES - 1), target_limb)
        points = reference.astype(np.float32) * .0001
        points[mesh] = sample_body(body, graph)
        transform = np.array(rig.pose.bones['Head'].matrix @ old_head)
        points[glasses] = points[glasses] @ transform[:3, :3].T + transform[:3, 3]
        frames.append(np.rint(points * 10000).astype('<i2'))
    # Repeat the first window key byte-for-byte, including the baked glasses.
    frames.append(frames[1])
    return frames


def selection_keys(attrs, reference):
    for material, positions in zip(attrs, reference.transpose(1, 0, 2)):
        yield material.tobytes() + positions.tobytes()


def main():
    rig, out = map(Path, sys.argv[sys.argv.index('--') + 1:])
    config = json.loads((rig / 'rig.json').read_text(encoding='utf-8'))
    sources = {level: mesh_reference(rig / Path(value['mesh']).name)
               for level, value in config['levels'].items()}
    _, attrs, neutral = sources['high']
    posed = seated_poses(neutral[0], attrs)
    indexed = {key: i for i, key in enumerate(selection_keys(attrs, neutral))}
    out.mkdir(parents=True, exist_ok=True)
    for level, (header, material, reference) in sources.items():
        remap = (range(len(attrs)) if level == 'high'
                 else [indexed[key] for key in selection_keys(material, reference)])
        payload = bytearray(struct.pack(
            '<IIHH', header['vertices'], fingerprint(reference[0]), EDGE_FRAMES, EDGE_RATE,
        ))
        previous = np.zeros_like(reference[0])
        for pose in posed:
            key = pose[remap]
            delta = key - previous
            values = ((delta << 1) ^ (delta >> 15)).view(np.uint16)
            payload.extend(values.astype(np.uint8).tobytes())
            payload.extend((values >> 8).astype(np.uint8).tobytes())
            previous = key
        file = out / (level + '.meshbin')
        file.write_bytes(gzip.compress(payload, compresslevel=9, mtime=0))
        print(file.name, file.stat().st_size)


if __name__ == '__main__':
    main()

# SPDX-License-Identifier: GPL-3.0-only
"""Author a compact speech morph for Johnny's shipped mesh using his face rig.

blender -b <character blend> --python-exit-code 1 -P bake-johnny-mouth.py -- <input Rig> <output Rig>
"""
import gzip
import json
from pathlib import Path
import struct
import sys

import bpy
import numpy as np
from mathutils import Matrix

sys.path.insert(0, str(Path(__file__).resolve().parent))
import importlib

from capri_studio_model import apply_clip

gestures = importlib.import_module('bake-johnny-gestures')
SHAPE = 'lips-v1'
UNITS = 10000


def move(bone, displacement):
    matrix = bone.matrix.copy()
    matrix.translation += displacement
    bone.matrix = matrix


def shape_face(rig):
    bones = rig.pose.bones
    right = (bones['r_J_mug_lip_corner_0_JNT'].head -
             bones['l_J_mug_lip_corner_0_JNT'].head).normalized()
    forward = -bones['face_root_JNT'].y_axis.normalized()
    up = right.cross(forward).normalized()
    jaw = bones['mid_J_jaw_JNT']
    turn = Matrix.Rotation(-.036, 4, right) @ jaw.matrix
    turn.translation = jaw.head
    jaw.matrix = turn
    bpy.context.view_layer.update()

    # Each lip has an inner rim parented to the same control bone. Moving the
    # parent carries the rim with the outer lip and retains the mouth seal at rest.
    for side, direction in [('l', -right), ('r', right)]:
        for index, strength in enumerate([1., .96, .78, .45]):
            upper = bones[f'{side}_J_mug_lip_up_{index}_JNT']
            lower = bones[f'{side}_J_mug_lip_dn_{index}_JNT']
            move(upper, strength * (up * .0065 + forward * .0011 + direction * .0005))
            move(lower, strength * (-up * .0085 + forward * .0017 - direction * .0006))
        for index, strength in [(0, .35), (1, .32), (2, .24), (5, -.18), (6, -.28)]:
            move(bones[f'{side}_J_mug_mouth_rowA_{index}_JNT'], up * .0065 * strength)
    bpy.context.view_layer.update()


def mouth_delta(reference):
    header, _, attrs, _, frames = reference
    scene = bpy.context.scene
    rig = bpy.data.objects['silverhand_rig']
    objects, graph = gestures.desktop_body()
    apply_clip(scene, rig, bpy.data.actions['idle_stand_01'], 'body')
    apply_clip(scene, rig, bpy.data.actions['Face · idle__neutral__male'], 'face')
    scene.frame_set(0)
    bpy.context.view_layer.update()

    def vertices():
        groups = []
        for obj in objects:
            mesh = obj.evaluated_get(graph).data
            positions = np.empty((len(mesh.vertices), 3), dtype=np.float32)
            mesh.vertices.foreach_get('co', positions.ravel())
            groups.append(positions)
        return np.concatenate(groups)

    rest = vertices()
    count = int((attrs[:, 6] < 4).sum())
    if len(rest) != count or np.max(np.abs(np.rint(rest * UNITS) - frames[0, :count])) > 1:
        raise ValueError('The source face rig does not match the shipped character vertices.')
    # Freeze the reference animation before overriding the face controls.
    base = {bone.name: bone.matrix_basis.copy() for bone in rig.pose.bones}
    rig.animation_data.action = None
    for track in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(track)
    for name, matrix in base.items():
        rig.pose.bones[name].matrix_basis = matrix
    bpy.context.view_layer.update()
    if np.max(np.abs(vertices() - rest)) > .00005:
        raise ValueError('Expected the neutral talk pose before applying the face morph.')

    shape_face(rig)
    delta = np.zeros((header['vertices'], 3), dtype=np.int32)
    delta[:count] = np.rint((vertices() - rest) * UNITS).astype(np.int32)
    limit = np.max(np.abs(delta), axis=1)
    if not 75 < int(limit.max()) <= 127 or not 50 < np.count_nonzero(limit) < 2000:
        raise ValueError('The speech morph must stay within the lower face and encoding limits.')
    return delta


def write_mesh(source, output, delta):
    raw = gzip.decompress(source.read_bytes())
    original_size = struct.unpack_from('<I', raw)[0]
    offset = 4 + original_size
    header = json.loads(raw[4:offset])
    header['speechMorph'] = SHAPE
    attrs = np.frombuffer(raw, '<f4', count=8 * header['vertices'], offset=offset).reshape(-1, 8).copy()
    # Float32 stores exactly 24 integral bits. Keep the existing vertex stride
    # and reuse the old single-value jaw lane for three signed 0.1mm offsets.
    encoded = delta + 128
    attrs[:, 5] = encoded[:, 0] + (encoded[:, 1] << 8) + (encoded[:, 2] << 16)
    attrs[np.all(delta == 0, axis=1), 5] = 0
    metadata = json.dumps(header, separators=(',', ':')).encode()
    metadata += b' ' * (-len(metadata) % 4)
    output.write_bytes(gzip.compress(
        struct.pack('<I', len(metadata)) + metadata + attrs.tobytes() + raw[offset + attrs.nbytes:],
        compresslevel=9, mtime=0,
    ))
    print(output.name, 'speech vertices', np.count_nonzero(attrs[:, 5]), flush=True)


def main():
    source, output = (Path(arg).resolve() for arg in sys.argv[sys.argv.index('--') + 1:])
    if output.exists():
        raise ValueError('Specify a new output directory to preserve the installed files.')
    levels = json.loads((source / 'rig.json').read_text(encoding='utf-8'))['levels']

    def filename(level):
        return Path(levels[level]['mesh']).name

    high = gestures.read_mesh(source / filename('high'))
    if high[0].get('speechMorph'):
        raise ValueError('The input mesh already contains an authored speech morph.')
    delta = mouth_delta(high)
    end = sum(high[0]['clips'][name]['frames'] for name in ['idle', 'listen', 'think', 'talk'])
    keys = gestures.vertex_keys(high[2], high[-1][:end])
    lookup = {}
    for i, row in enumerate(keys):
        key = row.tobytes()
        existing = lookup.setdefault(key, i)
        if not np.all(delta[i] == delta[existing]):
            raise ValueError('A UV seam must share the same speech displacement.')
    output.mkdir(parents=True)
    for level in levels:
        path = source / filename(level)
        level_delta = delta
        if level != 'high':
            info = gestures.read_mesh(path)
            ids = [lookup[row.tobytes()] for row in gestures.vertex_keys(info[2], info[-1][:end])]
            level_delta = delta[ids]
        write_mesh(path, output / path.name, level_delta)


if __name__ == '__main__':
    main()


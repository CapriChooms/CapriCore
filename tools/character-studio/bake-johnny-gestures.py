# SPDX-License-Identifier: GPL-3.0-only
"""Append Johnny's one-shot gestures to the five existing performances at every LOD.

Run in Blender with the original Johnny-Silverhand-CapriCore.blend opened.
Arguments after --: <input Rig> <original silverhand glasses.glb> <new output Rig>
"""
import gzip
import json
from pathlib import Path
import struct
import sys

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from capri_studio_model import apply_clip

# Source actions run at 30 fps. Keep the accents and shorten long held poses.
# Each selected frame is played once at the declared sample rate with interpolation.
GESTURES = {
    'shrug': ('johnny__stand__2h_on_sides__aggressive__01__shrug__01', 'disinterested', 4,
              [0, 8, 16, 23, 29, 36, 44, 54]),
    'point': ('johnny__stand__2h_on_sides__aggressive__01__point__01', 'interested', 3,
              [19, 31, 43, 56, 69, 80, 151, 199, 208, 217, 229]),
    'fingerSnap': ('johnny__stand__lh_pocket__01__snapping_fingers__01', 'interested', 3,
                   [36, 47, 58, 70, 80, 90, 103, 112, 124, 138, 156]),
    'bow': ('johnny__stand__arms_crossed_front__01__bow__02', 'disinterested', 3.25,
            [4, 14, 23, 32, 41, 50, 61, 76, 87, 96, 106, 119, 132]),
    'middleFinger': ('johnny__stand__lh_pocket__01__fuck_you_back__01', 'disinterested', 4,
                     [0, 5, 10, 16, 35, 58, 66, 71, 76, 88]),
}
LOOPS = ('idle', 'listen', 'think', 'talk', 'guitar')
MESH_LIMIT = 48 * 1024**2


def desktop_body():
    """Recreate the viewport topology used by the original desktop character."""
    result = []
    graph = bpy.context.evaluated_depsgraph_get()
    for obj in list(bpy.data.collections['silverhand_riot__no_glasses'].all_objects):
        if obj.type != 'MESH' or obj.hide_render or obj.users_collection[0].hide_render:
            continue
        family = obj.users_collection[0].name
        if family.startswith(('hx_', 'hb_', 'heb_', 'ht_', 'a0_000')):
            continue
        merged = ('h0_', 'hh_', 't0_001_ma_body__silverhand@', 'a0_001_ma_arms__silverhand_damaged@')
        if not obj.name.startswith('submesh_00_') and not family.startswith(merged):
            continue
        for modifier in obj.modifiers:
            modifier.show_viewport = False
        decimate = obj.modifiers.new('Desktop silhouette', 'DECIMATE')
        budget = 2000 if family.startswith('h0_') else 1050
        decimate.ratio = min(1, max(.11, budget / max(1, len(obj.data.polygons))))
        if family.startswith('hh_'):
            decimate.ratio = .32
        bpy.context.view_layer.update()
        mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph), preserve_all_data_layers=True,
                                               depsgraph=graph)
        obj.modifiers.remove(decimate)
        for modifier in obj.modifiers:
            modifier.show_viewport = modifier.type == 'ARMATURE'
        obj.data = mesh
        result.append(obj)
    return result, graph


def glasses_bind_positions(filename):
    data = filename.read_bytes()
    if data[:4] != b'glTF':
        raise ValueError('Expected the original silverhand glasses GLB')
    length = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + length])
    result = []
    for mesh in doc['meshes']:
        for primitive in mesh['primitives']:
            accessor = doc['accessors'][primitive['attributes']['POSITION']]
            view = doc['bufferViews'][accessor['bufferView']]
            if accessor['componentType'] != 5126 or accessor['type'] != 'VEC3':
                raise ValueError('Unexpected glasses vertex layout')
            offset = 28 + length + view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
            xyz = np.ndarray((accessor['count'], 3), dtype='<f4', buffer=data, offset=offset,
                             strides=(view.get('byteStride', 12), 4))
            result.append(np.column_stack((xyz[:, 0], -xyz[:, 2], xyz[:, 1])))
    return np.concatenate(result)


def read_mesh(file):
    data = gzip.decompress(file.read_bytes())
    start = 4 + struct.unpack_from('<I', data)[0]
    header = json.loads(data[4:start])
    if header.get('frameEncoding') != 'delta16-planar-v1' or tuple(header['clips'])[:5] != LOOPS:
        raise ValueError(f'{file}: expected the five standard compressed clips in order')
    if set(header['clips']) - set(LOOPS) - set(GESTURES):
        raise ValueError(f'{file}: unknown clip would be lost')
    n = header['vertices']
    end = start + 32 * n + 2 * header['indices']
    geometry = data[start:end]
    attrs = np.frombuffer(geometry, '<f4', count=8*n).reshape(n, 8)
    stride = n * 6
    base_count = sum(header['clips'][key]['frames'] for key in LOOPS)
    original = data[end:end + base_count * stride]
    planes = np.frombuffer(original, np.uint8).reshape(base_count, 2, n, 3).astype(np.uint16)
    words = planes[:, 0] | (planes[:, 1] << 8)
    frames = np.cumsum((words >> 1) ^ -(words & 1), axis=0, dtype=np.uint16).view(np.int16)
    return header, geometry, attrs, original, frames


def vertex_keys(attrs, frames):
    # UVs, surface attributes and multiple independent poses disambiguate
    # seam duplicates. Existing simplified meshes are exact vertex subsets.
    return np.column_stack([attrs.view(np.int32),
                            frames[::13].transpose(1, 0, 2).reshape(len(attrs), -1).astype(np.int32)])


def bake(glasses, high):
    header, _, attrs, _, reference = high
    body, graph = desktop_body()
    scene = bpy.context.scene
    rig = bpy.data.objects['silverhand_rig']
    prop = reference[0, attrs[:, 6] == 6]
    bind = glasses_bind_positions(glasses)

    def sample(frame):
        scene.frame_set(frame)
        bpy.context.view_layer.update()
        points = []
        for obj in body:
            vertices = obj.evaluated_get(graph).data.vertices
            xyz = np.empty((len(vertices), 3), dtype=np.float32)
            vertices.foreach_get('co', xyz.ravel())
            points.append(xyz)
        head = np.array(rig.pose.bones['Head'].matrix @ rig.data.bones['Head'].matrix_local.inverted())
        points.append(bind @ head[:3, :3].T + head[:3, 3])
        visible = np.concatenate(points)
        if np.max(np.abs(visible)) > 3.2:
            raise ValueError('Motion exceeds authoring space')
        return np.concatenate((np.rint(visible * 10000).astype('<i2'), prop))

    def set_pose(body_name, face):
        apply_clip(scene, rig, bpy.data.actions[body_name], 'body')
        apply_clip(scene, rig, bpy.data.actions[f'Face · idle__{face}__male'], 'face')

    set_pose('idle_stand_01', 'neutral')
    neutral = sample(0)
    if neutral.shape != (header['vertices'], 3) or np.max(np.abs(neutral.astype(np.int32) - reference[0])) > 1:
        raise ValueError('Original scene, accessory or desktop vertex order differs from the installed Rig')
    result = {}
    for key, (action, face, _, samples) in GESTURES.items():
        set_pose(action, face)
        result[key] = np.stack([sample(frame) for frame in samples])
    return result


def write_level(out, source, authored, remap):
    header, geometry, _, original, base = source
    previous = base[-1:]
    parts = [original]
    header['clips'] = {key: header['clips'][key] for key in LOOPS}
    for key, (action, _, rate, samples) in GESTURES.items():
        positions = authored[key][:, remap]
        delta = np.diff(positions, axis=0, prepend=previous)
        encoded = ((delta << 1) ^ (delta >> 15)).view(np.uint16).reshape(len(samples), -1)
        parts.append(np.stack([encoded.astype(np.uint8), (encoded >> 8).astype(np.uint8)], axis=1).tobytes())
        header['clips'][key] = dict(frames=len(samples), rate=rate, oneShot=True, source=action)
        previous = positions[-1:]
    meta = json.dumps(header, separators=(',', ':')).encode()
    meta += b' ' * (-len(meta) % 4)
    data = b''.join([struct.pack('<I', len(meta)), meta, geometry, *parts])
    if len(data) > MESH_LIMIT:
        raise ValueError(f'{out.name} exceeds runtime memory budget')
    out.write_bytes(gzip.compress(data, compresslevel=9, mtime=0))
    print(f'{out.name}: {len(data)} decoded bytes', flush=True)


def main():
    args = sys.argv[sys.argv.index('--') + 1:]
    if len(args) != 3:
        raise ValueError('Expected <input Rig> <original silverhand glasses.glb> <new output Rig>')
    rig, glasses, out = (Path(arg).resolve() for arg in args)
    if out.exists():
        raise ValueError('Specify a new output folder to preserve current assets')
    levels = json.loads((rig / 'rig.json').read_text(encoding='utf-8'))['levels']
    filename = lambda level: Path(levels[level]['mesh']).name
    high = read_mesh(rig / filename('high'))
    authored = bake(glasses, high)
    keyed = {row.tobytes(): i for i, row in enumerate(vertex_keys(high[2], high[-1]))}
    out.mkdir(parents=True)
    for level in levels:
        source = high if level == 'high' else read_mesh(rig / filename(level))
        ids = (np.arange(len(high[2])) if level == 'high'
               else [keyed[row.tobytes()] for row in vertex_keys(source[2], source[-1])])
        write_level(out / filename(level), source, authored, ids)


if __name__ == '__main__':
    main()


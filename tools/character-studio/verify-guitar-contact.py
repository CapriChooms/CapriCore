"""Check triangle contact throughout the decoded guitar performance in every LOD.

blender -b --python-exit-code 1 -P verify-guitar-contact.py -- <Rig directory> [guitarWide]
"""
import gzip
import json
import math
import runpy
import struct
import sys
from pathlib import Path

import numpy as np
from mathutils.bvhtree import BVHTree


stage_tools = runpy.run_path(str(Path(__file__).with_name('bake-stage-guitar.py')))


def read_performance(mesh, performance):
    data = gzip.decompress(mesh.read_bytes())
    attr_start = 4 + struct.unpack_from('<I', data)[0]
    header = json.loads(data[4:attr_start])
    n = header['vertices']
    indices_start = attr_start + 32 * n
    frame_start = indices_start + 2 * header['indices']
    indices = np.frombuffer(data, '<u2', header['indices'], indices_start).reshape(-1, 3)
    body_end = (header['groups']['body'] + header['groups']['glasses']) // 3
    count = sum(clip['frames'] for clip in header['clips'].values())
    encoding = header.get('frameEncoding')
    if encoding == 'delta16-planar-v1':
        planes = np.frombuffer(data, np.uint8, offset=frame_start).reshape(count, 2, -1)
        words = planes[:, 0].astype(np.uint16) | (planes[:, 1].astype(np.uint16) << 8)
        frames = np.cumsum((words >> 1) ^ -(words & 1), axis=0, dtype=np.uint16).view(np.int16)
    elif encoding is None:
        frames = np.frombuffer(data, '<i2', offset=frame_start)
    else:
        raise ValueError(f'Unsupported animation encoding: {encoding}')
    frames = frames.reshape(count, n, 3)
    offset = 0
    for name, clip in header['clips'].items():
        if name == performance:
            attrs = np.frombuffer(data, '<f4', 8 * n, attr_start).reshape(n, 8)
            return frames[offset:offset + clip['frames']], indices[:body_end], indices[body_end:], clip, attrs
        offset += clip['frames']
    raise ValueError('Mesh has no guitar performance')


def triangle_tree(vertices, triangles):
    return BVHTree.FromPolygons(vertices.tolist(), triangles.tolist(), all_triangles=True)


def verify(mesh, performance):
    frames, body, guitar, clip, attrs = read_performance(mesh, performance)
    rate = clip['rate']
    thumb = clip.get('frettingPads', {}).get('thumb')
    if thumb:
        _, front, _ = stage_tools['axes'](frames[0] / 10000., attrs)
    guitar_vertices, remap = np.unique(guitar, return_inverse=True)
    guitar_triangles = remap.reshape(-1, 3)
    # Evaluate the cubic geometry between keys and match the animated vertical
    # offset applied by the desktop vertex shader.
    subdivisions = max(1, int(np.ceil(100 / rate)))
    samples = (len(frames) - 1) * subdivisions + 1
    frames = frames.astype(np.float32) / 10000
    collisions = 0
    thumb_gaps, thumb_front = [], []
    first = None
    for sample in range(samples):
        lower, step = divmod(sample, subdivisions)
        elapsed = sample / (rate * subdivisions)
        points = stage_tools['mesh_sample'](frames, lower, step / subdivisions, clip.get('playback') == 'repeat')
        points = points.copy()
        points[:, 2] += stage_tools['smooth']((points[:, 2] - .7) / .8) * math.sin(elapsed * 1.65) * .002
        instrument = points[guitar_vertices]
        body_points = points[body]
        # Only eliminate triangles whose bounds cannot overlap the instrument.
        nearby = np.all(body_points.max(1) >= instrument.min(0), axis=1)
        nearby &= np.all(body_points.min(1) <= instrument.max(0), axis=1)
        if not np.any(nearby):
            continue
        vertices, selected = np.unique(body[nearby], return_inverse=True)
        avatar_tree = triangle_tree(points[vertices], selected.reshape(-1, 3))
        instrument_tree = triangle_tree(instrument, guitar_triangles)
        if avatar_tree.overlap(instrument_tree):
            collisions += 1
            if first is None:
                first = sample / (rate * subdivisions)
        if thumb:
            candidates = [(instrument_tree.find_nearest(point.tolist()), point) for point in points[thumb]]
            nearest, point = min(candidates, key=lambda pair: pair[0][3])
            thumb_gaps.append(nearest[3])
            thumb_front.append((point - np.asarray(nearest[0])) @ front)
    print(f'{mesh.name}: {collisions}/{samples} samples intersect'
          + (f', first at {first:.3f}s' if first is not None else ''), flush=True)
    if thumb_gaps:
        print(f'  Thumb to back of neck: {1000 * min(thumb_gaps):.2f}–{1000 * max(thumb_gaps):.2f} mm, '
              f'signed range {1000 * min(thumb_front):.2f} to {1000 * max(thumb_front):.2f} mm', flush=True)
        if max(thumb_gaps) > .010 or max(thumb_front) > .001:
            raise ValueError(f'{mesh.name}: thumb lost position behind the neck')
    return collisions


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:]
    performance = args[1] if len(args) > 1 else 'guitar'
    if not args or len(args) > 2 or performance not in ('guitar', 'guitarWide'):
        raise ValueError('Expected <Rig directory> [guitarWide]')
    rig = Path(args[0]).resolve()
    levels = json.loads((rig / 'rig.json').read_text(encoding='utf-8'))['levels']
    results = [verify(rig / Path(entry['mesh']).name, performance) for entry in levels.values()]
    if any(results):
        raise ValueError('Guitar intersects the character during the clip')


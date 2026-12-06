# SPDX-License-Identifier: GPL-3.0-only
"""Bake a separate, shoulder-led strumming cycle from the desktop guitar grip.

python bake-wide-guitar.py <input Rig> <right arm bind .npz> <new Rig>

The bind archive is the same one used by bake-skeletal-guitar.py.
The wrist-led clip and gestures retain their existing frames. The nearly
static idle clip keeps its endpoint poses while the renderer adds live motion.
"""
import argparse
from copy import deepcopy
import gzip
import json
import math
from pathlib import Path
import runpy
import struct

import numpy as np


skeletal = runpy.run_path(str(Path(__file__).with_name('bake-skeletal-guitar.py')))
stage = skeletal['stage_tools']
POSES = 17
RATE = 8
MESH_LIMIT = 48 * 1024**2


def wide_poses(data, binding):
    meta, _, attrs, _, _, _ = data
    rest, weights, joints = binding['rest'] / 10000., binding['weights'], binding['joints']
    if rest.shape != (meta['vertices'], 3) or weights.shape != rest.shape or joints.shape != (4, 3):
        raise ValueError('The Studio armature does not match the high mesh')
    if not np.isfinite(joints).all() or not np.isfinite(weights).all() or np.any(weights < 0):
        raise ValueError('Invalid Studio armature data')
    standard = skeletal['unpack_guitar'](data).astype(np.float64) / 10000.
    restore, bone_weights = skeletal['arm_skin'](rest, weights.sum(axis=1), attrs, joints)
    shoulder = joints[0]
    arm_influence = 1. - bone_weights[:, :1]
    frames = []
    for i in range(POSES):
        phase = i / (POSES - 1)
        swing = (.5 - .5 * math.cos(math.tau * phase * 2)) * (1. if phase < .5 else .86)
        # Rotate the existing bone-solved arm about its shoulder. The heavier
        # follow-through arcs away from the body, leaves the fretting hand in
        # place and returns to the original picking plane between sweeps.
        rotation = (stage['rotation']((1, 0, 0), .19 * swing)
                    @ stage['rotation']((0, 1, 0), -.25 * swing))
        pivot = skeletal['stage_transform'](phase, shoulder)
        sample = (len(standard) - 1) * phase
        frame = stage['mesh_sample'](standard, int(sample), sample % 1., True).copy()
        arm = frame[restore]
        swung = (arm - pivot) @ rotation.T + pivot
        frame[restore] += (swung - arm) * arm_influence
        frames.append(np.rint(frame * 10000.).astype('<i2'))
    frames[-1] = frames[0]
    return np.stack(frames)


def write_level(filename, data, poses):
    header, geometry, _, planes, _, position_at = data
    header = deepcopy(header)
    idle = header['clips']['idle']
    if idle['frames'] < 3 or 'guitarWide' in header['clips']:
        raise ValueError('Use the original desktop rig')
    # Idle has no appreciable baked motion. Reuse its first and last keys
    # and keep its duration. Procedural idle animation runs in the renderer.
    former_idle_end = idle['frames'] - 1
    idle_end = position_at(former_idle_end)
    first = position_at(0)
    if np.max(np.abs(first.astype(np.int32) - idle_end)) > 40:
        raise ValueError('Idle motion is too large to reduce to its endpoints')
    idle.update(frames=2, rate=idle['rate'] / former_idle_end)
    header['clips']['guitarWide'] = dict(
        frames=POSES, rate=RATE, playback='repeat', source='CapriCore whole-arm guitar',
        frettingPads=header['clips']['guitar']['frettingPads'],
    )
    extended = np.concatenate((idle_end[None], position_at(len(planes) - 1)[None], poses))
    shifts = np.diff(extended, axis=0, prepend=first[None])
    code = ((shifts << 1) ^ (shifts >> 15)).view(np.uint16)
    encoded = np.stack((code.astype(np.uint8), (code >> 8).astype(np.uint8)), axis=1)
    metadata = json.dumps(header, separators=(',', ':')).encode()
    metadata += b' ' * (-len(metadata) % 4)
    payload = b''.join((
        struct.pack('<I', len(metadata)), metadata, geometry, planes[0].tobytes(),
        encoded[0].tobytes(), planes[former_idle_end + 1:].tobytes(), encoded[2:].tobytes(),
    ))
    if len(payload) > MESH_LIMIT:
        raise ValueError(f'{filename.name} exceeds the existing mesh budget')
    filename.write_bytes(gzip.compress(payload, compresslevel=5, mtime=0))
    print(filename.name, len(payload), 'decoded bytes')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rig', type=Path)
    parser.add_argument('bind', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    rig_json = (args.rig / 'rig.json').read_bytes()
    levels = json.loads(rig_json)['levels']
    high = skeletal['read_rig'](args.rig / Path(levels['high']['mesh']).name)
    with np.load(args.bind, allow_pickle=False) as binding:
        poses = wide_poses(high, binding)
    args.output.mkdir(parents=True)
    for tier, entry in levels.items():
        name = Path(entry['mesh']).name
        data = high if tier == 'high' else skeletal['read_rig'](args.rig / name)
        remap = (np.arange(len(poses[0])) if tier == 'high'
                 else skeletal['remap_lod'](high, data, poses))
        write_level(args.output / name, data, poses[:, remap])
    (args.output / 'rig.json').write_bytes(rig_json)


if __name__ == '__main__':
    main()

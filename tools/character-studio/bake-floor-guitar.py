# SPDX-License-Identifier: GPL-3.0-only
"""Bake Johnny's wrist and forearm strums on the Studio cross-legged pose.

python bake-floor-guitar.py <Rig> <seat overlays> <right bind> <left bind> <output>

The Studio bind archives are shared with the standing strum bakers. The
seated hips, legs, head and glasses come from the matching floor overlay.
"""
import argparse
import gzip
import json
import math
from pathlib import Path
import runpy
import struct

import numpy as np


HERE = Path(__file__).parent
wide = runpy.run_path(str(HERE / 'bake-wide-guitar-sidecar.py'))
skeletal = wide['skeletal']
FretHand = wide['FretHand']
read_rig = skeletal['read_rig']
rotate = skeletal['rotate']
unit = skeletal['unit']
fingerprint = wide['fingerprint']
FRAMES = 17
RATE = 8
GUITAR_CENTER = np.array([-.083, .244, .351])
GUITAR_TILT = .470
NECK_RISE = .075


def floor_key(path, data):
    vertex_count = data[0]['vertices']
    neutral = data[-1](0)
    encoded = gzip.decompress(path.read_bytes())
    if struct.unpack_from('<II', encoded) != (vertex_count, fingerprint(neutral)):
        raise ValueError('Seated overlay does not match the Studio rig')
    split = vertex_count * 3
    low, high = np.frombuffer(encoded, np.uint8, offset=12, count=2 * split).reshape(2, split)
    words = low.astype(np.uint16) | high.astype(np.uint16) << 8
    return ((words >> 1) ^ -(words & 1)).view(np.int16).reshape((-1, 3))


def torso_transform(rest, floor, attrs):
    # Fit the rest torso to the existing seat near the shoulder sockets.
    # The arms are detached from this fit before the guitar IK is solved.
    collar = (attrs[:, 6] < 4) & (np.abs(rest[:, 0]) < .15) & (rest[:, 2] > 1.23) & (rest[:, 2] < 1.4)
    rotation = skeletal['rigid_fit'](rest[collar], floor[collar])
    return rotation, floor[collar].mean(0) - rotation @ rest[collar].mean(0)


def placed_instrument(base, prop, instrument_axes):
    along = unit([1., .096, -NECK_RISE])
    front = unit(np.cross([0., 0., 1.], along))
    across = np.cross(along, front)
    # Lean the upper edge towards the torso so the forearm can clear it.
    position = rotate(along, GUITAR_TILT) @ np.column_stack((along, front, across)) @ instrument_axes.T
    return position, GUITAR_CENTER - position @ base[prop].mean(0)


def sway_and_nod(key, phase, stroke, lateral, forward, waist, neck, torso_weight, neck_weight):
    # One nod per stroke cycle, with a gentler side-to-side sway over two beats.
    nod = rotate(lateral, -math.radians(2.0625) * stroke)
    key += ((key - neck) @ nod.T + neck - key) * neck_weight

    sway = math.sin(math.tau * phase)
    torso = rotate(forward, math.radians(.6375) * sway) @ rotate(lateral, -math.radians(.3) * stroke)
    key += ((key - waist) @ torso.T + waist - key) * torso_weight


def performance(data, seated, bind, fret_bind):
    _, _, attrs, _, start, at = data
    base = at(start) / 10000.
    floor = seated / 10000.
    rest, weights, joints = bind['rest'] / 10000., bind['weights'], bind['joints']
    if rest.shape != floor.shape or weights.shape != rest.shape or joints.shape != (4, 3):
        raise ValueError('Picking bind does not match the Studio rig')
    rotation, torso_offset = torso_transform(rest, floor, attrs)

    instrument = skeletal['grip_tools']['string_field'](data)[0]
    prop = attrs[:, 6] == 6
    glasses = (attrs[:, 6] >= 4) & (attrs[:, 6] < 6)
    zones = attrs[:, 7]
    height = rest[:, 2]
    lateral, forward = rotation[:, :2].T
    waist = rotation @ np.array([0., 0., 1.02]) + torso_offset
    neck = rotation @ np.array([0., 0., 1.435]) + torso_offset

    # Fade the sway in through the spine above the pelvis. Both arms and the
    # instrument inherit the same rigid transform to retain string contact.
    smooth = skeletal['stage_tools']['smooth']
    torso_weight = smooth((height - 1.02) / .16)
    torso_weight[prop | np.isin(zones, (5, 6, 7, 8))] = 1.
    neck_weight = smooth((height - 1.365) / .115) * (zones == 1)
    neck_weight[(zones == 2) | glasses] = 1.
    torso_weight = torso_weight[:, None]
    neck_weight = neck_weight[:, None]

    prop_rotation, prop_offset = placed_instrument(base, prop, instrument)
    along, front, across = (prop_rotation @ instrument).T
    fret = FretHand(data, fret_bind, rotation.T @ prop_rotation, rotation.T @ (prop_offset - torso_offset))
    fret_body = floor[fret.affected] - (fret.bind_points @ rotation.T + torso_offset)
    fret_body *= fret.skin_weights[:, :1]

    affected, skin = skeletal['arm_skin'](rest, weights.sum(1), attrs, joints)
    seated_rest = rest @ rotation.T + torso_offset
    arm_body = (floor[affected] - seated_rest[affected]) * skin[:, :1]
    shoulder, elbow, wrist, middle = joints @ rotation.T + torso_offset
    upper, forearm = elbow - shoulder, wrist - elbow
    palm_axis = unit(middle - wrist)
    upper_length, lower_length = np.linalg.norm(upper), np.linalg.norm(forearm)

    base_wrist, base_hand, base_pick, _, _ = skeletal['picking_grip'](data, rest, base, weights[:, 0], joints)
    tip = prop_rotation @ (base_wrist + base_pick) + prop_offset - .0056 * front - .005 * across
    pick = rotation @ (base_hand.T @ base_pick)
    hand = rotate(front, 1.33) @ rotate(along, -.46)
    hand = hand @ prop_rotation @ base_hand @ rotation.T
    hand = rotate(hand @ palm_axis, .342) @ hand
    # Start with the elbow above and outside the right bout, as it would
    # sit when the arm is draped over the instrument. Align the palm to
    # the forearm while keeping the fingertip at the strings.
    elbow_pole = [.8, 1.202, -1.490]
    for _ in range(24):
        neutral_wrist = tip - hand @ pick
        anchor = skeletal['joint'](shoulder, neutral_wrist, upper_length, lower_length, elbow_pole)
        old_axis = hand @ palm_axis
        new_axis = unit(neutral_wrist - anchor)
        hand = skeletal['align'](old_axis, unit(old_axis + new_axis)) @ hand
    neutral_wrist = tip - hand @ pick
    anchor = skeletal['joint'](shoulder, neutral_wrist, upper_length, lower_length, elbow_pole)
    if shoulder[2] - anchor[2] < .07:
        raise ValueError('The seated picking elbow must stay below the shoulder')
    upper_rotation = skeletal['align'](upper, anchor - shoulder)
    neutral_forearm = neutral_wrist - anchor
    lower_rotation = skeletal['align'](forearm, neutral_forearm)

    frames = []
    for wide_play in (False, True):
        clip = []
        for index in range(FRAMES - 1):
            phase = index / (FRAMES - 1)
            stroke = math.sin(2. * math.tau * phase)
            wrist_hinge = rotate(front, (-.052 if wide_play else .19) * stroke)
            elbow_hinge = rotate(front, (.168 if wide_play else .03) * stroke)
            posed_wrist = anchor + elbow_hinge @ neutral_forearm
            lower = elbow_hinge @ lower_rotation
            palm = elbow_hinge @ wrist_hinge @ hand
            bend = np.dot(unit(posed_wrist - anchor), palm @ palm_axis)
            if bend < math.cos(.25):
                raise ValueError(f'The picking wrist moved outside the seated bend limit: {math.degrees(math.acos(bend)):.1f} degrees')
            matrices = [np.eye(3), upper_rotation, lower, palm]
            shifts = [
                np.zeros(3), shoulder - upper_rotation @ shoulder,
                anchor - lower @ elbow, posed_wrist - palm @ wrist,
            ]
            key = floor.copy()
            key[prop] = base[prop] @ prop_rotation.T + prop_offset
            key[fret.affected] = fret.pose(phase) @ rotation.T + torso_offset + fret_body
            key[affected] = skeletal['apply_dual_quaternions'](seated_rest[affected], skin, matrices, shifts) + arm_body
            sway_and_nod(key, phase, stroke, lateral, forward, waist, neck, torso_weight, neck_weight)
            clip.append(np.rint(key * 10000).astype('<i2'))
        frames.extend([*clip, clip[0]])
    return np.stack(frames)


def write_overlay(path, data, frames):
    header = struct.pack('<IIHH', data[0]['vertices'], fingerprint(data[-1](0)), FRAMES, RATE)
    previous = np.zeros_like(frames[0])
    payload = bytearray(header)
    for frame in frames:
        delta = frame - previous
        words = ((delta << 1) ^ (delta >> 15)).view(np.uint16)
        payload.extend(words.astype(np.uint8).tobytes())
        payload.extend((words >> 8).astype(np.uint8).tobytes())
        previous = frame
    path.write_bytes(gzip.compress(payload, compresslevel=7, mtime=0))
    print(path, path.stat().st_size)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for argument in ('rig', 'seated', 'bind', 'fret_bind', 'output'):
        parser.add_argument(argument, type=Path)
    args = parser.parse_args()
    levels = json.loads((args.rig / 'rig.json').read_bytes())['levels']
    high = read_rig(args.rig / Path(levels['high']['mesh']).name)
    seated = floor_key(args.seated / 'high.meshbin', high)
    with np.load(args.bind, allow_pickle=False) as binding, np.load(args.fret_bind, allow_pickle=False) as fret_bind:
        poses = performance(high, seated, binding, fret_bind)
    args.output.mkdir(parents=True, exist_ok=True)
    for quality, entry in levels.items():
        if quality == 'high':
            data, frames = high, poses
        else:
            data = read_rig(args.rig / Path(entry['mesh']).name)
            frames = poses[:, skeletal['remap_lod'](high, data, poses)]
        write_overlay(args.output / (quality + '.meshbin'), data, frames)


if __name__ == '__main__':
    main()

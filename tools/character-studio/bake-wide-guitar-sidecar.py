# SPDX-License-Identifier: GPL-3.0-only
"""Bake the forearm-led guitar track for an existing Johnny desktop rig.

python bake-wide-guitar-sidecar.py <input Rig> <right arm bind .npz> <left arm bind .npz> <sidecar directory>

The bind archive is the same one used by bake-skeletal-guitar.py. The sidecar
provides an eight-stroke guitarWide loop for a matching rig. All other
poses, including the wrist-led performance, stay in the base rig.
"""
import argparse
import gzip
import json
import math
from pathlib import Path
import runpy
import struct

import numpy as np


skeletal = runpy.run_path(str(Path(__file__).with_name('bake-skeletal-guitar.py')))
fretting = runpy.run_path(str(Path(__file__).with_name('bake-fretting-guitar.py')))
FretHand = fretting['FretHand']
stage = skeletal['stage_tools']
unit = skeletal['unit']
RATE = 8
STROKE_CYCLE_FRAMES = 2 * RATE
FRETTING_FRAMES = (len(fretting['CHORD_SLIDES']) - 1) * RATE + 1
FOREARM_FLEXION = .20  # radians to either side of the neutral position
ELBOW_POLE = .32  # outward bend in the plane perpendicular to the reach
GUITAR_TILT = math.radians(-8.)
GUITAR_SHIFT = np.array([-.108, .025, .101])  # inward, forward, up


def wide_poses(data, binding, fret_binding):
    meta, _, attrs, _, _, _ = data
    rest, weights, joints = binding['rest'] / 10000., binding['weights'], binding['joints']
    if rest.shape != (meta['vertices'], 3) or weights.shape != rest.shape or joints.shape != (4, 3):
        raise ValueError('The Studio armature does not match the high mesh')
    if not np.isfinite(joints).all() or not np.isfinite(weights).all() or np.any(weights < 0):
        raise ValueError('Invalid Studio armature data')
    standard = skeletal['unpack_guitar'](data).astype(np.float64) / 10000.
    base = standard[0]
    prop = attrs[:, 6] == 6
    prop_center = base[prop].mean(axis=0)
    prop_rotation = skeletal['rotate']((0., 1., 0.), GUITAR_TILT)
    prop_offset = prop_center - prop_rotation @ prop_center + GUITAR_SHIFT
    fret_hand = FretHand(data, fret_binding, prop_rotation, prop_offset)
    restore, bone_weights = skeletal['arm_skin'](rest, weights.sum(axis=1), attrs, joints)
    bind_points = rest[restore]
    shoulder, elbow, wrist, middle = joints
    upper_arm = elbow - shoulder
    forearm = wrist - elbow
    palm = unit(middle - wrist)
    grip_surface = (attrs[:, 6] < 4) & (weights[:, 0] > .98) & (((rest - wrist) @ palm) > .06)
    if np.count_nonzero(grip_surface) < 25:
        raise ValueError('The Studio armature is missing a rigid grip')
    grip_rest, grip_base = rest[grip_surface], base[grip_surface]
    fitted_hand = skeletal['rigid_fit'](grip_rest, grip_base)
    nominal_wrist = grip_base.mean(axis=0) + fitted_hand @ (wrist - grip_rest.mean(axis=0))
    axes, origin, (strings, _) = skeletal['grip_tools']['string_field'](data)
    along, front, across = axes.T
    pads = base[(attrs[:, 6] < 4) & (attrs[:, 7] == 8)]
    fingertip = pads[np.argmin(strings.query(pads @ axes - origin)[0])]
    # Lift the wrist over the guitar body while keeping the fingertip aligned
    # with the strings. The small inward offset puts the pads at string height.
    hand = prop_rotation @ skeletal['rotate'](across, -.10) @ skeletal['rotate'](along, -.11) @ fitted_hand
    local_tip = fitted_hand.T @ (fingertip - nominal_wrist)
    target_tip = prop_rotation @ (fingertip - .007 * along - .0042 * front - .008 * across) + prop_offset
    front = prop_rotation @ front
    # Turn the palm toward the forearm while keeping the fingertip on its
    # contact point. The small rotation inside the string plane preserves depth.
    hand = skeletal['rotate'](front, .49) @ hand
    neutral_wrist = target_tip - hand @ local_tip
    arm_axis = unit(neutral_wrist - shoulder)
    pole_side = unit(np.cross(arm_axis, [0., 1., 0.]))
    pole_up = unit(np.cross(arm_axis, pole_side))
    pole = math.cos(ELBOW_POLE) * pole_side + math.sin(ELBOW_POLE) * pole_up
    anchor = skeletal['joint'](shoulder, neutral_wrist, np.linalg.norm(upper_arm), np.linalg.norm(forearm), pole)
    upper_rotation = skeletal['align'](upper_arm, anchor - shoulder)
    neutral_forearm = neutral_wrist - anchor
    forearm_rotation = skeletal['align'](forearm, neutral_forearm)
    # Keep the cuff rigid and put it farther up the forearm so it clears the guitar.
    cuff = (attrs[:, 7] == 4) & (attrs[:, 6] < 4) & (weights[:, 0] > .98)
    cuff_clearance = .005 * front - .067 * unit(neutral_forearm)
    cuff_rest = (base[cuff] - nominal_wrist) @ fitted_hand + hand.T @ cuff_clearance

    frames = []
    for i in range(FRETTING_FRAMES - 1):
        phase = (i % STROKE_CYCLE_FRAMES) / STROKE_CYCLE_FRAMES
        fret_phase = i / (FRETTING_FRAMES - 1)
        stroke = math.sin(2. * math.tau * phase) * (1. if phase < .5 else .9)
        flex = skeletal['rotate'](front, FOREARM_FLEXION * stroke)
        lower_rotation = flex @ forearm_rotation
        # A small counter-turn keeps the sweep near the pickups as the
        # forearm carries the fingers across the string courses.
        hand_rotation = flex @ skeletal['rotate'](front, -.075 * stroke) @ hand
        posed_wrist = anchor + flex @ neutral_forearm
        matrices = [np.eye(3), upper_rotation, lower_rotation, hand_rotation]
        offsets = [np.zeros(3), shoulder - upper_rotation @ shoulder,
                   anchor - lower_rotation @ elbow, posed_wrist - hand_rotation @ wrist]
        bent = skeletal['apply_dual_quaternions'](bind_points, bone_weights, matrices, offsets)
        sample = (len(standard) - 1) * phase
        frame = stage['mesh_sample'](standard, int(sample), sample % 1., True).copy()
        frame[prop] = skeletal['stage_transform'](phase, base[prop] @ prop_rotation.T + prop_offset)
        frame[fret_hand.affected] = skeletal['stage_transform'](phase, fret_hand.pose(fret_phase))
        frame[restore] = skeletal['stage_transform'](phase, bent)
        frame[cuff] = skeletal['stage_transform'](phase, cuff_rest @ hand_rotation.T + posed_wrist)
        frames.append(np.rint(frame * 10000.).astype('<i2'))
    return np.stack([*frames, frames[0]])


def fingerprint(frame):
    value = 0x811c9dc5
    for byte in frame.astype('<i2', copy=False).tobytes():
        value = ((value ^ byte) * 0x01000193) & 0xFFFFFFFF
    return value


def write_strum_overlay(filename, reference, poses):
    header = struct.pack('<IIHH', len(reference), fingerprint(reference), FRETTING_FRAMES, RATE)
    # Predict repeated picking/body motion from the previous two-beat cycle.
    # Only the fretting movement remains in those deltas.
    clips = poses.reshape((-1, FRETTING_FRAMES, *poses.shape[1:]))
    shifts = clips.copy()
    shifts[:, 1:STROKE_CYCLE_FRAMES] -= clips[:, :STROKE_CYCLE_FRAMES - 1]
    shifts[:, STROKE_CYCLE_FRAMES:] -= clips[:, :-STROKE_CYCLE_FRAMES]
    shifts = shifts.reshape(poses.shape)
    code = ((shifts << 1) ^ (shifts >> 15)).view(np.uint16)
    encoded = np.stack((code.astype(np.uint8), (code >> 8).astype(np.uint8)), axis=1)
    payload = gzip.compress(header + encoded.tobytes(), compresslevel=7, mtime=0)
    filename.write_bytes(payload)
    print(filename.name, len(payload), 'bytes')


def write_level(filename, data, poses):
    meta, _, _, _, start, position_at = data
    clip = meta['clips'].get('guitarWide', {})
    if (clip.get('frames'), clip.get('rate')) != (STROKE_CYCLE_FRAMES + 1, RATE):
        raise ValueError('The base mesh must contain the matching wide clip layout')
    write_strum_overlay(filename, position_at(start), poses)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rig', type=Path)
    parser.add_argument('bind', type=Path)
    parser.add_argument('fret_bind', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    levels = json.loads((args.rig / 'rig.json').read_bytes())['levels']
    high = skeletal['read_rig'](args.rig / Path(levels['high']['mesh']).name)
    with np.load(args.bind, allow_pickle=False) as binding, np.load(args.fret_bind, allow_pickle=False) as fret_binding:
        poses = wide_poses(high, binding, fret_binding)
    args.output.mkdir(parents=True, exist_ok=True)
    for tier, entry in levels.items():
        if tier == 'high':
            data, keys = high, poses
        else:
            data = skeletal['read_rig'](args.rig / Path(entry['mesh']).name)
            keys = poses[:, skeletal['remap_lod'](high, data, poses)]
        write_level(args.output / f'{tier}.meshbin', data, keys)


if __name__ == '__main__':
    main()

# SPDX-License-Identifier: GPL-3.0-only
"""Bake original wrist-led motion onto the weighted desktop armature.

python bake-skeletal-guitar.py <input Rig> <arm bind .npz> <new output Rig>

The input carries the bone-bound clip's neutral grip, fretting hand, and
torso motion. The Studio bind archive supplies one unretargeted mesh sample
and its armature data, in the same vertex order as the desktop high mesh.
It contains rest (N×3 int16, in 0.1 mm units), weights (N×3 columns named
hand, forearm, upper arm), and joints (4×3, in metres: shoulder, elbow,
wrist, middle metacarpal). Bind weights include wrist accessories.
"""
import argparse
import gzip
import json
import math
from pathlib import Path
import runpy
import struct

import numpy as np
from scipy.spatial.transform import Rotation


HERE = Path(__file__).parent
stage_tools = runpy.run_path(str(HERE / 'bake-stage-guitar.py'))
grip_tools = runpy.run_path(str(HERE / 'verify-guitar-grip.py'))
read_rig = stage_tools['read_rig']
align = stage_tools['align']
rotate = stage_tools['rotation']
axes = stage_tools['axes']
unit = stage_tools['unit']
joint = stage_tools['joint_position']
smooth = stage_tools['smooth']
PERFORMANCE = stage_tools['HINGE_PERFORMANCE']
STROKE_ACCENTS = (1., .66, .88, .60, 1., .74, .86, .68)
ELBOW_FLEXION = .008  # radians per stroke
WRIST_DEVIATION = .23  # radians per stroke


def quaternion_product(first, second):
    a, b = first[..., :3], second[..., :3]
    w, t = first[..., 3:], second[..., 3:]
    return np.concatenate((
        w*b + t*a + np.cross(a, b),
        w*t - (a*b).sum(axis=-1, keepdims=True),
    ), axis=-1)


def apply_dual_quaternions(points, weights, matrices, translations):
    """Blend rigid bone transforms without losing volume at bending joints."""
    real = Rotation.from_matrix(matrices).as_quat()
    # Use the same hemisphere as the untransformed parent for every bone.
    real *= np.where(real[:, 3:] < 0, -1., 1.)
    dual = .5 * quaternion_product(np.c_[translations, np.zeros(len(real))], real)
    qr, qd = weights @ real, weights @ dual
    scale = np.linalg.norm(qr, axis=1, keepdims=True)
    qr, qd = qr / scale, qd / scale
    vector = qr[:, :3]
    cross = np.cross(vector, points)
    conjugate = qr * [-1., -1., -1., 1.]
    return (
        points + 2. * (qr[:, 3:] * cross + np.cross(vector, cross))
        + 2. * quaternion_product(qd, conjugate)[:, :3]
    )


def unpack_guitar(source):
    meta, _, _, planes, start, positions_at = source
    count = meta['clips']['guitar']['frames']
    previous = positions_at(start)
    words = planes[start+1:start+count, 0].astype(np.uint16)
    words |= planes[start+1:start+count, 1].astype(np.uint16) << 8
    changes = np.cumsum((words >> 1) ^ -(words & 1), axis=0, dtype=np.uint16)
    return np.concatenate((previous[None], (changes + previous.view(np.uint16)).view(np.int16)))


def store_guitar(path, source, poses, elbow, *, label=PERFORMANCE, fretting_pads=None):
    header, geometry, _, planes, start, positions_at = source
    clip = header['clips']['guitar']
    if clip['frames'] != len(poses) or not np.array_equal(poses[0], poses[-1]):
        raise ValueError('The strumming cycle must return to the exact neutral grip')
    encoded = planes.copy()
    previous = positions_at(start - 1)
    # Rebase the first delta of the next clip against the new last guitar frame.
    after = start + len(poses)
    encoding_poses = list(poses)
    if after < len(planes):
        encoding_poses.append(positions_at(after))
    for index, frame in enumerate(encoding_poses, start):
        delta = frame - previous
        zigzag = ((delta << 1) ^ (delta >> 15)).view(np.uint16)
        encoded[index, 0] = zigzag.astype(np.uint8)
        encoded[index, 1] = (zigzag >> 8).astype(np.uint8)
        previous = frame
    clip.update(source=label, playback='repeat', pickingElbow=elbow.tolist())
    if fretting_pads is not None:
        clip['frettingPads'] = fretting_pads
    metadata = json.dumps(header, separators=(',', ':')).encode()
    metadata += b' ' * (-len(metadata) % 4)
    content = struct.pack('<I', len(metadata)) + metadata + geometry + encoded.tobytes()
    if len(content) > 48 * 1024**2:
        raise ValueError('Exceeded desktop mesh memory budget')
    path.write_bytes(gzip.compress(content, compresslevel=5, mtime=0))


def vertex_identity(data):
    meta, _, attrs, _, start, positions_at = data
    # LODs remove vertices instead of changing any surviving animation sample.
    # Comparing unrelated poses disambiguates colocated vertices with different weights.
    offsets = (0, meta['clips']['idle']['frames'] - 1, start - 1)
    frames = [positions_at(index) for index in offsets]
    return np.column_stack((attrs.view(np.int32), *frames))


def remap_lod(high, data, poses):
    high_index = {}
    for vertex, row in enumerate(vertex_identity(high)):
        key = row.tobytes()
        existing = high_index.setdefault(key, vertex)
        if not np.array_equal(poses[:, existing], poses[:, vertex]):
            raise ValueError('Two indistinguishable LOD vertices moved differently')
    return np.array([high_index[row.tobytes()] for row in vertex_identity(data)])


def rigid_fit(bind, target):
    bind_center = bind.mean(axis=0)
    target_center = target.mean(axis=0)
    u, _, v = np.linalg.svd((bind - bind_center).T @ (target - target_center))
    if np.linalg.det(u @ v) < 0:
        u[:, -1] *= -1
    return (u @ v).T


def stage_transform(phase, points):
    # The retained fretting/torso clip rolls the body and guitar together.
    bar = math.tau * phase
    pulse = bar * len(STROKE_ACCENTS)
    torso = rotate((0, 0, 1), .022 * math.sin(bar)) @ rotate((0, 1, 0), .010 * math.sin(2 * bar))
    torso = torso @ rotate((1, 0, 0), .008 * math.sin(pulse / 2))
    pivot = np.array([0., .025, .90])
    shift = np.array([.003 * math.sin(bar), .002 * math.sin(2 * bar), -.0012 * (1. - math.cos(pulse))])
    return (points - pivot) @ torso.T + pivot + shift


def arm_skin(rest, influence, attrs, joints):
    shoulder, elbow, wrist, middle = joints
    humerus, forearm = unit(elbow - shoulder), unit(wrist - elbow)
    palm = unit(middle - wrist)
    upper_axis = (rest - shoulder) @ humerus
    elbow_plane = (rest - elbow) @ unit(humerus + forearm)
    wrist_plane = (rest - wrist) @ unit(forearm + palm)
    # Keep the middle of each bone rigid. Blend only the shoulder socket and
    # the small areas where skin crosses the elbow or wrist.
    socket = smooth((upper_axis + .018) / .071) * smooth((influence - .026) / .45)
    elbow_blend = smooth((elbow_plane + .020) / .045)
    wrist_blend = smooth((wrist_plane + .016) / .036)
    upper = socket * (1. - elbow_blend)
    lower = socket * elbow_blend
    arm_weights = np.column_stack((1. - socket, upper, lower * (1. - wrist_blend), lower * wrist_blend))

    # Restore skin moved by the previous bake, including vertices that should
    # stay with the torso.
    old_body_mask = (attrs[:, 7] >= 5) & (attrs[:, 7] <= 8) & (rest[:, 0] > 0.)
    restore = (attrs[:, 6] < 4) & (
        (influence > 1.e-6) | old_body_mask | (np.linalg.norm(rest - wrist, axis=1) < .145)
    )
    return restore, arm_weights[restore]


def picking_grip(data, rest, baseline, hand_weights, joints):
    _, _, attrs, _, _, _ = data
    _, _, wrist, middle = joints
    palm = unit(middle - wrist)
    skin = attrs[:, 6] < 4
    grip = skin & (hand_weights > .98) & (((rest - wrist) @ palm) > .06)
    if np.count_nonzero(grip) < 25:
        raise ValueError('The Studio armature is missing a rigid grip')
    string, front, across = axes(baseline, attrs)
    neutral_hand = rotate(front, -.30) @ rotate(string, .12) @ rigid_fit(rest[grip], baseline[grip])
    directions, origin, (strings, _) = grip_tools['string_field'](data)
    surface = np.flatnonzero(grip & (attrs[:, 7] == 8))
    if not len(surface):
        raise ValueError('Missing picking-hand surface')
    distance, _ = strings.query(baseline[surface] @ directions - origin)
    fingertip = surface[np.argmin(distance)]
    span = (baseline[fingertip] @ directions - origin)[0]
    closest = strings.data[np.argmin(np.abs(strings.data[:, 0] - span)), 0]
    section = np.abs(strings.data[:, 0] - closest) < .00075
    string_center = np.linalg.solve(directions.T, strings.data[section].mean(axis=0) + origin)
    # Leave space for the exposed tip of the pick between the fingers and strings.
    neutral_contact = string_center + .007 * front
    held_pick = neutral_hand @ (rest[fingertip] - wrist)
    neutral_wrist = neutral_contact - held_pick
    return neutral_wrist, neutral_hand, held_pick, front, across


def motion_stroke(phase):
    beat = phase * len(STROKE_ACCENTS)
    wave = math.sin(math.tau * beat)
    accent = STROKE_ACCENTS[min(int(beat), len(STROKE_ACCENTS) - 1)]
    return accent * wave * (1. + .1 * wave)


def solved_guitar(data, rest, weights, joints):
    meta, _, attrs, _, _, _ = data
    if meta['clips']['guitar']['source'] != stage_tools['SKELETAL_PERFORMANCE']:
        raise ValueError('Use the bone-bound clip as the neutral grip reference')
    vertices = meta['vertices']
    if rest.shape != (vertices, 3) or weights.shape != (vertices, 3) or joints.shape != (4, 3):
        raise ValueError('The Studio armature does not match the high mesh')
    if not np.all(np.isfinite(joints)) or not np.all(np.isfinite(weights)) or np.any(weights < 0):
        raise ValueError('Invalid Studio armature data')
    shoulder, elbow, wrist, middle = joints
    upper, forearm = elbow - shoulder, wrist - elbow
    upper_length, forearm_length = np.linalg.norm(upper), np.linalg.norm(forearm)
    palm = unit(middle - wrist)
    if min(upper_length, forearm_length) < .10:
        raise ValueError('Invalid Studio armature joint lengths')

    poses = unpack_guitar(data)
    baseline = poses[0] / 10000.
    neutral_wrist, neutral_hand, held_pick, front, across = picking_grip(
        data, rest, baseline, weights[:, 0], joints,
    )
    pole = np.array([1., .28, -.28])
    anchored_elbow = joint(shoulder, neutral_wrist, upper_length, forearm_length, pole)
    upper_rotation = align(upper, anchored_elbow - shoulder)
    neutral_lower = neutral_wrist - anchored_elbow
    if abs(np.linalg.norm(neutral_lower) - forearm_length) > .0001:
        raise ValueError('The picking position is outside the arm’s reach')
    lower_rotation = align(forearm, neutral_lower)
    hinge_axis = unit(np.cross(anchored_elbow - shoulder, neutral_lower))
    rest_pick = neutral_hand.T @ held_pick
    restore, bone_weights = arm_skin(rest, weights.sum(axis=1), attrs, joints)
    bind_points = rest[restore]
    pick_track, elbow_only_track = [], []

    for index, frame in enumerate(poses):
        phase = index / (len(poses) - 1)
        stroke = motion_stroke(phase)
        hinge = rotate(hinge_axis, ELBOW_FLEXION * stroke)
        lower = hinge @ neutral_lower
        wrist_position = anchored_elbow + lower
        lower_pose = hinge @ lower_rotation
        hand = hinge @ rotate(front, WRIST_DEVIATION * stroke) @ neutral_hand
        if np.dot(unit(lower), hand @ palm) < .78:
            raise ValueError('A stroke exceeded the anatomical wrist limit')
        pick_track.append(across @ (wrist_position + hand @ rest_pick))
        elbow_only_track.append(across @ (wrist_position + hinge @ held_pick))
        rotations = [np.eye(3), upper_rotation, lower_pose, hand]
        translations = [
            np.zeros(3), shoulder - upper_rotation @ shoulder,
            anchored_elbow - lower_pose @ elbow, wrist_position - hand @ wrist,
        ]
        posed = apply_dual_quaternions(bind_points, bone_weights, rotations, translations)
        frame[restore] = np.rint(stage_transform(phase, posed) * 10000.).astype('<i2')
    if np.ptp(elbow_only_track) > .1 * np.ptp(pick_track) or np.ptp(pick_track) < .023:
        raise ValueError('The wrist must drive the stroke across the strings')
    poses[-1] = poses[0]
    return poses, anchored_elbow


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rig', type=Path)
    parser.add_argument('bind', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    levels = json.loads((args.rig / 'rig.json').read_text(encoding='utf-8'))['levels']
    high = read_rig(args.rig / Path(levels['high']['mesh']).name)
    with np.load(args.bind, allow_pickle=False) as binding:
        poses, elbow = solved_guitar(high, binding['rest'] / 10000., binding['weights'], binding['joints'])
    outputs = []
    for tier, entry in levels.items():
        name = Path(entry['mesh']).name
        if tier == 'high':
            outputs.append((name, high, poses))
        else:
            data = read_rig(args.rig / name)
            correspondence = remap_lod(high, data, poses)
            outputs.append((name, data, poses[:, correspondence]))
    args.output.mkdir(parents=True)
    for name, data, frames in outputs:
        store_guitar(args.output / name, data, frames, elbow)
    (args.output / 'rig.json').write_bytes((args.rig / 'rig.json').read_bytes())


if __name__ == '__main__':
    main()


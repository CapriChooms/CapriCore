# SPDX-License-Identifier: GPL-3.0-only
"""Fit the left hand and animate its phalanges around the existing guitar.

python bake-fretting-guitar.py <hinge Rig> <left arm bind .npz> <new Rig>

The Studio bind archive contains rest (N×3 int16 positions in 0.1 mm),
heads (named bone pivots in metres), names (the pivot names in column
order), and weights (N×bones). It uses the high mesh's vertex order.
The right hand, guitar and all clips outside this performance are copied.
"""
import argparse
import json
import math
from pathlib import Path
import runpy

import numpy as np
from scipy.spatial.transform import Rotation


HERE = Path(__file__).parent
skeletal = runpy.run_path(str(HERE / 'bake-skeletal-guitar.py'))
stage = skeletal['stage_tools']
read_rig = skeletal['read_rig']
unit, align, joint, smooth = (skeletal[key] for key in ('unit', 'align', 'joint', 'smooth'))
DIGITS = ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky')
COURSES = (2, 1, 2, 3, 4)
CHORD_SLIDES = (0., 0., .019, .019, .036, .036, .016, .016, 0.)
# In the instrument's local axes: metres along the neck, in front of the
# strings, and across them. The thumb works on the opposite face.
WRIST = np.array([-.223081, -.057773, -.052148])
PALM_ROTATION = Rotation.from_rotvec([.234015, -.206813, -.051510]).as_matrix()
TIP_OFFSET = np.array([
    [-.066508, -.028251, .006247],
    [-.038147, .006400, -.000149],
    [-.002452, .007817, .000622],
    [.014681, .005222, .000897],
    [.040122, .011659, -.008200],
])
TIP_CURL = .817610
FINGER_LIFT = np.array([0., 0., .003, .004, .002])


def frame_axis(direction, normal):
    axis = unit(direction)
    across = unit(normal - axis * (axis @ normal))
    return np.column_stack((axis, across, np.cross(axis, across)))


def articulation(roots, targets):
    source_links = np.diff(roots, axis=0)
    target_links = np.diff(targets, axis=0)
    if np.max(np.abs(np.linalg.norm(source_links, axis=1) - np.linalg.norm(target_links, axis=1))) > .0002:
        raise ValueError('A finger pose is outside the rig’s reach')
    source_plane = np.cross(source_links[0], source_links[1])
    target_plane = np.cross(target_links[0], target_links[1])
    rotations = [
        frame_axis(current, target_plane) @ frame_axis(bind, source_plane).T
        for bind, current in zip(source_links, target_links)
    ]
    return rotations, [tip - matrix @ root for matrix, root, tip in zip(rotations, roots, targets)]


def chord_motion(phase):
    beat = (phase % 1.) * (len(CHORD_SLIDES) - 1)
    step = int(beat)
    change = CHORD_SLIDES[step + 1] - CHORD_SLIDES[step]
    eased = smooth((beat - step - .29) / .58)
    slide = CHORD_SLIDES[step] + change * eased
    pads = TIP_OFFSET.copy()
    # Release the chord only while travelling to the next position. Other
    # fingers briefly lift between notes while the index steadies the chord.
    pads[1:, 1] += .003 * math.sin(math.pi * eased)**2 if change else 0.
    flutter = np.sin(math.pi * (beat + (np.arange(5) - 2) * .325))**4
    pads[:, 1] += FINGER_LIFT * flutter
    pads[0, 1] -= slide * .04
    return slide, pads


class FretHand:
    def __init__(self, data, binding, prop_rotation=None, prop_offset=None):
        meta, _, attrs, _, _, _ = data
        field, self.courses = skeletal['grip_tools']['string_field'](data, detailed=True)
        self.orientation, self.origin, (_, self.strings) = field
        self.world_basis = np.linalg.inv(self.orientation)
        self.front, self.across = self.orientation.T[1:]
        self.palm_rotation = PALM_ROTATION
        self.prop_offset = np.zeros(3) if prop_offset is None else prop_offset
        if prop_rotation is not None:
            self.world_basis = self.world_basis @ prop_rotation.T
            self.orientation = prop_rotation @ self.orientation
            self.front, self.across = prop_rotation @ self.front, prop_rotation @ self.across
            self.palm_rotation = prop_rotation @ PALM_ROTATION
        self.sections = np.unique(self.strings.data[:, 0])
        self.rest = binding['rest'] / 10000.
        self.bones = binding['heads']
        names, weights = list(binding['names']), binding['weights']
        expected = ['LeftArm', 'LeftForeArm', 'LeftHand'] + [
            f'LeftHand{digit}{number}'
            for digit in DIGITS for number in range(1, 3 if digit == 'Thumb' else 4)
        ]
        if len(set(names)) != len(names) or set(names) != set(expected):
            raise ValueError('Missing fret-hand bones')
        vertices = meta['vertices']
        if self.rest.shape != (vertices, 3) or self.bones.shape != (len(names), 3) or weights.shape != (vertices, len(names)):
            raise ValueError('The fret-hand bind does not match the high mesh')
        if np.any(weights < 0) or not np.isfinite(weights).all() or not np.isfinite(self.bones).all():
            raise ValueError('Invalid fret-hand bind')
        order = [names.index(name) for name in expected]
        self.bones, weights = self.bones[order], weights[:, order]
        self.shoulder, self.elbow, self.wrist = self.bones[:3]
        self.upper, self.forearm = self.elbow - self.shoulder, self.wrist - self.elbow
        self.lengths = np.linalg.norm([self.upper, self.forearm], axis=1)
        skin = attrs[:, 6] < 4
        influence = weights.sum(axis=1)
        self.affected = skin & (influence > 1.e-6) & (self.rest[:, 0] < -.015)
        self.bind_points = self.rest[self.affected]
        weighted = weights[self.affected] / np.maximum(1., influence[self.affected, None])
        self.skin_weights = np.column_stack((1. - weighted.sum(axis=1), weighted))
        self.groups = []
        index = 3
        for digit in DIGITS:
            count = 2 if digit == 'Thumb' else 3
            digit_bones = self.bones[index:index + count]
            last_weight = weights[:, index + count - 1]
            surface = np.flatnonzero(skin & (last_weight > .72))
            if len(surface) < 10:
                raise ValueError(f'The {digit.lower()} pad has no bound vertices')
            offsets = self.rest[surface] - digit_bones[-1]
            distance = offsets @ unit(offsets.mean(axis=0))
            tip = surface[distance >= np.quantile(distance, .83)]
            pad = self.rest[tip].mean(axis=0)
            distal = distance >= np.quantile(distance, .58)
            self.groups.append((np.vstack((digit_bones, pad)), surface[distal]))
            index += count

    def world(self, point):
        return (point + self.origin) @ self.world_basis + self.prop_offset

    def fretting_position(self, longitudinal, course):
        section = self.sections[np.argmin(np.abs(self.sections - longitudinal))]
        candidates = self.strings.data[np.abs(self.strings.data[:, 0] - section) < 1.e-6]
        if len(candidates) != 6:
            raise ValueError('A fret position must cross six strings')
        return candidates[np.argsort(candidates[:, 2])][course]

    def finger_targets(self, roots, position, wrist, thumb):
        front, across = self.front, self.across
        tip = self.world(position)
        start = wrist + self.palm_rotation @ (roots[0] - self.wrist)
        lengths = np.linalg.norm(np.diff(roots, axis=0), axis=1)
        if thumb:
            middle = joint(start, tip, *lengths, -front + .4 * across)
            return np.array([start, middle, tip])
        direction = unit(-front * math.cos(TIP_CURL) + across * math.sin(TIP_CURL))
        distal = tip - direction * lengths[-1]
        middle = joint(start, distal, *lengths[:2], .8 * front - .2 * across)
        return np.array([start, middle, distal, tip])

    def pose(self, phase):
        slide, pads = chord_motion(phase)
        wrist_local = WRIST + [slide, 0., 0.]
        wrist = self.world(wrist_local)
        elbow = joint(self.shoulder, wrist, *self.lengths, self.upper)
        upper = align(self.upper, elbow - self.shoulder)
        lower = align(self.forearm, wrist - elbow)
        transforms = [np.eye(3), upper, lower, self.palm_rotation]
        translations = [
            np.zeros(3), self.shoulder - upper @ self.shoulder,
            elbow - lower @ self.elbow, wrist - self.palm_rotation @ self.wrist,
        ]
        for i, ((roots, _), course, pad) in enumerate(zip(self.groups, COURSES, pads)):
            position = self.fretting_position(wrist_local[0] + pad[0], course).copy()
            position[1:] += pad[1:]
            targets = self.finger_targets(roots, position, wrist, i == 0)
            rotations, shifts = articulation(roots, targets)
            transforms.extend(rotations)
            translations.extend(shifts)
        return skeletal['apply_dual_quaternions'](self.bind_points, self.skin_weights, transforms, translations)

    def pad_landmarks(self, correspondence, neutral):
        result = {}
        for name, course, (_, surface) in zip(DIGITS, COURSES, self.groups):
            local = np.flatnonzero(np.isin(correspondence, surface))
            if len(local) < 3:
                raise ValueError(f'The {name.lower()} surface is absent in this level of detail')
            if len(local) > 40:
                points = (neutral[correspondence[local]] - self.prop_offset) @ self.orientation - self.origin
                distance = self.courses[course].query(points)[0]
                local = local[np.argsort(distance)[:40]]
            result[name.lower()] = local.tolist()
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rig', type=Path)
    parser.add_argument('bind', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    rig_json = (args.rig / 'rig.json').read_bytes()
    levels = json.loads(rig_json)['levels']
    high = read_rig(args.rig / Path(levels['high']['mesh']).name)
    clip = high[0]['clips']['guitar']
    if clip.get('source') != stage['HINGE_PERFORMANCE']:
        raise ValueError('Use the elbow-hinge clip as the input Rig')
    with np.load(args.bind, allow_pickle=False) as binding:
        hand = FretHand(high, binding)
    poses = skeletal['unpack_guitar'](high)
    for i, frame in enumerate(poses):
        phase = i / (len(poses) - 1)
        solved = hand.pose(phase)
        if not np.isfinite(solved).all() or np.max(np.abs(solved)) > 2.:
            raise ValueError(f'The fret hand is malformed at frame {i}')
        frame[hand.affected] = np.rint(skeletal['stage_transform'](phase, solved) * 10000.).astype('<i2')
    poses[-1] = poses[0]
    args.output.mkdir(parents=True)
    for tier, entry in levels.items():
        name = Path(entry['mesh']).name
        data = high if tier == 'high' else read_rig(args.rig / name)
        indices = np.arange(len(poses[0])) if tier == 'high' else skeletal['remap_lod'](high, data, poses)
        skeletal['store_guitar'](
            args.output / name, data, poses[:, indices], np.asarray(clip['pickingElbow']),
            label=stage['FRETTING_PERFORMANCE'], fretting_pads=hand.pad_landmarks(indices, poses[0] / 10000.),
        )
    (args.output / 'rig.json').write_bytes(rig_json)


if __name__ == '__main__':
    main()

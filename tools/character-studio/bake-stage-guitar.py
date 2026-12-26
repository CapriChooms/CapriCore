# SPDX-License-Identifier: GPL-3.0-only
"""Choreograph an original stage performance using the installed character mesh.

python bake-stage-guitar.py <input Rig> <new output Rig>
Requires NumPy. Only one static grip is used as an authoring pose. The other
guitar frames are replaced. No animation library or game installation is read.
"""
import gzip
import json
import math
from pathlib import Path
import struct
import sys

import numpy as np


def smooth(t):
    t = np.clip(t, 0., 1.)
    return t * t * (3. - 2. * t)


def mesh_sample(frames, lower, fraction, repeat):
    """Evaluate the same monotone cubic curve as the desktop vertex shader."""
    end = len(frames) - 1
    if lower == end or fraction == 0:
        return frames[lower]
    before = lower - 1 if lower > 0 else end - 1 if repeat else 0
    upper = lower + 1
    after = upper + 1 if upper < end else 1 if repeat else end
    left, right = frames[lower], frames[upper]
    change = right - left

    def tangent(first, second):
        joint = first * second
        mask = joint > 0
        return np.divide(2 * joint, first + second, where=mask, out=np.zeros_like(joint))

    outgoing_left = tangent(left - frames[before], change)
    outgoing_right = tangent(change, frames[after] - right)
    complement = 1. - fraction
    return left + fraction * change + fraction * complement * (
        complement * (outgoing_left - change) + fraction * (change - outgoing_right)
    )


def unit(v):
    return v / max(1.e-12, np.linalg.norm(v))


def rotation(axis, rad):
    x, y, z = unit(axis)
    cross = np.array([[0., -z, y], [z, 0., -x], [-y, x, 0.]])
    return np.eye(3) + math.sin(rad)*cross + (1-math.cos(rad))*(cross @ cross)


def rotate(p, origin, matrix):
    return (p-origin) @ matrix.T + origin


def align(before, after):
    a, b = unit(before), unit(after)
    cross = np.cross(a, b)
    return rotation(cross, math.atan2(np.linalg.norm(cross), np.dot(a, b)))


def joint_position(root, end, upper, lower, bend_hint):
    reach = end-root
    direction = unit(reach)
    bend = unit(bend_hint - np.dot(bend_hint, direction)*direction)
    along = (upper**2-lower**2+np.dot(reach,reach)) / (2*np.linalg.norm(reach))
    return root + direction*along + bend*math.sqrt(max(0., upper**2-along**2))


def two_bone_arm(p, influence, hand, shoulder, elbow, wrist, target, hand_rotation, *, solved_elbow=None):
    # Solve the elbow from the triangle of fixed upper/forearm lengths; keep the
    # original outward bend. Blend the rigid transforms at the two joints.
    upper, fore = elbow-shoulder, wrist-elbow
    new_elbow = solved_elbow if solved_elbow is not None else joint_position(
        shoulder, target, np.linalg.norm(upper), np.linalg.norm(fore), upper)
    u = rotate(p, shoulder, align(upper,new_elbow-shoulder))
    f = (p-elbow) @ align(fore,target-new_elbow).T + new_elbow
    h = (p-wrist) @ hand_rotation.T + target
    elbow_axis = unit(unit(upper) + unit(fore))
    to_fore = smooth(((p-elbow) @ elbow_axis + .055) / .11)[:,None]
    to_hand = smooth(((p-wrist) @ unit(fore) + .046) / .075)
    to_hand = np.maximum(to_hand, hand)[:,None]
    shaped = (1-to_hand)*((1-to_fore)*u + to_fore*f) + to_hand*h
    return p + (shaped-p)*influence[:,None]


def read_rig(path):
    raw = gzip.decompress(path.read_bytes())
    header_end = 4 + struct.unpack_from('<I',raw)[0]
    header = json.loads(raw[4:header_end])
    n = header['vertices']
    if header.get('frameEncoding') != 'delta16-planar-v1' or header.get('hitRegions') != 1:
        raise ValueError('Expected a project mesh with per-vertex rig semantics and compressed frames')
    geometry_end = header_end + 32*n + 2*header['indices']
    geometry = raw[header_end:geometry_end]
    attrs = np.frombuffer(geometry, '<f4', count=8*n).reshape(n,8)
    offset = 0
    for key, metadata in header['clips'].items():
        if key == 'guitar':
            break
        offset += metadata['frames']
    else:
        raise ValueError('Missing static instrument grip')
    planes = np.frombuffer(raw[geometry_end:],np.uint8).reshape(-1,2,n,3)
    def positions_at(frame):
        words = planes[:frame+1,0].astype(np.uint16) | (planes[:frame+1,1].astype(np.uint16) << 8)
        return np.sum((words>>1)^-(words&1),axis=0,dtype=np.uint16).view(np.int16)
    return header, geometry, attrs, planes, offset, positions_at


PREVIOUS_PERFORMANCE = 'CapriCore wrist-led rhythm guitar'
PERFORMANCE = 'CapriCore rhythm guitar with relaxed wrist'
SKELETAL_PERFORMANCE = 'CapriCore bone-bound rhythm guitar'
HINGE_PERFORMANCE = 'CapriCore elbow-hinge rhythm guitar'
FRETTING_PERFORMANCE = 'CapriCore articulated fret-hand guitar'
PICK_PAD = np.array([.1901, .2152, .8233])
FRET_PAD = np.array([-.2090, .3671, 1.1045])
PICK_WRIST = np.array([.252, .304, .910])
PICK_ELBOW = np.array([.240, .126, 1.103])
PICK_SHOULDER = np.array([.205, -.045, 1.378])


def pick_arm(pad, contact):
    """Keep the pick on the strings with a natural angle between palm and forearm."""
    upper = np.linalg.norm(PICK_ELBOW - PICK_SHOULDER)
    forearm = np.linalg.norm(PICK_WRIST - PICK_ELBOW)
    hand = np.linalg.norm(pad - PICK_WRIST)
    wrist_angle = math.radians(38.)
    elbow_to_pick = math.sqrt(forearm**2 + hand**2 + 2*forearm*hand*math.cos(wrist_angle))
    elbow = joint_position(PICK_SHOULDER, pad, upper, elbow_to_pick, PICK_ELBOW - PICK_SHOULDER)
    wrist = joint_position(elbow, contact, forearm, hand, PICK_WRIST - PICK_ELBOW)
    return elbow, wrist


def settle_grip(points, attrs, guitar_axes):
    """Bring the two finger pads to their playing positions in the static grip."""
    _, front, across = guitar_axes
    p = points.copy()
    skin = attrs[:, 6] < 4
    for region, center, radius, adjustment in (
        (8, PICK_PAD, .110, -.0063 * front),
        (7, FRET_PAD, .005, .0023 * front + .0012 * across),
    ):
        selected = skin & (attrs[:, 7] == region)
        distance = np.linalg.norm(points[selected] - center, axis=1)
        p[selected] += smooth(1. - distance / radius)[:, None] * adjustment
    return np.rint(p * 10000).astype('<i2')


def choreography(points, attrs, phase, guitar_axes):
    beat = phase * 8.
    bar = 2 * math.pi * phase
    pulse = 2 * math.pi * beat
    accents = [1., .66, .88, .60, 1., .74, .86, .68]
    chords = [0., 0., -.012, -.012, -.021, -.021, -.009, -.009, 0.]
    i = min(7, int(beat))
    t = beat - i
    # Ease through the string on the downstroke; the lighter return stroke
    # gives the fingers time to release pressure before the next chord change.
    fret = chords[i] + (chords[i+1] - chords[i]) * smooth((t-.50) / .49)
    stroke = accents[i] * math.sin(pulse) * (1. + .10 * math.sin(pulse))
    string, front, across = guitar_axes
    zone = attrs[:,7].astype(np.int16)
    prop = attrs[:,6] == 6
    glasses = (attrs[:,6] >= 4) & (attrs[:,6] < 6)
    parts = (attrs[:,6] < 4) & ((zone>=5)&(zone<=8))
    right_mask = parts & (points[:,0] > 0)
    left_mask = parts & ~right_mask
    # Anatomical wrist and elbow pivots in the neutral project grip (metres).
    lw, le, ls = np.array([[-.238,.251,1.084],[-.265,-.023,.990],[-.163,-.001,1.389]])
    pad = PICK_PAD - .0063*front
    pad_path = across*(.017*stroke) + front*(.00075*(1.-math.cos(pulse))) + string*(.0018*stroke)
    contact = pad + pad_path + .0035*front
    elbow, wrist = pick_arm(pad, contact)
    palm = unit(pad-PICK_WRIST)
    roll = rotation(contact-wrist, .068*stroke) @ align(palm, contact-wrist)
    ltarget = lw + string*fret
    # Hit regions are for pointer input. They overlap at the wrist and label
    # some forearm vertices as hand, so weight the wrist by position instead.
    wrist_offset = points-PICK_WRIST
    wrist_distance = np.linalg.norm(wrist_offset,axis=1)
    near_wrist = smooth((.12-wrist_distance)/.06)
    right_influence = np.maximum(right_mask, near_wrist*(attrs[:,6] < 4))
    right_hand = smooth((wrist_offset @ palm + .016)/.04)*smooth((.22-wrist_distance)/.055)
    shaped = two_bone_arm(points, right_influence, right_hand, PICK_SHOULDER, PICK_ELBOW,
                         PICK_WRIST, wrist, roll, solved_elbow=elbow)
    shaped = two_bone_arm(shaped,left_mask,zone==7,ls,le,lw,ltarget,np.eye(3))
    torso = rotation([0,0,1],.022*math.sin(bar)) @ rotation([0,1,0],.010*math.sin(2*bar))
    torso = torso @ rotation([1,0,0],.008*math.sin(pulse/2))
    shift = np.array([.003*math.sin(bar),.002*math.sin(2*bar),-.0012*(1-math.cos(pulse))])
    pivot = np.array([0.,.025,.90])
    stage = rotate(shaped,pivot,torso) + shift
    mix = smooth((points[:,2]-.41)/.70)
    mix[parts|prop|glasses|(zone==1)|(zone==2)] = 1.
    mix = np.maximum(mix,right_influence)
    result = points + (stage-points)*mix[:,None]
    head = glasses | ((attrs[:,6]<4) & ((zone==1)|(zone==2)))
    neck = rotate(np.array([-.01,.015,1.425]),pivot,torso) + shift
    nod = rotation([1.,0.,0.],.026*math.sin(pulse/2)) @ rotation([0.,0.,1.],.015*math.sin(bar*2))
    result[head] = rotate(result[head],neck,nod)
    return np.rint(result*10000).astype('<i2')


def axes(points, attrs):
    prop = attrs[:,6] == 6
    grad = np.linalg.lstsq(np.column_stack((points[prop], np.ones(prop.sum()))),
                           attrs[prop,:2],rcond=None)[0][:3].T
    string, across = unit(grad[0]), unit(grad[1])
    return string, unit(np.cross(across,string)), across


def write_level(path, source, basis):
    header, geometry, attrs, planes, start, positions_at = source
    clip = header['clips']['guitar']
    count = clip['frames']
    still = positions_at(start)
    if clip.get('source') != PREVIOUS_PERFORMANCE:
        still = settle_grip(still.astype(np.float64)/10000, attrs, basis)
    points = still.astype(np.float64)/10000
    poses = np.stack([choreography(points,attrs,i/(count-1),basis) for i in range(count)])
    if not np.array_equal(poses[0], poses[-1]):
        raise ValueError('The performance must return to its starting grip')
    previous = positions_at(start-1)
    encoded = planes.copy()
    for i,pose in enumerate(poses):
        delta = pose - previous
        code = ((delta<<1)^(delta>>15)).view(np.uint16)
        encoded[start+i,0] = code.astype(np.uint8)
        encoded[start+i,1] = (code>>8).astype(np.uint8)
        previous = pose
    # The first unrelated gesture is delta-encoded against the former last
    # guitar frame. Preserve its original *absolute* vertex positions.
    after = start+count
    if after < len(planes):
        delta = positions_at(after) - previous
        code = ((delta<<1)^(delta>>15)).view(np.uint16)
        encoded[after,0] = code.astype(np.uint8)
        encoded[after,1] = (code>>8).astype(np.uint8)
    header['clips']['guitar'] = dict(frames=count, rate=clip['rate'], playback='repeat',
                                   source=PERFORMANCE)
    meta = json.dumps(header,separators=(',',':')).encode()
    meta += b' ' * (-len(meta)%4)
    data = struct.pack('<I',len(meta)) + meta + geometry + encoded.tobytes()
    if len(data)>48*1024**2:
        raise ValueError('Exceeded the runtime budget')
    path.write_bytes(gzip.compress(data,compresslevel=9,mtime=0))
    print(path.name,len(data),flush=True)


def main():
    argv = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:]
    if len(argv)!=2:
        raise ValueError('Expected <input Rig> <new output Rig>')
    rig,out = (Path(p).resolve() for p in argv)
    if out.exists():
        raise ValueError('Choose a new folder for the baked meshes')
    levels = json.loads((rig/'rig.json').read_text())['levels']
    base = read_rig(rig/Path(levels['high']['mesh']).name)
    basis = axes(base[-1](base[-2]).astype(np.float64)/10000,base[2])
    out.mkdir(parents=True)
    for tier,entry in levels.items():
        name = Path(entry['mesh']).name
        level = base if tier=='high' else read_rig(rig/name)
        if level[0]['clips']['guitar'].get('source') in (
            PERFORMANCE, SKELETAL_PERFORMANCE, HINGE_PERFORMANCE, FRETTING_PERFORMANCE,
        ):
            (out/name).write_bytes((rig/name).read_bytes())
        else:
            write_level(out/name,level,basis)


if __name__=='__main__':
    main()


"""Measure each hand against the six native string courses, at 100 Hz in every LOD.

python verify-guitar-grip.py path/to/Rig [--measure-only]
Requires NumPy and SciPy. Units in the character mesh are metres.
"""
import argparse
import json
from pathlib import Path
import runpy

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree


rig_tools = runpy.run_path(str(Path(__file__).with_name('bake-stage-guitar.py')))
BONE_BOUND = rig_tools['SKELETAL_PERFORMANCE']
ELBOW_HINGE = rig_tools['HINGE_PERFORMANCE']
ARTICULATED_HAND = rig_tools['FRETTING_PERFORMANCE']
FRET_COURSES = {'index': 1, 'middle': 2, 'ring': 3, 'pinky': 4}


def string_tubes(data):
    _, geometry, attrs, _, start, at = data
    points = at(start) / 10000.
    prop = attrs[:, 6] == 6
    orientation = np.asarray(rig_tools['axes'](points, attrs)).T
    local = points @ orientation
    # Longitudinal texture coordinates identify contact patches on the anchored guitar.
    origin = np.median(local[prop], axis=0)
    origin[0] = np.median(local[prop, 0] - (attrs[prop, 7]-.5)*1.05)
    local -= origin
    topology = np.frombuffer(geometry[32*len(points):], '<u2').reshape(-1, 3)
    triangles = topology[prop[topology[:, 0]]]
    # Merge the UV seams to identify the continuous, long, thin string tubes.
    welded, ids = np.unique(np.rint(local[prop]*5000.), axis=0, return_inverse=True)
    inverse = np.zeros(len(points), dtype=np.int32)
    inverse[prop] = ids
    tri = inverse[triangles]
    u, v = tri[:, [0,1,2]].ravel(), tri[:, [1,2,0]].ravel()
    _, labels = connected_components(coo_matrix((np.ones(len(u)), (u, v)),
                                   shape=(len(welded),)*2), directed=False)
    tubes = []
    for group in np.unique(labels):
        section = triangles[labels[tri[:, 0]] == group]
        mesh = local[np.unique(section)]
        extent = np.ptp(mesh, axis=0)
        if extent[0] < .74 or extent[2] > .06:
            continue
        edges = np.unique(np.sort(section[:, [0,1,1,2,2,0]].reshape(-1,2), axis=1), axis=0)
        a, b = local[edges[:,0]], local[edges[:,1]]
        samples = []
        for x in np.linspace(-.34, .33, 1401):
            crossing = (a[:,0]-x)*(b[:,0]-x) < 0.
            if np.any(crossing):
                left, right = a[crossing], b[crossing]
                mix = ((x-left[:,0])/(right[:,0]-left[:,0]))[:, None]
                samples.append(np.mean(left + mix*(right-left), axis=0))
        tubes.append(np.asarray(samples))
    if len(tubes) != 6:
        raise ValueError(f'Expected six string courses, found {len(tubes)}')
    return orientation, origin, tubes


def string_field(data, detailed=False):
    orientation, origin, tubes = string_tubes(data)
    trees = [cKDTree(np.vstack([tube[(tube[:,0]>lo)&(tube[:,0]<hi)] for tube in tubes]))
             for lo, hi in [( .15,.32),(-.33,-.15)]]
    pair = (orientation, origin, trees)
    if not detailed:
        return pair
    ordered = sorted(tubes, key=lambda tube: np.median(tube[:, 2]))
    return pair, [cKDTree(tube[(tube[:, 0] > -.33) & (tube[:, 0] < -.15)]) for tube in ordered]


def measure(data, field, courses=()):
    header, _, attrs, planes, start, at = data
    orientation, origin, trees = field
    clip = header['clips']['guitar']
    base = at(start) / 10000.
    # A distributed sample of points defines the rigid instrument frame.
    guitar = np.flatnonzero(attrs[:,6] == 6)[::31]
    neutral = base[guitar]
    center = neutral.mean(axis=0)
    neutral = neutral-center
    pads = []
    for region, tree in zip([8, 7], trees):
        fingers = np.flatnonzero((attrs[:,6] < 4) & (attrs[:,7] == region))
        distance, _ = tree.query(base[fingers] @ orientation - origin)
        pads.append(fingers[distance < .06])
    if any(len(pad)==0 for pad in pads):
        raise ValueError('Missing finger-pad geometry')
    elbow = rig_tools['PICK_ELBOW']
    if clip.get('source') in (ELBOW_HINGE, ARTICULATED_HAND):
        elbow = np.asarray(clip['pickingElbow'])
    elif clip.get('source') == BONE_BOUND:
        # The weighted elbow is farther forward than the original geometric pivot.
        elbow = np.array([.31423, .11802, 1.17406])
    elif clip.get('source') == rig_tools['PERFORMANCE']:
        front = orientation[:,1]
        pad = rig_tools['PICK_PAD'] - .0063*front
        elbow, _ = rig_tools['pick_arm'](pad, pad + .0035*front)
    landmarks = []
    for region, center_point in [(6, elbow), (8, rig_tools['PICK_PAD'])]:
        ids = np.flatnonzero((attrs[:,6]<4) & (attrs[:,7]==region))
        landmarks.append(ids[np.argsort(np.linalg.norm(base[ids]-center_point,axis=1))[:4]])
    finger_pads = clip.get('frettingPads', {})
    if clip.get('source') == ARTICULATED_HAND and set(finger_pads) != {'thumb', *FRET_COURSES}:
        raise ValueError('Missing articulated fretting landmarks')
    metadata_vertices = [np.asarray(finger_pads[name], dtype=int) for name in finger_pads]
    selected = np.concatenate([guitar, *pads, *landmarks, *metadata_vertices])
    # Decode just the used vertices, then interpolate the same positions as WebGL.
    words = planes[start+1:start+clip['frames'],0][:,selected].astype(np.uint16)
    words |= planes[start+1:start+clip['frames'],1][:,selected].astype(np.uint16) << 8
    deltas = (words>>1)^-(words&1)
    keys = np.empty((clip['frames'],len(selected),3), np.int16)
    keys[0] = np.rint(base[selected]*10000)
    keys[1:] = (np.cumsum(deltas,axis=0,dtype=np.uint16)+keys[0].view(np.uint16)).view(np.int16)
    keys = keys.astype(float)/10000.
    sub = max(1, int(np.ceil(100/clip['rate'])))
    samples, landmarks_track = [], []
    individual = {name: [] for name in FRET_COURSES}
    fixed_count = len(pads[0]) + len(pads[1])
    landmark_end = fixed_count + 8
    for time in range((len(keys)-1)*sub+1):
        frame, step = divmod(time, sub)
        p = rig_tools['mesh_sample'](keys, frame, step / sub, clip.get('playback') == 'repeat')
        instrument = p[:len(guitar)]
        current = instrument.mean(axis=0)
        u, _, vt = np.linalg.svd((instrument-current).T @ neutral)
        local = (((p[len(guitar):]-current) @ (u@vt)) + center) @ orientation - origin
        hands = np.split(local[:fixed_count], [len(pads[0])])
        landmarks_track.append(local[fixed_count:landmark_end].reshape(2,4,3).mean(axis=1))
        samples.append([float(tree.query(hand)[0].min()) * 1000. for tree,hand in zip(trees,hands)])
        offset = landmark_end
        for name, vertex_ids in finger_pads.items():
            points = local[offset:offset + len(vertex_ids)]
            offset += len(vertex_ids)
            if name in FRET_COURSES:
                distance = courses[FRET_COURSES[name]].query(points)[0].min()
                individual[name].append([distance, *points.mean(axis=0)])
    values = np.array(samples)
    spans = np.ptp(np.array(landmarks_track),axis=0)*1000.
    result = dict(samples=len(samples), pickMaxMm=round(values[:,0].max(),2),
                  fretMaxMm=round(values[:,1].max(),2), pickMedianMm=round(np.median(values[:,0]),2),
                  fretMedianMm=round(np.median(values[:,1]),2), elbowTravelMm=round(np.linalg.norm(spans[0]),2),
                  pickStrokeMm=round(spans[1,2],2))
    if finger_pads:
        metrics = {}
        index_height = np.asarray(individual['index'])[:, 2]
        for name, track in individual.items():
            movement = np.asarray(track) * 1000.
            metrics[name] = dict(
                closestMm=round(movement[:, 0].min(), 2),
                pressMm=round(np.quantile(movement[:, 0], .25), 2),
                travelMm=round(np.ptp(movement[:, 1]), 2),
                flexMm=round(np.ptp(movement[:, 2] - index_height * 1000.), 2),
            )
        result['digits'] = metrics
    return result


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('rig', type=Path)
    parser.add_argument('--measure-only', action='store_true')
    args = parser.parse_args()
    levels = json.loads((args.rig/'rig.json').read_text())['levels']
    high = rig_tools['read_rig'](args.rig.parent/levels['high']['mesh'])
    strings, courses = string_field(high, detailed=True)
    results = {}
    for tier, entry in levels.items():
        results[tier] = measure(high if tier=='high' else rig_tools['read_rig'](args.rig.parent/entry['mesh']), strings, courses)
    print(json.dumps(results, indent=2))
    if not args.measure_only:
        # Coarser meshes have fewer fingertip vertices to sample.
        # This tracks the outer skin over the hinge; the solved joint itself stays put.
        method = high[0]['clips']['guitar'].get('source')
        if method in (ELBOW_HINGE, ARTICULATED_HAND):
            pick_limit, elbow_limit = {'high': 9, 'medium': 10, 'low': 10}, 1
        elif method == BONE_BOUND:
            pick_limit, elbow_limit = {'high': 8, 'medium': 9, 'low': 9}, 4
        else:
            pick_limit, elbow_limit = {'high': 6, 'medium': 7, 'low': 8}, 3
        for tier, result in results.items():
            fret_limit = 6 if method == ARTICULATED_HAND else 5
            if result['pickMaxMm'] > pick_limit[tier] or result['fretMaxMm'] > fret_limit:
                raise ValueError(f'{tier}: finger pad moved away from the playable strings')
            if result['elbowTravelMm'] > elbow_limit or not 23 <= result['pickStrokeMm'] <= 40:
                raise ValueError(f'{tier}: expected a wrist-led stroke and an anchored elbow')
            if method == ARTICULATED_HAND:
                digits = result['digits']
                for name in ('index', 'middle', 'ring'):
                    if digits[name]['pressMm'] > 5 or not 32 <= digits[name]['travelMm'] <= 39:
                        raise ValueError(f'{tier}: {name} lost its assigned course during the chord changes')
                if min(digits[name]['flexMm'] for name in ('middle', 'ring', 'pinky')) < 2:
                    raise ValueError(f'{tier}: fretting fingers do not articulate separately')


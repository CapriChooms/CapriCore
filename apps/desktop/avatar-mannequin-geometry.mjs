// SPDX-License-Identifier: GPL-3.0-only
const frame = /^[a-z][a-z0-9_-]{0,39}$/;
const character = /^[a-z][a-z0-9-]{0,62}$/;
const revisionPattern = /^[a-z0-9_.-]{1,64}$/i;
const canvas = 1254;
const faceCenters = {
  neutral: [627, 366, 0],
  'pose-ceiling': [625, 395, 0],
  'pose-ceiling-upside-down': [627, 739, Math.PI],
  'pose-dock-left': [604, 390, -0.12],
  'pose-dock-right': [644, 390, 0.12],
  'pose-sit-edge': [627, 450, 0],
  'pose-sit-floor': [604, 599, -0.1],
  'pose-crouch': [621, 650, 0.08],
  'pose-sleep': [427, 1008, -Math.PI / 2, true],
  'music-window': [627, 450, 0, true],
  'music-floor': [604, 599, -0.1, true],
};
const aliases = {
  'sit_floor-neutral': 'pose-sit-floor',
  'sit_edge-neutral': 'pose-sit-edge',
  'crouch-neutral': 'pose-crouch',
};
const anchors = {
  neutral: [627, 1166],
  'pose-ceiling': [626, 120],
  'pose-ceiling-upside-down': [627, 91],
  'pose-dock-left': [258, 548],
  'pose-dock-right': [994, 544],
  'pose-sit-edge': [627, 778],
  'pose-sit-floor': [627, 1166],
  'pose-crouch': [627, 1166],
  'pose-sleep': [627, 1166],
  'music-window': [627, 778],
  'music-floor': [627, 1166],
};
const limbs = {
  'pose-ceiling': [
    { bounds: [485, 932, 607, 1128], pivot: [543, 932], amplitude: 2.8, phase: 0 },
    { bounds: [625, 923, 751, 1111], pivot: [719, 923], amplitude: 3.1, phase: 1.4 },
  ],
  'pose-dock-left': [
    { bounds: [574, 927, 696, 1094], pivot: [688, 927], amplitude: 2.9, phase: 0.7 },
  ],
  'pose-dock-right': [
    { bounds: [549, 929, 664, 1094], pivot: [558, 929], amplitude: 2.9, phase: 1.1 },
  ],
  'pose-sit-edge': [
    { bounds: [493, 899, 633, 1120], pivot: [547, 899], amplitude: 2.8, phase: 0.3 },
    { bounds: [638, 910, 776, 1097], pivot: [720, 910], amplitude: 3.1, phase: 1.2 },
  ],
};

export const DEFAULT_MANNEQUIN_GEOMETRY = Object.freeze({
  schemaVersion: 1,
  faceCenters,
  aliases,
  anchors,
  limbs,
});

const inRange = (value, from, to) => Number.isFinite(value) && value >= from && value <= to;
const withinCanvas = (value) => inRange(value, 0, canvas);
const coordinates = (value, size) =>
  Array.isArray(value) && value.length === size && value.every(withinCanvas);
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);

function records(entries, test) {
  if (!object(entries)) throw Error('Invalid mannequin registration');
  const pairs = Object.entries(entries);
  if (pairs.length > 96 || pairs.some(([id, value]) => !frame.test(id) || !test(value, id)))
    throw Error('Invalid mannequin frame registration');
  return Object.freeze(Object.fromEntries(pairs));
}

export function validateMannequinGeometry(
  value,
  { characterId, revision, requiredPoses = [], anchorsById = new Map() } = {},
) {
  if (
    value?.schemaVersion !== 1 ||
    (characterId !== undefined && !character.test(characterId)) ||
    (revision !== undefined && !revisionPattern.test(revision))
  )
    throw Error('Invalid mannequin registration schema');
  const faces = records(value.faceCenters, (pose) => {
    if (!Array.isArray(pose) || pose.length < 3 || pose.length > 5) return false;
    const [x, y, rotation, locked = false, scale = 1] = pose;
    return (
      inRange(scale, 0.35, 2) &&
      inRange(x, 112 * scale, canvas - 112 * scale) &&
      inRange(y, 112 * scale, canvas - 112 * scale) &&
      inRange(rotation, -Math.PI, Math.PI) &&
      typeof locked === 'boolean'
    );
  });
  if (!Object.hasOwn(faces, 'neutral') || requiredPoses.some((id) => !Object.hasOwn(faces, id)))
    throw Error('A mannequin pose has no registered face');
  const variants = records(
    value.aliases,
    (id) => typeof id === 'string' && Object.hasOwn(faces, id),
  );
  const points = records(value.anchors, (point, id) => {
    const expected = anchorsById.get(id);
    return (
      coordinates(point, 2) && (!expected || (point[0] === expected.x && point[1] === expected.y))
    );
  });
  if (!Object.hasOwn(points, 'neutral') || requiredPoses.some((id) => !Object.hasOwn(points, id)))
    throw Error('A mannequin pose has no registered contact');
  const segments = records(
    value.limbs,
    (items, id) =>
      Object.hasOwn(faces, id) &&
      Array.isArray(items) &&
      items.length <= 8 &&
      items.every((item) => {
        if (!coordinates(item?.bounds, 4) || !coordinates(item?.pivot, 2)) return false;
        const [x, y, right, bottom] = item.bounds;
        return (
          right > x &&
          bottom > y &&
          inRange(item.pivot[0], x, right) &&
          inRange(item.pivot[1], y, bottom) &&
          inRange(item.amplitude, 0, 10) &&
          inRange(item.phase, -2 * Math.PI, 2 * Math.PI)
        );
      }),
  );
  return Object.freeze({
    schemaVersion: 1,
    characterId,
    revision,
    faceCenters: Object.freeze(
      Object.fromEntries(
        Object.entries(faces).map(([id, pose]) => [id, Object.freeze(pose.slice())]),
      ),
    ),
    aliases: variants,
    anchors: Object.freeze(
      Object.fromEntries(
        Object.entries(points).map(([id, point]) => [id, Object.freeze(point.slice())]),
      ),
    ),
    limbs: Object.freeze(
      Object.fromEntries(
        Object.entries(segments).map(([id, items]) => [
          id,
          Object.freeze(
            items.map(({ bounds, pivot, amplitude, phase }) =>
              Object.freeze({
                bounds: Object.freeze(bounds.slice()),
                pivot: Object.freeze(pivot.slice()),
                amplitude,
                phase,
              }),
            ),
          ),
        ]),
      ),
    ),
  });
}

let current = DEFAULT_MANNEQUIN_GEOMETRY;
export function useMannequinGeometry(value) {
  current = value ?? DEFAULT_MANNEQUIN_GEOMETRY;
}

export function isMannequinArt(url) {
  if (typeof url !== 'string' || !current.characterId) return false;
  const base = 'capri://desktop/characters/' + current.characterId + '/';
  return url.startsWith(base + (current.revision ? current.revision + '/' : ''));
}

export function mannequinFaceLayout(id, geometry = current) {
  const { aliases: variants, faceCenters: faces } = geometry;
  const key = Object.hasOwn(variants, id) ? variants[id] : id;
  return Object.hasOwn(faces, key) ? faces[key] : id && frame.test(id) ? faces.neutral : null;
}

export function mannequinAnchor(id, geometry = current) {
  const key = Object.hasOwn(geometry.aliases, id) ? geometry.aliases[id] : id;
  return Object.hasOwn(geometry.anchors, key) ? geometry.anchors[key] : geometry.anchors.neutral;
}

const stationary = Object.freeze([]);
export function mannequinSegments(id, geometry = current) {
  return Object.hasOwn(geometry.limbs, id) ? geometry.limbs[id] : stationary;
}

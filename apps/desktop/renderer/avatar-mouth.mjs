// SPDX-License-Identifier: GPL-3.0-only
import { artKeyFromUrl } from './avatar-colors.mjs';

import { faceAnimations, tapAnimations } from './avatar-face-expressions.mjs';
import {
  isMannequinArt,
  mannequinFaceFeatures,
  mannequinFaceLandmarks,
  mannequinFaceLayout,
  paintMannequinFace,
} from './mannequin-face.mjs';
import {
  avatarFacePose,
  avatarFaceState,
  faceSize,
  loadAvatarFaceRig,
} from './avatar-face-rig.mjs';

const shapes = ['closed', 'small', 'round', 'wide'];
const meshApertures = [0, 0.24, 0.5, 0.84];

export function meshMouthAperture(shape) {
  return meshApertures[shapes.indexOf(shape)] ?? 0;
}

// Measured on the normalized CapriDesign exports. Angles are relative to the
// rendered raster, including the inverted jaw. The right grip is its own drawing.
const poseLandmarks = Object.freeze({
  neutral: {
    mouth: [634, 426, -0.29, 36],
    face: [631, 401],
    crown: 115,
    eyes: [
      [596, 399, 14],
      [665, 378, 17],
    ],
  },
  'music-window': {
    mouth: [650, 416, -0.38, 38],
    face: [643, 379],
    crown: 75,
  },
  'music-floor': {
    mouth: [635, 642, -0.35, 38],
    face: [625, 604],
    crown: 295,
  },
  'pose-ceiling': {
    mouth: [628, 414, -0.28, 35],
    face: [623, 386],
    crown: 75,
    eyes: [
      [589, 386, 14],
      [655, 364, 16],
    ],
  },
  'pose-ceiling-upside-down': {
    mouth: [625, 689, Math.PI, 36],
    face: [625, 718],
    crown: 84,
    inverted: true,
    eyes: [
      [658.4, 720.5, 16],
      [593.7, 723.95, 15],
    ],
  },
  'pose-dock-left': {
    mouth: [599, 409, -0.27, 38],
    face: [595, 382],
    crown: 76,
    eyes: [
      [560, 379, 14],
      [632, 360, 17],
    ],
  },
  'pose-dock-right': {
    mouth: [589, 382, -0.43, 36],
    face: [575, 354],
    crown: 75,
    eyes: [
      [542, 357, 14],
      [607, 327, 18],
    ],
  },
  'pose-sit-edge': {
    mouth: [627, 445, -0.34, 38],
    face: [623, 417],
    crown: 110,
    eyes: [
      [587, 416, 14],
      [659, 393, 17],
    ],
  },
  'pose-sit-floor': {
    mouth: [619, 597, -0.31, 37],
    face: [616, 570],
    crown: 255,
    eyes: [
      [579, 565, 15],
      [653, 545, 18],
    ],
  },
  'pose-crouch': {
    mouth: [628, 654, -0.37, 36],
    face: [622, 633],
    crown: 333,
    eyes: [
      [588, 632, 14],
      [654, 605, 17],
    ],
  },
  'pose-sleep': { face: [399, 1036], crown: 709 },
});

const frameAliases = new Map([
  ['sit_floor-neutral', 'pose-sit-floor'],
  ['sit_edge-neutral', 'pose-sit-edge'],
  ['crouch-neutral', 'pose-crouch'],
]);

export function avatarPoseLandmarks(frameId, kind) {
  if (kind === 'mannequin') return mannequinFaceLandmarks(frameId);
  const id = frameAliases.get(frameId) ?? avatarFacePose(frameId) ?? frameId;
  return Object.hasOwn(poseLandmarks, id) ? poseLandmarks[id] : null;
}

/** A separate, bounded clock following actual playback amplitude. */
export class AvatarVisemes {
  constructor() {
    this.at = -Infinity;
    this.level = 0;
    this.shape = 'closed';
  }

  sample(now, speaking, amplitude) {
    if (!speaking || !Number.isFinite(amplitude) || amplitude < 0.006) {
      this.at = -Infinity;
      this.level = 0;
      return (this.shape = 'closed');
    }
    if (now - this.at < 90) return this.shape;
    this.at = now;
    this.level = this.level * 0.25 + amplitude * 0.75;
    const previous = shapes.indexOf(this.shape);
    this.shape =
      shapes[
        this.level > (previous === 3 ? 0.055 : 0.075)
          ? 3
          : this.level > (previous === 2 ? 0.022 : 0.03)
            ? 2
            : 1
      ];
    return this.shape;
  }
}

// A clip can hold a pose for several samples. Compare the actual controls
// (scalars and coordinate arrays), not the playback timestamp.
function sameFace(previous, next) {
  if (previous === next) return true;
  if (!previous) return false;
  const keys = Object.keys(next);
  return (
    keys.length === Object.keys(previous).length &&
    keys.every((key) => {
      const a = previous[key];
      const b = next[key];
      return (
        a === b ||
        (Array.isArray(a) &&
          Array.isArray(b) &&
          a.length === b.length &&
          a.every((value, i) => value === b[i]))
      );
    })
  );
}

/** Paint only the face rectangle in sprite coordinates. The CRT requests one texture. */
export class AvatarMouthLayer {
  constructor(sprite, { className = 'avatar-mouth-plate', onReady } = {}) {
    Object.assign(this, { sprite, onReady });
    this.canvas = document.createElement('canvas');
    this.canvas.className = className;
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.hidden = true;
    sprite.after(this.canvas);
  }

  update(image, shape, frameId, expression, clip, now = performance.now()) {
    const { canvas, sprite } = this;
    const mannequin = isMannequinArt(sprite.currentSrc || sprite.src);
    if (
      !(mannequin ? mannequinFaceLayout(frameId) : avatarFacePose(frameId)) ||
      !image ||
      sprite.naturalWidth !== faceSize ||
      !sprite.complete
    ) {
      canvas.hidden = true;
      return;
    }
    if (mannequin) return this.paintMannequin(image, shape, frameId, expression, clip, now);
    const key = artKeyFromUrl(sprite.currentSrc || sprite.src);
    if (this.rigKey !== key) {
      canvas.hidden = true;
      if (this.loadingKey !== key) {
        this.loadingKey = key;
        loadAvatarFaceRig(key)
          .then((rig) => {
            if (this.loadingKey !== key || artKeyFromUrl(sprite.currentSrc || sprite.src) !== key) {
              if (this.loadingKey === key) this.loadingKey = undefined;
              return;
            }
            this.rig = rig;
            this.rigKey = key;
            this.source = null;
            this.onReady?.();
          })
          .catch(() => {});
      }
      return;
    }
    const timeline = clip && (faceAnimations[clip.id] ?? tapAnimations[clip.id]);
    const elapsed = timeline ? now - clip.start : 0;
    const running = timeline && elapsed < timeline.duration;
    // Sample at most 30 face textures a second, independently of the CRT.
    const age = running ? Math.max(0, Math.round(elapsed * 0.03) / 0.03) : 0;
    const source = [
      image,
      sprite.currentSrc,
      frameId,
      shape,
      expression,
      running ? clip.id : null,
      age,
    ];
    if (this.source?.every((value, index) => value === source[index])) {
      canvas.hidden = false;
      return;
    }
    const patch = this.rig(image, frameId);
    const face = avatarFaceState(frameId, expression, running && clip.id, age, shape);
    if (
      this.patch === patch &&
      this.source?.[0] === image &&
      this.source[1] === sprite.currentSrc &&
      this.source[2] === frameId &&
      sameFace(this.paintedFace, face)
    ) {
      this.source = source;
      canvas.hidden = false;
      return;
    }
    canvas.avatarArtKey = key;
    const [x, y, width, height] = patch.bounds;
    if (this.patch !== patch) {
      this.patch = patch;
      this.canvas.dataset.patch = '';
      canvas.width = width;
      canvas.height = height;
      Object.assign(canvas.style, {
        left: `${(x / faceSize) * 100}%`,
        top: `${(y / faceSize) * 100}%`,
        width: `${(width / faceSize) * 100}%`,
        height: `${(height / faceSize) * 100}%`,
      });
    }
    patch.paint(
      canvas.getContext('2d'),
      face,
      !canvas.hidden &&
        this.source?.every((value, index) => index === 3 || value === source[index]),
    );
    this.paintedFace = face;
    this.source = source;
    canvas.avatarTextureRevision = (canvas.avatarTextureRevision ?? 0) + 1;
    canvas.hidden = false;
  }

  paintMannequin(image, shape, frameId, expression, clip, now) {
    const { canvas, sprite } = this;
    const layout = mannequinFaceLayout(frameId);
    if (layout[3]) {
      canvas.hidden = true;
      return;
    }
    const timeline = clip && (faceAnimations[clip.id] ?? tapAnimations[clip.id]);
    const elapsed = timeline ? Math.max(0, now - clip.start) : 0;
    const running = timeline && elapsed < timeline.duration;
    const age = running ? Math.floor(elapsed * 0.03) / 0.03 : 0;
    const source = [image, sprite.currentSrc, frameId, shape, expression, running && clip.id, age];
    if (!this.source?.every((value, i) => source[i] === value)) {
      const span = 2 * Math.ceil(110 * (layout[4] ?? 1));
      const x = Math.round(layout[0]) - span / 2;
      const y = Math.round(layout[1]) - span / 2;
      if (
        !this.patch?.mannequin ||
        this.patch.bounds[0] !== x ||
        this.patch.bounds[1] !== y ||
        this.patch.bounds[2] !== span
      ) {
        this.patch = { bounds: [x, y, span, span], mannequin: true };
        canvas.width = canvas.height = span;
        canvas.dataset.patch = '';
        Object.assign(canvas.style, {
          left: `${(x / faceSize) * 100}%`,
          top: `${(y / faceSize) * 100}%`,
          width: `${(span / faceSize) * 100}%`,
          height: `${(span / faceSize) * 100}%`,
        });
      }
      this.source = source;
      canvas.avatarArtKey = '';
      canvas.avatarTextureRevision = (canvas.avatarTextureRevision ?? 0) + 1;
      const context = canvas.getContext('2d');
      context.clearRect(0, 0, span, span);
      paintMannequinFace(
        context,
        mannequinFaceFeatures(frameId, expression, source[5], age, shape),
        x,
        y,
      );
    }
    canvas.hidden = false;
  }

  image(fallback) {
    if (this.canvas.hidden || this.source[1] !== this.sprite.currentSrc) return fallback;
    this.texture ??= Object.assign(document.createElement('canvas'), {
      width: faceSize,
      height: faceSize,
    });
    const { texture, canvas } = this;
    if (texture.avatarTextureRevision === canvas.avatarTextureRevision) return texture;
    const ctx = texture.getContext('2d');
    ctx.clearRect(0, 0, faceSize, faceSize);
    ctx.drawImage(this.source[0], 0, 0);
    const [x, y, width, height] = this.patch.bounds;
    ctx.drawImage(canvas, x, y);
    // This region's identity stays valid only while every pixel outside the
    // face is unchanged, even if a consumer skipped intermediate revisions.
    const base = [this.source[0], this.source[1], this.source[2], this.patch];
    if (!this.textureBase?.every((value, i) => value === base[i])) {
      this.textureBase = base;
      texture.avatarTextureRegion =
        this.patch.bounds.every(Number.isInteger) &&
        x >= 0 &&
        y >= 0 &&
        x + width <= faceSize &&
        y + height <= faceSize
          ? { x, y, width, height }
          : null;
    }
    texture.avatarArtKey = canvas.avatarArtKey;
    texture.avatarTextureRevision = canvas.avatarTextureRevision;
    return texture;
  }

  dispose() {
    this.loadingKey = this.rigKey = undefined;
    this.rig = this.patch = this.source = this.paintedFace = null;
    this.canvas.hidden = true;
    this.canvas.width = this.canvas.height = 1;
    if (this.texture) this.texture.width = this.texture.height = 1;
    this.texture = this.textureBase = null;
  }
}

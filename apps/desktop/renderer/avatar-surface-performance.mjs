// SPDX-License-Identifier: GPL-3.0-only
import { prepareRegisteredCel, registeredCelClip } from './hanging-cels.mjs';
import { loadAvatarFaceRig, loadAvatarGestureFaces } from './avatar-face-rig.mjs';
import { artKeyFromUrl } from './avatar-colors.mjs';
import { mannequinAnchor } from '../avatar-mannequin-geometry.mjs';
import { isMannequinArt, mannequinFaceFeatures, paintMannequinFace } from './mannequin-face.mjs';
import {
  createScreenInteractionRenderer,
  getScreenInteraction,
  sampleScreenInteraction,
} from './screen-interaction-motion.mjs';

const hold = (value) => Math.max(0, Math.min(1, value));
const riseAndFall = (progress, start, rise, stay, fall) =>
  hold((progress - start) / rise) * (1 - hold((progress - stay) / fall));

export function mannequinSurfacePose(id, progress, channels = {}) {
  const wave = Math.sin(progress * Math.PI);
  const sway = Math.sin(progress * Math.PI * 4) * wave;
  const pose = {
    x: (channels.bodyX ?? 0) * 1.7,
    y: (channels.bodyY ?? 0) * 1.2,
    tilt: ((channels.lean ?? 0) * Math.PI) / 360,
    expression: 'attentive',
  };
  switch (id) {
    case 'edge-hang':
    case 'hang-catch':
      return {
        ...pose,
        y: -76 * (1 - hold(progress / 0.28)) ** 2 + 22 * sway,
        x: -17 * sway,
        expression: 'surprised',
      };
    case 'ledge-peek-below':
      return {
        ...pose,
        y: -62 * riseAndFall(progress, 0.1, 0.2, 0.64, 0.22),
        x: 17 * sway,
        expression: 'idle-look_up',
      };
    case 'hang-pullup':
      return {
        ...pose,
        y: -181 * riseAndFall(progress, 0.1, 0.28, 0.57, 0.32),
        tilt: 0.075 * wave,
        expression: 'focused',
      };
    case 'hang-wrist-scan':
      return {
        ...pose,
        x: -61 * riseAndFall(progress, 0.15, 0.2, 0.7, 0.2),
        tilt: -0.11 * wave,
        expression: 'idle-look_left',
      };
    case 'ledge-keytar':
      return {
        ...pose,
        x: 26 * sway,
        y: -16 * Math.abs(sway),
        tilt: 0.085 * sway,
        expression: 'happy',
      };
    default:
      return {
        ...pose,
        y: pose.y + 9 * wave,
        x: pose.x + 17 * sway,
        tilt: pose.tilt + 0.055 * sway,
      };
  }
}

function drawMannequinPerformance(canvas, image, entry, time, channels) {
  const size = 627;
  if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const progress = time / entry.clip.durationMs;
  const { x, y, tilt, expression } = mannequinSurfacePose(entry.id, progress, channels ?? {});
  const direction = entry.side === 'right' ? -1 : 1;
  const [anchorX, anchorY] = mannequinAnchor(entry.frameId);
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(0.5, 0.5);
  ctx.translate(anchorX + x * direction, anchorY + y);
  ctx.rotate(tilt * direction);
  ctx.translate(-anchorX, -anchorY);
  ctx.drawImage(image, 0, 0, 1254, 1254);
  const features = mannequinFaceFeatures(entry.frameId, expression);
  if (features && !features.layout[3]) paintMannequinFace(ctx, features);
  ctx.restore();
  return true;
}

export class AvatarSurfacePerformance {
  constructor(stage, { canPlay, onChange, shouldLoop = () => false }) {
    Object.assign(this, { stage, canPlay, onChange, shouldLoop });
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'avatar-surface-performance';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.hidden = true;
    stage.append(this.canvas);
  }

  get active() {
    return Boolean(this.run);
  }

  stop() {
    if (!this.run) return;
    cancelAnimationFrame(this.run.frame);
    this.run = null;
    this.canvas.hidden = true;
    delete this.stage.dataset.surfacePerformance;
    this.renderer?.clear();
    this.onChange();
  }

  dispose() {
    this.stop();
    this.renderer?.dispose();
    this.renderer = null;
    this.canvas.remove();
  }

  async play(action, image, frameId, side) {
    const options = { frameId, side };
    const entry = getScreenInteraction(action, options);
    if (!entry || !this.canPlay()) return false;
    this.stop();
    const run = (this.run = {});
    const key = artKeyFromUrl(image.currentSrc || image.src);
    const mannequin = isMannequinArt(image.currentSrc || image.src);
    try {
      this.onChange();
      const [ready, faceRig, gestures] = mannequin
        ? [true, null, null]
        : await Promise.all([
            prepareRegisteredCel(action, key),
            loadAvatarFaceRig(key).catch(() => null),
            registeredCelClip(action) ? loadAvatarGestureFaces(key).catch(() => null) : null,
          ]);
      if (!ready || this.run !== run || !this.canPlay()) {
        if (this.run === run) this.stop();
        return false;
      }
      if (this.renderer && this.rendererKey !== key) {
        this.renderer.dispose();
        this.renderer = null;
      }
      this.rendererKey = key;
      this.gestureFaces = gestures;
      if (!mannequin)
        this.renderer ??= createScreenInteractionRenderer(this.canvas, {
          faceRig,
          drawGestureFace: (...args) => this.gestureFaces?.(...args),
        });
      const started = performance.now();
      let exposure = -1;
      let cycle = 0;
      const tick = (now) => {
        if (this.run !== run) return;
        const elapsed = Math.max(0, now - started);
        const nextCycle = Math.floor(elapsed / entry.clip.durationMs);
        if (!this.canPlay() || (nextCycle !== cycle && !this.shouldLoop())) {
          this.stop();
          return;
        }
        cycle = nextCycle;
        const current = Math.floor(elapsed / (1000 / 24));
        if (current !== exposure) {
          exposure = current;
          try {
            const time = elapsed % entry.clip.durationMs;
            const channels = sampleScreenInteraction(action, time, options);
            let drawn;
            if (mannequin)
              drawn = drawMannequinPerformance(this.canvas, image, entry, time, channels);
            else {
              this.renderer.setAction(action, time, options);
              drawn = this.renderer.draw(image, channels, { bounds: entry.bounds });
            }
            if (drawn) {
              this.canvas.avatarTextureRevision = (this.canvas.avatarTextureRevision ?? 0) + 1;
              this.canvas.hidden = false;
              this.stage.dataset.surfacePerformance = action;
            }
          } catch {
            this.stop();
            return;
          }
        }
        run.frame = requestAnimationFrame(tick);
      };
      tick(started);
      return this.run === run && !this.canvas.hidden;
    } catch {
      if (this.run === run) this.stop();
      return false;
    }
  }
}

// SPDX-License-Identifier: GPL-3.0-only
import { letterSeason } from './season.mjs';
import { hatSocket, loadSantaHat, paintSanta } from './santa-skin.mjs';

// Each renderer owns one decoded accessory. Closing the letter does not affect it.
let enabled = false,
  image,
  loading,
  timer;
const listeners = new Set();
export const santaHat = () => image;
export function watchSantaHat(refresh) {
  listeners.add(refresh);
  return () => listeners.delete(refresh);
}
function publish(value) {
  if (value === image) return;
  image = value;
  for (const refresh of listeners) refresh();
}
function refreshSeason() {
  clearTimeout(timer);
  const now = new Date();
  const { active, next } = letterSeason(now);
  if (enabled && next) timer = setTimeout(refreshSeason, Math.min(next - now, 3600000));
  if (!enabled || !active) return publish(undefined);
  if (image || loading) return;
  loading = loadSantaHat()
    .then((hat) => {
      if (enabled && letterSeason().active) publish(hat);
    })
    .catch(() => {
      // Missing optional artwork must not block startup or the base sprite.
    })
    .finally(() => {
      loading = null;
    });
}
export function configureSantaHat(show) {
  if (enabled === show) return;
  enabled = show;
  if (enabled) {
    window.addEventListener('focus', refreshSeason);
    document.addEventListener('visibilitychange', refreshSeason);
  } else {
    window.removeEventListener('focus', refreshSeason);
    document.removeEventListener('visibilitychange', refreshSeason);
  }
  refreshSeason();
}

export function drawSantaHat(ctx, id, size, project, grip) {
  return image && paintSanta(ctx, image, id, size, project, grip);
}

// Keep the original sprite, mouth patches and hit masks independent of the decoration.
export function santaPoster(sprite, frame, size = 627) {
  let canvas;
  return () => {
    const id = image && frame();
    if (!id || !hatSocket(id)) {
      canvas?.remove();
      canvas = null;
      return;
    }
    if (canvas?.dataset.frame === id) return;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'avatar-santa';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.width = canvas.height = size;
      sprite.parentElement.append(canvas);
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    drawSantaHat(ctx, id, size);
    canvas.dataset.frame = id;
  };
}

// WebGL, camera and teleport consume a single texture. Cache only the last
// composite per consumer, keyed by the same revision as the live mouth layer.
export class SantaTexture {
  compose(source, id, project, grip) {
    if (!image || !source || !id || !hatSocket(id)) return source;
    const size = source.naturalWidth ?? source.width;
    if (!size) return source;
    const key = [source, source.currentSrc, source.avatarTextureRevision, id, size, image];
    if (this.key?.every((item, index) => item === key[index])) return this.canvas;
    const canvas = (this.canvas ??= document.createElement('canvas'));
    if (canvas.width !== size || canvas.height !== size) canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(source, 0, 0, size, size);
    drawSantaHat(ctx, id, size, project, grip);
    // A stationary accessory preserves the face region. A warped pose may
    // move the hat outside it, so it always needs the complete texture.
    const region = !project && !grip && source.avatarTextureRegion;
    if (this.region !== region || this.key?.[3] !== id || this.key?.[5] !== image) {
      this.region = region;
      canvas.avatarTextureRegion = region ? { ...region } : null;
    }
    canvas.avatarArtKey = source.avatarArtKey;
    canvas.avatarTextureRevision = (canvas.avatarTextureRevision ?? 0) + 1;
    this.key = key;
    return canvas;
  }
}

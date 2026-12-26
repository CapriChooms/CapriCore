// SPDX-License-Identifier: GPL-3.0-only
import { teleportTravelTime } from './teleport-effects.mjs';

export const johnnyAssemblyStart = 0.54;
const departureEnd = 0.43;
const textureSize = 384;
const colors = ['#52e1f6', '#71b6fc', '#d5fcff', '#ffc477'];
const unit = (value) => Math.max(0, Math.min(1, value));
const ease = (value) => value * value * (3 - 2 * value);

export function johnnyTeleportSprite(url) {
  return typeof url === 'string' && url.startsWith('capri://desktop/characters/johnny/');
}

export function validTeleportFrame(value) {
  return typeof value === 'string' && value.length <= 800_000 && /^[\w+/]+={0,2}$/.test(value);
}

export async function loadTeleportFrame(frame) {
  if (!validTeleportFrame(frame)) return null;
  try {
    const bytes = Uint8Array.from(atob(frame), (letter) => letter.charCodeAt(0));
    return await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  } catch {
    return null;
  }
}

function textureFrom(image) {
  const texture = document.createElement('canvas');
  texture.width = texture.height = textureSize;
  const ink = texture.getContext('2d', { willReadFrequently: true });
  ink.drawImage(image, 0, 0, textureSize, textureSize);
  return { texture, pixels: ink.getImageData(0, 0, textureSize, textureSize).data };
}

function bandsFrom(pixels, seed) {
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const bands = [];
  for (let x = 0; x < textureSize;) {
    const width = Math.min(textureSize - x, 2 + Math.floor(random() * 4));
    let top = textureSize,
      bottom = -1;
    for (let y = 0; y < textureSize; y++) {
      for (let column = x; column < x + width; column++) {
        if (pixels[(y * textureSize + column) * 4 + 3] < 27) continue;
        top = Math.min(top, y);
        bottom = y;
        break;
      }
    }
    if (bottom >= top) {
      bands.push({
        x,
        width,
        top,
        height: bottom - top + 1,
        shift: (random() < 0.5 ? -1 : 1) * (0.08 + random() * 0.43),
        drift: (random() - 0.5) * 0.15,
        delay: random() * 0.34,
        color: colors[Math.floor(random() * colors.length)],
        streak: random(),
      });
    }
    x += width;
  }
  return bands;
}

export function prepareJohnnyTeleport({ seed, effects }, image) {
  const { texture, pixels } = textureFrom(image);
  return {
    texture,
    bands: bandsFrom(pixels, seed),
    travelMs: teleportTravelTime(effects),
    reducedFlash: effects?.teleportReducedFlash === true,
  };
}

export function johnnyTeleportStage({ travelMs }, ms) {
  const progress = unit(ms / travelMs);
  if (progress < departureEnd) return { arrival: false, split: ease(progress / departureEnd) };
  if (progress < johnnyAssemblyStart) return null;
  return {
    arrival: true,
    split: 1 - ease((progress - johnnyAssemblyStart) / (1 - johnnyAssemblyStart)),
  };
}

export function johnnyTeleportViewport({ x, y, scale, clip }, anchor, bounds) {
  const left = x - scale * anchor.x;
  const top = y - scale * anchor.y;
  const minX = Math.max(0, Math.floor(left - scale * 0.2), clip?.x ?? 0);
  const minY = Math.max(0, Math.floor(top - scale * 0.75), clip?.y ?? 0);
  const maxX = Math.min(
    bounds.width,
    Math.ceil(left + scale * 1.2),
    clip ? clip.x + clip.width : bounds.width,
  );
  const maxY = Math.min(
    bounds.height,
    Math.ceil(top + scale * 1.75),
    clip ? clip.y + clip.height : bounds.height,
  );
  if (maxX <= minX || maxY <= minY) return { x: 0, y: 0, width: 1, height: 1 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function drawJohnnyTeleport(context, motion, point, anchor, stage) {
  const left = point.x - point.scale * anchor.x;
  const top = point.y - point.scale * anchor.y;
  const { split } = stage;
  if (split === 0) {
    context.drawImage(motion.texture, left, top, point.scale, point.scale);
    return;
  }
  const scale = point.scale / textureSize;
  const energy = motion.reducedFlash ? 0.48 : 1;
  context.save();
  for (const band of motion.bands) {
    const moved = unit((split - band.delay * 0.56) / (1 - band.delay * 0.56));
    const alpha = 1 - ease(unit((split - 0.42 - band.delay) / (0.58 - band.delay)));
    if (alpha <= 0) continue;
    const x = left + band.x * scale + band.drift * point.scale * moved;
    const y = top + band.top * scale + band.shift * point.scale * moved;
    const width = band.width * scale;
    const height = band.height * scale;
    const intensity = Math.sin(Math.PI * moved) * alpha * energy;
    context.globalAlpha = alpha;
    context.drawImage(
      motion.texture,
      band.x,
      band.top,
      band.width,
      band.height,
      x,
      y,
      width,
      height,
    );
    if (intensity < 0.025) continue;
    const streak = point.scale * moved * (0.08 + band.streak * 0.32);
    const edge = band.shift > 0 ? y : y + height;
    context.fillStyle = band.color;
    context.globalAlpha = intensity * 0.29;
    context.fillRect(x, band.shift > 0 ? edge - streak : edge, width + 0.35, streak);
    context.globalAlpha = intensity * 0.62;
    context.fillRect(
      x - width * 0.6,
      edge,
      Math.max(0.55, width * 0.32),
      Math.max(1, streak * 0.54),
    );
    const spacing = 2.4 + 2 * band.streak;
    context.globalAlpha = intensity * 0.55;
    for (let offset = 0; offset < streak * 0.78; offset += spacing) {
      const scanY = edge + (band.shift > 0 ? -offset : offset);
      context.fillRect(x + width * 0.35, scanY, Math.max(0.65, width * 0.56), 0.85);
    }
  }
  context.restore();
}

const posePoint = { x: 0, y: 0, scale: textureSize };
const poseAnchor = { x: 0, y: 0 };

/** Reuse the travel dissolve in place, with a different frame at each end. */
export class JohnnyPoseTeleport {
  constructor(mesh, part) {
    this.mesh = mesh;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'character-pose-teleport';
    if (part) this.canvas.classList.add(part);
    this.canvas.width = this.canvas.height = textureSize;
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.hidden = true;
    this.context = this.canvas.getContext('2d');
    mesh.after(this.canvas);
  }

  start(departure, arrival, canRender) {
    if (!this.context || !departure.bands.length || !arrival.bands.length) return;
    this.stop();
    this.run = { departure, arrival, canRender, started: performance.now() };
    this.mesh.style.opacity = '0';
    this.draw(this.run.started);
  }

  startArrival(arrival, canRender, onComplete) {
    if (!this.context || !arrival.bands.length) return;
    this.stop();
    this.run = {
      arrival,
      canRender,
      onComplete,
      started: performance.now(),
      startAt: arrival.travelMs * johnnyAssemblyStart,
    };
    this.draw(this.run.started);
  }

  draw = (now) => {
    this.frame = null;
    this.paint(now);
    if (this.run) this.frame = requestAnimationFrame(this.draw);
  };

  paint(now) {
    const run = this.run;
    if (!run) return;
    const elapsed = Math.max(0, now - run.started) + (run.startAt ?? 0);
    const timeline = run.departure ?? run.arrival;
    if (!run.canRender() || elapsed >= timeline.travelMs) {
      this.stop();
      if (elapsed >= timeline.travelMs) run.onComplete?.();
      return;
    }
    const exposure = Math.floor(((elapsed + 1) * 60) / 1000);
    if (run.exposure !== exposure) {
      run.exposure = exposure;
      const stage = johnnyTeleportStage(timeline, elapsed);
      this.canvas.hidden = !stage;
      if (stage) {
        this.canvas.dataset.stage = stage.arrival ? 'arrive' : 'depart';
        this.context.clearRect(0, 0, textureSize, textureSize);
        drawJohnnyTeleport(
          this.context,
          stage.arrival ? run.arrival : run.departure,
          posePoint,
          poseAnchor,
          stage,
        );
      }
    }
  }

  stop() {
    if (!this.run) return;
    cancelAnimationFrame(this.frame);
    if (this.run.departure) this.mesh.style.opacity = '';
    this.run = null;
    this.frame = null;
    this.canvas.hidden = true;
    delete this.canvas.dataset.stage;
  }

  dispose() {
    this.stop();
    this.canvas.remove();
  }
}

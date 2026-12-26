// SPDX-License-Identifier: GPL-3.0-only
// A foreground identity cannot detect layout changes within the same window.
// Compare just the selected targets in the model's pixel grid. Never hold the
// original screen buffer past observation, even via a Buffer.subarray().
const geometry = ['x', 'y', 'width', 'height'];

function validPixels(pixels, width, height) {
  return pixels instanceof Uint8Array && pixels.byteLength === 4 * width * height;
}

function sample(pixels, width, height, bounds, point) {
  const x = Math.floor(((point.x - bounds.x) * width) / bounds.width);
  const y = Math.floor(((point.y - bounds.y) * height) / bounds.height);
  if (!(x >= 0 && x < width && y >= 0 && y < height)) return null;
  const left = Math.max(0, x - 40),
    top = Math.max(0, y - 20);
  const right = Math.min(width, x + 40),
    bottom = Math.min(height, y + 20);
  const rowSize = (right - left) * 4;
  const patch = new Uint8Array(rowSize * (bottom - top));
  for (let row = top; row < bottom; row++) {
    const start = (row * width + left) * 4;
    patch.set(pixels.subarray(start, start + rowSize), (row - top) * rowSize);
  }
  return { x, y, left, top, right, bottom, patch };
}

function unchanged(pixels, width, sample) {
  if (!sample) return false;
  const { x, y, left, top, right, bottom, patch } = sample;
  // Ignore tiny variations and a blinking caret. Also check the central
  // 16x16 so that replacing a small icon cannot hide in a large blank area.
  const area = (right - left) * (bottom - top);
  const centerArea =
    (Math.min(right, x + 8) - Math.max(left, x - 8)) *
    (Math.min(bottom, y + 8) - Math.max(top, y - 8));
  let changed = 0,
    central = 0,
    offset = 0;
  for (let row = top; row < bottom; row++) {
    let at = (row * width + left) * 4;
    for (let col = left; col < right; col++, at += 4, offset += 4) {
      const difference =
        Math.abs(pixels[at] - patch[offset]) +
        Math.abs(pixels[at + 1] - patch[offset + 1]) +
        Math.abs(pixels[at + 2] - patch[offset + 2]);
      if (difference < 72) continue;
      if (++changed > area * 0.02) return false;
      if (
        col >= x - 8 &&
        col < x + 8 &&
        row >= y - 8 &&
        row < y + 8 &&
        ++central > centerArea * 0.1
      )
        return false;
    }
  }
  return true;
}

export function visualGuard(frame, targets, decodeFrame) {
  const visual = [...targets.values()].filter((point) => point.source === 'vision');
  if (!visual.length || !frame) return null;
  const { width, height } = frame;
  const bounds = { ...frame.bounds };
  if (
    !geometry.every((key) => Number.isSafeInteger(bounds[key])) ||
    bounds.width <= 0 ||
    bounds.height <= 0 ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > 1280 ||
    height > 720
  )
    return null;
  const samples = new Map();
  try {
    const pixels = decodeFrame(frame.png);
    if (!validPixels(pixels, width, height)) return null;
    for (const point of visual) samples.set(point, sample(pixels, width, height, bounds, point));
  } catch {
    // Keep accessible controls usable if an image could not be decoded.
    return null;
  }
  return (fresh, points) =>
    fresh?.width === width &&
    fresh.height === height &&
    geometry.every((key) => fresh.bounds?.[key] === bounds[key]) &&
    validPixels(fresh.bgra, width, height) &&
    points.every((point) => unchanged(fresh.bgra, width, samples.get(point)));
}

// SPDX-License-Identifier: GPL-3.0-only
// Sample only the foreground interior. A taskbar, the control border or a
// second window around it must not make an unpainted client look ready.
export function sampleClient(frame, window, decode) {
  const { bounds, width, height } = frame;
  if (!bounds || !bounds.width || !bounds.height) return null;
  const region = window.width > 0 && window.height > 0 ? window : bounds;
  const left = Math.max(bounds.x, region.x);
  const top = Math.max(bounds.y, region.y);
  const w = Math.min(bounds.x + bounds.width, region.x + region.width) - left;
  const h = Math.min(bounds.y + bounds.height, region.y + region.height) - top;
  if (!(w >= 64 && h >= 64)) return null;
  const pixels = frame.bgra ?? decode(frame.png);
  if (pixels?.length !== width * height * 4) return null;
  const samples = new Uint8Array(32 * 18 * 3);
  let at = 0;
  for (let row = 0; row < 18; row++) {
    const y = Math.floor(((top - bounds.y + (h * (row + 2)) / 21) * height) / bounds.height);
    for (let col = 0; col < 32; col++) {
      const x = Math.floor(((left - bounds.x + (w * (col + 2)) / 35) * width) / bounds.width);
      const index = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) samples[at++] = pixels[index + channel];
    }
  }
  return samples;
}

export function clientRepainted(previous, current) {
  if (!previous || !current) return false;
  let changed = 0;
  for (let i = 0; i < previous.length; i += 3) {
    const difference =
      Math.abs(previous[i] - current[i]) +
      Math.abs(previous[i + 1] - current[i + 1]) +
      Math.abs(previous[i + 2] - current[i + 2]);
    if (difference > 90) changed++;
  }
  return changed > (previous.length / 3) * 0.3;
}

// For a spoken lookup present just the visible part of the foreground
// window, at the original capture resolution where possible. Map detections
// back once so the input guard can compare them on the original display.
export function focusWindowFrame(input, nativeImage) {
  const { bounds, native, width, height, ocrPng, ocrWidth, ocrHeight } = input;
  if (
    !bounds ||
    !native ||
    ![bounds, native].every(
      (rect) =>
        Number.isFinite(rect.x) && Number.isFinite(rect.y) && rect.width > 0 && rect.height > 0,
    )
  )
    return;
  const original = ocrPng && ocrWidth && ocrHeight;
  const sourceWidth = original ? ocrWidth : width;
  const sourceHeight = original ? ocrHeight : height;
  const sx = sourceWidth / bounds.width,
    sy = sourceHeight / bounds.height;
  const x = Math.max(0, Math.ceil((native.x - bounds.x) * sx));
  const y = Math.max(0, Math.ceil((native.y - bounds.y) * sy));
  const right = Math.min(sourceWidth, Math.floor((native.x + native.width - bounds.x) * sx));
  const bottom = Math.min(sourceHeight, Math.floor((native.y + native.height - bounds.y) * sy));
  const box = { x, y, width: right - x, height: bottom - y };
  if (box.width <= 0 || box.height <= 0) throw Error('Foreground window outside capture');
  if (box.width === sourceWidth && box.height === sourceHeight) return;
  const image = nativeImage.createFromBuffer(original ? ocrPng : input.png);
  const size = image.getSize();
  if (size.width !== sourceWidth || size.height !== sourceHeight)
    throw Error('Invalid capture size');
  const crop = image.crop(box);
  const scale = Math.min(1, 1280 / box.width, 720 / box.height);
  const scaled =
    scale === 1
      ? crop
      : crop.resize({
          width: Math.max(1, Math.floor(box.width * scale)),
          height: Math.max(1, Math.floor(box.height * scale)),
          quality: 'best',
        });
  const frame = {
    ...input,
    ...scaled.getSize(),
    png: scaled.toPNG(),
    ocrPng: scale === 1 ? undefined : crop.toPNG(),
    ocrWidth: box.width,
    ocrHeight: box.height,
    bounds: {
      x: bounds.x + x / sx,
      y: bounds.y + y / sy,
      width: box.width / sx,
      height: box.height / sy,
    },
  };
  return {
    frame,
    project(scene) {
      if (!scene?.targets?.length) return scene;
      const targets = scene.targets.map((point) => {
        if (!(point.x >= 0 && point.x < frame.width && point.y >= 0 && point.y < frame.height))
          throw Error('Point outside foreground image');
        return {
          ...point,
          x: Math.floor(((x + ((point.x + 0.5) * box.width) / frame.width) * width) / sourceWidth),
          y: Math.floor(
            ((y + ((point.y + 0.5) * box.height) / frame.height) * height) / sourceHeight,
          ),
        };
      });
      return { ...scene, targets };
    },
  };
}

// Keep the initial PNG and the input check on the same display and pixel grid.
// The check does not need another PNG encoding, OCR pass or model request.
export function computerFrames(screenFrames, nativeImage, getOverlay) {
  return {
    focusFrame: (input) => focusWindowFrame(input, nativeImage),
    decodeFrame: (png) => nativeImage.createFromBuffer(png).toBitmap(),
    capture: async ({
      signal,
      displayWindow,
      steamGame,
      cyberpunkLauncher,
      highResolution = Boolean(steamGame || cyberpunkLauncher),
      verifyVisual = false,
      suspendOverlay = false,
    }) => {
      const overlay = getOverlay();
      const screen = await screenFrames.frame({
        signal,
        displayWindow,
        limit: highResolution ? { width: 3840, height: 2160 } : { width: 1280, height: 720 },
        format: verifyVisual ? 'bgra' : 'png',
        ...(overlay && {
          aroundCapture: (take) => overlay.captureWithoutOverlay(take, { suspend: suspendOverlay }),
        }),
      });
      const scale = Math.min(1, 1280 / screen.width, 720 / screen.height);
      if (scale === 1) return screen;
      const bitmap = verifyVisual
        ? nativeImage.createFromBitmap(screen.bgra, {
            width: screen.width,
            height: screen.height,
            scaleFactor: 1,
          })
        : nativeImage.createFromBuffer(screen.png);
      const scaled = bitmap.resize({
        width: Math.max(1, Math.floor(screen.width * scale)),
        height: Math.max(1, Math.floor(screen.height * scale)),
        quality: 'best',
      });
      if (verifyVisual)
        return { bounds: screen.bounds, ...scaled.getSize(), bgra: scaled.toBitmap() };
      return {
        bounds: screen.bounds,
        png: scaled.toPNG(),
        ...scaled.getSize(),
        ocrPng: screen.png,
        ocrWidth: screen.width,
        ocrHeight: screen.height,
      };
    },
  };
}

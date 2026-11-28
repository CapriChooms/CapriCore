// SPDX-License-Identifier: GPL-3.0-only
import { artKeyColors, recolorSprite } from './avatar-colors.mjs';
let canvas, context;

self.addEventListener('message', ({ data: { frame, key, size } }) => {
  try {
    if (!canvas || canvas.width !== size) {
      canvas = new OffscreenCanvas(size, size);
      context = canvas.getContext('2d', { willReadFrequently: true });
    }
    context.clearRect(0, 0, size, size);
    context.drawImage(frame, 0, 0, size, size);
    const pixels = context.getImageData(0, 0, size, size);
    recolorSprite(pixels.data, size, size, artKeyColors(key));
    context.putImageData(pixels, 0, 0);
    const output = canvas.transferToImageBitmap();
    self.postMessage(output, [output]);
  } catch {
    self.postMessage(null);
  } finally {
    frame.close();
  }
});

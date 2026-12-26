// SPDX-License-Identifier: GPL-3.0-only
// Keep Electron from switching to click-through in the middle of a captured
// Chromium gesture. The renderer owns rotation, including double-click timing.
export class MeshOrbitCapture {
  until = 0;

  mouse(input, canStart) {
    if (input.type === 'mouseUp' && input.button === 'right') this.until = 0;
    else if (input.type === 'mouseDown' && input.button === 'right')
      this.until = canStart(input) ? Date.now() + 30_000 : 0;
    else if (this.active && input.type === 'mouseMove' && Array.isArray(input.modifiers))
      this.until = input.modifiers.some((modifier) => modifier.toLowerCase() === 'rightbuttondown')
        ? Date.now() + 30_000
        : 0;
  }

  get active() {
    return this.until > Date.now();
  }
}

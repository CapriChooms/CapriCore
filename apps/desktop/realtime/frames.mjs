// SPDX-License-Identifier: GPL-3.0-only
// WindowClient uses PrintWindow on the selected HWND and PID. Avoid a desktop
// region fallback: a different app could obscure the original at any point.
export function captureWindow(
  worker,
  view,
  signal,
  { format = 'bgra', width = 640, height = 360 } = {},
) {
  const d = view.displayBounds;
  if (
    !d ||
    view.sensitive ||
    /^(?:discord(?:ptb|canary)?|1password|keepass(?:xc)?|bitwarden)\.exe$/iu.test(view.executable)
  )
    return Promise.resolve(null);
  const x = Math.max(view.x, d.x),
    y = Math.max(view.y, d.y);
  const region = {
    x,
    y,
    width: Math.min(view.x + view.width, d.x + d.width) - x,
    height: Math.min(view.y + view.height, d.y + d.height) - y,
  };
  if (region.width < 32 || region.height < 32) return Promise.resolve(null);
  return worker.frame({
    region,
    windowClient: { hwnd: view.windowId, processId: view.processId },
    limit: { width, height },
    format,
    signal,
  });
}

// Compare the same textured points in both directions. Repaints, pointer blinks
// and an unrelated page change alone are not evidence of a scroll.
export function scrollMotion(before, after, amount) {
  if (
    !before?.bgra ||
    !after?.bgra ||
    !amount ||
    before.width !== after.width ||
    before.height !== after.height ||
    ['x', 'y', 'width', 'height'].some((k) => before.bounds[k] !== after.bounds[k])
  )
    return false;
  const { width: w, height: h } = before;
  const stride = w * 4;
  const luma = (pixels, i) => (pixels[i] + 2 * pixels[i + 1] + pixels[i + 2]) >> 2;
  const points = [];
  for (let y = Math.ceil(h * 0.17); y < h * 0.95; y += Math.max(1, Math.floor(h / 105))) {
    for (let x = 3; x < w - 3; x += Math.max(2, Math.floor(w / 54))) {
      const i = y * stride + x * 4;
      const v = luma(before.bgra, i);
      if (Math.abs(v - luma(after.bgra, i)) < 14) continue;
      if (Math.abs(v - luma(before.bgra, i + 4)) + Math.abs(v - luma(before.bgra, i - stride)) < 16)
        continue;
      points.push([i, v]);
    }
  }
  if (points.length < 20) return false;
  let best = 0,
    opposite = 0;
  for (let dy = 1; dy <= Math.floor(h * 0.72); dy++) {
    for (const direction of [1, -1]) {
      const delta = stride * dy * direction;
      let hits = 0,
        valid = 0;
      for (const [i, v] of points) {
        if (i + delta < 0 || i + delta >= after.bgra.length) continue;
        valid++;
        hits += Math.abs(v - luma(after.bgra, i + delta)) < 14 ? 1 : 0;
      }
      if (valid < Math.max(16, points.length * 0.38)) continue;
      const score = hits / valid;
      if (direction === Math.sign(amount)) best = Math.max(best, score);
      else opposite = Math.max(opposite, score);
    }
  }
  return best >= 0.5 && best > opposite + 0.075;
}

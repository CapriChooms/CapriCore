// SPDX-License-Identifier: GPL-3.0-only
import { createRequire } from 'node:module';

let api;
function loadApi() {
  const koffi = createRequire(import.meta.url)('koffi');
  const user = koffi.load('user32.dll');
  const gdi = koffi.load('gdi32.dll');
  return {
    create: user.func(
      'void * __stdcall CreateWindowExW(uint32_t, str16, str16, uint32_t, int, int, int, int, void *, void *, void *, void *)',
    ),
    destroy: user.func('int __stdcall DestroyWindow(void *)'),
    show: user.func('int __stdcall SetWindowPos(void *, intptr_t, int, int, int, int, uint32_t)'),
    paint: user.func(
      'int __stdcall UpdateLayeredWindow(void *, void *, void *, void *, void *, void *, uint32_t, void *, uint32_t)',
    ),
    dc: gdi.func('void * __stdcall CreateCompatibleDC(void *)'),
    bitmap: gdi.func('void * __stdcall CreateBitmap(int, int, uint32_t, uint32_t, void *)'),
    select: gdi.func('void * __stdcall SelectObject(void *, void *)'),
    deleteObject: gdi.func('int __stdcall DeleteObject(void *)'),
    deleteDC: gdi.func('int __stdcall DeleteDC(void *)'),
  };
}

// A single, click-through Chromium frame for the native origin change.
// This temporary layered window has no renderer, input handling or disk cache.
export function holdFrame(frame, point, opacity, topmost) {
  api ??= loadApi();
  const scaleFactor = Math.max(...frame.getScaleFactors());
  const size = frame.getSize();
  const width = Math.round(size.width * scaleFactor);
  const height = Math.round(size.height * scaleFactor);
  if (!(width > 0 && height > 0 && width * height <= 33554432)) return;
  const pixels = frame.toBitmap({ scaleFactor });
  if (pixels.length !== width * height * 4) return;
  const dc = api.dc(null);
  if (!dc) return;
  let bitmap, original, handle;
  try {
    bitmap = api.bitmap(width, height, 1, 32, pixels);
    if (!bitmap) return;
    original = api.select(dc, bitmap);
    if (!original) return;
    // WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT
    const style = 0x080800a0;
    handle = api.create(
      style,
      'STATIC',
      '',
      0x80000000,
      point.x,
      point.y,
      width,
      height,
      null,
      null,
      null,
      null,
    );
    if (!handle) return;
    const blend = Buffer.from([0, 0, Math.round(255 * opacity), 1]);
    if (
      !api.paint(
        handle,
        null,
        new Int32Array([point.x, point.y]),
        new Int32Array([width, height]),
        dc,
        new Int32Array(2),
        0,
        blend,
        2,
      )
    )
      return;
    // SWP_SHOWWINDOW | SWP_NOACTIVATE, using the same topmost band as the app.
    if (!api.show(handle, topmost ? -1 : 0, point.x, point.y, width, height, 0x50)) return;
    const held = handle;
    handle = null;
    return () => api.destroy(held);
  } finally {
    if (handle) api.destroy(handle);
    if (original) api.select(dc, original);
    if (bitmap) api.deleteObject(bitmap);
    api.deleteDC(dc);
  }
}

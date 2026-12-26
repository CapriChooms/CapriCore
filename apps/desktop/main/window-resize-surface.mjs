// SPDX-License-Identifier: GPL-3.0-only
import { holdFrame } from './hold-frame.mjs';

const sameBounds = (a, b) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

const nextFrame = 'new Promise(resolve => requestAnimationFrame(() => resolve(true)))';

async function bounded(promise) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(resolve, 180);
        timer.unref();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Only grow the host along the axes that can move during this gesture.
function envelope(start, { edge, workArea }) {
  const x = edge.includes('w') ? Math.min(start.x, workArea.x) : start.x;
  const y = edge.includes('n') ? Math.min(start.y, workArea.y) : start.y;
  const right = start.x + start.width;
  const bottom = start.y + start.height;
  return {
    x,
    y,
    width: (edge.includes('e') ? Math.max(right, workArea.x + workArea.width) : right) - x,
    height: (edge.includes('s') ? Math.max(bottom, workArea.y + workArea.height) : bottom) - y,
  };
}

/** The live view moves and reflows in a single compositor update. Moving a
 * transparent HWND on every sample instead exposes old frames at new origins. */
export class WindowResizeSurface {
  constructor(window, view, screen) {
    this.window = window;
    this.view = view;
    this.screen = screen;
    const fit = () => {
      if (!this.active) this.fit(this.bounds);
    };
    fit();
    window.on('resize', fit);
    window.on('closed', () => this.cancel());
  }

  get active() {
    return Boolean(this.gesture || this.placing);
  }

  get bounds() {
    if (this.gesture) return this.gesture.current;
    const native = this.window.getContentBounds();
    // An outward-rounded host can have one extra DIP at 125/150% DPI.
    return this.applied && sameBounds(native, this.applied.native) ? this.applied.visible : native;
  }

  place(target, visible = target) {
    this.placing = true;
    try {
      if (!sameBounds(this.window.getContentBounds(), target))
        this.window.setContentBounds(target, false);
      const native = this.window.getContentBounds();
      this.applied = { native, visible: this.fit(visible, native) };
      return this.applied.visible;
    } finally {
      this.placing = false;
    }
  }

  fit(visible, host = visible) {
    // Windows may relocate or shrink the native host during a display change.
    // A view positioned at the old desktop coordinates can then be wholly clipped.
    const width = Math.min(visible.width, host.width);
    const height = Math.min(visible.height, host.height);
    const rect = {
      x: Math.max(0, Math.min(visible.x - host.x, host.width - width)),
      y: Math.max(0, Math.min(visible.y - host.y, host.height - height)),
      width,
      height,
    };
    if (!this.viewport || !sameBounds(this.viewport, rect)) {
      this.view.setBounds(rect);
      this.viewport = rect;
    }
    return { x: host.x + rect.x, y: host.y + rect.y, width, height };
  }

  resize(target, start, resize) {
    let drag = this.gesture;
    if (!drag) {
      drag = this.gesture = { start, current: start, target };
      if (resize && (resize.edge.includes('w') || resize.edge.includes('n'))) {
        drag.host = envelope(start, resize);
        drag.ready = this.rebase(drag, drag.host, start).then(() => {
          if (drag !== this.gesture) return;
          drag.ready = undefined;
          this.present(drag);
        });
        return;
      }
    }
    drag.target = target;
    if (!drag.ready) this.present(drag);
  }

  present(drag) {
    drag.current = drag.host
      ? this.fit(drag.target, this.window.getContentBounds())
      : this.place(drag.target);
  }

  // At the two origin changes keep the last *application* frame in place.
  // The temporary layer needs no renderer, desktop capture, IPC or files.
  async rebase(drag, host, visible) {
    const win = this.window;
    const contents = this.view.webContents;
    const current = () => this.gesture === drag && !win.isDestroyed();
    const move = () => {
      drag.current = this.place(host, visible);
    };
    const previous = win.getContentBounds();
    if (previous.x === host.x && previous.y === host.y) return move();
    try {
      const frame = await bounded(contents.capturePage());
      if (!current()) return;
      if (!frame || frame.isEmpty()) return move();
      const opacity = win.getOpacity();
      const point = this.screen.dipToScreenPoint({ x: drag.current.x, y: drag.current.y });
      drag.release = holdFrame(frame, point, opacity, win.isAlwaysOnTop());
      if (!drag.release) return move();
      // On a transparent Windows host even restoring opacity to 1 can leave
      // Chromium unable to present layered frames. Clip to the transparent
      // corner while the held frame covers the move, keeping capture alive.
      win.setShape([{ x: 0, y: 0, width: 1, height: 1 }]);
      drag.clipped = true;
      move();
      await bounded(contents.executeJavaScript(nextFrame).then(() => contents.capturePage()));
      if (!current()) return;
      this.unclip(drag);
      await bounded(contents.executeJavaScript(nextFrame));
    } catch {
      // Renderer recovery or an unavailable snapshot must not block resizing.
      if (current()) move();
    } finally {
      this.reveal(drag);
    }
  }

  unclip(drag) {
    if (!drag.clipped) return;
    if (!this.window.isDestroyed()) this.window.setShape([]);
    drag.clipped = false;
  }

  reveal(drag) {
    try {
      this.unclip(drag);
    } finally {
      drag.release?.();
      drag.release = undefined;
    }
  }

  async finish() {
    const drag = this.gesture;
    if (!drag) return false;
    if (drag.ready) await drag.ready;
    if (this.gesture !== drag) return false;
    if (drag.host) await this.rebase(drag, drag.target, drag.target);
    if (this.gesture !== drag) return false;
    this.gesture = undefined;
    return true;
  }

  cancel() {
    const drag = this.gesture;
    if (!drag) return;
    this.gesture = undefined;
    try {
      if (!this.window.isDestroyed()) this.place(drag.start);
    } finally {
      this.reveal(drag);
    }
  }
}

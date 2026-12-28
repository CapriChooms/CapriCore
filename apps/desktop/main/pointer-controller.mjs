// SPDX-License-Identifier: GPL-3.0-only
import { pointInRect, resizeWindowBounds, spriteDragHit, spritePressKind } from '../geometry.mjs';
import { companionClickThrough, ignoreMouseOptions } from './mouse-forwarding.mjs';
import { MeshOrbitCapture } from './mesh-orbit-capture.mjs';

const activePointerInterval = 8;
const idlePointerInterval = 32;
const gestureTimeout = 30_000;

/** Native click-through and bounded drag gestures are independent of visual effects. */
export class PointerController {
  constructor({
    window,
    screen,
    getRegions,
    getMask,
    onEnd,
    onAvatarTether = () => {},
    placeDrag = (bounds) => bounds,
    applyWindowBounds = (bounds) => window.setBounds(bounds, false),
    verification = false,
    clickThrough = companionClickThrough(),
    now = Date.now,
  }) {
    Object.assign(this, {
      window,
      screen,
      getRegions,
      getMask,
      onEnd,
      onAvatarTether,
      placeDrag,
      applyWindowBounds,
      verification,
      clickThrough,
      now,
    });
    this.drag = null;
    this.avatarPress = null;
    this.ignored = true;
    this.orbit = new MeshOrbitCapture();
  }
  beginWindow(resize, frameDriven = false, pressedAt) {
    if (this.drag) return false;
    this.resizeHover = null;
    this.endAvatar();
    const sampled = this.screen.getCursorScreenPoint();
    // At fractional scale Chromium and the native mouse can round the same
    // press differently. Keep real movement already made before IPC arrives.
    const movedSincePress =
      pressedAt &&
      Math.max(Math.abs(pressedAt.x - sampled.x), Math.abs(pressedAt.y - sampled.y)) > 1;
    const cursor = movedSincePress ? pressedAt : sampled;
    // At fractional DPI the saved dimensions and the displayed native content
    // can differ by one pixel. Anchor the grip to the actual edge being drawn.
    const bounds = resize
      ? (resize.bounds ?? this.window.getContentBounds?.() ?? this.window.getBounds())
      : this.window.getBounds();
    this.drag = {
      cursor,
      bounds,
      resize,
      frameDriven,
      started: this.now(),
      lastCursor: cursor,
      last: bounds,
    };
    this.scheduleTick();
    return true;
  }
  endWindow(commit = false) {
    const drag = this.drag;
    if (!drag) return;
    const released =
      commit &&
      this.now() - drag.started <= gestureTimeout &&
      !this.window.isDestroyed() &&
      this.window.isVisible();
    if (released) this.updateWindowDrag(this.screen.getCursorScreenPoint());
    this.drag = null;
    this.scheduleTick();
    this.invalidateHitTest();
    return this.onEnd?.(drag, released);
  }
  sampleWindow() {
    if (!this.drag || this.window.isDestroyed() || !this.window.isVisible()) return false;
    this.updateWindowDrag(this.screen.getCursorScreenPoint());
    return true;
  }
  beginAvatar(point, sprite, mask, headpat, meshPart) {
    if (this.drag || this.avatarPress || !point) return false;
    const mesh = meshPart !== undefined;
    if (mesh && (sprite.enabled === false || !pointInRect(point, sprite))) return false;
    const kind = mesh ? meshPart : spritePressKind(point, sprite, mask, headpat);
    if (!kind && !spriteDragHit(point, sprite, mask)) return false;
    this.avatarPress = { at: this.now(), point, sprite, mask, kind, headpat, mesh };
    this.scheduleTick();
    return true;
  }
  endAvatar(point, onClick) {
    const press = this.avatarPress;
    this.avatarPress = null;
    if (press) {
      this.invalidateHitTest();
      this.onAvatarTether();
    }
    const duration = press && this.now() - press.at;
    if (!press || duration > gestureTimeout) return false;
    if (
      press.kind &&
      duration < 800 &&
      Number.isFinite(point?.x) &&
      Number.isFinite(point?.y) &&
      Math.hypot(point.x - press.point.x, point.y - press.point.y) < 5 &&
      (press.mesh
        ? pointInRect(point, press.sprite)
        : spritePressKind(point, press.sprite, press.mask, press.headpat) === press.kind)
    )
      onClick?.(press.kind, point);
    return true;
  }
  cancel() {
    this.clearResizeHover();
    this.orbit.until = 0;
    this.drag = null;
    this.endAvatar();
    this.invalidateHitTest();
    this.scheduleTick();
  }
  invalidateHitTest() {
    this.hitTest = null;
  }
  // A transparent window can stop receiving mouse events before Chromium
  // reports pointerleave. Reuse the native hit-test loop while a grip is lit.
  watchResizeHover(rect, onLeave) {
    this.resizeHover = null;
    if (this.drag || this.window.isDestroyed() || !this.window.isVisible()) return false;
    if (!this.clickThrough) return true;
    const { x, y } = this.window.getContentBounds();
    const target = { ...rect, x: x + rect.x, y: y + rect.y };
    if (!pointInRect(this.screen.getCursorScreenPoint(), target)) return false;
    // The pointer can return to its previous sampled position between two ticks.
    this.invalidateHitTest();
    this.resizeHover = { target, onLeave };
    return true;
  }
  clearResizeHover() {
    const hover = this.resizeHover;
    this.resizeHover = null;
    hover?.onLeave();
  }
  updateWindowDrag(cursor) {
    const { cursor: origin, bounds: start, resize, last, lastCursor } = this.drag;
    if (cursor.x === lastCursor.x && cursor.y === lastCursor.y) return;
    this.drag.lastCursor = cursor;
    const movement = { x: cursor.x - origin.x, y: cursor.y - origin.y };
    const bounds = resize
      ? resizeWindowBounds(start, resize.edge, movement, resize.workArea, resize.minimum)
      : this.placeDrag(
          {
            ...start,
            x: Math.round(start.x + movement.x),
            y: Math.round(start.y + movement.y),
          },
          cursor,
        );
    // Commit the whole rectangle together, keeping the opposite edge fixed.
    if (['x', 'y', 'width', 'height'].some((key) => bounds[key] !== last[key])) {
      this.applyWindowBounds(bounds, this.drag);
      this.drag.last = bounds;
    }
  }
  setInteractive(interactive, forceNative = false) {
    const ignored = this.clickThrough && !interactive;
    if (!forceNative && this.ignored === ignored) return;
    this.window.setIgnoreMouseEvents(ignored, ignoreMouseOptions());
    this.ignored = ignored;
  }
  tick(forceNative = false) {
    if (this.verification || this.window.isDestroyed() || !this.window.isVisible()) return;
    if (!this.clickThrough && !this.drag && !this.avatarPress) {
      this.setInteractive(true, forceNative);
      return;
    }
    const cursor = this.screen.getCursorScreenPoint(),
      time = this.now();
    if (this.avatarPress && time - this.avatarPress.at > gestureTimeout) this.endAvatar();
    if (this.drag) {
      if (time - this.drag.started > gestureTimeout) this.endWindow();
      else {
        if (!this.drag.frameDriven) this.updateWindowDrag(cursor);
        if (this.getRegions()) this.setInteractive(true, forceNative);
        return;
      }
    }
    const previous = this.hitTest;
    const moved = previous?.x !== cursor.x || previous.y !== cursor.y;
    if (moved && this.resizeHover && !pointInRect(cursor, this.resizeHover.target))
      this.clearResizeHover();
    const regions = this.getRegions();
    if (!regions) {
      if (forceNative) this.setInteractive(false, true);
      return;
    }
    const mask = this.getMask();
    if (this.orbit.active) {
      this.invalidateHitTest();
      this.setInteractive(true, forceNative);
      return;
    }
    if (
      !forceNative &&
      !this.avatarPress &&
      !moved &&
      previous.regions === regions &&
      previous.mask === mask
    )
      return;
    this.hitTest = { ...cursor, regions, mask };
    const bounds = this.window.getContentBounds(),
      point = { x: cursor.x - bounds.x, y: cursor.y - bounds.y };
    if (this.avatarPress) this.onAvatarTether(this.avatarPress, cursor, bounds, time);
    this.setInteractive(
      this.avatarPress !== null ||
        regions.controls.some((rect) => pointInRect(point, rect)) ||
        (mask.characterRig === 'mesh3d' &&
          regions.sprite.enabled &&
          pointInRect(point, regions.sprite)) ||
        spriteDragHit(point, regions.sprite, mask),
      forceNative,
    );
  }
  scheduleTick() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.running || (!this.clickThrough && !this.drag && !this.avatarPress)) return;
    // Frame-driven gestures already sample the cursor on actual renderer movement.
    // Only keep the lost-release watchdog until that gesture ends.
    if (this.drag?.frameDriven) {
      this.timer = setTimeout(() => this.endWindow(), gestureTimeout + 1);
      this.timer.unref();
      return;
    }
    const delay = this.drag || this.avatarPress ? activePointerInterval : idlePointerInterval;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.tick();
      if (!this.timer) this.scheduleTick();
    }, delay);
    this.timer.unref();
  }
  start() {
    // Showing or restoring the native window can invalidate its click-through state.
    this.running = !this.verification;
    this.tick(true);
    if (!this.timer) this.scheduleTick();
  }
  stop() {
    this.running = false;
    this.cancel();
  }
}

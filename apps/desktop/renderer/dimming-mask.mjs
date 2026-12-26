// SPDX-License-Identifier: GPL-3.0-only
import { dimmingFeatherRatio } from './dimming-settings.mjs';

const surfaces = [
  '#handle .identity > *, #handle .window-actions button, #quick-actions button, #compact-status',
  '#process-graphs-hud .process-graph, #memory-hud .memory-gauge, #monitor-display > button',
  '#portrait-panel, #subtitle-frame, .reply-tail, .composer, #microphone-preview',
  '#models-warm, #connection-status:has(#reconnect:not([hidden])), #internet-status',
  '#computer-control-stop, #computer-task-live',
  '#history-panel, #inference-picker, .toolbar-hover-menu, #stopwatch-controls',
  '#startup-progress, #attachment-drafts, #call-audio-dock',
  '#wild-tab-notice, #thinking-progress, #update-notification, .resource-warning',
  '.preferences-panel, #dimming-panel, #notice, #clip-result, #time-alert, #action-approval',
].join(', ');
// Scrolling a rail must not cast shade behind controls clipped by its viewport.
const scrollSurfaces =
  '.dock-notifications, .dock-telemetry, #reply-slot[data-resizing], .skills-toolbar, #process-graphs-hud, #memory-hud';
const snap = (value) => Math.round(value * 64) / 64;

export function featherForSurface(softness, { width, height }) {
  return Math.min(width, height) * dimmingFeatherRatio(softness);
}

export class DimmingMask {
  constructor(layer) {
    this.layer = layer;
    this.root = layer.parentElement;
    this.planes = new Map();
  }

  configure({ enabled, level, softness }) {
    this.active = enabled && level > 0;
    this.softness = softness;
    this.layer.style.setProperty('--shade-strength', String(this.active ? level / 100 : 0));
  }

  draw(bounds, origin) {
    if (!this.active) return;
    const visible = new Map();
    const scrollBounds = new Map();
    for (const host of this.root.querySelectorAll(surfaces)) {
      const style = getComputedStyle(host);
      const reply = host.closest('#subtitle-stage');
      const opacity = Number(style.opacity) * (reply ? Number(getComputedStyle(reply).opacity) : 1);
      if (style.visibility !== 'visible' || opacity === 0) continue;
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;

      let inset = 'none';
      const scroller = host.parentElement?.closest(scrollSurfaces);
      if (scroller) {
        if (!scrollBounds.has(scroller)) {
          const overflow = getComputedStyle(scroller).overflow;
          scrollBounds.set(
            scroller,
            overflow === 'visible' ? null : scroller.getBoundingClientRect(),
          );
        }
        const clip = scrollBounds.get(scroller);
        if (clip) {
          if (
            rect.right <= clip.left ||
            rect.left >= clip.right ||
            rect.bottom <= clip.top ||
            rect.top >= clip.bottom
          )
            continue;
          const edges = [
            clip.top - rect.top,
            rect.right - clip.right,
            rect.bottom - clip.bottom,
            clip.left - rect.left,
          ];
          if (edges.some((edge) => edge > 0))
            inset = 'inset(' + edges.map((edge) => Math.max(0, snap(edge)) + 'px').join(' ') + ')';
        }
      }

      const box = [
        rect.x - origin.x - bounds.x,
        rect.y - origin.y - bounds.y,
        rect.width,
        rect.height,
      ].map(snap);
      visible.set(host, {
        box,
        inset,
        clipPath: style.clipPath,
        borderRadius: style.borderRadius,
        opacity,
        feather: featherForSurface(this.softness, rect),
      });
    }

    // Collect layouts first so updating the planes cannot force a layout between reads.
    for (const [host, { box, inset, clipPath, borderRadius, opacity, feather }] of visible) {
      let plane = this.planes.get(host);
      if (!plane) {
        const element = this.layer.ownerDocument.createElement('div');
        const surface = this.layer.ownerDocument.createElement('div');
        const fill = this.layer.ownerDocument.createElement('div');
        element.className = 'dimming-plane';
        surface.className = 'dimming-surface';
        fill.className = 'dimming-fill';
        surface.append(fill);
        element.append(surface);
        this.layer.append(element);
        plane = { element, surface };
        this.planes.set(host, plane);
      }
      const signature = [...box, inset, clipPath, borderRadius, opacity, feather].join('|');
      if (signature === plane.signature) continue;
      plane.signature = signature;
      const [left, top, width, height] = box.map((value) => value + 'px');
      Object.assign(plane.element.style, {
        left,
        top,
        width,
        height,
        clipPath: inset,
        opacity: String(opacity),
      });
      Object.assign(plane.surface.style, { clipPath, borderRadius });
      plane.surface.style.setProperty('--shade-shape', clipPath);
      plane.surface.style.setProperty('--shade-inset', snap(feather * 0.65) + 'px');
      plane.surface.style.setProperty('--shade-blur', snap(feather * 0.32) + 'px');
      plane.surface.toggleAttribute('data-feathered', feather > 0);
    }
    for (const [host, plane] of this.planes) {
      if (visible.has(host)) continue;
      plane.element.remove();
      this.planes.delete(host);
    }
  }
}

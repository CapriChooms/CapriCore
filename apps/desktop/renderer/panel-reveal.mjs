// SPDX-License-Identifier: GPL-3.0-only
import { animateInterface } from './interface-animation.mjs';
const running = new WeakMap();

export function revealPanel(panel, { duration = 205, offset = 0 } = {}) {
  running.get(panel)?.cancel();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const animation = animateInterface(
    panel,
    [
      { opacity: 0.35, ...(offset && { translate: '0 ' + offset + 'px' }) },
      { opacity: 1, ...(offset && { translate: '0 0' }) },
    ],
    { duration, easing: 'cubic-bezier(.17, .84, .3, 1)' },
  );
  animation.id = 'capri-panel-reveal';
  running.set(panel, animation);
  const clear = () => {
    if (running.get(panel) === animation) running.delete(panel);
  };
  animation.onfinish = animation.oncancel = clear;
}

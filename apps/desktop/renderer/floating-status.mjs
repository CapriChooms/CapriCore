// SPDX-License-Identifier: GPL-3.0-only
// Same reversible playhead as CapriApp's FloatingStatusPulse and CrtBeam.
const travel = 280;
const hold = 5000;

// Service sleep does not imply a sleeping avatar. The same pose can also
// appear during startup, when connection status takes priority.
export function floatingSignal(state, pose) {
  const resting = pose === 'pose-sleep' && ['idle', 'online', 'wake', 'asleep'].includes(state);
  return { resting, pinned: resting || state === 'offline' };
}

export function floatingLabel(status, resting) {
  if (resting && status.sleepLabel) return status.sleepLabel;
  if (status.state === 'asleep' && status.unloadedLabel) return status.unloadedLabel;
  return status.text?.trim() ?? '';
}

function smooth(value) {
  const x = Math.max(0, Math.min(1, value));
  return x * x * (3 - 2 * x);
}

export function crtBeam(level) {
  const intensity = smooth(level / 0.21);
  const horizontal = smooth((level - 0.18) / 0.37);
  const vertical = smooth((level - 0.57) / 0.43);
  const radius = (1.55 - 0.8 * horizontal) * intensity;
  return { horizontal, vertical, radius, glow: intensity * (1 - smooth(vertical / 0.72)) };
}

export class FloatingStatus {
  start = 0;
  duration = 0;
  visibleAt = 0;
  hideAt = 0;

  level(now) {
    if (now >= this.hideAt + this.duration) return 0;
    if (!this.duration) return 1;
    if (now < this.visibleAt)
      return Math.max(this.start, 1 - (this.visibleAt - now) / this.duration);
    return Math.min(1, 1 - (now - this.hideAt) / this.duration);
  }

  update({ state, text, pinned, reduced, enabled, elapsed = 0 }, now) {
    const key = JSON.stringify([state, text, pinned, enabled]);
    if (key === this.key) {
      // Changing motion preferences never restarts the five-second hold.
      if (reduced) this.duration = 0;
      return;
    }
    this.key = key;
    this.start = this.level(now);
    this.duration = enabled && !reduced ? travel : 0;
    this.visibleAt = now - elapsed + (1 - this.start) * this.duration;
    this.hideAt = !enabled ? now : pinned ? Infinity : this.visibleAt + hold;
  }
}

export function floatingStatusDisplay(badge) {
  const pulse = new FloatingStatus();
  let timer, frame;
  function paint() {
    const now = performance.now();
    const level = pulse.level(now);
    // Keep the tab's layout box intact: moving the reply would invalidate
    // the native hit regions of its navigation and replay buttons.
    badge.style.visibility = level > 0 ? '' : 'hidden';
    if (pulse.duration && (now < pulse.visibleAt || (now >= pulse.hideAt && level > 0))) {
      const { vertical, horizontal, radius, glow } = crtBeam(level);
      badge.style.setProperty('--crt-y', vertical);
      badge.style.setProperty(
        '--crt-width',
        `calc(${horizontal * 100}% + ${2 * radius * (1 - horizontal)}px)`,
      );
      badge.style.setProperty('--crt-thickness', 2 * radius + 'px');
      badge.style.setProperty('--crt-glow', glow);
      frame = requestAnimationFrame(paint);
    } else {
      badge.style.removeProperty('--crt-y');
      badge.style.removeProperty('--crt-glow');
      badge.style.removeProperty('--crt-width');
      badge.style.removeProperty('--crt-thickness');
      if (level && Number.isFinite(pulse.hideAt))
        timer = setTimeout(paint, Math.max(1, pulse.hideAt - now));
    }
  }
  return (options) => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    pulse.update(options, performance.now());
    paint();
  };
}

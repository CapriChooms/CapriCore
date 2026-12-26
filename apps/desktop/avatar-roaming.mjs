// SPDX-License-Identifier: GPL-3.0-only
import { COMPANION_DEFAULTS } from './companion-settings.mjs';
import { avatarDockHasRoom, visibleAvatarDock } from './avatar-docking.mjs';

const windowDocks = [
  { kind: 'seat', edge: 'top' },
  { kind: 'ceiling', edge: 'bottom' },
  { kind: 'left', edge: 'left' },
  { kind: 'right', edge: 'right' },
];

export function chooseRoamingDisplay({
  mode,
  displays,
  currentId,
  pointerId,
  preferredId,
  observed,
  random = Math.random,
}) {
  const current = displays.find(({ id }) => id === currentId) ?? displays[0];
  if (mode === 'pointer') return displays.find(({ id }) => id === pointerId) ?? current;
  const preferred = displays.find(({ id }) => id === preferredId);
  if (preferred && (mode === 'any' || observed?.has(preferred.id))) return preferred;
  const candidates =
    mode === 'any'
      ? displays.filter(({ id }) => id !== current?.id)
      : observed && displays.filter(({ id }) => observed.has(id));
  if (!candidates?.length) return current;
  return candidates[Math.floor(random() * candidates.length)];
}

function nearPointer(frame, point, canvas, scale, pointer) {
  const bounds = frame.visibleBounds;
  const width = (bounds.width / canvas.width) * scale;
  const height = (bounds.height / canvas.height) * scale;
  const x = point.x + ((bounds.x - frame.anchor.x) / canvas.width) * scale;
  const y = point.y + ((bounds.y - frame.anchor.y) / canvas.height) * scale;
  const margin = 48;
  return (
    pointer.x >= x - margin &&
    pointer.x <= x + width + margin &&
    pointer.y >= y - margin &&
    pointer.y <= y + height + margin
  );
}

/** Rotate poses and candidate windows, with bounded visibility checks at landing. */
export function roamingWindowLandings({
  windows,
  display,
  displayAt,
  contact,
  frameFor,
  canvas,
  scale,
  pointer,
  previous,
  preferForeground,
  topOnly = false,
  random = Math.random,
}) {
  function rotate(values) {
    const start = Math.floor(random() * values.length);
    return [...values.slice(start), ...values.slice(0, start)];
  }
  const groups = windows.flatMap((target) => {
    const primary = [];
    const alternatives = [];
    for (const pose of rotate(topOnly ? windowDocks.slice(0, 1) : windowDocks)) {
      const candidates = [];
      for (const fraction of rotate([0.24, 0.5, 0.76])) {
        const dock = { ...pose, fraction };
        const point = contact(target, dock);
        const frame = frameFor(dock);
        if (
          !point ||
          displayAt(point) !== display.id ||
          !visibleAvatarDock(dock, point, display.workArea) ||
          !avatarDockHasRoom(frame, point, display.workArea, scale, canvas) ||
          nearPointer(frame, point, canvas, scale, pointer) ||
          (previous && Math.hypot(point.x - previous.x, point.y - previous.y) < 70)
        )
          continue;
        candidates.push({ target, dock });
      }
      if (candidates.length) {
        primary.push(candidates[0]);
        alternatives.push(...candidates.slice(1));
      }
    }
    return primary.length
      ? [{ foreground: target.foreground === true, candidates: [...primary, ...alternatives] }]
      : [];
  });
  const foreground = groups.find((group) => group.foreground);
  const background = rotate(groups.filter((group) => !group.foreground));
  const ordered = preferForeground || !foreground ? background : [...background, foreground];
  // Try a few edges on the active window before giving background windows a chance.
  const landings = preferForeground && foreground ? foreground.candidates.slice(0, 3) : [];
  for (let i = 0; i < 3; i++)
    for (const { candidates } of ordered) {
      if (candidates[i]) landings.push(candidates[i]);
      if (landings.length === 6) return landings;
    }
  return landings;
}

/** Uses the existing desktop tick: no extra timer, model request or screen capture. */
export class AvatarRoaming {
  constructor({ now = Date.now, random = Math.random, enabledKey = 'avatarRoaming' } = {}) {
    Object.assign(this, { now, random, enabledKey });
    this.nextAt = Infinity;
    this.revision = 0;
  }
  sync(settings) {
    const enabled = settings[this.enabledKey] === true;
    const monitors = settings.avatarRoamMonitors ?? COMPANION_DEFAULTS.avatarRoamMonitors;
    const seconds =
      settings.avatarRoamIntervalSeconds ?? COMPANION_DEFAULTS.avatarRoamIntervalSeconds;
    const windowEdges =
      this.enabledKey === 'avatarRoaming' && settings.avatarRoamWindowEdges === true;
    if (
      enabled !== this.enabled ||
      seconds !== this.seconds ||
      monitors !== this.monitors ||
      windowEdges !== this.windowEdges
    ) {
      Object.assign(this, { enabled, seconds, monitors, windowEdges });
      this.revision++;
      this.nextAt = enabled ? this.now() + this.delay() : Infinity;
    }
  }
  delay() {
    // Never move more frequently than the selected interval; vary the pause slightly.
    return this.seconds * 1000 * (1 + this.random() * 0.2);
  }
  due(settings, { blocked = false } = {}) {
    this.sync(settings);
    if (!this.enabled) return false;
    // No queued burst, or surprise jump immediately after interaction/resume.
    if (blocked) this.nextAt = Math.max(this.nextAt, this.now() + 5000);
    return !blocked && this.now() >= this.nextAt;
  }
  postpone(settings, minimumMs = 0) {
    this.sync(settings);
    this.revision++;
    if (this.enabled) this.nextAt = this.now() + Math.max(minimumMs, this.delay());
  }
  current(settings, revision) {
    this.sync(settings);
    return this.enabled && revision === this.revision;
  }
}

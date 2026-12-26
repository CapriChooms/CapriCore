// SPDX-License-Identifier: GPL-3.0-only

export function nearestAvatarDock(point, bounds, radius, display = false, kinds) {
  if (!point || !bounds || !Number.isFinite(radius) || radius <= 0) return null;
  const { x, y, width, height } = bounds;
  const fx = (point.x - x) / width;
  const fy = (point.y - y) / height;
  const options = [];
  if (fx >= 0.04 && fx <= 0.96) {
    options.push({
      kind: display ? 'ceiling' : 'seat',
      edge: 'top',
      fraction: fx,
      distance: Math.abs(point.y - y),
    });
    if (!display)
      options.push({
        kind: 'ceiling',
        edge: 'bottom',
        fraction: fx,
        distance: Math.abs(point.y - y - height),
      });
  }
  if (fy >= 0.04 && fy <= 0.96) {
    options.push({ kind: 'left', edge: 'left', fraction: fy, distance: Math.abs(point.x - x) });
    options.push({
      kind: 'right',
      edge: 'right',
      fraction: fy,
      distance: Math.abs(point.x - x - width),
    });
  }
  const inside = options.filter(
    ({ distance, kind }) => distance <= radius && (!kinds || kinds.includes(kind)),
  );
  return inside.sort((a, b) => a.distance - b.distance)[0] ?? null;
}

export function nearestWindowAvatarDock(point, windows, radius, { kinds, usable } = {}) {
  let nearest = null;
  for (const target of windows) {
    const dock = nearestAvatarDock(point, target, radius, false, kinds);
    // The snapshot is ordered from front to back. Keep the frontmost tie.
    if (
      dock &&
      (!nearest || dock.distance < nearest.dock.distance) &&
      (!usable || usable(target, dock))
    )
      nearest = { target, dock };
  }
  return nearest;
}

export function avatarDockPoint(bounds, { edge, fraction }) {
  const { x, y, width, height } = bounds;
  return {
    x: Math.round(edge === 'left' ? x : edge === 'right' ? x + width : x + width * fraction),
    y: Math.round(edge === 'top' ? y : edge === 'bottom' ? y + height : y + height * fraction),
  };
}

export function pointInReservedDesktop(point, { bounds, workArea }) {
  const contains = ({ x, y, width, height }) =>
    point.x >= x && point.x < x + width && point.y >= y && point.y < y + height;
  return contains(bounds) && !contains(workArea);
}

export function visibleAvatarDock(dock, contact, workArea) {
  // An underside coincident with the taskbar or monitor floor has nowhere to hang.
  const right = workArea.x + workArea.width;
  const bottom = workArea.y + workArea.height;
  return (
    contact.x >= workArea.x - 1 &&
    contact.x <= right + 1 &&
    contact.y >= workArea.y - 1 &&
    contact.y <= bottom + 1 &&
    (dock.edge !== 'bottom' || dock.kind === 'floor' || contact.y < bottom - 2)
  );
}

export function nearestDisplayAvatarDock(point, { bounds, workArea }, radius, kinds) {
  if (!point || !Number.isFinite(radius) || radius <= 0) return null;
  const reserved = pointInReservedDesktop(point, { bounds, workArea });
  const edge = !reserved && nearestAvatarDock(point, bounds, radius, true, kinds);
  const visibleEdge =
    edge && visibleAvatarDock(edge, avatarDockPoint(bounds, edge), workArea)
      ? { ...edge, bounds }
      : null;
  const bottom = workArea.y + workArea.height;
  const fraction = (point.x - workArea.x) / workArea.width;
  // A bottom taskbar can receive the drop, but the sprite sits above it.
  const distance =
    reserved && point.y >= bottom
      ? Math.min(point.y - bottom, Math.abs(point.y - bounds.y - bounds.height))
      : Math.abs(point.y - bottom);
  if (
    (!kinds || kinds.includes('floor')) &&
    (!reserved || point.y >= bottom) &&
    fraction >= 0.04 &&
    fraction <= 0.96 &&
    distance <= radius &&
    (!visibleEdge || distance < visibleEdge.distance)
  )
    return { kind: 'floor', edge: 'bottom', fraction, distance, bounds: workArea };
  return visibleEdge;
}

export function avatarFloorDropPoint(point, grab, frame, canvas, scale, area) {
  if (!grab || !Number.isFinite(grab.y) || !frame?.visibleBounds) return point;
  const feet = (frame.visibleBounds.y + frame.visibleBounds.height) / canvas.height;
  const y = Math.min(area.y + area.height, point.y + Math.max(0, feet - grab.y) * scale);
  return { x: point.x, y };
}

export function avatarDockHasRoom(frame, point, workArea, scale, canvas) {
  if (!frame?.anchor || !frame.visibleBounds) return false;
  const { x, y, width, height } = frame.visibleBounds;
  const left = point.x + ((x - frame.anchor.x) / canvas.width) * scale;
  const top = point.y + ((y - frame.anchor.y) / canvas.height) * scale;
  return (
    left >= workArea.x - 1 &&
    left + (width / canvas.width) * scale <= workArea.x + workArea.width + 1 &&
    top >= workArea.y - 1 &&
    top + (height / canvas.height) * scale <= workArea.y + workArea.height + 1
  );
}

export function avatarRestPoint(frame, point, bounds, workArea, scale, canvas) {
  if (!frame?.anchor || !frame.visibleBounds) return null;
  const { x, width } = frame.visibleBounds;
  const scaleX = scale / canvas.width;
  const start = Math.max(bounds.x, workArea.x);
  const end = Math.min(bounds.x + bounds.width, workArea.x + workArea.width);
  const min = Math.ceil(start + (frame.anchor.x - x) * scaleX);
  const max = Math.floor(end + (frame.anchor.x - x - width) * scaleX);
  if (min > max) return null;
  const contact = { x: Math.max(min, Math.min(point.x, max)), y: point.y };
  return avatarDockHasRoom(frame, contact, workArea, scale, canvas) ? contact : null;
}

export function avatarDockFrame(frames, dock) {
  if (!dock) return undefined;
  const { kind, edge, display } = dock;
  if (kind === 'floor') return frames.get('pose-sit-floor');
  const spriteToRight = (edge === 'right') !== Boolean(display);
  const id =
    kind === 'seat'
      ? 'pose-sit-edge'
      : kind === 'ceiling'
        ? display
          ? 'pose-ceiling-upside-down'
          : 'pose-ceiling'
        : spriteToRight
          ? 'pose-dock-left'
          : 'pose-dock-right';
  return frames.get(id);
}

// Only the Windows window scanner consumes physical pixels. Display docks and
// free drops stay in Electron logical coordinates on every platform.
export async function findNativeAvatarDock({
  platform,
  screen,
  display,
  point,
  radius,
  johnny,
  dragPress,
  avatarWindow,
  windowDockContact,
}) {
  if (platform !== 'win32' || typeof screen.dipToScreenPoint !== 'function') return {};
  const native = screen.dipToScreenPoint(point);
  const nativeRadius = Math.min(400, Math.round(radius * (display.scaleFactor || 1)));
  const johnnyDockOptions = johnny
    ? {
        kinds: ['seat'],
        usable: (target, dock) => Boolean(windowDockContact(target, dock)),
      }
    : undefined;
  let target, dock;
  if (dragPress) {
    const scan = dragPress.dockScan;
    if (scan?.pending && !scan.windows) {
      // A very fast release can overlap the first scan. Give only that
      // in-flight scan a short deadline and never launch discovery here.
      let timer;
      try {
        await Promise.race([
          scan.pending,
          new Promise((resolve) => {
            timer = setTimeout(resolve, 45);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    }
    ({ target, dock } =
      nearestWindowAvatarDock(native, scan?.windows ?? [], nativeRadius, johnnyDockOptions) ?? {});
  } else if (johnny) {
    const windows = await avatarWindow({ listEdges: true }).catch(() => []);
    ({ target, dock } =
      nearestWindowAvatarDock(native, windows, nativeRadius, johnnyDockOptions) ?? {});
  } else {
    target = await avatarWindow({
      nearX: String(native.x),
      nearY: String(native.y),
      nearRadius: String(nativeRadius),
    }).catch(() => null);
    dock = target && nearestAvatarDock(native, target, nativeRadius);
  }
  return { target, dock };
}

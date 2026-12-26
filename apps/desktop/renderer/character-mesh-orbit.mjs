// SPDX-License-Identifier: GPL-3.0-only
const storageKey = 'capricore.johnny.orbit.v1';
const maxPitch = Math.PI * 0.45;
const turn = 2 * Math.PI;
const rightButton = 2;
const readyToOrbit = (host, canOrbit) => host.classList.contains('mesh-ready') && canOrbit();

function orientation(yaw, pitch) {
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return { yaw: 0, pitch: 0 };
  return {
    yaw: yaw - Math.round(yaw / turn) * turn,
    pitch: Math.max(-maxPitch, Math.min(maxPitch, pitch)),
  };
}

function readOrbit() {
  try {
    const v = JSON.parse(localStorage.getItem(storageKey));
    return orientation(v?.yaw, v?.pitch);
  } catch {
    return orientation(0, 0);
  }
}

// Camera coordinates: X right, Y up, Z toward viewer. Column-major for WebGL.
export function orbitMatrix({ yaw, pitch }) {
  const cy = Math.cos(yaw),
    sy = Math.sin(yaw);
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch);
  return new Float32Array([cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]);
}

export function bindMeshOrbit(
  host,
  signal,
  onChange,
  { persistent = true, canOrbit = () => true } = {},
) {
  let view = persistent ? readOrbit() : orientation(0, 0);
  let press, lastTap;
  const update = (next) => {
    view = next;
    onChange(orbitMatrix(view));
  };
  const persist = () => {
    if (!persistent) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(view));
    } catch {}
  };
  const reset = () => {
    update(orientation(0, 0));
    persist();
  };
  function end() {
    if (!press) return;
    const { id, dragged } = press;
    press = null;
    if (host.hasPointerCapture(id)) host.releasePointerCapture(id);
    if (dragged) persist();
  }
  function move(e) {
    if (!press || press.id !== e.pointerId) return;
    const dx = e.clientX - press.x,
      dy = e.clientY - press.y;
    if (!press.dragged && Math.hypot(dx, dy) < 3) return;
    press.dragged = true;
    lastTap = null;
    const scale = Math.PI / Math.max(100, press.side);
    update(orientation(press.view.yaw + dx * scale, press.view.pitch + dy * scale));
  }
  const options = { capture: true, signal };
  host.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== rightButton || e.buttons !== rightButton || !readyToOrbit(host, canOrbit))
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      host.setPointerCapture(e.pointerId);
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, view, side: host.clientWidth };
    },
    options,
  );
  host.addEventListener(
    'pointermove',
    (e) => {
      if (press?.id !== e.pointerId) return;
      if ((e.buttons & rightButton) === 0) return end();
      move(e);
      e.stopImmediatePropagation();
    },
    options,
  );
  host.addEventListener(
    'pointerup',
    (e) => {
      if (press?.id !== e.pointerId) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      move(e);
      if (!press.dragged && e.button === rightButton) {
        const now = performance.now();
        if (
          lastTap &&
          now - lastTap.time <= 500 &&
          Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) <= 5
        ) {
          reset();
          lastTap = null;
        } else lastTap = { time: now, x: e.clientX, y: e.clientY };
      }
      end();
    },
    options,
  );
  for (const name of ['lostpointercapture', 'pointercancel'])
    host.addEventListener(
      name,
      (e) => {
        if (press?.id === e.pointerId) end();
      },
      options,
    );
  host.addEventListener(
    'contextmenu',
    (e) => {
      if (e.button === rightButton && readyToOrbit(host, canOrbit)) e.preventDefault();
    },
    options,
  );
  host.addEventListener(
    'wheel',
    (e) => {
      if (press) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    { ...options, passive: false },
  );
  window.addEventListener('blur', end, { signal });
  signal.addEventListener('abort', end, { once: true });
  if (persistent)
    window.addEventListener(
      'storage',
      (e) => {
        if (!press && (e.key === storageKey || e.key === null)) update(readOrbit());
      },
      { signal },
    );
  update(view);
  return reset;
}

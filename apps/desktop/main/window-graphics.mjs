// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import { writeJsonAtomic } from '../../../packages/runtime/src/atomic-json.mjs';

const graphicsModes = new Set(['hardware', 'compatible', 'software']);
const gpuExitReasons = new Set([
  'abnormal-exit',
  'crashed',
  'oom',
  'killed',
  'launch-failed',
  'integrity-failure',
  'memory-eviction',
]);

export function readWindowGraphics(file) {
  let value;
  try {
    value = JSON.parse(readFileSync(file, 'utf8'));
  } catch {}
  const graphicsMode = graphicsModes.has(value?.graphicsMode)
    ? value.graphicsMode
    : value?.softwareRendering === true
      ? 'software'
      : 'hardware';
  const fallback = value?.lastFallback;
  if (!['hardware', 'compatible'].includes(fallback?.graphicsMode)) return { graphicsMode };
  const { lastGpuExit, gpuProcessFailures } = fallback;
  return {
    graphicsMode,
    lastFallback: {
      graphicsMode: fallback.graphicsMode,
      ...(Number.isSafeInteger(gpuProcessFailures) &&
        gpuProcessFailures >= 0 && {
          gpuProcessFailures: Math.min(gpuProcessFailures, 1000),
        }),
      ...(gpuExitReasons.has(lastGpuExit?.processReason) && {
        lastGpuExit: {
          processReason: lastGpuExit.processReason,
          ...(Number.isSafeInteger(lastGpuExit.exitCode) && { exitCode: lastGpuExit.exitCode }),
          ...(Number.isSafeInteger(lastGpuExit.atMs) && { atMs: lastGpuExit.atMs }),
        },
      }),
    },
  };
}

export function saveWindowGraphics(file, { graphicsMode, lastFallback }) {
  if (!graphicsModes.has(graphicsMode)) throw new Error('Invalid graphics mode.');
  writeJsonAtomic(file, {
    graphicsMode,
    softwareRendering: graphicsMode === 'software',
    lastFallback,
  });
}

export function softwareRenderingRequested(file) {
  return readWindowGraphics(file).graphicsMode === 'software';
}

export function saveSoftwareRendering(file, softwareRendering) {
  saveWindowGraphics(file, { graphicsMode: softwareRendering ? 'software' : 'hardware' });
}

export function compatibleGraphicsTrial(previous) {
  if (
    previous.graphicsMode !== 'software' ||
    previous.lastFallback?.graphicsMode === 'compatible'
  ) {
    return false;
  }
  return { ...previous, graphicsMode: 'compatible' };
}

export function graphicsFallback(graphicsMode, gpuProcessFailures, lastGpuExit) {
  return {
    graphicsMode: 'software',
    lastFallback: { graphicsMode, gpuProcessFailures, lastGpuExit },
  };
}

export function graphicsCrashRecovery(interval = 60_000) {
  const crashes = [];
  let pending = false;
  return {
    record(now) {
      while (crashes.length && crashes[0] < now - interval) crashes.shift();
      crashes.push(now);
      if (crashes.length === 3) pending = true;
    },
    consume() {
      const requested = pending;
      pending = false;
      return requested;
    },
  };
}

export function configureWindowGraphics(app, file, platform = process.platform) {
  const windows = platform === 'win32';
  const configured = windows ? readWindowGraphics(file) : { graphicsMode: 'hardware' };
  const softwareRendering = configured.graphicsMode === 'software';
  // Transparent Chromium surfaces can present as opaque black on Windows. The
  // alternate presentation path keeps accelerated rasterization and WebGL.
  // Disable DirectComposition even in software mode: Chromium can use it there too.
  if (windows) app.commandLine.appendSwitch('disable-direct-composition');
  if (configured.graphicsMode === 'compatible') {
    app.commandLine.appendSwitch('disable-gpu-compositing');
    app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', 'd3d11-warp');
  }
  if (softwareRendering) app.disableHardwareAcceleration();
  return { ...configured, directCompositionDisabled: windows, softwareRendering };
}

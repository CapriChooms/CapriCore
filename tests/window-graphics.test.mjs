// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  compatibleGraphicsTrial,
  configureWindowGraphics,
  graphicsCrashRecovery,
  graphicsFallback,
  readWindowGraphics,
  saveSoftwareRendering,
  saveWindowGraphics,
} from '../apps/desktop/main/window-graphics.mjs';
import { temporaryFolders } from './temporary-folders.mjs';

const temp = temporaryFolders('capri-window-graphics-');

test('only a cluster of three GPU failures triggers automatic recovery', () => {
  const recovery = graphicsCrashRecovery(60_000);
  const requests = [0, 61000, 62000, 63000, 64000].map((time) => {
    recovery.record(time);
    return recovery.consume();
  });
  assert.deepEqual(requests, [false, false, false, true, false]);
});

test('a GPU crash cluster during startup remains actionable when the shutdown path becomes ready', () => {
  const recovery = graphicsCrashRecovery();
  for (const time of [0, 20, 40, 100]) recovery.record(time);
  assert.equal(recovery.consume(), true);
  assert.equal(recovery.consume(), false);
});

function startup(file, platform) {
  const calls = [];
  const app = {
    commandLine: { appendSwitch: (...args) => calls.push(args.join('=')) },
    disableHardwareAcceleration: () => calls.push('software'),
  };
  return { options: configureWindowGraphics(app, file, platform), calls };
}

test('Windows uses the alternate presentation path even with missing or corrupt preferences', () => {
  const file = path.join(temp(), 'window-graphics.json');
  const expected = {
    options: {
      graphicsMode: 'hardware',
      directCompositionDisabled: true,
      softwareRendering: false,
    },
    calls: ['disable-direct-composition'],
  };
  assert.deepEqual(startup(file, 'win32'), expected);
  writeFileSync(file, '{');
  assert.deepEqual(startup(file, 'win32'), expected);
});

test('software rendering is reversible and scoped to Windows UI startup', () => {
  const file = path.join(temp(), 'desktop', 'window-graphics.json');
  saveSoftwareRendering(file, true);
  assert.deepEqual(startup(file, 'win32'), {
    options: { graphicsMode: 'software', directCompositionDisabled: true, softwareRendering: true },
    calls: ['disable-direct-composition', 'software'],
  });
  assert.deepEqual(startup(file, 'linux'), {
    options: {
      graphicsMode: 'hardware',
      directCompositionDisabled: false,
      softwareRendering: false,
    },
    calls: [],
  });
  saveSoftwareRendering(file, false);
  assert.deepEqual(startup(file, 'win32').calls, ['disable-direct-composition']);
});

test('a legacy software installation can try compatible 3D without reusing the failing hardware renderer', () => {
  const file = path.join(temp(), 'window-graphics.json');
  writeFileSync(file, '{"softwareRendering":true}');
  saveWindowGraphics(file, compatibleGraphicsTrial(readWindowGraphics(file)));
  assert.deepEqual(startup(file, 'win32'), {
    options: {
      graphicsMode: 'compatible',
      directCompositionDisabled: true,
      softwareRendering: false,
    },
    calls: [
      'disable-direct-composition',
      'disable-gpu-compositing',
      'use-gl=angle',
      'use-angle=d3d11-warp',
    ],
  });
  assert.deepEqual(startup(file, 'linux').calls, []);
});

test('graphics crash details survive fallback and a failed compatibility run cannot start again from the banner', () => {
  const file = path.join(temp(), 'window-graphics.json');
  const exit = { processReason: 'launch-failed', exitCode: 17, atMs: 1796578715746 };
  saveWindowGraphics(file, graphicsFallback('hardware', 3, exit));
  assert.equal(compatibleGraphicsTrial(readWindowGraphics(file)).graphicsMode, 'compatible');

  saveWindowGraphics(file, graphicsFallback('compatible', 3, exit));
  assert.deepEqual(readWindowGraphics(file), {
    graphicsMode: 'software',
    lastFallback: { graphicsMode: 'compatible', gpuProcessFailures: 3, lastGpuExit: exit },
  });
  assert.equal(compatibleGraphicsTrial(readWindowGraphics(file)), false);
  assert.deepEqual(startup(file, 'win32').calls, ['disable-direct-composition', 'software']);
});

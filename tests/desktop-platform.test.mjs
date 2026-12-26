// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DESKTOP_PLATFORMS,
  desktopLauncher,
} from '../packages/runtime/src/host/desktop-platform.mjs';
import { probeHardware } from '../packages/runtime/src/hardware/probe.mjs';

test('CLI guidance names the launcher for this platform instead of capri.cmd everywhere', () => {
  assert.equal(desktopLauncher('win32'), 'capri.cmd');
  assert.equal(desktopLauncher('linux'), 'start-capri.sh');
  assert.equal(desktopLauncher('darwin'), 'CapriCore.app');
  assert.equal(desktopLauncher('freebsd'), null);
});

test('doctor warns only where the desktop does not run', async () => {
  const probe = (platform, arch) =>
    probeHardware({
      env: {},
      platform,
      arch,
      locateExecutable: () => null,
      runCommand: async () => ({ stdout: '[]' }),
    });
  for (const [platform, arch] of [
    ['linux', 'x64'],
    ['linux', 'arm64'],
    ['darwin', 'arm64'],
    ['darwin', 'x64'],
  ])
    assert.equal((await probe(platform, arch)).warnings.includes(DESKTOP_PLATFORMS), false);
  assert.equal((await probe('freebsd', 'x64')).warnings.includes(DESKTOP_PLATFORMS), true);
});

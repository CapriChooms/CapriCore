// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LINUX_DESKTOP_NAME, applyLinuxDesktopName } from '../apps/desktop/main/linux-identity.mjs';

test('Linux windows carry the CapriCore desktop name and WM class', () => {
  const names = [];
  const app = { setDesktopName: (name) => names.push(name) };
  assert.equal(applyLinuxDesktopName(app, 'linux', {}), true);
  assert.deepEqual(names, ['capricore.desktop']);
  assert.equal(LINUX_DESKTOP_NAME, 'capricore.desktop');
});

test('the installed Linux wrapper uses the desktop file and WM class written by Setup', () => {
  const installer = readFileSync(
    new URL('../scripts/install/install-capri.sh', import.meta.url),
    'utf8',
  );
  const desktop = installer.match(/menu="\$APPS_DIR\/([^"]+\.desktop)"/)?.[1];
  assert.ok(desktop);
  assert.match(installer, /export CAPRI_BIN_DIR=/);
  const names = [];
  applyLinuxDesktopName({ setDesktopName: (name) => names.push(name) }, 'linux', {
    CAPRI_BIN_DIR: '/home/example/.local/bin',
  });
  assert.deepEqual(names, [desktop]);
  assert.equal(installer.match(/^StartupWMClass=(\S+)/m)?.[1], desktop.replace(/\.desktop$/, ''));
});

test('other platforms keep their own application identity', () => {
  const app = { setDesktopName: () => assert.fail('not on this platform') };
  assert.equal(applyLinuxDesktopName(app, 'win32'), false);
  assert.equal(applyLinuxDesktopName(app, 'darwin'), false);
});

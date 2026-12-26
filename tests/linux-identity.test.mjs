// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { LINUX_DESKTOP_NAME, applyLinuxDesktopName } from '../apps/desktop/main/linux-identity.mjs';

test('Linux windows carry the CapriCore desktop name and WM class', () => {
  const names = [];
  const app = { setDesktopName: (name) => names.push(name) };
  assert.equal(applyLinuxDesktopName(app, 'linux'), true);
  assert.deepEqual(names, ['capricore.desktop']);
  assert.equal(LINUX_DESKTOP_NAME, 'capricore.desktop');
});

test('other platforms keep their own application identity', () => {
  const app = { setDesktopName: () => assert.fail('not on this platform') };
  assert.equal(applyLinuxDesktopName(app, 'win32'), false);
  assert.equal(applyLinuxDesktopName(app, 'darwin'), false);
});

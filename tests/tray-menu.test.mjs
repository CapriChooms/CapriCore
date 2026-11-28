// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { installTrayMenu } from '../apps/desktop/main/tray-menu.mjs';

test('Linux registers and refreshes a context menu without a right-click event', async () => {
  const tray = new EventEmitter();
  const menus = [];
  let destroyed = false;
  let checked = false;
  tray.isDestroyed = () => destroyed;
  tray.setContextMenu = (menu) => menus.push(menu);
  const refresh = installTrayMenu({
    platform: 'linux',
    tray,
    buildMenu: () => [{ label: 'Settings' }, { label: 'Always on top', checked }],
    openPopup: () => assert.fail('Linux attaches a context menu'),
    onError: (error) => assert.fail(error),
  });
  assert.equal(tray.listenerCount('right-click'), 0);
  assert.equal(menus.length, 1);
  assert.equal(menus[0][0].label, 'Settings');
  assert.equal(menus[0][1].checked, false);
  checked = true;
  refresh();
  refresh();
  await Promise.resolve();
  assert.equal(menus.length, 2);
  assert.equal(menus[1][1].checked, true);
  refresh();
  destroyed = true;
  await Promise.resolve();
  assert.equal(menus.length, 2);
});

test('Windows and macOS continue to open the current menu on right-click', () => {
  for (const platform of ['win32', 'darwin']) {
    const tray = new EventEmitter();
    let opened = 0;
    const refresh = installTrayMenu({
      platform,
      tray,
      buildMenu: () => assert.fail(`Should not attach a native menu on ${platform}`),
      openPopup: () => opened++,
      onError: (error) => assert.fail(error),
    });
    assert.equal(refresh, undefined);
    assert.equal(opened, 0);
    tray.emit('right-click');
    assert.equal(opened, 1);
  }
});

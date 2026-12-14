// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { PointerController } from '../apps/desktop/main/pointer-controller.mjs';

for (const env of [
  { XDG_SESSION_TYPE: 'wayland' },
  { WAYLAND_DISPLAY: 'wayland-0' },
  { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0' },
]) {
  test(`Wayland keeps mouse input enabled: ${JSON.stringify(env)}`, ({ mock }) => {
    mock.timers.enable({ apis: ['setInterval'] });
    const calls = [];
    let visible = false;
    let regions = null;
    const pointer = new PointerController({
      platform: 'linux',
      env,
      window: {
        isDestroyed: () => false,
        isVisible: () => visible,
        setIgnoreMouseEvents: (value) => calls.push(value),
      },
      screen: {
        getCursorScreenPoint: () => assert.fail('Wayland has no usable global cursor position'),
      },
      getRegions: () => regions,
    });
    // The secure window starts with click-through enabled. Restore input before showing it,
    // even before the renderer has supplied any hit regions.
    pointer.start();
    assert.deepEqual(calls, [false]);
    visible = true;
    mock.timers.tick(32);
    regions = { controls: [], sprite: null };
    mock.timers.tick(32);
    pointer.setInteractive(false);
    visible = false;
    pointer.cancel();
    mock.timers.tick(32);
    visible = true;
    mock.timers.tick(32);
    pointer.stop();
    pointer.start();
    mock.timers.tick(32);
    pointer.stop();
    assert.deepEqual(calls, [false]);
  });
}

for (const [platform, env] of [
  ['linux', { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' }],
  ['linux', {}],
  ['win32', { WAYLAND_DISPLAY: 'wayland-0' }],
  ['darwin', { XDG_SESSION_TYPE: 'wayland' }],
]) {
  test(`${platform} retains selective click-through: ${JSON.stringify(env)}`, () => {
    const calls = [];
    let cursor = { x: 0, y: 0 };
    const pointer = new PointerController({
      platform,
      env,
      window: {
        isDestroyed: () => false,
        isVisible: () => true,
        getContentBounds: () => ({ x: 0, y: 0, width: 480, height: 660 }),
        setIgnoreMouseEvents: (value) => calls.push(value),
      },
      screen: { getCursorScreenPoint: () => cursor },
      getRegions: () => ({
        controls: [{ x: 20, y: 20, width: 50, height: 50 }],
        sprite: { x: 0, y: 0, width: 100, height: 100, enabled: false },
      }),
      getMask: () => ({}),
    });
    pointer.tick();
    assert.deepEqual(calls, []);
    cursor = { x: 30, y: 30 };
    pointer.tick();
    cursor = { x: 0, y: 0 };
    pointer.tick();
    assert.deepEqual(calls, [false, true]);
  });
}

test('Wayland verification windows remain non-interactive', ({ mock }) => {
  mock.timers.enable({ apis: ['setInterval'] });
  const pointer = new PointerController({
    platform: 'linux',
    env: { XDG_SESSION_TYPE: 'wayland' },
    verification: true,
    window: {
      setIgnoreMouseEvents: () => assert.fail('verification must not enable mouse input'),
    },
    screen: {
      getCursorScreenPoint: () => assert.fail('verification must not poll the cursor'),
    },
  });
  pointer.start();
  mock.timers.tick(32);
  pointer.stop();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  FORWARD_MOUSE,
  companionClickThrough,
  ignoreMouseOptions,
  setClickThrough,
} from '../apps/desktop/main/mouse-forwarding.mjs';
import { PointerController } from '../apps/desktop/main/pointer-controller.mjs';
import { MeshOrbitCapture } from '../apps/desktop/main/mesh-orbit-capture.mjs';

test('native click-through stays suspended only during a right-button model drag', () => {
  const orbit = new MeshOrbitCapture();
  const right = { type: 'mouseDown', button: 'right' };
  orbit.mouse({ ...right, button: 'left' }, () => true);
  assert.equal(orbit.active, false);
  orbit.mouse({ ...right, button: 'middle' }, () => true);
  assert.equal(orbit.active, false);
  orbit.mouse(right, () => false);
  assert.equal(orbit.active, false);
  orbit.mouse(right, () => true);
  orbit.mouse({ type: 'mouseMove', modifiers: ['rightButtonDown'] });
  assert.equal(orbit.active, true);
  orbit.mouse({ type: 'mouseMove', modifiers: ['rightbuttondown'] });
  assert.equal(orbit.active, true);
  orbit.mouse({ type: 'mouseUp', button: 'right' });
  assert.equal(orbit.active, false);
  orbit.mouse(right, () => true);
  orbit.mouse({ type: 'mouseMove', modifiers: ['middleButtonDown'] });
  assert.equal(orbit.active, false);
});

test('mouse forwarding (the system-wide mouse hook) is off by default', () => {
  assert.equal(FORWARD_MOUSE, false);
  assert.deepEqual(ignoreMouseOptions(), { forward: false });
  assert.deepEqual(ignoreMouseOptions(true), { forward: true });
  // Only a real `true` turns the hook on.
  for (const value of [1, 'true', {}, null])
    assert.deepEqual(ignoreMouseOptions(value), { forward: false });
});

test('click-through is set without asking for forwarding', () => {
  const calls = [];
  const window = { setIgnoreMouseEvents: (...args) => calls.push(args) };
  setClickThrough(window, true);
  setClickThrough(window, false);
  setClickThrough(window, 'yes'); // not a real true: stays clickable
  assert.deepEqual(calls, [
    [true, { forward: false }],
    [false, { forward: false }],
    [false, { forward: false }],
  ]);
  assert.throws(() => setClickThrough(null, true), TypeError);
  assert.throws(() => setClickThrough({}, true), TypeError);
});

test('the pointer controller switches click-through without the hook', () => {
  const calls = [];
  const controller = new PointerController({
    window: {
      setIgnoreMouseEvents: (...args) => calls.push(args),
      isDestroyed: () => false,
      isVisible: () => true,
    },
    screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
    getRegions: () => null,
  });
  controller.ignored = true;
  controller.setInteractive(true);
  controller.setInteractive(true); // no change: no second call
  controller.setInteractive(false);
  assert.deepEqual(calls, [
    [false, { forward: false }],
    [true, { forward: false }],
  ]);
});

test('native cursor cancels stale resize hover even without DOM leave or hit regions', () => {
  let cursor = { x: -210, y: 120 };
  const controller = new PointerController({
    window: {
      isDestroyed: () => false,
      isVisible: () => true,
      getContentBounds: () => ({ x: -200, y: 80 }),
    },
    screen: { getCursorScreenPoint: () => cursor },
    clickThrough: true,
    getRegions: () => null,
  });
  const grip = { x: 2, y: 10, width: 10, height: 100 };
  const leaves = [];
  const watch = (id) => controller.watchResizeHover(grip, () => leaves.push(id));
  assert.equal(watch(1), false);
  cursor = { x: -194, y: 120 };
  assert.equal(watch(2), true);
  controller.tick();
  assert.deepEqual(leaves, []);
  assert.equal(watch(3), true);
  cursor = { x: -212, y: 120 };
  controller.tick();
  controller.tick();
  assert.deepEqual(leaves, [3]);
  cursor = { x: -194, y: 120 };
  assert.equal(watch(4), true);
  controller.cancel();
  assert.deepEqual(leaves, [3, 4]);
});

test('resize hover without click-through does not require global cursor access', () => {
  const controller = new PointerController({
    window: { isDestroyed: () => false, isVisible: () => true },
    clickThrough: false,
  });
  assert.equal(controller.watchResizeHover({ x: 0, y: 0, width: 10, height: 100 }), true);
});

test('frame-driven resize samples only on movement and keeps a lost-release timeout', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let samples = 0;
  const controller = new PointerController({
    window: {
      isDestroyed: () => false,
      isVisible: () => true,
      getContentBounds: () => ({ x: 0, y: 0, width: 400, height: 600 }),
      setIgnoreMouseEvents() {},
    },
    screen: {
      getCursorScreenPoint() {
        samples++;
        return { x: 10, y: 20 };
      },
    },
    clickThrough: true,
    getRegions: () => null,
  });
  controller.start();
  controller.beginWindow({ edge: 'e' }, true);
  const start = samples;
  t.mock.timers.tick(1000);
  assert.equal(samples, start);
  controller.sampleWindow();
  assert.equal(samples, start + 1);
  t.mock.timers.tick(29001);
  assert.equal(controller.drag, null);
  t.mock.timers.tick(50);
  assert.ok(samples > start + 1);
  controller.stop();
  assert.equal(controller.timer, undefined);
});

test('show and restore reapply native hit testing under a stationary pointer', () => {
  let cursor = { x: 20, y: 20 };
  const regions = {
    controls: [],
    sprite: { x: 10, y: 10, width: 40, height: 40 },
  };
  const mask = { alpha: new Uint8Array([255]), imageSize: { width: 1, height: 1 } };
  const calls = [];
  const controller = new PointerController({
    window: {
      setIgnoreMouseEvents: (ignored) => calls.push(ignored),
      isDestroyed: () => false,
      isVisible: () => true,
      getContentBounds: () => ({ x: 0, y: 0 }),
    },
    screen: { getCursorScreenPoint: () => cursor },
    getRegions: () => regions,
    getMask: () => mask,
  });
  try {
    controller.tick();
    controller.start();
    controller.start();
    assert.deepEqual(calls, [false, false, false]);

    cursor = { x: 5, y: 5 };
    controller.tick();
    controller.start();
    controller.tick();
    assert.deepEqual(calls, [false, false, false, true, true]);
  } finally {
    controller.stop();
  }
});

for (const env of [
  { XDG_SESSION_TYPE: 'wayland' },
  { WAYLAND_DISPLAY: 'wayland-0' },
  { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0' },
]) {
  test(`Wayland keeps the window clickable across show and restore: ${JSON.stringify(env)}`, () => {
    const calls = [];
    let visible = false;
    let regions = null;
    const controller = new PointerController({
      clickThrough: companionClickThrough('linux', env),
      window: {
        setIgnoreMouseEvents: (ignored) => calls.push(ignored),
        isDestroyed: () => false,
        isVisible: () => visible,
      },
      screen: { getCursorScreenPoint: () => assert.fail('idle Wayland cursor poll') },
      getRegions: () => regions,
    });
    try {
      controller.start();
      visible = true;
      controller.start();
      assert.deepEqual(calls, [false]);
      assert.equal(controller.timer, undefined, 'No idle timer without click-through');
      regions = { controls: [], sprite: null };
      controller.tick();
      controller.setInteractive(false);
      visible = false;
      controller.stop();
      visible = true;
      controller.start();
      assert.deepEqual(calls, [false, false]);
    } finally {
      controller.stop();
    }
  });
}

test('Wayland fallback is limited to Linux and keeps tracking active drags outside the window', () => {
  const wayland = { XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0' };
  assert.equal(companionClickThrough('linux', wayland), false);
  assert.equal(companionClickThrough('linux', { WAYLAND_DISPLAY: 'wayland-0' }), false);
  assert.equal(companionClickThrough('linux', { XDG_SESSION_TYPE: 'x11' }), true);
  for (const platform of ['darwin', 'win32'])
    assert.equal(companionClickThrough(platform, wayland), true);
  let reads = 0,
    clock = 0,
    cursor = { x: 15, y: 25 },
    bounds = { x: 10, y: 20, width: 380, height: 530 };
  const tether = [],
    ignored = [];
  const controller = new PointerController({
    clickThrough: companionClickThrough('linux', wayland),
    now: () => clock,
    window: {
      isDestroyed: () => false,
      isVisible: () => true,
      getBounds: () => bounds,
      getContentBounds: () => bounds,
      setBounds: (value) => {
        bounds = value;
      },
      setIgnoreMouseEvents: (value) => ignored.push(value),
    },
    getRegions: () => ({ controls: [], sprite: { enabled: false } }),
    getMask: () => ({}),
    screen: {
      getCursorScreenPoint: () => {
        reads++;
        return cursor;
      },
    },
    onAvatarTether: (press, point) => {
      if (press) tether.push(point);
    },
  });
  controller.tick(true);
  assert.equal(reads, 0);
  controller.beginWindow();
  cursor = { x: 680, y: 150 };
  controller.tick();
  assert.deepEqual([bounds.x, bounds.y], [675, 145]);
  controller.endWindow();
  controller.avatarPress = { at: clock, point: cursor };
  cursor = { x: 8, y: 750 };
  controller.tick();
  assert.deepEqual(tether, [cursor]);
  clock += 31000;
  controller.tick();
  assert.equal(controller.avatarPress, null);
  assert.deepEqual(ignored, [false]);
  controller.verification = true;
  controller.tick(true);
  assert.deepEqual(ignored, [false]);
});

test('no Capri window code asks Electron to forward mouse movement', () => {
  const folder = new URL('../apps/desktop/main/', import.meta.url);
  const files = readdirSync(folder)
    .filter((name) => name.endsWith('.mjs') && name !== 'mouse-forwarding.mjs')
    .map((name) => new URL(name, folder));
  files.push(new URL('../apps/desktop/main.mjs', import.meta.url));
  assert.ok(files.length > 10);
  for (const file of files)
    assert.doesNotMatch(readFileSync(file, 'utf8'), /forward\s*:\s*true/u, file.pathname);
});

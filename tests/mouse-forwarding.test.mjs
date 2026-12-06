import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  FORWARD_MOUSE,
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

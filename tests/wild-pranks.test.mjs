// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { validateCompanionSettings } from '../apps/desktop/companion-settings.mjs';
import { CursorPrankPreview } from '../apps/desktop/main/cursor-prank-preview.mjs';
import { prankGeometry, WildPranks } from '../apps/desktop/main/wild-pranks.mjs';

const display = { x: -1600, y: -200, width: 1600, height: 900 };

function fixture({ load = async () => {}, random = () => 0 } = {}) {
  const windows = [];
  class Overlay extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.webContents = new EventEmitter();
      this.webContents.setWindowOpenHandler = () => {};
      this.webContents.executeJavaScript = async (source) => {
        this.source = source;
        return true;
      };
      windows.push(this);
    }
    loadURL(url) {
      this.url = url;
      return load();
    }
    setIgnoreMouseEvents(ignored) {
      this.ignoreMouseEvents = ignored;
    }
    showInactive() {
      this.shownWithoutFocus = true;
    }
    isDestroyed() {
      return this.destroyed === true;
    }
    destroy() {
      this.destroyed = true;
      this.emit('closed');
    }
  }
  let time = 0;
  const pranks = new WildPranks({
    BrowserWindow: Overlay,
    screen: {
      getCursorScreenPoint: () => ({ x: -1, y: -199 }),
      getDisplayNearestPoint: () => ({ bounds: display }),
    },
    now: () => time,
    random,
  });
  return { pranks, windows, advance: (ms) => (time += ms) };
}

test('older profiles keep pranks off and settings admit only an explicit boolean', () => {
  assert.equal(validateCompanionSettings({}).wildDesktopPranks, false);
  assert.equal(validateCompanionSettings({ wildDesktopPranks: true }).wildDesktopPranks, true);
  assert.throws(() => validateCompanionSettings({ wildDesktopPranks: 'true' }));
});

test('the decoy stays on the pointer display and travels inward at opposite corners', () => {
  for (const point of [
    { x: -1600, y: -200 },
    { x: -1, y: 699 },
  ]) {
    const { bounds, anchorX, anchorY, dx, dy } = prankGeometry(point, display);
    assert.equal(bounds.x + anchorX, point.x);
    assert.equal(bounds.y + anchorY, point.y);
    assert.ok(bounds.x >= display.x && bounds.x + bounds.width <= 0);
    assert.ok(bounds.y >= display.y && bounds.y + bounds.height <= 700);
    assert.ok(anchorX + dx >= 0 && anchorX + dx < bounds.width);
    assert.ok(anchorY + dy >= 0 && anchorY + dy < bounds.height);
  }
});

test('automatic pranks wait for cooldown and eligibility, then close when disabled', async (t) => {
  const { pranks, windows, advance } = fixture();
  t.after(() => pranks.pause());
  const allowed = () => true;
  pranks.tick(false, () => assert.fail('disabled pranks should not check desktop activity'));
  pranks.tick(true, allowed);
  advance(119_999);
  pranks.tick(true, allowed);
  assert.equal(windows.length, 0);
  advance(1);
  pranks.tick(true, () => false);
  assert.equal(windows.length, 0);
  advance(10_000);
  pranks.tick(true, allowed);
  await new Promise(setImmediate);
  assert.equal(windows.length, 1);
  assert.equal(windows[0].ignoreMouseEvents, true);
  assert.equal(windows[0].options.focusable, false);
  assert.equal(windows[0].shownWithoutFocus, true);
  assert.match(windows[0].source, /"variant":"snatch"/);
  pranks.tick(false);
  assert.equal(windows[0].isDestroyed(), true);
  pranks.tick(true, allowed);
  assert.equal(windows.length, 1);
});

test('an explicit preview works while automatic pranks are off; a stopped load stays hidden', async (t) => {
  const { promise, resolve } = Promise.withResolvers();
  const { pranks, windows } = fixture({ random: () => 0.9, load: () => promise });
  t.after(() => pranks.pause());
  const preview = pranks.play(false, () => true);
  pranks.tick(false);
  resolve();
  assert.equal(await preview, true);
  assert.match(windows[0].source, /"variant":"glitch"/);
  pranks.pause();
  const next = pranks.play(false, () => true);
  pranks.pause();
  assert.equal(await next, false);
  assert.equal(windows[1].shownWithoutFocus, undefined);
  assert.equal(windows[1].isDestroyed(), true);
});

test('cursor prank preview ticks 3-2-1, unregisters Escape before execute, and returns outcome', async () => {
  const events = [];
  const sleeps = [];
  const preview = new CursorPrankPreview({
    sleep: async (ms, signal) => {
      sleeps.push({ ms, aborted: signal.aborted });
      events.push(`sleep:${ms}`);
    },
  });
  assert.equal(preview.running, false);
  const outcome = await preview.run({
    allowed: () => true,
    registerEscape: () => events.push('registerEscape'),
    unregisterEscape: () => events.push('unregisterEscape'),
    onCountdown: (seconds) => events.push(`tick:${seconds}`),
    execute: async ({ signal }) => {
      assert.equal(preview.running, true);
      assert.equal(signal.aborted, false);
      events.push('execute');
      return { moved: true };
    },
  });
  assert.deepEqual(outcome, { moved: true });
  assert.equal(preview.running, false);
  assert.deepEqual(sleeps, [
    { ms: 1000, aborted: false },
    { ms: 1000, aborted: false },
    { ms: 1000, aborted: false },
  ]);
  assert.deepEqual(events, [
    'registerEscape',
    'tick:3',
    'sleep:1000',
    'tick:2',
    'sleep:1000',
    'tick:1',
    'sleep:1000',
    'unregisterEscape',
    'tick:0',
    'execute',
  ]);
});

test('cursor prank preview cancels cleanly when Escape fires during countdown', async () => {
  const events = [];
  let triggerEscape;
  let sleepCount = 0;
  const preview = new CursorPrankPreview({
    sleep: (_ms, signal) => {
      sleepCount++;
      if (sleepCount === 1) return Promise.resolve();
      return new Promise((resolve) => {
        if (signal.aborted) return resolve();
        signal.addEventListener('abort', () => resolve(), { once: true });
        triggerEscape();
      });
    },
  });
  let executed = false;
  const outcome = await preview.run({
    allowed: () => true,
    registerEscape: (cancel) => {
      events.push('registerEscape');
      triggerEscape = cancel;
    },
    unregisterEscape: () => events.push('unregisterEscape'),
    onCountdown: (seconds) => events.push(`tick:${seconds}`),
    execute: async () => {
      executed = true;
      return { moved: true };
    },
  });
  assert.equal(executed, false);
  assert.equal(preview.running, false);
  assert.deepEqual(outcome, {
    moved: false,
    aborted: true,
    code: 'CAPRI_IDLE_CURSOR_ABORTED',
  });
  assert.deepEqual(events, ['registerEscape', 'tick:3', 'tick:2', 'unregisterEscape']);
});

test('cursor prank preview normalizes Escape or rejection during execute', async () => {
  const { promise, resolve } = Promise.withResolvers();
  const preview = new CursorPrankPreview({ sleep: async () => {} });
  let executeSignal;
  const running = preview.run({
    allowed: () => true,
    registerEscape: () => {},
    unregisterEscape: () => {},
    onCountdown: () => {},
    execute: async ({ signal }) => {
      executeSignal = signal;
      await promise;
      return { moved: true };
    },
  });
  await new Promise(setImmediate);
  assert.equal(preview.running, true);
  assert.equal(executeSignal.aborted, false);
  preview.stop();
  assert.equal(executeSignal.aborted, true);
  resolve();
  assert.deepEqual(await running, {
    moved: false,
    aborted: true,
    code: 'CAPRI_IDLE_CURSOR_ABORTED',
  });
  assert.equal(preview.running, false);

  const rejected = await preview.run({
    allowed: () => true,
    registerEscape: () => {},
    unregisterEscape: () => {},
    onCountdown: () => {},
    execute: async () => {
      throw new Error('Computer control cancelled.');
    },
  });
  assert.deepEqual(rejected, {
    moved: false,
    aborted: true,
    code: 'CAPRI_IDLE_CURSOR_ABORTED',
  });
  assert.equal(preview.running, false);
});

test('cursor prank preview aborts when allowed() is revoked during countdown', async () => {
  let allowed = true;
  const ticks = [];
  let unregistered = 0;
  let executed = false;
  const preview = new CursorPrankPreview({
    sleep: async () => {
      if (ticks.length === 2) allowed = false;
    },
  });
  const outcome = await preview.run({
    allowed: () => allowed,
    registerEscape: () => {},
    unregisterEscape: () => {
      unregistered++;
    },
    onCountdown: (seconds) => ticks.push(seconds),
    execute: async () => {
      executed = true;
      return { moved: true };
    },
  });
  assert.deepEqual(ticks, [3, 2]);
  assert.equal(unregistered, 1);
  assert.equal(executed, false);
  assert.equal(preview.running, false);
  assert.deepEqual(outcome, {
    moved: false,
    aborted: true,
    code: 'CAPRI_IDLE_CURSOR_ABORTED',
  });
});

test('cursor prank preview rejects concurrent runs as busy without disturbing the active run', async () => {
  const { promise, resolve } = Promise.withResolvers();
  let sleepCalls = 0;
  const preview = new CursorPrankPreview({
    sleep: async () => {
      sleepCalls++;
      if (sleepCalls === 1) await promise;
    },
  });
  const first = preview.run({
    allowed: () => true,
    registerEscape: () => {},
    unregisterEscape: () => {},
    onCountdown: () => {},
    execute: async () => ({ moved: false, code: 'CAPRI_IDLE_CURSOR_INPUT_IN_USE' }),
  });
  await new Promise(setImmediate);
  assert.equal(preview.running, true);
  let secondRegistered = false;
  let secondExecuted = false;
  const second = await preview.run({
    allowed: () => true,
    registerEscape: () => {
      secondRegistered = true;
    },
    unregisterEscape: () => {},
    onCountdown: () => {},
    execute: async () => {
      secondExecuted = true;
      return { moved: true };
    },
  });
  assert.deepEqual(second, { moved: false, code: 'CAPRI_IDLE_CURSOR_BUSY' });
  assert.equal(secondRegistered, false);
  assert.equal(secondExecuted, false);
  resolve();
  assert.deepEqual(await first, { moved: false, code: 'CAPRI_IDLE_CURSOR_INPUT_IN_USE' });
  assert.equal(preview.running, false);
});

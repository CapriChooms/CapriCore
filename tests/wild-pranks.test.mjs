// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import {
  DEFAULT_WILD_WORK_PROCESSES,
  validateCompanionSettings,
} from '../apps/desktop/companion-settings.mjs';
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
  assert.equal(validateCompanionSettings({}).wildInputPranks, false);
  assert.equal(validateCompanionSettings({ wildInputPranks: true }).wildInputPranks, true);
  assert.throws(() => validateCompanionSettings({ wildInputPranks: 'true' }));
  assert.equal(validateCompanionSettings({}).wildInputPrankIntervalSeconds, 300);
  assert.equal(
    validateCompanionSettings({ wildInputPrankIntervalSeconds: 30 }).wildInputPrankIntervalSeconds,
    30,
  );
  assert.equal(
    validateCompanionSettings({ wildInputPrankIntervalSeconds: 60 }).wildInputPrankIntervalSeconds,
    60,
  );
  assert.equal(
    validateCompanionSettings({ wildInputPrankIntervalSeconds: 1800 })
      .wildInputPrankIntervalSeconds,
    1800,
  );
  assert.equal(
    validateCompanionSettings({ wildInputPrankIntervalSeconds: 7200 })
      .wildInputPrankIntervalSeconds,
    7200,
  );
  for (const invalid of [29, 7201, 120.5, '300', null])
    assert.throws(() => validateCompanionSettings({ wildInputPrankIntervalSeconds: invalid }));

  assert.equal(validateCompanionSettings({}).wildInputProcessAwareness, false);
  assert.equal(
    validateCompanionSettings({ wildInputProcessAwareness: true }).wildInputProcessAwareness,
    true,
  );
  assert.throws(() => validateCompanionSettings({ wildInputProcessAwareness: 'true' }));

  assert.equal(validateCompanionSettings({}).wildInputTriggerMode, 'games_and_idle');
  assert.equal(
    validateCompanionSettings({ wildInputTriggerMode: 'games_only' }).wildInputTriggerMode,
    'games_only',
  );
  assert.equal(
    validateCompanionSettings({ wildInputTriggerMode: 'games_and_idle' }).wildInputTriggerMode,
    'games_and_idle',
  );
  for (const invalid of ['always', '', null, 1])
    assert.throws(() => validateCompanionSettings({ wildInputTriggerMode: invalid }));

  assert.deepEqual(validateCompanionSettings({}).wildInputGameProcesses, []);
  assert.deepEqual(validateCompanionSettings({}).wildInputWorkProcesses, [
    ...DEFAULT_WILD_WORK_PROCESSES,
  ]);
  assert.deepEqual(
    validateCompanionSettings({
      wildInputGameProcesses: ['Valorant.EXE', 'valorant', 'CS2.exe', 'my_game-1.bin'],
    }).wildInputGameProcesses,
    ['valorant', 'cs2', 'my_game-1.bin'],
  );
  assert.deepEqual(
    validateCompanionSettings({
      wildInputWorkProcesses: ['WINWORD.EXE', 'winword', 'Figma.exe'],
    }).wildInputWorkProcesses,
    ['winword', 'figma'],
  );
  assert.throws(() =>
    validateCompanionSettings({
      wildInputGameProcesses: Array.from({ length: 41 }, (_, i) => `game${i}`),
    }),
  );
  assert.throws(() =>
    validateCompanionSettings({
      wildInputWorkProcesses: Array.from({ length: 41 }, (_, i) => `work${i}`),
    }),
  );
  for (const bad of ['bad name', 'a/b', '', 'x'.repeat(61), 42]) {
    assert.throws(() => validateCompanionSettings({ wildInputGameProcesses: [bad] }));
    assert.throws(() => validateCompanionSettings({ wildInputWorkProcesses: [bad] }));
  }
  assert.throws(() => validateCompanionSettings({ wildInputGameProcesses: 'cs2' }));
  assert.throws(() => validateCompanionSettings({ wildInputWorkProcesses: null }));
});

test('CursorPrankPreview ticks 3..0, unregisters Escape before execute, and supports Escape cancellation', async () => {
  const events = [];
  const sleepCalls = [];
  const preview = new CursorPrankPreview({
    countdownMs: 3000,
    sleep: async (ms, signal) => {
      sleepCalls.push(ms);
      return !signal.aborted;
    },
  });

  assert.equal(preview.running, false);
  const result = await preview.run({
    allowed: () => true,
    registerEscape: () => events.push('registerEscape'),
    unregisterEscape: () => events.push('unregisterEscape'),
    onCountdown: (seconds) => events.push(`tick:${seconds}`),
    execute: async ({ signal }) => {
      events.push(`execute:${preview.running}:${signal.aborted}`);
      return { ok: true, played: true };
    },
  });

  assert.deepEqual(result, { ok: true, played: true });
  assert.deepEqual(sleepCalls, [1000, 1000, 1000]);
  assert.deepEqual(events, [
    'registerEscape',
    'tick:3',
    'tick:2',
    'tick:1',
    'tick:0',
    'unregisterEscape',
    'execute:true:false',
  ]);
  assert.equal(preview.running, false);

  // Escape cancellation during countdown aborts, unregisters Escape, and skips execute
  let triggerEscape;
  const cancelEvents = [];
  let pendingSleep;
  const cancelPreview = new CursorPrankPreview({
    countdownMs: 3000,
    sleep: (_ms, signal) =>
      new Promise((resolve) => {
        pendingSleep = () => resolve(true);
        signal.addEventListener('abort', () => resolve(false), { once: true });
      }),
  });

  const cancelRun = cancelPreview.run({
    allowed: () => true,
    registerEscape: (onEscape) => {
      cancelEvents.push('registerEscape');
      triggerEscape = onEscape;
    },
    unregisterEscape: () => cancelEvents.push('unregisterEscape'),
    onCountdown: (seconds) => cancelEvents.push(`tick:${seconds}`),
    execute: async () => assert.fail('cancelled preview must not invoke execute'),
  });

  assert.equal(cancelPreview.running, true);
  assert.deepEqual(
    await cancelPreview.run({
      allowed: () => true,
      execute: async () => assert.fail('overlapping preview must not run'),
    }),
    { ok: false, code: 'CAPRI_CURSOR_PRANK_BUSY' },
  );
  assert.deepEqual(cancelEvents, ['registerEscape', 'tick:3']);
  triggerEscape();
  assert.deepEqual(await cancelRun, {
    ok: false,
    aborted: true,
    code: 'CAPRI_CURSOR_PRANK_ABORTED',
  });
  assert.deepEqual(cancelEvents, ['registerEscape', 'tick:3', 'unregisterEscape']);
  assert.equal(cancelPreview.running, false);
  pendingSleep?.();

  // Mid-countdown allowed() === false also unregisters Escape and aborts
  let allow = true;
  const disallowedEvents = [];
  const disallowedPreview = new CursorPrankPreview({
    countdownMs: 2000,
    sleep: async (_ms, signal) => !signal.aborted,
  });
  const disallowedResult = await disallowedPreview.run({
    allowed: () => allow,
    registerEscape: () => disallowedEvents.push('registerEscape'),
    unregisterEscape: () => disallowedEvents.push('unregisterEscape'),
    onCountdown: (seconds) => {
      disallowedEvents.push(`tick:${seconds}`);
      if (seconds === 1) allow = false;
    },
    execute: async () => assert.fail('disallowed preview must not invoke execute'),
  });
  assert.deepEqual(disallowedResult, {
    ok: false,
    aborted: true,
    code: 'CAPRI_CURSOR_PRANK_ABORTED',
  });
  assert.deepEqual(disallowedEvents, ['registerEscape', 'tick:2', 'tick:1', 'unregisterEscape']);
  assert.equal(disallowedPreview.running, false);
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

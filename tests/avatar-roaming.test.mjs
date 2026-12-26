// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AvatarRoaming,
  chooseRoamingDisplay,
  roamingWindowLandings,
} from '../apps/desktop/avatar-roaming.mjs';
import { avatarDockPoint } from '../apps/desktop/avatar-docking.mjs';
import {
  COMPANION_DEFAULTS,
  validateCompanionSettings,
} from '../apps/desktop/companion-settings.mjs';
import { Preferences } from '../apps/desktop/preferences.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const on = { avatarRoaming: true, avatarRoamIntervalSeconds: 30 };
test('old settings upgrade to opt-in roaming; frequency is bounded and persists', (t) => {
  const defaults = validateCompanionSettings({ wakeSound: 'off' });
  assert.equal(defaults.avatarRoaming, false);
  assert.equal(defaults.avatarRoamWindowEdges, false);
  assert.equal(defaults.avatarRoamCursorPranks, false);
  assert.equal(defaults.avatarRoamMonitors, 'current');
  assert.equal(defaults.avatarRoamIntervalSeconds, 120);
  for (const value of [
    { avatarRoaming: 'yes' },
    { avatarRoamWindowEdges: 'yes' },
    { avatarRoamCursorPranks: 'yes' },
    { avatarRoamMonitors: 'primary' },
    { avatarRoamIntervalSeconds: 29 },
    { avatarRoamIntervalSeconds: 1801 },
    { avatarRoamIntervalSeconds: NaN },
    { avatarRoamIntervalSeconds: 45.5 },
  ])
    assert.throws(() => validateCompanionSettings(value));
  const folder = mkdtempSync(path.join(tmpdir(), 'capri-roaming-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'settings.json');
  const saved = new Preferences(file, COMPANION_DEFAULTS, validateCompanionSettings);
  saved.set({ ...defaults, ...on, avatarRoamMonitors: 'pointer', avatarRoamWindowEdges: true });
  assert.deepEqual(
    new Preferences(file, COMPANION_DEFAULTS, validateCompanionSettings).snapshot(),
    saved.snapshot(),
  );
});

test('active window preference respects monitor restrictions', () => {
  const displays = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const options = { displays, currentId: 1, pointerId: 2, preferredId: 3, random: () => 0 };
  assert.equal(chooseRoamingDisplay({ ...options, mode: 'pointer' }).id, 2);
  assert.equal(chooseRoamingDisplay({ ...options, mode: 'current' }).id, 1);
  assert.equal(chooseRoamingDisplay({ ...options, mode: 'any' }).id, 3);
  assert.equal(
    chooseRoamingDisplay({ ...options, mode: 'current', observed: new Set([1, 3]) }).id,
    3,
  );
});

const roamDisplay = { id: 1, workArea: { x: 0, y: 0, width: 1400, height: 900 } };
const background = { x: 145, y: 190, width: 360, height: 420 };
const foreground = { x: 725, y: 260, width: 420, height: 350, foreground: true };
const roamLayout = {
  windows: [background, foreground],
  display: roamDisplay,
  displayAt: () => roamDisplay.id,
  contact: avatarDockPoint,
  frameFor: () => ({
    anchor: { x: 50, y: 50 },
    visibleBounds: { x: 10, y: 10, width: 80, height: 80 },
  }),
  canvas: { width: 100, height: 100 },
  scale: 100,
  pointer: { x: 680, y: 800 },
  random: () => 0,
};

test('automatic perches prefer the active window and offer a retry on another window', () => {
  const preferred = roamingWindowLandings({ ...roamLayout, preferForeground: true });
  assert.equal(preferred[0].target, foreground);
  assert.ok(preferred.slice(0, 3).every(({ target }) => target === foreground));
  assert.equal(new Set(preferred.slice(0, 3).map(({ dock }) => dock.edge)).size, 3);
  assert.equal(preferred[3].target, background);
  assert.equal(roamingWindowLandings(roamLayout)[0].target, background);
  assert.ok(preferred.length <= 6);
  for (const [random, edge] of [
    [0, 'top'],
    [0.26, 'bottom'],
    [0.51, 'left'],
    [0.76, 'right'],
  ]) {
    const [landing] = roamingWindowLandings({
      ...roamLayout,
      windows: [foreground],
      random: () => random,
    });
    assert.equal(landing.dock.edge, edge);
  }
  assert.ok(
    roamingWindowLandings({ ...roamLayout, topOnly: true }).every(
      ({ dock }) => dock.kind === 'seat' && dock.edge === 'top',
    ),
  );
});

test('automatic perches skip clipped poses, mismatched monitors, the cursor and the last spot', () => {
  const atTop = { ...foreground, y: 3 };
  assert.deepEqual(roamingWindowLandings({ ...roamLayout, windows: [atTop], topOnly: true }), []);
  assert.deepEqual(roamingWindowLandings({ ...roamLayout, displayAt: () => 2 }), []);
  const options = { ...roamLayout, windows: [foreground], topOnly: true };
  const [first] = roamingWindowLandings(options);
  const point = avatarDockPoint(first.target, first.dock);
  for (const extra of [{ pointer: point }, { previous: point }]) {
    const [next] = roamingWindowLandings({ ...options, ...extra });
    assert.notEqual(next.dock.fraction, first.dock.fraction);
  }
});

test('roaming chooses another monitor or follows the pointer without an observation grant', () => {
  const displays = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const choose = (mode, options) =>
    chooseRoamingDisplay({
      mode,
      displays,
      currentId: 1,
      pointerId: 3,
      random: () => 0,
      ...options,
    });
  assert.equal(choose('current'), displays[0]);
  assert.equal(choose('any'), displays[1]);
  assert.equal(choose('any', { random: () => 0.99 }), displays[2]);
  assert.equal(choose('pointer'), displays[2]);
  assert.equal(choose('pointer', { displays: displays.slice(0, 2) }), displays[0]);
  assert.equal(choose('any', { displays: displays.slice(0, 1) }), displays[0]);
  assert.equal(choose('any', { displays: [] }), undefined);
});

test('current or observed mode preserves the existing observation targets', () => {
  const displays = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const observed = new Set([2, 4]);
  const options = { displays, currentId: 1, observed, pointerId: 3, random: () => 0.99 };
  assert.equal(chooseRoamingDisplay({ mode: 'current', ...options }), displays[1]);
  assert.equal(
    chooseRoamingDisplay({ mode: 'current', ...options, observed: new Set([4]) }),
    displays[0],
  );
  // Screen observation permissions do not constrain geometry-only roaming.
  assert.equal(chooseRoamingDisplay({ mode: 'any', ...options }), displays[2]);
  assert.equal(chooseRoamingDisplay({ mode: 'pointer', ...options }), displays[2]);
});

test('changing the monitor preference invalidates a pending move and restarts the interval', () => {
  let now = 0;
  const scheduler = new AvatarRoaming({ now: () => now, random: () => 0 });
  scheduler.postpone(on);
  const ticket = scheduler.revision;
  const follow = { ...on, avatarRoamMonitors: 'pointer' };
  now = 29_000;
  assert.equal(scheduler.current(follow, ticket), false);
  now = 30_000;
  assert.equal(scheduler.due(follow), false);
  now = 59_000;
  assert.equal(scheduler.due(follow), true);
});

test('cursor pranks have their own opt-in and never enable avatar roaming', () => {
  let now = 0;
  const cursor = new AvatarRoaming({
    now: () => now,
    random: () => 0,
    enabledKey: 'avatarRoamCursorPranks',
  });
  const avatar = new AvatarRoaming({ now: () => now, random: () => 0 });
  const settings = { ...on, avatarRoaming: false, avatarRoamCursorPranks: true };
  cursor.due(settings);
  avatar.due(settings);
  now += 30000;
  assert.equal(avatar.due(settings), false);
  assert.equal(cursor.due(settings), true);
  cursor.postpone(settings);
  assert.equal(
    cursor.current({ ...settings, avatarRoamCursorPranks: false }, cursor.revision),
    false,
  );
});
test('enable/disable and interval changes restart the pause instead of teleporting immediately', () => {
  let now = 0;
  const scheduler = new AvatarRoaming({ now: () => now, random: () => 0 });
  assert.equal(scheduler.due({}), false);
  now = 999999;
  assert.equal(scheduler.due({}), false);
  assert.equal(scheduler.due(on), false);
  now += 30000;
  assert.equal(scheduler.due(on), true);
  assert.equal(scheduler.due({ ...on, avatarRoaming: false }), false);
  assert.equal(scheduler.due(on), false);
  now += 30000;
  assert.equal(scheduler.due({ ...on, avatarRoamIntervalSeconds: 1800 }), false);
  now += 1799999;
  assert.equal(scheduler.due({ ...on, avatarRoamIntervalSeconds: 1800 }), false);
  now++;
  assert.equal(scheduler.due({ ...on, avatarRoamIntervalSeconds: 1800 }), true);
});
test('busy interaction, sleep, hidden windows and resume cannot queue a burst of moves', () => {
  let now = 0;
  const scheduler = new AvatarRoaming({ now: () => now, random: () => 0 });
  scheduler.due(on);
  now = 3600000;
  assert.equal(scheduler.due(on, { blocked: true }), false);
  assert.equal(scheduler.due(on), false);
  now += 4999;
  assert.equal(scheduler.due(on), false);
  now++;
  assert.equal(scheduler.due(on), true);
  scheduler.postpone(on);
  assert.equal(scheduler.due(on), false);
  now += 29999;
  assert.equal(scheduler.due(on), false);
  now++;
  assert.equal(scheduler.due(on), true);
});
test('random intervals never exceed the requested movement frequency; manual actions get a cooldown', () => {
  let now = 0;
  const scheduler = new AvatarRoaming({ now: () => now, random: () => 1 });
  scheduler.due(on);
  now = 35999;
  assert.equal(scheduler.due(on), false);
  now++;
  assert.equal(scheduler.due(on), true);
  scheduler.postpone(on, 90000);
  now += 89999;
  assert.equal(scheduler.due(on), false);
  now++;
  assert.equal(scheduler.due(on), true);
});

test('manual placement, disabling or a frequency change invalidate a pending automatic destination', () => {
  const scheduler = new AvatarRoaming({ now: () => 0, random: () => 0 });
  scheduler.postpone(on);
  const ticket = scheduler.revision;
  assert.equal(scheduler.current(on, ticket), true);
  scheduler.postpone(on, 60000);
  assert.equal(scheduler.current(on, ticket), false);
  const next = scheduler.revision;
  assert.equal(scheduler.current({ ...on, avatarRoaming: false }, next), false);
  scheduler.postpone(on);
  assert.equal(
    scheduler.current({ ...on, avatarRoamIntervalSeconds: 120 }, scheduler.revision),
    false,
  );
  scheduler.postpone(on);
  assert.equal(
    scheduler.current({ ...on, avatarRoamWindowEdges: true }, scheduler.revision),
    false,
  );
});

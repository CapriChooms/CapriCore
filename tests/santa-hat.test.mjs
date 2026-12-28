// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCompanionSettings } from '../apps/desktop/companion-settings.mjs';
import {
  configureSantaHat,
  santaHat,
  watchSantaHat,
} from '../apps/desktop/renderer/new-year/santa.mjs';
import { hatSocket } from '../apps/desktop/renderer/new-year/santa-skin.mjs';
import { describeOwnAvatar } from '../apps/desktop/avatar-awareness.mjs';
import { lemonadeDialogue } from '../apps/desktop/lemonade-dialogue.mjs';

test('only visible Capri with a loaded hat and matching frame knows she is wearing it', () => {
  const current = (options = {}) =>
    describeOwnAvatar({
      character: true,
      mode: 'portrait',
      frame: { id: 'happy', pose: 'idle' },
      now: new Date(2026, 11, 24),
      santaHatReady: true,
      ...options,
    });
  assert.equal(current().headwear, 'santa-hat');
  assert.equal(
    current({
      mode: 'desktop',
      frame: { id: 'pose-sit-edge', pose: 'seat' },
      now: new Date(2027, 0, 8, 23, 59),
    }).headwear,
    'santa-hat',
  );
  assert.equal(current({ santaHatReady: false }).headwear, 'none');
  for (const options of [
    { now: new Date(2026, 11, 23, 23, 59) },
    { now: new Date(2027, 0, 9) },
    { characterId: 'johnny' },
    { character: false },
    { frame: { id: 'unknown' } },
    { mode: 'hidden' },
    { mode: 'compact' },
    { mode: 'dialogue' },
  ])
    assert.equal(current(options).headwear, undefined);
  const voice = lemonadeDialogue({
    input: { text: 'Что это у тебя на голове?' },
    history: [],
    persona: 'Capri',
    avatarSelf: current(),
  });
  assert.match(voice.messages[0].content, /wearing a red Santa hat/);
});

test('existing profiles get the hat by default and can independently disable it', () => {
  assert.equal(validateCompanionSettings({ holidayLights: false }).holidaySantaHat, true);
  const saved = validateCompanionSettings({ holidaySantaHat: false, holidaySnow: true });
  assert.equal(validateCompanionSettings(JSON.parse(JSON.stringify(saved))).holidaySantaHat, false);
  assert.equal(saved.holidaySnow, true);
  assert.throws(() => validateCompanionSettings({ holidaySantaHat: 'false' }));
});

test('a running renderer starts and stops the hat at local midnight and respects a pending opt-out', async (t) => {
  const start = new Date(2026, 11, 24).getTime();
  const end = new Date(2027, 0, 9).getTime();
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start - 1 });
  const loads = [];
  globalThis.window = new EventTarget();
  globalThis.document = new EventTarget();
  globalThis.Image = class {
    decode() {
      assert.match(this.src.pathname, /\/new-year\/santa-hat\.svg$/);
      return new Promise((resolve) => loads.push(resolve));
    }
  };
  const visible = [];
  const stop = watchSantaHat(() => visible.push(Boolean(santaHat())));
  t.after(() => {
    stop();
    configureSantaHat(false);
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.Image;
  });
  configureSantaHat(true);
  assert.equal(loads.length, 0);
  t.mock.timers.tick(1);
  assert.equal(loads.length, 1);
  configureSantaHat(false);
  loads[0]();
  await new Promise(setImmediate);
  assert.equal(santaHat(), undefined);
  configureSantaHat(true);
  loads[1]();
  await new Promise(setImmediate);
  assert.ok(santaHat());
  configureSantaHat(false);
  assert.equal(santaHat(), undefined);
  configureSantaHat(true);
  loads[2]();
  await new Promise(setImmediate);
  t.mock.timers.setTime(end - 1);
  window.dispatchEvent(new Event('focus'));
  assert.ok(santaHat());
  t.mock.timers.tick(1);
  assert.equal(santaHat(), undefined);
  assert.deepEqual(visible, [true, false, true, false]);
});

test('Capri expressions, poses and waving frames have sockets, unrelated art does not', () => {
  assert.equal(hatSocket('happy'), hatSocket('neutral'));
  for (const id of ['pose-sit-edge', 'pose-sleep', 'pose-ceiling', 'music-floor'])
    assert.ok(hatSocket(id)?.every(Number.isFinite), id);
  for (let frame = 0; frame < 80; frame++) assert.ok(hatSocket('wave:' + frame));
  assert.equal(hatSocket('unknown'), null);
});

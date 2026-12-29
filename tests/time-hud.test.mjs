// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { TimeService } from '../packages/runtime/src/time/service.mjs';
import { TimeHUD } from '../apps/desktop/renderer/stopwatch-hud.mjs';
import { SETTINGS_SECTIONS } from '../apps/desktop/renderer/settings-registry.mjs';

function fixture(t) {
  let tick = 0;
  const nodes = new Map();
  function element(id) {
    if (!nodes.has(id)) {
      const attributes = new Map();
      nodes.set(id, {
        hidden: true,
        style: {},
        dataset: {},
        textContent: '',
        offsetWidth: 75,
        offsetHeight: 24,
        querySelector: element,
        setAttribute: (key, value) => attributes.set(key, value),
        getAttribute: (key) => attributes.get(key),
        hasAttribute: (key) => attributes.has(key),
        toggleAttribute: (key, on) => (on ? attributes.set(key, '') : attributes.delete(key)),
      });
    }
    return nodes.get(id);
  }
  globalThis.document = Object.assign(new EventTarget(), {
    getElementById: element,
    hidden: false,
  });
  globalThis.innerWidth = 440;
  const opened = [];
  const countdown = element('timer-hud');
  const stopwatch = element('stopwatch-hud');
  const hud = new TimeHUD({
    element: stopwatch,
    countdown,
    now: () => tick,
    api: { openSettings: (id) => opened.push(SETTINGS_SECTIONS.find(([key]) => key === id)?.[2]) },
  });
  const service = new TimeService({
    file: ':memory:',
    monotonic: () => tick,
    now: () => 1800000000000 + tick,
    changed: (objects) => hud.show(objects),
  });
  t.after(() => {
    service.close();
    hud.destroy();
    delete globalThis.document;
    delete globalThis.innerWidth;
  });
  const render = (ms = 0) => {
    tick += ms;
    hud.draw();
    hud.layout(
      true,
      { getBoundingClientRect: () => ({ top: 50, right: 420, height: 240, width: 400 }) },
      true,
    );
    return countdown.hidden ? null : element('.timer-value').textContent;
  };
  const advance = (ms) => {
    tick += ms;
    t.mock.timers.tick(ms);
  };
  return {
    service,
    hud,
    render,
    opened,
    countdown,
    stopwatch,
    more: element('.timer-more'),
    advance,
  };
}

test('avatar countdown tracks service events and opens the timer settings panel', async (t) => {
  const { service, render, countdown, stopwatch, opened } = fixture(t);
  await service.execute('sw', { action: 'stopwatch' });
  await service.execute('r', { action: 'remind', seconds: 30, title: 'Reminder' });
  assert.equal(render(), null);
  const timer = await service.execute('t', { action: 'timer', seconds: 61, title: 'Tea' });
  assert.equal(render(999), '01:01');
  assert.equal(render(1), '01:00');
  assert.equal(stopwatch.textContent, '00:00:01');
  assert.match(countdown.title, /Tea/);
  await countdown.onclick();
  assert.deepEqual(opened, ['time-panel']);
  await service.execute('pause', { action: 'pause', id: timer.id });
  assert.equal(render(8000), '01:00');
  assert.ok(countdown.hasAttribute('data-paused'));
  await service.execute('resume', { action: 'resume', id: timer.id });
  assert.equal(render(59001), '00:01');
  assert.ok(!countdown.hasAttribute('data-paused'));
  assert.equal(render(999), null);
  await service.tick();
  assert.equal(render(), null);
  assert.equal(service.select(timer.id).state, 'due');
});

test('nearest running timer wins, paused time survives and stale IPC cannot undo cancellation', async (t) => {
  const { hud, service, render, more } = fixture(t);
  const short = await service.execute('short', { action: 'timer', seconds: 2 });
  await service.execute('long', { action: 'timer', seconds: 3602 });
  assert.equal(render(), '00:02');
  assert.equal(more.textContent, '+1');
  await service.execute('pause', { action: 'pause', id: short.id });
  assert.equal(render(), '01:00:02');
  assert.equal(render(3602000), '00:02');
  assert.ok(more.hidden);
  await service.tick();
  const pending = Promise.withResolvers();
  hud.api.timeStatus = () => pending.promise;
  const old = service.snapshot();
  const refresh = hud.refresh();
  await service.execute('cancel', { action: 'cancel', id: short.id });
  pending.resolve(old);
  await refresh;
  assert.equal(render(), null);
});

test('idle and paused clocks keep only the recovery sync, without rewriting the selection', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { hud, advance, stopwatch } = fixture(t);
  const paused = { id: 's', kind: 'stopwatch', state: 'paused', elapsedMs: 4567 };
  hud.api.timeStatus = t.mock.fn(async () => [paused]);
  const store = t.mock.method(hud, 'persistSelection', () => {});
  const draw = t.mock.method(hud, 'tick');
  advance(9999);
  assert.equal(draw.mock.callCount(), 0);
  advance(1);
  await Promise.resolve();
  assert.equal(stopwatch.textContent, '00:00:04');
  assert.equal(store.mock.callCount(), 1);
  advance(9999);
  assert.equal(draw.mock.callCount(), 1);
  advance(1);
  await Promise.resolve();
  assert.equal(hud.api.timeStatus.mock.callCount(), 2);
  assert.equal(store.mock.callCount(), 1);
  hud.show([]);
  assert.equal(store.mock.callCount(), 2);
  assert.ok(stopwatch.hidden);
});

test('fractional clocks wake on the next changing digit and catch up after delays', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { hud, advance, stopwatch } = fixture(t);
  hud.show([
    { id: 't', kind: 'timer', state: 'running', remainingMs: 1240.5 },
    { id: 's', kind: 'stopwatch', state: 'running', elapsedMs: 660.5 },
  ]);
  const draw = t.mock.method(hud, 'tick');
  advance(240);
  assert.equal(draw.mock.callCount(), 0);
  assert.equal(hud.value.textContent, '00:02');
  advance(1);
  assert.equal(hud.value.textContent, '00:01');
  assert.equal(stopwatch.textContent, '00:00:00');
  advance(99);
  assert.equal(stopwatch.textContent, '00:00:01');
  advance(4200);
  assert.equal(draw.mock.callCount(), 3);
  assert.equal(hud.hasTimer, false);
  assert.equal(stopwatch.textContent, '00:00:05');
  hud.show([]);
  advance(3000);
  assert.equal(draw.mock.callCount(), 4);
});

test('countdown hands off to the next timer and stops ticking on a paused timer', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { hud, advance, countdown, more } = fixture(t);
  hud.show([
    { kind: 'timer', state: 'running', remainingMs: 2000, title: 'Second' },
    { kind: 'timer', state: 'paused', remainingMs: 4000, title: 'Paused' },
    { kind: 'timer', state: 'running', remainingMs: 500, title: 'First' },
  ]);
  assert.equal(more.textContent, '+2');
  advance(500);
  assert.match(countdown.title, /Second/);
  assert.equal(more.textContent, '+1');
  advance(1500);
  assert.ok(countdown.hasAttribute('data-paused'));
  assert.ok(more.hidden);
  const draw = t.mock.method(hud, 'tick');
  advance(5000);
  assert.equal(draw.mock.callCount(), 0);
  assert.equal(hud.value.textContent, '00:04');
});

test('a tray window can stay document-visible while native timer updates are suspended', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { hud, advance, stopwatch } = fixture(t);
  const value = { id: 's', kind: 'stopwatch', state: 'running', elapsedMs: 2000 };
  hud.show([value]);
  hud.api.timeStatus = t.mock.fn(async () => [{ ...value, elapsedMs: 15000 }]);
  hud.setNativeVisible(false);
  advance(13000);
  assert.equal(stopwatch.textContent, '00:00:02');
  assert.equal(hud.api.timeStatus.mock.callCount(), 0);
  hud.setNativeVisible(true);
  hud.setNativeVisible(true);
  assert.equal(stopwatch.textContent, '00:00:15');
  await Promise.resolve();
  assert.equal(hud.api.timeStatus.mock.callCount(), 1);
  advance(1000);
  assert.equal(stopwatch.textContent, '00:00:16');
});

test('hidden clocks sleep, refresh on return and stop after destruction during IPC', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { hud, advance, stopwatch } = fixture(t);
  const value = { id: 's', kind: 'stopwatch', state: 'running', elapsedMs: 0 };
  hud.show([value]);
  const pending = Promise.withResolvers();
  hud.api.timeStatus = t.mock.fn(() => pending.promise);
  document.hidden = true;
  document.dispatchEvent(new Event('visibilitychange'));
  advance(14000);
  assert.equal(hud.api.timeStatus.mock.callCount(), 0);
  assert.equal(stopwatch.textContent, '00:00:00');
  document.hidden = false;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(stopwatch.textContent, '00:00:14');
  assert.equal(hud.api.timeStatus.mock.callCount(), 1);
  hud.destroy();
  pending.resolve([value]);
  await Promise.resolve();
  document.dispatchEvent(new Event('visibilitychange'));
  advance(15000);
  assert.equal(hud.api.timeStatus.mock.callCount(), 1);
  assert.equal(stopwatch.textContent, '00:00:14');
});

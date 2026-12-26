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
        hasAttribute: (key) => attributes.has(key),
        toggleAttribute: (key, on) => (on ? attributes.set(key, '') : attributes.delete(key)),
      });
    }
    return nodes.get(id);
  }
  globalThis.document = { getElementById: element, addEventListener() {} };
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
  return { service, hud, render, opened, countdown, stopwatch, more: element('.timer-more') };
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

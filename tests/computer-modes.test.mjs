// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { ComputerModes } from '../apps/desktop/renderer/computer-modes.mjs';

function fixture(t) {
  const calls = [];
  const element = () => ({
    hidden: false,
    setAttribute() {},
    append() {},
    before() {},
    querySelector: element,
  });
  const globals = {
    document: { createElement: element },
    localStorage: { getItem: () => 'legacy', setItem: (_, mode) => calls.push(mode) },
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const realtime = {
    card: element(),
    act: async (op) => {
      calls.push(op);
      realtime.state.active = false;
      return realtime.state;
    },
  };
  const task = element();
  const modes = new ComputerModes({
    realtime,
    task,
    ui: { language: 'en', text: (s) => s },
    stopTask: async () => {
      calls.push('stopTask');
      modes.taskActive = false;
    },
    onError: assert.fail,
  });
  return { modes, task, realtime, calls };
}

test('an absent or incomplete host status never exposes a saved classic task form', async (t) => {
  const { modes, task, realtime, calls } = fixture(t);
  for (const state of [undefined, null, {}, { active: false }]) {
    realtime.state = state;
    modes.render();
    assert.equal(task.hidden, true);
    assert.equal(realtime.card.hidden, true);
    assert.equal(modes.buttons.legacy.disabled, true);
    assert.equal(modes.buttons.live.disabled, true);
    await modes.select('legacy');
    await modes.select('live');
  }
  assert.deepEqual(calls, []);
});

test('a stale task flag permits stopping but never exposes classic input on portable hosts', async (t) => {
  const { modes, task, realtime, calls } = fixture(t);
  for (const portable of ['darwin', 'linux']) {
    realtime.state = { available: true, active: false, portable };
    modes.taskActive = true;
    modes.render();
    assert.equal(task.hidden, true);
    assert.equal(realtime.card.hidden, false);
    assert.equal(modes.buttons.legacy.hidden, true);
    await modes.select('legacy');
    assert.equal(modes.buttons.stop.hidden, false);
    await modes.buttons.stop.onclick();
    assert.equal(modes.buttons.stop.hidden, true);
  }
  assert.deepEqual(calls, ['stopTask', 'stopTask']);
});

test('a confirmed desktop host restores the saved page and stops only the outgoing mode', async (t) => {
  const { modes, task, realtime, calls } = fixture(t);
  realtime.state = { available: true, active: false };
  modes.render();
  assert.equal(task.hidden, false);
  assert.equal(realtime.card.hidden, true);
  modes.taskActive = true;
  modes.render();
  await modes.select('live');
  assert.equal(task.hidden, true);
  assert.equal(realtime.card.hidden, false);
  realtime.state.active = true;
  modes.render();
  await modes.select('legacy');
  assert.equal(task.hidden, false);
  assert.equal(realtime.card.hidden, true);
  assert.deepEqual(calls, ['stopTask', 'live', 'stop', 'legacy']);
});

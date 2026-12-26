// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { PointerHistory } from '../apps/desktop/computer-pointer-history.mjs';

function run() {
  let index = 0;
  const history = new PointerHistory();
  const progress = () => index;
  const next = () => index++;
  const inspect = (selected, windowId = '1') =>
    history.inspect({
      view: { window: { windowId, processId: '11', startedAtTicks: '112' }, targets: [selected] },
      selected,
      step: { action: 'click' },
      previous: { ok: true, action: 'click', windowId: '1' },
      progress,
    });
  const click = (selected, ok = true) => history.record(inspect(selected), ok, progress);
  return { click, inspect, next };
}

test('re-observing a selected tab with a new title cannot click it again, but returning is legitimate', () => {
  const { click, inspect, next } = run();
  const target = {
    targetId: 'a',
    role: 'ControlType.TabItem',
    position: [100, 12],
    selected: false,
    untrustedLabel: 'Report',
  };
  const current = { ...target, selected: true, targetId: 'b', untrustedLabel: 'Report — live' };
  click(target);
  assert.equal(inspect(current).blocked, 'selection');
  assert.equal(inspect(current, '4').blocked, false);
  assert.equal(inspect({ ...current, selected: false }).blocked, false);
  next();
  assert.equal(inspect(current).blocked, false);
});

test('one switch receipt per checkpoint even when the pointer or focus changes', () => {
  const { click, inspect, next } = run();
  const field = {
    role: 'ControlType.CheckBox',
    position: [10, 20],
    toggled: 0,
    untrustedLabel: 'Show totals',
  };
  click(field, false);
  assert.equal(inspect(field).blocked, false);
  click(field);
  const updated = { ...field, position: [20, 20], focused: true, toggled: 1 };
  assert.equal(inspect(updated).blocked, 'toggle');
  assert.equal(inspect({ ...updated, untrustedLabel: 'Comments' }).blocked, false);
  next();
  assert.equal(inspect(updated).blocked, false);
});

test('ordinary repeated clicks are distinct from a replay of a state change', () => {
  const { click, inspect } = run();
  const key = { role: 'ControlType.Button', position: [10, 20], untrustedLabel: 'Two' };
  click(key);
  const next = inspect({ ...key, hovered: true });
  assert.equal(next.blocked, false);
  assert.equal(next.repeated, true);
  assert.equal(next.sameScreen, true);
});

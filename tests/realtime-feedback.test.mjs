// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { LiveFeedback, needsManualInput } from '../apps/desktop/realtime/task-feedback.mjs';
import { makeView } from '../apps/desktop/realtime/instant.mjs';
import { desktopCommand } from '../apps/desktop/realtime/routing.mjs';
import { isBrowser, instantCommand } from '../apps/desktop/realtime/commands.mjs';
import { needsConfirmation } from '../apps/desktop/realtime/targets.mjs';

test('same screen after a click or Return cannot prove success or authorize replay', () => {
  const feedback = new LiveFeedback();
  const view = {
    targets: [
      { targetId: 'new', untrustedLabel: 'Apply' },
      { targetId: 'other', untrustedLabel: 'Preview' },
    ],
  };
  const click = { action: 'click', targetId: 'new' };
  const enter = { action: 'press_keys', keys: ['ENTER'] };
  const previous = { ok: true, before: 'a' };
  feedback.observe('a', previous, { action: 'click', target: 'Apply' });
  assert.match(feedback.hint, /No visible change/);
  assert.ok(feedback.rejects(click, view));
  assert.ok(!feedback.rejects({ ...click, targetId: 'other' }, view));
  feedback.observe('a', null);
  assert.ok(feedback.rejects({ action: 'finish' }, view));
  feedback.observe('b', null);
  assert.ok(!feedback.rejects({ action: 'finish' }, view));
  feedback.observe('a', previous, enter);
  assert.ok(feedback.rejects(enter, view));
  assert.ok(!feedback.rejects({ action: 'press_keys', keys: ['TAB'] }, view));
});

test('sensitive shortcuts and dialog confirmations cannot be self-approved by a generated plan', () => {
  const view = { window: { modal: true }, targets: [{ targetId: 'ok', untrustedLabel: 'OK' }] };
  for (const keys of [
    ['CTRL', 'W'],
    ['F4', 'ALT'],
    ['CTRL', 'F4'],
    ['WIN', 'L'],
    ['CTRL', 'Q'],
    ['WIN', 'R'],
    ['ENTER'],
  ])
    assert.ok(needsManualInput({ action: 'press_keys', keys }, view));
  const click = { action: 'click', targetId: 'ok' };
  assert.ok(needsManualInput(click, view));
  assert.ok(needsConfirmation({ operation: 'invoke' }, { label: 'OK' }, false, false, view));
  view.window.modal = false;
  view.targets[0].untrustedLabel = 'Отправить';
  assert.ok(needsManualInput(click, view));
  const edit = { focused: true, editable: true };
  view.targets.push(edit);
  const enter = { action: 'press_keys', keys: ['ENTER'] };
  assert.ok(needsManualInput(enter, view));
  edit.browserSearch = true;
  assert.ok(!needsManualInput(enter, view));
  assert.ok(!needsManualInput({ action: 'press_keys', keys: ['CTRL', 'TAB'] }, view));
});

test('reject duplicate identities in an actionable live view', () => {
  const base = {
    ok: true,
    windowId: '1',
    processId: '2',
    startedAtTicks: '345',
    stamp: 'a'.repeat(64),
  };
  for (const controls of [[{ id: 'one' }, { id: 'one' }], [{ id: '' }], [{}]])
    assert.throws(() => makeView({ ...base, controls }), { code: 'COMPUTER_TARGET_STALE' });
});

test('quick commands use complete phrases and preserve spoken scroll amounts', () => {
  for (const file of ['torbrowser.exe', 'mullvadbrowser.exe', 'chromium.exe', 'zen.exe'])
    assert.ok(isBrowser(file));
  for (const file of ['tor.exe', 'code.exe', 'notfirefox.exe', 'zen.exe.bat'])
    assert.ok(!isBrowser(file));
  assert.equal(instantCommand('Abre una nueva pestaña').kind, 'newTab');
  for (const [text, amount] of [
    ['Scroll down by two steps', -2],
    ['Прокрути вверх на пять делений', 5],
    ['Scroll down by ten notches', -10],
  ]) {
    assert.equal(instantCommand(text).amount, amount);
    const cmd = desktopCommand(text);
    assert.equal((cmd?.steps?.[0] ?? cmd)?.amount, amount, text);
  }
  for (const text of [
    'scroll down by 50 steps',
    'scroll up two and post',
    'не отмени задачу',
    'write "cancel the task"',
  ])
    assert.notEqual(desktopCommand(text)?.kind, 'cancelTask');
});

test('distinct refused actions share a single limit and successful dispatch resets it', () => {
  const feedback = new LiveFeedback();
  const run = (action, before, after = before) => {
    feedback.proposed({ action }, before);
    return feedback.stalled(after);
  };
  assert.equal(run('click', 0), false);
  assert.equal(run('press_keys', 0), false);
  assert.equal(run('click', 0, 1), false);
  assert.equal(run('click', 1), false);
  assert.equal(run('wait', 1), false);
  assert.equal(run('enter_text', 1), false);
  assert.equal(run('observe', 1), false);
  assert.equal(run('press_keys', 1), true);
});

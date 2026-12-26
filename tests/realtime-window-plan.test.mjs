// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  startsInWindow,
  windowSchema,
  namedStepsExhausted,
} from '../apps/desktop/realtime/window-plan.mjs';
test('page tasks may bind only to a unique native page action, not browser chrome or duplicate labels', () => {
  const goal = 'Start the survey. Then select the dates.';
  const button = { role: 'ControlType.Button', pageContent: true, untrustedLabel: 'Start survey' };
  const starts = (...targets) =>
    startsInWindow(goal, { window: { browserExecutable: 'chrome.exe' }, targets });
  assert.equal(starts(button), true);
  assert.equal(starts({ ...button, pageContent: false }), false);
  assert.equal(starts({ ...button, surface: 'taskbar' }), false);
  assert.equal(starts(button, button), false);
});
test('ordered named steps cap clicks across UI languages, and cannot add permissions or prove success', () => {
  const clicks = ['Начать опрос', 'Выбрать даты'].map((target) => ({
    action: 'click',
    target,
    ok: true,
  }));
  const goal = 'Start the survey. Then select the dates.';
  assert.equal(namedStepsExhausted(goal, clicks.slice(0, 1)), false);
  assert.equal(namedStepsExhausted(goal, clicks), true);
  assert.equal(namedStepsExhausted('Finish this survey for me', clicks), false);
  assert.equal(
    namedStepsExhausted('Start the survey and take it through to the final summary', clicks),
    false,
  );
  const schema = {
    anyOf: ['click', 'open_url', 'launch', 'press_keys', 'finish', 'ask_user'].map((action) => ({
      properties: { action: { const: action } },
      required: ['action'],
    })),
  };
  const actions = (actualSteps) =>
    windowSchema(schema, { originalOwnerGoal: goal, actualSteps }).anyOf.map(
      (b) => b.properties.action.const,
    );
  assert.deepEqual(actions([]), ['click', 'finish', 'ask_user']);
  assert.deepEqual(actions(clicks), ['finish', 'ask_user']);
});

test('a fresh section receipt can remove input but cannot approve a result', () => {
  const schema = {
    anyOf: ['click', 'finish', 'ask_user', 'observe'].map((action) => ({
      properties: { action: { const: action } },
      required: ['action'],
    })),
  };
  const receipt = { role: 'ControlType.Text', untrustedLabel: 'Preferences' };
  const state = {
    originalOwnerGoal: 'Ouvre la page des préférences',
    requestedSection: 'préférences',
    actualSteps: [{ action: 'click', target: 'Settings', ok: true }],
    currentObservation: { window: {}, targets: [receipt] },
    observedChanges: ['Preferences'],
  };
  const actions = (patch) =>
    windowSchema(schema, { ...state, ...patch }).anyOf.map((b) => b.properties.action.const);
  assert.deepEqual(actions({}), ['finish', 'ask_user', 'observe']);
  const selected = { ...receipt, role: 'ControlType.TabItem', selected: true };
  assert.deepEqual(
    actions({
      actualSteps: [],
      observedChanges: [],
      currentObservation: { window: {}, targets: [selected] },
    }),
    ['finish', 'ask_user', 'observe'],
  );
  for (const patch of [
    { requestedSection: undefined },
    { observedChanges: [] },
    { actualSteps: [{ action: 'click', target: 'Settings', ok: false }] },
    { actualSteps: [{ action: 'click', target: 'Other', ok: true }] },
    { currentObservation: { window: {}, targets: [{ ...receipt, role: 'ControlType.Button' }] } },
    { currentObservation: { window: {}, targets: [{ ...receipt, surface: 'taskbar' }] } },
    { currentObservation: { window: { browserExecutable: 'browser' }, targets: [selected] } },
    { currentObservation: { window: {}, targets: [] } },
  ])
    assert.ok(actions(patch).includes('click'), JSON.stringify(patch));
});

test('the first destination of a compound goal cannot stand in for the whole task', async () => {
  const { liveSectionRequest } = await import('../apps/desktop/realtime/routing.mjs');
  for (const [goal, name, sectionOnly] of [
    ['Go to the Project Hub library.', 'Project Hub', true],
    ['Open the Project Hub library.', 'Project Hub', true],
    ['Go to the library in Project Hub, then select previews.', 'Project Hub', false],
    ['Перейди в библиотеку и выбери игру.', undefined, false],
    ['Open my settings and tell me the current language.', undefined, false],
    ['Go to the downloads.', undefined, true],
  ]) {
    const request = liveSectionRequest(goal, true);
    assert.equal(request?.opening?.name, name, goal);
    assert.equal(request?.only, sectionOnly, goal);
  }
});

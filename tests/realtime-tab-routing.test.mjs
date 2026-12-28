// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopCommand, modelRoute } from '../apps/desktop/realtime/routing.mjs';
import { mentionsTab, tabPosition } from '../apps/desktop/realtime/navigation.mjs';

const route = (goal, intent, target = '') =>
  modelRoute({
    goal,
    signal: new AbortController().signal,
    valid: () => true,
    onEvent() {},
    interpret: async () => ({ intent, target, reply: '' }),
  });

test('an absolute edge differs from moving one tab or counting from the right', async () => {
  for (const [goal, index] of [
    ['Хочу попасть на крайнюю вкладку справа.', -1],
    ['Хочу открыть самую левую вкладку.', 1],
    ['Show the far right tab', -1],
    ['Take me to the leftmost tab', 1],
  ]) {
    assert.equal(tabPosition(goal), index, goal);
    assert.deepEqual((await route(goal, 'selectPosition')).steps, [{ kind: 'tab', index }], goal);
  }
  for (const goal of [
    'Move one tab left',
    'Переместись на одну вкладку правее',
    'Go to the second tab from the right',
    'Открой вторую вкладку с конца',
  ]) {
    assert.equal(tabPosition(goal), null, goal);
  }
});

test('title selection must be rooted in the original utterance and a real tab request', async () => {
  const spoken = 'Хочу увидеть зелёную вкладку';
  assert.deepEqual((await route(spoken, 'selectTitle', 'зелёную вкладку')).steps, [
    { kind: 'tab', name: 'зелёную' },
  ]);
  assert.notEqual((await route(spoken, 'selectTitle', 'синюю')).kind, 'navigation');
  assert.equal(mentionsTab('Type "show the blue tab" into Notes'), false);
  assert.notEqual((await route('Show the blue button', 'selectTitle', 'blue')).kind, 'navigation');
});

test('a command scoped to a tab retains its action, including after misclassification', async () => {
  const goal = 'В первой вкладке нажми на продолжить.';
  for (const intent of ['nextTab', 'windowTask', 'selectPosition']) {
    const plan = await route(goal, intent);
    assert.deepEqual(plan.steps, [{ kind: 'tab', index: 1 }], intent);
    assert.equal(plan.follow.command.kind, 'invoke');
    assert.equal(plan.follow.command.label, 'продолжить');
    assert.equal(plan.follow.command.review, true);
  }
  assert.equal((await route(goal, 'ignore')).kind, 'ignore');
});

test('explicit retractions stop both local and model-selected navigation', async () => {
  for (const goal of ['Next tab, never mind.', 'Открой вторую вкладку, я передумал.']) {
    assert.equal(desktopCommand(goal), null);
    assert.deepEqual(await route(goal, 'nextTab'), { kind: 'notice', key: 'noAction' });
  }
});

test('a recipient belongs to the navigation verb, not the title or ordinal', () => {
  for (const [goal, target] of [
    ['Show me the last tab', { index: -1 }],
    ['Show me the Green tab', { name: 'green' }],
    ['Покажи мне первую вкладку', { index: 1 }],
    ['Покажи мне зелёную вкладку', { name: 'зеленую' }],
    ['Open tab named me', { name: 'me' }],
  ]) {
    assert.deepEqual(desktopCommand(goal)?.steps, [{ kind: 'tab', ...target }], goal);
  }
});


// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { ComputerControl } from '../apps/desktop/computer-control.mjs';
import { computerPlanner } from '../apps/desktop/computer-planner.mjs';
import { matchesPlannerSchema } from '../apps/desktop/planner-json.mjs';
import { pointerArea } from '../apps/desktop/realtime/pointer-position.mjs';
import { desktopTask } from '../apps/desktop/realtime/task.mjs';

const rect = { x: -1200, y: 120, width: 900, height: 600 };
const frame = {
  ...rect,
  ok: true,
  liveChecked: true,
  windowId: '4',
  processId: '10',
  startedAtTicks: '100',
  executable: 'Example.exe',
  untrustedTitle: 'Example',
  untrustedControls: [],
  displayBounds: { x: -1600, y: 0, width: 1600, height: 900 },
  cursor: { x: -450, y: 300 },
};
const center = { relativeTo: 'display', x: 50, y: 50 };
async function observe(t, changes = {}) {
  const view = { ...frame, ...changes };
  const commands = [];
  let stale = false;
  const control = new ComputerControl({
    allowed: () => true,
    canStart: () => true,
    registerEscape: () => true,
    unregisterEscape() {},
    showBorder() {},
    hideBorder() {},
    liveObservation: true,
    visionAvailable: () => false,
    pinObservation: async () => () => {
      if (stale) throw Error('Foreground changed');
    },
    bridge: async (command) => {
      if (command.action === 'computer_state') return view;
      commands.push(command);
      view.cursor = { x: command.x, y: command.y };
      return { ok: true };
    },
  });
  t.after(() => control.stop());
  await control.begin('move the cursor');
  const read = () =>
    control.execute({ action: 'observe', vision: false }, undefined, { windowOnly: true });
  const currentObservation = await read();
  const action = {
    action: 'move_pointer',
    pointerPosition: center,
    observationId: currentObservation.observationId,
    targetId: currentObservation.targets.find((t) => t.actionRole === 'pointerArea')?.targetId,
  };
  return {
    control,
    commands,
    read,
    currentObservation,
    action,
    change: () => {
      stale = true;
    },
  };
}

test('a live window can move to a relative display point without a visible control or button input', async (t) => {
  const { currentObservation, control, commands, read } = await observe(t);
  const plan = computerPlanner({
    url: 'http://127.0.0.1:8805',
    model: 'test',
    fetchImpl: async (_, { body }) => {
      const { messages, format } = JSON.parse(body);
      const targets = JSON.parse(messages[1].content).currentObservation.targets;
      const area = targets.find((t) => t.role === 'pointerArea');
      assert.deepEqual(area.allowed, ['move_pointer']);
      const step = {
        action: 'move_pointer',
        targetId: area.targetId,
        pointerPosition: center,
        summary: 'Move',
      };
      assert.ok(matchesPlannerSchema(step, format));
      for (const change of [
        { action: 'click' },
        { pointerPosition: { ...center, y: -1 } },
        { pointerPosition: { ...center, x: 101 } },
        { button: 'left' },
        { pointerPosition: undefined },
      ])
        assert.ok(!matchesPlannerSchema({ ...step, ...change }, format));
      return Response.json({ done: true, message: { content: JSON.stringify(step) } });
    },
  });
  const step = await plan.inWindow(
    {
      originalOwnerGoal: 'Перемести курсор в центр монитора',
      currentObservation,
      actualSteps: [],
    },
    { live: true },
  );
  await control.execute({ ...step, observationId: currentObservation.observationId });
  assert.deepEqual(
    commands.map(({ action, x, y, observedWindowBounds }) => [action, x, y, observedWindowBounds]),
    [['computer_pointer', -800, 450, rect]],
  );
  assert.ok(!('button' in commands[0]) && !('clickCount' in commands[0]));
  assert.match((await read()).targets[0].untrustedValue, /display 50%, 50%/);
});

test('relative movement cannot cross out of the window, change focus, drag, scroll or click', async (t) => {
  const { control, action, commands, change } = await observe(t);
  assert.ok(action.targetId);
  for (const fields of [
    { action: 'click' },
    { action: 'scroll', amount: 1 },
    { action: 'enter_text', text: 'X' },
    { action: 'drag', toTargetId: action.targetId },
    { button: 'right' },
    { clickCount: 2 },
    { pointerPosition: { ...center, x: 0 } },
    { pointerPosition: { ...center, y: Infinity } },
    { pointerPosition: { ...center, relativeTo: 'other' } },
    { pointerPosition: null },
    { observationId: 'old' },
    { targetId: 'other' },
  ])
    await assert.rejects(control.execute({ ...action, ...fields }));
  change();
  await assert.rejects(control.execute(action), /Foreground changed/);
  assert.deepEqual(commands, []);
});

test('no geometry on protected surfaces or browser chrome, and browser moves stay within the page', async (t) => {
  for (const patch of [
    { modal: true },
    { sensitive: true },
    { pointerConfined: true },
    { liveChecked: false },
    { cursor: undefined },
    { displayBounds: null },
  ])
    assert.equal(pointerArea({ ...frame, ...patch }, false), undefined);
  assert.equal(pointerArea(frame, true), undefined);
  const { control, action, commands } = await observe(t, {
    executable: 'chrome.exe',
    untrustedControls: [
      {
        type: 'ControlType.Document',
        id: 'doc',
        browserDocumentAddress: true,
        bounds: { ...rect, y: 210, height: 510 },
      },
    ],
  });
  const move = (y) =>
    control.execute({ ...action, pointerPosition: { relativeTo: 'window', x: 50, y } });
  await assert.rejects(move(10), /outside/);
  await move(50);
  assert.deepEqual(
    commands.map((c) => [c.x, c.y]),
    [[-750, 420]],
  );
});

test('a live pointer task observes the actual cursor before finishing', async (t) => {
  const view = { ...frame };
  const inputs = [];
  const control = new ComputerControl({
    allowed: () => true,
    canStart: () => false,
    registerEscape: () => true,
    unregisterEscape() {},
    showBorder() {},
    hideBorder() {},
    visionAvailable: () => false,
    bridge: async (command) => {
      if (command.action === 'computer_state') return view;
      inputs.push(command);
      view.cursor = { x: command.x, y: command.y };
      return { ok: true };
    },
  });
  t.after(() => control.stop());
  const capability = {
    desktop: true,
    mode: 'live',
    valid: () => true,
    waitForSpeech: async () => {},
    observation: { pin: async () => () => {}, readState: async () => view },
  };
  const signal = new AbortController().signal;
  await control.beginRealtime(capability, signal);
  const decisions = [];
  const plan = computerPlanner({
    url: 'http://127.0.0.1:8805',
    model: 'test',
    fetchImpl: async (_, { body }) => {
      const { messages } = JSON.parse(body);
      const { currentObservation } = JSON.parse(messages[1].content);
      const area = currentObservation.targets.find((t) => t.role === 'pointerArea');
      decisions.push(area?.value);
      const answer = { summary: 'Position reached', evidence: area?.value };
      const decision = !inputs.length
        ? {
            action: 'move_pointer',
            targetId: area.targetId,
            pointerPosition: center,
            summary: 'Move',
          }
        : messages[0].content.includes('Independently verify')
          ? { complete: true, ...answer }
          : { action: 'finish', ...answer };
      return Response.json({ done: true, message: { content: JSON.stringify(decision) } });
    },
  });
  const result = await desktopTask(
    control,
    capability,
    'Move the pointer to the center of the screen',
    signal,
    { plan, maxDecisions: 4, applications: { operation: (_, args, run) => run() } },
    undefined,
    { withinWindow: true },
  );
  assert.equal(result.ok, true, JSON.stringify({ result, decisions, inputs }));
  assert.deepEqual(
    inputs.map((i) => i.action),
    ['computer_pointer'],
  );
  assert.match(decisions.at(-1), /display 50%, 50%/);
});

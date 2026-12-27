// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chooseVisible,
  positionRequest,
  selectionRequest,
  visibleChoices,
} from '../apps/desktop/realtime/control-choice.mjs';
import { confirmedCaption, frameText } from '../apps/desktop/realtime/live-vision.mjs';
import { nativeChannel, activateVisible } from '../apps/desktop/realtime/visible-control.mjs';
import { TurnScope } from '../apps/desktop/realtime/surfaces.mjs';
import { taskOrigin } from '../apps/desktop/realtime/turn-origin.mjs';
import { computerPlanner } from '../apps/desktop/computer-planner.mjs';

const signal = new AbortController().signal;
const item = (name, x, y, extra = {}) => ({
  targetId: 'target-' + name,
  role: 'ControlType.Hyperlink',
  clickKind: 'control',
  untrustedLabel: name,
  position: { x, y },
  pageContent: true,
  ...extra,
});
const binding = { windowId: '45', processId: '71', startedAtTicks: '222' };
const view = {
  window: { ...binding, browserExecutable: 'chrome.exe' },
  targets: [
    item('Gamma', 80, 54),
    item('Alpha', 20, 55),
    item('Beta', 50, 54),
    item('North', 20, 34),
    item('South', 50, 34),
  ],
};
const ask = (description) => ({ spoken: true, description, binding });
const group = async ({ items }) => items.find((i) => i.labels.join(',') === 'Alpha,Beta,Gamma')?.id;
test('spoken positions count visual peers across languages and traversal orders', async () => {
  for (const [text, name] of [
    ['the third result', 'Gamma'],
    ['второе изображение', 'Beta'],
    ['primera opción', 'Alpha'],
    ['letzte Karte', 'Gamma'],
    ['last recording', 'Gamma'],
  ]) {
    const hit = await chooseVisible(view, ask(text), group, signal);
    assert.equal(hit?.untrustedLabel, name);
  }
  assert.equal(positionRequest('first panel and second row'), undefined);
  assert.equal(positionRequest('model 2077'), undefined);
  assert.equal(await chooseVisible(view, ask('fourth entry'), group, signal), undefined);
});
test('incomplete or protected surfaces never go to the selector', async () => {
  const reject = () => assert.fail('unexpected inference');
  for (const window of [
    { modal: true },
    { sensitive: true },
    { loading: true },
    { controlsTruncated: true },
    { applicationKind: 'discord' },
  ]) {
    assert.equal(
      await chooseVisible({ ...view, window }, ask('second tile'), reject, signal),
      undefined,
    );
  }
  for (const change of [
    { editable: true },
    { surface: 'tray' },
    { browserAddress: true },
    { truncated: true },
    { pageContent: false },
    { position: { x: -1, y: 20 } },
    { clickKind: 'text' },
    { duplicateCaption: true },
    { browserDocumentAddress: true },
  ]) {
    assert.deepEqual(visibleChoices({ ...view, targets: [item('x', 1, 1, change)] }), []);
  }
});
test('only observed ids are valid, cancellation wins and a protected item keeps its place', async () => {
  for (const bad of [0, 999, -1, 1.1, '1', { x: 0, y: 0 }])
    assert.equal(await chooseVisible(view, ask('second tile'), async () => bad, signal), undefined);
  const abort = new AbortController();
  await assert.rejects(
    chooseVisible(
      view,
      ask('second tile'),
      async () => {
        abort.abort();
        return 1;
      },
      abort.signal,
    ),
    { name: 'AbortError' },
  );
  const targets = [item('A', 1, 1), item('Delete entry', 25, 1), item('C', 50, 1)];
  assert.equal(
    await chooseVisible({ ...view, targets }, ask('second entry'), async () => 1, signal),
    undefined,
  );
  assert.equal(
    await chooseVisible({ ...view, targets }, ask('third entry'), async () => 1, signal),
    targets[2],
  );
  assert.equal(
    await chooseVisible(
      { ...view, targets: [item('A', 1, 1), item('A', 25, 1)] },
      ask('A'),
      async () => 1,
      signal,
    ),
    undefined,
  );
});
test('vertical lists use screen order and projection omits unrelated page data', async () => {
  const targets = [item('Bottom', 9, 60), item('Top', 8, 20, { untrustedValue: 'private input' })];
  const hit = await chooseVisible(
    { ...view, targets },
    ask('second option'),
    async (request) => {
      const { messages, format } = selectionRequest(request);
      assert.deepEqual(format.properties.choice.enum, [0, 1]);
      assert.deepEqual(request.items[0].labels, ['Top', 'Bottom']);
      assert.equal(request.items[0].axis, 'column');
      assert.doesNotMatch(JSON.stringify(messages), /private input|target-Top/);
      return 1;
    },
    signal,
  );
  assert.equal(hit, targets[0]);
});
test('retry a malformed read with a constrained choice, never accept model-authored coordinates', async () => {
  const answers = ['{', '{"choice":1}'];
  const plan = computerPlanner({
    url: 'http://127.0.0.1:8805/api/chat',
    local: true,
    params: {},
    model: 'test',
    fetchImpl: async () => Response.json({ message: { content: answers.shift() }, done: true }),
  });
  const request = { items: [{ id: 1, labels: ['Go'] }], subject: 'Go' };
  assert.equal(await plan.selectVisible(request, signal), 1);
  assert.equal(answers.length, 0);
  answers.push('{"choice":1,"x":1}', '{"choice":1,"y":1}');
  await assert.rejects(plan.selectVisible(request, signal), { code: 'COMPUTER_PLAN_SCHEMA' });
});
test('native text requires independent same-frame OCR, scaled once and without dropping words', async () => {
  const native = {
    executable: 'Editor.exe',
    liveChecked: true,
    untrustedControls: [
      { type: 'ControlType.Text', clickKind: 'text', x: 160, y: 120, untrustedName: 'Resume' },
    ],
  };
  const input = {
    native,
    bounds: { x: 100, y: 100, width: 200, height: 100 },
    width: 100,
    height: 50,
    ocrWidth: 200,
    ocrHeight: 100,
    ocrPng: Buffer.from('raw'),
    signal,
  };
  const request = { ...ask('Resume'), label: 'Resume' };
  const token = { text: 'Resume', x: 40, y: 10, width: 40, height: 20 };
  let reads = 0;
  const read = frameText(input, async (png) => {
    assert.equal(png, input.ocrPng);
    reads++;
    return [[{ ...token, text: '»' }, token]];
  });
  const result = await confirmedCaption(input, request, read);
  assert.deepEqual(result.targets, [{ label: 'Resume', role: 'button', x: 30, y: 10 }]);
  await read(null, signal);
  assert.equal(reads, 1);
  assert.equal(
    await confirmedCaption(input, request, async () => [[{ ...token, text: 'Never' }, token]]),
    undefined,
  );
  native.untrustedControls[0].x += 40;
  assert.equal(await confirmedCaption(input, request, read), undefined);
  native.executable = 'chrome.exe';
  assert.equal(await confirmedCaption(input, request, () => assert.fail()), undefined);
});
test('partial native UI falls back to vision before the only input, never after it', async () => {
  const actions = [];
  const control = {
    session: { target: binding },
    begin: async () => {},
    execute: async (action, s, options) => {
      actions.push(action.action);
      if (action.action === 'click') {
        assert.equal(action.observationId, 'new');
        return { ok: false };
      }
      if (options.preferNative)
        return { window: binding, targets: [], visionStatus: 'native', observationId: 'old' };
      return {
        window: binding,
        screenAvailable: true,
        targets: [item('Resume', 30, 20, { role: 'button', source: 'vision' })],
        observationId: 'new',
      };
    },
  };
  await activateVisible(
    control,
    { ...ask('Resume'), label: 'Resume' },
    { waitForSpeech: async () => {} },
    signal,
    'en',
    { operation: (_, args, run) => run() },
  );
  assert.deepEqual(actions, ['observe', 'observe', 'click']);
});
test('spoken visual choices distinguish fields and buttons and cannot write to browser chrome', async () => {
  const field = item('Поиск', 50, 20, {
    source: 'vision',
    actionRole: 'field',
    clickKind: 'visual',
  });
  const button = item('Поиск', 80, 20, {
    source: 'vision',
    actionRole: 'button',
    clickKind: 'visual',
  });
  const window = { ...view.window, controlsTruncated: true };
  const current = { window, screenAvailable: true, targets: [field, button] };
  const type = { ...ask('Search box'), label: 'Search box', entry: 'hello' };
  const select = async (proposal) => {
    assert.equal(JSON.stringify(proposal).includes('hello'), false);
    return 1;
  };
  assert.equal(await chooseVisible(current, type, select, signal), field);
  assert.equal(
    await chooseVisible(current, { ...ask('search'), buttonOnly: true }, select, signal),
    button,
  );
  for (const change of [
    { untrustedValue: 'already occupied' },
    { browserAddress: true },
    { pageContent: false },
    { browserDocumentAddress: true },
    { source: undefined },
    { surface: 'taskbar' },
  ]) {
    const targets = [{ ...field, ...change }, button];
    assert.equal(await chooseVisible({ ...current, targets }, type, select, signal), undefined);
  }
  const targets = [field, { ...field, targetId: 'other', position: { x: 40, y: 15 } }];
  assert.equal(await chooseVisible({ ...current, targets }, type, select, signal), undefined);
});

test('a visual pass can resolve ordered cards and numbered captions on an incomplete surface', async () => {
  const picture = (label, x, extra) =>
    item(label, x, 20, {
      role: undefined,
      actionRole: 'item',
      source: 'vision',
      clickKind: 'visual',
      ...extra,
    });
  const cards = [picture('Gamma', 80), picture('Alpha', 20), picture('Beta', 50)];
  for (const [label, targets, expected, count] of [
    ['second video', cards, 'Beta', 3],
    ['третья карточка', cards, 'Gamma', 3],
    ['fourth video', cards, undefined, 3],
    ['second video', cards, undefined, 4],
    ['second video', cards, undefined, undefined],
    [
      'second video',
      [cards[0], picture('Beta', 50, { pageContent: false }), cards[1]],
      undefined,
      3,
    ],
    ['first video', [picture('Delete', 20), cards[0]], undefined, 2],
    ['Studio 6', [picture('Studio 6', 20)], 'Studio 6'],
    ['Studio 6', [picture('Studio 5', 20)], undefined],
    ['Studio 6', [picture('Studio 6', 20), picture('Studio 6', 40)], undefined],
  ]) {
    const actions = [];
    const control = {
      session: { target: binding },
      begin: async () => {},
      execute: async (action, _, options) => {
        actions.push(action.action);
        if (action.action === 'click') {
          assert.equal(action.observationId, 'fresh');
          assert.equal(action.targetId, 'target-' + expected);
          return { ok: true };
        }
        const window = { ...view.window, controlsTruncated: true };
        return options.preferNative
          ? { window, targets: view.targets, visionStatus: 'native', observationId: 'stale' }
          : {
              window,
              targets,
              screenAvailable: true,
              visualPeerCount: count,
              observationId: 'fresh',
            };
      },
    };
    const result = await activateVisible(
      control,
      { ...ask(label), label },
      { waitForSpeech: async () => {} },
      signal,
      'en',
      { operation: (_, args, run) => run() },
    );
    assert.deepEqual(actions, ['observe', 'observe', ...(expected ? ['click'] : [])], label);
    assert.equal(result.ok, !!expected);
  }
});

test('native lookup skips unrelated trees but must still pass the foreground check', async () => {
  const scope = new TurnScope();
  scope.adopt({ window: binding });
  let checks = 0;
  const validate = taskOrigin(
    {
      scope,
      turn: {
        checkForeground: async () => {
          if (++checks > 1) throw Error('changed');
        },
      },
    },
    { binding },
  );
  await validate(signal);
  await assert.rejects(validate(signal), /changed/);
  assert.equal(checks, 2);
});
test('navigation accepts a named announcement channel only in the sidebar', () => {
  const link = item('updates (announcement channel)', 4, 3, { untrustedAncestors: ['Channels'] });
  const choose = (t) =>
    nativeChannel(
      { window: { ...binding, applicationKind: 'discord' }, targets: [t] },
      'Open the updates channel.',
    );
  assert.equal(choose(link)?.targetId, link.targetId);
  assert.equal(choose({ ...link, untrustedAncestors: ['Messages'] }), undefined);
  assert.equal(choose({ ...link, untrustedLabel: 'updates (voice channel)' }), undefined);
});

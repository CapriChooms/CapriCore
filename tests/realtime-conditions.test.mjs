// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { InstantControl } from '../apps/desktop/realtime/instant.mjs';
import {
  conditionMatcher,
  compileCondition,
  evidenceFor,
  checkCondition,
} from '../apps/desktop/realtime/conditions.mjs';
import { desktopCommand, modelRoute } from '../apps/desktop/realtime/routing.mjs';
import { tabTarget } from '../apps/desktop/realtime/navigation.mjs';
import { unboundStateChange } from '../apps/desktop/realtime/control-request.mjs';

const tab = (id) => ({
  role: 'TabItem',
  id,
  label: id,
  selected: id === 'Alpha',
  browserTab: true,
});
const view = {
  stamp: 'app',
  foreground: true,
  controls: [
    tab('Alpha'),
    tab('Bravo'),
    tab('Charlie'),
    { role: 'Document', id: 'current' },
    { role: 'Text', label: 'North and West', webContent: true },
    { role: 'CheckBox', actions: ['toggle'], label: 'Notifications', toggled: 0, webContent: true },
  ],
};
const signal = new AbortController().signal;
const model = { name: 'qa' };
const visible = (label, extra) => ({
  ...view,
  controls: [...view.controls, { role: 'Text', webContent: true, label, ...extra }],
});

test('a different switch in a complete view cannot turn a general request into a field lookup', () => {
  const toggle = (label) => ({ role: 'CheckBox', actions: ['toggle'], label, toggled: 0 });
  const surface = { ...view, controls: [...view.controls, toggle('Volume')] };
  for (const goal of [
    'Включи первое видео про космос на ютубе',
    'Turn on the first clip from yesterday',
    'Ativar uma música de ontem',
    'Выключи трансляцию',
  ]) {
    const command = desktopCommand(goal);
    assert.equal(command?.kind, 'toggle', goal);
    assert.equal(unboundStateChange(goal, command, surface), true, goal);
    for (const change of [
      { modal: true },
      { loading: true },
      { truncated: true },
      { sensitive: true },
      { foreground: false },
    ])
      assert.equal(unboundStateChange(goal, command, { ...surface, ...change }), false, goal);
  }
  for (const goal of [
    'Turn on volume',
    'Enable notifications',
    'Turn on the switch named Music',
    'Turn on the switch',
    "Turn on 'Music'",
    'Включи флажок Архив',
    'Включи чекбокс Архив',
    'Сними галочку Архив',
    'Check Music',
    'Enable "Export"',
    'If Music is off, turn it on',
    'Turn on music on this page',
  ]) {
    const command = desktopCommand(goal);
    assert.equal(command?.kind, 'toggle', goal);
    assert.equal(unboundStateChange(goal, command, surface), false, goal);
    assert.equal(unboundStateChange(goal, command, view), goal === 'Turn on volume', goal);
  }
  const request = 'Выключи поиск';
  for (const labels of [['Find'], ['Search'], ['Search', 'Search'], ['Find', 'Search']]) {
    assert.equal(
      unboundStateChange(request, desktopCommand(request), {
        ...surface,
        controls: [...surface.controls, ...labels.map(toggle)],
      }),
      false,
      labels.join(','),
    );
  }
});

test('a requested word is a complete word in any script, including after transcription', async () => {
  for (const [test, mismatch, match] of [
    ['you see the word paid', 'Unpaid invoices', 'Status: PAID!'],
    ['на экране есть слово «Кот»', 'Котёнок', 'Это кот.'],
    ['видишь слово да', 'Ожидание', 'Ответ — да.'],
    ['you see the word On', 'Notifications', 'On'],
    ['you see the word "a.b"', 'aXb', 'Word a.b here'],
  ]) {
    const plan = await compileCondition({ test, signal });
    assert.equal(evidenceFor(visible(mismatch), plan), null, test);
    assert.equal(evidenceFor(visible(match), plan), true, test);
  }
  const phrase = await compileCondition({ test: 'the page contains "paid"', signal });
  assert.equal(evidenceFor(visible('Unpaid'), phrase), true);
});

test('waiting for a named control requires a matching role and a full caption, not body text', async () => {
  for (const [goal, label, role] of [
    ['Если появится кнопка «Готово», перейди на следующую вкладку', 'Готово', 'Button'],
    ['When the button called Ready appears, next tab', 'Ready', 'Button'],
    ['As soon as you see the "Continue" button, next tab', 'Continue', 'Button'],
    ['Когда появится ссылка «Результаты», перейди на следующую вкладку', 'Результаты', 'Hyperlink'],
  ]) {
    const [step] = desktopCommand(goal).steps;
    assert.equal(step.wait, true, goal);
    const plan = await compileCondition({
      ...step,
      signal,
      model,
      match: () => assert.fail('local control'),
    });
    assert.equal(evidenceFor(visible(label), plan), null, goal);
    assert.equal(evidenceFor(visible(label + ' 2', { role }), plan), null, goal);
    assert.equal(evidenceFor(visible(label, { role, truncated: true }), plan), null, goal);
    assert.equal(evidenceFor(visible(label, { role }), plan), true, goal);
  }
});

test('an unnamed checkbox condition requires a unique visible checkbox with known state', async () => {
  const plan = await compileCondition({ test: 'the checkbox is unchecked', signal });
  assert.equal(evidenceFor(view, plan), true);
  for (const toggled of [0, 1, 2])
    assert.equal(
      evidenceFor(visible('Other', { role: 'CheckBox', actions: ['toggle'], toggled }), plan),
      null,
    );
  assert.equal(evidenceFor({ ...view, controls: view.controls.slice(0, -1) }, plan), null);
  assert.equal(
    evidenceFor({ ...view, controls: view.controls.map((c) => ({ ...c, toggled: 2 })) }, plan),
    null,
  );
});

test('switch guards never turn negation or a second predicate into a field label', () => {
  for (const goal of [
    'If Notifications is not checked, turn it off',
    'Если флажок не выключен, включи его',
    'If the checkbox is on or the light is off, turn it on',
    'If the checkbox is on and the light is off, turn it on',
    'If there is no checkbox on, turn it off',
  ])
    assert.equal(desktopCommand(goal), null, goal);
  for (const goal of [
    'If the checkbox is unchecked, then turn it on.',
    'If the checkbox is not checked, turn it on.',
    'Если флажок не установлен, то поставь его.',
  ])
    assert.deepEqual(desktopCommand(goal), { kind: 'toggle', role: 'CheckBox', desired: 1 }, goal);
  assert.deepEqual(desktopCommand('If the checkbox "Send and receive" is off, turn it on!'), {
    kind: 'toggle',
    label: 'Send and receive',
    desired: 1,
  });
});

test('an unsupported future condition cannot fall through to a model-selected action', async () => {
  for (const goal of [
    'When the background is green, press Submit',
    'Когда цвет зелёный, нажми кнопку',
  ]) {
    const command =
      desktopCommand(goal) ??
      (await modelRoute({
        goal,
        signal,
        valid: () => true,
        onEvent() {},
        interpret: async () => ({ intent: 'task' }),
      }));
    assert.deepEqual(command, { kind: 'notice', key: 'conditionUnknown' }, goal);
  }
});

test('an explicit wait observes the same page until evidence arrives and performs exactly one action', async () => {
  for (const goal of [
    'When you see the word ready, next tab',
    'Когда появится слово «Готово», перейди на следующую вкладку',
    'When the word "Ready" appears, next tab',
  ]) {
    const plan = desktopCommand(goal);
    assert.equal(plan?.kind, 'navigation', goal);
    const session = { maxSteps: 1, steps: 0 };
    const instant = new InstantControl({ control: { requireSession: () => session } });
    let actions = 0,
      reads = 0;
    instant.run = async () => {
      actions++;
      return { verified: true, steps: 1 };
    };
    const { result } = await instant.sequence(plan.steps, {
      signal,
      view,
      model,
      match: () => assert.fail('known local request'),
      capability: { valid: () => true, matches: () => true },
      snapshot: async () => (++reads === 1 ? visible('Already') : visible('Ready / Готово')),
    });
    assert.equal(result.verified, true, goal);
    assert.equal(reads, 2, goal);
    assert.equal(actions, 1, goal);
  }
});

test('a conditional wait ends on timeout, cancellation, a changed page or a lost foreground pin', async () => {
  const step = { kind: 'condition', test: 'you see the word Ready', wait: true };
  for (const mode of ['timeout', 'abort', 'changed', 'lost']) {
    const controller = new AbortController();
    let reads = 0,
      waits = 0;
    const promise = checkCondition({
      step,
      view,
      signal: controller.signal,
      valid: () => mode !== 'lost' || waits === 0,
      wait: async () => {
        if (++waits > 12) assert.fail('polling must be bounded');
        if (mode === 'abort') controller.abort();
      },
      snapshot: async () => {
        reads++;
        if (mode === 'changed' && reads > 1) return { ...visible('Ready'), stamp: 'new' };
        return view;
      },
    });
    if (mode === 'abort') await assert.rejects(promise, { name: 'AbortError' });
    else
      assert.equal(
        (await promise).reason,
        mode === 'timeout' ? 'conditionUnknown' : 'changed',
        mode,
      );
    assert.ok(waits > 0, mode);
    if (mode === 'lost' || mode === 'abort') assert.equal(reads, 1);
    if (mode === 'changed') assert.equal(reads, 2);
  }
});

test('an aborted intent cannot block a new utterance if the condition model ignores cancellation', async () => {
  const ac = new AbortController();
  const reply = Promise.withResolvers();
  const task = checkCondition({
    step: { test: 'the title mentions Alpha' },
    view,
    model,
    signal: ac.signal,
    valid: () => true,
    snapshot: () => assert.fail('no late snapshot'),
    match: () => {
      ac.abort();
      return reply.promise;
    },
  });
  const observed = await Promise.race([
    task.catch((e) => e.name),
    new Promise((resolve) => setImmediate(() => resolve('blocked'))),
  ]);
  reply.resolve({ area: 'title', relation: 'contains', literal: 'Alpha' });
  await assert.rejects(task, { name: 'AbortError' });
  assert.equal(observed, 'AbortError');
});

test('loss of the foreground pin during a wait aborts the sequence even on an identical window tree', async () => {
  const plan = desktopCommand('When the word "Ready" appears, next tab');
  const session = { maxSteps: 1, steps: 0 };
  const instant = new InstantControl({ control: { requireSession: () => session } });
  instant.run = () => assert.fail('stale pin must not issue an action');
  let epoch = 0;
  const pinned = epoch;
  await assert.rejects(
    instant.sequence(plan.steps, {
      signal,
      view,
      capability: { valid: () => true, matches: () => true },
      snapshot: async () => {
        if (epoch !== pinned)
          throw Object.assign(Error('Changed'), { code: 'COMPUTER_FOREGROUND_CHANGED' });
        epoch += 2;
        return structuredClone(view);
      },
    }),
    { code: 'COMPUTER_FOREGROUND_CHANGED' },
  );
});

test('a page changed during model translation, or no observation at all, cannot authorize navigation', async () => {
  for (const missing of [false, true]) {
    const source = structuredClone(view);
    const result = await checkCondition({
      step: { test: 'the title mentions Alpha' },
      view: source,
      model,
      signal,
      valid: (v) => v.foreground,
      snapshot: async () => (missing ? null : structuredClone(source)),
      match: async () => {
        source.controls.find((c) => c.role === 'Document').id = 'newPage';
        return { area: 'title', relation: 'contains', literal: 'Alpha' };
      },
    });
    assert.equal(result.reason, 'changed');
  }
});

test('native tabs retain native body evidence and incomplete observations cannot prove a unique switch', () => {
  const controls = ['A', 'B'].map((id) => ({
    ...tab(id),
    browserTab: undefined,
    tabGroup: 'group',
    selected: id === 'A',
    actions: ['select'],
  }));
  const native = { ...view, controls: [...controls, { role: 'Text', label: 'Ready' }] };
  assert.equal(evidenceFor(native, { area: 'page', literal: 'ready', relation: 'equals' }), true);
  assert.equal(
    evidenceFor(
      { ...view, truncated: true },
      { area: 'unchecked', literal: 'notifications', relation: 'equals' },
    ),
    null,
  );
});
test('whole conditional navigation validates its suffix and treats quoted text as one literal', () => {
  const plan = desktopCommand(
    'If you see the word "North and West" on this page, go to the last tab and read its heading.',
  );
  assert.deepEqual(
    plan.steps.map((step) => step.kind),
    ['condition', 'tab'],
  );
  assert.equal(plan.query, 'read its heading');
  assert.equal(plan.steps[0].test, 'you see the word "North and West" on this page');
  const ru = desktopCommand(
    'Перейди на следующую вкладку, прокрути вниз, а если там заголовок синий, перейди на последнюю вкладку.',
  );
  assert.deepEqual(
    ru.steps.map((step) => step.kind),
    ['nextTab', 'scroll', 'condition', 'tab'],
  );
  for (const goal of [
    'If there is a report, next tab and open calculator',
    'Next tab and if the title is blue',
    'Next tab and if it is ready, if it is green, previous tab',
    'Next tab, if you see text, reload and switch to previous tab',
    'Если есть кнопка, открой письмо',
    'If the page is red, next tab, otherwise email it',
    'Next tab if I say so',
    'Do not scroll down if you see the word invalid',
  ])
    assert.equal(desktopCommand(goal), null, goal);
});
test('neighbour navigation uses only a unique named anchor and does not wrap at a boundary', () => {
  for (const [command, expected] of [
    ['Go to the tab that comes right after Bravo', 'Charlie'],
    ['Перейди на вкладку перед Bravo', 'Alpha'],
    ['Go to the tab before Alpha', undefined],
    ['Go to the tab after Charlie', undefined],
  ])
    assert.equal(tabTarget(view, desktopCommand(command).steps[0])?.id, expected);
  assert.equal(
    tabTarget(
      { ...view, controls: [...view.controls, tab('Bravo')] },
      { name: 'Bravo', offset: 1 },
    ),
    null,
  );
});
test('condition translation never shares the screen or accepts model-invented values or action fields', async () => {
  const test = 'the title mentions Bravo';
  const match = conditionMatcher({
    url: 'http://127.0.0.1:1234',
    fetchImpl: async (url, { body }) => {
      const packet = JSON.parse(body);
      assert.deepEqual(JSON.parse(packet.messages[1].content), { condition: test });
      assert.equal(packet.tools, undefined);
      return Response.json({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                area: 'title',
                relation: 'contains',
                literal: 'Bravo',
                action: 'nextTab',
              }),
            },
          },
        ],
      });
    },
  });
  assert.equal(await compileCondition({ test, model, match, signal }), null);
  for (const plan of [
    { area: 'title', relation: 'contains', literal: 'Alpha' },
    { area: 'unknown', relation: 'contains', literal: 'Bravo' },
    { area: 'page', relation: 'contains', literal: '' },
  ])
    assert.equal(await compileCondition({ test, model, match: async () => plan, signal }), null);
  assert.equal(
    await compileCondition({
      test: 'You do not see a report',
      model,
      signal,
      match: () => assert.fail(),
    }),
    null,
  );
});
test('requested switch state is checked against UIA, never inferred from seeing the label', async () => {
  const guess = async () => ({ area: 'page', relation: 'equals', literal: 'Notifications' });
  for (const [test, expected] of [
    ['the Notifications checkbox is checked', false],
    ['the checkbox named Notifications is unchecked', true],
    ['флажок Notifications включён', false],
    ['флажок Notifications снят', true],
    ['Notifications is on', false],
    ['la casilla Notifications está desmarcada', true],
  ]) {
    const plan = await compileCondition({ test, model, match: guess, signal });
    assert.equal(evidenceFor(view, plan), expected, test);
  }
});

test('checkbox, page and active-tab evidence cannot substitute for one another', () => {
  const matches = (area, literal, source = view) =>
    evidenceFor(source, { area, relation: 'contains', literal });
  assert.equal(matches('title', 'alpha'), true);
  assert.equal(matches('title', 'bravo'), false);
  const document = { role: 'Document', label: 'Alpha', id: 'a' };
  assert.equal(matches('title', 'alpha', { ...view, controls: [document] }), true);
  assert.equal(
    matches('title', 'alpha', {
      ...view,
      controls: [document, { ...document, id: 'b', label: 'Bravo' }],
    }),
    null,
  );
  assert.equal(
    matches('title', 'alpha', {
      ...view,
      controls: [tab('Alpha'), { ...tab('Bravo'), selected: true }, document],
    }),
    null,
  );
  assert.equal(matches('page', 'alpha'), null);
  assert.equal(matches('page', 'north'), true);
  assert.equal(matches('checked', 'notifications'), false);
  assert.equal(matches('unchecked', 'notifications'), true);
  assert.equal(
    matches('checked', 'notifications', {
      ...view,
      controls: [...view.controls, view.controls.at(-1)],
    }),
    null,
  );
  for (const change of [{ sensitive: true }, { foreground: false }, { loading: true }])
    assert.equal(matches('page', 'north', { ...view, ...change }), null);
});
test('every positive condition observes a fresh page before input and stops on a stale or uncertain result', async () => {
  for (const [sample, expected] of [
    [view, 1],
    [{ ...view, controls: view.controls.slice(0, 4) }, 0],
    [{ ...view, sensitive: true }, 0],
    [{ ...view, foreground: false }, 0],
    [{ ...view, stamp: 'other' }, 0],
    [
      {
        ...view,
        controls: view.controls.map((c) => (c.role === 'Document' ? { ...c, id: 'different' } : c)),
      },
      0,
    ],
  ]) {
    const session = { maxSteps: 1, steps: 0 };
    const instant = new InstantControl({ control: { requireSession: () => session } });
    const plan = desktopCommand('If you see the word North on this page, next tab');
    let actions = 0;
    instant.run = async () => {
      actions++;
      return { verified: true, steps: 1 };
    };
    const out = await instant.sequence(plan.steps, {
      signal,
      view,
      capability: { valid: () => true, matches: () => true },
      snapshot: async () => sample,
    });
    assert.equal(actions, expected);
    assert.equal(out.result.verified, !!expected);
  }
});
test('stop wins while the selected model is interpreting a condition', async () => {
  const controller = new AbortController();
  const session = { maxSteps: 10, steps: 0 };
  const instant = new InstantControl({ control: { requireSession: () => session } });
  const plan = desktopCommand('If the title mentions Alpha, go to the next tab');
  instant.run = () => assert.fail();
  await assert.rejects(
    instant.sequence(plan.steps, {
      view,
      capability: { valid: () => true, matches: () => true },
      snapshot: async () => assert.fail(),
      signal: controller.signal,
      model,
      match: async () => {
        controller.abort();
        return { area: 'title', relation: 'contains', literal: 'Alpha' };
      },
    }),
    { name: 'AbortError' },
  );
});

test('identity requires a heading, not a random mention lower on the page', async () => {
  const header = (title, details) => ({
    ...view,
    controls: [
      tab('Alpha'),
      ...['Alpha', title, details].map((label, y) => ({
        role: 'Text',
        label,
        y,
        webContent: true,
      })),
    ],
  });
  const match = async ({ test, identity }) => {
    assert.equal(identity, true);
    assert.equal(test, 'отдел продаж');
    return { name: 'Sales team' };
  };
  for (const test of ['it is the sales team', 'там отдел продаж']) {
    const plan = await compileCondition({ test, model, match, signal });
    assert.equal(evidenceFor(header('Weekly report, Sales team', 'Support team'), plan), true);
    assert.equal(evidenceFor(header('Weekly report, Support team', 'Sales team'), plan), null);
    assert.equal(evidenceFor(header('Old Sales team', 'Monthly summary'), plan), null);
  }
  assert.equal(
    await compileCondition({
      test: "it isn't the sales team",
      model,
      signal,
      match: () => assert.fail(),
    }),
    null,
  );
});

test('compare one aligned value using only the number and relation the user supplied', async () => {
  const metric = (...lines) => ({
    ...view,
    controls: [tab('Alpha'), ...lines.map((label) => ({ role: 'Text', label, webContent: true }))],
  });
  for (const [test, expected] of [
    ['the number of sheets is above 24', true],
    ['в этом отчете больше двадцати пяти листов', false],
    ['в этом отчете меньше двадцати шести листов', true],
  ]) {
    const predicate = await compileCondition({
      test,
      signal,
      model,
      match: async (packet) => {
        assert.equal(packet.test, test);
        assert.equal(packet.quantity, true);
        assert.equal(packet.view, undefined);
        return { subject: 'sheets' };
      },
    });
    assert.equal(
      evidenceFor(metric('Group 99 · Count: 25 sheets · Price $8.40'), predicate),
      expected,
    );
    for (const input of [
      metric('Count: 45 copies'),
      metric('25 sheets', '25 sheets'),
      metric('5–50 sheets'),
      metric('Count: 23 sheets', 'Amount: 26 sheets'),
      { ...metric('Count: 11 sheets'), truncated: true },
    ])
      assert.equal(evidenceFor(input, predicate), null);
  }
});

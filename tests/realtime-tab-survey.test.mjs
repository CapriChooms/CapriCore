// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopCommand } from '../apps/desktop/realtime/routing.mjs';
import { collectTabs, answerFromTabs } from '../apps/desktop/realtime/tab-survey.mjs';
const signal = AbortSignal.timeout(10000);
const request = 'Find the tab that contains the invoice and tell me its total';
const sample = (index) => ({
  executable: 'chrome.exe',
  windowId: '10',
  processId: '12',
  startedAtTicks: '345',
  foreground: true,
  stamp: 'title',
  documentId: 'page' + index,
  controls: [
    ...[1, 2, 3].map((n) => ({
      id: 'tab' + n,
      role: 'TabItem',
      label: 'Document ' + n,
      actions: ['select'],
      selected: n === index,
      browserTab: true,
    })),
    { role: 'Text', label: 'extension', webContent: false },
    { role: 'Text', label: 'Report ' + index * 11, webContent: true, y: 15 },
    { role: 'Text', label: 'Partial', truncated: true, webContent: true },
    { role: 'Edit', label: 'secret', webContent: true },
    { role: 'TabItem', label: 'fiction', selected: true, browserTab: false, webContent: true },
  ],
});
function fixture() {
  let current = sample(2);
  const visits = [];
  return {
    visits,
    options: {
      view: current,
      signal,
      remaining: 3,
      valid: () => true,
      snapshot: async () => current,
      visit: async (_v, index) => {
        visits.push(index);
        current = sample(index);
        return { view: current, result: { steps: 1, verified: true } };
      },
    },
  };
}

test('looking at more than one document requires a request to search or compare tabs', () => {
  for (const goal of [
    request,
    'Compare totals across all open tabs',
    'Which of the open tabs has the highest total?',
    'Найди вкладку с отчётом и скажи, сколько товаров осталось',
    'Сравни цены во всех открытых вкладках',
  ]) {
    assert.deepEqual(desktopCommand(goal), { kind: 'survey', query: goal }, goal);
  }
  for (const text of [
    'How many tabs have I got open?',
    'Next tab',
    'Which tab is active?',
    'Tell me the names of all open tabs',
    'How do I look through open tabs?',
    'Do not search across tabs',
    'Find the tab with a receipt if the browser is open',
    'Find the tab with my bill and click Pay',
    'Find the tab with a receipt and fill the form',
    'Type “Search across all tabs” into Project',
    'Go to the tab named Blue',
  ]) {
    assert.notEqual(desktopCommand(text)?.kind, 'survey', text);
  }
});

test('named tabs never request the contents of other documents', () => {
  for (const phrase of [
    'Перейди на вкладку с названием Браво',
    'Выбери вкладку с заголовком Браво',
    'Open the tab with the name Bravo',
    'Select the tab with the title Bravo',
  ]) {
    const plan = desktopCommand(phrase);
    assert.equal(plan.kind, 'navigation', phrase);
    assert.equal(plan.steps.length, 1);
    assert.ok(plan.steps[0].name);
  }
});
test('only an explicit topic switch with a unique, reverified document can leave a different tab open', async () => {
  const command = desktopCommand('Open the tab which has the report 33 and tell me its title');
  assert.equal(command.query, 'tell me its title');
  for (const [goal, expected] of [
    ['Go to the tab containing Report 33', 3],
    ['Открой вкладку с «Report 11»', 1],
    ['Switch to the tab containing Report', 0],
    ['Open the tab with 333', 0],
  ]) {
    const { options, visits } = fixture();
    const { topic } = desktopCommand(goal);
    assert.ok(topic);
    const outcome = await collectTabs({ ...options, remaining: 4, topic });
    assert.equal(outcome.result.verified, expected > 0, goal);
    assert.equal(visits.at(-1), expected || 2);
    if (expected) {
      assert.equal(outcome.view.documentId, 'page' + expected);
      assert.equal(outcome.pages.length, 1);
      assert.equal(outcome.pages[0].index, 1);
    }
  }
  const { options } = fixture();
  let count = 0;
  const result = await collectTabs({
    ...options,
    topic: command.topic,
    remaining: 4,
    snapshot: async () => {
      const view = await options.snapshot();
      return ++count === 4 ? { ...view, documentId: 'other' } : view;
    },
  });
  assert.equal(result.result.reason, 'changed');
  for (const text of [
    'Open the tab with Report 33 and click Pay',
    'Do not open the tab containing Report 33',
  ])
    assert.notEqual(desktopCommand(text)?.kind, 'survey');
});

test('read bounded excerpts in the active browser, restore the original tab and never send fields', async () => {
  const { options, visits } = fixture();
  const outcome = await collectTabs(options);
  assert.equal(outcome.result.verified, true);
  assert.deepEqual(visits, [3, 1, 2]);
  assert.equal(outcome.view.documentId, 'page2');
  assert.deepEqual(
    outcome.pages.map((p) => p.lines),
    [['Report 11'], ['Report 22'], ['Report 33']],
  );
  const respond = async (value) =>
    answerFromTabs(
      async ({ messages }) => {
        assert.doesNotMatch(messages.at(-1).content, /secret|fiction|extension|Partial/);
        return value;
      },
      { pages: outcome.pages, goal: request, signal },
    );
  assert.equal(
    (await respond({ source: 3, answer: 'Report 33.' })).text,
    'Document 3 — Report 33.',
  );
  for (const result of [
    { source: 4, answer: 'Report 11' },
    { source: 1, answer: 'Report 22.' },
    { source: 1, answer: 'Report 55' },
    { source: -1, answer: 'Guess' },
  ])
    assert.equal(await respond(result), null);
});

test('look up the header of a scrolled tab and restore its precise reading position', async () => {
  for (const interrupted of [false, true]) {
    const { options, visits } = fixture();
    const snapshot = options.snapshot;
    const moves = [];
    let percent = 46.27;
    options.remaining = 5;
    options.snapshot = async () => {
      const current = structuredClone(await snapshot());
      if (current.documentId !== 'page3') return current;
      current.controls.push({
        role: 'Document',
        id: 'page3',
        actions: ['scroll'],
        webContent: true,
        scroll: percent,
      });
      if (percent) current.controls.find((row) => row.label === 'Report 33').label = 'Bottom';
      if (!percent && interrupted) current.documentId = 'different';
      return current;
    };
    options.scroll = async (current, step) => {
      assert.equal(current.documentId, step.document);
      moves.push(step);
      percent = step.restorePercent ?? 0;
      return { result: { steps: 1, verified: true } };
    };
    const result = await collectTabs(options);
    assert.equal(result.result.verified, !interrupted);
    if (interrupted) {
      assert.equal(result.result.reason, 'changed');
      assert.deepEqual(visits, [3]);
      assert.equal(moves.length, 1);
      continue;
    }
    assert.deepEqual(result.pages[2].lines, ['Report 33', 'Bottom']);
    assert.equal(result.result.steps, 5);
    assert.equal(percent, 46.27);
    assert.equal(moves[0].boundary, true);
    assert.deepEqual(visits, [3, 1, 2]);
  }
});
test('do not switch tabs past an interruption, a changed tab strip, another app or the session budget', async () => {
  for (const patch of [
    { foreground: false },
    { sensitive: true },
    { windowId: '700' },
    { controls: [] },
    { documentId: 'replaced' },
  ]) {
    const { options, visits } = fixture();
    const outcome = await collectTabs({
      ...options,
      snapshot: async () => ({ ...sample(3), ...patch }),
    });
    assert.equal(outcome.result.verified, false);
    assert.deepEqual(visits, [3]);
    assert.equal(outcome.pages, undefined);
  }
  const { options, visits } = fixture();
  const outcome = await collectTabs({ ...options, remaining: 2 });
  assert.equal(outcome.result.reason, 'tabScope');
  assert.deepEqual(visits, []);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(collectTabs({ ...options, signal: controller.signal }), {
    name: 'AbortError',
  });
  assert.deepEqual(visits, []);
});

test('match the same column on every tab and compute on verified data only', async () => {
  const pages = [5.1, 41.02, 7.98, 41.02].map((n, i) => ({
    title: 'Test8 #' + (i + 1),
    index: i + 1,
    lines: ['Inventory ' + (19 - i) + ' · Price €' + n, 'Section 2'],
  }));
  const ask = async (operation, subject, response = {}) =>
    answerFromTabs(
      async ({ name, messages }) => {
        if (name === 'table') {
          assert.doesNotMatch(messages.at(-1).content, /Inventory|41.02/);
          return { operation, subject };
        }
        return response;
      },
      {
        pages,
        signal,
        goal: 'Compare prices across my tabs',
      },
    );
  assert.equal(
    (await ask('lookup', 0, { source: 2, answer: 'Test8 #2 has €41.02.' })).text,
    'Test8 #2 has €41.02.',
  );
  assert.equal(await ask('lookup', 0, { source: 2, answer: 'Test8 #2 has €5.1.' }), null);
  assert.equal(
    (await ask('max', 'price')).text,
    'Test8 #2 — Price €41.02 · Test8 #4 — Price €41.02',
  );
  assert.equal((await ask('min', 'price')).text, 'Test8 #1 — Price €5.1');
  assert.equal((await ask('sum', 'price')).text, 'Σ Price €95.12');
  assert.match((await ask('compare', 'price')).text, /41\.02 .*41\.02 .*7\.98 .*5\.1$/u);
  assert.equal(await ask('unsupported', 'price'), null);
  assert.equal(await ask('max', 'other'), null);
  pages[0].lines[0] = 'Invoice estimate unavailable';
  assert.equal(await ask('max', 'price'), null);
});

test('counted surveys do not expand beyond a specified group or continue on a different document', async () => {
  const en = desktopCommand(
    'Compare the report numbers in all three tabs and go to the highest one',
  );
  assert.equal(en.expected, 3);
  assert.equal(en.topic.rank, 'max');
  const ru = desktopCommand('Сравни цены во всех четырёх вкладках и открой самую дешёвую');
  assert.equal(ru.expected, 4);
  assert.equal(ru.topic.rank, 'min');
  for (const scope of ['in zero tabs', 'in other tabs', 'in 30 tabs', 'in my last tabs']) {
    assert.notEqual(desktopCommand('Compare prices ' + scope)?.kind, 'survey');
  }
  const attempt = async (expected, changed = false) => {
    const { visits, options } = fixture();
    const res = await collectTabs({
      ...options,
      remaining: 4,
      ...en,
      expected,
      model: { name: 'demo' },
      match: async ({ test, quantity }) => {
        assert.equal(test, en.topic.literal);
        assert.equal(quantity, true);
        return { subject: 'report' };
      },
      snapshot: async () => {
        const page = structuredClone(await options.snapshot());
        if (changed && visits.length === 4)
          page.controls.find((c) => c.webContent && c.role === 'Text').label = 'Report 9';
        return page;
      },
    });
    return { visits, ...res };
  };
  assert.deepEqual((await attempt(4)).visits, []);
  const success = await attempt(3);
  assert.deepEqual(success.visits, [3, 1, 2, 3]);
  assert.match(success.result.summary, /Report 33/u);
  assert.deepEqual(success.pages[0].lines, ['Report 33']);
  const changed = await attempt(3, true);
  assert.equal(changed.result.reason, 'changed');
  assert.equal(changed.pages, undefined);
});

test('one visible quantity can be read verbatim after returning without reusing the wrong tab', async () => {
  for (const [goal, lines, expected] of [
    ['read the total', ['Batch 17 · Total: 9 sheets · Price €4.99'], 'Total: 9 sheets'],
    ['Скажи мне цену', ['Осталось 2 · Цена 54,50 €'], 'Цена 54,50 €'],
  ]) {
    const reply = await answerFromTabs(() => assert.fail(), {
      goal,
      pages: [{ index: 1, lines }],
      signal,
    });
    assert.equal(reply.text, expected);
  }
  const read = desktopCommand('Перейди на следующую вкладку, прочитай итог и вернись на исходное');
  assert.equal(read.steps.at(-1).readBefore, true);
  assert.equal(read.steps.at(-1).origin, true);
  assert.equal(read.query, 'прочитай итог');
});

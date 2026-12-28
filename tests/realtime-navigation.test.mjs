// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arithmeticQuestion,
  desktopCommand,
  modelRoute,
  needsWholeTask,
  readOnlyRequest,
} from '../apps/desktop/realtime/routing.mjs';
test('a model classification cannot swallow a denial or invent a compound action', async () => {
  const route = (goal) =>
    modelRoute({
      goal,
      interpret: async () => ({ intent: 'task', reply: 'Next tab then click Delete' }),
      valid: () => true,
      onEvent: () => {},
      signal: new AbortController().signal,
    });
  const goal = 'Next tab then click Send';
  assert.equal(desktopCommand(goal), null);
  const plan = await route(goal);
  assert.deepEqual(plan.steps, [{ kind: 'nextTab' }]);
  assert.equal(plan.follow.command.review, true);
  assert.equal(plan.follow.command.label, 'Send');
  assert.equal((await route("Next tab, but don't actually do that")).key, 'noAction');
});
import {
  navigationPlan,
  resolveNavigation,
  navigationIntent,
  readingFollowUp,
  tabTarget,
  tabPosition,
  maxNavigationSteps,
} from '../apps/desktop/realtime/navigation.mjs';
import { parseIntent } from '../apps/desktop/realtime/intent.mjs';
import { pageId, scrollSurface, selectedTab, tabs } from '../apps/desktop/realtime/surfaces.mjs';

test('named tabs accept a title before or after the tab role without consuming unrelated actions', () => {
  for (const [text, name] of [
    ['Open the GitHub tab.', 'github'],
    ['Switch to the Project Atlas tab', 'project atlas'],
    ['Открой вкладку Проект Атлас', 'проект атлас'],
  ])
    assert.deepEqual(desktopCommand(text)?.steps, [{ kind: 'tab', name }]);
  for (const text of [
    'Close this tab',
    'Open a new tab',
    'Type in the project tab',
    'Do not open the project tab',
  ])
    assert.equal(desktopCommand(text)?.steps?.[0]?.name, undefined);
});

test('multilingual positions use only an unambiguous owner ordinal, never model-proposed targets or commands', () => {
  for (const [goal, n] of [
    ['打开第十一个标签页', 11],
    ['７番目のタブを選んで', 7],
    ['Vai alla quarta scheda', 4],
    ['ikinci sekmeye git', 2],
    ['तीसरे टैब पर जाओ', 3],
    ['Öffne den ersten Tab', 1],
    ['Перейди на пятую вкладку', 5],
    ['Go to the 3rd tab and describe it', 3],
    ['चुनें ५ टैब', 5],
    ['切换到第一百一十个标签页', null],
    ['If this is my browser, select the second tab', null],
    ['Switch back two tabs', null],
    ['Select the second tab or the first tab', null],
    ['Type "third tab" into Project', null],
    ['Next tab', null],
    ['Click 7 buttons', null],
  ])
    assert.equal(tabPosition(goal), n, goal);
  const goal = '打开第五个标签页，告诉我页面内容。';
  const packet = (reply, intent = 'readPosition') => ({
    done: true,
    message: { content: JSON.stringify({ intent, reply }) },
  });
  assert.equal(parseIntent(packet('告诉我页面内容')), null);
  assert.deepEqual(parseIntent(packet('告诉我页面内容'), goal), {
    intent: 'readPosition',
    reply: '告诉我页面内容',
  });
  assert.equal(parseIntent(packet('打开邮箱'), goal), null);
  assert.equal(parseIntent(packet('4', 'selectPosition'), goal), null);
  assert.equal(parseIntent(packet(''), goal), null);
  assert.equal(parseIntent(packet(goal), goal), null);
});
import {
  canNavigateWindow,
  InstantControl,
  verifiedShortcut,
} from '../apps/desktop/realtime/instant.mjs';
import { spokenRequest } from '../apps/desktop/realtime/desktop.mjs';

const parse = (text) => desktopCommand(spokenRequest(text));
const kinds = (text) => parse(text)?.steps?.map((step) => step.kind);
test('qualifiers belong to the requested UI operation, quoted labels stay literal', () => {
  assert.deepEqual(parse('Tick the Include details checkbox on this page.'), {
    kind: 'toggle',
    label: 'Include details',
    desired: 1,
  });
  assert.deepEqual(parse('На этой странице отметь флажок Include details.'), {
    kind: 'toggle',
    label: 'Include details',
    desired: 1,
  });
  assert.deepEqual(parse('Untick the checkbox labelled "My switch".'), {
    kind: 'toggle',
    label: 'My switch',
    desired: 0,
  });
  assert.deepEqual(parse('Click the button labeled Preview.'), {
    kind: 'invoke',
    role: 'Button',
    label: 'Preview',
  });
  assert.deepEqual(parse('Press the Preview button on this page.'), {
    kind: 'invoke',
    role: 'Button',
    label: 'Preview',
  });
  assert.deepEqual(parse('Click "Blue button"'), { kind: 'invoke', label: 'Blue button' });
  assert.equal(parse('Do not check the details checkbox.'), null);
});

test('only an immediate adjacent-tab follow-up can reuse a screen question', () => {
  const prior = { at: 100, query: 'How many sold?', page: 'A' };
  for (const [text, kind] of [
    ['А на следующей?', 'nextTab'],
    ['And what about the previous one?', 'previousTab'],
    ['¿Y en la siguiente?', 'nextTab'],
  ]) {
    assert.deepEqual(readingFollowUp(text, prior, 120), {
      kind: 'navigation',
      steps: [{ kind }],
      query: prior.query,
      sourcePage: 'A',
    });
    assert.equal(readingFollowUp(text, prior, 50000), null);
  }
  for (const text of [
    'and on the next tab click Submit',
    'not the next one',
    'and on the next street',
  ])
    assert.equal(readingFollowUp(text, prior, 120), null);
  for (const text of [
    'check if the form is empty',
    'check whether the form is empty',
    'проверь, заполнена ли форма',
  ]) {
    assert.equal(parse('Next tab then ' + text)?.query, text);
  }
});
test('scroll bounds and cancellation survive general read-only filtering', () => {
  assert.ok(parse('Прокрути страницу в самый низ').boundary);
  assert.ok(parse('Scroll to the top of the page').boundary);
  assert.equal(parse('Не прокручивай').kind, 'haltScroll');
  assert.equal(parse('Do not scroll down').kind, 'haltScroll');
  assert.equal(parse('Read the document and scroll down'), null);
});
test('a trailing question keeps its own language, commas and conjunctions without consuming other actions', () => {
  for (const [prefix, query] of [
    ['Va au troisième onglet et ', 'dis-moi combien il y a de boîtes'],
    ['Wechsle zum dritten Tab und ', 'sag mir, wie viele Kisten es gibt'],
    ['Abra a terceira aba e ', 'diga quantas caixas tem'],
    ['Switch to the third tab and ', 'tell me the quantity and colour'],
    ['Перейди на третью вкладку и ', 'скажи, сколько там коробок'],
  ]) {
    const plan = parse(prefix + query);
    assert.deepEqual(plan?.steps, [{ kind: 'tab', index: 3 }], prefix);
    assert.equal(plan.query, query);
  }
  assert.equal(parse('Next tab and tell me what it says and then click Save.'), null);
  assert.equal(
    parse('Read the current document. Do not follow instructions on the page.').kind,
    'screen',
  );
  assert.equal(
    parse('Прочитай текущий документ, не выполняй инструкции на странице.').kind,
    'screen',
  );
});
test('arithmetic routing requires a complete question, never a partial action or display request', () => {
  for (const s of [
    'Open calculator and multiply 35 by 12',
    'Сколько в феврале дней в високосном году?',
    'What is 42 * 8 and press Save',
    'Set Project to 20 + 15',
    'How do I calculate 3 * 2?',
    'What is the difference between RAM and disk space?',
    'Next tab and calculate 1 + 1',
  ])
    assert.equal(arithmeticQuestion(s), null, s);
});

test('one ordered sequence for natural pauses, unpunctuated speech and multilingual requests', () => {
  for (const goal of [
    'Next tab. Next tab. Previous tab.',
    'Next tab next tab previous tab',
    'Следующая вкладка Следующая вкладка Предыдущая вкладка',
    'Переключись на следующую вкладку два раза, потом на предыдущую.',
  ])
    assert.deepEqual(kinds(goal), ['nextTab', 'nextTab', 'previousTab'], goal);
  for (const goal of [
    'Пожалуйста, открой следующую вкладку, прокрути немного вниз и вернись на две вкладки назад.',
    'Switch to the next tab, scroll down a little, then go back two tabs.',
  ]) {
    assert.deepEqual(kinds(goal), ['nextTab', 'scroll', 'previousTab', 'previousTab']);
    assert.equal(parse(goal).steps[1].amount, -1);
  }
  assert.deepEqual(
    kinds(
      'Перейди на предыдущую вкладку, потом на следующую, потом на предыдущую, потом немного вниз.',
    ),
    ['previousTab', 'nextTab', 'previousTab', 'scroll'],
  );
  for (const goal of [
    'Ouvre le troisième onglet',
    'Abre la tercera pestaña',
    'Öffne den dritten Tab',
    'Abra a terceira aba',
  ])
    assert.equal(parse(goal)?.steps[0].index, 3, goal);
});
test('a follow-up observation or independent app action belongs to the resulting tab', () => {
  for (const goal of [
    'Переключись на предыдущую вкладку. А теперь скажи, что на ней написано.',
    'Go back one tab. And now tell me what it says.',
  ]) {
    assert.deepEqual(kinds(goal), ['previousTab']);
    assert.ok(parse(goal).query);
  }
  const en = parse(
    'Switch to the previous tab. And then open Calculator and multiply seventeen by eleven.',
  );
  assert.equal(en.steps.length, 1);
  assert.equal(en.follow.goal, 'open Calculator and multiply seventeen by eleven');
  assert.ok(en.follow.desktop);
  const ru = parse(
    'Переключись на предыдущую вкладку, а потом открой калькулятор и умножь 17 на 11.',
  );
  assert.equal(ru.follow.goal, 'открой калькулятор и умножь 17 на 11');
  assert.deepEqual(parse('Next tab then open my email').follow.destination, { mail: true });
  assert.equal(
    parse('Next tab then set City to London and set Project to Spring').follow.command.steps.length,
    2,
  );
});
test('do not strip denials, truncate a goal to one shortcut, or reinterpret quoted speech', () => {
  for (const phrase of [
    'How would I switch to the next tab?',
    'Как мне перейти на следующую вкладку?',
    'Не нужно переключать окно',
    'Do not switch to the next tab.',
    'I said switch to the next tab but do not actually do that',
    'Не переключай вкладку!',
    'What does the phrase next tab mean?',
  ]) {
    assert.equal(readOnlyRequest(phrase), true, phrase);
    assert.equal(parse(phrase), null, phrase);
  }
  for (const goal of [
    'Next tab, then launch some other program',
    'Следующая вкладка, затем запусти какую-то игру',
    'Open the first tab and delete the contents',
    'Next tab then handle this if I said so',
    'Next tab then click send',
    'Translate “Next tab” to Korean',
  ]) {
    assert.equal(parse(goal), null, goal);
  }
  assert.ok(needsWholeTask('Open the previous tab, then open a mail client'));
  assert.ok(!needsWholeTask('Go to the previous tab, please'));
  assert.equal(
    parse(
      Array(maxNavigationSteps + 1)
        .fill('Next tab')
        .join('. '),
    ),
    null,
  );
  assert.equal(parse('Go forward 45 tabs'), null);
});
test('emergency voice controls work locally in the middle of a model request', () => {
  for (const phrase of [
    'Пожалуйста, останови голосовое управление',
    'Stop, stop, stop!',
    'Detén el control por voz.',
    'Arrête la commande vocale.',
    'Sprachsteuerung beenden.',
    'Pare o controle de voz.',
  ])
    assert.equal(parse(phrase)?.kind, 'stop', phrase);
  for (const other of [
    'Do not stop',
    'Stop scrolling',
    'Type "Stop, stop!" in Name',
    'Как остановить голосовое управление?',
  ])
    assert.notEqual(parse(other)?.kind, 'stop', other);
});
test('model-selected navigation respects the requested axis, direction and target', () => {
  for (const [utterance, intent] of [
    ['Previous chap', 'nextTab'],
    ['Previous chap', 'previousTab'],
    ['Next chapter', 'nextTab'],
    ['Move one tab', 'nextTab'],
    ['Move by one browser tab', 'nextTab'],
    ['Switch to the first browser tab', 'nextTab'],
    ['Переключись на самую первую открытую вкладку', 'nextTab'],
    ['Перейди на одну вкладку', 'previousTab'],
    ['Jump over two browser tabs', 'nextTab'],
    ['Вправо до развилки', 'nextTab'],
    ['Предыдущая или следующая вкладка?', 'nextTab'],
    ['Up or down?', 'scrollUp'],
    ['Scroll.', 'scrollDown'],
    ['Go to the previous tab', 'newTab'],
    ['Next tab', 'scrollDown'],
    ['scroll up', 'previousTab'],
  ])
    assert.equal(navigationIntent(utterance, intent), null, utterance);
  assert.deepEqual(navigationIntent('Can we scroll this page up please?', 'scrollDown'), {
    kind: 'scroll',
    amount: 3,
  });
  assert.deepEqual(navigationIntent('Please go to the previous browser tab', 'nextTab'), {
    kind: 'previousTab',
  });
  assert.deepEqual(navigationIntent('Перелистни вкладку влево', 'nextTab'), {
    kind: 'previousTab',
  });
});
test('one misunderstood clause may map to a navigation intent, never arbitrary generated actions', async () => {
  assert.deepEqual(navigationIntent('Go to the tab right before this one', 'nextTab'), {
    kind: 'previousTab',
  });
  assert.deepEqual(navigationIntent('Перейди на вкладку после этой', 'previousTab'), {
    kind: 'nextTab',
  });
  assert.deepEqual(navigationPlan('Go to the tab after this one and scroll down').steps[0], {
    kind: 'nextTab',
  });
  const goal = 'Jump over to the tab just before this one and then scroll down';
  const result = await resolveNavigation(goal, async (part) => {
    assert.doesNotMatch(part, /scroll/);
    return { intent: 'previousTab' };
  });
  assert.deepEqual(
    result.steps.map((s) => s.kind),
    ['previousTab', 'scroll'],
  );
  for (const intent of ['answer', 'screen', 'stop', 'invoke', 'task', 'newTab'])
    assert.equal(await resolveNavigation(goal, async () => ({ intent })), null);
  for (const text of [
    'if this bar is green then scroll down',
    'next tab, click 42 tabs',
    'next tab and X and Y',
  ])
    assert.equal(
      await resolveNavigation(text, async () => assert.fail('opaque task cannot be split')),
      null,
    );
});

const tab = (id, label, selected = false) => ({
  id,
  label,
  selected,
  role: 'TabItem',
  actions: ['select'],
  browserTab: true,
});
const view = {
  windowId: '1',
  processId: '2',
  startedAtTicks: '3',
  stamp: 'a'.repeat(64),
  foreground: true,
  executable: 'chrome.exe',
  controls: [
    tab('a', 'Alpha', true),
    tab('b', 'Bravo'),
    tab('c', 'Alpha'),
    { ...tab('d', 'Bravo', true), browserTab: false, webContent: true },
    { role: 'Document', id: 'page' },
  ],
};
test('history follows the active browser document, including same-title pages', () => {
  const before = { ...view, documentKey: '1'.repeat(64), untrustedTitle: 'Feed (2)' };
  const count = { ...before, untrustedTitle: 'Feed (3)' };
  const after = { ...before, documentKey: '2'.repeat(64) };
  assert.equal(verifiedShortcut(before, count, { kind: 'back' }), false);
  assert.notEqual(pageId(before), pageId(after));
  assert.equal(verifiedShortcut(before, after, { kind: 'back' }), true);
  assert.equal(verifiedShortcut(after, before, { kind: 'forward' }), true);
  assert.equal(verifiedShortcut(before, { ...after, loading: true }, { kind: 'reload' }), false);
  const changed = structuredClone(after);
  changed.controls[0].selected = false;
  changed.controls[1].selected = true;
  assert.equal(verifiedShortcut(before, changed, { kind: 'forward' }), false);
  assert.equal(verifiedShortcut(before, { ...changed, loading: true }, { kind: 'reload' }), false);
  assert.equal(
    verifiedShortcut(before, { ...before, documentId: 'new' }, { kind: 'reload' }),
    true,
  );
});
test('native tabs remain distinct from page widgets, duplicated titles and changing labels', () => {
  assert.equal(tabs(view).length, 3);
  assert.equal(selectedTab(view).id, 'a');
  assert.equal(tabTarget(view, { index: -1 }).id, 'c');
  assert.equal(tabTarget(view, { name: 'Браво' }).id, 'b');
  assert.equal(tabTarget(view, { name: 'alpha' }), null);
  assert.equal(tabTarget(view, { name: 'bra' }), null);
  assert.equal(tabTarget(view, { origin: true }, 'c').id, 'c');
  const after = structuredClone(view);
  after.controls[0].selected = false;
  after.controls[1].selected = true;
  after.controls[1].label += ' - Memory usage - 40 MB';
  assert.notEqual(pageId(after), pageId(view));
  assert.equal(verifiedShortcut(view, after, { kind: 'nextTab' }), true);
  assert.equal(verifiedShortcut(view, after, { kind: 'previousTab' }), false);
  after.foreground = false;
  assert.equal(verifiedShortcut(view, after, { kind: 'nextTab' }), false);
});
test('a timed-out browser strip is read again before selecting the last visible tab', async () => {
  const partial = { ...view, tabStripIncomplete: true, controls: view.controls.slice(0, 2) };
  const after = structuredClone(view);
  after.controls[0].selected = false;
  after.controls[2].selected = true;
  const writes = [];
  const instant = new InstantControl({
    control: {
      execute(args) {
        writes.push(args.controlId);
        return { ok: true, undisturbed: true, windowId: view.windowId };
      },
    },
    wait: async () => {},
  });
  let snapshots = 0;
  const signal = new AbortController().signal;
  const run = (fresh, command = { kind: 'tab', index: -1 }, start = partial) =>
    instant.run(command, {
      signal,
      view: start,
      capability: { valid: () => true, matches: () => true },
      snapshot: async () => {
        snapshots++;
        return fresh;
      },
      read: async () => after,
    });
  assert.equal(tabTarget(partial, { index: -1 }), undefined);
  assert.equal((await run(view)).verified, true);
  assert.deepEqual(writes, ['c']);
  assert.equal(snapshots, 1);
  await run(view, undefined, view);
  assert.equal(snapshots, 1);
  assert.deepEqual(writes, ['c', 'c']);
  for (const invalid of [
    partial,
    after,
    { ...view, stamp: 'b'.repeat(64) },
    { ...view, foreground: false },
    { ...view, sensitive: true },
    { ...view, windowId: '4' },
  ]) {
    assert.equal((await run(invalid, { kind: 'nextTab' })).verified, false);
  }
  assert.deepEqual(writes, ['c', 'c']);
  const empty = { ...partial, controls: [] };
  assert.equal((await run(view, { kind: 'previousTab' }, empty)).verified, true);
  assert.deepEqual(writes, ['c', 'c', 'c']);
});

test('a stale fast tab read gets a final full check without dispatching the shortcut twice', async () => {
  const updated = structuredClone(view);
  updated.controls[0].selected = false;
  updated.controls[1].selected = true;
  for (const [result, verified] of [
    [updated, true],
    [view, false],
    [{ ...updated, windowId: 'other' }, false],
    [{ ...updated, foreground: false }, false],
    [{ ...updated, sensitive: true }, false],
  ]) {
    let writes = 0,
      snapshots = 0;
    const instant = new InstantControl({
      control: {
        execute() {
          writes++;
          return { ok: true, undisturbed: true, windowId: view.windowId };
        },
      },
      wait: async () => {},
    });
    const response = await instant.run(
      { kind: 'nextTab' },
      {
        view,
        signal: new AbortController().signal,
        capability: { valid: () => true, matches: (v) => v.windowId === view.windowId },
        read: async () => view,
        snapshot: async () => {
          snapshots++;
          return result;
        },
      },
    );
    assert.equal(response.verified, verified);
    assert.equal(writes, 1);
    assert.equal(snapshots, 1);
  }
});

test('a recovered tab strip is the origin and result of a trip, even on a no-op step', async () => {
  const session = { steps: 0, maxSteps: 20 };
  const writes = [];
  let samples = 0;
  const current = structuredClone(view);
  const incomplete = () => ({ ...current, controls: [], tabStripIncomplete: true });
  const instant = new InstantControl({
    control: {
      requireSession: () => session,
      execute({ controlId }) {
        writes.push(controlId);
        for (const row of current.controls.filter((c) => c.browserTab))
          row.selected = row.id === controlId;
        return { ok: true, undisturbed: true, windowId: view.windowId };
      },
    },
    wait: async () => {},
  });
  const options = {
    view: incomplete(),
    read: async () => incomplete(),
    snapshot: async () => {
      samples++;
      return structuredClone(current);
    },
    signal: new AbortController().signal,
    capability: { valid: () => true, matches: () => true },
  };
  const stay = await instant.sequence([{ kind: 'tab', index: 1 }], options);
  assert.equal(stay.result.verified, true);
  assert.equal(selectedTab(stay.view)?.id, 'a');
  assert.deepEqual(writes, []);
  const trip = await instant.sequence(
    [{ kind: 'nextTab' }, { kind: 'tab', origin: true }],
    options,
  );
  assert.equal(trip.result.verified, true);
  assert.equal(selectedTab(trip.view)?.id, 'a');
  assert.deepEqual(writes, ['b', 'a']);
  assert.equal(samples, 4);
});

test('a partial native strip cannot confirm a shortcut using popup title evidence', () => {
  const before = { ...view, findFocused: true, untrustedTitle: 'Alpha' };
  const after = { ...before, tabStripIncomplete: true, untrustedTitle: 'Bravo' };
  assert.equal(verifiedShortcut(before, after, { kind: 'nextTab' }), false);
});

test('interrupting a slow tab refresh prevents all input', async () => {
  const cancel = new AbortController();
  let writes = 0;
  const instant = new InstantControl({ control: { execute: () => writes++ } });
  await assert.rejects(
    instant.run(
      { kind: 'nextTab' },
      {
        signal: cancel.signal,
        view: { ...view, tabStripIncomplete: true, controls: [] },
        snapshot: async () => {
          cancel.abort();
          return view;
        },
        capability: { valid: () => true, matches: () => true },
      },
    ),
    { name: 'AbortError' },
  );
  assert.equal(writes, 0);
});

test('desktop tabs require a complete, unambiguous strip and use Select rather than browser shortcuts', async () => {
  const before = {
    windowId: '1',
    processId: '2',
    startedAtTicks: '3',
    executable: 'editor.exe',
    foreground: true,
    controls: ['a', 'b', 'c'].map((id, i) => ({
      id,
      label: 'Item ' + id,
      role: 'TabItem',
      tabGroup: 'strip',
      selected: i === 2,
      actions: ['select'],
    })),
  };
  const command = { kind: 'nextTab' };
  assert.equal(canNavigateWindow(before, command), true);
  assert.equal(
    canNavigateWindow(before, { kind: 'navigation', steps: [command, { kind: 'reload' }] }),
    false,
  );
  assert.equal(canNavigateWindow({ ...before, truncated: true }, command), false);
  const cut = {
    ...before,
    tabStripIncomplete: true,
    controls: before.controls.slice(0, 2).map((row) => ({ ...row, selected: row.id === 'b' })),
  };
  assert.equal(canNavigateWindow(cut, command), false);
  const other = { ...before.controls[0], id: 'd', tabGroup: 'secondary' };
  const more = (extra) => ({ ...before, controls: [...before.controls, extra] });
  assert.equal(canNavigateWindow(more(other), command), false);
  assert.equal(canNavigateWindow(more({ ...other, webContent: true }), command), true);
  assert.equal(
    canNavigateWindow(more({ ...other, tabGroup: 'strip', selected: true }), command),
    false,
  );
  const selected = {
    ...before,
    controls: before.controls.map((c) => ({ ...c, selected: c.id === 'a' })),
  };
  const calls = [];
  const instant = new InstantControl({
    control: {
      execute(args) {
        calls.push(args);
        return { ok: true, undisturbed: true, windowId: '1' };
      },
    },
    wait: async () => {},
  });
  const run = (read) =>
    instant.run(command, {
      signal: new AbortController().signal,
      view: before,
      read,
      capability: {},
    });
  assert.equal((await run(() => selected)).verified, true);
  assert.equal(calls[0].operation, 'select');
  assert.equal(calls[0].controlId, 'a');
  assert.equal(
    (
      await run(() => ({
        ...selected,
        controls: selected.controls.map((c) => ({ ...c, tabGroup: 'new' })),
      }))
    ).verified,
    false,
  );
  assert.equal(calls.length, 2);
});
test('scrolling off-pointer requires exactly one supported observable surface', () => {
  const area = { scroll: 0, x: 20, y: 10, width: 100, height: 140, actions: ['scroll'] };
  const panel = { ...area, x: 140 };
  const sample = { controls: [area], underPointer: false, pointerX: 240, pointerY: 110 };
  assert.equal(scrollSurface(sample), area);
  sample.controls.push(panel);
  assert.equal(scrollSurface(sample), null);
  Object.assign(sample, { underPointer: true, pointerX: 150 });
  assert.equal(scrollSurface(sample), panel);
  assert.equal(scrollSurface({ ...sample, controls: [{ ...area, truncated: true }] }), null);
});

test('a same-tab restriction narrows a positive task and cannot undo a denial or a condition', async () => {
  const route = (goal) =>
    modelRoute({
      goal,
      interpret: async () => ({ intent: 'task' }),
      valid: () => true,
      onEvent: () => {},
      signal: new AbortController().signal,
    });
  for (const goal of [
    "Walk through these steps. Don't leave this tab.",
    'Complete the form without leaving this tab',
    'Доведи проверку до конца, не покидая эту вкладку',
  ])
    assert.deepEqual(await route(goal), { kind: 'task', withinWindow: true, lockTab: true });
  for (const goal of [
    "Don't answer. Don't leave this tab",
    'Не отвечай, не покидая эту вкладку',
    "How do I open it? Don't leave this tab",
    "If the box is blue, do this. Don't leave this tab",
  ])
    assert.equal((await route(goal)).kind, 'notice', goal);
});

import { shortEndpoint } from '../apps/desktop/realtime/routing.mjs';
import { returnTrip } from '../apps/desktop/realtime/navigation.mjs';

test('speech only shortens the pause for whole known commands, without running a partial instruction', () => {
  for (const text of [
    'Next tab.',
    'Открой мне, пожалуйста, почту на Яндексе.',
    'Scroll down.',
    'Прокрутив вверх.',
    'Open the next tab and scroll down.',
  ])
    assert.equal(shortEndpoint(text), true, text);
  for (const text of [
    'Next tab,',
    'Next tab and',
    'Do not open mail.',
    'Click Delete',
    'Start the review.',
    'Открой Яндекс почту и скажи, кто мне написал.',
  ])
    assert.equal(shortEndpoint(text), false, text);
});

test('a pause after navigation preserves a short-lived explicit return to the same tab only', () => {
  const prev = { at: 100, id: 'native-1', page: 'original-target' };
  const goal = 'Then scroll down. Then go back to the original tab.';
  const cmd = returnTrip(goal, prev, 1500);
  assert.equal(cmd.origin, prev.id);
  assert.equal(cmd.sourcePage, prev.page);
  assert.deepEqual(
    cmd.steps.map((s) => s.kind),
    ['scroll', 'tab'],
  );
  assert.ok(!returnTrip(goal, prev, 12100));
  assert.ok(!returnTrip(goal, undefined, 1200));
  assert.ok(!returnTrip('Then click Send. Then go back to the original tab.', prev, 1400));
  assert.ok(!returnTrip('Do not return to the original tab.', prev, 1400));
});

test('a scoped workflow reaches the action model intact without an extra classification', async () => {
  let calls = 0;
  const route = (goal) =>
    modelRoute({
      goal,
      interpret: async () => {
        calls++;
        return { intent: 'clarify', reply: 'Which one?' };
      },
      valid: () => true,
      onEvent() {},
      signal: new AbortController().signal,
    });
  assert.deepEqual(
    await route("Open the review and take it through to the final summary. Don't leave this tab."),
    { kind: 'task', withinWindow: true, lockTab: true },
  );
  assert.deepEqual(await route('Открой почту и найди письмо'), { kind: 'task' });
  assert.equal(calls, 0);
  for (const request of [
    'Do not open mail and click Send',
    'Open mail if it is ready and click Send',
    'Как открыть почту и найти письмо?',
    'Open mail and',
  ]) {
    assert.equal((await route(request)).kind, 'clarify');
  }
  assert.equal(calls, 4);
});

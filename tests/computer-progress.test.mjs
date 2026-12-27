// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  observedProgress,
  outlineWindow,
  progressHint,
  requestedPage,
  stableControlEvidence,
} from '../apps/desktop/computer-progress.mjs';
import { ComputerTaskScope } from '../apps/desktop/computer-task-scope.mjs';
import { computerPlanner, computerActionSchema } from '../apps/desktop/computer-planner.mjs';
import {
  asKeyPress,
  browserPlan,
  pageEvidenceHint,
} from '../apps/desktop/computer-browser-plan.mjs';
import { browserKeys } from '../apps/desktop/realtime/commands.mjs';

const field = { untrustedLabel: 'City', editable: true, untrustedValue: 'Private town' };
const result = { untrustedLabel: 'New address saved' };
const other = { surface: 'taskbar', untrustedLabel: 'Other app pinned' };
const data = { window: { windowId: '23' }, targets: [field, other, result] };
const typed = {
  action: 'enter_text',
  windowId: '23',
  target: 'City',
  text: 'Private town',
  ok: true,
};
const clicked = { action: 'click', windowId: '23', target: 'Submit', ok: true };

test('current evidence distinguishes a filled field from the result of a later click', () => {
  const change = new Set([result.untrustedLabel, other.untrustedLabel, 'Obsolete']);
  const initial = observedProgress(data, [typed], change);
  assert.deepEqual(initial, { fieldsAlreadyMatch: ['City'] });
  const final = observedProgress(data, [typed, clicked], change);
  assert.deepEqual(final, {
    fieldsAlreadyMatch: ['City'],
    newLabels: ['New address saved'],
    clickedControlsNoLongerPresent: ['Submit'],
  });
  assert.doesNotMatch(progressHint(final), /Private town|Other app|Obsolete/);
  assert.equal(progressHint(undefined), '');
  const stillThere = { ...data, targets: [result, { untrustedLabel: 'Submit' }] };
  assert.deepEqual(observedProgress(stillThere, [clicked], change), {
    newLabels: ['New address saved'],
  });
  assert.equal(observedProgress(data, [clicked], new Set()), undefined);
});

test('missing, ambiguous, stale, sensitive and mismatched observations never certify a field', () => {
  for (const view of [
    { ...data, window: { windowId: '0' } },
    { ...data, targets: [field, { ...field, untrustedValue: 'other' }] },
    { ...data, targets: [{ ...field, untrustedValue: 'Private' }] },
    { ...data, targets: [{ ...field, untrustedLabel: 'Town' }] },
    { ...data, targets: [{ ...field, password: true }] },
    { ...data, observationUnavailable: true },
    { ...data, window: { ...data.window, sensitive: true } },
  ])
    assert.equal(observedProgress(view, [typed]), undefined);
  assert.equal(observedProgress(data, [typed, { ...clicked, ok: false }]), undefined);
  assert.equal(observedProgress(data, [typed, { ...clicked, windowId: 'side' }]), undefined);
  assert.equal(observedProgress(data, [{ ...typed, ok: false }]), undefined);
  assert.equal(observedProgress(data, []), undefined);
  const title = outlineWindow({
    ...data,
    targets: [...data.targets, { password: true, untrustedLabel: 'password' }],
  });
  assert.deepEqual(title, { untrustedControlLabels: ['City', 'New address saved'] });
  assert.doesNotMatch(JSON.stringify(title), /Private town|pinned|password/);
});

test('planning omits out-of-scope taskbar entries but preserves explicit switches, without mutating the observation', () => {
  const scope = new ComputerTaskScope('Fill City and then switch to Notepad.');
  const pinned = { surface: 'taskbar', untrustedLabel: 'Notepad pinned' };
  const view = { ...data, targets: [field, other, pinned, { ...pinned, notificationArea: true }] };
  assert.equal(scope.planningView(view), view);
  scope.bind(null, { windowId: '23', focused: true });
  assert.deepEqual(scope.planningView(view).targets, [field, pinned]);
  assert.equal(view.targets.length, 4);
  const web = new ComputerTaskScope('Search the web', null, { web: true });
  web.bind(null, { windowId: '23', focused: true });
  assert.equal(web.planningView(view), view);
});

test('native outline contracts cannot invent web prerequisites or leak into later web tasks', async () => {
  const requests = [];
  const planner = computerPlanner({
    model: 'local',
    url: 'http://127.0.0.1:1234',
    fetchImpl: async (_url, { body }) => {
      requests.push(JSON.parse(body));
      return Response.json({
        done: true,
        message: {
          content: JSON.stringify({
            milestones: [],
            outcome: { label: 'Save', successCriterion: 'Saved' },
          }),
        },
      });
    },
  });
  for (const options of [
    { webAllowed: false, currentWindow: outlineWindow(data) },
    { webAllowed: false },
    { webAllowed: true },
  ])
    await planner.outline(
      { originalOwnerGoal: 'Save', language: 'en', ...options },
      { signal: AbortSignal.timeout(1000) },
    );
  const actions = requests.map(
    (r) => r.format.properties.milestones.items.properties.verifyOn?.properties.action.enum,
  );
  assert.deepEqual(actions, [undefined, ['launch'], ['open_url', 'browser_search', 'launch']]);
  assert.doesNotMatch(JSON.stringify(requests), /Private town/);
});

const page = {
  window: { windowId: '23', browserExecutable: 'browser' },
  targets: [
    { browserAddress: true, untrustedValue: 'sample.invalid/a?q=x' },
    {
      browserAddress: true,
      browserDocumentAddress: true,
      untrustedValue: 'http://sample.invalid/a?q=x',
    },
    {
      pageContent: false,
      selected: true,
      role: 'ControlType.TabItem',
      untrustedLabel: 'Browser title',
    },
    { pageContent: true, role: 'ControlType.CheckBox', untrustedLabel: 'Red', toggled: 0 },
    { pageContent: true, role: 'ControlType.CheckBox', untrustedLabel: 'Blue', toggled: 1 },
  ],
};
const goal = 'Visit http://sample.invalid/a?q=x and select Blue.';
test('a live page avoids a duplicate outline only for an unambiguous exact active URL', () => {
  const onRequestedPage = (view, goal) => Boolean(requestedPage(view, goal));
  assert.deepEqual(requestedPage(page, goal + ' https://other.invalid/'), {
    position: 1,
    total: 2,
  });
  assert.equal(requestedPage(page, goal + goal.replace('Visit', ' Visit')), undefined);
  assert.equal(onRequestedPage(page, goal), true);
  for (const other of [
    goal.replace('http:', 'https:'),
    goal.replace('q=x', 'q=y'),
    goal + ' https://owner@other.invalid/',
    '',
    goal.replace('sample', 'sample@sample'),
  ])
    assert.equal(onRequestedPage(page, other), false);
  for (const other of [
    { ...page, targets: page.targets.slice(0, 3) },
    { ...page, targets: page.targets.map((t, i) => (i === 0 ? { ...t, focused: true } : t)) },
    {
      ...page,
      targets: page.targets.map((t, i) =>
        i === 1 ? { ...t, untrustedValue: 'http://other.invalid/' } : t,
      ),
    },
    { ...page, observationUnavailable: true },
    { ...page, window: data.window },
    { ...page, window: { ...page.window, sensitive: true } },
  ])
    assert.equal(onRequestedPage(other, goal), false);
});
test('toggle hints use the current state and omit browser chrome, passwords and other windows', () => {
  const view = {
    ...page,
    targets: [
      ...page.targets,
      { ...other, toggled: 1 },
      { ...page.targets[3], password: true, untrustedLabel: 'secret' },
      { pageContent: false, toggled: 1, untrustedLabel: 'toolbar' },
    ],
  };
  const progress = observedProgress(view, [], null, goal);
  assert.deepEqual(progress, {
    requestedPageOpen: true,
    activeBrowserTab: true,
    checked: ['Blue'],
    unchecked: ['Red'],
  });
  assert.doesNotMatch(progressHint(progress), /sample.invalid|secret|toolbar|pinned/);
});
test('outcome review rejects stale field values and checkbox states including ambiguous controls', () => {
  const newer = { ...data, targets: [{ ...field, untrustedValue: 'new' }] };
  for (const label of ['City', 'Private town', 'City: Private town']) {
    assert.equal(stableControlEvidence(data, data, label), true);
    assert.equal(stableControlEvidence(data, newer, label), false);
  }
  assert.equal(stableControlEvidence(data, newer, 'New address saved'), true);
  const changed = {
    ...page,
    targets: page.targets.map((t) => (t.untrustedLabel === 'Red' ? { ...t, toggled: 1 } : t)),
  };
  assert.equal(stableControlEvidence(page, changed, 'Red'), false);
  assert.equal(stableControlEvidence(page, changed, 'Blue'), true);
  assert.equal(
    stableControlEvidence(page, { ...page, targets: [...page.targets, page.targets[4]] }, 'Blue'),
    false,
  );
});

const webView = {
  window: page.window,
  webAllowed: true,
  targets: [
    {
      targetId: 'address',
      browserAddress: true,
      pageContent: false,
      editable: true,
      untrustedLabel: 'Browser address',
    },
    { targetId: 'page', pageContent: true, untrustedLabel: 'Document' },
  ],
};
test('document scroll anchors never point at chrome or another window', () => {
  const schema = computerActionSchema(webView, { type: 'string', enum: ['Document'] });
  const branch = schema.anyOf.find((s) => s.properties.action.const === 'scroll');
  assert.ok(branch.required.includes('targetId'));
  assert.deepEqual(branch.properties.targetId.enum, ['page']);
});
test('browser semantics are a subset of current keyboard permissions with shared voice chords', () => {
  const schema = computerActionSchema(webView, { type: 'string', enum: ['Document'] });
  const snapshot = structuredClone(schema);
  const extended = browserPlan(schema, webView);
  const names = extended.schema.anyOf.map((s) => s.properties.action.const);
  for (const [command, key] of [
    ['find_in_page', 'find'],
    ['go_back', 'back'],
    ['go_forward', 'forward'],
    ['new_tab', 'newTab'],
  ]) {
    assert.ok(names.includes(command));
    const action = asKeyPress({ action: command, summary: 'Now', plan: [] });
    assert.deepEqual(action, {
      action: 'press_keys',
      keys: browserKeys[key],
      summary: 'Now',
      plan: [],
    });
    assert.notEqual(action.keys, browserKeys[key]);
  }
  for (const partial of [
    { window: {} },
    { webAllowed: false },
    { webAllowed: undefined },
    { observationUnavailable: true },
    { keyboardOnly: true },
    { fileChooser: {} },
    { pageSearchRequired: true },
    { siteSearch: { phase: 'submit' } },
  ]) {
    assert.equal(browserPlan(schema, { ...webView, ...partial }), undefined);
  }
  assert.deepEqual(schema, snapshot);
  const keys = snapshot.anyOf.find((s) => s.properties.action.const === 'press_keys');
  keys.properties.keys.items = { const: 'ENTER' };
  assert.equal(browserPlan(snapshot, webView), undefined);
  assert.equal(browserPlan({ anyOf: [] }, webView), undefined);
});
test('an owned Find widget is scoped to the same process, start time and browser owner', () => {
  const scope = new ComputerTaskScope('Use the browser to find some text', null, { web: true });
  const identity = { processId: '56', startedAtTicks: '222' };
  scope.bind(null, { windowId: '23', focused: true, ...identity });
  const popup = { window: { ...page.window, windowId: '42', browserFindOwner: '23' } };
  assert.equal(scope.ownsForeground(popup, identity), true);
  assert.equal(scope.ownsForeground(popup, { ...identity, startedAtTicks: '900' }), false);
  assert.equal(scope.ownsForeground(popup, { ...identity, processId: '95' }), false);
  assert.equal(
    scope.ownsForeground({ window: { ...popup.window, browserFindOwner: '75' } }, identity),
    false,
  );
  assert.equal(
    scope.ownsForeground({ window: { ...popup.window, browserExecutable: undefined } }, identity),
    false,
  );
  const schema = computerActionSchema(webView, { type: 'string', enum: ['Document'] });
  const findSchema = browserPlan(schema, { ...webView, ...popup }).schema;
  const actions = findSchema.anyOf.map((s) => s.properties.action.const);
  assert.ok(actions.includes('enter_text'));
  for (const name of ['find_in_page', 'open_url', 'browser_search', 'click', 'launch'])
    assert.ok(!actions.includes(name));
});
test('changing page receipts inform review without reusing stale or unrelated input', () => {
  const view = {
    ...page,
    targets: [...page.targets, { pageContent: true, untrustedLabel: 'Result' }],
  };
  const step = { windowId: '23', action: 'press_keys', keys: ['ALT', 'LEFT'], ok: true };
  const changes = new Set(['Result', 'Not present']);
  const progress = observedProgress(view, [step], changes);
  assert.equal(progress.historyNavigation, true);
  assert.deepEqual(progress.newLabels, ['Result']);
  for (const other of [
    { ...step, keys: ['CTRL', 'F'] },
    { ...step, windowId: '12' },
    { ...step, ok: false },
  ])
    assert.equal(observedProgress(view, [other], changes)?.historyNavigation, undefined);
  assert.equal(observedProgress(view, [step], new Set())?.historyNavigation, undefined);
  const scroll = { ...step, action: 'scroll' };
  assert.equal(observedProgress(view, [scroll], changes).afterScroll, true);
  assert.equal(observedProgress(view, [scroll], new Set()).sameLabelsAfterScroll, true);
});

test('browser tab evidence uses native selection, not matching links, page text or typed URLs', () => {
  const goal =
    'Visit https://test.invalid/left and https://test.invalid/right in two tabs. Leave Atlas active.';
  const tab = { role: 'TabItem', pageContent: false, untrustedLabel: 'Atlas - 12 MB' };
  const active = { ...tab, selected: true, untrustedLabel: 'Reports' };
  const link = { role: 'Hyperlink', pageContent: true, untrustedLabel: 'Atlas' };
  const view = { ...page, targets: [tab, active, link] };
  const progress = { activeRequestedUrl: { position: 2, total: 2 } };
  const prompt = pageEvidenceHint(view, goal, progress);
  assert.match(prompt, /tab count: 2.*Selected URL 2 of 2/u);
  assert.match(prompt, /NOT active.*"Atlas"/u);
  const selected = {
    ...view,
    targets: [{ ...tab, selected: true }, { ...active, selected: false }, link],
  };
  assert.doesNotMatch(pageEvidenceHint(selected, goal, progress), /NOT active/u);
  for (const invalid of [
    { ...tab, sensitive: true },
    { ...tab, surface: 'taskbar' },
    { ...tab, pageContent: true },
  ])
    assert.doesNotMatch(
      pageEvidenceHint({ ...view, targets: [active, invalid] }, goal, progress),
      /Atlas/u,
    );
  assert.equal(
    pageEvidenceHint({ ...view, window: { ...view.window, sensitive: true } }, goal, progress),
    '',
  );
  assert.match(pageEvidenceHint(view, goal, {}), /named hyperlink/u);
  assert.equal(
    pageEvidenceHint({ ...view, targets: [link] }, goal, { historyNavigation: true }),
    '',
  );
  const bar = { targetId: 'address-1', browserAddress: true, focused: true, editable: true };
  const empty = { ...view, targets: [...view.targets, bar] };
  const opened = { action: 'press_keys', keys: ['CTRL', 'T'], windowId: '23', ok: true };
  const fresh = observedProgress(empty, [opened], new Set(), goal);
  assert.equal(fresh.emptyNewTab, true);
  assert.match(pageEvidenceHint(empty, goal, fresh), /address-1/u);
  assert.doesNotMatch(pageEvidenceHint(empty, goal, fresh), /Atlas|hyperlink/u);
  const entered = {
    action: 'enter_text',
    windowId: '23',
    ok: true,
    text: 'https://test.invalid/right',
  };
  const draft = { ...view, targets: [...view.targets, { ...bar, untrustedValue: entered.text }] };
  const prepared = observedProgress(draft, [opened, entered], new Set(), goal);
  assert.equal(prepared.ownerUrlEntered, true);
  assert.match(pageEvidenceHint(draft, goal, prepared), /draft.*ENTER/u);
  assert.equal(
    observedProgress(draft, [entered], new Set(), 'See a page').ownerUrlEntered,
    undefined,
  );
});

test('native find text is not a match unless the same window reports a stable positive count', () => {
  const view = { window: { ...page.window, browserFindOwner: '3' }, targets: [field] };
  const highlighted = {
    ...view,
    window: { ...view.window, browserFindMatches: { index: 1, total: 5 } },
  };
  const before = observedProgress(view, [typed]);
  assert.equal(before.highlightedMatch, undefined);
  assert.deepEqual(observedProgress(highlighted, [typed]).highlightedMatch, { index: 1, total: 5 });
  const zero = { ...view, window: { ...view.window, browserFindMatches: { index: 0, total: 0 } } };
  assert.equal(observedProgress(zero, [typed]).highlightedMatch, undefined);
  assert.equal(stableControlEvidence(highlighted, highlighted, 'City'), true);
  assert.equal(stableControlEvidence(highlighted, zero, 'City'), false);
  assert.equal(stableControlEvidence(highlighted, view, 'City'), false);
  assert.equal(
    stableControlEvidence(
      highlighted,
      { ...highlighted, window: { ...highlighted.window, browserFindOwner: '4' } },
      'City',
    ),
    false,
  );
});

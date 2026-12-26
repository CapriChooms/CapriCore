// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { desktopCommand } from '../apps/desktop/realtime/routing.mjs';
import {
  documentSearch,
  searchField,
  fillSearch,
} from '../apps/desktop/realtime/document-search.mjs';
import { verifiedShortcut, InstantControl } from '../apps/desktop/realtime/instant.mjs';

const hash = (text) => createHash('sha256').update(text).digest('hex');
const item = {
  role: 'Edit',
  label: 'Find',
  version: hash(''),
  empty: true,
  id: '1',
  actions: ['set'],
  browserFind: true,
};
const view = {
  windowId: '1',
  processId: '2',
  startedAtTicks: '3',
  stamp: 'doc',
  executable: 'chrome.exe',
  focusId: '1',
  findFocused: true,
  foreground: true,
  controls: [item],
};
const text = 'Красный and blue';
const typed = { ...view, controls: [{ ...item, version: hash(text), empty: false }] };
const signal = new AbortController().signal;
test('owner search is scoped to the document and exact literal, including quoted separators', () => {
  for (const [phrase, query] of [
    ['Find the word inventory on this page.', 'inventory'],
    ['Найди слово коробка на странице.', 'коробка'],
    ['Найди на этой странице «Красный and blue»', text],
    ['Find "Next tab and scroll down" in this document', 'Next tab and scroll down'],
    ['Busca la palabra pájaro en esta página', 'pájaro'],
    ['Trouve le mot bonjour sur cette page', 'bonjour'],
    ['Suche das Wort Name auf dieser Seite', 'Name'],
  ])
    assert.equal(desktopCommand(phrase).steps[0].needle, query, phrase);
  assert.deepEqual(desktopCommand('Next tab and find "Row 95" on this page').steps, [
    { kind: 'nextTab' },
    { kind: 'find', needle: 'Row 95' },
  ]);
  for (const s of [
    'Find my email',
    'Search for flights on the web',
    'Do not find a word on this page',
    'Find on page "bad\ntext"',
    'Find without scope',
    'Найди на странице',
    'Find on page ' + 'x'.repeat(161),
  ])
    assert.equal(documentSearch(s), null, s);
});
test('a web edit or stale focus can never receive even a literal page search', async () => {
  for (const change of [
    { focusId: 'other' },
    { sensitive: true },
    { foreground: false },
    { loading: true },
    { executable: 'unknown.exe' },
    ...[
      { webContent: true },
      { browserFind: false },
      { truncated: true },
      { role: 'Document' },
      { actions: [] },
      { version: 'bad' },
    ].map((props) => ({ controls: [{ ...item, ...props }] })),
  ])
    assert.equal(searchField({ ...view, ...change }), null);
  const base = {
    before: view,
    view,
    text,
    valid: () => true,
    read: async () => typed,
    write: () => assert.fail('stale target'),
    signal,
    wait: async () => {},
  };
  for (const v of [
    { ...view, stamp: 'elsewhere' },
    { ...view, controls: [] },
    { ...view, controls: [item, item] },
  ]) {
    let count = 0;
    const result = await fillSearch({ ...base, view: v, write: () => count++ });
    assert.equal(count, 0);
    assert.notEqual(result.reason, 'searched');
  }
  assert.equal((await fillSearch({ ...base, view: typed })).reason, 'searched');
  for (const after of [typed, view, { ...typed, stamp: 'other' }, { ...typed, focusId: 'other' }]) {
    const writes = [];
    const result = await fillSearch({
      ...base,
      read: async () => after,
      write: async (args) => {
        writes.push(args);
        return { ok: true, undisturbed: true };
      },
    });
    assert.deepEqual(writes, [
      { action: 'uia', operation: 'set', controlId: '1', text, browserFind: true },
    ]);
    assert.equal(result.reason, after === typed ? 'searched' : 'uncertain');
  }
});
test('opening Find and entering text share the same session step budget', async () => {
  const session = { maxSteps: 1, steps: 0 };
  const instant = new InstantControl({ control: { requireSession: () => session } });
  instant.run = () => assert.fail('cannot open a search with no budget left to enter text');
  const op = await instant.sequence([{ kind: 'find', needle: text }], { view, signal });
  assert.equal(op.result.verified, false);
});
test('switch verification from a Chromium popup accepts changing accessibility decorations only when unique', () => {
  const popup = { ...view, untrustedTitle: 'Example - Google Chrome' };
  const tab = (label, selected) => ({
    id: label,
    role: 'TabItem',
    label,
    browserTab: true,
    selected,
  });
  const after = {
    ...view,
    untrustedTitle: 'Inbox - Google Chrome',
    findFocused: false,
    controls: [tab('Example - Memory usage - 29.5 MB', false), tab('Inbox', true)],
  };
  assert.equal(verifiedShortcut(popup, after, { kind: 'nextTab' }), true);
  after.controls.push(tab('Example', false));
  assert.equal(verifiedShortcut(popup, after, { kind: 'nextTab' }), false);
});

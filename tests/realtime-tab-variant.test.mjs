// SPDX-License-Identifier: GPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tabVariant } from '../apps/desktop/realtime/tab-variant.mjs';

const request = (name = 'зеленую') => ({ kind: 'navigation', steps: [{ kind: 'tab', name }] });
const view = (...names) => ({
  foreground: true,
  windowId: '37',
  processId: '48',
  startedAtTicks: '7737886',
  stamp: 'window',
  documentKey: 'first',
  controls: [
    'Inbox – unshared private caption',
    ...(names.length ? names : ['Project — Зелёная']),
  ].map((label, i) => ({
    role: 'TabItem',
    id: 't' + i,
    label,
    selected: i === 0,
    actions: ['select'],
    browserTab: true,
  })),
});
const options = (change = {}) => ({
  model: { name: 'active' },
  signal: new AbortController().signal,
  valid: () => true,
  read: async () => view(),
  match: async () => [0],
  ...change,
});
test('a grammatical case ending needs a unique title, model agreement and the same fresh tab', async () => {
  const fresh = view();
  let called = 0;
  const got = await tabVariant(
    request(),
    view(),
    options({
      match: async ({ labels, choices, inflection }) => {
        called++;
        assert.deepEqual(labels, ['зеленую']);
        assert.deepEqual(choices, ['зеленая']);
        assert.ok(inflection);
        return [0];
      },
      read: async () => fresh,
    }),
  );
  assert.equal(called, 1);
  assert.equal(got.view, fresh);
  assert.deepEqual(got.steps, [{ kind: 'tab', name: 'зелёная' }]);
});

test('labels are never exported for a partial surface, another operation, numeric mismatch or ambiguous name', async () => {
  const no = options({ match: assert.fail, read: assert.fail });
  for (const command of [
    { ...request(), query: 'read this' },
    { ...request(), follow: { goal: 'click Next' } },
    { ...request(), kind: 'survey' },
    { ...request(), steps: [...request().steps, { kind: 'nextTab' }] },
    { ...request(), steps: [{ ...request().steps[0], offset: 1 }] },
    request('зеленая'),
    request('зел'),
    request('2'),
    request('зеленую 42'),
  ])
    assert.equal(await tabVariant(command, view('Зелёная 43'), no), undefined);
  const web = view();
  web.controls[1].webContent = true;
  const masked = view();
  masked.controls[1].truncated = true;
  for (const before of [
    { ...view(), foreground: false },
    { ...view(), sensitive: true },
    { ...view(), loading: true },
    { ...view(), modal: true },
    { ...view(), tabStripIncomplete: true },
    { ...view(), truncated: true },
    view('зеленая', 'Зелёная'),
    view('зеленая', 'зеленой'),
    web,
    masked,
  ])
    assert.equal(await tabVariant(request(), before, no), undefined);
});
test('a model cannot authorize a different caption, page, id or process, or revive a revoked turn', async () => {
  for (const reply of [null, [], [1], [0, 0]]) {
    assert.equal(
      await tabVariant(request(), view(), options({ match: async () => reply, read: assert.fail })),
      undefined,
    );
  }
  const different = view();
  different.controls[1].id = 'replaced';
  for (const changed of [
    different,
    view('зеленой'),
    view('Зелёная', 'Зелёная'),
    view('Зелёная', 'зеленую'),
    { ...view(), processId: '93' },
    { ...view(), documentKey: 'second' },
    { ...view(), foreground: false },
    { ...view(), sensitive: true },
    { ...view(), loading: true },
  ])
    assert.equal(
      await tabVariant(request(), view(), options({ read: async () => changed })),
      undefined,
    );
  let live = true;
  assert.equal(
    await tabVariant(
      request(),
      view(),
      options({
        valid: () => live,
        match: async () => {
          live = false;
          return [0];
        },
        read: assert.fail,
      }),
    ),
    undefined,
  );
});

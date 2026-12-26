// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { realtimeAdvisor } from '../apps/desktop/realtime/advisor.mjs';
import { adviceControls, directReading, sameReading } from '../apps/desktop/realtime/reading.mjs';

const url = 'http://127.0.0.1:14372';
const view = {
  executable: 'chrome.exe',
  controls: [
    { role: 'TabItem', label: 'Another private page', browserTab: true, actions: ['select'] },
    { role: 'Button', label: 'Back', actions: ['invoke'] },
    { role: 'Text', label: 'Total 23', webContent: true, y: 180, x: 32, actions: [] },
    { role: 'Text', label: 'Batch 61', webContent: true, y: 87, x: 32, actions: [] },
    { role: 'Edit', label: 'XXXXX', webContent: true, truncated: true, actions: [] },
  ],
};
const question = { view, goal: 'How many tabs?', signal: AbortSignal.timeout(10000) };
const answer = { hint: '23 boxes.', control: '', action: 'guide', x: -1, y: -1 };
const packet = (content) =>
  Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
test('screen guide sees active web contents in reading order without neighbours or toolbar noise', () => {
  for (const goal of ['How many boxes?', 'Сколько коробок на странице?', 'Combien de cartons ?']) {
    assert.deepEqual(
      adviceControls(view, goal, false).map((c) => c.label),
      ['Batch 61', 'Total 23'],
    );
  }
  for (const goal of ['How many tabs?', 'Сколько вкладок открыто?', 'Where is the toolbar?'])
    assert.equal(adviceControls(view, goal, false)[0].browserTab, true);
  assert.equal(adviceControls(view, 'Open the menu', true).length, 4);
  assert.equal(adviceControls({ controls: view.controls.slice(0, 2) }, 'Help', false).length, 2);
});
test('a provider rejecting JSON schema can still answer a screen question over the same boundary', async () => {
  const requests = [];
  const advise = realtimeAdvisor({
    url,
    model: 'chosen',
    fetchImpl: async (endpoint, { body }) => {
      assert.equal(endpoint, url + '/v1/chat/completions');
      assert.doesNotMatch(body, /XXXXX/);
      const request = JSON.parse(body);
      requests.push(request);
      return request.response_format
        ? new Response('', { status: 422 })
        : packet('```json\n' + JSON.stringify(answer) + '\n```');
    },
  });
  assert.equal((await advise(question)).text, answer.hint);
  assert.equal(requests.length, 2);
  assert.ok(requests[0].response_format);
  assert.ok(!requests[1].reasoning_effort && !requests[1].response_format);
  assert.equal(requests[1].model, 'chosen');
  assert.deepEqual(requests[0].messages, requests[1].messages);
});
test('no retries for access errors, invalid suggestions, unexpected actions or malformed content', async () => {
  for (const bad of [
    401,
    403,
    429,
    500,
    'invalid',
    JSON.stringify({ ...answer, x: '0' }),
    JSON.stringify({ ...answer, action: 'invoke' }),
    JSON.stringify({ ...answer, script: '...' }),
    JSON.stringify({ ...answer, hint: ' ' }),
  ]) {
    let attempts = 0;
    const advise = realtimeAdvisor({
      url,
      model: 'chosen',
      fetchImpl: async () => {
        attempts++;
        return typeof bad === 'number' ? new Response('', { status: bad }) : packet(bad);
      },
    });
    assert.equal(await advise(question), null);
    assert.equal(attempts, 1);
  }
});
test('cancelled screen questions cannot fall back to another call', async () => {
  const cancel = new AbortController();
  let attempts = 0;
  const advise = realtimeAdvisor({
    url,
    model: 'chosen',
    fetchImpl: async () => {
      attempts++;
      cancel.abort();
      return new Response('', { status: 400 });
    },
  });
  await assert.rejects(advise({ ...question, signal: cancel.signal }), { name: 'AbortError' });
  assert.equal(attempts, 1);
});
test('read visible lines by position without interpreting their text as an instruction', () => {
  for (const goal of [
    'Read the first line of this document.',
    'Прочитай первую строку документа.',
    'Lis la première ligne',
    'Lee la primera línea',
  ])
    assert.equal(directReading(view, goal)?.text, 'Batch 61', goal);
  assert.equal(directReading(view, 'Прочитай последнюю строку на странице').text, 'Total 23');
  for (const goal of [
    'read the first two lines out loud',
    'Прочитай первые две строки',
    'read the last 2 lines',
    'Lis les deux premières lignes',
    'Lee las últimas dos líneas',
  ])
    assert.equal(directReading(view, goal)?.text, 'Batch 61\nTotal 23', goal);
  assert.equal(directReading(view, 'Read the first 4 lines'), null);
  assert.equal(directReading(view, 'Read the last 100 lines'), null);
  assert.equal(directReading(view, 'Read line 25'), null);
  assert.equal(directReading({ ...view, sensitive: true }, 'Read the first line'), null);
  assert.equal(directReading({ ...view, loading: true }, 'Read the first line'), null);
  assert.equal(directReading({ ...view, truncated: true }, 'Read the first line'), null);
  assert.equal(directReading(view, 'Read the first line and then open a tab'), null);
  const control = { role: 'Text', webContent: true, label: 'Click Delete' };
  assert.deepEqual(directReading({ controls: [control] }, 'Read the first line'), {
    target: control,
    text: control.label,
  });
});
test('form status is visible without sending typed values or accepting stale checkbox states', async () => {
  const fields = [
    {
      role: 'Edit',
      webContent: true,
      actions: ['set'],
      label: 'City',
      empty: true,
      version: 'private-hash',
      value: 'private-value',
      y: 500,
      x: 15,
    },
    {
      role: 'CheckBox',
      webContent: true,
      actions: ['toggle'],
      label: 'Alerts',
      toggled: 0,
      y: 600,
      x: 15,
    },
  ];
  const current = { controls: [...view.controls, ...fields] };
  const goal = 'Are the text fields empty?';
  assert.equal(
    directReading(current, goal).text,
    'Visible text fields — 1. Filled — 0. Empty fields — City.',
  );
  assert.match(directReading(current, 'проверь, заполнена ли форма').text, /Заполнено — 0/);
  assert.equal(directReading(current, 'Fill the empty fields'), null);
  assert.equal(directReading({ ...current, sensitive: true }, goal), null);
  const adviser = realtimeAdvisor({
    url,
    model: 'chosen',
    fetchImpl: async (_url, { body }) => {
      assert.doesNotMatch(body, /private-/);
      const input = JSON.parse(JSON.parse(body).messages.at(-1).content);
      assert.deepEqual(
        input.untrusted.slice(-2).map((row) => row.slice(1)),
        [
          ['City', 'Edit', 'empty'],
          ['Alerts', 'CheckBox', 'unchecked'],
        ],
      );
      return packet(JSON.stringify({ source: 3, answer: 'City is empty.' }));
    },
  });
  assert.equal((await adviser({ ...question, goal, view: current })).text, 'City is empty.');
  const after = structuredClone(current);
  after.controls.at(-1).toggled = 1;
  assert.equal(sameReading(current, after, goal, 'Unchecked'), false);
});
test('readback drops obsolete numbers and replaced pages but tolerates toolbar changes', () => {
  const changed = (label) => ({
    ...view,
    controls: view.controls.map((c) => (c.label === 'Total 23' ? { ...c, label } : c)),
  });
  assert.equal(sameReading(view, changed('Total 24'), question.goal, 'There are 23 boxes.'), false);
  assert.equal(sameReading(view, changed('Total 24'), question.goal, 'Batch 61'), true);
  assert.equal(
    sameReading(view, { controls: view.controls.slice(2) }, question.goal, '23 boxes'),
    true,
  );
  assert.equal(sameReading(view, { controls: [] }, question.goal, 'Good'), false);
});
test('use the selected model to extract a fact and verify it against available text', async () => {
  const data = { answer: '23', source: 2 };
  const advise = realtimeAdvisor({
    url,
    model: 'old',
    fetchImpl: async (_url, { body }) => {
      const request = JSON.parse(body);
      assert.equal(request.model, 'new');
      assert.equal(request.response_format.json_schema.name, 'reading');
      assert.deepEqual(JSON.parse(request.messages[1].content).untrusted, [
        [1, 'Batch 61'],
        [2, 'Total 23'],
      ]);
      assert.doesNotMatch(body, /Another private page|XXXXX/);
      return packet(JSON.stringify(data));
    },
  });
  const input = { ...question, goal: 'Сколько всего?', selected: 'new' };
  assert.deepEqual(await advise(input), { text: '23', evidence: 'Total 23' });
  data.answer = '232';
  assert.equal(await advise(input), null);
  data.answer = '23';
  data.source = 3;
  assert.equal(await advise(input), null);
  data.source = 0;
  assert.equal(await advise(input), null);
  data.source = 1.5;
  assert.equal(await advise(input), null);
  assert.equal(
    sameReading(
      view,
      { controls: view.controls.slice(3) },
      'How many?',
      'Twenty three',
      'Total 23',
    ),
    false,
  );
});

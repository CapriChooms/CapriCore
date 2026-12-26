// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopInterpreter, parseIntent } from '../apps/desktop/realtime/intent.mjs';
import { observationModel } from '../apps/desktop/realtime/inference.mjs';
import { computerPlanner } from '../apps/desktop/computer-planner.mjs';

const url = 'http://127.0.0.1:44555';
const model = { name: 'test', remote: false };
const content = JSON.stringify({ intent: 'nextTab', target: '', reply: '' });
const fragments = [
  [{ error: { code: 400 } }, {}],
  [{ finish_reason: 'content_filter' }, {}],
  [{ done_reason: 'error' }, {}],
  [{ done_reason: 'length', finish_reason: 'content_filter' }, {}],
  [{ done_reason: 'length' }, { refusal: 'declined' }],
  [{}, { tool_calls: {} }],
  [{}, { tool_calls: [{ type: 'function' }] }],
  [{}, { function_call: {} }],
  [{}, { refusal: 'declined' }],
  [{}, { role: 'user' }],
  [{}, { error: 'failed' }],
];

test('a provider failure with valid JSON never becomes an action or a plain-text retry', async () => {
  for (const [extra, patch] of fragments) {
    let calls = 0;
    const packet = { done: true, message: { content, ...patch }, ...extra };
    const interpret = desktopInterpreter({
      url,
      fetchImpl: async () => {
        calls++;
        return Response.json(calls === 1 ? packet : { done: true, message: { content } });
      },
    });
    const result = await interpret({
      model,
      goal: 'Could you try switching tabs?',
      signal: new AbortController().signal,
      onEvent() {},
    });
    assert.equal(result, null, JSON.stringify(packet));
    assert.equal(calls, 1);
    assert.equal(parseIntent(packet), null);
  }
  assert.equal(parseIntent({ done: true, message: { content } }).intent, 'nextTab');
});

test('the planner applies the same rejection policy to decisions and completion reviews', async () => {
  const state = {
    originalOwnerGoal: 'Check the current page',
    currentObservation: { window: { untrustedTitle: 'Report' }, targets: [] },
  };
  for (const review of [false, true]) {
    for (const [extra, patch] of [...fragments, [{ gateway: true }, {}]]) {
      let calls = 0;
      const plan = computerPlanner({
        url,
        model: 'fixture',
        retryGateway: () => true,
        fetchImpl: async () => {
          calls++;
          if (extra.gateway)
            return new Response('', {
              status: 502,
              headers: { 'x-capri-rejection': 'invalid_response' },
            });
          const output = review
            ? { complete: true, evidence: 'Report', summary: 'Verified' }
            : { action: 'observe', summary: 'Read again' };
          return Response.json({
            done: true,
            message: { content: JSON.stringify(output), ...patch },
            ...extra,
          });
        },
      });
      await assert.rejects(plan(state, { review, live: true }), { code: 'COMPUTER_PLAN_REJECTED' });
      assert.equal(calls, 1);
    }
  }
});

test('a planner can reconnect once to an interrupted read without relaxing its contract', async () => {
  for (const phase of ['response', 'body']) {
    const payloads = [];
    const action = { action: 'ask_user', summary: 'Which item?' };
    const plan = computerPlanner({
      url,
      model: 'fixture',
      fetchImpl: async (_, params) => {
        payloads.push(params.body);
        if (payloads.length > 1)
          return Response.json({ done: true, message: { content: JSON.stringify(action) } });
        const failure = Object.assign(new TypeError('closed'), {
          cause: { code: 'UND_ERR_SOCKET' },
        });
        if (phase === 'response') throw failure;
        return new Response(
          new ReadableStream({
            start(c) {
              c.error(failure);
            },
          }),
        );
      },
    });
    assert.deepEqual(
      await plan(
        { originalOwnerGoal: 'Look for my draft', currentObservation: { targets: [] } },
        { live: true },
      ),
      action,
    );
    assert.equal(payloads.length, 2);
    assert.equal(payloads[0], payloads[1]);
  }
});

test('the planner does not reconnect a slow, cancelled or repeatedly interrupted read', async () => {
  for (const mode of ['timeout', 'cancel', 'repeat']) {
    const controller = new AbortController();
    let time = 0,
      calls = 0;
    const plan = computerPlanner({
      url,
      model: 'fixture',
      now: () => time,
      fetchImpl: async () => {
        calls++;
        if (mode === 'cancel') controller.abort();
        if (mode === 'timeout') time += 2001;
        throw Object.assign(new TypeError('closed'), { cause: { code: 'UND_ERR_SOCKET' } });
      },
    });
    await assert.rejects(
      plan(
        { originalOwnerGoal: 'Review my tasks', currentObservation: { targets: [] } },
        { live: true, signal: controller.signal },
      ),
      mode === 'cancel' ? { name: 'AbortError' } : /closed/,
    );
    assert.equal(calls, mode === 'repeat' ? 2 : 1);
  }
});

test('repairing generated text can only draft for the same field and gets no previous action', async () => {
  const requests = [];
  const goal = 'Invent a phrase for Title';
  const interpret = desktopInterpreter({
    url,
    fetchImpl: async (_, { body }) => {
      requests.push(JSON.parse(body));
      const reply = requests.length === 1 ? 'https://example.com' : 'Northern lights';
      const value = requests.length === 1 ? { intent: 'draft', target: 'Title', reply } : { reply };
      return Response.json({ done: true, message: { content: JSON.stringify(value) } });
    },
  });
  const result = await interpret({
    goal,
    model,
    language: 'en',
    signal: new AbortController().signal,
    previous: { request: 'Private question', outcome: 'clarify' },
  });
  assert.deepEqual(result, { intent: 'draft', target: 'Title', reply: 'Northern lights' });
  assert.equal(requests.length, 2);
  const { messages } = requests[1];
  assert.deepEqual(requests[1].format.required, ['reply']);
  assert.equal(parseIntent({ done: true, message: { content: '{"reply":"write"}' } }), null);
  assert.deepEqual(JSON.parse(messages[1].content), {
    utterance: goal,
    target: 'Title',
    preferredLanguage: 'en',
  });
  assert.doesNotMatch(messages[0].content, /launch|nextTab|windowTask/);
});

test('recover copied or translated operands without changing the action, target or spelling', async () => {
  const examples = [
    ['search', 'YouTube', 'Trouve du Jazz sur YouTube', 'jazz', 'Jazz'],
    ['search', 'Google', '用Google搜月球', '月球', '月球'],
    ['write', 'City', 'Put LONDON in City', 'london', 'LONDON'],
  ];
  for (const [intent, target, goal, reply, exact] of examples) {
    for (const second of [
      { reply },
      { intent, target, reply },
      { reply: 'another subject' },
      { reply: goal },
      { intent: 'launch', target: 'Editor', reply: '' },
      { intent, target: 'Other', reply },
    ]) {
      const requests = [];
      const interpret = desktopInterpreter({
        url,
        fetchImpl: async (_, { body }) => {
          requests.push(JSON.parse(body));
          const value = requests.length === 1 ? { intent, target, reply: goal } : second;
          return Response.json({ done: true, message: { content: JSON.stringify(value) } });
        },
      });
      const result = await interpret({
        goal,
        model,
        language: 'en',
        signal: new AbortController().signal,
        previous: { request: 'Private question', outcome: 'clarify' },
      });
      assert.equal(requests.length, 2);
      assert.deepEqual(requests[1].format.required, ['reply']);
      assert.deepEqual(JSON.parse(requests[1].messages[1].content), {
        utterance: goal,
        target,
        preferredLanguage: 'en',
      });
      const ok = second.reply === reply && (!second.target || second.target === target);
      assert.deepEqual(result, ok ? { intent, target, reply: exact } : null);
    }
  }
});

test('a general search has no implicit destination, even when the model picked a service', async () => {
  for (const [goal, reply] of [
    ['Поищи в интернете видео о космосе', 'видео о космосе'],
    ['Could you find jazz concerts online?', 'jazz concerts'],
  ]) {
    let calls = 0;
    const interpret = desktopInterpreter({
      url,
      fetchImpl: async () => {
        calls++;
        const value = { intent: 'search', target: 'YouTube', reply };
        return Response.json({ done: true, message: { content: JSON.stringify(value) } });
      },
    });
    const result = await interpret({ goal, model, signal: new AbortController().signal });
    assert.deepEqual(result, { intent: 'task', reply: '' });
    assert.equal(calls, 1);
  }
});

test('do not repair an invented search service or an unspoken field into an OS action', async () => {
  for (const [intent, target, goal] of [
    ['search', 'Google', 'Find Jazz on YouTube'],
    ['write', 'Address', 'Put Paris into City'],
  ]) {
    let calls = 0;
    const interpret = desktopInterpreter({
      url,
      fetchImpl: async () => {
        calls++;
        const value = { intent, target, reply: goal };
        return Response.json({ done: true, message: { content: JSON.stringify(value) } });
      },
    });
    assert.equal(await interpret({ goal, model, signal: new AbortController().signal }), null);
    assert.equal(calls, 1);
  }
});

test('a screen decision needs exactly one successful answer with no error or refusal', async () => {
  const choice = { finish_reason: 'stop', message: { content: '{"matched":true}' } };
  const read = async (packet) =>
    observationModel({
      url,
      model: 'test',
      fetchImpl: async () => Response.json(packet),
    })({
      name: 'matches',
      schema: { required: ['matched'], properties: { matched: { type: 'boolean' } } },
      messages: [],
      signal: new AbortController().signal,
    });
  assert.deepEqual(await read({ choices: [choice] }), { matched: true });
  assert.equal(await read({ choices: [choice, choice] }), null);
  assert.equal(await read({ error: 'bad response', choices: [choice] }), null);
  for (const [extra, patch] of fragments)
    assert.equal(
      await read({ choices: [{ ...choice, ...extra, message: { ...choice.message, ...patch } }] }),
      null,
    );
});

test('one early socket failure while receiving the model body retries with the original constraints', async () => {
  const requests = [];
  const interpret = desktopInterpreter({
    url,
    fetchImpl: async (_, { body }) => {
      requests.push(body);
      if (requests.length > 1) return Response.json({ done: true, message: { content } });
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.error(
              Object.assign(Error('reset while reading'), { cause: { code: 'UND_ERR_SOCKET' } }),
            );
          },
        }),
      );
    },
  });
  const result = await interpret({
    model,
    goal: 'Switch tabs',
    signal: new AbortController().signal,
    onEvent() {},
  });
  assert.equal(result.intent, 'nextTab');
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1]);
  assert.ok(JSON.parse(requests[0]).format);
});

test('a provider adapter rejecting an invalid response is not a transient gateway outage', async () => {
  for (const status of [400, 502]) {
    let attempts = 0;
    const interpret = desktopInterpreter({
      url,
      fetchImpl: async () => {
        attempts++;
        return new Response('', { status, headers: { 'x-capri-rejection': 'invalid_response' } });
      },
    });
    const result = await interpret({
      model,
      goal: 'Switch tabs',
      signal: new AbortController().signal,
      onEvent() {},
    });
    assert.equal(result, null);
    assert.equal(attempts, 1);
  }
});

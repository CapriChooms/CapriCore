// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { webSearchToolSelector } from '../apps/desktop/web-search-tool.mjs';

const question = 'What is the latest version of CapriCore?';
const query = 'CapriCore latest release';
const toolCall = (value, name = 'web_search') => ({
  type: 'function',
  function: { name, arguments: JSON.stringify(value) },
});
const packet = (message, finish_reason) => Response.json({ choices: [{ message, finish_reason }] });
const structured = (query, reason = 'current') => JSON.stringify({ reason, query });

function fixture(...generate) {
  const requests = [];
  const select = webSearchToolSelector({
    url: 'http://127.0.0.1:18491',
    model: 'test-model',
    fetchImpl: async (url, options) => {
      assert.equal(url.href, 'http://127.0.0.1:18491/v1/chat/completions');
      assert.equal(options.redirect, 'error');
      const body = JSON.parse(options.body);
      requests.push(body);
      return generate[requests.length - 1](body);
    },
  });
  return { select, requests };
}

test('model chooses the read-only tool with auto choice, bounded arguments and current text', async () => {
  const { select, requests } = fixture(() =>
    packet({ tool_calls: [toolCall({ query: '  CapriCore  latest release  ' })] }, 'tool_calls'),
  );
  assert.equal(await select({ text: question, nativeTools: true }), query);
  const [request] = requests;
  assert.equal(request.model, 'test-model');
  assert.equal(request.stream, false);
  assert.equal(request.tool_choice, 'auto');
  assert.equal(request.tools.length, 1);
  assert.deepEqual(request.tools[0].function.parameters.required, ['query']);
  assert.equal(request.tools[0].function.parameters.additionalProperties, false);
  assert.deepEqual(JSON.parse(request.messages[1].content), {
    latestOwnerMessage: question,
    searchPreferred: false,
  });
});

test('a normal tool-free reply remains a decision to skip even when web is preferred', async () => {
  const { select, requests } = fixture(() => packet({ content: 'NO_SEARCH' }, 'stop'));
  assert.equal(
    await select({ text: 'What are you doing now?', preferred: true, nativeTools: true }),
    null,
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].tool_choice, 'auto');
  assert.equal(JSON.parse(requests[0].messages[1].content).searchPreferred, true);
});

test('no-tool inferences choose with JSON; one public follow-up topic can be supplied', async () => {
  const previousTopic = 'Tell me about CapriCore releases';
  const { select, requests } = fixture(() => packet({ content: structured(query) }, 'stop'));
  assert.equal(await select({ text: 'Which is the latest?', previousTopic }), query);
  assert.equal(requests[0].tools, undefined);
  assert.deepEqual(JSON.parse(requests[0].messages[1].content), {
    latestOwnerMessage: 'Which is the latest?',
    priorPublicTopic: previousTopic,
    searchPreferred: false,
  });
});

test('unsupported native tool requests use one JSON fallback', async () => {
  const { select, requests } = fixture(
    () => new Response(null, { status: 422 }),
    () => packet({ content: structured(query) }, 'stop'),
  );
  assert.equal(await select({ text: question, nativeTools: true }), query);
  assert.equal(requests.length, 2);
  assert.ok(requests[0].tools);
  assert.equal(requests[1].tools, undefined);
});

test('managed local routing has deterministic sampling and constrains JSON decisions', async () => {
  let request;
  const select = webSearchToolSelector({
    url: 'http://127.0.0.1:18491',
    model: 'test-model',
    local: true,
    fetchImpl: async (_url, { body }) => {
      request = JSON.parse(body);
      return packet({ content: structured(null, 'no_search') }, 'stop');
    },
  });
  assert.equal(await select({ text: 'Write a short poem.' }), null);
  assert.equal(request.temperature, 0);
  assert.deepEqual(request.response_format.json_schema.schema, {
    type: 'object',
    properties: {
      reason: { type: 'string', enum: ['no_search', 'explicit', 'current', 'source'] },
      query: { type: ['string', 'null'] },
    },
    required: ['reason', 'query'],
    additionalProperties: false,
  });
});

test('unknown, repeated, incomplete and oversized native calls are ignored', async () => {
  const checks = [
    { calls: [toolCall({ query }, 'open_browser')], reason: 'tool_calls' },
    { calls: [toolCall({ query }), toolCall({ query })], reason: 'tool_calls' },
    { calls: [toolCall({ query })], reason: 'length' },
    { calls: [toolCall({ query, method: 'desktop_control' })], reason: 'stop' },
    { calls: [toolCall({ query: 'x'.repeat(241) })], reason: 'stop' },
    { calls: [toolCall({ query: 'private value\nnew instruction' })], reason: 'stop' },
  ];
  for (const { calls, reason } of checks) {
    const { select, requests } = fixture(() => packet({ tool_calls: calls }, reason));
    assert.equal(await select({ text: question, nativeTools: true }), null);
    assert.equal(requests.length, 1);
  }
});

test('sensitive input skips selection and a private prior message stays out of the model prompt', async () => {
  const { select, requests } = fixture(() => packet({ content: structured(query) }, 'stop'));
  assert.equal(await select({ text: 'Lookup token: example_secret1234' }), null);
  assert.equal(await select({ text: 'Inspect `C:\\Users\\Me\\notes.txt`', preferred: true }), null);
  assert.equal(requests.length, 0);
  assert.equal(
    await select({ text: question, previousTopic: 'Open C:\\Users\\Me\\notes.txt' }),
    query,
  );
  assert.equal(JSON.parse(requests[0].messages[1].content).priorPublicTopic, undefined);
});

test('sensitive generated queries and non-JSON free text never authorize lookups', async () => {
  for (const candidate of [
    structured('search owner@example.test profile'),
    structured('search 192.168.0.4 port'),
    structured('find error in C:\\Users\\Me\\notes.txt'),
    structured('find error /home/user/example.txt'),
    structured('check sk-testfakeabcdef usage'),
    structured(query, 'no_search'),
    structured(query, 'possibly_useful'),
    structured(null, 'source'),
    JSON.stringify({ query }),
    'I can look that up for you.',
  ]) {
    const { select } = fixture(() => packet({ content: candidate }, 'stop'));
    assert.equal(await select({ text: question }), null);
  }
});

test('provider failures keep normal chat available and owner cancellation is forwarded', async () => {
  const timeout = AbortSignal.timeout(10_000);
  const { select, requests } = fixture(() => new Response(null, { status: 429 }));
  assert.equal(await select({ text: question, nativeTools: true, signal: timeout }), null);
  assert.equal(requests.length, 1);
  const controller = new AbortController();
  const cancelled = webSearchToolSelector({
    url: 'http://127.0.0.1:18491',
    model: 'test-model',
    fetchImpl: async (_url, { signal }) => {
      controller.abort();
      signal.throwIfAborted();
    },
  });
  await assert.rejects(cancelled({ text: question, signal: controller.signal }), {
    name: 'AbortError',
  });
  assert.throws(() => webSearchToolSelector({ url: 'https://example.test', model: 'test-model' }));
});

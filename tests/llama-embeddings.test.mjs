// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createLlamaBridge } from '../packages/runtime/src/providers/llama-bridge.mjs';

const model = { name: 'capri-embed:latest', embedding: true };
const sizeError =
  'input (2702 tokens) is too large to process. increase the physical batch size (current batch size: 2048)';

async function server(t, instance) {
  instance.listen(0, '127.0.0.1');
  await once(instance, 'listening');
  t.after(() => {
    instance.close();
    instance.closeAllConnections();
  });
  return 'http://127.0.0.1:' + instance.address().port;
}

async function setup(t, respond) {
  const calls = [];
  const finished = Promise.withResolvers();
  const url = await server(
    t,
    createServer(async (req, res) => {
      const data = [];
      for await (const chunk of req) data.push(chunk);
      const body = JSON.parse(Buffer.concat(data));
      calls.push({ path: req.url, body });
      const [status, value] = await respond(req.url, body, calls.length);
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
    }),
  );
  const bridge = await server(
    t,
    createLlamaBridge({
      store: { get: () => model },
      config: {},
      version: 'test',
      workers: {
        use: (_, role, __, signal, run) => {
          assert.equal(role, 'embedding');
          return run({ url, token: 'test' }, signal).finally(finished.resolve);
        },
      },
    }),
  );
  return {
    calls,
    completed: finished.promise,
    post: async (route, input, signal) => {
      const field = route === '/api/embeddings' ? 'prompt' : 'input';
      const response = await fetch(bridge + route, {
        method: 'POST',
        body: JSON.stringify({ [field]: input, model: model.name }),
        signal,
      });
      return { status: response.status, packet: await response.json() };
    },
  };
}

const long = 'a'.repeat(1350) + 'b'.repeat(1351);
const tooLarge = [500, { error: { message: sizeError, type: 'server_error' } }];

function native(path, body, step) {
  if (step === 1) return tooLarge;
  if (path === '/tokenize') {
    const tokens = Array.from(body.content, (ch) => ch.codePointAt(0));
    return [200, { tokens: body.add_special ? [81, ...tokens, 29] : tokens }];
  }
  const data = body.input
    .map((row, index) => ({
      index,
      object: 'embedding',
      embedding: row[1] === 97 ? [1, 0] : row[1] === 98 ? [0, 1] : [0, -1],
    }))
    .reverse();
  const total = body.input.reduce((sum, tokens) => sum + tokens.length, 0);
  return [
    200,
    {
      data,
      object: 'list',
      model: model.name,
      usage: { prompt_tokens: total, total_tokens: total },
    },
  ];
}

test('normal embedding workloads stay on the single native request path', async (t) => {
  const packet = { data: [{ index: 0, embedding: [0, 1] }], usage: { prompt_tokens: 42 } };
  const { calls, post } = await setup(t, () => [200, packet]);
  assert.deepEqual(await post('/v1/embeddings', 'short'), { status: 200, packet });
  assert.deepEqual(calls, [
    { path: '/v1/embeddings', body: { model: model.name, input: 'short' } },
  ]);
});

for (const path of ['/v1/embeddings', '/api/embed', '/api/embeddings']) {
  test(path + ' keeps long memory entries complete, normalized and in order', async (t) => {
    const { calls, post } = await setup(t, native);
    const single = path === '/api/embeddings';
    const texts = single ? [long] : ['слово 🚀', long, '七只猫'];
    const { status, packet } = await post(path, single ? long : texts);
    assert.equal(status, 200);
    const payload = calls.at(-1).body.input;
    assert.equal(payload.length, texts.length + 1);
    assert.ok(
      calls.filter((call) => call.path === '/tokenize').every((call) => call.body.parse_special),
    );
    for (const row of payload) {
      assert.ok(row.length <= 2048);
      assert.equal(row[0], 81);
      assert.equal(row.at(-1), 29);
    }
    const parts = payload.slice(single ? 0 : 1, single ? 2 : 3);
    assert.equal(String.fromCodePoint(...parts.flatMap((row) => row.slice(1, -1))), long);
    assert.ok(Math.abs(parts[0].length - parts[1].length) <= 1);
    const rows = packet.embeddings ??
      packet.data?.map((row) => row.embedding) ?? [packet.embedding];
    assert.equal(rows.length, texts.length);
    if (!single) {
      assert.deepEqual(rows[0], [0, -1]);
      assert.deepEqual(rows[2], [0, -1]);
      assert.equal(packet.prompt_eval_count ?? packet.usage.prompt_tokens, payload.flat().length);
      assert.equal(packet.model, model.name);
      if (packet.data)
        assert.deepEqual(
          packet.data.map((row) => row.index),
          [0, 1, 2],
        );
    }
    const [x, y] = rows[single ? 0 : 1];
    assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-10);
    assert.ok(Math.abs(x / y - (parts[0].length - 2) / (parts[1].length - 2)) < 1e-10);
  });
}

test('another native 500 stays sanitized and never causes tokenization or a retry', async (t) => {
  const { calls, post } = await setup(t, () => [
    500,
    { error: { message: 'private details ' + sizeError } },
  ]);
  const { status, packet } = await post('/api/embed', long);
  assert.equal(status, 503);
  assert.doesNotMatch(JSON.stringify(packet), /private/);
  assert.equal(calls.length, 1);
});

test('a malformed sub-result or unknown special tokens cannot silently drop a chunk', async (t) => {
  for (const mode of ['row', 'tokens', 'second-failure', 'dimension']) {
    const { post, calls } = await setup(t, (path, body, step) => {
      const result = native(path, body, step);
      if (path === '/tokenize' && mode === 'tokens' && body.add_special)
        result[1].tokens[12] = -123;
      if (step > 1 && path === '/v1/embeddings') {
        if (mode === 'row') result[1].data.pop();
        if (mode === 'dimension') result[1].data[0].embedding.push(3);
        if (mode === 'second-failure') return tooLarge;
      }
      return result;
    });
    const { status, packet } = await post('/api/embed', long);
    assert.equal(status, 503);
    assert.equal(packet.embeddings, undefined);
    assert.ok(calls.length <= 4);
  }
});

test('disconnecting the caller stops splitting before submitting any work to inference', async (t) => {
  const controller = new AbortController();
  const reached = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const { calls, post, completed } = await setup(t, async (path, body, step) => {
    if (path === '/tokenize') {
      reached.resolve();
      await resume.promise;
    }
    return native(path, body, step);
  });
  const pending = post('/api/embed', [long, 'do not process'], controller.signal);
  await Promise.race([reached.promise, pending.then(() => assert.fail('never tokenized'))]);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  // The client's AbortError alone does not mean the bridge saw the socket close yet.
  try {
    await Promise.race([
      completed,
      once(AbortSignal.timeout(2500), 'abort').then(() => assert.fail('worker still waiting')),
    ]);
  } finally {
    resume.resolve();
  }
  assert.equal(calls.length, 2);
});

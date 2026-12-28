// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createLlamaBridge,
  llamaChatBody,
} from '../packages/runtime/src/providers/llama-bridge.mjs';
import { LlamaModelStore } from '../packages/runtime/src/providers/llama-model-store.mjs';
import { LlamaWorkers } from '../packages/runtime/src/providers/llama-workers.mjs';
import pinned from '../config/llama-models.json' with { type: 'json' };
import { ggufMetadata } from '../packages/runtime/src/providers/gguf-metadata.mjs';
import { ensureLanguageModelReady } from '../packages/runtime/src/providers/model-residency.mjs';
import { conversationBudget } from '../apps/desktop/conversation-budget.mjs';
import {
  migrateLanguageDevice,
  modelDevice,
} from '../packages/runtime/src/hardware/model-devices.mjs';

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return 'http://127.0.0.1:' + server.address().port;
}
const post = (url, value, headers = {}) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(value),
  });

test('GGUF finds selected fields after skipped arrays and across read windows', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-gguf-metadata-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'fixture.gguf');
  const u32 = (value) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32LE(value);
    return bytes;
  };
  const u64 = (value) => {
    const bytes = Buffer.alloc(8);
    bytes.writeBigUInt64LE(BigInt(value));
    return bytes;
  };
  const string = (text) => {
    const data = Buffer.from(text);
    return Buffer.concat([u64(data.length), data]);
  };
  const text = 'template content\n'.repeat(10_000);
  const metadata = Buffer.concat([
    Buffer.from('GGUF'),
    u32(3),
    u64(0),
    u64(5),
    string('irrelevant.weights'),
    u32(9),
    u32(6),
    u64(131_073),
    Buffer.alloc(131_073 * 4),
    string('irrelevant.tokens'),
    u32(9),
    u32(8),
    u64(2),
    string('test'.repeat(40_000)),
    string(''),
    string('general.architecture'),
    u32(8),
    string('fixture'),
    string('fixture.context_length'),
    u32(4),
    u32(32_768),
    string('tokenizer.chat_template'),
    u32(8),
    string(text),
  ]);
  writeFileSync(file, metadata);
  assert.deepEqual(
    { ...ggufMetadata(file) },
    {
      'general.architecture': 'fixture',
      'fixture.context_length': 32_768,
      'tokenizer.chat_template': text,
    },
  );
  writeFileSync(file, metadata.subarray(0, metadata.length - 1));
  assert.throws(() => ggufMetadata(file), /Invalid GGUF metadata/);
});

test('Ollama cache aliases are read in place and unsupported Ministral weights are excluded', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-llama-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new LlamaModelStore(root);
  mkdirSync(store.blobs, { recursive: true });
  const sha = 'a'.repeat(64);
  const blob = path.join(store.blobs, 'sha256-' + sha);
  writeFileSync(blob, 'GGUF fixture');
  for (const id of ['qwen3.5:2b', 'bge-m3:latest', 'ministral-3:3b']) {
    const file = store.manifest(id);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        layers: [
          { digest: 'sha256:' + sha, size: 12, mediaType: 'application/vnd.ollama.image.model' },
        ],
      }),
    );
  }
  assert.equal(store.get('capri-qwen3.5:2b').files[0].file, blob);
  assert.equal(store.get('capri-embed:latest').embedding, true);
  assert.throws(() => store.get('ministral-3:3b'), /missing or incomplete/);
  await store.pull('qwen3.5:2b', {
    fetchImpl: () => assert.fail('Do not redownload installed weights'),
  });
  assert.ok(store.list().some((item) => item.name === 'capri-qwen3.5:2b'));
  assert.throws(() => store.get('../private'), /Invalid local model name/);
});

test('a Qwen registry outage preserves the DNS diagnosis after all four retries', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-registry-dns-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new LlamaModelStore(root);
  let attempts = 0;
  await assert.rejects(
    store.pull('qwen3.5:9b', {
      fetchImpl: async () => {
        attempts++;
        throw new Error('private upstream URL', { cause: { code: 'ENOTFOUND' } });
      },
    }),
    (error) => {
      assert.match(error.message, /Model registry address could not be resolved \(DNS\)/);
      assert.doesNotMatch(error.message, /private upstream URL/);
      return true;
    },
  );
  assert.equal(attempts, 4);
  assert.deepEqual(store.list(), []);
});

test('a pinned split model is available only after both verified shards are present', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-qwen4-shards-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new LlamaModelStore(root);
  const name = 'qwen4:35b-a3b';
  const original = pinned[name];
  assert.equal(original.extraWeights.length, 1);
  assert.equal(original.nativeModel.bytes + original.extraWeights[0].bytes, 26612994336);
  const bodies = [Buffer.from('first GGUF part'), Buffer.from('second GGUF part')];
  const [nativeModel, extraWeight] = [original.nativeModel, ...original.extraWeights].map(
    (file, index) => ({
      ...file,
      bytes: bodies[index].byteLength,
      sha256: createHash('sha256').update(bodies[index]).digest('hex'),
    }),
  );
  pinned[name] = { nativeModel, extraWeights: [extraWeight] };
  t.after(() => (pinned[name] = original));
  const requested = [];
  const progress = [];
  await store.pull(name, {
    onProgress: (item) => progress.push(item),
    fetchImpl: async (target) => {
      const index = requested.length;
      assert.equal(String(target), [nativeModel.url, extraWeight.url][index]);
      assert.throws(() => store.get(name), /missing or incomplete/);
      requested.push(index);
      return new Response(bodies[index]);
    },
  });
  assert.deepEqual(requested, [0, 1]);
  const model = store.get(name);
  assert.equal(model.size, nativeModel.bytes + extraWeight.bytes);
  assert.deepEqual(
    model.files.map(({ relative, projector }) => [relative, projector]),
    [
      [nativeModel.path, false],
      [extraWeight.path, false],
    ],
  );
  assert.deepEqual(
    model.files.map(({ file }) => readFileSync(file)),
    bodies,
  );
  assert.deepEqual(progress.at(-1), {
    status: 'success',
    completed: model.size,
    total: model.size,
  });
});

test('repair checks same-length cached artifacts and restores only the damaged layer', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-llama-repair-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new LlamaModelStore(root);
  const name = 'repair-fixture:latest';
  const model = 'correct fixture',
    projector = 'projector good';
  const digest = (data) => createHash('sha256').update(data).digest('hex');
  const modelDigest = digest(model),
    projectorDigest = digest(projector);
  const manifest = store.manifest(name);
  const modelFile = path.join(store.blobs, 'sha256-' + modelDigest);
  const projectorFile = path.join(store.blobs, 'sha256-' + projectorDigest);
  mkdirSync(path.dirname(manifest), { recursive: true });
  mkdirSync(store.blobs, { recursive: true });
  writeFileSync(modelFile, 'damaged fixture');
  writeFileSync(projectorFile, projector);
  writeFileSync(
    manifest,
    JSON.stringify({
      layers: [
        {
          digest: 'sha256:' + modelDigest,
          size: model.length,
          mediaType: 'application/vnd.ollama.image.model',
        },
        {
          digest: 'sha256:' + projectorDigest,
          size: projector.length,
          mediaType: 'application/vnd.ollama.image.projector',
        },
      ],
    }),
  );
  assert.ok(store.list().some(({ name: candidate }) => candidate === name));
  const requests = [],
    progress = [];
  await store.pull(name, {
    repair: true,
    fetchImpl: async (target) => {
      requests.push(new URL(target).pathname);
      return new Response(model, { status: 200 });
    },
    onProgress: (item) => progress.push(item.status),
  });
  assert.deepEqual(requests, ['/v2/library/repair-fixture/blobs/sha256:' + modelDigest]);
  assert.equal(readFileSync(modelFile, 'utf8'), model);
  assert.equal(readFileSync(projectorFile, 'utf8'), projector);
  assert.ok(progress.includes('verifying'));
  assert.equal(progress.at(-1), 'success');
  await store.pull(name, {
    repair: true,
    fetchImpl: () => assert.fail('Intact layers should be reused'),
  });
});

test('local HTTP 400 keeps a bounded diagnostic category without exporting model input', async (t) => {
  let detail = {};
  const url = await listen(
    t,
    createServer((req, res) => {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { ...detail, message: 'private prompt' } }));
    }),
  );
  const bridge = await listen(
    t,
    createLlamaBridge({
      store: { get: () => ({ name: 'fixture:latest' }) },
      version: 'test',
      config: {},
      workers: {
        use: async (model, type, input, signal, run) => run({ url, token: 'private' }, signal),
      },
    }),
  );
  for (const [type, reason] of [
    ['exceed_context_size_error', 'context_limit'],
    ['private-value', 'request_rejected'],
  ]) {
    detail = { type };
    const response = await post(bridge + '/api/chat', {
      model: 'fixture:latest',
      messages: [{ role: 'user', content: 'hello' }],
    });
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('x-capri-rejection'), reason);
    const text = await response.text();
    assert.doesNotMatch(text, /private/);
    assert.equal(/context window exceeded/i.test(text), reason === 'context_limit');
  }
});

test('an inference load failure distinguishes corrupt cached bytes from a healthy model', async (t) => {
  let valid = false;
  const model = { name: 'fixture:latest', files: [{ sha256: 'expected' }] };
  const bridge = await listen(
    t,
    createLlamaBridge({
      store: { get: () => model, verify: async () => new Set(valid ? ['expected'] : []) },
      workers: {
        use: async () => {
          throw Object.assign(new Error('Fixture model load failed'), {
            code: 'CAPRI_LLAMA_CPU_LOAD_FAILED',
          });
        },
      },
      version: 'test',
      config: {},
    }),
  );
  const request = () =>
    post(bridge + '/api/chat', {
      model: model.name,
      messages: [{ role: 'user', content: 'hello' }],
    });
  const corrupted = await request();
  assert.equal(corrupted.status, 503);
  assert.equal(corrupted.headers.get('x-capri-model-error'), 'CAPRI_LOCAL_MODEL_CORRUPT');
  valid = true;
  const intact = await request();
  assert.equal(intact.headers.get('x-capri-model-error'), 'CAPRI_LLAMA_CPU_LOAD_FAILED');
});

test('an Ollama v2 Capri model alias reuses local GGUF files after switching engines', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-llama-v2-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new LlamaModelStore(root);
  const alias = 'capri-qwen3.5:2b';
  const folder = path.join(root, 'data/models/manifests-v2/ollama.com/library/capri-qwen3.5');
  const digest = 'a'.repeat(64);
  const file = path.join(store.blobs, 'sha256-' + digest);
  mkdirSync(folder, { recursive: true });
  mkdirSync(store.blobs, { recursive: true });
  writeFileSync(file, 'GGUF fixture');
  writeFileSync(
    path.join(folder, '2b'),
    JSON.stringify({
      layers: [
        { digest: 'sha256:' + digest, size: 12, mediaType: 'application/vnd.ollama.image.model' },
      ],
    }),
  );

  assert.equal(store.get(alias).files[0].file, file);
  assert.ok(store.list().some(({ name }) => name === alias));
  await store.pull(alias, {
    fetchImpl: () => assert.fail('The cached model is already available'),
  });
  writeFileSync(file, 'incomplete');
  assert.throws(() => store.get(alias), { code: 'CAPRI_LOCAL_LANGUAGE_MODEL_MISSING' });
});

test('local model administration requires its own credential and leaves inventory available', async (t) => {
  const token = 'a'.repeat(64);
  const unloaded = [];
  const url = await listen(
    t,
    createLlamaBridge({
      adminToken: token,
      version: 'test',
      store: { list: () => [], pendingImports: new Map() },
      workers: { unload: (model) => unloaded.push(model) },
    }),
  );
  assert.equal((await fetch(url + '/api/tags')).status, 200);
  for (const [route, method] of [
    ['pull', 'POST'],
    ['create', 'POST'],
    ['delete', 'DELETE'],
  ]) {
    const response = await fetch(url + '/api/' + route, { method, body: '{}' });
    assert.equal(response.status, 401);
  }
  const unload = (authorization) =>
    fetch(url + '/api/generate', {
      method: 'POST',
      headers: { authorization },
      body: JSON.stringify({ model: 'fixture', keep_alive: 0 }),
    });
  assert.equal((await unload('Bearer ' + 'b'.repeat(64))).status, 401);
  assert.deepEqual(unloaded, []);
  assert.equal((await unload('Bearer ' + token)).status, 200);
  assert.deepEqual(unloaded, ['fixture']);
});

test('model preparation distinguishes missing weights, an unavailable GPU, and a native GPU load failure', async (t) => {
  let missing = true;
  const model = { name: 'local:latest', files: [{ file: 'fixture' }] };
  const workers = new LlamaWorkers({
    root: tmpdir(),
    config: { acceleration: 'auto', contextTokens: 32768 },
    device: 'unavailable',
    start: () => assert.fail('Missing weights and unavailable GPUs must not start a worker'),
  });
  t.after(() => workers.close());
  const url = await listen(
    t,
    createLlamaBridge({
      config: {},
      version: 'test',
      store: {
        get() {
          if (missing)
            throw Object.assign(new Error('missing'), {
              status: 404,
              code: 'CAPRI_LOCAL_LANGUAGE_MODEL_MISSING',
            });
          return model;
        },
      },
      workers,
    }),
  );
  const prepare = () => ensureLanguageModelReady({ url, model: model.name, contextTokens: 32768 });
  const verifyCode = (code) => (error) =>
    error.code === 'CAPRI_MODEL_NOT_READY' && error.cause?.code === code;

  await assert.rejects(prepare, verifyCode('CAPRI_LOCAL_LANGUAGE_MODEL_MISSING'));
  missing = false;
  await assert.rejects(prepare, verifyCode('CAPRI_LLAMA_GPU_UNAVAILABLE'));
  workers.device = 'Vulkan0';
  workers.start = (_role, args) => {
    assert.equal(args[args.indexOf('--device') + 1], 'Vulkan0');
    return { alive: () => false, stop: async () => {} };
  };
  await assert.rejects(prepare, verifyCode('CAPRI_LLAMA_GPU_LOAD_FAILED'));
});

test('stalled Vulkan startup allows Automatic to reach CPU and preserves an explicit GPU choice', async (t) => {
  const model = { name: 'local:latest', files: [{ file: 'fixture' }] };
  const attempts = [];
  const workers = new LlamaWorkers({
    root: tmpdir(),
    config: { contextTokens: 32768, keepAlive: 0 },
    automaticGpuStartupTimeoutMs: 30,
    startupTimeoutMs: 1000,
    start: async (_role, args) => {
      const device = args[args.indexOf('--device') + 1];
      const cpu = args.includes('none');
      attempts.push(cpu ? 'cpu' : args.includes('--device') ? device : 'auto');
      if (!cpu) return { alive: () => true, stop: async () => attempts.push('stop') };
      const server = createServer((_req, res) => res.end());
      server.listen(Number(args[args.indexOf('--port') + 1]), '127.0.0.1');
      await once(server, 'listening');
      return {
        alive: () => server.listening,
        stop: () =>
          new Promise((resolve) => {
            server.close(resolve);
            server.closeAllConnections();
          }),
      };
    },
  });
  t.after(() => workers.close());
  const use = () =>
    workers.use(model, 'chat', {}, AbortSignal.timeout(5000), (worker) => worker.allowGpu);
  assert.equal(await use(), false);
  assert.deepEqual(attempts, ['auto', 'stop', 'cpu']);
  workers.device = 'Vulkan1';
  await assert.rejects(use, { code: 'CAPRI_LLAMA_GPU_LOAD_FAILED' });
  assert.deepEqual(attempts, ['auto', 'stop', 'cpu', 'Vulkan1', 'stop']);
});

test('automatic CPU fallback with no visible GPUs reaches the chat prefill budget', async (t) => {
  const model = { name: 'local:latest', files: [{ file: 'fixture' }], size: 2 ** 30 };
  let probed = 0;
  const starts = [];
  const workers = new LlamaWorkers({
    root: tmpdir(),
    config: { acceleration: 'auto', contextTokens: 32768, keepAlive: -1 },
    hasAutomaticGpu: async () => {
      probed++;
      return false;
    },
    start: async (_role, args, _env, { allowGpu }) => {
      starts.push({
        allowGpu,
        device: args.includes('--device') ? args[args.indexOf('--device') + 1] : undefined,
      });
      const server = createServer((_req, res) => {
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify({ choices: [{ message: { content: 'Loaded' }, finish_reason: 'stop' }] }),
        );
      });
      server.listen(Number(args[args.indexOf('--port') + 1]), '127.0.0.1');
      await once(server, 'listening');
      return {
        alive: () => server.listening,
        stop: () =>
          new Promise((resolve) => {
            server.close(resolve);
            server.closeAllConnections();
          }),
      };
    },
  });
  t.after(() => workers.close());
  const url = await listen(
    t,
    createLlamaBridge({ config: {}, version: 'test', store: { get: () => model }, workers }),
  );
  const prepare = () =>
    ensureLanguageModelReady({
      url,
      model: model.name,
      contextTokens: 32768,
      acceleration: 'auto',
    });
  const cold = await prepare();
  assert.equal(cold.cold, true);
  assert.equal(cold.residentGpuBytes, 0);
  assert.equal(conversationBudget({ ...cold, model: model.name }).firstTextTimeoutMs, 120000);
  const warm = await prepare();
  assert.equal(warm.cold, false);
  assert.equal(warm.residentGpuBytes, 0);
  await workers.use(model, 'chat', {}, AbortSignal.timeout(2000), () => {});
  assert.equal(probed, 1);
  assert.deepEqual(starts, [{ allowGpu: false, device: 'none' }]);
});

test('a native access violation during CPU startup tries the baseline runtime once', async (t) => {
  const attempts = [];
  const workers = new LlamaWorkers({
    root: tmpdir(),
    config: { contextTokens: 4096, keepAlive: 0, acceleration: 'cpu' },
    canRetryIllegalInstruction: true,
    start: (_role, _args, _env, { baseline }) => {
      attempts.push(baseline);
      return {
        alive: () => false,
        exitCode: () => (baseline ? -1073741819 : 3221225477),
        stop: async () => {},
      };
    },
  });
  t.after(() => workers.close());
  await assert.rejects(
    workers.use(
      { name: 'local:latest', files: [{ file: 'fixture' }] },
      'chat',
      {},
      AbortSignal.timeout(5000),
      () => assert.fail('Worker never became ready'),
    ),
    { code: 'CAPRI_LLAMA_ACCESS_VIOLATION' },
  );
  assert.deepEqual(attempts, [false, true]);
});

test('Windows dependency failures are reported through model preparation with the loader error', async (t) => {
  const model = { name: 'local:latest', files: [{ file: 'fixture' }] };
  for (const exitCode of [3221225781, -1073741515]) {
    const config = { contextTokens: 4096, keepAlive: 0, acceleration: 'cpu' };
    const workers = new LlamaWorkers({
      root: tmpdir(),
      config,
      start: () => ({ alive: () => false, exitCode: () => exitCode, stop: async () => {} }),
    });
    t.after(() => workers.close());
    const url = await listen(
      t,
      createLlamaBridge({ config, version: 'test', store: { get: () => model }, workers }),
    );
    await assert.rejects(
      ensureLanguageModelReady({
        url,
        model: model.name,
        contextTokens: config.contextTokens,
        acceleration: config.acceleration,
      }),
      (error) =>
        error.code === 'CAPRI_MODEL_NOT_READY' &&
        error.cause?.code === 'CAPRI_LLAMA_WINDOWS_DLL_MISSING' &&
        /Windows library.*Capri Setup/.test(error.message),
    );
  }
});

test('a larger resident context is reused without a synthetic warmup request', async () => {
  const model = 'local:latest';
  const result = await ensureLanguageModelReady(
    {
      url: 'http://127.0.0.1:1',
      model,
      contextTokens: 32768,
      acceleration: 'cpu',
    },
    {
      requestImpl: async (url) => {
        assert.match(url, /\/api\/ps$/);
        return { models: [{ name: model, context_length: 65536, size: 123, size_vram: 0 }] };
      },
    },
  );
  assert.deepEqual(result, {
    cold: false,
    residentBytes: 123,
    residentGpuBytes: 0,
    residentContextTokens: 65536,
  });
});

test('a rejected GPU request leaves the resident CPU runner eligible for idle unload', async (t) => {
  const workers = new LlamaWorkers({
    root: tmpdir(),
    config: { contextTokens: 32768, keepAlive: 1 },
    device: 'unavailable',
  });
  t.after(() => workers.close());
  let stopped;
  const unloaded = new Promise((resolve) => {
    stopped = resolve;
  });
  workers.open = async (model, _role, options) => ({
    model,
    ...options,
    process: { alive: () => true, stop: async () => stopped(true) },
    dispose() {},
  });
  const model = { name: 'local:latest' };
  const signal = AbortSignal.timeout(3000);
  await workers.use(model, 'chat', { options: { num_gpu: 0 } }, signal, () => {});
  await assert.rejects(
    workers.use(model, 'chat', {}, signal, () => {}),
    { code: 'CAPRI_LLAMA_GPU_UNAVAILABLE' },
  );
  assert.ok(
    await Promise.race([unloaded, new Promise((resolve) => setTimeout(resolve, 1400, false))]),
  );
  await workers.enqueue('chat', () => {});
  assert.equal(workers.list().length, 0);
});

test('auxiliary chat inherits its configured lifetime while embedding defaults expire sooner', async (t) => {
  const workers = new LlamaWorkers({ root: tmpdir(), config: { keepAlive: 300 } });
  t.after(() => workers.close());
  assert.equal(workers.keepAlive(undefined, 'chat'), 300);
  assert.equal(workers.keepAlive(undefined, 'embedding'), 90);
  assert.equal(workers.keepAlive('2m', 'embedding'), 120);
  assert.equal(workers.keepAlive(0, 'embedding'), 0);
  assert.equal(workers.keepAlive(-1, 'embedding'), -1);
  workers.config.keepAlive = -1;
  assert.equal(workers.keepAlive(undefined, 'chat'), -1);
  assert.equal(workers.keepAlive(undefined, 'embedding'), 90);
  workers.config.keepAlive = 0;
  assert.equal(workers.keepAlive(undefined, 'embedding'), 0);
});

test('idle policy defaults to retaining models and can rearm or cancel resident defaults', async (t) => {
  let unloadIdle = false;
  let idleMinutes = 5;
  const workers = new LlamaWorkers({
    root: tmpdir(),
    config: { contextTokens: 4096 },
    idlePolicy: () => ({ unloadIdle, idleMinutes }),
  });
  t.after(() => workers.close());
  const model = { name: 'fixture:latest' };
  workers.openCompatible = async (_model, _role, options) => ({
    ...options,
    model,
    process: { alive: () => true, stop: async () => {} },
    dispose() {},
  });
  await workers.use(model, 'chat', {}, AbortSignal.timeout(5000), () => {});
  assert.equal(workers.slots.chat.timer, undefined);
  assert.equal(workers.keepAlive(undefined, 'embedding'), -1);
  unloadIdle = true;
  await workers.refreshIdlePolicy();
  assert.ok(workers.slots.chat.timer);
  assert.equal(workers.keepAlive(undefined, 'chat'), 300);
  assert.equal(workers.keepAlive(undefined, 'embedding'), 300);
  idleMinutes = 12;
  await workers.refreshIdlePolicy();
  assert.equal(workers.keepAlive(undefined, 'chat'), 720);
  assert.equal(workers.keepAlive(undefined, 'embedding'), 720);
  assert.equal(workers.keepAlive(0, 'chat'), 0);
  // Explicit leases issued by model loading must still follow later settings changes.
  await workers.use(model, 'chat', { keep_alive: 720 }, AbortSignal.timeout(5000), () => {});
  assert.ok(workers.slots.chat.timer);
  unloadIdle = false;
  await workers.refreshIdlePolicy();
  assert.equal(workers.slots.chat.timer, undefined);
  await workers.use(model, 'chat', { keep_alive: '5m' }, AbortSignal.timeout(5000), () => {});
  assert.equal(workers.slots.chat.timer, undefined);
  assert.equal(workers.list().length, 1);
});

test(
  'a runner reloads only when its effective CPU thread allocation changes',
  { skip: availableParallelism() < 2 },
  async (t) => {
    const workers = new LlamaWorkers({
      root: tmpdir(),
      config: { contextTokens: 32768, keepAlive: -1, cpuThreads: 2 },
    });
    t.after(() => workers.close());
    const allocations = [];
    workers.open = async (model, _role, options) => {
      allocations.push(options.threads);
      return {
        model,
        ...options,
        process: { alive: () => true, stop: async () => {} },
        dispose() {},
      };
    };
    const model = { name: 'local:latest' };
    const signal = AbortSignal.timeout(3000);
    const use = (options) =>
      workers.use(model, 'chat', { options }, signal, ({ threads }) => threads);
    assert.equal(await use({ num_thread: 1 }), 1);
    assert.equal(await use({ num_thread: 1 }), 1);
    assert.equal(await use({}), 2);
    assert.equal(await use({ num_thread: 2 }), 2);
    assert.deepEqual(allocations, [1, 2]);
  },
);

test('local auto tool selection stops only after three identical completed exchanges', () => {
  const options = { legacy: true, config: {}, model: { name: 'local' } };
  const make = () => ({
    tools: [{ type: 'function', function: { name: 'lookup' } }],
    stream: false,
    messages: [
      { role: 'system', content: 'Keep replies short.' },
      { role: 'user', content: 'Check the result.' },
      ...['a', 'b', 'c'].flatMap((id) => [
        {
          role: 'assistant',
          tool_calls: [{ id, function: { name: 'lookup', arguments: { n: 1 } } }],
        },
        { role: 'tool', tool_call_id: id, content: 'same result' },
      ]),
    ],
  });
  const input = make();
  const stopped = llamaChatBody(input, options);
  assert.equal(stopped.tools, undefined);
  assert.equal(stopped.messages.length, 4);
  assert.equal(stopped.messages.at(-1).content, 'same result');
  assert.match(stopped.messages[0].content, /^Keep replies short\.[\s\S]+no more tool calls/i);
  assert.deepEqual(input, make());
  for (const change of [
    (item) => item.messages.splice(-2),
    (item) => item.messages.push({ role: 'user', content: 'Check again' }),
    (item) => (item.messages.at(-1).content = 'new result'),
    (item) => (item.messages.at(-1).tool_call_id = 'unrelated'),
    (item) => (item.messages.at(-2).tool_calls[0].function.arguments.n = 2),
    (item) => (item.messages.at(-2).tool_calls[0].function.name = 'other'),
    (item) => (item.messages.at(-2).content = 'progress'),
    (item) => (item.tool_choice = 'required'),
  ]) {
    const item = make();
    change(item);
    assert.deepEqual(llamaChatBody(item, options).tools, input.tools);
  }
  assert.deepEqual(llamaChatBody(input, { ...options, legacy: false }).tools, input.tools);
});

test('llama.cpp receives local image data and stable tool IDs without network image URLs', () => {
  const config = { reasoningBudget: 64 };
  const model = { name: 'local' };
  const input = {
    think: true,
    options: { num_predict: 128 },
    messages: [
      { role: 'assistant', tool_calls: [{ function: { name: 'list', arguments: { count: 1 } } }] },
      { role: 'tool', tool_name: 'list', content: 'one' },
      { role: 'user', content: 'Describe this', images: ['/9j/AQ=='] },
    ],
  };
  const payload = llamaChatBody(input, { config, model, legacy: true });
  assert.equal(payload.messages[0].tool_calls[0].id, payload.messages[1].tool_call_id);
  assert.equal(payload.messages[0].tool_calls[0].function.arguments, '{"count":1}');
  assert.match(payload.messages[2].content[1].image_url.url, /^data:image\/jpeg;base64,/);
  const openAiImage = llamaChatBody(
    {
      messages: [
        {
          role: 'user',
          content: [{ type: 'image_url', image_url: { url: '/9j/AQ==', detail: 'high' } }],
        },
      ],
    },
    { config, model, legacy: false },
  );
  assert.deepEqual(openAiImage.messages[0].content[0].image_url, {
    url: 'data:image/jpeg;base64,/9j/AQ==',
    detail: 'high',
  });
  assert.equal(payload.reasoning_budget, 64);
  assert.equal(payload.max_tokens, 128);
  assert.equal(
    llamaChatBody({ ...input, think: false }, { config, model, legacy: true }).reasoning_budget,
    0,
  );
  assert.throws(
    () =>
      llamaChatBody(
        {
          messages: [
            {
              role: 'user',
              content: [
                { type: 'image_url', image_url: { url: 'https://example.org/private.png' } },
              ],
            },
          ],
        },
        { config, model, legacy: false },
      ),
    /Invalid local image/,
  );
});

test('the bundled LFM3 models get their native sampling defaults without overriding request limits', () => {
  const config = { generation: { temperature: 0.85, repeat_last_n: 512 } };
  const messages = [{ role: 'user', content: 'Hi' }];
  for (const name of ['lfm3:1.7b-qad', 'lfm3:1.7b', 'lfm3-vl:2b']) {
    const model = { name };
    const body = llamaChatBody({ messages, max_tokens: 128 }, { config, model, legacy: false });
    assert.equal(body.temperature, 0.1);
    assert.equal(body.top_k, 50);
    assert.equal(body.top_p, 1);
    assert.equal(body.min_p, 0);
    assert.equal(body.repeat_penalty, 1.1);
    assert.equal(body.max_tokens, 128);
    const custom = llamaChatBody(
      { messages, options: { temperature: 0, num_predict: 1 }, think: true },
      { config, model, legacy: true },
    );
    assert.equal(custom.temperature, 0);
    assert.equal(custom.max_tokens, 1);
    assert.equal(custom.chat_template_kwargs.enable_thinking, true);
  }
  const qwen = llamaChatBody({ messages }, { config, model: { name: 'capri-qwen3.5:4b' } });
  assert.equal(qwen.temperature, 0.85);
  assert.equal(qwen.repeat_penalty, undefined);
});

test('compatibility stream preserves reasoning, completed tool arguments, and native counters', async (t) => {
  const native = await listen(
    t,
    createServer(async (req, res) => {
      for await (const chunk of req) void chunk;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const item of [
        { choices: [{ delta: { reasoning_content: 'thinking' } }] },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, id: 'call_qa', function: { name: 'lookup', arguments: '{"x":' } },
                ],
              },
            },
          ],
        },
        {
          choices: [
            {
              delta: { tool_calls: [{ index: 0, function: { arguments: '7}' } }] },
              finish_reason: 'tool_calls',
            },
          ],
          usage: {
            prompt_tokens: 42,
            completion_tokens: 12,
            prompt_tokens_details: { cached_tokens: 32 },
          },
          timings: { prompt_n: 10, cache_n: 32, prompt_ms: 2.5 },
        },
      ])
        res.write('data: ' + JSON.stringify(item) + '\n\n');
      res.end('data: [DONE]\n\n');
    }),
  );
  const url = await listen(
    t,
    createLlamaBridge({
      config: {},
      version: 'test',
      store: { get: (name) => ({ name }) },
      workers: {
        use: (_model, _role, _input, signal, run) => run({ url: native, token: 'fixture' }, signal),
      },
    }),
  );
  const response = await post(url + '/api/chat', {
    model: 'local',
    messages: [{ role: 'user', content: 'hello' }],
    stream: true,
  });
  assert.equal(response.status, 200);
  const items = (await response.text()).trim().split('\n').map(JSON.parse);
  assert.equal(items[0].message.thinking, 'thinking');
  assert.deepEqual(items[1].message.tool_calls[0], {
    id: 'call_qa',
    function: { index: 0, name: 'lookup', arguments: { x: 7 } },
  });
  assert.equal(items[2].done, true);
  assert.equal(items[2].prompt_eval_count, 42);
  assert.equal(items[2].prompt_processed_count, 10);
  assert.equal(items[2].prompt_eval_cached_count, 32);
  assert.equal(items[2].prompt_eval_duration, 2500000);
  assert.equal((await post(url + '/api/chat', {}, { origin: 'https://example.org' })).status, 403);
});

test('LFM Gateway delivery never emits a draft that its final reasoning scrub would retract', async (t) => {
  const native = await listen(
    t,
    createServer(async (req, res) => {
      for await (const chunk of req) void chunk;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const content of ['Discard this draft.', '</thi', 'nk>Final result.']) {
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n');
      }
      res.end('data: {"choices":[{"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    }),
  );
  const url = await listen(
    t,
    createLlamaBridge({
      config: {},
      version: 'test',
      store: { get: (name) => ({ name }) },
      workers: {
        use: (_model, _role, _input, signal, run) => run({ url: native, token: 'fixture' }, signal),
      },
    }),
  );
  const result = await post(url + '/api/chat', {
    model: 'lfm3:1.7b',
    messages: [{ role: 'user', content: 'hello' }],
    stream: true,
  });
  const items = (await result.text()).trim().split('\n').map(JSON.parse);
  assert.deepEqual(
    items.map((item) => [item.message.content, item.done]),
    [
      ['Final result.', false],
      ['', true],
    ],
  );
});

test('LFM typed reasoning and first visible text stay separate across delayed stream packets', async (t) => {
  const finalPacket = Promise.withResolvers();
  t.after(() => finalPacket.resolve());
  const native = await listen(
    t,
    createServer(async (req, res) => {
      for await (const chunk of req) void chunk;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const delta = (value) =>
        res.write('data: ' + JSON.stringify({ choices: [{ delta: value }] }) + '\n\n');
      delta({ reasoning_content: 'structured reasoning' });
      delta({ content: '<think>unclosed until the last packet' });
      await finalPacket.promise;
      delta({ content: '</think>Only visible text.' });
      res.end('data: {"choices":[{"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    }),
  );
  const bridge = await listen(
    t,
    createLlamaBridge({
      config: {},
      version: 'test',
      store: { get: (name) => ({ name }) },
      workers: {
        use: (_model, _role, _input, signal, run) => run({ url: native, token: 'fixture' }, signal),
      },
    }),
  );
  const result = await post(bridge + '/api/chat', {
    model: 'lfm3:1.7b',
    messages: [{ role: 'user', content: 'hello' }],
    stream: true,
  });
  const reader = result.body.pipeThrough(new TextDecoderStream()).getReader();
  const first = await reader.read();
  const [detail] = first.value.trim().split('\n').map(JSON.parse);
  assert.equal(detail.message.content, '');
  assert.equal(detail.message.thinking, 'structured reasoning');
  finalPacket.resolve();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    rest += value;
  }
  assert.deepEqual(
    rest
      .trim()
      .split('\n')
      .map(JSON.parse)
      .map((packet) => [packet.message.content, packet.done]),
    [
      ['Only visible text.', false],
      ['', true],
    ],
  );
});

test('saved CUDA and HIP choices migrate only to an unambiguous matching Vulkan GPU', () => {
  const old = modelDevice('cuda', 1, 'NVIDIA RTX Fixture');
  const gpu = modelDevice('vulkan', 0, old.name);
  assert.equal(migrateLanguageDevice(old.id, [gpu]).at(-1).ordinal, 0);
  assert.equal(migrateLanguageDevice(old.id, [gpu, modelDevice('vulkan', 1, old.name)]).length, 2);
});

test('the local bridge refuses ambiguous or rejected replies before legacy conversion', async (t) => {
  const choice = { finish_reason: 'stop', message: { content: 'nextTab' } };
  let packet;
  const native = await listen(
    t,
    createServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(packet));
    }),
  );
  const bridge = await listen(
    t,
    createLlamaBridge({
      config: {},
      store: { get: (name) => ({ name }) },
      workers: {
        use: (_model, _role, _input, signal, run) => run({ url: native, token: 'fixture' }, signal),
      },
    }),
  );
  for (packet of [
    { error: 'failed', choices: [choice] },
    { choices: [choice, choice] },
    { choices: [{ ...choice, message: { ...choice.message, refusal: 'blocked' } }] },
    { choices: [{ ...choice, message: { ...choice.message, tool_calls: [{}] } }] },
  ]) {
    const response = await post(bridge + '/api/chat', {
      model: 'qwen3.5:2b',
      messages: [{ role: 'user', content: 'hello' }],
      stream: false,
    });
    assert.equal(response.headers.get('x-capri-rejection'), 'invalid_response');
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), /nextTab/);
  }
});

test('a completed HTTP response is not a client abort', async (t) => {
  const native = await listen(
    t,
    createServer((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({ choices: [{ message: { content: 'Done' }, finish_reason: 'stop' }] }),
      );
    }),
  );
  let requestSignal;
  const server = createLlamaBridge({
    config: {},
    version: 'test',
    store: { get: (name) => ({ name }) },
    workers: {
      use: (_model, _role, _input, signal, run) => {
        requestSignal = signal;
        return run({ url: native, token: 'fixture' }, signal);
      },
    },
  });
  const closed = Promise.withResolvers();
  server.once('request', (_req, res) => res.once('close', closed.resolve));
  const bridge = await listen(t, server);
  const result = await post(bridge + '/api/chat', {
    model: 'qwen3.5:2b',
    messages: [{ role: 'user', content: 'hello' }],
    stream: false,
  });
  assert.equal((await result.json()).message.content, 'Done');
  await closed.promise;
  assert.equal(requestSignal.aborted, false);
});

test('an abandoned request releases an unverifiable runner while finished and failed requests keep it', async (t) => {
  const stopped = [];
  const workers = new LlamaWorkers({
    root: tmpdir(),
    config: { keepAlive: 300 },
    onStop: (record) => stopped.push(record),
  });
  t.after(() => workers.close());
  let stops = 0;
  workers.open = async (model, _role, options) => ({
    model,
    ...options,
    process: { alive: () => true, stop: async () => stops++ },
    dispose() {},
  });
  const model = { name: 'local:latest' };
  await workers.use(model, 'chat', {}, AbortSignal.timeout(3000), () => {});
  await assert.rejects(
    workers.use(model, 'chat', {}, AbortSignal.timeout(3000), () => {
      throw new Error('upstream failed');
    }),
    /upstream failed/,
  );
  assert.equal(stops, 0, 'a failure that the client did not abandon keeps the warm runner');
  const client = new AbortController();
  await assert.rejects(
    workers.use(model, 'chat', {}, client.signal, async (_worker, active) => {
      client.abort();
      active.throwIfAborted();
    }),
  );
  assert.equal(stops, 1);
  assert.equal(workers.list().length, 0);
  assert.deepEqual(stopped, [{ role: 'chat', reason: 'cancelled-busy', exitCode: undefined }]);
});

test('a cancelled stream retains its worker after the native slot becomes idle', async (t) => {
  let probes = 0;
  let starts = 0;
  let stops = 0;
  const native = await listen(
    t,
    createServer((req, res) => {
      assert.equal(req.url, '/slots?fail_on_no_slot=1');
      assert.equal(req.headers.authorization, 'Bearer fixture');
      if (++probes === 1) res.writeHead(503).end();
      else res.writeHead(200).end('[{"is_processing":false}]');
    }),
  );
  const workers = new LlamaWorkers({ root: tmpdir(), config: { keepAlive: -1 } });
  t.after(() => workers.close());
  workers.open = async (model, _role, options) => {
    starts++;
    return {
      model,
      ...options,
      url: native,
      token: 'fixture',
      process: { alive: () => true, stop: async () => stops++ },
      dispose() {},
    };
  };
  const model = { name: 'local:latest' };
  const client = new AbortController();
  const cancelled = workers.use(model, 'chat', {}, client.signal, (_worker, active) => {
    client.abort();
    active.throwIfAborted();
  });
  const followUp = workers.use(model, 'chat', {}, AbortSignal.timeout(3000), () => {
    assert.equal(probes, 3, 'the slot recovered before the next request entered');
  });
  await assert.rejects(cancelled, { name: 'AbortError' });
  await followUp;
  assert.equal(starts, 1);
  assert.equal(stops, 0);

  await workers.unload(model.name);
  assert.equal(stops, 1, 'explicit unloading remains available');
});

test('a native slot that remains busy after cancellation can be replaced before queued work', async (t) => {
  const native = await listen(
    t,
    createServer((_req, res) => res.writeHead(503).end()),
  );
  let starts = 0;
  let stops = 0;
  const workers = new LlamaWorkers({ root: tmpdir(), config: { keepAlive: -1 } });
  t.after(() => workers.close());
  workers.open = async (model, _role, options) => {
    starts++;
    return {
      model,
      ...options,
      url: native,
      token: 'fixture',
      process: { alive: () => true, stop: async () => stops++ },
      dispose() {},
    };
  };
  const model = { name: 'local:latest' };
  const client = new AbortController();
  const cancelled = workers.use(model, 'chat', {}, client.signal, (_worker, active) => {
    client.abort();
    active.throwIfAborted();
  });
  const followUp = workers.use(model, 'chat', {}, AbortSignal.timeout(6000), () => {
    assert.equal(starts, 2);
    assert.equal(stops, 1);
  });
  await assert.rejects(cancelled, { name: 'AbortError' });
  await followUp;
});

test('embedding workers fit long memory chunks in one physical batch without changing chat', async (t) => {
  const starts = {};
  const workers = new LlamaWorkers({
    root: tmpdir(),
    config: { acceleration: 'cpu', contextTokens: 8192 },
    start(role, args) {
      starts[role] = args;
      return { alive: () => false, stop: async () => {} };
    },
  });
  t.after(() => workers.close());
  for (const role of ['embedding', 'chat']) {
    const model = { name: role, files: [{ file: 'fixture' }] };
    await assert.rejects(
      workers.use(model, role, {}, AbortSignal.timeout(2000), () => {}),
      {
        code: 'CAPRI_LLAMA_CPU_LOAD_FAILED',
      },
    );
  }
  for (const flag of ['--batch-size', '--ubatch-size']) {
    assert.equal(starts.embedding[starts.embedding.indexOf(flag) + 1], '2048');
    assert.equal(starts.chat.includes(flag), false);
  }
});

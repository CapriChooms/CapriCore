// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { randomUUID } from 'node:crypto';

// Exercise the real provider functions while replacing every side-effecting
// dependency before import. No service, model, network or owner file is used.
async function fixture(options, verify) {
  const key = 'capri-startup-fixture-' + randomUUID();
  const coreUrl = new URL('../packages/runtime/src/providers/core.mjs', import.meta.url);
  coreUrl.searchParams.set('fixture', key);
  const settings = {
    model: 'fixture-language:latest',
    embeddingModel: 'fixture-memory:latest',
    contextTokens: 8192,
    acceleration: 'cpu',
    preloadModels: true,
    modelCapabilities: ['thinking'],
    keepAlive: -1,
    agentId: 'fixture-agent',
    ...options.settings,
  };
  const rt = {
    ollamaUrl: 'http://fixture.invalid/ollama',
    gatewayUrl: 'http://fixture.invalid/gateway',
    logPrefix: 'fixture-gateway',
    remote: { enabled: true, ...options.remote },
  };
  const calls = [];
  let resident = structuredClone(options.resident ?? []);
  const installed = (options.installed ?? [settings.embeddingModel]).map((name) => ({ name }));
  const state = {
    settings,
    rt,
    startLlama: async (_rt, value) => {
      calls.push({ name: 'startLlama', options: value });
      options.afterOllama?.();
      if (options.localStartError) throw options.localStartError;
      return { version: 'fixture' };
    },
    startGateway: async () => {
      calls.push({ name: 'startGateway' });
      if (options.gatewayError) throw options.gatewayError;
    },
    stopManaged: async (service) => {
      calls.push({ name: 'stop:' + service });
      if (!options.shutdownFailures)
        assert.fail('Stopping services is outside startup verification');
      if (options.shutdownFailures.includes(service))
        throw new Error('Synthetic ' + service + ' shutdown failure');
    },
    ensureNativeLanguageModel: async () => calls.push({ name: 'ensureNativeLanguageModel' }),
    ensureEmbeddingModel: async (_rt, value) => {
      calls.push({ name: 'ensureEmbeddingModel', options: value });
      if (options.memoryError) throw options.memoryError;
      return value.inventory;
    },
    managedProcess: (name) => {
      calls.push({ name: 'managedProcess' });
      return name === 'llama' ? options.localMarker : null;
    },
    runCli: () => assert.fail('No real or synthetic CLI should be required'),
    readFileSync: () => assert.fail('No primed marker or owner file should be read'),
    writeFileSync: () => assert.fail('No primed marker or owner file should be written'),
    request: async (url, value = {}) => {
      value.signal?.throwIfAborted();
      const endpoint = url.startsWith(rt.ollamaUrl)
        ? url.slice(rt.ollamaUrl.length)
        : url.slice(rt.gatewayUrl.length);
      calls.push({ name: endpoint, options: value });
      if (endpoint === '/api/tags') return { models: installed };
      if (endpoint === '/api/ps') {
        options.afterPs?.();
        return { models: structuredClone(resident) };
      }
      if (endpoint === '/api/generate') {
        if (options.releaseError) throw new Error('Synthetic unload failure');
        const body = JSON.parse(value.body);
        resident = resident.filter((model) => model.name !== body.model);
        return options.releaseResponse ?? { done: true };
      }
      if (endpoint === options.failedEndpoint) {
        const headers = { 'x-capri-model-error': options.warmupCode };
        throw (
          value.onHttpError?.(new Response(null, { status: 503, headers })) ?? new Error('HTTP 503')
        );
      }
      if (endpoint === '/api/embed') return { embeddings: [[0]] };
      if (endpoint === '/api/chat') {
        if (options.warmupFails) throw new Error('Synthetic model warmup timeout');
        return { message: { content: 'Ready' } };
      }
      assert.fail('Unexpected request: ' + endpoint);
    },
  };
  globalThis[key] = state;
  const prefix = `const f = globalThis[${JSON.stringify(key)}];\n`;
  const functions = (...names) =>
    names.map((name) => `export const ${name} = (...args) => f.${name}(...args);`).join('\n');
  const modules = new Map([
    ['../config/settings.mjs', 'export const settings = f.settings;'],
    ['../context.mjs', 'export const runtime = () => f.rt; export const headers = () => ({});'],
    ['./services.mjs', functions('startLlama', 'startGateway', 'stopManaged')],
    ['../http.mjs', functions('request')],
    [
      './llama-admin.mjs',
      'export const llamaAdminHeaders = () => ({ authorization: "Bearer fixture" });',
    ],
    [
      '../host/processes.mjs',
      'export const managedProcessAsync = async (...args) => f.managedProcess(...args);',
    ],
    ['../client.mjs', functions('runCli')],
    ['../host/paths.mjs', 'export const root = "C:/capri-isolated-no-files";'],
    ['node:fs', functions('readFileSync', 'writeFileSync')],
    ['./native-model.mjs', functions('ensureNativeLanguageModel')],
    ['./embedding-model.mjs', functions('ensureEmbeddingModel')],
    [
      '../hardware/responsiveness.mjs',
      'export const responsiveness = () => ({agentWarmupTimeoutMs: 100});',
    ],
  ]);
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL !== coreUrl.href) return next(specifier, context);
      if (modules.has(specifier))
        return {
          url:
            'data:text/javascript;base64,' +
            Buffer.from(prefix + modules.get(specifier)).toString('base64'),
          shortCircuit: true,
        };
      assert.ok(
        ['node:path', 'node:crypto', './runner-policy.mjs', './model-residency.mjs'].includes(
          specifier,
        ),
        'Unmocked provider import: ' + specifier,
      );
      return next(specifier, context);
    },
  });
  try {
    let core;
    try {
      core = await import(coreUrl.href);
    } finally {
      hook.deregister();
    }
    await verify({ core, rt, settings, calls, names: () => calls.map((call) => call.name) });
  } finally {
    hook.deregister();
    delete globalThis[key];
  }
}

function noLanguageOrAgent(calls) {
  assert.equal(
    calls.some((call) =>
      ['ensureNativeLanguageModel', 'managedProcess', '/api/chat', '/v1/chat/completions'].includes(
        call.name,
      ),
    ),
    false,
  );
}

test('startup diagnostics distinguish a local service failure from a later gateway failure', async () => {
  const localStartError = new Error('Synthetic local service failure');
  const gatewayError = new Error('Synthetic gateway failure');
  for (const [failure, options, expected] of [
    [localStartError, { localStartError }, ['local-service']],
    [
      gatewayError,
      { gatewayError },
      ['local-service', 'language-model', 'model-inventory', 'memory-model', 'gateway-start'],
    ],
  ]) {
    await fixture(
      {
        ...options,
        remote: { enabled: false },
        installed: ['fixture-language:latest', 'fixture-memory:latest'],
      },
      async ({ core, rt }) => {
        const steps = [];
        await assert.rejects(
          core.startCore(rt, { onStep: (step) => steps.push(step) }),
          (error) => error === failure,
        );
        assert.deepEqual(steps, expected);
      },
    );
  }
});

test('default and enabled API skip starts core without local language preparation or agent priming', async () => {
  for (const skipLocalModelOnApi of [undefined, true]) {
    await fixture(
      { remote: { skipLocalModelOnApi } },
      async ({ core, rt, settings, calls, names }) => {
        const stages = [];
        assert.deepEqual(await core.startCore(rt, { onStage: (...stage) => stages.push(stage) }), {
          version: 'fixture',
        });
        assert.deepEqual(names(), [
          'startLlama',
          '/api/ps',
          '/api/tags',
          'ensureEmbeddingModel',
          'startGateway',
          '/api/ps',
          '/api/embed',
        ]);
        noLanguageOrAgent(calls);
        assert.equal(calls.filter((call) => call.name === '/api/generate').length, 0);
        const embedding = JSON.parse(calls.find((call) => call.name === '/api/embed').options.body);
        assert.equal(embedding.model, settings.embeddingModel);
        assert.deepEqual(embedding.options, { num_gpu: 0 });
        assert.deepEqual(stages, [
          ['core', 'running'],
          ['core', 'ready'],
          ['models', 'running'],
          ['models', 'ready'],
        ]);
      },
    );
  }
});

test('API skip releases only the exact resident configured language model even without preload', async () => {
  for (const preload of [false, true]) {
    await fixture(
      {
        resident: [
          { name: 'fixture-language:latest' },
          { name: 'fixture-language:other' },
          { name: 'fixture-memory:latest', size_vram: 0 },
          { name: 'unrelated:latest' },
        ],
      },
      async ({ core, rt, settings, calls, names }) => {
        await core.startCore(rt, { preload });
        const releases = calls.filter((call) => call.name === '/api/generate');
        assert.equal(releases.length, 1);
        assert.deepEqual(JSON.parse(releases[0].options.body), {
          model: settings.model,
          keep_alive: 0,
          stream: false,
        });
        assert.equal(releases[0].options.timeout, 30000);
        assert.equal(releases[0].options.method, 'POST');
        assert.equal(releases[0].options.headers.authorization, 'Bearer fixture');
        assert.ok(names().indexOf('/api/generate') < names().indexOf('ensureEmbeddingModel'));
        noLanguageOrAgent(calls);
        if (!preload)
          assert.deepEqual(names(), [
            'startLlama',
            '/api/ps',
            '/api/generate',
            '/api/tags',
            'ensureEmbeddingModel',
            'startGateway',
          ]);
      },
    );
  }
});

test('API skip does not unload memory, similar aliases or unrelated resident models', async () => {
  for (const sameModel of [false, true]) {
    await fixture(
      {
        settings: sameModel ? { model: 'fixture-memory:latest' } : {},
        resident: [
          { name: 'fixture-language:other' },
          { name: 'fixture-memory:latest', size_vram: 0 },
          { name: 'unrelated:latest' },
        ],
      },
      async ({ core, rt, calls }) => {
        await core.startCore(rt, { preload: false });
        noLanguageOrAgent(calls);
        assert.equal(
          calls.some((call) => call.name === '/api/generate'),
          false,
        );
      },
    );
  }
});

test('failed or unconfirmed standby release leaves API chat usable and skips additional prewarming', async () => {
  for (const failure of [
    { releaseError: true },
    { releaseResponse: {} },
    { releaseResponse: { done: true, error: 'Synthetic failure' } },
  ]) {
    await fixture(
      { ...failure, resident: [{ name: 'fixture-language:latest' }] },
      async ({ core, rt, calls, names }) => {
        const capabilities = new Map();
        await core.startCore(rt, { onCapability: (id, value) => capabilities.set(id, value) });
        assert.deepEqual(names(), [
          'startLlama',
          '/api/ps',
          '/api/generate',
          '/api/tags',
          'ensureEmbeddingModel',
          'startGateway',
        ]);
        assert.deepEqual(capabilities.get('local-inference'), {
          phase: 'unavailable',
          code: 'CAPRI_LOCAL_MODEL_RELEASE_FAILED',
        });
        assert.deepEqual(capabilities.get('memory'), { phase: 'ready' });
        noLanguageOrAgent(calls);
      },
    );
  }
});

test('API readiness is independent of missing local runtime, disabled memory and failed embeddings', async () => {
  const memoryError = Object.assign(new Error('Synthetic missing embeddings'), {
    code: 'CAPRI_MEMORY_MODEL_MISSING',
  });
  const localStartError = Object.assign(new Error('Synthetic unavailable llama'), {
    code: 'CAPRI_LLAMA_BUNDLE_INCOMPLETE',
  });
  for (const options of [
    { localStartError },
    { memoryError },
    { localStartError, warmMemory: false },
  ]) {
    await fixture(options, async ({ core, rt, names }) => {
      const capabilities = new Map();
      await core.startCore(rt, {
        warmMemory: options.warmMemory ?? true,
        onCapability: (id, value) => capabilities.set(id, value),
      });
      assert.ok(names().includes('startGateway'));
      assert.ok(!names().includes('/api/embed'));
      assert.equal(
        capabilities.get('memory').phase,
        options.warmMemory === false ? 'off' : 'unavailable',
      );
      assert.equal(names().includes('startLlama'), options.warmMemory !== false);
    });
  }
});

test('shutdown continues when voice fails and keeps inference available if the gateway cannot drain', async () => {
  for (const service of ['companion-voice', 'fixture-gateway']) {
    await fixture({ shutdownFailures: [service] }, async ({ core, rt, names }) => {
      await assert.rejects(core.stopCore(rt, { companion: false }), (error) => {
        assert.ok(error instanceof AggregateError);
        assert.deepEqual(
          error.errors.map(({ service }) => service),
          [service],
        );
        return true;
      });
      assert.deepEqual(names(), [
        'stop:companion-voice',
        'stop:fixture-gateway',
        ...(service === 'companion-voice' ? ['stop:llama', 'stop:ollama'] : []),
      ]);
    });
  }
});

test('API opt-out warms only an installed local model and never imports or downloads it', async () => {
  for (const installed of [false, true]) {
    await fixture(
      {
        remote: { skipLocalModelOnApi: false },
        installed: ['fixture-memory:latest', ...(installed ? ['fixture-language:latest'] : [])],
      },
      async ({ core, rt, calls, names }) => {
        await core.startCore(rt);
        assert.equal(
          calls.some((call) => call.name === 'ensureNativeLanguageModel'),
          false,
        );
        assert.equal(
          calls.some((call) => call.name === 'managedProcess'),
          false,
        );
        assert.equal(
          calls.some((call) => call.name === '/api/generate'),
          false,
        );
        assert.equal(calls.filter((call) => call.name === '/api/chat').length, installed ? 1 : 0);
        assert.equal(
          calls.filter((call) => call.name === '/api/tags').length,
          1,
          'startCore passes its verified inventory to warmup',
        );
        assert.ok(names().includes('startGateway'));
        assert.ok(names().includes('/api/embed'));
      },
    );
  }
});

test('direct warmup queries installation only for API opt-out and never primes an API agent', async () => {
  for (const skipLocalModelOnApi of [undefined, true, false]) {
    await fixture(
      {
        remote: { skipLocalModelOnApi },
        installed: ['fixture-memory:latest', 'fixture-language:latest'],
      },
      async ({ core, rt, calls }) => {
        await core.prewarmAgentRuntime(rt);
        assert.deepEqual(calls, []);
        await core.prewarmModels(rt);
        assert.equal(
          calls.filter((call) => call.name === '/api/tags').length,
          skipLocalModelOnApi === false ? 1 : 0,
        );
        assert.equal(
          calls.filter((call) => call.name === '/api/chat').length,
          skipLocalModelOnApi === false ? 1 : 0,
        );
        assert.equal(
          calls.some((call) => call.name === 'ensureNativeLanguageModel'),
          false,
        );
      },
    );
  }
});

test('desktop startup skips the embedding worker when conversation memory is disabled', async () => {
  await fixture(
    { remote: {}, installed: ['fixture-memory:latest'] },
    async ({ core, rt, names }) => {
      await core.startCore(rt, { warmMemory: false });
      assert.ok(names().includes('startGateway'));
      assert.ok(!names().includes('/api/embed'));
      await core.prewarmEmbedding(rt);
      assert.equal(names().filter((name) => name === '/api/embed').length, 1);
    },
  );
});

test('preload false prevents API opt-out chat and embedding warmup', async () => {
  await fixture(
    {
      remote: { skipLocalModelOnApi: false },
      installed: ['fixture-memory:latest', 'fixture-language:latest'],
    },
    async ({ core, rt, names }) => {
      await core.startCore(rt, { preload: false });
      assert.deepEqual(names(), [
        'startLlama',
        '/api/tags',
        'ensureEmbeddingModel',
        'startGateway',
      ]);
    },
  );
});

test('local startup retains language preparation, required inventory and CPU warmup', async () => {
  for (const installed of [false, true]) {
    await fixture(
      {
        remote: { enabled: false, skipLocalModelOnApi: true },
        installed: ['fixture-memory:latest', ...(installed ? ['fixture-language:latest'] : [])],
      },
      async ({ core, rt, calls, names }) => {
        if (!installed) {
          await assert.rejects(core.startCore(rt), { code: 'CAPRI_LOCAL_LANGUAGE_MODEL_MISSING' });
          assert.deepEqual(names(), [
            'startLlama',
            'ensureNativeLanguageModel',
            '/api/tags',
            'ensureEmbeddingModel',
          ]);
          return;
        }
        await core.startCore(rt);
        assert.equal(calls.filter((call) => call.name === 'ensureNativeLanguageModel').length, 1);
        assert.equal(calls.filter((call) => call.name === 'managedProcess').length, 1);
        assert.equal(
          calls.some((call) => call.name === '/api/generate'),
          false,
        );
        assert.deepEqual(
          JSON.parse(calls.find((call) => call.name === '/api/chat').options.body).options,
          { num_ctx: 8192, num_predict: 1, num_gpu: 0 },
        );
        assert.deepEqual(
          JSON.parse(calls.find((call) => call.name === '/api/embed').options.body).options,
          { num_gpu: 0 },
        );
      },
    );
  }
});

test('startup skips a redundant language warmup with a larger window already resident', async () => {
  await fixture(
    {
      remote: { enabled: false },
      installed: ['fixture-language:latest', 'fixture-memory:latest'],
      resident: [{ name: 'fixture-language:latest', context_length: 16_384, size_vram: 0 }],
    },
    async ({ core, rt, names }) => {
      await core.startCore(rt, { warmMemory: false });
      assert.ok(names().includes('/api/ps'));
      assert.ok(!names().includes('/api/chat'));
    },
  );
});

test('warmup preserves known local engine errors for chat and memory without exposing unknown headers', async () => {
  const code = 'CAPRI_LLAMA_WINDOWS_DLL_MISSING';
  for (const failedEndpoint of ['/api/chat', '/api/embed']) {
    await fixture(
      {
        remote: { enabled: false },
        installed: ['fixture-memory:latest', 'fixture-language:latest'],
        failedEndpoint,
        warmupCode: code,
      },
      async ({ core, rt }) => {
        await assert.rejects(core.prewarmModels(rt), { code, message: /Visual C\+\+/ });
        const stages = [];
        await core.startCore(rt, { onStage: (...stage) => stages.push(stage) });
        assert.deepEqual(stages.at(-1), ['models', 'failed', code]);
      },
    );
  }
  await fixture(
    { failedEndpoint: '/api/embed', warmupCode: 'private-test-value' },
    async ({ core, rt }) => {
      await assert.rejects(core.prewarmEmbedding(rt), { message: 'HTTP 503' });
    },
  );
});

test('a failed optional warmup does not take an already verified local core offline', async () => {
  await fixture(
    {
      remote: { enabled: false },
      installed: ['fixture-memory:latest', 'fixture-language:latest'],
      warmupFails: true,
    },
    async ({ core, rt }) => {
      const stages = [];
      assert.deepEqual(await core.startCore(rt, { onStage: (...stage) => stages.push(stage) }), {
        version: 'fixture',
      });
      assert.deepEqual(stages, [
        ['core', 'running'],
        ['core', 'ready'],
        ['models', 'running'],
        ['models', 'failed'],
      ]);
    },
  );
});

test('aborted startup and direct warmup perform no service or network work', async () => {
  await fixture({}, async ({ core, rt, calls }) => {
    const controller = new AbortController();
    controller.abort(new Error('Synthetic startup cancelled'));
    for (const operation of [core.startCore, core.prewarmModels, core.prewarmAgentRuntime])
      await assert.rejects(
        operation(rt, { signal: controller.signal }),
        /Synthetic startup cancelled/,
      );
    assert.deepEqual(calls, []);
  });
  const controller = new AbortController();
  await fixture(
    { afterOllama: () => controller.abort(new Error('Synthetic startup cancelled')) },
    async ({ core, rt, names }) => {
      await assert.rejects(
        core.startCore(rt, { signal: controller.signal }),
        /Synthetic startup cancelled/,
      );
      assert.deepEqual(names(), ['startLlama']);
    },
  );
  const duringWarmup = new AbortController();
  await fixture(
    {
      remote: { skipLocalModelOnApi: false },
      installed: ['fixture-memory:latest', 'fixture-language:latest'],
      afterPs: () => duringWarmup.abort(new Error('Synthetic warmup cancelled')),
    },
    async ({ core, rt, names }) => {
      await assert.rejects(
        core.prewarmModels(rt, { signal: duringWarmup.signal }),
        /Synthetic warmup cancelled/,
      );
      assert.deepEqual(names(), ['/api/tags', '/api/ps']);
    },
  );
});

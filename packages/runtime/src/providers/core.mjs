import { settings } from '../config/settings.mjs';
import { runtime, headers } from '../context.mjs';
import { startLlama, startGateway, stopManaged } from './services.mjs';
import { request } from '../http.mjs';
import { llamaAdminHeaders } from './llama-admin.mjs';
import { managedProcessAsync } from '../host/processes.mjs';
import { runCli } from '../client.mjs';
import { root } from '../host/paths.mjs';

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ensureNativeLanguageModel } from './native-model.mjs';
import { ensureEmbeddingModel } from './embedding-model.mjs';
import { responsiveness } from '../hardware/responsiveness.mjs';
import { localRunnerOptions, residentLanguageMatches } from './runner-policy.mjs';
import { modelPreparationErrors, preparationHttpError } from './model-residency.mjs';

const unavailable = (error, fallback) => ({
  phase: 'unavailable',
  code: /^CAPRI_[A-Z_]+$/.test(error?.code ?? '') ? error.code : fallback,
});

async function releaseLocalLanguage(rt, signal) {
  // Only release the configured language model. Memory has an independent lease.
  const { models = [] } = await request(`${rt.ollamaUrl}/api/ps`, { timeout: 3000, signal });
  signal?.throwIfAborted();
  if (!models.some((model) => model.name === settings.model)) return;
  const result = await request(`${rt.ollamaUrl}/api/generate`, {
    method: 'POST',
    timeout: 30000,
    signal,
    headers: { 'content-type': 'application/json', ...llamaAdminHeaders(rt.ollamaUrl) },
    body: JSON.stringify({ model: settings.model, keep_alive: 0, stream: false }),
  });
  signal?.throwIfAborted();
  if (result?.error || result?.done !== true)
    throw new Error('The idle local language model could not be unloaded.');
}

export async function startCore(
  rt = runtime(),
  {
    preload = settings.preloadModels,
    onStage = () => {},
    onStep = () => {},
    onCapability = () => {},
    signal,
    voiceExpected = false,
    voiceReady = false,
    voiceDevice,
    warmMemory = true,
    surviveLauncher = false,
  } = {},
) {
  signal?.throwIfAborted();
  onStage('core', 'running');
  onStep('local-service');
  const localRequired = !rt.remote?.enabled && !rt.nativeNpu;
  const releaseStandby =
    rt.remote?.enabled &&
    rt.remote.skipLocalModelOnApi !== false &&
    settings.model !== settings.embeddingModel;
  const needLocal =
    localRequired ||
    warmMemory ||
    (rt.remote?.enabled && rt.remote.skipLocalModelOnApi === false) ||
    (releaseStandby && (await managedProcessAsync('llama', { signal })));
  let local, inventory, localFailure;
  if (needLocal) {
    try {
      local = await startLlama(rt, {
        signal,
        voiceExpected,
        voiceReady,
        voiceDevice,
        surviveLauncher,
      });
      signal?.throwIfAborted();
    } catch (error) {
      signal?.throwIfAborted();
      localFailure = unavailable(error, 'CAPRI_LLAMA_UNAVAILABLE');
      if (localRequired) {
        onCapability('local-inference', localFailure);
        throw error;
      }
    }
  }
  if (local && releaseStandby) {
    try {
      await releaseLocalLanguage(rt, signal);
    } catch (error) {
      signal?.throwIfAborted();
      localFailure = unavailable(error, 'CAPRI_LOCAL_MODEL_RELEASE_FAILED');
    }
  }
  onCapability('local-inference', localFailure ?? { phase: local ? 'ready' : 'off' });

  if (localRequired) {
    onStep('language-model');
    await ensureNativeLanguageModel(rt, settings, { signal });
  }
  if (local && (localRequired || warmMemory || rt.remote?.skipLocalModelOnApi === false)) {
    onStep('model-inventory');
    try {
      inventory = await request(`${rt.ollamaUrl}/api/tags`, { signal });
    } catch (error) {
      signal?.throwIfAborted();
      if (localRequired) throw error;
    }
  }
  let memory = { phase: 'off' };
  if (warmMemory) {
    if (inventory) {
      onStep('memory-model');
      try {
        inventory = await ensureEmbeddingModel(rt, {
          model: settings.embeddingModel,
          inventory,
          signal,
        });
        memory = { phase: 'ready' };
      } catch (error) {
        signal?.throwIfAborted();
        memory = unavailable(error, 'CAPRI_MEMORY_MODEL_MISSING');
      }
    } else memory = { phase: 'unavailable', code: 'CAPRI_MEMORY_MODEL_MISSING' };
  }
  onCapability('memory', memory);
  if (localRequired && !inventory?.models?.some((model) => model.name === settings.model)) {
    onStep('language-model');
    throw Object.assign(new Error('The selected local language model is missing.'), {
      code: 'CAPRI_LOCAL_LANGUAGE_MODEL_MISSING',
    });
  }
  signal?.throwIfAborted();
  onStep('gateway-start');
  await startGateway(rt, { signal, surviveLauncher });
  signal?.throwIfAborted();
  onStage('core', 'ready');
  if (preload && ((local && inventory && !localFailure) || rt.nativeNpu)) {
    onStage('models', 'running');
    try {
      if (local && inventory && !localFailure)
        await prewarmModels(rt, { signal, inventory, warmMemory: memory.phase === 'ready' });
      if (rt.nativeNpu) await rt.nativeNpu.ready({ signal });
      else if (!rt.remote?.enabled) await prewarmAgentRuntime(rt, { signal });
      signal?.throwIfAborted();
      onStage('models', 'ready');
    } catch (error) {
      signal?.throwIfAborted();
      // The service and model inventory were already verified. The first real
      // request may load the model lazily even if optional priming failed.
      console.warn('CAPRI_MODEL_WARMUP_FAILED: models will load on demand.');
      if (Object.hasOwn(modelPreparationErrors, error?.code))
        onStage('models', 'failed', error.code);
      else onStage('models', 'failed');
    }
  }
  return local ?? { available: false };
}

export async function prewarmAgentRuntime(rt = runtime(), { signal } = {}) {
  signal?.throwIfAborted();
  // Priming an API-backed agent would make a paid provider request, not warm
  // the optional local standby model.
  if (rt.remote?.enabled) return;
  const process = await managedProcessAsync(rt.logPrefix, { signal });
  if (!process) return;
  const file = path.join(root, 'data/run', `${rt.logPrefix}.primed.json`);
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    if (saved.pid === process.pid && saved.startedAt === process.startedAt) return;
  } catch {
    /* A new Gateway needs its agent runtime primed. */
  }
  const key = `agent:${settings.agentId}:internal-warmup-${randomUUID()}`;
  const started = performance.now();
  try {
    await request(`${rt.gatewayUrl}/v1/chat/completions`, {
      method: 'POST',
      timeout: responsiveness(settings).agentWarmupTimeoutMs,
      signal,
      headers: {
        ...headers(rt),
        'x-openclaw-session-key': key,
        'x-capri-thinking-once': 'off',
        'x-capri-tools-once': 'conversation',
      },
      body: JSON.stringify({
        model: `openclaw/${settings.agentId}`,
        stream: false,
        messages: [
          {
            role: 'system',
            content: 'Internal runtime warmup. Do not use tools, write files, or save memories.',
          },
          { role: 'user', content: 'Reply only with the word Ready.' },
        ],
      }),
    });
  } finally {
    // Only the generated technical session is removed; never the user's session.
    await runCli(
      [
        'gateway',
        'call',
        'sessions.delete',
        '--params',
        JSON.stringify({ key, deleteTranscript: true }),
        '--json',
        '--timeout',
        '60000',
      ],
      rt,
      { signal: signal?.aborted ? AbortSignal.timeout(1500) : signal },
    );
  }
  writeFileSync(
    file,
    JSON.stringify({
      pid: process.pid,
      startedAt: process.startedAt,
      warmupMs: performance.now() - started,
    }),
  );
}

export async function prewarmEmbedding(rt = runtime(), { signal, models } = {}) {
  signal?.throwIfAborted();
  models ??= (await request(`${rt.ollamaUrl}/api/ps`, { signal })).models ?? [];
  if (models.some((model) => model.name === settings.embeddingModel && model.size_vram === 0))
    return;
  await request(`${rt.ollamaUrl}/api/embed`, {
    method: 'POST',
    onHttpError: preparationHttpError,
    timeout: 180000,
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: settings.embeddingModel,
      input: 'Memory index warmup.',
      options: { num_gpu: 0 },
    }),
  });
}

export async function prepareMemory(rt = runtime(), { signal } = {}) {
  await startLlama(rt, { signal });
  signal?.throwIfAborted();
  await ensureEmbeddingModel(rt, {
    model: settings.embeddingModel,
    inventory: await request(`${rt.ollamaUrl}/api/tags`, { signal }),
    signal,
  });
  await prewarmEmbedding(rt, { signal });
}

export async function prewarmModels(rt = runtime(), { signal, inventory, warmMemory = true } = {}) {
  // Direct provider priming creates no OpenClaw messages or user memories.
  // Avoid replacing a useful conversation KV cache with "Hello" on reconnect.
  signal?.throwIfAborted();
  let warmLanguage = !rt.remote?.enabled && !rt.nativeNpu;
  if (rt.remote?.enabled && rt.remote.skipLocalModelOnApi === false) {
    // API mode never imports or downloads a missing local language model.
    inventory ??= await request(`${rt.ollamaUrl}/api/tags`, { signal });
    warmLanguage = inventory.models?.some((model) => model.name === settings.model) === true;
  }
  signal?.throwIfAborted();
  const { models = [] } = await request(`${rt.ollamaUrl}/api/ps`, { signal });
  signal?.throwIfAborted();
  const languageReady = models.some((model) => residentLanguageMatches(model, settings));
  await Promise.all([
    languageReady || !warmLanguage
      ? undefined
      : request(`${rt.ollamaUrl}/api/chat`, {
          method: 'POST',
          onHttpError: preparationHttpError,
          timeout: 180000,
          signal,
          headers: { 'content-type': 'application/json' },
          // Use the same runner policy as OpenClaw.
          body: JSON.stringify({
            model: settings.model,
            messages: [{ role: 'user', content: 'Hello.' }],
            stream: false,
            ...(!settings.modelCapabilities || settings.modelCapabilities.includes('thinking')
              ? { think: false }
              : {}),
            truncate: false,
            shift: false,
            options: {
              num_ctx: settings.contextTokens,
              num_predict: 1,
              ...localRunnerOptions(settings),
            },
          }),
        }),
    warmMemory ? prewarmEmbedding(rt, { signal, models }) : undefined,
  ]);
}

export async function stopCore(rt = runtime(), { companion = true } = {}) {
  const failures = [];
  try {
    await rt.nativeNpu?.stop();
  } catch (error) {
    failures.push(
      Object.assign(new Error('native-npu', { cause: error }), { service: 'native-npu' }),
    );
  }
  const stop = async (name) => {
    const started = performance.now();
    try {
      await stopManaged(name);
      return true;
    } catch (error) {
      failures.push(Object.assign(new Error(name, { cause: error }), { service: name }));
      return false;
    } finally {
      console.info('Capri service shutdown:', name, Math.round(performance.now() - started), 'ms');
    }
  };
  if (companion) await stop('desktop');
  // Voice and Gateway have independent lifelines. Drain both concurrently;
  // leave the local inference service available until Gateway has released its SQLite/session state.
  const [, gatewayStopped] = await Promise.all([stop('companion-voice'), stop(rt.logPrefix)]);
  if (gatewayStopped) await Promise.all([stop('llama'), stop('ollama')]);
  if (failures.length)
    throw new AggregateError(
      failures,
      'Capri service shutdown failed: ' +
        failures
          .map(({ service }) => service)
          .sort()
          .join(', '),
    );
}

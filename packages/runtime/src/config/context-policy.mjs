import { DEFAULT_API_OUTPUT_TOKEN_LIMIT } from './api-output-tokens.mjs';

/** Small local models need a recent tail that fits alongside tools/persona. */
export const MIN_COMPANION_CONTEXT = 32768;
export const EXPERIMENTAL_COMPANION_CONTEXT = 16384;
export const CONTEXT_CHOICES = Object.freeze([
  EXPERIMENTAL_COMPANION_CONTEXT,
  MIN_COMPANION_CONTEXT,
  65536,
  131072,
  262144,
]);
export const isQwen4Model = (model) => model === 'qwen4:35b-a3b';

export function contextChoicesFor(config = {}) {
  const qwen4 = isQwen4Model(config.model);
  const choices =
    qwen4 || /^capri-hf-[a-f0-9]{24}:latest$/.test(config.model ?? '')
      ? [8192, ...CONTEXT_CHOICES]
      : CONTEXT_CHOICES;
  const limit = config.modelContextLimit ?? (qwen4 ? 32768 : 262144);
  return choices.filter((value) => value <= limit);
}
export function validateContextChoice(value, config = {}) {
  if (!contextChoicesFor(config).includes(value)) throw new Error('Unsupported context window.');
  return value;
}
export const isManagedCapriModel = (model) => /^capri-qwen3[.]5:(?:0[.]8|2|4|9)b$/.test(model);
export const isLfm3Model = (model) => /^(?:lfm3:1\.7b(?:-qad)?|lfm3-vl:2b)$/.test(model);

// Liquid AI's recommended settings for the bundled LFM3 variants.
export const LFM3_CHAT_SAMPLING = Object.freeze({
  temperature: 0.1,
  top_k: 50,
  top_p: 1,
  min_p: 0,
  repeat_penalty: 1.1,
});

const localCompanionModel = (model) =>
  isManagedCapriModel(model) ||
  isQwen4Model(model) ||
  model === 'ministral-3:3b' ||
  model === 'gemma4:e2b' ||
  isLfm3Model(model) ||
  /^capri-hf-[a-f0-9]{24}:latest$/.test(model ?? '');
const positiveTokens = (value) => (Number.isSafeInteger(value) && value > 0 ? value : undefined);
const isLoopbackApiModel = (model) =>
  model?.provider === 'capri-api' && model.params?.capriLoopbackContext === true;

/** Reserve only this turn's output; stored model/context/provider settings stay intact. */
export function localTurnOutputBudget(model, { agentId, thinkingLevel } = {}) {
  if (agentId !== 'capri') return undefined;
  const loopbackApi = isLoopbackApiModel(model);
  const apiLimit =
    model?.provider === 'capri-api'
      ? positiveTokens(model.params?.capriApiOutputTokenLimit)
      : undefined;
  if (!loopbackApi && !apiLimit && (model?.provider !== 'ollama' || !localCompanionModel(model.id)))
    return undefined;
  const maximum = positiveTokens(model.maxTokens);
  if (!maximum) return undefined;
  const thinking = ['minimal', 'low', 'medium', 'high', 'xhigh', 'adaptive'].includes(
    thinkingLevel,
  );
  if (loopbackApi || apiLimit) {
    if (!thinking) return Math.min(apiLimit ?? DEFAULT_API_OUTPUT_TOKEN_LIMIT, maximum);
    if (!loopbackApi) return Math.min(8192, maximum);
    const requested = ['minimal', 'low'].includes(thinkingLevel) ? 4096 : 8192;
    const contextWindow = positiveTokens(model.contextWindow) ?? Infinity;
    return Math.min(requested, maximum, Math.floor(contextWindow / 4));
  }
  const contextTokens = Math.min(
    positiveTokens(model.contextWindow) ?? Infinity,
    positiveTokens(model.params?.num_ctx) ?? Infinity,
  );
  const thinkingBudget = contextTokens === EXPERIMENTAL_COMPANION_CONTEXT ? 4096 : 8192;
  return Math.min(
    thinking ? thinkingBudget : 2048,
    maximum,
    positiveTokens(model.params?.num_predict) ?? Infinity,
    Math.max(1, Math.floor(contextTokens / 2)),
  );
}

export function modelForLocalTurn(model, options) {
  const maxTokens = localTurnOutputBudget(model, options);
  if (model?.provider === 'capri-api')
    return maxTokens !== undefined && maxTokens !== model.maxTokens
      ? { ...model, maxTokens }
      : model;
  return maxTokens !== undefined &&
    (maxTokens !== model.maxTokens || model.params?.num_predict !== maxTokens)
    ? { ...model, maxTokens, params: { ...model.params, num_predict: maxTokens } }
    : model;
}

/** The outer session preflight runs before an effective per-turn model exists. */
export function loopbackPreflightOutputBudget(config, run, defaultModel) {
  if (run?.agentId !== 'capri' || !['capri-api', 'ollama'].includes(run.provider)) return undefined;
  const modelId = run.model ?? defaultModel;
  const model = config.models?.providers?.[run.provider]?.models?.find(({ id }) => id === modelId);
  return (
    model &&
    localTurnOutputBudget(
      { ...model, provider: run.provider },
      {
        agentId: run.agentId,
        thinkingLevel: run.thinkLevel,
      },
    )
  );
}

/** Migrate old managed windows unless the owner explicitly selected the 16K experiment. */
export function ensureManagedContext(config, model, contextTokens, experimentalContext = false) {
  if (!isManagedCapriModel(model)) return false;
  const entry = config.models?.providers?.ollama?.models?.find((item) => item.id === model);
  if (!entry) return false;
  const target =
    experimentalContext && contextTokens === EXPERIMENTAL_COMPANION_CONTEXT
      ? contextTokens
      : Math.max(
          MIN_COMPANION_CONTEXT,
          contextTokens,
          entry.contextTokens ?? 0,
          entry.params?.num_ctx ?? 0,
        );
  const before = JSON.stringify([entry, config.agents]);
  entry.contextWindow = entry.contextTokens = target;
  entry.params = { ...entry.params, num_ctx: target };
  applyLocalContextPolicy(config, target);
  return before !== JSON.stringify([entry, config.agents]);
}

export function localContextPolicy(contextTokens, { useTranscriptByteLimit = false } = {}) {
  if (!Number.isInteger(contextTokens) || contextTokens < 8192 || contextTokens > 262144)
    throw new Error('Unsupported local context size');
  return {
    enabled: true,
    mode: 'safeguard',
    keepRecentTokens: Math.min(4096, Math.floor(contextTokens / 8)),
    recentTurnsPreserve: 2,
    // Managed local models and loopback APIs compact on prompt token pressure.
    // Preserve the existing byte quota for hosted API profiles.
    maxActiveTranscriptBytes: useTranscriptByteLimit
      ? contextTokens === EXPERIMENTAL_COMPANION_CONTEXT
        ? 12288
        : Math.max(24576, Math.floor(contextTokens * 0.75))
      : 0,
    thinkingLevel: 'off',
    timeoutSeconds: 10,
    qualityGuard: { enabled: true, maxRetries: 0 },
    midTurnPrecheck: { enabled: true },
    postIndexSync: 'async',
  };
}

/** Preserve memory provider settings and explicit memory writes/search. */
export function applyLocalContextPolicy(config, contextTokens, options) {
  const defaults = config.agents?.defaults;
  if (!defaults) throw new Error('Agent defaults are missing');
  defaults.compaction = { ...defaults.compaction, ...localContextPolicy(contextTokens, options) };
  // Give the existing after-reply flush more lead time before token pressure.
  // OpenClaw caps this margin at half the usable window on smaller models.
  // Never enable a disabled flush or replace a custom threshold.
  const flush = (defaults.compaction.memoryFlush ??= {});
  if (flush.enabled !== false) flush.softThresholdTokens ??= 6144;
  for (const agent of [defaults, config.agents.entries?.capri]) {
    if (
      typeof agent?.utilityModel === 'string' &&
      /^ollama\/capri-qwen3[.]5:/.test(agent.utilityModel)
    )
      agent.utilityModel = '';
  }
  return defaults.compaction;
}

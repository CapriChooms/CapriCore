import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';
import {
  localContextPolicy,
  loopbackPreflightOutputBudget,
} from '../packages/runtime/src/config/context-policy.mjs';
import {
  managedDesktopReplay,
  projectActivePromptHistory,
} from '../packages/runtime/src/config/active-prompt-history.mjs';
import { t as resolveEffectiveCompactionReserveTokens } from '../node_modules/openclaw/dist/agent-compaction-constants-DmXQuPyL.mjs';
import { r as estimateMessageTokenPressure } from '../node_modules/openclaw/dist/context-token-pressure-BROPJMXx.mjs';
import {
  d as resolveMaxActiveTranscriptBytes,
  u as refreshTranscriptByteCompactionLatch,
} from '../node_modules/openclaw/dist/registry-D8uWJr0M.mjs';

// Execute the actual pinned runner with its external services replaced. The
// preparation deliberately never finishes; no real Gateway or owner data is used.
const source = readFileSync(
  new URL('../node_modules/openclaw/dist/agent-runner-memory-DiaaXOec.mjs', import.meta.url),
  'utf8',
);
const implementation = source.slice(
  source.indexOf('async function runMemoryFlushIfNeeded(params) {'),
  source.indexOf('async function recordMemoryFlushFailure('),
);

test('outer session preflight uses the actual local turn reserve without disabling true pressure', () => {
  const part = (start, end) => {
    const offset = source.indexOf(start);
    const finish = source.indexOf(end, offset + 1);
    assert.ok(offset >= 0 && finish > offset);
    return source.slice(offset, finish);
  };
  const reserve = part('\tconst loopbackOutputTokens =', '\n\tconst freshPersistedTokens =');
  const threshold = part(
    'function resolveCompactionThreshold(',
    '\nfunction resolveResponsesServerCompactionThreshold(',
  );
  const shouldCompact = part(
    'function shouldRunPreflightCompaction(',
    '\n/** One flush per compaction cycle',
  );
  const preflight = vm.runInNewContext(
    `${threshold}\n${shouldCompact}\n((params, tokenCount, contextWindowTokens = 16384) => {
      ${reserve}
      const threshold = resolveCompactionThreshold({ contextWindowTokens, reserveTokensFloor });
      return shouldRunPreflightCompaction({ entry: {}, tokenCount, threshold });
    })`,
    {
      loopbackPreflightOutputBudget,
      resolveEffectiveCompactionReserveTokens,
      resolveMemoryFlushPlanForRun: ({ contextWindowTokens }) =>
        contextWindowTokens === 16384 ? { plan: { reserveTokensFloor: 4096 } } : null,
      asPositiveFiniteNumber: (value) => value,
    },
  );
  const config = {
    models: {
      providers: {
        'capri-api': {
          models: [
            { id: 'fixture', maxTokens: 4096, params: { capriLoopbackContext: true } },
            { id: 'cloud-fixture', maxTokens: 8192 },
          ],
        },
      },
    },
  };
  const run = { agentId: 'capri', provider: 'capri-api', model: 'fixture', thinkLevel: 'off' };
  const wouldCompact = (tokenCount, overrides) =>
    preflight({ cfg: config, followupRun: { run: { ...run, ...overrides } } }, tokenCount);
  assert.equal(wouldCompact(13000), false);
  assert.equal(wouldCompact(14500), true);
  assert.equal(wouldCompact(13000, { thinkLevel: 'medium' }), true);
  assert.equal(wouldCompact(13000, { model: 'cloud-fixture' }), true);
  assert.equal(wouldCompact(13000, { agentId: 'other' }), true);

  const lfm = {
    id: 'lfm3-vl:2b',
    maxTokens: 2048,
    contextWindow: 32768,
    params: { num_ctx: 32768, num_predict: 2048 },
  };
  config.models.providers.ollama = { models: [lfm, { ...lfm, id: 'other-local' }] };
  const localRun = { ...run, provider: 'ollama', model: lfm.id };
  const localPreflight = (tokens, request = localRun) =>
    preflight({ cfg: config, followupRun: { run: request } }, tokens, 32768);
  assert.equal(loopbackPreflightOutputBudget(config, localRun), 2048);
  assert.equal(localPreflight(15770), false);
  assert.equal(localPreflight(26000), false);
  assert.equal(localPreflight(23000, { ...localRun, model: 'other-local' }), false);
  assert.equal(localPreflight(26000, { ...localRun, model: 'other-local' }), true);
  assert.equal(localPreflight(31000), true);
});

test('native preflight skips oversized serialized local history until token pressure requires compaction', async () => {
  const start = source.indexOf('function resolveCompactionThreshold(');
  const end = source.indexOf('\n\tlet expectedSession = entry;', start);
  assert.ok(start >= 0 && end > start);
  const history = [
    { role: 'user', content: 'Show my data' },
    { role: 'toolResult', content: 'result record: '.repeat(2300) },
    { role: 'assistant', content: 'Here are the results.' },
  ];
  const byteSize = Buffer.byteLength(JSON.stringify(history));
  assert.ok(byteSize > 24576);
  let transcriptSizeReads = 0;
  const nativePreflight = vm.runInNewContext(
    source.slice(start, end) + '\nreturn compactionTrigger;\n}\nrunSessionCompactionIfNeeded',
    {
      createSubsystemLogger: () => ({}),
      createLazyImportLoader: () => ({}),
      resolveFollowupAgentRuntimeId: () => 'embedded',
      followupUsesCliRuntime: () => false,
      followupOwnsNativeCompaction: () => false,
      normalizeLowercaseStringOrEmpty: (value) => value,
      isUnscopedSessionKeySentinel: () => false,
      resolveAgentIdFromSessionKey: () => 'capri',
      resolveSessionStorePathForScope: () => '/fixture',
      readSessionLogSnapshot: async () => {
        transcriptSizeReads++;
        return { byteSize };
      },
      resolveFollowupContextTokens: () => 32768,
      resolveEffectiveCompactionReserveTokens,
      loopbackPreflightOutputBudget,
      resolveFreshSessionTotalTokens: (entry) => entry.totalTokens,
      estimatePromptTokensForMemoryFlush: () => 64,
      normalizeProviderId: (value) => value,
      normalizeStaticProviderModelId: (_provider, value) => value,
      resolveMergedModelProviderConfig: (cfg, provider) => cfg.models.providers[provider],
      findConfiguredProviderModel: (cfg, id) => cfg.models.find((model) => model.id === id),
      resolveModelExtraParamSources: () => ({}),
      resolveOpenAIResponsesServerCompactionPlan: () => ({}),
      resolveMaxActiveTranscriptBytes,
      // Prior provider usage is fresh. Near overflow, accounting can supply the
      // same serialized history along with the provider's more precise token count.
      estimatePromptTokensFromSessionTranscript: async () => ({ transcriptByteSize: byteSize }),
      refreshTranscriptByteCompactionLatch,
      resolveProjectedPromptTokens: (fresh, next) => fresh + next,
      asPositiveFiniteNumber: (value) => value,
      defersTokenCompactionToChatGPTBoundary: async () => false,
      logVerbose: () => {},
      markResponseTiming: () => {},
    },
  );
  const run = { agentId: 'capri', provider: 'ollama', model: 'lfm3-vl:2b', thinkLevel: 'off' };
  const check = (entry, compaction) =>
    nativePreflight({
      cfg: {
        agents: { defaults: { compaction } },
        models: { providers: { ollama: { models: [{ id: run.model, maxTokens: 2048 }] } } },
      },
      sessionKey: 'agent:capri:fixture',
      sessionEntry: entry,
      storePath: '/fixture',
      followupRun: { run },
    });
  const entry = { sessionId: 'fixture', totalTokens: 7200 };
  const policy = localContextPolicy(32768);
  assert.equal(await check(entry, policy), entry);
  assert.equal(transcriptSizeReads, 0);
  assert.equal(
    await check(entry, { ...policy, maxActiveTranscriptBytes: 24576 }),
    'transcript_bytes',
  );
  assert.equal(transcriptSizeReads, 1);
  assert.equal(await check({ ...entry, totalTokens: 31000 }, policy), 'tokens');
  assert.equal(transcriptSizeReads, 1);
});

const userMessage = (content) => ({ role: 'user', content });
const assistantMessage = (content) => ({ role: 'assistant', content });
const countTokens = (messages) =>
  messages.reduce((total, message) => total + estimateMessageTokenPressure(message), 0);
const projectHistory = (messages, options) =>
  projectActivePromptHistory(messages, {
    contextTokens: 32768,
    reserveTokens: 2048,
    toolsAllow: [],
    countTokens,
    ...options,
  });

test('active projection is scoped to managed local desktop dialogue', (t) => {
  const workspace = '/fixture/capri';
  const original = process.env.OPENCLAW_WORKSPACE_DIR;
  process.env.OPENCLAW_WORKSPACE_DIR = workspace;
  t.after(() => {
    if (original === undefined) delete process.env.OPENCLAW_WORKSPACE_DIR;
    else process.env.OPENCLAW_WORKSPACE_DIR = original;
  });
  const desktop = {
    agentId: 'capri',
    channel: 'webchat',
    workspace,
    model: { provider: 'ollama', id: 'capri-qwen3.5:9b', maxTokens: 2048 },
  };
  assert.equal(managedDesktopReplay(desktop), true);
  assert.equal(managedDesktopReplay({ ...desktop, channel: 'telegram' }), false);
  assert.equal(managedDesktopReplay({ ...desktop, agentId: 'another-agent' }), false);
  assert.equal(managedDesktopReplay({ ...desktop, workspace: '/fixture/other' }), false);
  assert.equal(
    managedDesktopReplay({ ...desktop, model: { ...desktop.model, provider: 'capri-api' } }),
    false,
  );
  assert.equal(
    managedDesktopReplay({ ...desktop, model: { ...desktop.model, id: 'custom-endpoint' } }),
    false,
  );
});

test('active projection retains summaries and bounds complete dialogue by turns and token pressure', () => {
  const summary = {
    ...userMessage('Earlier recap'),
    [Symbol.for('openclaw.sessionHistoryPrelude')]: true,
  };
  const turns = Array.from({ length: 10 }, (_, index) => [
    userMessage('Question ' + index),
    assistantMessage('Answer ' + index),
  ]);
  const archive = [summary, ...turns.flat()];
  const dialogue = projectHistory(archive);
  const broad = projectHistory(archive, { toolsAllow: undefined });
  assert.deepEqual(dialogue, [summary, ...turns.slice(-6).flat()]);
  assert.deepEqual(broad, [summary, ...turns.slice(-8).flat()]);
  assert.deepEqual(archive, [summary, ...turns.flat()]);
  const short = archive.slice(-4);
  assert.equal(projectHistory(short), short);

  const sizeable = Array.from({ length: 4 }, (_, index) => [
    userMessage('Question ' + index),
    assistantMessage('long answer '.repeat(510)),
  ]);
  const limited = projectHistory([summary, ...sizeable.flat()], { contextTokens: 8192 });
  assert.deepEqual(limited, [summary, ...sizeable.at(-1)]);

  // The actual overflow path still sees an oversized latest exchange.
  const current = [userMessage('large current exchange '.repeat(6000))];
  assert.deepEqual(projectHistory([summary, ...turns.flat(), ...current]), [summary, ...current]);
});

test('older complete tool exchanges are suppressed only in dialogue and memory scope', () => {
  const plan = (id) => assistantMessage([{ type: 'toolCall', id, name: 'fixture' }]);
  const result = (toolCallId) => ({ role: 'toolResult', toolCallId, content: 'Result' });
  const firstUser = userMessage('First turn');
  const firstAnswer = assistantMessage('Completed result');
  const completed = [firstUser, plan('done'), result('done'), firstAnswer];
  const unresolved = [userMessage('Unresolved turn'), plan('missing')];
  const newest = [userMessage('Current turn'), plan('live'), result('live')];
  const history = [...completed, ...unresolved, ...newest];
  for (const toolsAllow of [[], ['memory_search', 'memory_get']])
    assert.deepEqual(projectHistory(history, { toolsAllow }), [
      firstUser,
      firstAnswer,
      ...unresolved,
      ...newest,
    ]);
  assert.equal(projectHistory(history, { toolsAllow: ['desktop_control'] }), history);
  assert.equal(projectHistory(history, { toolsAllow: undefined }), history);
  assert.deepEqual(history, [...completed, ...unresolved, ...newest]);
});

test('silent Capri maintenance aborts preparation on its own deadline without cancelling the owner', async () => {
  const owner = new AbortController(),
    durations = [];
  let observedSignal, recorded;
  const context = vm.createContext({
    AbortSignal: {
      any: (signals) => AbortSignal.any(signals),
      timeout: (ms) => {
        durations.push(ms);
        return AbortSignal.timeout(25);
      },
    },
    Error,
    Math,
    Number,
    Boolean,
    crypto: { randomUUID },
    process: { env: {}, cwd: () => '/fixture' },
    resolveFollowupAbortSignal: ({ abortSignal }) => abortSignal,
    withSandboxRuntimeStatusInWorker: async (_params, _options, callback) =>
      callback({ sandboxed: false }),
    isIncognitoSessionKey: () => false,
    resolveFollowupAgentRuntimeId: () => 'embedded',
    followupUsesCliRuntime: () => false,
    followupOwnsNativeCompaction: () => false,
    resolveFollowupContextTokens: () => 16384,
    resolveMemoryFlushPlanForRun: () => ({
      plan: { reserveTokensFloor: 4096, softThresholdTokens: 4000, forceFlushTranscriptBytes: 0 },
    }),
    isToolsMemoryFlushPlan: () => false,
    estimatePromptTokensForMemoryFlush: () => 1,
    resolveFreshSessionTotalTokens: () => 16000,
    estimatePromptTokensFromSessionTranscript: async () => undefined,
    resolveProjectedPromptTokens: () => 16000,
    resolveCompactionThreshold: () => 12288,
    TRANSCRIPT_OUTPUT_READ_BUFFER_TOKENS: 8192,
    readSessionLogSnapshot: async () => ({}),
    hasUsableProviderPromptUsage: () => false,
    resolveEffectivePromptTokens: (count) => count,
    asPositiveFiniteNumber: (value) => value,
    logVerbose: () => {},
    shouldRunMemoryFlush: () => true,
    resolveBootstrapWarningSignaturesSeen: () => [],
    memoryFlushPreparationLoader: {
      load: async () => ({
        prepareMemoryFlushAttempt: ({ abortSignal }) => {
          observedSignal = abortSignal;
          return new Promise((_resolve, reject) =>
            abortSignal.addEventListener('abort', () => reject(abortSignal.reason), { once: true }),
          );
        },
      }),
    },
    recordMemoryFlushFailure: async (error, _params, entry) => {
      recorded = error;
      return { outcome: 'failed', sessionEntry: entry };
    },
  });
  const run = new vm.Script(implementation + '\nrunMemoryFlushIfNeeded').runInContext(context);
  // Keep the test alive while Node's unreferenced timeout fires.
  const keepAlive = setInterval(() => {}, 1000);
  try {
    const entry = { sessionId: 'fixture', compactionCount: 2 };
    const result = await run({
      abortSignal: owner.signal,
      sessionKey: 'agent:capri:test',
      sessionEntry: entry,
      followupRun: { run: { agentId: 'capri' } },
    });
    assert.deepEqual(durations, [10000]);
    assert.equal(observedSignal.aborted, true);
    assert.equal(owner.signal.aborted, false);
    assert.equal(result.outcome, 'failed');
    assert.equal(result.sessionEntry, entry);
    assert.match(recorded.message, /10 second limit/);
  } finally {
    clearInterval(keepAlive);
  }
});

// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { InferenceApi } from '../../apps/desktop/inference-api.mjs';
import { syncChatSearch } from '../../apps/desktop/main/memory-sources.mjs';
import { ContextSampler } from '../../apps/desktop/context-usage.mjs';
import { CompanionRpc } from '../../apps/desktop/gateway-rpc.mjs';
import { ChatService } from '../../apps/desktop/chat-service.mjs';
import { ActionBroker } from '../../apps/desktop/action-broker.mjs';
import {
  root,
  runtime,
  initialize,
  headers,
  request,
  launch,
  nodePath,
  resourceRoot,
  settings,
  stopManaged,
} from '../../packages/runtime/src/index.mjs';
import { waitForOwnedService } from '../../packages/runtime/src/host/readiness.mjs';
import { applyDependencySecurityPatches } from '../../packages/runtime/src/providers/dependency-security.mjs';
import { migrateGatewayStorage } from '../../packages/runtime/src/providers/gateway-storage.mjs';
import { applyOpenClawCompatibility } from '../../packages/runtime/src/providers/openclaw-compat.mjs';

// startGateway intentionally rebuilds plugin permissions on each launch. This fixture has
// already initialized a fresh profile and supplied isolated application and broker paths.
// Launch the real host with that exact config, never the owner's desktop endpoint.
async function startFixtureGateway(rt) {
  const options = { verifyOnly: root !== resourceRoot };
  applyDependencySecurityPatches(resourceRoot, options);
  applyOpenClawCompatibility(resourceRoot, options);
  await migrateGatewayStorage(rt);
  const name = rt.logPrefix;
  const expected = await launch(
    name,
    nodePath,
    [path.join(root, 'packages/runtime/bin/gateway-host.mjs'), name],
    rt,
    { lifeline: true },
  );
  const readiness = { name, expected, label: 'API verification gateway' };
  await waitForOwnedService(async () => {
    await request(rt.gatewayUrl + '/startupz', { timeout: 3000 });
    await request(rt.gatewayUrl + '/readyz', { timeout: 3000 });
    return request(rt.gatewayUrl + '/v1/models', { headers: headers(rt), timeout: 3000 });
  }, readiness);
  await waitForOwnedService(
    async () => {
      const status = await request(rt.gatewayUrl + '/tools/invoke', {
        method: 'POST',
        headers: headers(rt),
        timeout: 10000,
        body: JSON.stringify({
          tool: 'session_status',
          args: {},
          sessionKey: rt.sessionKey ?? settings.sessionKey,
        }),
      });
      return status?.ok && status.result?.details?.agentId === settings.agentId;
    },
    { ...readiness, timeout: 180000, label: 'API verification agent' },
  );
}

const parent = path.join(root, '.runtime/api-verification');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'run-'));
const desktopBroker = new ActionBroker({
  root: folder,
  execute: async ({ tool, args }) => {
    assert.equal(tool, 'desktop_control');
    if (args.action === 'run_task') {
      assert.equal(args.goal, 'Open Chrome, enter the requested draft and verify it.');
      return {
        ok: true,
        status: 'completed',
        verified: true,
        steps: 2,
        summary: 'Draft verified.',
      };
    }
    assert.deepEqual(args, { action: 'browser_input', query: 'Google Chrome', text: 'Capri' });
    return { ok: true, typed: true, submitted: false };
  },
});
await desktopBroker.start();
const socket = createServer();
await new Promise((r) => socket.listen(0, '127.0.0.1', r));
const port = socket.address().port;
await new Promise((r) => socket.close(r));
const config = {
  enabled: true,
  baseUrl: 'https://fixture.invalid/v1',
  model: 'fixture-tool-model',
  contextTokens: 32768,
  vision: false,
};
const storage = {
  available: async () => true,
  encrypt: async (s) => Buffer.from(s).reverse(),
  decrypt: async (b) => Buffer.from(b).reverse().toString(),
};
const report = {
  passed: false,
  folder,
  realProviderUsed: false,
  ownerHistoryUsed: false,
  calls: 0,
  toolRoundTrip: false,
};
let socialPhase = 'conversation',
  scopedPhase = null,
  providerRejection = 0;
const options = {
  root: folder,
  storage,
  fetchImpl: async (_, options) => {
    const payload = JSON.parse(options.body);
    report.calls++;
    if (providerRejection) {
      assert.equal((payload.tools ?? []).length, 0);
      return Response.json({ error: { message: 'private-canary' } }, { status: providerRejection });
    }
    if (scopedPhase) {
      const expected = {
        calculator: 'application_control',
        spotify: 'spotify_control',
        desktop: 'desktop_control',
        'desktop-task': 'desktop_control',
      }[scopedPhase];
      const desktop = scopedPhase.startsWith('desktop');
      assert.deepEqual(
        (payload.tools ?? []).map((tool) => tool.function.name).sort(),
        desktop ? [expected, 'settings_control'] : [expected],
      );
      const calculation = scopedPhase === 'calculator';
      const task = scopedPhase === 'desktop-task';
      const toolReply = payload.messages.find((m) => m.role === 'tool');
      if (calculation && toolReply) {
        assert.match(JSON.stringify(toolReply), /32[.]18695387886216/);
        report.scientificToolRoundTrip = true;
      }
      if (desktop && toolReply) {
        assert.match(JSON.stringify(toolReply), task ? /Draft verified/ : /typed/);
        report.desktopToolRoundTrip = true;
        if (task) report.computerTaskRoundTrip = true;
      }
      const choice =
        (calculation || desktop) && !toolReply
          ? {
              index: 0,
              delta: {
                role: 'assistant',
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_calculation',
                    type: 'function',
                    function: {
                      name: expected,
                      arguments: JSON.stringify(
                        desktop
                          ? task
                            ? {
                                action: 'run_task',
                                goal: 'Open Chrome, enter the requested draft and verify it.',
                              }
                            : { action: 'browser_input', query: 'Google Chrome', text: 'Capri' }
                          : {
                              action: 'calculate',
                              app: 'calculator',
                              expression: 'sqrt(1036)',
                              showWindow: false,
                            },
                      ),
                    },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            }
          : { index: 0, delta: { content: 'Scoped fixture ready.' }, finish_reason: 'stop' };
      return new Response(
        'data: ' + JSON.stringify({ id: 'scoped', choices: [choice] }) + '\n\ndata: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    }
    if (socialPhase) {
      const names = (payload.tools ?? []).map((tool) => tool.function.name);
      if (socialPhase === 'dialogue') {
        assert.deepEqual(names, [], 'ordinary chat must reach the provider with zero tools');
        report.dialogueCalls = (report.dialogueCalls ?? 0) + 1;
      } else {
        assert.deepEqual(names.sort(), ['memory_get', 'memory_search']);
        report.socialTools = names;
      }
      return new Response(
        'data: ' +
          JSON.stringify({
            id: 'social-fixture',
            choices: [{ index: 0, delta: { content: 'Hello.' }, finish_reason: 'stop' }],
          }) +
          '\n\ndata: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    }
    assert.ok(
      payload.tools.some((tool) => tool.function.name === 'session_status'),
      'the next task must regain its tool surface',
    );
    const toolReply = payload.messages.some((m) => m.role === 'tool');
    if (toolReply) report.toolRoundTrip = true;
    const choices = toolReply
      ? [
          {
            index: 0,
            delta: { content: 'Ready. The tool result was received.' },
            finish_reason: 'stop',
          },
        ]
      : [
          {
            index: 0,
            delta: {
              role: 'assistant',
              tool_calls: [
                {
                  index: 0,
                  id: 'call_fixture_status',
                  type: 'function',
                  function: { name: 'session_status', arguments: '{}' },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ];
    return new Response(
      'data: ' +
        JSON.stringify({
          id: 'fixture',
          object: 'chat.completion.chunk',
          model: config.model,
          choices,
        }) +
        '\n\ndata: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } },
    );
  },
};
const profiles = new InferenceApi(options);
await profiles.selectProfile(
  await profiles.saveProfile({ settings: config, key: 'sk-fixture-not-a-real-key' }),
);
const api = new InferenceApi(options);
await api.start(0);
const rt = runtime({
  stateDir: path.join(folder, 'state'),
  workspace: path.join(folder, 'workspace'),
  gatewayPort: port,
  logPrefix: 'api-verification-' + path.basename(folder).toLowerCase(),
});
rt.remote = config;
rt.inferenceUrl = api.url;
rt.remoteProxyToken = api.proxyToken;
initialize(rt);
assert.ok(syncChatSearch(rt.configPath, { enabled: true, searchPastChats: true }).active);
const gatewayConfig = JSON.parse(readFileSync(rt.configPath, 'utf8'));
gatewayConfig.plugins.load.paths.push(path.join(root, 'integrations/spotify'));
gatewayConfig.plugins.entries['capri-spotify'] = { enabled: true, config: {} };
gatewayConfig.tools.allow.push('spotify_control');
const appState = path.join(folder, 'applications');
mkdirSync(appState, { recursive: true });
writeFileSync(
  path.join(appState, 'applications.json'),
  JSON.stringify({ schemaVersion: 1, settings: { calculator: true, notepad: false } }),
);
gatewayConfig.plugins.entries['capri-applications'].config.stateDirectory = path.relative(
  root,
  appState,
);
gatewayConfig.plugins.entries['capri-companion-tools'].config.endpointRoot = path.relative(
  root,
  folder,
);
writeFileSync(rt.configPath, JSON.stringify(gatewayConfig, null, 2));
try {
  await startFixtureGateway(rt);
  const transitionSession = 'agent:capri:transition-fixture';
  for (const mode of ['dialogue', 'conversation', 'dialogue']) {
    socialPhase = mode;
    const dialogueCallsBefore = report.dialogueCalls ?? 0;
    const social = await request(rt.gatewayUrl + '/v1/chat/completions', {
      method: 'POST',
      timeout: 120000,
      headers: {
        ...headers(rt),
        'x-capri-tools-once': mode,
        'x-openclaw-session-key': transitionSession,
      },
      body: JSON.stringify({
        model: 'openclaw/capri',
        stream: false,
        messages: [{ role: 'user', content: 'Hello.' }],
      }),
    });
    assert.match(JSON.stringify(social), /Hello/);
    if (mode === 'dialogue') assert.ok(report.dialogueCalls > dialogueCallsBefore);
  }
  socialPhase = false;
  for (const scope of ['calculator', 'spotify', 'desktop', 'desktop-task']) {
    scopedPhase = scope;
    const stream = scope === 'desktop-task';
    const url = rt.gatewayUrl + '/v1/chat/completions';
    const init = {
      method: 'POST',
      headers: {
        ...headers(rt),
        'x-capri-tools-once': scope.startsWith('desktop') ? 'desktop' : scope,
        'x-openclaw-message-channel': 'webchat',
        'x-openclaw-session-key': 'agent:capri:scope-fixture-' + scope,
        ...(stream ? { 'x-capri-tool-progress': '1' } : {}),
      },
      body: JSON.stringify({
        model: 'openclaw/capri',
        stream,
        messages: [
          {
            role: 'user',
            content: scope === 'calculator' ? 'Square root of 1036?' : 'Spotify controls fixture.',
          },
        ],
      }),
    };
    if (!stream) {
      const scoped = await request(url, { ...init, timeout: 120000 });
      assert.match(JSON.stringify(scoped), /Scoped fixture ready/);
      continue;
    }
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(120000) });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const body = await response.text();
    assert.match(body, /Scoped fixture ready/);
    const progress = body
      .split('\n')
      .filter((line) => line.startsWith('data: {'))
      .map((line) => JSON.parse(line.slice(6)).capri)
      .filter(Boolean);
    assert.deepEqual(
      progress.map(({ phase }) => phase),
      ['start', 'result'],
    );
    for (const event of progress) {
      assert.equal(event.type, 'tool');
      assert.equal(event.name, 'desktop_control');
      assert.equal(event.callId, progress[0].callId);
      assert.deepEqual(Object.keys(event).sort(), ['callId', 'name', 'phase', 'type']);
    }
    report.toolProgress = true;
  }
  scopedPhase = null;
  const result = await request(rt.gatewayUrl + '/v1/chat/completions', {
    method: 'POST',
    timeout: 120000,
    headers: { ...headers(rt), 'x-openclaw-session-key': transitionSession },
    body: JSON.stringify({
      model: 'openclaw/capri',
      stream: false,
      messages: [
        {
          role: 'user',
          content: 'Use session_status once, then say Ready. This is an isolated synthetic test.',
        },
      ],
    }),
  });
  assert.equal(report.toolRoundTrip, true);
  socialPhase = 'dialogue';
  const dialogueCallsBefore = report.dialogueCalls;
  const afterAction = await request(rt.gatewayUrl + '/v1/chat/completions', {
    method: 'POST',
    timeout: 30000,
    headers: {
      ...headers(rt),
      'x-capri-tools-once': 'dialogue',
      'x-openclaw-session-key': transitionSession,
    },
    body: JSON.stringify({
      model: 'openclaw/capri',
      stream: false,
      messages: [{ role: 'user', content: 'Hello again.' }],
    }),
  });
  assert.match(JSON.stringify(afterAction), /Hello/);
  assert.ok(report.dialogueCalls > dialogueCallsBefore);
  assert.equal(report.computerTaskRoundTrip, true);
  assert.equal(report.scientificToolRoundTrip, true);
  assert.equal(report.desktopToolRoundTrip, true);
  assert.match(JSON.stringify(result), /Ready/);
  const metadata = new CompanionRpc({
    url: rt.gatewayUrl,
    token: () => readFileSync(rt.tokenPath, 'utf8').trim(),
  });
  try {
    const { session } = await metadata.call('sessions.describe', { key: transitionSession });
    assert.ok(Number.isSafeInteger(session.compactionCount) && session.compactionCount >= 0);
    const sampler = new ContextSampler({
      rpc: metadata,
      sessionKey: transitionSession,
      model: config.model,
      contextTokens: config.contextTokens,
    });
    await sampler.sample();
    const status = sampler.conversationStatus();
    assert.equal(status.summaries, session.compactionCount);
    assert.ok(Number.isFinite(status.percent));
    report.conversationStatus = status;
  } finally {
    metadata.stop();
  }
  providerRejection = 413;
  const stored = new Map();
  const chat = new ChatService({
    gatewayUrl: rt.gatewayUrl,
    agentId: 'capri',
    sessionKey: 'agent:capri:oversize-fixture',
    token: () => readFileSync(rt.tokenPath, 'utf8').trim(),
    persona: () => 'Fixture persona.',
    store: { snapshot: () => [...stored.values()], put: (item) => stored.set(item.id, item) },
    interfaceState: () => ({ modelToolsAvailable: false }),
    externalInference: true,
    watchProviderTurn: (text) => api.watchProviderTurn(text),
  });
  const events = [];
  await chat.send(
    { id: '64069c34-e112-4272-a675-1cebc8d556bc', text: 'Explain why the sky is blue.' },
    (event) => events.push(event),
  );
  assert.equal(api.diagnostics().lastFailure.providerStatus, 413);
  assert.match(events.at(-1).message, /HTTP 413.*request is too large/u);
  assert.doesNotMatch(JSON.stringify(events), /private-canary/u);
  report.providerSizeError = true;
  // A gateway with a disabled inline key can reject the next turn locally,
  // without a second upstream request. Never recycle the last provider status.
  providerRejection = 402;
  for (const [id, expected] of [
    ['9632f042-510c-4c80-a5c5-c683dbc29bc3', /HTTP 402.*balance/u],
    ['702a3933-c2a8-4599-a4ba-afb1ce7fe349', /paused.*key and balance.*min\./u],
  ]) {
    await chat.send({ id, text: 'Explain why the sky is blue.' }, (event) => events.push(event));
    assert.equal(events.at(-1).type, 'turn.failed');
    assert.match(events.at(-1).message, expected);
  }
  assert.doesNotMatch(JSON.stringify(events), /private-canary|sk-fixture/u);
  report.providerBillingCooldown = true;
  report.passed = true;
} finally {
  await stopManaged(rt.logPrefix);
  api.close();
  desktopBroker.close();
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify(report));

// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync, crc32 } from 'node:zlib';
import { runInNewContext } from 'node:vm';
import { root } from '../packages/runtime/src/host/paths.mjs';
import { createDiagnosticReport, validateReport } from '../apps/desktop/diagnostics/report.mjs';
import catalog from '../apps/shared/report-categories.json' with { type: 'json' };
import { SKILL_SETTINGS } from '../packages/skills/src/settings-catalog.mjs';
import { redactor } from '../apps/desktop/diagnostics/redact.mjs';
import { diagnosticState, rendererDiagnosticLocation } from '../apps/desktop/diagnostics/state.mjs';
import { diagnosticZip } from '../apps/desktop/diagnostics/archive.mjs';
import { VoiceService } from '../apps/desktop/voice-service.mjs';
import { runtimePython } from '../apps/desktop/python-venv.mjs';
import { registerCompanionIpc } from '../apps/desktop/main/companion-ipc.mjs';
import { createIpcHandler } from '../apps/desktop/main/ipc.mjs';
import { SETTINGS_CHANNELS } from '../apps/desktop/main/settings-channels.mjs';
import { readFileSync } from 'node:fs';
import { ACTIVE_AVATAR_CATALOG } from '../apps/desktop/avatar-catalog.mjs';
import { probeResourceUsage } from '../apps/desktop/diagnostics/resources.mjs';
import { ChessDiagnostics } from '../apps/desktop/chess/diagnostics.mjs';
import {
  privateLog,
  privateLogRecord,
  writeModelSelectionLog,
} from '../packages/runtime/src/privacy-log.mjs';

const parent = path.join(root, '.runtime/diagnostic-unit');
test('renderer diagnostics retain a local module and line without retaining user paths', () => {
  const location = rendererDiagnosticLocation('capri://desktop/app.js', 250);
  assert.deepEqual(diagnosticState(location), { rendererModule: 'app.js', rendererLine: 250 });
  assert.deepEqual(rendererDiagnosticLocation('file:///private/app.js', 62), {});
  assert.deepEqual(rendererDiagnosticLocation('capri://desktop/app.js?private', 62), {});
  assert.deepEqual(rendererDiagnosticLocation('capri://desktop/app.js', -1), {
    rendererModule: 'app.js',
  });
});
test('screen startup diagnostics preserve only the known stage and error class', () => {
  const message = 'Capri screen startup failed: {"stage":"capture","name":"AbortError"}';
  assert.deepEqual(diagnosticState({ message }).message, {
    event: 'screen-startup-failed',
    stage: 'capture',
    name: 'AbortError',
  });
  assert.equal(
    diagnosticState({ message: message + ' private window name' }).message,
    '[PRIVATE TEXT OMITTED]',
  );
});
mkdirSync(parent, { recursive: true });
const fixture = () => mkdtempSync(path.join(parent, 'case-'));
const put = (base, name, data) => {
  const file = path.join(base, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof data === 'object' ? JSON.stringify(data) : data);
};
const unpack = (buffer) => {
  const files = new Map();
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    assert.equal(buffer.readUInt16LE(offset + 8), 8);
    const size = buffer.readUInt32LE(offset + 18),
      length = buffer.readUInt16LE(offset + 26),
      extra = buffer.readUInt16LE(offset + 28);
    const name = buffer.subarray(offset + 30, offset + 30 + length).toString('utf8'),
      start = offset + 30 + length + extra;
    const data = inflateRawSync(buffer.subarray(start, start + size));
    assert.equal(data.length, buffer.readUInt32LE(offset + 22));
    assert.equal(crc32(data), buffer.readUInt32LE(offset + 14));
    assert.ok(!files.has(name));
    files.set(name, data.toString('utf8'));
    offset = start + size;
  }
  assert.equal(buffer.readUInt32LE(offset), 0x02014b50);
  assert.equal(buffer.readUInt16LE(buffer.length - 12), files.size);
  return files;
};

test('bounded diagnostic logs preserve the latest reply failure after more than 500 events', () => {
  const lines = Array.from({ length: 610 }, (_, i) =>
    JSON.stringify({
      schemaVersion: 1,
      event: 'response-timing',
      source: 'desktop',
      traceId: '11111111-1111-4111-8111-111111111111',
      stage: i === 609 ? 'failed' : 'received',
      elapsedMs: i,
      time: new Date(1794333000000 + i).toISOString(),
      prompt: 'PRIVATE-LOG-CANARY',
    }),
  );
  const output = privateLog(lines.join('\n'));
  const records = output.split('\n').map((line) => JSON.parse(line));
  assert.equal(records.length, 500);
  assert.equal(records[0].elapsedMs, 110);
  assert.equal(records.at(-1).stage, 'failed');
  assert.equal(records.at(-1).elapsedMs, 609);
  assert.equal(output.includes('PRIVATE-LOG-CANARY'), false);
});

test('Chess diagnostics keep technical events in the report and strip board and browser data', async () => {
  const base = fixture();
  const file = path.join(base, 'logs/chess.jsonl');
  const log = new ChessDiagnostics(file);
  const canary = 'PRIVATE-CHESS-DATA-255';
  const trace = log.start('watch', { source: 'display', fen: canary });
  trace('access', {
    provider: 'chess-com',
    localized: true,
    reason: 'route_rejected',
    url: canary,
  });
  trace('result', { searchMs: 275, depth: 21, move: canary, screenshot: canary });
  await log.flush();
  const disk = readFileSync(file, 'utf8');
  assert.ok(!disk.includes(canary));
  const rotated = 'logs/chess.jsonl.1';
  put(
    base,
    rotated,
    JSON.stringify({
      ...JSON.parse(disk.trim().split('\n').at(-1)),
      message: canary,
      path: canary,
      reason: canary,
    }) + '\n',
  );
  for (const name of ['logs/chess.jsonl', rotated]) utimesSync(path.join(base, name), 1, 1);
  for (let i = 0; i < 25; i++) put(base, `logs/noise-${i}.log`, 'started');
  const options = {
    root: base,
    hardware: async () => ({}),
    pythonProbe: async () => ({}),
    installerDirectory: null,
  };
  const report = unpack(
    (await createDiagnosticReport({ ...options, input: { includeLogs: true } })).bytes,
  );
  const rows = report
    .get('logs/chess.jsonl')
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(rows[1].reason, 'route_rejected');
  assert.equal(rows[1].localized, true);
  assert.equal(rows[2].searchMs, 275);
  assert.equal(rows[2].traceId, rows[0].traceId);
  assert.equal(JSON.parse(report.get(rotated)).depth, 21);
  assert.ok(![...report.values()].join('\n').includes(canary));
  const withoutLogs = unpack(
    (await createDiagnosticReport({ ...options, input: { includeLogs: false } })).bytes,
  );
  assert.equal(withoutLogs.has('logs/chess.jsonl'), false);
});

test('diagnostic ZIP keeps the active model ID and reply flag without keys, prompts or private paths', async () => {
  const base = fixture();
  const model = 'nvidia/nemotron-3.5-super-vl:free';
  const secret = 'bare-credential-canary-123456789';
  const privateText = 'PRIVATE_CONVERSATION_CANARY_8492';
  put(base, 'data/openclaw/gateway-token', secret);
  put(
    base,
    'logs/llama-chat.stderr.log',
    JSON.stringify({ event: 'exited', exitCode: 1, text: privateText }) + '\n' + privateText,
  );
  const traceId = 'fc28b5a7-2972-4af5-aad7-ea07d39f624c';
  put(
    base,
    'logs/response-provider.jsonl',
    JSON.stringify({
      event: 'response-timing',
      source: 'provider',
      stage: 'provider_finished',
      traceId,
      promptTokens: 128,
      loadMs: 3,
      promptEvalMs: 17,
      modelId: model,
      prompt: privateText,
      apiKey: secret,
    }),
  );
  assert.equal(writeModelSelectionLog(path.join(base, 'logs'), model), true);
  put(
    base,
    'logs/desktop.stdout.log',
    JSON.stringify(
      privateLogRecord(
        JSON.stringify({
          schemaVersion: 1,
          event: 'model-selected',
          modelId: model,
          prompt: privateText,
          token: secret,
        }),
        { service: 'desktop', stream: 'stdout' },
      ),
    ),
  );
  const report = await createDiagnosticReport({
    root: base,
    snapshot: {
      inference: { provider: 'external-api', model, contextTokens: 32768 },
      voice: {
        ready: true,
        language: 'en',
        lastFailure: {
          phase: 'synthesis',
          code: 'CAPRI_VOICE_LANGUAGE_MISMATCH',
          message: privateText,
        },
      },
      voiceCatalog: {
        phase: 'error',
        modelId: 'qwen3-tts-0.6b-base',
        lastFailure: { stage: 'dependencies', code: 'CAPRI_VOICE_PYTHON_VERSION', exitCode: 1 },
      },
      response: {
        lastFailure: {
          phase: 'model',
          code: 'CAPRI_GATEWAY_REPORTED_ERROR',
          receivedText: false,
          elapsedMs: 20305,
        },
      },
      inferenceTransport: {
        activeRequests: 0,
        lastFailure: {
          stage: 'connect',
          code: 'CAPRI_API_NETWORK_ERROR',
          networkCode: 'UND_ERR_CONNECT_TIMEOUT',
          httpStatus: 502,
          streaming: true,
          elapsedMs: 20305,
        },
      },
      spotifyPlanning: {
        lastFailure: {
          phase: 'spotify-planning',
          code: 'CAPRI_SPOTIFY_PLAN_HTTP_ERROR',
          httpStatus: 400,
          receivedText: false,
          message: privateText,
        },
      },
      musicListening: {
        phase: 'listening',
        enabled: true,
        hearingMusic: true,
        musicScore: 0.92,
        speechScore: 0.03,
        tempo: 124,
        tempoConfidence: 0.8,
        settings: { enabled: true, notes: true, motion: true, autoBpm: true },
        transcript: privateText,
      },
      prompt: privateText,
      messages: [{ content: privateText }],
      apiKey: secret,
      filePath: 'C:\\Users\\Alice\\private-document.txt',
    },
    input: { category: 'model', description: 'Synthetic failure ' + secret },
    hardware: async () => ({}),
    pythonProbe: async () => ({}),
    installerDirectory: null,
  });
  const files = unpack(report.bytes);
  const runnerLog = [...files].find(([name]) => name.endsWith('llama-chat.stderr.log'))?.[1];
  assert.match(runnerLog, /"event":"exited","exitCode":1/);
  const session = JSON.parse(files.get('session.json'));
  assert.equal(session.inference.model, model);
  assert.equal(session.voice.lastFailure.code, 'CAPRI_VOICE_LANGUAGE_MISMATCH');
  assert.ok(!JSON.stringify(session.voice).includes(privateText));
  assert.match(files.get('REPORT.md'), /skipped text in an unsupported script before synthesis/);
  assert.equal(session.voiceCatalog.lastFailure.stage, 'dependencies');
  assert.equal(session.voiceCatalog.lastFailure.code, 'CAPRI_VOICE_PYTHON_VERSION');
  assert.equal(session.voiceCatalog.lastFailure.exitCode, 1);
  assert.equal(session.response.lastFailure.receivedText, false);
  assert.equal(session.response.lastFailure.code, 'CAPRI_GATEWAY_REPORTED_ERROR');
  assert.equal(session.spotifyPlanning.lastFailure.phase, 'spotify-planning');
  assert.equal(session.spotifyPlanning.lastFailure.code, 'CAPRI_SPOTIFY_PLAN_HTTP_ERROR');
  assert.equal(session.spotifyPlanning.lastFailure.httpStatus, 400);
  assert(!JSON.stringify(session.spotifyPlanning).includes(privateText));
  assert.equal(session.musicListening.phase, 'listening');
  assert.equal(session.musicListening.tempo, 124);
  assert.equal(session.musicListening.tempoConfidence, 0.8);
  assert.equal(session.musicListening.transcript, '[REDACTED]');
  assert.deepEqual(session.inferenceTransport.lastFailure, {
    stage: 'connect',
    code: 'CAPRI_API_NETWORK_ERROR',
    networkCode: 'UND_ERR_CONNECT_TIMEOUT',
    httpStatus: 502,
    streaming: true,
    elapsedMs: 20305,
  });
  assert.match(files.get('REPORT.md'), /Model ID: nvidia\/nemotron-3\.5-super-vl:free/);
  const modelLog = [...files].find(([name]) => name.endsWith('desktop-model.jsonl'))?.[1];
  assert.ok(modelLog, 'The dedicated model metadata log is included');
  assert.equal(JSON.parse(modelLog).modelId, model);
  const timingLog = [...files].find(([name]) => name.endsWith('response-provider.jsonl'))?.[1];
  assert.ok(timingLog, 'Response timing metadata survives diagnostic ZIP export');
  assert.deepEqual(JSON.parse(timingLog), {
    schemaVersion: 1,
    event: 'response-timing',
    source: 'provider',
    stage: 'provider_finished',
    traceId,
    modelId: model,
    promptTokens: 128,
    loadMs: 3,
    promptEvalMs: 17,
  });
  const all = [...files.values()].join('\n');
  for (const value of [secret, privateText, 'Alice', 'private-document.txt'])
    assert.ok(!all.includes(value), value);
});

test('high system RAM and partial model offload are separate diagnostic evidence, not an attributed Capri leak', async () => {
  const report = await createDiagnosticReport({
    root: fixture(),
    input: { category: 'model', includeLogs: false },
    hardware: async () => ({ ramBytes: 16 * 2 ** 30, availableRamBytes: 0.1 * 2 ** 30 }),
    pythonProbe: async () => ({}),
    installerDirectory: null,
    resourceProbe: () =>
      probeResourceUsage({
        model: 'local-model',
        readModels: async () => ({
          models: [
            {
              name: 'local-model',
              size: 8 * 2 ** 30,
              size_vram: 6 * 2 ** 30,
              context_length: 32768,
            },
          ],
        }),
        readProcess: async () => ({ ramBytes: 2 * 2 ** 30, vramBytes: 6 * 2 ** 30 }),
      }),
  });
  const files = unpack(report.bytes),
    resources = JSON.parse(files.get('resources.json'));
  assert.equal(resources.localModels.models[0].offload, 'partial');
  assert.equal(resources.capriProcesses.workingSetBytes, 2 * 2 ** 30);
  assert.match(files.get('REPORT.md'), /partial GPU offload/);
  assert.match(files.get('REPORT.md'), /does not attribute all memory use to Capri/);
});

test('reports redact credentials, structured dialogue and personal paths without corrupting JSON', () => {
  const clean = redactor({
    root: 'C:\\Users\\Alice\\Capri',
    home: 'C:\\Users\\Alice',
    secrets: ['private-bare-token-12345'],
  });
  const source =
    'C:\\Users\\Alice\\Capri\\logs\\voice.log\nAuthorization: Basic auth-header-canary\nCookie: session=cookie-value-canary\npassword="a secret with spaces"\nhttps://name:credential@example.org/model?token=QUERY\nprivate-bare-token-12345';
  const text = clean.text(source);
  assert.equal(
    clean.text('speech_start_token = self.hp.start * torch.ones_like(text_tokens)'),
    'speech_start_token = self.hp.start * torch.ones_like(text_tokens)',
  );
  for (const secret of [
    'Alice',
    'auth-header-canary',
    'cookie-value-canary',
    'a secret with spaces',
    'credential',
    'QUERY',
    'private-bare',
  ])
    assert.ok(!text.includes(secret), secret);
  const json = JSON.parse(
    clean.log(
      JSON.stringify({
        error: 'Authorization: Bearer abcdefg',
        prompt: 'dialogue canary',
        details: { token: 'opaque secret' },
      }),
    ),
  );
  assert.equal(json.event, 'failure');
  assert.equal(json.prompt, undefined);
  assert.equal(json.details, undefined);
});

test('exported computer-task traces preserve safe stop reasons across both privacy passes', async () => {
  const privateText = 'PRIVATE_DISCORD_MESSAGE_AND_DESTINATION';
  const report = await createDiagnosticReport({
    root: fixture(),
    input: { category: 'other', includeLogs: false },
    snapshot: {
      computerTask: {
        phase: 'stopped',
        steps: 1,
        lastFailure: null,
        lastOutcome: { status: 'needs_user', reason: 'discord_control_unresolved', steps: 1 },
        actions: [
          { action: 'launch', outcome: 'applied' },
          { action: 'enter_text', outcome: 'discord_structured_step_required' },
          { action: 'launch', outcome: 'checkpoint_verified' },
          { action: 'finish', outcome: 'plan_rejected', code: 'COMPUTER_PLAN_PROOF_MISSING' },
          { action: 'click', outcome: 'pointer_without_progress_not_replayed' },
          { action: 'observe', outcome: 'plan_unclosed' },
        ],
        timing: { visionCalls: 2, frameHits: 1, visionMs: 234, planningMs: 567 },
        text: privateText,
        goal: privateText,
        channel: privateText,
        draft: privateText,
        discordPaneId: 'ab'.repeat(32),
      },
    },
    hardware: async () => ({}),
    pythonProbe: async () => ({}),
    installerDirectory: null,
  });
  const files = unpack(report.bytes);
  const task = JSON.parse(files.get('session.json')).computerTask;
  assert.equal(task.lastFailure, null);
  assert.equal(task.actions[2].outcome, 'checkpoint_verified');
  assert.equal(task.actions[3].outcome, 'plan_rejected');
  assert.equal(task.actions[3].code, 'COMPUTER_PLAN_PROOF_MISSING');
  assert.equal(task.actions[4].outcome, 'pointer_without_progress_not_replayed');
  assert.equal(task.actions[5].outcome, 'plan_unclosed');
  assert.equal(task.timing.visionMs, 234);
  assert.equal(task.lastOutcome.reason, 'discord_control_unresolved');
  assert.equal(task.lastOutcome.status, 'needs_user');
  assert.equal(task.actions[1].outcome, 'discord_structured_step_required');
  assert.match(
    files.get('REPORT.md'),
    /computer task ended with needs_user after 1 input steps; discord_control_unresolved/,
  );
  const all = [...files.values()].join('\n');
  assert(!all.includes(privateText));
  assert(!all.includes('ab'.repeat(32)));
});

test('a useful report survives missing voice components and includes bounded redacted logs', async () => {
  const base = fixture();
  put(base, 'package.json', { version: '0.3.0' });
  put(base, 'config/release.json', { tag: 'v0.3.0-preview.22' });
  put(base, 'config/companion-voice.json', {
    engine: 'chatterbox-turbo',
    enabled: true,
    profileDir: 'data/voice',
  });
  put(base, 'config/voice-training.json', { modelDir: 'data/speech/base' });
  put(base, 'config/voice-upstream.json', { model: { files: ['missing.safetensors'] } });
  put(base, 'data/speech/companion-voice-token', 'voice-secret-canary-12345');
  put(base, 'data/desktop/transcript.json', { messages: 'history canary' });
  put(base, 'logs/conversation-history.txt', 'history canary');
  put(
    base,
    'logs/companion-voice.stderr.log',
    'x'.repeat(300000) +
      '\nModuleNotFoundError: missing_voice_module\n' +
      base +
      '\nvoice-secret-canary-12345',
  );
  put(
    base,
    'logs/gateway-startup.jsonl',
    [
      { event: 'gateway-startup', stage: 'gateway-child-start' },
      {
        event: 'gateway-startup',
        stage: 'gateway-child-output',
        code: 'SQLITE_CORRUPT',
        message: 'private_token',
      },
      { event: 'gateway-startup', stage: 'gateway-child-exit', exitCode: 1, requestedStop: false },
    ]
      .map((record) => JSON.stringify(record))
      .join('\n'),
  );
  const report = await createDiagnosticReport({
    root: base,
    input: {
      category: 'voice',
      description: 'Не работает голос',
      steps: 'Install, enable voice, send a message',
    },
    snapshot: {
      voice: { enabled: true, ready: false, lastFailure: { phase: 'synthesize' } },
      backend: { phase: 'offline', code: 'CAPRI_SERVICE_STARTUP_TIMEOUT' },
      startup: { stages: [{ id: 'core', state: 'running' }] },
      response: {
        lastFailure: {
          phase: 'model-loading',
          elapsedMs: 30000,
          errorName: 'TimeoutError',
          replyStage: 'headers',
          replyDeadlineKind: 'first-text',
          replyDeadlineMs: 30000,
          gatewayToolScope: 'conversation',
          gatewayReasoningEffort: 'high',
        },
      },
      recognition: {
        performance: {
          lastFailure: {
            code: 'ASR_START_NATIVE_CRASH',
            startupStage: 'ASR_START_MODEL',
          },
        },
      },
      messages: 'history canary',
      lastVoiceFailure: {
        startupStage: 'voice-imports',
        code: 'CAPRI_VOICE_NATIVE_LIBRARY',
        workerErrorClass: 'ImportError',
        message: 'Authorization: Bearer private_token',
      },
      windowGraphics: {
        graphicsMode: 'software',
        lastGpuExit: { processReason: 'oom', exitCode: 17 },
        lastFallback: {
          graphicsMode: 'compatible',
          gpuProcessFailures: 3,
          lastGpuExit: { processReason: 'launch-failed', exitCode: 19 },
        },
      },
      callAudio: { setup: { phase: 'error', lastFailure: 'skill-disabled' } },
    },
    hardware: async () => ({
      cpu: 'Fixture CPU',
      ramBytes: 8 * 1024 ** 3,
      gpus: [{ name: 'Fixture GPU', vramMiB: 4096 }],
    }),
    pythonProbe: async () => ({
      available: true,
      cuda: { available: false },
      errors: ['Fixture DLL failure'],
    }),
    installerDirectory: null,
  });
  const files = unpack(report.bytes),
    all = [...files.values()].join('\n');
  for (const value of ['history canary', 'voice-secret-canary', base, 'private_token'])
    assert.ok(!all.includes(value), value);
  assert.match(files.get('REPORT.md'), /Не работает голос/);
  assert.match(files.get('REPORT.md'), /CUDA unavailable/);
  assert.match(files.get('REPORT.md'), /Local voice also supports CPU inference/);
  assert.match(files.get('REPORT.md'), /missing Python module/);
  assert.match(files.get('REPORT.md'), /last reply failed during model-loading after 30000 ms/);
  assert.match(files.get('REPORT.md'), /stage: headers.*Deadline: first-text \(30000 ms\)/);
  assert.match(files.get('REPORT.md'), /voice-imports \(CAPRI_VOICE_NATIVE_LIBRARY\)/);
  assert.match(files.get('REPORT.md'), /GPU process stopped \(oom, exit code 17\)/);
  assert.match(
    files.get('REPORT.md'),
    /GPU process in the previous graphics mode stopped \(launch-failed, exit code 19\)/,
  );
  assert.equal(
    JSON.parse(files.get('session.json')).windowGraphics.lastFallback.graphicsMode,
    'compatible',
  );
  assert.match(
    files.get('REPORT.md'),
    /OpenClaw exited unexpectedly \(exit code 1\).*SQLITE_CORRUPT/,
  );
  const session = JSON.parse(files.get('session.json'));
  assert.equal(session.backend.phase, 'offline');
  assert.deepEqual(session.startup.stages, [{ id: 'core', state: 'running' }]);
  assert.equal(session.voice.lastFailure.phase, 'synthesize');
  assert.equal(session.response.lastFailure.gatewayToolScope, 'conversation');
  assert.equal(session.response.lastFailure.gatewayReasoningEffort, 'high');
  assert.equal(session.callAudio.setup.lastFailure, 'skill-disabled');
  assert.deepEqual(session.recognition.performance.lastFailure, {
    code: 'ASR_START_NATIVE_CRASH',
    startupStage: 'ASR_START_MODEL',
  });
  assert.match(files.get('system.json'), /Fixture GPU/);
  assert.equal(JSON.parse(files.get('avatar.json')).files[0].exists, false);
  assert.match(files.get('REPORT.md'), /Missing avatar component/);
  const manifest = JSON.parse(files.get('manifest.json'));
  assert.equal(manifest.inventory.length, 2);
  const voiceLog = manifest.inventory.find((item) =>
    item.file.endsWith('companion-voice.stderr.log'),
  );
  assert.equal(voiceLog.truncated, true);
  assert.equal(voiceLog.capturedBytes, 256 * 1024);
  for (const [name, content] of files)
    if (name.endsWith('.json')) assert.doesNotThrow(() => JSON.parse(content), name);
});

test('voice diagnostics retain a loopback connection error without the underlying address', async () => {
  const report = await createDiagnosticReport({
    root: fixture(),
    input: { category: 'voice', includeLogs: false },
    snapshot: { voice: { language: 'en', enabled: true, ready: false } },
    hardware: async () => ({}),
    pythonProbe: async () => ({}),
    health: async () => {
      throw new TypeError('fetch failed', {
        cause: Object.assign(new Error('private-loopback-origin'), { code: 'ECONNREFUSED' }),
      });
    },
    installerDirectory: null,
  });
  const files = unpack(report.bytes);
  const { health } = JSON.parse(files.get('voice.json'));
  assert.equal(health.available, false);
  assert.equal(health.code, 'ECONNREFUSED');
  assert.doesNotMatch([...files.values()].join('\n'), /private-loopback-origin/);
});

test('avatar diagnostics identify missing frames without including images or accepting paths outside the pack', async () => {
  const base = fixture();
  put(base, ACTIVE_AVATAR_CATALOG, {
    schemaVersion: 2,
    canvas: { width: 1254, height: 1254 },
    defaultSprite: 'neutral',
    sprites: [{ file: 'capri-neutral.png' }, { file: '../../private.txt' }],
  });
  put(base, 'private.txt', 'private avatar canary');
  const report = await createDiagnosticReport({
    root: base,
    input: { category: 'interface', includeLogs: false },
    snapshot: { artwork: { mode: 'fallback' } },
    hardware: async () => ({}),
    pythonProbe: async () => ({}),
    installerDirectory: null,
  });
  const files = unpack(report.bytes);
  const artwork = JSON.parse(files.get('avatar.json'));
  assert.equal(artwork.runtime.mode, 'fallback');
  assert.equal(artwork.files.length, 2);
  assert.equal(artwork.files[0].exists, true);
  assert.equal(artwork.files[1].exists, false);
  assert.match(files.get('REPORT.md'), /procedural fallback/);
  assert.match(files.get('REPORT.md'), /capri-neutral\.png/);
  assert.ok(![...files.keys()].some((name) => name.endsWith('.png')));
  assert.ok(![...files.values()].join('').includes('private avatar canary'));
});

test('avatar diagnostics inspect only the active pack and retain compact teleport evidence', async () => {
  const base = fixture();
  const manifest = 'Characters/Capri/revisions/1.0.0/' + ACTIVE_AVATAR_CATALOG;
  const sprite = path.posix.join(path.posix.dirname(manifest), 'neutral.png');
  const failure = { code: 'CAPRI_TELEPORT_BOUNDS', timeout: false, crossing: true };
  const report = async (artwork) =>
    unpack(
      (
        await createDiagnosticReport({
          root: base,
          input: { category: 'interface', includeLogs: false },
          snapshot: { artwork, initiative: { roaming: { lastFailure: failure } } },
          hardware: async () => ({}),
          pythonProbe: async () => ({}),
          installerDirectory: null,
        })
      ).bytes,
    );
  const active = { mode: 'character', characterId: 'capri', packRevision: '1.0.0', frames: 38 };
  put(base, manifest, { schemaVersion: 2, sprites: [{ file: 'neutral.png' }] });
  put(base, sprite, 'never attach sprite contents');
  const files = await report(active);
  const avatar = JSON.parse(files.get('avatar.json'));
  assert.equal(avatar.expectedManifest, manifest);
  assert.deepEqual(
    avatar.files.map(({ file, exists }) => [file, exists]),
    [
      [manifest, true],
      [sprite, true],
    ],
  );
  assert.deepEqual(JSON.parse(files.get('session.json')).initiative.roaming.lastFailure, failure);
  assert.doesNotMatch(files.get('REPORT.md'), /Missing avatar component/);
  assert.ok(![...files.values()].join('').includes('never attach sprite contents'));
  // A stale legacy catalog must not mask a missing asset in a newer revision.
  put(base, ACTIVE_AVATAR_CATALOG, { schemaVersion: 2 });
  const missing = await report({ ...active, packRevision: '1.0.1' });
  assert.match(
    missing.get('REPORT.md'),
    /Missing avatar component: Characters\/Capri\/revisions\/1\.0\.1/,
  );
  for (const other of [
    { mode: 'neutral' },
    { ...active, characterId: 'johnny' },
    { ...active, packRevision: '../../' },
  ]) {
    const result = await report(other);
    assert.deepEqual(JSON.parse(result.get('avatar.json')).files, []);
    assert.doesNotMatch(result.get('REPORT.md'), /Missing avatar component/);
  }
});

test('logs are optional and a linked log directory cannot read another folder', async () => {
  const base = fixture(),
    outside = fixture();
  put(outside, 'private.log', 'outside canary');
  symlinkSync(outside, path.join(base, 'logs'), process.platform === 'win32' ? 'junction' : 'dir');
  const options = {
    root: base,
    hardware: async () => ({}),
    pythonProbe: async () => ({}),
    installerDirectory: null,
  };
  for (const includeLogs of [true, false]) {
    const result = await createDiagnosticReport({
      ...options,
      input: { description: 'Fixture', includeLogs },
    });
    const files = unpack(result.bytes);
    assert.equal(
      [...files.keys()].some((name) => name.startsWith('logs/')),
      false,
    );
    assert.ok(![...files.values()].join('').includes('outside canary'));
  }
});

test('custom voice profile names, reference paths and health prose never enter diagnostic exports', async () => {
  const base = fixture(),
    privateName = 'PERSONAL_VOICE_CANARY';
  const profileDir = 'data/voices/' + privateName;
  put(base, 'config/companion-voice.json', {
    enabled: true,
    engine: 'chatterbox-turbo',
    profileDir,
  });
  put(base, profileDir + '/voice-profile.json', {
    id: privateName,
    engine: 'chatterbox-turbo',
    language: 'en',
    references: { neutral: { file: privateName + '.wav' } },
  });
  put(base, '.runtime/installer/state.json', {
    status: 'ready',
    failure: { unknownFutureField: privateName },
  });
  const report = await createDiagnosticReport({
    root: base,
    input: { category: 'voice', includeLogs: false },
    hardware: async () => ({}),
    pythonProbe: async () => ({}),
    installerDirectory: null,
    health: async () => ({ ready: true, profile: privateName, message: privateName }),
  });
  const files = unpack(report.bytes);
  assert.equal([...files.values()].join('\n').includes(privateName), false);
  const voice = JSON.parse(files.get('voice.json'));
  assert.equal(voice.config.engine, 'chatterbox-turbo');
  assert.equal(voice.profile.language, 'en');
  assert.equal(voice.health.ready, true);
  assert.match(files.get('REPORT.md'), /Missing voice component/);
});

test('voice reports do not attribute Chatterbox files to other engines or text-only mode', async (t) => {
  for (const [engine, voice, health, selection] of [
    ['breeze-tts', { language: 'en', source: 'local' }, { activeEngine: 'breeze-tts' }],
    ['espeak-ng', { language: 'fr', source: 'local' }, { activeEngine: 'espeak-ng' }],
    ['external-api', { language: 'en', source: 'api' }, { activeEngine: 'turbo' }],
    ['off', { language: 'off', source: 'local' }, { activeEngine: 'turbo' }],
    [
      'breeze-tts',
      { configuredLanguage: 'en', language: 'off', source: 'local' },
      { activeEngine: 'turbo' },
      'breeze-tts-2-q4-k',
    ],
    [
      'qwen3-tts',
      { configuredLanguage: 'en', language: 'off', source: 'local' },
      { ready: false },
      'qwen3-tts-0.6b-base',
    ],
  ]) {
    await t.test(selection ?? engine, async () => {
      const base = fixture();
      put(base, 'config/companion-voice.json', {
        engine: 'chatterbox-turbo',
        profileDir: 'data/voice',
      });
      put(base, 'config/voice-training.json', { modelDir: 'data/speech/base' });
      put(base, 'config/voice-upstream.json', { model: { files: ['missing.safetensors'] } });
      if (selection)
        put(base, 'data/speech/voice-selections.json', {
          schemaVersion: 1,
          languages: { en: selection },
        });
      const pythonProbes = [];
      const report = await createDiagnosticReport({
        root: base,
        input: { category: 'voice', includeLogs: false },
        snapshot: { voice },
        hardware: async () => ({}),
        pythonProbe: async (_root, options) => {
          pythonProbes.push(options);
          return { available: false, code: 'ENOENT' };
        },
        installerDirectory: null,
        health: async () => ({ ready: true, ...health }),
      });
      const files = unpack(report.bytes);
      const diagnostics = JSON.parse(files.get('voice.json'));
      assert.equal(diagnostics.config.engine, engine);
      assert.deepEqual(diagnostics.files, []);
      assert.doesNotMatch(files.get('REPORT.md'), /Missing voice component|Chatterbox Turbo/);
      if (engine === 'qwen3-tts') {
        assert.equal(pythonProbes.length, 1);
        assert.equal(pythonProbes[0].runtime.python, runtimePython(base, 'qwen-tts-venv'));
        assert.equal(pythonProbes[0].checkChatterbox, false);
        assert.match(files.get('REPORT.md'), /Qwen3-TTS Python runtime could not be verified/);
      } else {
        assert.deepEqual(pythonProbes, []);
      }
      if (engine === 'espeak-ng') assert.equal(typeof diagnostics.systemVoice.available, 'boolean');
      if (selection && engine === 'breeze-tts') {
        assert.deepEqual(diagnostics.breeze, { runtimeInstalled: false, profileValid: false });
        assert.match(files.get('REPORT.md'), /Breeze TTS voice profile is missing or invalid/);
        assert.doesNotMatch(files.get('REPORT.md'), /text-only speech/);
      }
    });
  }
});

test('a Johnny Russian voice report probes Qwen even when the worker never starts', async () => {
  const base = fixture();
  put(base, 'config/companion-voice.json', {
    engine: 'chatterbox-turbo',
    profileDir: 'data/voice',
  });
  put(base, 'config/multilingual-runtime.json', {
    tts: {
      directory: 'data/speech/chatterbox-multilingual-v3',
      files: [{ file: 't3_mtl23ls_v3.safetensors', bytes: 20 }],
    },
  });
  const probes = [];
  const options = {
    root: base,
    input: { category: 'voice', includeLogs: false },
    snapshot: { voice: { characterId: 'johnny', configuredLanguage: 'ru', source: 'local' } },
    hardware: async () => ({}),
    pythonProbe: async (_root, settings) => {
      probes.push(settings);
      return { available: true };
    },
    installerDirectory: null,
  };
  const offline = unpack(
    (
      await createDiagnosticReport({
        ...options,
        health: async () => {
          throw Object.assign(new Error('offline'), { code: 'ECONNREFUSED' });
        },
      })
    ).bytes,
  );
  const diagnostics = JSON.parse(offline.get('voice.json'));
  assert.equal(diagnostics.config.engine, 'qwen3-tts-ru-lora');
  assert.deepEqual(diagnostics.files, []);
  assert.doesNotMatch(offline.get('REPORT.md'), /Missing voice component|Chatterbox/);
  assert.equal(probes.length, 1);
  assert.equal(probes[0].runtime.python, runtimePython(base, 'qwen-tts-venv'));
  assert.equal(probes[0].checkChatterbox, false);

  const online = unpack(
    (
      await createDiagnosticReport({
        ...options,
        health: async () => ({
          activeEngine: 'qwen3-tts-ru-lora',
          ready: true,
          computeDevice: 'cuda:1',
          decoderDevice: 'private value that must not enter the report',
          gpuAllocatedMiB: 4103.7,
        }),
      })
    ).bytes,
  );
  const onlineHealth = JSON.parse(online.get('voice.json')).health;
  assert.equal(onlineHealth.activeEngine, 'qwen3-tts-ru-lora');
  assert.equal(onlineHealth.computeDevice, 'cuda:1');
  assert.equal(onlineHealth.decoderDevice, '[PRIVATE TEXT OMITTED]');
  assert.equal(onlineHealth.gpuAllocatedMiB, 4103.7);
});

test('Johnny with shared English model files but no personal pack gets a setup finding', async () => {
  const base = fixture();
  put(base, 'config/companion-voice.json', {
    engine: 'chatterbox-turbo',
    profileDir: 'data/voice',
  });
  const report = unpack(
    (
      await createDiagnosticReport({
        root: base,
        input: { category: 'voice', includeLogs: false },
        snapshot: { voice: { characterId: 'johnny', configuredLanguage: 'en', source: 'local' } },
        hardware: async () => ({}),
        pythonProbe: async () => ({ available: true }),
        health: async () => ({ ready: false }),
        installerDirectory: null,
      })
    ).bytes,
  );
  assert.equal(JSON.parse(report.get('voice.json')).characterPackReady, false);
  assert.match(report.get('REPORT.md'), /Johnny.*Spoken replies/);
});

test('a Brazilian Portuguese voice report distinguishes present, short and missing model weights', async () => {
  const base = fixture(),
    ptBr = 'data/speech/chatterbox-multilingual-pt-br';
  put(base, 'config/companion-voice.json', { engine: 'chatterbox-turbo' });
  put(base, 'config/multilingual-runtime.json', {
    'tts-pt-br': {
      directory: ptBr,
      files: [
        { file: 't3_mtl23ls_v3.safetensors', bytes: 4 },
        { file: 's3gen.pt', bytes: 4 },
        { file: 've.pt', bytes: 4 },
      ],
    },
    tts: {
      directory: 'data/speech/chatterbox-multilingual-v3',
      files: [{ file: 't3_mtl23ls_v3.safetensors', bytes: 20 }],
    },
  });
  put(base, ptBr + '/t3_mtl23ls_v3.safetensors', '1234');
  put(base, ptBr + '/s3gen.pt', '12');
  const options = {
    root: base,
    input: { category: 'voice', includeLogs: false },
    snapshot: { voice: { configuredLanguage: 'pt-BR', enabled: true } },
    hardware: async () => ({}),
    pythonProbe: async () => ({ available: true }),
    installerDirectory: null,
  };
  if (process.platform === 'linux') {
    const systemReport = unpack((await createDiagnosticReport(options)).bytes);
    assert.equal(JSON.parse(systemReport.get('voice.json')).config.engine, 'espeak-ng');
    assert.doesNotMatch(
      systemReport.get('REPORT.md'),
      /Voice component size mismatch|Missing voice component/,
    );
  }
  put(base, 'data/speech/voice-selections.json', {
    schemaVersion: 1,
    languages: { 'pt-BR': 'chatterbox-multilingual-pt-br' },
  });
  const report = await createDiagnosticReport(options);
  const files = unpack(report.bytes);
  const voice = JSON.parse(files.get('voice.json'));
  assert.equal(voice.config.engine, 'tts-pt-br');
  assert.deepEqual(voice.files.slice(1), [
    { file: 't3_mtl23ls_v3.safetensors', exists: true, bytes: 4, expectedBytes: 4 },
    { file: 's3gen.pt', exists: true, bytes: 2, expectedBytes: 4 },
    { file: 've.pt', exists: false, code: 'ENOENT', expectedBytes: 4 },
  ]);
  assert.match(files.get('REPORT.md'), /Voice component size mismatch: s3gen.pt/);
  assert.match(files.get('REPORT.md'), /Missing voice component: ve.pt/);
  assert.ok(!files.get('voice.json').includes(ptBr));
});

test('report catalog covers the skill registry and validates pairs, not translated labels', () => {
  const { sections } = catalog;
  assert.equal(catalog.version, 1);
  assert.equal(sections.length, 5);
  assert.equal(new Set(sections.map((s) => s.id)).size, sections.length);
  const items = new Set();
  for (const section of sections) {
    assert.match(section.id, /^[a-z][a-z0-9-]*$/);
    assert.equal(section.items.at(-1).id, 'other');
    assert.equal(new Set(section.items.map((i) => i.id)).size, section.items.length);
    for (const item of section.items) {
      assert.match(item.id, /^[a-z][a-z0-9-]*$/);
      assert.ok(item.en && item.ru);
      items.add(item.id);
      for (const candidate of sections) {
        const pair = { sectionId: candidate.id, itemId: item.id };
        if (candidate === section || item.id === 'other') {
          assert.equal(validateReport(pair).itemId, item.id);
        } else assert.throws(() => validateReport(pair));
      }
    }
  }
  for (const skill of SKILL_SETTINGS) {
    const id = skill.id.slice('capri.'.length);
    assert.ok(
      items.has({ 'owner-memory': 'memory', 'attachment-viewer': 'attachments' }[id] ?? id),
      id,
    );
  }
  for (const pair of Object.values(catalog.legacy))
    if (pair) validateReport({ sectionId: pair[0], itemId: pair[1] });
  for (const input of [
    { sectionId: 'skills' },
    { itemId: 'computer' },
    { sectionId: 'skills', itemId: 'Computer control' },
    { sectionId: 'invalid', itemId: 'other' },
    { sectionId: 'skills', itemId: 'computer', category: 'voice' },
  ])
    assert.throws(() => validateReport(input));
});

test('the diagnostic ZIP keeps both identifiers through redaction and repeated validation', async () => {
  const input = validateReport({
    sectionId: 'models',
    itemId: 'api-connections',
    includeLogs: false,
  });
  const report = await createDiagnosticReport({
    root: fixture(),
    input,
    snapshot: {},
    hardware: async () => ({}),
    pythonProbe: async () => ({}),
    installerDirectory: null,
  });
  const files = unpack(report.bytes);
  assert.deepEqual(JSON.parse(files.get('problem.json')), input);
  assert.ok(files.get('REPORT.md').includes('Category: models / api-connections'));
});

test('bug reports validate bounded fields and ZIP entries before writing any file', async () => {
  assert.equal(validateReport('legacy description').description, 'legacy description');
  for (const value of [
    null,
    { category: '../voice' },
    { description: 'x'.repeat(4001) },
    { includeLogs: 'yes' },
    { file: 'private' },
  ])
    assert.throws(() => validateReport(value));
  await assert.rejects(diagnosticZip([{ name: '../escape', bytes: 'bad' }]));
  await assert.rejects(
    diagnosticZip([{ name: 'large.log', bytes: Buffer.alloc(16 * 1024 ** 2 + 1) }]),
  );
});

test('voice diagnostics retain technical preparation failure without including dialogue', async () => {
  const voice = new VoiceService({
    url: 'http://127.0.0.1:8101',
    headers: () => ({}),
    emit: () => {},
    fetchImpl: async () => new Response(null, { status: 503 }),
  });
  await voice.prepareLanguage();
  const state = voice.diagnostics();
  assert.equal(state.lastFailure.phase, 'prepare');
  assert.match(state.lastFailure.message, /503/);
  assert.equal(state.ready, false);
  assert.equal(state.preparing, false);
  assert.ok(!('turn' in state));
});

test('report IPC cancels before collection, serializes exports and atomically saves a ZIP', async () => {
  const base = fixture(),
    handlers = new Map(),
    saved = path.join(base, 'report.zip');
  let resolveDialog,
    collected = 0,
    shown = null;
  const bytes = await diagnosticZip([{ name: 'REPORT.md', bytes: 'Synthetic diagnostic report' }]);
  registerCompanionIpc((name, fn) => handlers.set(name, fn), {
    root: base,
    state: base,
    rt: {},
    preferences: {},
    getWindow: () => null,
    dialog: {
      showSaveDialog: () =>
        new Promise((resolve) => {
          resolveDialog = resolve;
        }),
    },
    shell: {
      showItemInFolder: (file) => {
        shown = file;
      },
    },
    diagnosticSnapshot: () => ({ voice: { ready: false } }),
    createReport: async ({ snapshot }) => {
      collected++;
      assert.equal(snapshot.voice.ready, false);
      return { id: 'fixture', bytes, fileCount: 1 };
    },
  });
  const save = handlers.get('capri:bug-report'),
    pending = save('Synthetic description');
  await assert.rejects(save('Second export'), /already being collected/);
  resolveDialog({ canceled: true });
  assert.equal(await pending, false);
  assert.equal(collected, 0);
  const exportReport = save({ category: 'voice', description: 'Synthetic description' });
  resolveDialog({ canceled: false, filePath: saved });
  const result = await exportReport;
  assert.equal(result.saved, true);
  assert.equal(collected, 1);
  assert.equal(shown, saved);
  assert.equal(unpack(readFileSync(saved)).get('REPORT.md'), 'Synthetic diagnostic report');
});

test('the Settings preload can submit a diagnostic ZIP and receive the server receipt', async (t) => {
  const base = fixture();
  const settingsFrame = { url: 'capri://desktop/settings.html' };
  const companionFrame = { url: 'capri://desktop/index.html' };
  const windowFor = (frame) => ({ isDestroyed: () => false, webContents: { mainFrame: frame } });
  const settings = windowFor(settingsFrame);
  const companion = windowFor(companionFrame);
  const handlers = new Map();
  const handle = createIpcHandler(
    { handle: (name, callback) => handlers.set(name, callback) },
    {
      getWindow: () => companion,
      url: companionFrame.url,
      getSettingsWindow: () => settings,
      settingsUrl: settingsFrame.url,
      settingsChannels: SETTINGS_CHANNELS,
    },
  );
  const reportId = '0123456789abcdef0123456789abcdef';
  const bytes = await diagnosticZip([{ name: 'REPORT.md', bytes: 'Synthetic report' }]);
  const { CommandTrace } = await import('../apps/desktop/diagnostics/command-trace.mjs');
  const commandTrace = new CommandTrace();
  commandTrace.setEnabled(true);
  commandTrace.begin('fixture', 'fixture', true, 'freeform');
  const selections = [];
  const saved = path.join(base, 'local-report.zip');
  registerCompanionIpc(handle, {
    root: base,
    state: base,
    getWindow: () => settings,
    dialog: { showSaveDialog: async () => ({ canceled: false, filePath: saved }) },
    shell: {},
    commandTrace,
    createReport: async ({ input, commandTrace: attachment }) => {
      assert.equal(input.description, 'Synthetic report');
      assert.equal(input.sectionId, 'skills');
      assert.equal(input.itemId, 'computer');
      selections.push(attachment?.snapshot().entries[0]?.recognized);
      return { bytes };
    },
  });
  const upload = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://capri-core.com/api/reports/v1');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['content-type'], 'application/zip');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(unpack(options.body).get('REPORT.md'), 'Synthetic report');
    return new Response(null, { status: 202, headers: { 'x-capri-report-id': reportId } });
  });
  const payload = {
    sectionId: 'skills',
    itemId: 'computer',
    description: 'Synthetic report',
    includeLogs: false,
  };
  const send = handlers.get('capri:bug-report-send');
  await assert.rejects(
    send({ sender: companion.webContents, senderFrame: companionFrame }, payload),
    /Open Report a bug in Settings/,
  );
  assert.throws(
    () => send({ sender: settings.webContents, senderFrame: { ...settingsFrame } }, payload),
    /Untrusted IPC sender/,
  );
  let preloadApi;
  runInNewContext(readFileSync(new URL('../apps/desktop/preload.cjs', import.meta.url), 'utf8'), {
    require: () => ({
      contextBridge: { exposeInMainWorld: (_name, api) => (preloadApi = api) },
      ipcRenderer: {
        invoke: async (channel, input) =>
          handlers.get(channel)(
            { sender: settings.webContents, senderFrame: settingsFrame },
            input,
          ),
      },
    }),
  });
  await assert.rejects(
    preloadApi.sendBugReport({ ...payload, description: '' }),
    /Describe the problem/,
  );
  await assert.rejects(preloadApi.sendBugReport({ description: 'Test' }), /Choose a section/);
  await assert.rejects(
    preloadApi.sendBugReport({ ...payload, itemId: 'api-connections' }),
    /Choose a section/,
  );
  assert.equal(upload.mock.callCount(), 0);
  assert.deepEqual(await preloadApi.sendBugReport(payload), { sent: true, reportId });
  assert.equal(upload.mock.callCount(), 1);
  await preloadApi.sendBugReport({ ...payload, includeLogs: true });
  await preloadApi.sendBugReport({ ...payload, includeCommands: true });
  await preloadApi.sendBugReport({ ...payload, includeLogs: true, includeCommands: true });
  await preloadApi.sendBugReport({ ...payload, includeLogs: true });
  assert.deepEqual(selections, [undefined, undefined, undefined, 'fixture', undefined]);
  const sent = upload.mock.callCount();
  for (const checked of [true, false]) {
    const result = await preloadApi.bugReport({
      ...payload,
      includeLogs: checked,
      includeCommands: checked,
    });
    assert.equal(result.saved, true);
    assert.equal(selections.at(-1), checked ? 'fixture' : undefined);
    assert.deepEqual(readFileSync(saved), bytes);
    assert.equal(upload.mock.callCount(), sent);
  }
});

test('voice command text only survives in explicitly enabled reports with logs, and revocation invalidates late callbacks', async () => {
  const { CommandTrace } = await import('../apps/desktop/diagnostics/command-trace.mjs');
  const commandTrace = new CommandTrace();
  const base = fixture();
  const zip = async (includeLogs, includeCommands) =>
    unpack(
      (
        await createDiagnosticReport({
          root: base,
          hardware: async () => ({}),
          pythonProbe: async () => ({}),
          installerDirectory: null,
          input: { includeLogs, includeCommands },
          commandTrace,
        })
      ).bytes,
    );
  const text = 'Find marigolds for user@example.com';
  assert.equal(commandTrace.begin(text, text, true, 'freeform'), undefined);
  commandTrace.setEnabled(true);
  const handle = commandTrace.begin(text, text, true, 'freeform', {
    recognitionMs: 143.8,
    audioSeconds: 1.12,
    retry: true,
    body: 'private output',
  });
  handle.decision({ intent: 'task', reply: 'private output', reasoning: 'private thoughts' });
  handle.actions([{ action: 'observe', outcome: 'verified', name: 'private label' }]);
  handle.finish('review', { verified: false, reason: 'not_applied', steps: 0 });
  commandTrace.begin('Введи пароль abcdef', 'abcdef', true, 'set');
  const privateReport = await zip(false);
  assert.doesNotMatch([...privateReport.values()].join(''), /marigolds/);
  for (const flags of [[true], [true, false], [false, true], [undefined, true]]) {
    const report = await zip(...flags);
    assert.doesNotMatch([...report.values()].join(''), /realtimeCommands|marigolds/);
  }
  assert.throws(() => validateReport({ includeLogs: true, includeCommands: 'true' }));
  const withTrace = await zip(true, true);
  assert.equal(Object.hasOwn(JSON.parse(withTrace.get('problem.json')), 'includeCommands'), false);
  const entries = JSON.parse(withTrace.get('session.json')).realtimeCommands;
  assert.equal(entries.length, 2);
  assert.equal(entries[0].resultCode, 'not_applied');
  assert.equal(entries[0].audioMs, 1120);
  assert.equal(entries[0].asrMs, 144);
  assert.equal(entries[0].asrRetry, true);
  assert.match(entries[0].recognized, /marigolds/);
  assert.doesNotMatch(JSON.stringify(entries), /abcdef|example.com|private/);
  const old = commandTrace.begin(text, text, true, 'freeform');
  commandTrace.setEnabled(false);
  commandTrace.setEnabled(true);
  old.decision({ intent: 'clarify', reply: 'late' });
  assert.deepEqual(commandTrace.snapshot().entries, []);
  for (let i = 0; i < 60; i++) commandTrace.begin('a', 'a', true, 'freeform');
  assert.equal(commandTrace.snapshot().entries.length, 48);
  commandTrace.setEnabled(false);
  assert.doesNotMatch([...(await zip(true, true)).values()].join(''), /realtimeCommands|marigolds/);
});

test('local startup failures keep only a known stage and code through report export', () => {
  const clean = (data) => privateLogRecord(JSON.stringify(data));
  const failure = { schemaVersion: 1, event: 'llama-startup-failed', step: 'listen' };
  const entry = clean({ ...failure, code: 'EADDRINUSE', path: 'private path', message: 'secret' });
  assert.deepEqual(clean(entry), { ...failure, code: 'EADDRINUSE' });
  assert.deepEqual(clean({ ...failure, code: 'private' }), failure);
  for (const code of ['CAPRI_CLIP_FIRST_FRAME', 'CAPRI_TELEPORT_PREPARE']) {
    assert.deepEqual(diagnosticState({ lastFailure: { code } }), { lastFailure: { code } });
  }
});

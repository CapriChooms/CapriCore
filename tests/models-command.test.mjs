// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELS_USAGE, modelsCommand } from '../packages/runtime/src/providers/models-command.mjs';

const settings = { model: 'qwen3.5:2b' };

function harness({ running = false, concurrentStart = false, failPull = false } = {}) {
  const events = [];
  const lines = [];
  const owner = { pid: 42, startedAt: 'test-start' };
  return {
    events,
    lines,
    deps: {
      settings,
      runtime: () => ({ ollamaUrl: 'http://127.0.0.1:11435' }),
      llamaRunning: async () => running,
      startLlama: async (_rt, { onStarted }) => {
        events.push('start');
        if (!running && !concurrentStart) onStarted(owner);
      },
      stopLlama: async (expected) => {
        assert.equal(expected, owner);
        events.push('stop');
      },
      pullModel: async (_rt, model, { onProgress }) => {
        if (failPull) throw new Error('download failed');
        onProgress({ file: 'a.gguf', fileCompleted: 1, fileTotal: 2, completed: 1, total: 4 });
        onProgress({ file: 'a.gguf', fileCompleted: 0, fileTotal: 2, completed: 0, total: 0 });
        events.push('pull ' + model);
      },
      ensureNativeLanguageModel: async () => events.push('native'),
      saveInventory: async () => events.push('inventory'),
      log: (line) => lines.push(line),
    },
  };
}

test('models:pull stops the llama.cpp service it started for the download', async () => {
  const { events, lines, deps } = harness();
  await modelsCommand([], deps);
  assert.deepEqual(events, [
    'start',
    'pull qwen3.5:2b',
    'pull bge-m3:latest',
    'native',
    'inventory',
    'stop',
  ]);
  assert.equal(lines.at(-1), 'Models ready. Memory embeddings run on the CPU.');
  assert.equal(lines.filter((line) => line.includes('capriFileTransfer')).length, 0);
});

test('models:pull leaves a service that was already running for the desktop', async () => {
  const { events, deps } = harness({ running: true });
  await modelsCommand(['--embedding-only'], deps);
  assert.deepEqual(events, ['start', 'pull bge-m3:latest', 'inventory']);
});

test('models:pull leaves a service another process started during its initial check', async () => {
  const { events, deps } = harness({ concurrentStart: true });
  await modelsCommand(['--embedding-only'], deps);
  assert.deepEqual(events, ['start', 'pull bge-m3:latest', 'inventory']);
});

test('a failed download still stops the service it started', async () => {
  const { events, deps } = harness({ failPull: true });
  await assert.rejects(modelsCommand([], deps), /download failed/);
  assert.deepEqual(events, ['start', 'stop']);
});

test('installer progress lines are printed only when requested', async () => {
  const { lines, deps } = harness();
  await modelsCommand(['qwen3.5:0.8b'], { ...deps, progress: true });
  assert.deepEqual(JSON.parse(lines.find((line) => line.includes('capriFileTransfer'))), {
    capriFileTransfer: 'a.gguf',
    received: 1,
    total: 2,
    stageFraction: 0.25,
  });
});

test('--help prints usage instead of being read as a model name', async () => {
  for (const flag of ['--help', '-h']) {
    const { events, lines, deps } = harness();
    assert.deepEqual(await modelsCommand([flag], deps), { help: true });
    assert.deepEqual(lines, [MODELS_USAGE]);
    assert.deepEqual(events, []);
  }
});

test('unknown options are named, and --plan starts nothing', async () => {
  const { events, lines, deps } = harness();
  await assert.rejects(modelsCommand(['--force'], deps), {
    message: 'Unknown option --force. Run npm run models:pull -- --help.',
  });
  const plan = await modelsCommand(['--plan'], deps);
  assert.deepEqual(plan.models, ['qwen3.5:2b', 'bge-m3:latest']);
  assert.deepEqual(JSON.parse(lines[0]).models, plan.models);
  assert.deepEqual(events, []);
});

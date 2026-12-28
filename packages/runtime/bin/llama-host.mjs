// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, watch } from 'node:fs';
import path from 'node:path';
import { watchParentLifeline } from '../src/host/lifeline.mjs';
import { setTimeout as wait } from 'node:timers/promises';
import { createLlamaBridge } from '../src/providers/llama-bridge.mjs';
import { readLlamaAdminToken } from '../src/providers/llama-admin.mjs';
import { LlamaModelStore } from '../src/providers/llama-model-store.mjs';
import { LlamaWorkers } from '../src/providers/llama-workers.mjs';
import { launch, stopProcess } from '../src/host/processes.mjs';
import { root, paths, requireExecutable } from '../src/host/paths.mjs';
import { llamaPath } from '../src/host/executables.mjs';
import {
  createLlamaRuntimeView,
  LEGACY_LLAMA_VERSION,
  llamaBundleReady,
} from '../src/host/llama-bundle.mjs';
import { settings } from '../src/config/settings.mjs';
import { modelIdlePolicyFile, readModelIdlePolicy } from '../src/providers/model-idle-policy.mjs';
import { probeManagedLlamaDevices } from '../src/hardware/model-devices.mjs';
import { BoundedDiagnosticLog } from '../src/diagnostic-log.mjs';
import { privateLogRecord } from '../src/privacy-log.mjs';

const executable = requireExecutable(llamaPath, 'llama.cpp');
const port = Number(process.env.CAPRI_OLLAMA_PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error('Invalid managed inference port.');
const device = process.env.CAPRI_LLAMA_DEVICE;
if (device && device !== 'unavailable' && !/^(?:Vulkan|MTL)\d{1,2}$/.test(device))
  throw new Error('Invalid local inference device.');
const overheadMiB = Number(process.env.CAPRI_LLAMA_RESERVE_MIB) || 768;
if (overheadMiB < 0 || overheadMiB > 8192) throw new Error('Invalid local VRAM reserve.');
const env = {};
for (const key of [
  'SystemRoot',
  'WINDIR',
  'PATH',
  'PATHEXT',
  'TEMP',
  'TMP',
  'USERPROFILE',
  'LOCALAPPDATA',
])
  if (process.env[key]) env[key] = process.env[key];
const canIsolate = process.platform === 'win32' && llamaBundleReady(executable);
const views = new Map();
const desktopState = path.join(paths.data, 'desktop');
const workerEnvironment = (directory) => ({
  ...env,
  PATH: [directory, env.PATH ?? ''].join(path.delimiter),
});
let automaticDeviceProbe;

const roleName = (role) => (role === 'chat' ? 'llama-chat' : 'llama-embedding');
const workerLog = new BoundedDiagnosticLog(path.join(paths.logs, 'llama-worker.jsonl'), {
  maximumBytes: 64 * 1024,
  record: (value) => privateLogRecord(JSON.stringify(value)),
});
// The launcher discards stderr. Preserve only a startup stage and a known error code.
async function startupStep(step, operation) {
  try {
    return await operation();
  } catch (error) {
    workerLog.write({
      schemaVersion: 1,
      event: 'llama-startup-failed',
      step,
      code: error?.code,
      time: new Date().toISOString(),
    });
    await workerLog.flush().catch(() => {});
    throw error;
  }
}
// A crash may leave an owned native worker. Validate its saved process identity
// and release it before admitting any new local requests.
await startupStep('cleanup', () => Promise.all(['llama-chat', 'llama-embedding'].map(stopProcess)));
const workers = new LlamaWorkers({
  root,
  config:
    process.env.CAPRI_LLAMA_FORCE_CPU === '1' ? { ...settings, acceleration: 'cpu' } : settings,
  device,
  hasAutomaticGpu: () =>
    (automaticDeviceProbe ??= probeManagedLlamaDevices(executable, {
      env: workerEnvironment(path.dirname(executable)),
    }).then((devices) => (devices ? devices.length > 0 : undefined))),
  overheadMiB,
  canRetryIllegalInstruction: canIsolate,
  idlePolicy: () => readModelIdlePolicy(desktopState),
  onStop: (value) =>
    workerLog.write({
      schemaVersion: 1,
      event: 'llama-worker-stopped',
      time: new Date().toISOString(),
      ...value,
    }),
  start: async (role, args, extra, { allowGpu, baseline }) => {
    const name = roleName(role);
    let target = executable;
    if (canIsolate && (!allowGpu || baseline)) {
      const key = `${allowGpu}:${baseline}`;
      if (!views.has(key))
        views.set(
          key,
          createLlamaRuntimeView(executable, path.join(paths.cache, 'llama-worker-runtime'), {
            allowGpu,
            baseline,
          }),
        );
      target = views.get(key).executable;
    }
    const directory = path.dirname(target);
    let ended = false;
    const exit = Promise.withResolvers();
    const exitCode = () => Promise.race([exit.promise, wait(200, undefined, { ref: false })]);
    try {
      await launch(name, target, args, undefined, {
        cwd: directory,
        cleanEnv: true,
        env: { ...workerEnvironment(directory), ...extra },
        onExit: (code) => {
          ended = true;
          exit.resolve(code);
        },
      });
    } catch (error) {
      error.exitCode = await exitCode();
      throw error;
    }
    return { alive: () => !ended, stop: () => stopProcess(name), exitCode };
  },
});
let idlePolicyWatcher;
try {
  idlePolicyWatcher = watch(desktopState, { persistent: false }, (_event, file) => {
    if (file === modelIdlePolicyFile) void workers.refreshIdlePolicy().catch(() => {});
  });
  idlePolicyWatcher.on('error', () => idlePolicyWatcher.close());
} catch {
  // A standalone host can run without a desktop directory. New requests still read the policy.
}
const store = new LlamaModelStore(root, settings);
const server = createLlamaBridge({
  adminToken: readLlamaAdminToken(),
  store,
  workers,
  config: settings,
  version:
    process.env.CAPRI_LLAMA_BUNDLE_VERSION === LEGACY_LLAMA_VERSION
      ? LEGACY_LLAMA_VERSION
      : settings.llamaVersion,
  configuration: process.env.CAPRI_LLAMA_CONFIGURATION,
});
await startupStep(
  'listen',
  () =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    }),
);

let closing;
const close = () => {
  if (closing) return closing;
  idlePolicyWatcher?.close();
  clearInterval(stopTimer);
  server.close();
  server.closeAllConnections();
  closing = workers
    .close()
    .finally(() => workerLog.flush())
    .then(
      () => {
        for (const view of views.values()) view.remove();
        process.exitCode = 0;
      },
      () => {
        process.exitCode = 1;
      },
    );
  return closing;
};
const stopFile = path.join(paths.data, 'run/llama.stop');
const stopTimer = setInterval(() => {
  if (existsSync(stopFile)) void close();
}, 200);
process.on('SIGTERM', close);
process.on('SIGINT', close);
watchParentLifeline(close);

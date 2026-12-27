// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, readFileSync } from 'node:fs';
import { writeJsonAtomic } from './storage.mjs';
import { modelPreparationErrors } from '../../packages/runtime/src/providers/model-residency.mjs';
const estimates = { core: 15, models: 12, recognition: 8, voice: 25 };
const coreStartupMessages = Object.freeze({
  CAPRI_LLAMA_BUNDLE_INCOMPLETE:
    'Your saved data has been preserved. Repair Capri with the installer and try again.',
  CAPRI_LLAMA_QWEN4_RUNTIME:
    'Qwen4 requires llama.cpp b13030 or newer. Update or repair the CapriCore installation, then restart CapriCore.',
  CAPRI_LLAMA_LINUX_GLIBC:
    'This llama.cpp binary needs a newer glibc. Install a llama-server build for this Linux distribution.',
  CAPRI_GATEWAY_RUNTIME_MISSING:
    'Your saved data has been preserved. Repair Capri with the installer and try again.',
  CAPRI_GATEWAY_STORAGE_MIGRATION_FAILED:
    "Capri couldn't upgrade its saved conversation database. Reconnect to try again.",
  CAPRI_MEMORY_MODEL_MISSING:
    'Your saved data has been preserved. Repair Capri with the installer and try again.',
  CAPRI_LOCAL_LANGUAGE_MODEL_MISSING: 'Choose a language model in Settings → Language model.',
  CAPRI_SERVICE_EXITED: 'Capri could not start.',
  CAPRI_SERVICE_STARTUP_TIMEOUT: 'The local core is not ready yet.',
  CAPRI_SERVICE_PORT_OCCUPIED: 'Could not reconnect. Check the local core.',
});

const linuxCoreStartupMessages = Object.freeze({
  CAPRI_LLAMA_BUNDLE_INCOMPLETE:
    'Install llama.cpp for Linux and add llama-server to PATH, then reconnect.',
  CAPRI_LLAMA_QWEN4_RUNTIME:
    'Qwen4 requires llama.cpp b13030 or newer. Update llama-server for this Linux distribution, then restart CapriCore.',
  CAPRI_GATEWAY_RUNTIME_MISSING: 'Run npm ci in the Capri folder, then reconnect.',
  CAPRI_MEMORY_MODEL_MISSING: 'Run npm run models:pull to install the local memory model.',
});

export const coreStartupSteps = new Set([
  'prepare',
  'platform-model-setup',
  'voice-release',
  'api-proxy',
  'gateway-restart',
  'gateway-probe',
  'local-service',
  'language-model',
  'model-inventory',
  'memory-model',
  'gateway-start',
]);

const startupDiagnosticCodes = new Set([
  ...Object.keys(coreStartupMessages),
  'CAPRI_MAC_MODEL_SETUP',
  'CAPRI_LLAMA_WINDOWS_DLL_MISSING',
  'CAPRI_SERVICE_IDENTITY_UNAVAILABLE',
  'CAPRI_OPENCLAW_PATCH_REQUIRED',
  'EADDRINUSE',
  'EACCES',
  'EPERM',
  'ENOENT',
  'ENOSPC',
  'EBUSY',
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ERR_DLOPEN_FAILED',
  'ERR_MODULE_NOT_FOUND',
  'UND_ERR_CONNECT_TIMEOUT',
]);

export function coreStartupDiagnostic(error, step, elapsedMs) {
  const code = [error?.code, error?.cause?.code].find((item) => startupDiagnosticCodes.has(item));
  const status =
    error?.status ??
    error?.httpStatus ??
    (typeof error?.message === 'string'
      ? Number(/^HTTP ([45]\d{2}) from\b/.exec(error.message)?.[1])
      : undefined);
  const exitCode = error?.exitCode;
  return {
    coreStartupStep: coreStartupSteps.has(step) ? step : 'prepare',
    code: code ?? 'CAPRI_CORE_STARTUP_FAILED',
    errorName: ['TypeError', 'SyntaxError', 'RangeError', 'TimeoutError'].includes(error?.name)
      ? error.name
      : 'Error',
    elapsedMs: Math.max(0, Math.round(elapsedMs)),
    ...(Number.isInteger(status) && status >= 400 && status <= 599 && { httpStatus: status }),
    ...(Number.isSafeInteger(exitCode) &&
      exitCode >= -0x80000000 &&
      exitCode <= 0xffffffff && {
        exitCode: exitCode >>> 0,
      }),
  };
}

export function coreStartupFailure(error, { platform = 'win32' } = {}) {
  if (!Object.hasOwn(coreStartupMessages, error?.code))
    return { message: 'The local core is unavailable. Reconnect to try again.' };
  const exitCode = error.code === 'CAPRI_SERVICE_EXITED' ? error.exitCode : undefined;
  return {
    code: error.code,
    message:
      (platform === 'linux' && linuxCoreStartupMessages[error.code]) ||
      coreStartupMessages[error.code],
    ...(Number.isSafeInteger(exitCode) && exitCode >= -0x80000000 && exitCode <= 0xffffffff
      ? { exitCode: exitCode >>> 0 }
      : {}),
  };
}

/** Stage completion is measured; ETA is an explicitly approximate local estimate. */
export class StartupProgress {
  constructor({ file, emit, now = Date.now }) {
    Object.assign(this, { file, emit, now });
    this.stages = {};
    this.history = {};
    try {
      if (existsSync(file)) this.history = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      /* First start. */
    }
  }
  start(stages) {
    this.started = this.now();
    this.finished = false;
    this.stages = Object.fromEntries(
      stages.map((key) => [
        key,
        {
          state: 'waiting',
          estimate: Math.max(1, Math.min(600, Number(this.history[key]) || estimates[key])),
        },
      ]),
    );
    this.publish();
  }
  begin(key) {
    if (!this.stages[key]) return;
    delete this.stages[key].code;
    this.stages[key].state = 'running';
    this.stages[key].started = this.now();
    this.publish();
  }
  end(key, failed = false, code) {
    const stage = this.stages[key];
    if (!stage) return;
    stage.state = failed ? 'failed' : 'ready';
    if (failed && key === 'models' && Object.hasOwn(modelPreparationErrors, code))
      stage.code = code;
    else delete stage.code;
    if (!failed && stage.started)
      this.history[key] = Math.max(1, (this.now() - stage.started) / 1000);
    this.publish();
  }
  snapshot() {
    const stages = Object.entries(this.stages).map(([id, value]) => ({ id, ...value }));
    return {
      type: 'startup.progress',
      started: this.started,
      stages,
      finished: this.finished ?? false,
    };
  }
  publish() {
    this.emit(this.snapshot());
  }
  finish() {
    this.finished = true;
    try {
      writeJsonAtomic(this.file, this.history);
    } catch {
      /* Optional timings. */
    }
    this.publish();
  }
}

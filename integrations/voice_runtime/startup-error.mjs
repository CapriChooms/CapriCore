// SPDX-License-Identifier: GPL-3.0-only
export const VOICE_COMMIT_MESSAGE =
  'Windows ran out of committed memory while loading the voice. Enable a system-managed paging file, close memory-heavy apps, or choose a smaller Qwen model, then restart Capri. Text replies remain available.';
export const voiceStartupStages = new Set([
  'voice-imports',
  'voice-configuration',
  'voice-device',
  'voice-model-load',
  'voice-warmup',
  'voice-listen',
]);
export const voiceStartupCodes = new Set([
  'CAPRI_VOICE_COMMIT_LIMIT',
  'CAPRI_VOICE_NATIVE_LIBRARY',
  'CAPRI_VOICE_GPU_ARCH',
  'CAPRI_VOICE_CUDA_OOM',
  'CAPRI_VOICE_MODEL_MISSING',
  'CAPRI_VOICE_DEPENDENCIES',
  'CAPRI_VOICE_ACCESS_DENIED',
  'CAPRI_VOICE_PORT_BUSY',
  'CAPRI_VOICE_STARTUP_FAILED',
]);
export const voiceStartupErrorClasses = new Set([
  'RuntimeError',
  'ValueError',
  'ImportError',
  'ModuleNotFoundError',
  'OSError',
  'MemoryError',
  'OutOfMemoryError',
  'PermissionError',
  'FileNotFoundError',
  'MissingSpeechModel',
]);

export function voiceStartupDetails(value, { pid, startedAt }) {
  if (
    value?.schemaVersion !== 1 ||
    !Number.isSafeInteger(pid) ||
    value.pid !== pid ||
    !Number.isFinite(value.at) ||
    value.at < startedAt ||
    value.at > Date.now() + 10000 ||
    value.startupStage === 'voice-ready'
  )
    return null;
  const details = {};
  if (voiceStartupStages.has(value.startupStage)) details.startupStage = value.startupStage;
  if (voiceStartupCodes.has(value.code)) details.code = value.code;
  if (voiceStartupErrorClasses.has(value.errorClass)) details.workerErrorClass = value.errorClass;
  if (Number.isSafeInteger(value.elapsedMs) && value.elapsedMs >= 0 && value.elapsedMs <= 3600000)
    details.startupElapsedMs = value.elapsedMs;
  const memory = Object.fromEntries(
    ['totalPhysical', 'availablePhysical', 'commitLimit', 'availableCommit']
      .filter((key) => Number.isSafeInteger(value.memory?.[key]) && value.memory[key] >= 0)
      .map((key) => [key, value.memory[key]]),
  );
  if (Object.keys(memory).length) details.memory = memory;
  return details;
}

export function voiceStartupError(value, owner) {
  const details = voiceStartupDetails(value, owner);
  if (details?.code !== 'CAPRI_VOICE_COMMIT_LIMIT') return null;
  return Object.assign(new Error(VOICE_COMMIT_MESSAGE), details);
}

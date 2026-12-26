// SPDX-License-Identifier: GPL-3.0-only
export const VOICE_COMMIT_MESSAGE =
  'Windows ran out of committed memory while loading the voice. Enable a system-managed paging file, close memory-heavy apps, or choose a smaller Qwen model, then restart Capri. Text replies remain available.';
const startupMessages = new Map([
  ['CAPRI_VOICE_COMMIT_LIMIT', VOICE_COMMIT_MESSAGE],
  [
    'CAPRI_VOICE_NATIVE_LIBRARY',
    'The local voice could not load a required system library. Repair the voice runtime in Setup or choose another voice in Spoken replies. Text replies remain available.',
  ],
  [
    'CAPRI_VOICE_GPU_UNAVAILABLE',
    'The voice runtime could not access the selected GPU. Check its driver or select CPU in Model devices. Text replies remain available.',
  ],
  [
    'CAPRI_VOICE_GPU_ARCH',
    'The installed voice runtime cannot run on the selected GPU. Repair the voice runtime or select CPU in Model devices. Text replies remain available.',
  ],
  [
    'CAPRI_VOICE_CUDA_OOM',
    'The GPU ran out of memory while starting the voice. Free GPU memory or select CPU in Model devices. Text replies remain available.',
  ],
  [
    'CAPRI_VOICE_MODEL_MISSING',
    'Files for the selected voice are missing or incomplete. Install the voice again in Spoken replies. Text replies remain available.',
  ],
  [
    'CAPRI_VOICE_DEPENDENCIES',
    'The local voice is missing a required dependency. Repair the voice runtime in Setup. Text replies remain available.',
  ],
  [
    'CAPRI_VOICE_ACCESS_DENIED',
    'The local voice could not access its files. Check the installation folder permissions or run Repair in Setup. Text replies remain available.',
  ],
  [
    'CAPRI_VOICE_PORT_BUSY',
    'The local voice port is in use. Close the other voice session and retry. Text replies remain available.',
  ],
]);

export function voiceStartupMessage(code) {
  return (
    startupMessages.get(code) ?? 'Capri’s voice could not start. Text replies are still available.'
  );
}

export const voiceStartupStages = new Set([
  'voice-imports',
  'voice-configuration',
  'voice-device',
  'voice-model-load',
  'voice-warmup',
  'voice-listen',
]);
export const voiceStartupCodes = new Set([...startupMessages.keys(), 'CAPRI_VOICE_STARTUP_FAILED']);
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
  'TypeError',
  'KeyError',
]);

// Native faults may terminate Python before it writes a traceback.
// Windows exposes the same NTSTATUS as either a signed or unsigned integer.
export function voiceExitKind(exitCode, platform = process.platform) {
  if (
    platform !== 'win32' ||
    !Number.isInteger(exitCode) ||
    exitCode < -2147483648 ||
    exitCode > 4294967295
  )
    return;
  switch (exitCode >>> 0) {
    case 0xc0000005:
      return 'access_violation';
    case 0xc000001d:
      return 'illegal_instruction';
    case 0xc0000135:
      return 'missing_library';
    case 0xc000012d:
      return 'commit_limit';
  }
}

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

export function voiceStartupError(value, owner, cause) {
  const details = voiceStartupDetails(value, owner);
  if (!details || !Object.keys(details).length) return null;
  if (!startupMessages.has(details.code)) return cause ? Object.assign(cause, details) : null;
  return Object.assign(new Error(voiceStartupMessage(details.code), { cause }), {
    exitCode: cause?.exitCode,
    ...details,
  });
}

// SPDX-License-Identifier: GPL-3.0-only
import { diagnosticModelId, privateLogRecord } from '../../../packages/runtime/src/privacy-log.mjs';
import { isCallSetupFailure } from '../call-audio-setup.mjs';
import { coreStartupSteps } from '../startup-progress.mjs';
import { screenPermissionStates } from '../screen-sources.mjs';
import {
  voiceStartupStages,
  voiceStartupErrorClasses,
} from '../../../integrations/voice_runtime/startup-error.mjs';

const PRIVATE_FIELD =
  /(?:prompt|transcript|utterance|messages|history|personality|content|goal|query|parameters|arguments|clipboard|windowTitle|caption|fileName|filePath|executable|url|token|secret|password|headers|environment|recording|screenshot|image|audioData|text)/i;
const rendererModules = new Set(['app.js', 'index.html', 'settings-app.mjs', 'settings.html']);

export function rendererDiagnosticLocation(sourceId, lineNumber) {
  const source = /^capri:\/\/desktop\/([^/]+)$/.exec(sourceId)?.[1];
  if (!rendererModules.has(source)) return {};
  return {
    rendererModule: source,
    ...(Number.isSafeInteger(lineNumber) && lineNumber > 0 && lineNumber <= 100000
      ? { rendererLine: lineNumber }
      : {}),
  };
}
const STATES = new Set([
  'encrypted',
  'incomplete',
  'needs_user',
  'stalled',
  'limit',
  'observing',
  'acting',
  'planning',
  'spotify-planning',
  'spotify',
  'recovering',
  'directory-inheritance',
  'contents',
  'links-not-followed',
  'supported',
  'unsupported',
  'efs-unavailable',
  'idle',
  'off',
  'on',
  'enabled',
  'disabled',
  'active',
  'inactive',
  'available',
  'unavailable',
  'ready',
  'loading',
  'starting',
  'started',
  'stopping',
  'stopped',
  'sleeping',
  'asleep',
  'connecting',
  'connected',
  'disconnected',
  'disconnecting',
  'listening',
  'recording',
  'thinking',
  'speaking',
  'streaming',
  'complete',
  'completed',
  'cancelled',
  'interrupted',
  'pending',
  'waiting',
  'checking',
  'dependencies',
  'python',
  'cuda-prepare',
  'cuda-connect',
  'cuda-download',
  'cuda-retry',
  'breeze-download',
  'verify',
  'preparing',
  'downloading',
  'installing',
  'verifying',
  'error',
  'failed',
  'failure',
  'warning',
  'timeout',
  'unknown',
  'fallback',
  'catalog',
  'model',
  'voice',
  'recognition',
  'startup',
  'response',
  'request',
  'synthesis',
  'decode',
  'playback',
  'capture',
  'microphone',
  'system',
  'both',
  'remote',
  'local',
  'external-api',
  'cpu',
  'cuda',
  'rocm',
  'directml',
  'vulkan',
  'gpu',
  'partial',
  'float16',
  'float32',
  'bfloat16',
  'auto',
  'int8',
  'q8_0',
  'q4_0',
  'vision',
  'tools',
  'text',
  'stream',
  'buffered',
  'pcm',
  'wav',
  'f32le',
  'voice-runtime',
  'request-router',
  'multilingual',
  'chatterbox-turbo',
  'chatterbox-multilingual',
  'qwen3-tts',
  'qwen3-tts-ru-lora',
  'breeze-tts',
  'espeak-ng',
  'native',
  'wgc',
  'dxgi',
  'wasapi',
]);
const ERRORS = new Set([
  'Error',
  'TypeError',
  'ReferenceError',
  'SyntaxError',
  'RangeError',
  'ImportError',
  'ModuleNotFoundError',
  'RuntimeError',
  'ValueError',
  'OSError',
  'MemoryError',
  'TimeoutError',
  'AbortError',
]);
const screenStartupFailure =
  /^Capri screen startup failed: \{"stage":"(selection|capture|first-frame)","name":"(NotAllowedError|NotReadableError|AbortError|InvalidStateError|NotFoundError|TypeError|Error)"\}$/;
// Host-defined control vocabulary only. Never admit arbitrary target labels,
// destinations, message text or model-provided prose under these field names.
const CONTROL_VALUES = {
  captureType: new Set(['window', 'monitor', 'monitors', 'unknown']),
  discoveryStep: new Set(['picker', 'electron', 'catalog', 'settings']),
  captureStep: new Set(['prepare', 'lookup', 'capture', 'first-frame', 'sample', 'stream']),
  id: new Set(['core', 'models', 'recognition', 'voice']),
  coreStartupStep: coreStartupSteps,
  source: new Set(['api']),
  activeEngine: new Set([
    'turbo',
    'multilingual-v3',
    'tts-pt-br',
    'qwen3-tts',
    'qwen3-tts-ru-lora',
    'breeze-tts',
    'espeak-ng',
    'external-api',
    'off',
  ]),
  decoderReason: new Set([
    'configured-cpu',
    'configured-cuda',
    'available-vram',
    'vram-reserve',
    'cuda-oom',
  ]),
  phase: new Set(['offline', 'model-loading', 'prepare', 'synthesize']),
  realtimeMode: new Set(['guide', 'live', 'background']),
  wakeState: new Set(['realtime']),
  replyStage: new Set(['dispatched', 'headers', 'delta']),
  gatewayToolScope: new Set([
    'dialogue',
    'conversation',
    'desktop',
    'spotify',
    'calculator',
    'full',
  ]),
  gatewayReasoningEffort: new Set(['off', 'low', 'medium', 'high']),
  replyDeadlineKind: new Set(['first-text', 'tool', 'phase', 'turn']),
  budgetRoute: new Set([
    'fits',
    'compact_only',
    'compact_then_truncate',
    'truncate_tool_results_only',
  ]),
  startupStage: new Set([...voiceStartupStages, 'voice-unreported']),
  exitKind: new Set(['access_violation', 'illegal_instruction', 'missing_library', 'commit_limit']),
  loopKind: new Set(['gateway', 'failed_action', 'unchanged_read']),
  loopTool: new Set([
    'spotify_control',
    'application_control',
    'desktop_control',
    'filesystem_control',
    'settings_control',
    'time_control',
  ]),
  screenPermission: screenPermissionStates,
  workerErrorClass: voiceStartupErrorClasses,
  graphicsMode: new Set(['hardware', 'compatible', 'software']),
  processReason: new Set([
    'abnormal-exit',
    'killed',
    'crashed',
    'oom',
    'launch-failed',
    'integrity-failure',
    'memory-eviction',
  ]),
  state: new Set(['running']),
  tool: new Set(['application_control', 'desktop_control', 'filesystem_control']),
  code: new Set(['application_not_found', 'application_ambiguous']),
  errorCode: new Set([
    'DESKTOP_PERMISSION_REQUIRED',
    'APPLICATION_ACCESS_PAUSED',
    'missing_app_id',
    'unknown_app_id',
    'window_changed',
    'inspection_expired',
    'missing_control_id',
    'action_failed',
  ]),
  action: new Set([
    'observe',
    'apps',
    'find_app',
    'launch',
    'launch_executable',
    'run_task',
    'calculate',
    'inspect',
    'browser_input',
    'open_url',
    'browser_search',
    'focus_window',
    'click',
    'enter_text',
    'press_keys',
    'drag',
    'scroll',
    'wait',
    'finish',
    'ask_user',
    'discord_task',
    'steam_launch',
    'navigate',
    'join_voice',
    'list',
    'find',
    'read_text',
    'write_text',
    'replace_text',
    'create_directory',
    'copy',
    'move',
    'trash',
    'undo',
    'journal',
    'leave_voice',
    'list_channels',
    'read_context',
    'send_message',
    'send_current_message',
  ]),
  outcome: new Set([
    'applied',
    'rejected',
    'not_applied',
    'review_recovery',
    'checkpoint_verified',
    'visual_fallback',
    'plan_rejected',
    'plan_preserved',
    'observation_retry',
    'library_filter',
    'launcher_observed',
    'launcher_play',
    'game_requested',
    'game_window_verified',
    'keyboard_navigation',
    'plan_truncated',
    'plan_schema',
    'plan_packet',
    'plan_empty',
    'plan_malformed',
    'plan_unclosed',
    'plan_non_object',
    'path_interrupted',
    'invalid_arguments',
    'preflight_rejected',
    'application_lookup_failed',
    'entry_without_foreground',
    'out_of_scope',
    'window_selection',
    'approval_required',
    'discord_dispatched',
    'discord_structured_step_required',
    'pending_navigation_not_replayed',
    'verified_navigation_not_replayed',
    'pointer_without_progress_not_replayed',
    'selection_not_replayed',
    'toggle_not_replayed',
    'steam_action_rejected',
    'unchanged_after_input',
    'navigation_verified',
    'navigation_unverified',
    'youtube_feed_empty',
    'youtube_video_recommendation_verified',
    'verified',
    'unverified',
  ]),
  reason: new Set([
    'COMPUTER_APPLICATION_UNAVAILABLE',
    'COMPUTER_BROWSER_WINDOW_UNVERIFIED',
    'COMPUTER_FIELD_FOCUS_CHANGED',
    'COMPUTER_FIELD_STALE',
    'COMPUTER_FOREGROUND_CHANGED',
    'COMPUTER_INPUT_BUSY',
    'COMPUTER_OBSERVATION_CHANGED',
    'COMPUTER_TARGET_COVERED',
    'COMPUTER_POINTER_CONFINED',
    'COMPUTER_POINTER_RECENTERED',
    'COMPUTER_POINTER_MOVED',
    'COMPUTER_TARGET_STALE',
    'completed',
    'cancelled',
    'incomplete',
    'stalled',
    'limit',
    'clarify',
    'needs_user',
    'invalid_arguments',
    'not_applied',
    'application_not_found',
    'application_ambiguous',
    'out_of_scope',
    'window_selection',
    'approval_required',
    'target_covered',
    'input_busy',
    'pointer_unavailable',
    'target_stale',
    'window_changed',
    'indicator_bounds_failed',
    'escape_unavailable',
    'indicator_timeout',
    'planning_failed',
    'action_failed',
    'discord_unverified',
    'discord_action_unverified',
    'discord_control_unresolved',
    'discord_current_composer_unavailable',
    'discord_current_composer_scan_incomplete',
    'discord_current_scope_unavailable',
    'discord_current_observation_truncated',
    'discord_current_composer_ambiguous',
    'discord_current_scope_changed',
    'discord_current_submission_unverified',
    'discord_current_draft_changed',
    'discord_current_draft_present',
    'discord_structured_step_required',
    'discord_completion_unverified',
    'steam_game_unverified',
    'youtube_recommendation_page_unverified',
    'youtube_recommendation_results_unverified',
    'youtube_recommendation_no_verified_videos',
    'plan_blocked',
    'owner_cancelled',
    'session_revoked',
    'timeout',
    'step_limit',
  ]),
};

export function isDiagnosticControlValue(key, value) {
  if (key === 'lastFailure') return isCallSetupFailure(value);
  if (key === 'computeDevice' || key === 'decoderDevice')
    return typeof value === 'string' && /^(?:cpu|cuda:\d{1,2})$/u.test(value);
  return (
    typeof value === 'string' &&
    Object.hasOwn(CONTROL_VALUES, key) &&
    CONTROL_VALUES[key].has(value)
  );
}

/** Diagnostics are technical state, never an extensible arbitrary-text dump. */
export function diagnosticState(value, key = '', depth = 0) {
  if (depth > 12) return '[DEPTH LIMIT]';
  if (key === 'receivedText' && typeof value === 'boolean') return value;
  if (['model', 'modelId'].includes(key) && typeof value === 'string')
    return diagnosticModelId(value) ?? '[PRIVATE TEXT OMITTED]';
  if (
    PRIVATE_FIELD.test(key) &&
    !(typeof value === 'number' && /(?:Tokens|Bytes|Count|Ms)$/i.test(key))
  )
    return '[PRIVATE DATA OMITTED]';
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    if (key === 'rendererModule' && rendererModules.has(value)) return value;
    const screenFailure = key === 'message' && screenStartupFailure.exec(value);
    if (screenFailure)
      return { event: 'screen-startup-failed', stage: screenFailure[1], name: screenFailure[2] };
    if (STATES.has(value) || ERRORS.has(value)) return value;
    if (isDiagnosticControlValue(key, value)) return value;
    if (
      /^(?:code|networkCode|startupStage|failureCode|errorCode|lastFailureCode)$/.test(key) &&
      /^(?:ASR_|VOICE_|CAPRI_|COMPUTER_|UND_ERR_|ERR_|E[A-Z]{3,})[A-Z0-9_]{0,72}$/.test(value)
    )
      return value;
    if (
      key === 'stage' &&
      ['connect', 'upstream', 'response', 'stream', 'probe', 'request'].includes(value)
    )
      return value;
    if (
      /^(?:language|configuredLanguage|interface|conversation|speech)$/.test(key) &&
      /^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(value)
    )
      return value;
    const record = privateLogRecord(value);
    if (record.code || record.exception || record.httpStatus) return record;
    return '[PRIVATE TEXT OMITTED]';
  }
  if (Array.isArray(value))
    return value.slice(0, 150).map((item) => diagnosticState(item, '', depth + 1));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .slice(0, 150)
        .map(([name, item]) => [name, diagnosticState(item, name, depth + 1)]),
    );
  return undefined;
}

// SPDX-License-Identifier: GPL-3.0-only
import { diagnosticModelId } from './technical-model-id.mjs';
const stages = new Set([
  'received',
  'chat_started',
  'model_start',
  'model_ready',
  'routing_start',
  'routing_ready',
  'intent_start',
  'intent_ready',
  'web_search_selection_start',
  'web_search_selection_ready',
  'web_search_retrieval_start',
  'web_search_retrieval_ready',
  'computer_outcome',
  'voice_control_session',
  'computer_intent_start',
  'computer_intent_ready',
  'model_computer_selected',
  'youtube_music_planning',
  'youtube_music_start',
  'youtube_music_result',
  'context_start',
  'context_ready',
  'gateway_dispatch',
  'gateway_compaction',
  'gateway_received',
  'gateway_first_delta',
  'gateway_finished',
  'provider_request',
  'provider_headers',
  'provider_first_token',
  'provider_first_content',
  'provider_finished',
  'provider_failed',
  'gateway_headers',
  'gateway_first_token',
  'empty_reply_retry',
  'repeated_reply_retry',
  'first_delta',
  'first_paint',
  'voice_text',
  'voice_queued',
  'voice_wait_expired',
  'voice_synthesis',
  'voice_audio',
  'completed',
  'failed',
  'cancelled',
]);
const computerReasons = new Set([
  'completed',
  'cancelled',
  'incomplete',
  'plan_blocked',
  'planning_failed',
  'initial_plan_invalid',
  'target_stale',
  'target_covered',
  'input_busy',
  'pointer_unavailable',
  'foreground_changed',
  'focus_denied',
  'window_changed',
  'indicator_bounds_failed',
  'escape_unavailable',
  'indicator_timeout',
  'action_failed',
  'stalled',
  'limit',
  'out_of_scope',
  'website_entry_required',
  'site_search_unverified',
  'invalid_arguments',
  'network',
  'loading',
  'not_applied',
  'needs_user',
  'challenge',
  'sign_in',
  'profile',
  'exact_control_clicked',
  'checkpoint_pending',
  'application_ambiguous',
  'application_not_found',
  'navigation_unverified',
  'youtube_recommendation_page_unverified',
  'youtube_recommendation_results_unverified',
  'youtube_recommendation_no_verified_videos',
  'steam_game_unverified',
  'started',
  'running',
  'unconfirmed',
  'not-installed',
  'client-unavailable',
  'unavailable',
  'no_progress',
]);
const computerPhases = new Set([
  'acting',
  'call-focus',
  'idle',
  'observing',
  'planning',
  'starting',
  'verifying',
]);
const computerFailureCodes = new Set([
  'COMPUTER_APPLICATION_UNAVAILABLE',
  'COMPUTER_BROWSER_WINDOW_UNVERIFIED',
  'COMPUTER_ESCAPE_UNAVAILABLE',
  'COMPUTER_FIELD_FOCUS_CHANGED',
  'COMPUTER_FIELD_STALE',
  'COMPUTER_FOREGROUND_CHANGED',
  'COMPUTER_FULLSCREEN_TOOLBAR',
  'COMPUTER_INDICATOR_BOUNDS_FAILED',
  'COMPUTER_INDICATOR_TIMEOUT',
  'COMPUTER_OBSERVATION_CHANGED',
  'COMPUTER_PLAN_HTTP',
  'COMPUTER_PLAN_JSON',
  'COMPUTER_PLAN_SCHEMA',
  'COMPUTER_PLAN_TIMEOUT',
  'COMPUTER_TARGET_COVERED',
  'COMPUTER_INPUT_BUSY',
  'COMPUTER_POINTER_CONFINED',
  'COMPUTER_POINTER_RECENTERED',
  'COMPUTER_POINTER_MOVED',
  'COMPUTER_TARGET_NOT_CLICKABLE',
  'COMPUTER_TARGET_STALE',
]);
const submissionReasons = new Set([
  'maintenance',
  'sign_in',
  'voice_training',
  'model_setup',
  'speech_installation',
  'shutting_down',
  'backend_unavailable',
  'busy',
  'skill_disabled',
  'internal',
]);
const responseFailureCodes = new Set([
  'CONTEXT_COMPACTION_FAILED',
  'CAPRI_CONTEXT_WINDOW_EXCEEDED',
  'CAPRI_MODEL_NOT_READY',
  'CAPRI_TOOL_LOOP',
  'CAPRI_TOOL_ENCODING',
  'CAPRI_REPLY_REPETITION',
  'CAPRI_NPU_REQUEST_FAILED',
  'CAPRI_NPU_CONNECTION_FAILED',
  'CAPRI_GATEWAY_HTTP_ERROR',
  'CAPRI_GATEWAY_STREAM_INVALID',
  'CAPRI_GATEWAY_EVENT_INVALID',
  'CAPRI_GATEWAY_REPORTED_ERROR',
  'CAPRI_GATEWAY_STREAM_INCOMPLETE',
  'CAPRI_GATEWAY_RESPONSE_EMPTY',
  'CAPRI_SPOTIFY_PLAN_HTTP_ERROR',
  'CAPRI_SPOTIFY_PLAN_INVALID',
]);
export const isResponseFailureCode = (code) => responseFailureCodes.has(code);
const replyDeadlineKinds = new Set(['first-text', 'tool', 'phase', 'turn']);
const youtubeMusicActions = new Set([
  'open',
  'search',
  'play',
  'start',
  'pause',
  'resume',
  'next',
  'previous',
  'volume',
  'status',
]);
const youtubeMusicResults = new Set([
  'ready',
  'opened',
  'search_opened',
  'playing',
  'resumed',
  'paused',
  'skipped',
  'previous',
  'volume_set',
  'disabled',
  'unsupported',
  'tab_not_found',
  'ambiguous_tab',
  'no_results',
  'collection_unavailable',
  'ambiguous_collection',
  'player_unavailable',
  'helper_unavailable',
  'browser_open_failed',
  'playback_unverified',
  'control_unavailable',
  'tab_control_unavailable',
  'search_input_unavailable',
  'control_unverified',
  'error',
]);
const counters = new Set([
  'contextShift',
  'truncate',
  'toolCount',
  'toolSchemaCharacters',
  'reasoningCharactersBeforeText',
  'threadCount',
  'batchSize',
  'gpuLayers',
  'predictTokens',
  'thinking',
  'linked',
  'availableRamBytes',
  'residentBytes',
  'residentGpuBytes',
  'residentContextTokens',
  'elapsedMs',
  'durationMs',
  'inputCharacters',
  'systemCharacters',
  'userCharacters',
  'assistantCharacters',
  'toolResultCharacters',
  'imageCount',
  'contextCharacters',
  'historyMessages',
  'messageCount',
  'payloadBytes',
  'outputCharacters',
  'contextTokens',
  'promptTokens',
  'processedPromptTokens',
  'cachedPromptTokens',
  'activeTranscriptBytes',
  'maxActiveTranscriptBytes',
  'projectedPromptTokens',
  'thresholdTokens',
  'outputTokens',
  'loadMs',
  'promptEvalMs',
  'evalMs',
  'totalMs',
  'rendererElapsedMs',
  'cold',
  'speechCharacters',
  'requestMs',
  'tokenMs',
  'decoderMs',
  'streaming',
  'status',
]);
export const timingId = (value) =>
  typeof value === 'string' &&
  /^[a-f0-9-]{36}$/i.test(value) &&
  value
    .split('-')
    .map((x) => x.length)
    .join() === '8,4,4,4,12';

/** This is an explicit technical schema, never a generic object or prose logger. */
export function responseTimingRecord(value) {
  if (
    !value ||
    value.event !== 'response-timing' ||
    !timingId(value.traceId) ||
    !['desktop', 'gateway', 'provider', 'renderer'].includes(value.source) ||
    !stages.has(value.stage)
  )
    return undefined;
  const result = {
    schemaVersion: 1,
    event: 'response-timing',
    traceId: value.traceId,
    source: value.source,
    stage: value.stage,
  };
  if (timingId(value.requestId)) result.requestId = value.requestId;
  const modelId = diagnosticModelId(value.modelId);
  if (modelId) result.modelId = modelId;
  if (
    typeof value.time === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.time)
  )
    result.time = value.time;
  for (const key of counters)
    if (Number.isFinite(value[key]) && value[key] >= 0 && value[key] <= 1e12)
      result[key] = Math.round(value[key] * 1000) / 1000;
  if (
    value.stage === 'voice_audio' &&
    value.source === 'desktop' &&
    typeof value.voiceDevice === 'string' &&
    /^(?:cpu|cuda:\d{1,2})$/u.test(value.voiceDevice)
  ) {
    result.voiceDevice = value.voiceDevice;
    if (value.voiceDevice !== 'cpu') {
      for (const key of ['voiceGpuAllocatedMiB', 'voiceGpuReservedMiB', 'voiceGpuPeakReservedMiB'])
        if (Number.isFinite(value[key]) && value[key] >= 0 && value[key] < 1e7)
          result[key] = Math.round(value[key] * 10) / 10;
    }
  }
  if (
    value.stage === 'gateway_compaction' &&
    value.source === 'gateway' &&
    ['tokens', 'transcript_bytes'].includes(value.compactionTrigger)
  )
    result.compactionTrigger = value.compactionTrigger;
  if (
    value.source === 'provider' &&
    value.stage === 'provider_headers' &&
    value.status === 400 &&
    ['context_limit', 'request_rejected', 'bridge_validation'].includes(value.reason)
  )
    result.reason = value.reason;
  if (value.stage === 'failed' && value.source === 'desktop') {
    if (submissionReasons.has(value.reason)) result.reason = value.reason;
    if (isResponseFailureCode(value.failureCode)) result.failureCode = value.failureCode;
    if (Number.isInteger(value.httpStatus) && value.httpStatus >= 400 && value.httpStatus <= 599)
      result.httpStatus = value.httpStatus;
    if (replyDeadlineKinds.has(value.replyDeadlineKind)) {
      result.replyDeadlineKind = value.replyDeadlineKind;
      if (
        Number.isInteger(value.replyDeadlineMs) &&
        value.replyDeadlineMs > 0 &&
        value.replyDeadlineMs <= 600000
      )
        result.replyDeadlineMs = value.replyDeadlineMs;
    }
  }
  if (value.stage === 'youtube_music_start' && youtubeMusicActions.has(value.action)) {
    result.action = value.action;
    if (['album', 'playlist', 'library_album', 'library_playlist'].includes(value.collection))
      result.collection = value.collection;
  }
  if (value.stage === 'youtube_music_result') {
    if (youtubeMusicResults.has(value.reason)) result.reason = value.reason;
    if (['tab_control_unavailable', 'search_input_unavailable'].includes(value.fallbackReason))
      result.fallbackReason = value.fallbackReason;
  }
  if (value.stage === 'voice_control_session') {
    for (const key of [
      'command',
      'completed',
      'empty',
      'ignored',
      'echo',
      'asr_recovered',
      'asr_retry_empty',
      'intent_invalid',
      'intent_timeout',
      'visionFailed',
      'visionEmpty',
      'planInvalidSchema',
      'planInvalidJson',
      'voice_interrupt',
    ]) {
      if (Number.isSafeInteger(value[key]) && value[key] > 0)
        result[key] = Math.min(value[key], 9999);
    }
    if (typeof value.ready === 'boolean') result.ready = value.ready;
  }
  if (value.stage === 'computer_outcome') {
    if (
      [
        'COMPUTER_PLAN_CONFLICT',
        'COMPUTER_PLAN_METADATA',
        'COMPUTER_PLAN_CHECKPOINTS',
        'COMPUTER_PLAN_PROOF_LIST',
        'COMPUTER_PLAN_PROOF_ID',
        'COMPUTER_PLAN_RESERVED_OUTCOME',
        'COMPUTER_PLAN_PROOF_MISSING',
        'COMPUTER_PLAN_COMPLETED_CHANGED',
        'COMPUTER_PLAN_OUTCOME_CHANGED',
        'COMPUTER_PLAN_CHECKPOINT_LIMIT',
        'COMPUTER_PLAN_REVISION_LIMIT',
      ].includes(value.planIssue)
    )
      result.planIssue = value.planIssue;
    for (const key of ['nativeReads', 'visionCalls'])
      if (Number.isSafeInteger(value[key]) && value[key] > 0)
        result[key] = Math.min(value[key], 100);
    if (value.visualFallback === true) result.visualFallback = true;
    if (['target', 'proof', 'missing', 'argument', 'action', 'extra'].includes(value.schemaIssue))
      result.schemaIssue = value.schemaIssue;
    if (['black_retry', 'black_unavailable', 'repainted'].includes(value.frameIssue))
      result.frameIssue = value.frameIssue;
    if (computerReasons.has(value.reason)) result.reason = value.reason;
    if (computerPhases.has(value.phase)) result.phase = value.phase;
    if (computerFailureCodes.has(value.failureCode)) result.failureCode = value.failureCode;
    if (Number.isInteger(value.httpStatus) && value.httpStatus >= 400 && value.httpStatus <= 599)
      result.httpStatus = value.httpStatus;
    if (value.outlineFallback === true) result.outlineFallback = true;
    for (const key of ['steps', 'completedCheckpoints', 'remainingCheckpoints'])
      if (Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= 100)
        result[key] = value[key];
  }
  return result;
}

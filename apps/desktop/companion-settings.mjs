// SPDX-License-Identifier: GPL-3.0-only
import { GLITCH_DEFAULTS, validateGlitchSettings } from './renderer/glitch-settings.mjs';
import { MOTION_DEFAULTS, validateMotionSettings } from './renderer/motion-settings.mjs';
import {
  DRAG_LIGHTNING_COLOR,
  TELEPORT_EFFECT_DEFAULTS,
  validTeleportEffect,
} from './renderer/teleport-effects.mjs';
import { THEME_DEFAULTS, validateInterfaceTheme } from './renderer/interface-theme.mjs';
import {
  DEFAULT_RESOURCE_GRAPHS,
  DEFAULT_RESOURCE_METERS,
  RESOURCE_REFRESH_INTERVALS,
  validateResourceMetrics,
} from './renderer/resource-metrics.mjs';
export const DEFAULT_WILD_WORK_PROCESSES = Object.freeze([
  'winword',
  'excel',
  'powerpnt',
  'onenote',
  'acrobat',
  'foxitreader',
  'sumatrapdf',
  'notion',
  'obsidian',
  'anki',
  'code',
  'devenv',
  'idea64',
  'pycharm64',
  'webstorm64',
  'clion64',
  'rstudio',
  'matlab',
]);

function normalizeWildProcess(name) {
  return name.toLowerCase().replace(/(.+)\.exe$/u, '$1');
}

function validateWildProcessList(list) {
  if (
    !Array.isArray(list) ||
    list.length > 40 ||
    !list.every((entry) => typeof entry === 'string' && /^[a-z0-9_.-]{1,60}$/i.test(entry))
  )
    throw new Error('Invalid companion settings');
  return [...new Set(list.map(normalizeWildProcess))];
}

export const COMPANION_DEFAULTS = Object.freeze({
  ...GLITCH_DEFAULTS,
  ...MOTION_DEFAULTS,
  windowLayout: 'vertical',
  horizontalMonitorPosition: 'between',
  expandOnReply: true,
  replyAnimation: false,
  replyAutoHide: true,
  replyAutoHideSeconds: 8,
  detachedStyle: 'character',
  minimizedChip: true,
  restoreFromTrayOnWake: true,
  wakeSound: 'tone',
  wakePhrase: 'Listening.',
  wakeVolume: 0.7,
  followUp: true,
  followUpAfterAnyReply: true,
  followUpSeconds: 12,
  conversationMode: false,
  microphoneOnStart: false,
  freshContext: false,
  unrestrictedConversation: false,
  wildCloseAiTabs: false,
  wildDesktopPranks: false,
  wildInputPranks: false,
  wildInputPrankIntervalSeconds: 300,
  wildInputProcessAwareness: false,
  wildInputTriggerMode: 'games_and_idle',
  wildInputGameProcesses: Object.freeze([]),
  wildInputWorkProcesses: DEFAULT_WILD_WORK_PROCESSES,
  wakeOnReminder: true,
  memoryMonitor: true,
  processGraphs: true,
  graphMetrics: DEFAULT_RESOURCE_GRAPHS,
  meterMetrics: DEFAULT_RESOURCE_METERS,
  memoryStyle: 'rings',
  memoryIntervalSeconds: 3,
  ...TELEPORT_EFFECT_DEFAULTS,
  teleportSound: 'spark',
  avatarTapGapSeconds: 10,
  avatarSnapRadius: 36,
  avatarRoaming: false,
  avatarRoamCursorPranks: false,
  avatarRoamMonitors: 'current',
  avatarRoamIntervalSeconds: 120,
  avatarDragTether: true,
  avatarDragTetherColor: DRAG_LIGHTNING_COLOR,
  avatarDragTetherIntensity: 45,
  avatarDragTetherChaos: 55,
  avatarDragTetherDeadZone: 30,
  interfaceTheme: THEME_DEFAULTS,
});
export function validateCompanionSettings(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some(
      (key) => key !== 'buttonFeedback' && !Object.hasOwn(COMPANION_DEFAULTS, key),
    )
  )
    throw new Error('Invalid companion settings');
  const next = { ...COMPANION_DEFAULTS, ...value };
  if (next.teleportStyle === 'afterimage') next.teleportStyle = 'sandevistan';
  // Older profiles stored this preference. Button feedback is now always on.
  delete next.buttonFeedback;
  next.interfaceTheme = validateInterfaceTheme(next.interfaceTheme);
  next.graphMetrics = validateResourceMetrics(next.graphMetrics);
  next.meterMetrics = validateResourceMetrics(next.meterMetrics);
  next.wildInputGameProcesses = validateWildProcessList(next.wildInputGameProcesses);
  next.wildInputWorkProcesses = validateWildProcessList(next.wildInputWorkProcesses);
  validateGlitchSettings(next);
  validateMotionSettings(next);
  if (
    !['vertical', 'horizontal'].includes(next.windowLayout) ||
    !['between', 'right'].includes(next.horizontalMonitorPosition) ||
    !['tone', 'file', 'voice', 'off'].includes(next.wakeSound) ||
    !['Listening.', 'Yes, choom.', 'Mhm?'].includes(next.wakePhrase) ||
    !Number.isFinite(next.wakeVolume) ||
    next.wakeVolume < 0 ||
    next.wakeVolume > 1 ||
    typeof next.followUp !== 'boolean' ||
    typeof next.followUpAfterAnyReply !== 'boolean' ||
    typeof next.conversationMode !== 'boolean' ||
    typeof next.microphoneOnStart !== 'boolean' ||
    typeof next.freshContext !== 'boolean' ||
    typeof next.unrestrictedConversation !== 'boolean' ||
    typeof next.wildCloseAiTabs !== 'boolean' ||
    typeof next.wildDesktopPranks !== 'boolean' ||
    typeof next.wildInputPranks !== 'boolean' ||
    !Number.isInteger(next.wildInputPrankIntervalSeconds) ||
    next.wildInputPrankIntervalSeconds < 30 ||
    next.wildInputPrankIntervalSeconds > 7200 ||
    typeof next.wildInputProcessAwareness !== 'boolean' ||
    !['games_only', 'games_and_idle'].includes(next.wildInputTriggerMode) ||
    typeof next.wakeOnReminder !== 'boolean' ||
    typeof next.expandOnReply !== 'boolean' ||
    typeof next.replyAnimation !== 'boolean' ||
    typeof next.replyAutoHide !== 'boolean' ||
    typeof next.minimizedChip !== 'boolean' ||
    !['character', 'dialogue'].includes(next.detachedStyle) ||
    !Number.isInteger(next.replyAutoHideSeconds) ||
    next.replyAutoHideSeconds < 2 ||
    next.replyAutoHideSeconds > 60 ||
    typeof next.restoreFromTrayOnWake !== 'boolean' ||
    typeof next.memoryMonitor !== 'boolean' ||
    typeof next.processGraphs !== 'boolean' ||
    !validTeleportEffect(next) ||
    !['off', 'spark', 'thunder', 'pulse'].includes(next.teleportSound) ||
    !Number.isInteger(next.avatarTapGapSeconds) ||
    next.avatarTapGapSeconds < 1 ||
    next.avatarTapGapSeconds > 15 ||
    !Number.isInteger(next.avatarSnapRadius) ||
    next.avatarSnapRadius < 12 ||
    next.avatarSnapRadius > 100 ||
    typeof next.avatarDragTether !== 'boolean' ||
    typeof next.avatarDragTetherColor !== 'string' ||
    !/^#[\da-f]{6}$/i.test(next.avatarDragTetherColor) ||
    typeof next.avatarRoaming !== 'boolean' ||
    typeof next.avatarRoamCursorPranks !== 'boolean' ||
    !['current', 'any', 'pointer'].includes(next.avatarRoamMonitors) ||
    !Number.isInteger(next.avatarRoamIntervalSeconds) ||
    next.avatarRoamIntervalSeconds < 30 ||
    next.avatarRoamIntervalSeconds > 1800 ||
    !Number.isInteger(next.avatarDragTetherIntensity) ||
    next.avatarDragTetherIntensity < 0 ||
    next.avatarDragTetherIntensity > 100 ||
    !Number.isInteger(next.avatarDragTetherChaos) ||
    next.avatarDragTetherChaos < 0 ||
    next.avatarDragTetherChaos > 100 ||
    !Number.isInteger(next.avatarDragTetherDeadZone) ||
    next.avatarDragTetherDeadZone < 0 ||
    next.avatarDragTetherDeadZone > 120 ||
    !['bars', 'rings'].includes(next.memoryStyle) ||
    !RESOURCE_REFRESH_INTERVALS.includes(next.memoryIntervalSeconds) ||
    !Number.isInteger(next.followUpSeconds) ||
    next.followUpSeconds < 5 ||
    next.followUpSeconds > 30
  )
    throw new Error('Invalid companion settings');
  return next;
}

export function monitorDisplayChange(settings, mode) {
  if (mode === 'toggle')
    return settings.processGraphs
      ? { processGraphs: false, memoryMonitor: true }
      : { processGraphs: true };
  if (mode === 'off') return { processGraphs: false, memoryMonitor: false };
  if (mode === 'graphs') return { processGraphs: true };
  if (mode === 'rings' || mode === 'bars')
    return { processGraphs: false, memoryMonitor: true, memoryStyle: mode };
  throw new Error('Invalid monitor display');
}

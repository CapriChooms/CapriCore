// SPDX-License-Identifier: GPL-3.0-only
import { GLITCH_DEFAULTS, validateGlitchSettings } from './renderer/glitch-settings.mjs';
import { MOTION_DEFAULTS, validateMotionSettings } from './renderer/motion-settings.mjs';
import { INTERFACE_FRAME_LIMITS } from './renderer/interface-animation.mjs';
import {
  defaultTeleportSound,
  DRAG_TETHER_DEFAULTS,
  dragLightningSettings,
  TELEPORT_EFFECT_DEFAULTS,
  validDragLightning,
  validTeleportEffect,
} from './renderer/teleport-effects.mjs';
import {
  normalizeInterfaceThemePresets,
  THEME_DEFAULTS,
  validateInterfaceTheme,
} from './renderer/interface-theme.mjs';
import { AVATAR_COLOR_DEFAULTS, validateAvatarColors } from './renderer/avatar-colors.mjs';
import { AVATAR_SIZE_PERCENT, JOHNNY_DESKTOP_SIZE_PERCENT } from './avatar-size.mjs';
import { validateAbbreviations } from './language-lexicon.mjs';
import { REPLY_SPACE, REPLY_SPACE_MIN, REPLY_SPACE_MAX } from './renderer/reply-geometry.mjs';
import { HOLIDAY_LIGHT_EFFECT_DEFAULTS } from './renderer/holiday-decor.mjs';
import { TELEPORT_SOUND_PRESETS } from './renderer/avatar-teleport-sound.mjs';
import {
  DEFAULT_RESOURCE_GRAPHS,
  DEFAULT_RESOURCE_METERS,
  RESOURCE_REFRESH_INTERVALS,
  validateResourceMetrics,
} from './renderer/resource-metrics.mjs';
export const HOLIDAY_LIGHT_MODES = Object.freeze(['steady', 'twinkle', 'chase', 'aurora', 'music']);

export const COMPANION_DEFAULTS = Object.freeze({
  ...GLITCH_DEFAULTS,
  ...MOTION_DEFAULTS,
  windowLayout: 'vertical',
  horizontalMonitorPosition: 'between',
  showToolbarModel: true,
  showToolbarContext: true,
  interfaceAnimationSync: true,
  interfaceAnimationFps: 60,
  holidayLights: true,
  holidaySantaHat: true,
  holidayLightMode: 'twinkle',
  holidayLightBrightness: 70,
  ...HOLIDAY_LIGHT_EFFECT_DEFAULTS,
  holidayLightSpeed: 100,
  holidaySnow: true,
  holidaySnowIntensity: 45,
  holidaySnowSpeed: 100,
  holidaySnowSize: 100,
  expandOnReply: true,
  replyAnimation: false,
  replyBubbleHeight: REPLY_SPACE,
  replyAutoHide: true,
  replyAutoHideSeconds: 8,
  detachedStyle: 'character',
  minimizedChip: true,
  floatingStatus: true,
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
  conversationAbbreviations: Object.freeze({}),
  unrestrictedConversation: false,
  wildCloseAiTabs: false,
  wildDesktopPranks: false,
  wakeOnReminder: true,
  memoryMonitor: true,
  processGraphs: true,
  graphMetrics: DEFAULT_RESOURCE_GRAPHS,
  meterMetrics: DEFAULT_RESOURCE_METERS,
  memoryStyle: 'rings',
  memoryIntervalSeconds: 3,
  ...TELEPORT_EFFECT_DEFAULTS,
  teleportSound: defaultTeleportSound(),
  avatarTapGapSeconds: 10,
  avatarSnapRadius: 36,
  avatarRoaming: false,
  avatarRoamWindowEdges: false,
  avatarRoamCursorPranks: false,
  avatarRoamMonitors: 'current',
  avatarRoamIntervalSeconds: 120,
  ...DRAG_TETHER_DEFAULTS,
  interfaceTheme: THEME_DEFAULTS,
  interfaceThemePresets: Object.freeze([]),
  interfaceThemePresetId: '',
  avatarColors: AVATAR_COLOR_DEFAULTS,
  avatarSizePercent: AVATAR_SIZE_PERCENT.default,
  johnnyDesktopSizePercent: JOHNNY_DESKTOP_SIZE_PERCENT.default,
});
const integerBetween = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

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
  const next = { ...COMPANION_DEFAULTS, ...dragLightningSettings(value), ...value };
  if (next.teleportStyle === 'afterimage') next.teleportStyle = 'sandevistan';
  // Older profiles stored this preference. Button feedback is now always on.
  delete next.buttonFeedback;
  next.interfaceTheme = validateInterfaceTheme(next.interfaceTheme);
  next.interfaceThemePresets = normalizeInterfaceThemePresets(next.interfaceThemePresets);
  const savedTheme = next.interfaceThemePresets.find(
    ({ id }) => id === next.interfaceThemePresetId,
  );
  next.interfaceThemePresetId = savedTheme?.id ?? '';
  if (savedTheme) next.interfaceTheme = { ...savedTheme.value };
  next.avatarColors = validateAvatarColors(next.avatarColors);
  next.conversationAbbreviations = validateAbbreviations(next.conversationAbbreviations);
  next.graphMetrics = validateResourceMetrics(next.graphMetrics);
  next.meterMetrics = validateResourceMetrics(next.meterMetrics);
  validateGlitchSettings(next);
  validateMotionSettings(next);
  if (
    !['vertical', 'horizontal'].includes(next.windowLayout) ||
    !['between', 'right'].includes(next.horizontalMonitorPosition) ||
    typeof next.showToolbarModel !== 'boolean' ||
    typeof next.showToolbarContext !== 'boolean' ||
    typeof next.interfaceAnimationSync !== 'boolean' ||
    !INTERFACE_FRAME_LIMITS.includes(next.interfaceAnimationFps) ||
    typeof next.holidayLights !== 'boolean' ||
    typeof next.holidaySantaHat !== 'boolean' ||
    !HOLIDAY_LIGHT_MODES.includes(next.holidayLightMode) ||
    !integerBetween(next.holidayLightBrightness, 0, 100) ||
    !integerBetween(next.holidayLightBloom, 0, 100) ||
    !integerBetween(next.holidayLightGlare, 0, 100) ||
    !integerBetween(next.holidayLightSpeed, 25, 200) ||
    typeof next.holidaySnow !== 'boolean' ||
    !integerBetween(next.holidaySnowIntensity, 0, 100) ||
    !integerBetween(next.holidaySnowSpeed, 25, 200) ||
    !integerBetween(next.holidaySnowSize, 50, 150) ||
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
    typeof next.wakeOnReminder !== 'boolean' ||
    typeof next.expandOnReply !== 'boolean' ||
    typeof next.replyAnimation !== 'boolean' ||
    !Number.isInteger(next.replyBubbleHeight) ||
    next.replyBubbleHeight < REPLY_SPACE_MIN ||
    next.replyBubbleHeight > REPLY_SPACE_MAX ||
    typeof next.replyAutoHide !== 'boolean' ||
    typeof next.minimizedChip !== 'boolean' ||
    typeof next.floatingStatus !== 'boolean' ||
    !['character', 'dialogue'].includes(next.detachedStyle) ||
    !Number.isInteger(next.replyAutoHideSeconds) ||
    next.replyAutoHideSeconds < 2 ||
    next.replyAutoHideSeconds > 60 ||
    typeof next.restoreFromTrayOnWake !== 'boolean' ||
    typeof next.memoryMonitor !== 'boolean' ||
    typeof next.processGraphs !== 'boolean' ||
    !validTeleportEffect(next) ||
    !validDragLightning(next) ||
    (next.teleportSound !== 'off' && !TELEPORT_SOUND_PRESETS.includes(next.teleportSound)) ||
    !Number.isInteger(next.avatarSizePercent) ||
    next.avatarSizePercent < AVATAR_SIZE_PERCENT.min ||
    next.avatarSizePercent > AVATAR_SIZE_PERCENT.max ||
    !integerBetween(
      next.johnnyDesktopSizePercent,
      JOHNNY_DESKTOP_SIZE_PERCENT.min,
      JOHNNY_DESKTOP_SIZE_PERCENT.max,
    ) ||
    !Number.isInteger(next.avatarTapGapSeconds) ||
    next.avatarTapGapSeconds < 1 ||
    next.avatarTapGapSeconds > 15 ||
    !Number.isInteger(next.avatarSnapRadius) ||
    next.avatarSnapRadius < 12 ||
    next.avatarSnapRadius > 100 ||
    typeof next.avatarDragTether !== 'boolean' ||
    !['auto', 'classic', 'realistic'].includes(next.avatarDragTetherStyle) ||
    typeof next.avatarDragTetherColor !== 'string' ||
    !/^#[\da-f]{6}$/i.test(next.avatarDragTetherColor) ||
    typeof next.avatarRoaming !== 'boolean' ||
    typeof next.avatarRoamWindowEdges !== 'boolean' ||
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

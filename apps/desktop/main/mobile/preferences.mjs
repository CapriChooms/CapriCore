// SPDX-License-Identifier: GPL-3.0-only
import { COMPANION_DEFAULTS as defaults, HOLIDAY_LIGHT_MODES } from '../../companion-settings.mjs';
import {
  DRAG_LIGHTNING_RANGES,
  TELEPORT_LIGHTNING_RANGES,
  SANDEVISTAN_RANGES,
  TELEPORT_TRAVEL_RANGE,
} from '../../renderer/teleport-effects.mjs';
import { TELEPORT_SOUND_PRESETS } from '../../renderer/avatar-teleport-sound.mjs';
import { AVATAR_SIZE_PERCENT, JOHNNY_DESKTOP_SIZE_PERCENT } from '../../avatar-size.mjs';
import { REPLY_SPACE_MIN, REPLY_SPACE_MAX } from '../../renderer/reply-geometry.mjs';
import { RESOURCE_REFRESH_INTERVALS } from '../../renderer/resource-metrics.mjs';

const range = (min, max) => ({ min, max });
const flags = [
  'expandOnReply',
  'replyAutoHide',
  'replyAnimation',
  'holidayLights',
  'holidaySnow',
  'avatarDragTether',
  'avatarDragTetherReducedFlash',
  'teleportReducedFlash',
  'showToolbarContext',
  'showToolbarModel',
  'memoryMonitor',
  'processGraphs',
  'interfaceAnimationSync',
  'minimizedChip',
  'floatEnabled',
  'glitchEnabled',
  'glitchEvents',
  'avatarRoaming',
  'avatarRoamWindowEdges',
];
export const mobileFields = Object.freeze({
  ...Object.fromEntries(flags.map((k) => [k, { flag: true }])),
  ...DRAG_LIGHTNING_RANGES,
  ...TELEPORT_LIGHTNING_RANGES,
  ...SANDEVISTAN_RANGES,
  teleportTravelMs: TELEPORT_TRAVEL_RANGE,
  teleportColor: { color: true },
  teleportSound: { choices: ['off', ...TELEPORT_SOUND_PRESETS] },
  avatarDragTetherColor: { color: true },
  avatarDragTetherGlowColor: { color: true },
  avatarDragTetherDeadZone: range(0, 120),
  avatarDragTetherIntensity: range(0, 100),
  avatarDragTetherChaos: range(0, 100),
  avatarSizePercent: AVATAR_SIZE_PERCENT,
  johnnyDesktopSizePercent: JOHNNY_DESKTOP_SIZE_PERCENT,
  avatarSnapRadius: range(12, 100),
  avatarTapGapSeconds: range(1, 15),
  replyAutoHideSeconds: range(2, 60),
  holidayLightBrightness: range(0, 100),
  holidayLightBloom: range(0, 100),
  holidayLightGlare: range(0, 100),
  holidayLightSpeed: range(25, 200),
  holidaySnowSpeed: range(25, 200),
  holidaySnowSize: range(50, 150),
  holidaySnowIntensity: range(0, 100),
  holidayLightMode: { choices: HOLIDAY_LIGHT_MODES },
  teleportStyle: { choices: ['auto', 'lightning', 'sandevistan', 'digital'] },
  avatarDragTetherStyle: { choices: ['auto', 'classic', 'realistic'] },
  windowLayout: { choices: ['vertical', 'horizontal'] },
  horizontalMonitorPosition: { choices: ['between', 'right'] },
  detachedStyle: { choices: ['character', 'dialogue'] },
  replyBubbleHeight: range(REPLY_SPACE_MIN, REPLY_SPACE_MAX),
  floatAmplitude: range(0, 24),
  floatPeriodSeconds: range(4, 30),
  glitchStrength: range(0, 100),
  glitchIntervalSeconds: range(10, 120),
  avatarRoamMonitors: { choices: ['current', 'any', 'pointer'] },
  avatarRoamIntervalSeconds: range(30, 1800),
  memoryStyle: { choices: ['bars', 'rings'] },
  memoryIntervalSeconds: range(RESOURCE_REFRESH_INTERVALS[0], RESOURCE_REFRESH_INTERVALS.at(-1)),
});
export function mobileSchema() {
  return Object.fromEntries(
    Object.entries(mobileFields).map(([field, spec]) => [
      field,
      { ...spec, defaultValue: defaults[field] },
    ]),
  );
}
export function fieldPatch(change) {
  const { field, value } = change;
  if (
    typeof field !== 'string' ||
    !Object.hasOwn(mobileFields, field) ||
    Object.keys(change).length !== 2
  )
    throw Error();
  const { min, max, step = 1, choices, flag, color } = mobileFields[field];
  if (change.reset === true) return { [field]: defaults[field] };
  if (
    flag
      ? typeof value !== 'boolean'
      : color
        ? typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)
        : choices
          ? !choices.includes(value)
          : !Number.isInteger(value) || value < min || value > max || (value - min) % step
  )
    throw Error();
  return { [field]: value };
}

// SPDX-License-Identifier: GPL-3.0-only

export const AVATAR_SIZE_PERCENT = Object.freeze({ min: 60, max: 175, step: 5, default: 100 });
export const JOHNNY_DESKTOP_SIZE_PERCENT = Object.freeze({
  min: 60,
  max: 250,
  step: 5,
  default: 150,
});

export function desktopAvatarSizePercent(characterId, settings) {
  return characterId === 'johnny'
    ? (settings?.johnnyDesktopSizePercent ?? JOHNNY_DESKTOP_SIZE_PERCENT.default)
    : (settings?.avatarSizePercent ?? AVATAR_SIZE_PERCENT.default);
}

// Typical 1080p work area after subtracting the taskbar. Using the shorter
// logical side also keeps the proportion consistent on portrait displays.
const referenceWorkAreaSide = 1040;

export function avatarDisplayScale(workArea) {
  const side = Math.min(workArea?.width, workArea?.height);
  return Number.isFinite(side) && side > 0 ? side / referenceWorkAreaSide : 1;
}

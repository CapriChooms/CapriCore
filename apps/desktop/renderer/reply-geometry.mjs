// SPDX-License-Identifier: GPL-3.0-only
export const REPLY_SPACE = 148;
export const REPLY_SPACE_MIN = 88;
export const REPLY_SPACE_MAX = 300;
export const MIN_COMPACT_HEIGHT = 300;

export function clampReplySpace(value) {
  return Math.min(REPLY_SPACE_MAX, Math.max(REPLY_SPACE_MIN, Math.round(value)));
}

export function compactReplyHeight(height, reserved = REPLY_SPACE) {
  return Math.min(height, Math.max(MIN_COMPACT_HEIGHT, height - reserved));
}

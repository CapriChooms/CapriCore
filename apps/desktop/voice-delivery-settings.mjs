// SPDX-License-Identifier: GPL-3.0-only

export const VOICE_DELIVERY_DEFAULTS = Object.freeze({ mode: 'stream' });

export function validateVoiceDeliverySettings(value) {
  const mode = value?.mode;
  if (!['stream', 'buffered', 'synchronized'].includes(mode))
    throw new Error('Invalid Breeze playback mode.');
  return { mode };
}

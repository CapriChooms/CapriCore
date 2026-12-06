// SPDX-License-Identifier: GPL-3.0-only
export const SCREEN_PERMISSION_MESSAGE =
  'macOS blocked screen recording. Allow CapriCore in System Settings → Privacy & Security → Screen & System Audio Recording, then restart Capri.';
export const SCREEN_PORTAL_MESSAGE =
  'The desktop did not share a screen. Choose a screen in the screen sharing dialog, which may be behind Capri, then try again.';

/** The user-facing text for a failed source listing, from an IPC error. */
export function screenSourcesError(error) {
  const message = String(error?.message ?? '');
  return (
    [SCREEN_PERMISSION_MESSAGE, SCREEN_PORTAL_MESSAGE].find((text) => message.includes(text)) ??
    'Screen sources could not be listed.'
  );
}

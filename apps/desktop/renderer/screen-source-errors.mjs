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

export const IMAGE_WARNING = 'The active model cannot read images or video frames.';
export const API_IMAGE_WARNING = 'Enable vision for a compatible API model before sharing images.';

/** IPC may wrap a safe application message; never display arbitrary provider bodies. */
export function screenImageWarning(value) {
  const message = String(value?.message ?? value ?? '').replace(
    /^Error invoking remote method 'capri:[a-z-]+': (?:Error: )?/,
    '',
  );
  return [IMAGE_WARNING, API_IMAGE_WARNING].includes(message) ? message : null;
}

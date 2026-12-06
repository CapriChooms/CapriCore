// SPDX-License-Identifier: GPL-3.0-only
import {
  SCREEN_PERMISSION_MESSAGE,
  SCREEN_PORTAL_MESSAGE,
} from './renderer/screen-source-errors.mjs';

/**
 * Bounds desktop source discovery. On a Wayland session Chromium waits for the
 * screen sharing portal, which never answers if its dialog is dismissed or hidden.
 * macOS denies screen recording without a prompt until the user allows it.
 */
export function boundedScreenSources(
  getSources,
  { platform = process.platform, permission = () => 'granted', timeoutMs = 20000 } = {},
) {
  let pending = null;
  const sourceTimeout = () =>
    Object.assign(
      new Error(platform === 'linux' ? SCREEN_PORTAL_MESSAGE : 'Screen sources could not be listed.'),
      { code: 'CAPRI_SCREEN_SOURCES_TIMEOUT' },
    );
  return async (options) => {
    if (platform === 'darwin' && ['denied', 'restricted'].includes(permission()))
      throw Object.assign(new Error(SCREEN_PERMISSION_MESSAGE), {
        code: 'CAPRI_SCREEN_PERMISSION',
      });
    // Keep incompatible source types and previews out of a shared portal response.
    const key = platform === 'linux' ? JSON.stringify(options) : null;
    if (pending && pending.key !== key) throw sourceTimeout();
    const request = pending ?? { key };
    if (!request.result) {
      request.result = Promise.resolve()
        .then(() => getSources(options))
        .catch((error) => {
          // A transient Windows enumeration failure must not revoke a live
          // selection. Retry the same lookup within the original time limit.
          if (platform !== 'win32' || request.timedOut) throw error;
          return getSources(options);
        })
        .finally(() => {
          if (pending === request) pending = null;
        });
      if (key !== null) pending = request;
    }
    let timer;
    try {
      return await Promise.race([
        request.result,
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            request.timedOut = true;
            // A manual retry must be able to open a new request after a stuck portal.
            if (pending === request) pending = null;
            reject(sourceTimeout());
          }, timeoutMs);
          timer.unref?.();
        }),
      ]);
    } catch (error) {
      if (platform === 'darwin' && error?.code !== 'CAPRI_SCREEN_SOURCES_TIMEOUT')
        throw Object.assign(new Error(SCREEN_PERMISSION_MESSAGE, { cause: error }), {
          code: 'CAPRI_SCREEN_PERMISSION',
        });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
}

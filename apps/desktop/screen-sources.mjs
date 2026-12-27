// SPDX-License-Identifier: GPL-3.0-only
import {
  SCREEN_PERMISSION_MESSAGE,
  SCREEN_PORTAL_MESSAGE,
} from './renderer/screen-source-errors.mjs';

export const screenPermissionStates = new Set([
  'not-determined',
  'granted',
  'denied',
  'restricted',
  'unknown',
]);

export function isWaylandSession(platform = process.platform) {
  return (
    platform === 'linux' &&
    (process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY))
  );
}

export async function chooseWaylandSourceType(show, translate) {
  const { response } = await show({
    title: translate('Screen observation'),
    message: translate('Choose a window or monitor…'),
    buttons: ['Monitor', 'Window', 'Refresh sources', 'Cancel'].map(translate),
    defaultId: 0,
    cancelId: 3,
    noLink: true,
  });
  return ['screen', 'window', 'both'][response] ?? null;
}

/**
 * Bounds desktop source discovery. On a Wayland session Chromium waits for the
 * screen sharing portal, which never answers if its dialog is dismissed or hidden.
 * macOS denies screen recording without a prompt until the user allows it.
 */
export function boundedScreenSources(
  getSources,
  {
    platform = process.platform,
    wayland = isWaylandSession(platform),
    permission = () => 'granted',
    timeoutMs = 20000,
    onFailure = () => {},
  } = {},
) {
  let pending = null;
  const permissionStatus = () => {
    try {
      const state = permission();
      return screenPermissionStates.has(state) ? state : 'unknown';
    } catch {
      return 'unknown';
    }
  };
  const macFailure = (status, cause) => {
    const denied = status === 'denied' || status === 'restricted';
    const code = denied
      ? 'CAPRI_SCREEN_PERMISSION'
      : cause?.code === 'CAPRI_SCREEN_SOURCES_TIMEOUT'
        ? 'CAPRI_SCREEN_SOURCES_TIMEOUT'
        : 'CAPRI_SCREEN_SOURCE_LIST_FAILED';
    onFailure({ code, screenPermission: status });
    return Object.assign(
      new Error(denied ? SCREEN_PERMISSION_MESSAGE : 'Screen sources could not be listed.', {
        cause,
      }),
      { code },
    );
  };
  const sourceTimeout = () =>
    Object.assign(
      new Error(
        platform === 'linux' ? SCREEN_PORTAL_MESSAGE : 'Screen sources could not be listed.',
      ),
      { code: 'CAPRI_SCREEN_SOURCES_TIMEOUT' },
    );
  return async (options) => {
    if (platform === 'darwin') {
      const status = permissionStatus();
      if (status === 'denied' || status === 'restricted') throw macFailure(status);
    }
    // Keep incompatible source types and previews out of a shared portal response.
    const key = platform === 'linux' ? JSON.stringify(options) : null;
    if (pending && pending.key !== key) {
      if (!wayland) throw sourceTimeout();
      const code = 'CAPRI_SCREEN_SOURCES_BUSY';
      onFailure({ code, wayland: true });
      throw Object.assign(new Error(SCREEN_PORTAL_MESSAGE), { code });
    }
    const request = pending ?? { key, started: Date.now() };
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
      const sources = await Promise.race([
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
      if (wayland && Array.isArray(sources) && !sources.length)
        throw Object.assign(new Error(SCREEN_PORTAL_MESSAGE), {
          code: 'CAPRI_SCREEN_SOURCE_LIST_EMPTY',
        });
      return sources;
    } catch (error) {
      if (platform === 'darwin') throw macFailure(permissionStatus(), error);
      if (wayland) {
        const code =
          error?.code === 'CAPRI_SCREEN_SOURCES_TIMEOUT' ||
          error?.code === 'CAPRI_SCREEN_SOURCE_LIST_EMPTY'
            ? error.code
            : 'CAPRI_SCREEN_SOURCE_LIST_FAILED';
        // Electron 45 reports both dismissal and a portal error as this string.
        // Do not infer consent, retry automatically or log native error text.
        const rejection = code === 'CAPRI_SCREEN_SOURCE_LIST_FAILED' && {
          nativeRejection: (error?.message ?? error) === 'Failed to get sources.',
          discovery: options?.types?.length === 2,
          elapsedMs: Math.max(0, Date.now() - request.started),
        };
        onFailure({ code, wayland: true, ...rejection });
        if (rejection) throw Object.assign(new Error(SCREEN_PORTAL_MESSAGE), { code });
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
}

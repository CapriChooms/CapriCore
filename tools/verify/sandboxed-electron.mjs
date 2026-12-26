// SPDX-License-Identifier: GPL-3.0-only
import { _electron as playwrightElectron } from 'playwright-core';

/**
 * Playwright adds `--no-sandbox` to Electron unless `chromiumSandbox` is set.
 * Verification must exercise the same sandboxed renderers users run, so every
 * verify script launches Electron through this wrapper.
 */
export function sandboxedLaunchOptions(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options))
    throw new TypeError('Electron launch options must be an object.');
  if (options.chromiumSandbox === false)
    throw new Error('Verification keeps the Chromium sandbox enabled.');
  if ((options.args ?? []).some((arg) => /^--no-sandbox(?:=|$)/.test(String(arg))))
    throw new Error('Verification keeps the Chromium sandbox enabled.');
  return { ...options, chromiumSandbox: true };
}

export function sandboxedElectron(electron = playwrightElectron) {
  return {
    launch: async (options) => electron.launch(sandboxedLaunchOptions(options)),
  };
}

export const _electron = sandboxedElectron();

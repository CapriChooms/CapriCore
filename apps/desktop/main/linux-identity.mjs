// SPDX-License-Identifier: GPL-3.0-only
/** Matches `StartupWMClass=capricore` in a capricore.desktop launcher entry. */
export const LINUX_DESKTOP_NAME = 'capricore.desktop';

/**
 * Without a desktop name, Electron windows on X11 report the WM class
 * `electron`, so docks show a generic icon apart from Capri's launcher.
 */
export function applyLinuxDesktopName(app, platform = process.platform) {
  if (platform !== 'linux') return false;
  app.setDesktopName(LINUX_DESKTOP_NAME);
  return true;
}

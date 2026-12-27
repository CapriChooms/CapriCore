// SPDX-License-Identifier: GPL-3.0-only
/** Keep the documented identity of manually installed portable builds. */
export const LINUX_DESKTOP_NAME = 'capricore.desktop';

/**
 * Without a desktop name, Electron windows on X11 report the WM class
 * `electron`, so docks show a generic icon apart from Capri's launcher.
 */
export function applyLinuxDesktopName(app, platform = process.platform, env = process.env) {
  if (platform !== 'linux') return false;
  // The installer wrapper exports CAPRI_BIN_DIR, including on 1.5.0 installs.
  // Portals look up the desktop filename, independently of StartupWMClass.
  app.setDesktopName(env.CAPRI_BIN_DIR ? 'capri.desktop' : LINUX_DESKTOP_NAME);
  return true;
}

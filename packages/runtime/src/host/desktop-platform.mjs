// SPDX-License-Identifier: GPL-3.0-only

/** Electron runs natively, with the Chromium sandbox, on each of these. */
export function desktopPlatformSupported(platform, arch) {
  return (
    (platform === 'win32' && arch === 'x64') ||
    (platform === 'linux' && ['x64', 'arm64'].includes(arch)) ||
    (platform === 'darwin' && ['x64', 'arm64'].includes(arch))
  );
}

export const DESKTOP_PLATFORMS =
  'The desktop runs on Windows x64, Linux x64 or arm64, and Intel or Apple Silicon Macs.';

/** What the owner opens to start the desktop companion on this platform. */
export function desktopLauncher(platform = process.platform) {
  return { win32: 'capri.cmd', linux: 'start-capri.sh', darwin: 'CapriCore.app' }[platform] ?? null;
}

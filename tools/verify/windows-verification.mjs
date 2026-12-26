// SPDX-License-Identifier: GPL-3.0-only
/** Skip fixtures that depend on native Windows components. */
export function requireWindowsVerification(feature) {
  if (process.platform !== 'win32') {
    console.log(`SKIP ${feature} requires Windows.`);
    process.exit(0);
  }
}

// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';

export function runtimePython(root, environment, platform = process.platform) {
  const executable = platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';
  return path.join(root, '.runtime', environment, executable);
}

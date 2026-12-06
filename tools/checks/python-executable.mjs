// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';

/**
 * The Python used for syntax checks. Ubuntu and macOS install it only as
 * python3; on Windows python3 can be the Microsoft Store placeholder.
 */
export function sourceCheckPython(find, root, platform = process.platform) {
  return (
    find('python', { extra: [path.join(root, '.runtime/asr-venv/Scripts/python.exe')] }) ??
    (platform === 'win32' ? null : find('python3'))
  );
}

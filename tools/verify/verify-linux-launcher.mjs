// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { managedProcess, stopProcess } from '../../packages/runtime/src/host/processes.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { electronBundleReady } from '../../packages/runtime/src/host/electron-bundle.mjs';

const xprop = promisify(execFile);
assert.equal(process.platform, 'linux');
assert(process.env.RUNNER_TEMP && process.env.DISPLAY, 'Use an isolated Linux test session.');
const temporary = realpathSync(process.env.RUNNER_TEMP);
assert(realpathSync(root).startsWith(temporary + path.sep), 'Run inside the extracted release.');
assert(!existsSync(path.join(root, 'data')), 'A launcher test needs a fresh extracted profile.');
assert(
  !electronBundleReady(path.join(root, 'node_modules/electron'), undefined, 'linux'),
  'Verify the user launcher before preparing Electron explicitly.',
);

async function windowBelongsTo(pid) {
  const { stdout } = await xprop('xprop', ['-root', '_NET_CLIENT_LIST'], { timeout: 2000 });
  const windows = stdout.match(/0x[\da-f]+/giu) ?? [];
  for (const id of windows) {
    try {
      const owner = await xprop('xprop', ['-id', id, '_NET_WM_PID'], { timeout: 1000 });
      if (Number(owner.stdout.trim().split(/\s+/u).at(-1)) === pid) return true;
    } catch {
      // The window may have disappeared while looking up its owner.
    }
  }
  return false;
}

const child = spawn('bash', ['start-capri.sh'], { cwd: root, stdio: 'inherit' });
const exit = once(child, 'close');
const deadline = AbortSignal.timeout(180000);
try {
  while (true) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error('The launcher exited before the desktop mapped a window.');
    const app = managedProcess('desktop');
    if (app && (await windowBelongsTo(app.pid))) break;
    await delay(400, undefined, { signal: deadline });
  }
  await stopProcess('desktop');
  const [code, signal] = await exit;
  assert.equal(signal, null);
  assert.equal(code, 0);
  console.log('The extracted Linux release mapped a native window and exited via start-capri.sh.');
} finally {
  if (child.exitCode === null && child.signalCode === null) {
    await stopProcess('desktop').catch(() => {});
    child.kill();
  }
}

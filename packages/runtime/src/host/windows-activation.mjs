// SPDX-License-Identifier: GPL-3.0-only
// Installed as resources/app/windows-activation.mjs beside default_app.asar.
// Windows can activate the branded Electron binary directly, with no JS entry.
import { app } from 'electron';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const direct =
  path.basename(process.execPath).toLowerCase() === 'capri.exe' &&
  process.argv.slice(1).every((arg) => /^[-/]Embedding$/i.test(arg));
if (!direct) {
  // Keep the stock command-line loader for normal, development and test launches.
  await import(pathToFileURL(path.join(process.resourcesPath, 'default_app.asar', 'main.js')).href);
} else {
  const root = path.resolve(process.resourcesPath, '../../../..');
  app.setName('Capri');
  app.setPath('userData', path.join(root, 'data/desktop/profile'));
  if (app.requestSingleInstanceLock({ source: 'windows-activation' })) {
    // A cold start must pass through the normal update checks and supervisor.
    app.releaseSingleInstanceLock();
    const launcher = spawn(path.join(root, 'Capri.exe'), [], {
      cwd: root,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    launcher.once('spawn', () => {
      launcher.unref();
      app.exit(0);
    });
    launcher.once('error', () => app.exit(1));
  } else {
    app.exit(0);
  }
}

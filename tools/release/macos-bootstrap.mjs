// SPDX-License-Identifier: GPL-3.0-only
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, dialog } from 'electron';
import { macProfileRoot, macSupportRoot, prepareMacRuntime } from './macos-runtime.mjs';

// Set paths before importing the desktop host: its ESM dependencies resolve
// executable and state locations at module initialization.
async function launch() {
  const resources = process.resourcesPath;
  const source = path.join(resources, 'capri');
  const support = macSupportRoot();
  const verification = process.argv.includes('--verification');
  if (!verification) {
    // Claim the same profile as the desktop host before switching resource
    // links. Opening a second copy cannot retarget the already running host.
    app.setPath('userData', macProfileRoot(support));
    if (!app.requestSingleInstanceLock()) {
      app.exit(0);
      return;
    }
  }
  // The previous signed bundle can still be present during an in-place
  // upgrade. Import its assets before the runtime pointer is repointed.
  try {
    const pointer = path.join(support, '.capri-bundle');
    if (lstatSync(pointer, { throwIfNoEntry: false })?.isSymbolicLink()) {
      const previousSource = realpathSync(pointer);
      if (previousSource !== realpathSync(source)) {
        const { migrateLegacyCapri } = await import(
          pathToFileURL(path.join(source, 'packages/characters/src/migrate.mjs')).href
        );
        await migrateLegacyCapri(support, { sourceRoot: previousSource });
      }
    }
  } catch (error) {
    // First-run setup can offer the reviewed package when Finder already
    // replaced the old bundle or the old art is damaged.
    console.warn('CAPRI_MACOS_CHARACTER_MIGRATION', error.code ?? 'unavailable');
  }
  prepareMacRuntime(source, support);
  process.env.CAPRI_MACOS_RUNTIME_ROOT = support;
  process.env.CAPRI_PROJECT_ROOT = support;
  process.env.CAPRI_NODE_PATH = path.resolve(resources, '../Helpers/node');
  const { llamaVersion } = JSON.parse(readFileSync(path.join(source, 'config/core.json'), 'utf8'));
  const { bundledLlamaPath } = await import(
    pathToFileURL(path.join(source, 'packages/runtime/src/host/llama-bundle.mjs')).href
  );
  process.env.CAPRI_LLAMA_PATH = bundledLlamaPath(source, llamaVersion);
  if (!verification) {
    try {
      const { registerDesktopProcess } = await import(
        pathToFileURL(path.join(source, 'packages/runtime/src/host/processes.mjs')).href
      );
      const unregister = registerDesktopProcess();
      app.once('will-quit', () => {
        try {
          unregister();
        } catch (error) {
          console.warn('CAPRI_MACOS_DESKTOP_MARKER', error.code ?? 'cleanup-unavailable');
        }
      });
    } catch (error) {
      console.warn('CAPRI_MACOS_DESKTOP_MARKER', error.code ?? 'unavailable');
    }
  }
  await import(pathToFileURL(path.join(source, 'apps/desktop/main.mjs')).href);
}

try {
  await launch();
} catch (error) {
  console.error('CAPRI_MACOS_STARTUP', error);
  dialog.showErrorBox('CapriCore could not start', String(error.message || error));
  app.exit(1);
}

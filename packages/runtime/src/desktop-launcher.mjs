import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { constants } from 'node:os';
import path from 'node:path';
import { root, paths } from './host/paths.mjs';
import { initialize } from './context.mjs';
import {
  launch,
  managedProcess,
  readManagedProcessMarker,
  stopProcess,
} from './host/processes.mjs';
import { writePrivateBytesAtomic } from './safe-file.mjs';
import { compareVersions } from './release-version.mjs';
import { ensureDesktopIdentity } from './host/desktop-identity.mjs';
import { takeKeenableKey } from './host/environment.mjs';
import { runtime } from './context.mjs';
import { electronBundleReady } from './host/electron-bundle.mjs';
import { updateBlocksStartup } from './host/update-state.mjs';
import { acquireInstallationLease } from './host/installation-lease.mjs';
import { DESKTOP_PLATFORMS, desktopPlatformSupported } from './host/desktop-platform.mjs';

export { desktopPlatformSupported };

const pendingUpdate = () =>
  new Error(
    'An update is in progress or was interrupted. Wait for it to finish, or repair this folder with the full installer.',
  );

export function prepareLinuxElectron(directory, { timeoutMs = 15 * 60_000 } = {}) {
  const installer = path.join(directory, 'install.js');
  if (!existsSync(installer))
    throw new Error('Capri dependencies are missing. Run npm ci in the Capri folder.');
  console.info('Preparing Electron for Linux. The first launch may download the runtime.');
  const result = spawnSync(process.execPath, [installer], {
    stdio: 'inherit',
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
  });
  if (result.error?.code === 'ETIMEDOUT')
    throw Object.assign(
      new Error('Electron preparation timed out. Check your connection and start CapriCore again.'),
      { code: 'CAPRI_ELECTRON_INSTALL_TIMEOUT' },
    );
  if (result.status !== 0)
    throw new Error(
      'Could not prepare Electron for Linux. Run node node_modules/electron/install.js to see the download error.',
      { cause: result.error },
    );
}

// package.json is shared by all experimental builds of a release.
const releaseTag = /^v\d+\.\d+\.\d+(?:-experimental\.[1-9]\d*)?$/u;
function installedDesktopTag() {
  try {
    const { schemaVersion, tag } = JSON.parse(
      readFileSync(path.join(root, 'config/release.json'), 'utf8'),
    );
    if (schemaVersion === 1 && typeof tag === 'string' && releaseTag.test(tag)) return tag;
  } catch {
    // Older installs and development copies may have no release record.
  }
}

function isOlderDesktop(marker, tag) {
  if (!tag || typeof marker.version !== 'string' || !releaseTag.test(marker.version)) return false;
  try {
    return compareVersions(marker.version, tag) < 0;
  } catch {
    return false;
  }
}

export async function startDesktop({ wait = false, onStarted } = {}) {
  if (updateBlocksStartup(root)) throw pendingUpdate();
  const linux = process.platform === 'linux';
  const mac = process.platform === 'darwin';
  if (!desktopPlatformSupported(process.platform, process.arch)) throw new Error(DESKTOP_PLATFORMS);
  if (linux && !process.env.DISPLAY)
    throw new Error('Start Capri in a desktop session with X11 or XWayland.');
  if (!linux && !mac && !existsSync(path.join(root, 'config/core.local.json')))
    throw new Error('Run npm run setup first to choose a hardware profile.');
  const previous = process.env.ELECTRON_RUN_AS_NODE;
  let releaseLease;
  try {
    if (process.platform === 'win32') {
      releaseLease = acquireInstallationLease(path.join(root, '.runtime/installer'));
      if (updateBlocksStartup(root, { checkLease: false })) throw pendingUpdate();
    }
    const desktopVersion = process.platform === 'win32' ? installedDesktopTag() : undefined;
    const existing = managedProcess('desktop');
    if (existing && !isOlderDesktop(existing, desktopVersion)) {
      writePrivateBytesAtomic(
        path.join(paths.data, 'run/desktop.show'),
        JSON.stringify({ show: true, launchNonce: process.env.CAPRI_LAUNCH_NONCE ?? null }),
      );
      const marker = { ...existing, alreadyRunning: true };
      onStarted?.(marker);
      return marker;
    }
    const electronPackage = path.join(root, 'node_modules/electron');
    if (linux && !electronBundleReady(electronPackage, undefined, 'linux'))
      prepareLinuxElectron(electronPackage);
    if (!electronBundleReady(electronPackage, undefined, process.platform)) {
      if (mac)
        throw new Error('The macOS Electron runtime is incomplete. Run npm ci and try again.');
      throw new Error(
        linux
          ? 'The Capri desktop download is incomplete. Run npm ci and try again.'
          : 'The Capri desktop download is incomplete. Open Capri Setup again, select this installation folder and choose Retry or Repair. Keep Setup open until it finishes; microphone and voice are optional.',
      );
    }
    if (existing) {
      // Rebranding Capri.exe requires the old image to be unlocked. The Windows
      // helper checks the live image path and creation time before signalling it.
      const expectedExecutable = path.join(electronPackage, 'dist/Capri.exe');
      if (
        existing.projectRoot?.toLowerCase() !== root.toLowerCase() ||
        typeof existing.executable !== 'string' ||
        existing.executable.toLowerCase() !== expectedExecutable.toLowerCase()
      )
        throw new Error('The desktop process does not belong to this installation.');
      await stopProcess('desktop', { expected: existing, expectedExecutable });
      if (readManagedProcessMarker('desktop'))
        throw new Error('Desktop ownership changed during startup.');
    }
    const keenableKey = takeKeenableKey();
    // Electron interprets even an empty value as RUN_AS_NODE.
    delete process.env.ELECTRON_RUN_AS_NODE;
    const rt = runtime();
    initialize(rt);
    const executable = mac
      ? path.join(electronPackage, 'dist/Electron.app/Contents/MacOS/Electron')
      : await ensureDesktopIdentity(
          path.join(electronPackage, 'dist', linux ? 'electron' : 'electron.exe'),
        );
    for (const action of ['stop', 'show'])
      try {
        unlinkSync(path.join(paths.data, 'run', `desktop.${action}`));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    let ended;
    const exit = new Promise((resolve) => {
      ended = resolve;
    });
    const marker = await launch(
      'desktop',
      executable,
      [...(linux ? ['--ozone-platform=x11'] : []), path.join(root, 'apps/desktop/main.mjs')],
      rt,
      {
        desktopVersion,
        env: keenableKey ? { KEENABLE_API_KEY: keenableKey } : {},
        ...(wait
          ? { onExit: (code, signal) => ended({ code, signal }) }
          : { surviveLauncher: true }),
      },
    );
    releaseLease?.();
    releaseLease = undefined;
    onStarted?.(marker);
    if (wait) {
      const { code, signal } = await exit;
      if (signal || (Number.isInteger(code) && code !== 0))
        throw Object.assign(new Error(`The CapriCore desktop exited (${signal ?? code}).`), {
          code: 'CAPRI_DESKTOP_EXIT',
          exitCode: signal ? 128 + (constants.signals[signal] ?? 0) : code,
        });
    }
    return marker;
  } finally {
    releaseLease?.();
    if (previous !== undefined) process.env.ELECTRON_RUN_AS_NODE = previous;
  }
}

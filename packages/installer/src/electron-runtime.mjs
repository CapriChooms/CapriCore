// SPDX-License-Identifier: GPL-3.0-only
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { readJson, noLinks } from './policy.mjs';
import { fetchArtifact, fileHash } from './download.mjs';
import { writeJsonAtomic } from '../../runtime/src/atomic-json.mjs';
import {
  electronBundleReady,
  electronBundleReceiptPath,
  electronRuntimeFiles,
} from '../../runtime/src/host/electron-bundle.mjs';

export async function writeElectronBundleReceipt(directory, spec, signal) {
  const file = electronBundleReceiptPath(directory);
  noLinks(file);
  const files = {};
  for (const name of electronRuntimeFiles()) {
    signal?.throwIfAborted();
    const source = path.join(directory, 'dist', name);
    noLinks(source);
    const info = statSync(source);
    files[name] = {
      bytes: info.size,
      updated: info.mtimeMs,
      sha256: await fileHash(source, signal),
    };
  }
  writeJsonAtomic(file, {
    schemaVersion: 1,
    platform: 'win32',
    version: spec.version,
    archiveSha256: spec.sha256,
    files,
  });
}

export async function verifiedElectronBundle(directory, spec, signal) {
  if (!electronBundleReady(directory, spec.version)) return false;
  try {
    const receipt = electronBundleReceiptPath(directory);
    noLinks(receipt);
    // Older verified downloads can still boot. A repair re-extracts them from a
    // known archive to establish its bounded integrity receipt.
    if (!existsSync(receipt)) return false;
    const record = readJson(receipt);
    if (record.archiveSha256 !== spec.sha256) return false;
    for (const name of electronRuntimeFiles())
      if (
        record.files[name].sha256 !== (await fileHash(path.join(directory, 'dist', name), signal))
      )
        return false;
    return true;
  } catch (error) {
    signal?.throwIfAborted();
    return false;
  }
}

/** Electron 45+ installs its npm package without desktop binaries. Never lazy-download on launch. */
export async function ensureElectronRuntime(
  root,
  { command, download = fetchArtifact, emit = () => {} },
) {
  const pkg = readJson(path.join(root, 'package.json'));
  if (!pkg.devDependencies?.electron && !pkg.dependencies?.electron) return false;
  const spec = readJson(path.join(root, 'config/installer.json')).artifacts.electron;
  const directory = path.join(root, 'node_modules/electron');
  noLinks(directory);
  if (readJson(path.join(directory, 'package.json')).version !== spec.version)
    throw new Error('The desktop runtime version differs from the pinned installer manifest.');
  const entry = path.join(directory, 'path.txt');
  noLinks(entry);
  if (await verifiedElectronBundle(directory, spec)) {
    writeFileSync(entry, 'electron.exe');
    return false;
  }
  emit({ phase: 'dependencies', message: 'Restoring the verified Capri desktop runtime…' });
  const cache = path.join(root, '.runtime/installer');
  noLinks(cache);
  const archive = await download(spec, path.join(cache, 'downloads'));
  const parent = path.join(cache, 'staging');
  noLinks(parent);
  mkdirSync(parent, { recursive: true });
  const staged = mkdtempSync(path.join(parent, 'electron-repair-'));
  const dist = path.join(directory, 'dist');
  const previous = path.join(staged, 'previous');
  let installed = false;
  try {
    writeFileSync(path.join(staged, 'package.json'), JSON.stringify({ version: spec.version }));
    await command('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(root, 'packages/installer/windows/archive.ps1'),
      '-Archive',
      archive,
      '-Destination',
      path.join(staged, 'dist'),
      '-MaximumBytes',
      String(1024 ** 3),
    ]);
    if (!electronBundleReady(staged, spec.version))
      throw new Error('The downloaded desktop runtime is incomplete. Retry the update.');
    await writeElectronBundleReceipt(staged, spec);
    noLinks(dist);
    if (existsSync(dist)) renameSync(dist, previous);
    try {
      renameSync(path.join(staged, 'dist'), dist);
      writeFileSync(entry, 'electron.exe');
      if (!electronBundleReady(directory, spec.version))
        throw new Error('The desktop runtime is incomplete.');
      installed = true;
    } catch (error) {
      if (existsSync(previous)) {
        if (existsSync(dist)) renameSync(dist, path.join(staged, 'failed'));
        renameSync(previous, dist);
      }
      throw error;
    }
    return true;
  } finally {
    // Remove only this freshly allocated staging directory; failed swaps retain recovery bytes.
    if (installed || !existsSync(previous)) {
      if (path.dirname(staged) !== parent) throw new Error('Invalid desktop staging folder.');
      noLinks(staged);
      rmSync(staged, { recursive: true, force: true });
    }
  }
}

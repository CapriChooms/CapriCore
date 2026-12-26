// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import { readFileSync, statSync, existsSync, realpathSync, lstatSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { root } from './paths.mjs';
import { writeJsonAtomic, writeTextAtomic } from '../atomic-json.mjs';
const execute = promisify(execFile);

export const applicationId = (directory = root) =>
  'Overyx.Capri.' +
  createHash('sha256').update(path.resolve(directory).toLowerCase()).digest('hex').slice(0, 16);

// Electron registers its own executable as the Windows notification target.
// Provide an entry for that activation without changing Electron's original ASAR.
function ensureWindowsActivation(directory) {
  if (!existsSync(path.join(root, 'Capri.exe'))) return;
  const resources = path.join(directory, 'resources');
  const app = path.join(resources, 'app');
  if (existsSync(path.join(resources, 'app.asar'))) return;
  for (const dir of [resources, app]) {
    if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error('Desktop resources must stay inside this installation.');
  }
  const main = 'windows-activation.mjs';
  const manifest = path.join(app, 'package.json');
  const entry = path.join(app, main);
  const metadata = JSON.stringify({ name: 'capri-windows-activation', main });
  const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
  const existing = read(manifest);
  if (existing !== null && existing !== metadata) return;
  const script = readFileSync(path.join(root, 'packages/runtime/src/host', main), 'utf8');
  if (read(entry) !== script) writeTextAtomic(entry, script);
  if (!existing) writeTextAtomic(manifest, metadata);
}

/** Private branded Electron copy; original dependency binaries stay untouched. */
export async function ensureDesktopIdentity(electronPath) {
  if (process.platform !== 'win32') return electronPath;
  if (
    !path
      .resolve(realpathSync(electronPath))
      .toLowerCase()
      .startsWith(path.resolve(realpathSync(root)).toLowerCase() + path.sep)
  )
    throw new Error('Desktop runtime must belong to this installation.');
  ensureWindowsActivation(path.dirname(electronPath));
  const receipt = path.join(root, '.runtime/desktop-identity/receipt.json');
  const source = statSync(electronPath);
  const signature = createHash('sha256');
  for (const file of [
    'package.json',
    'assets/default/app.ico',
    'packages/installer/windows/desktop-branding.cs',
    'tools/setup/prepare-desktop-identity.ps1',
    'packages/runtime/src/host/desktop-identity.mjs',
  ])
    signature.update(readFileSync(path.join(root, file)));
  signature.update(`${source.size}:${source.mtimeMs}`);
  const expected = signature.digest('hex');
  const executable = path.join(path.dirname(electronPath), 'Capri.exe');
  try {
    if (existsSync(executable) && JSON.parse(readFileSync(receipt, 'utf8')).signature === expected)
      return executable;
  } catch {
    /* A dependency update or missing receipt requires a new private copy. */
  }
  await execute(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(root, 'tools/setup/prepare-desktop-identity.ps1'),
      '-InstallRoot',
      root,
      '-ElectronPath',
      electronPath,
      '-OutputPath',
      executable,
      '-Signature',
      expected,
    ],
    { windowsHide: true, timeout: 60000, maxBuffer: 65536 },
  );
  writeJsonAtomic(receipt, { schemaVersion: 1, signature: expected });
  return executable;
}

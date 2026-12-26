// SPDX-License-Identifier: GPL-3.0-only
import { accessSync, constants, lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { noLinks } from '../../installer/src/policy.mjs';
import { launchArchiveInstaller } from './archive-installer.mjs';
import { parseVersion } from './releases.mjs';

function owned(file, directory = false) {
  noLinks(file);
  const stat = lstatSync(file);
  return (
    (directory ? stat.isDirectory() : stat.isFile()) &&
    (!process.getuid || (stat.uid === process.getuid() && !(stat.mode & 0o022)))
  );
}

// Derive both scripts from the running executable. A receipt can identify a
// managed copy but can never supply an executable, argument list or command.
export function macUpdateInstallation(executable) {
  try {
    const macOS = path.dirname(executable);
    const contents = path.dirname(macOS);
    const bundle = path.dirname(contents);
    const apps = path.dirname(bundle);
    const name = path.basename(bundle);
    if (
      path.basename(macOS) !== 'MacOS' ||
      path.basename(contents) !== 'Contents' ||
      !['CapriCore.app', 'Capri.app'].includes(name)
    )
      return null;
    const receipt = path.join(apps, '.capricore-install-receipt');
    if (
      !owned(apps, true) ||
      !owned(bundle, true) ||
      !owned(executable) ||
      !owned(receipt) ||
      lstatSync(receipt).size > 65536
    )
      return null;
    accessSync(apps, constants.W_OK);
    const [header, ...rows] = readFileSync(receipt, 'utf8').trimEnd().split('\n');
    const entries = rows.filter((row) => row.startsWith('app\t'));
    if (header !== 'capricore-macos-install-v1' || entries.length !== 1) return null;
    const [, installed, hash, extra] = entries[0].split('\t');
    if (installed !== name || extra !== undefined || !/^[0-9a-f]{40,64}$/.test(hash)) return null;
    const payload = path.join(contents, 'Resources/capri');
    const installer = path.join(payload, 'scripts/install/install-capri-macos.sh');
    const handoff = path.join(payload, 'packages/updater/macos/handoff.sh');
    if (!owned(installer) || !owned(handoff)) return null;
    return { executable, apps, name, hash, installer, handoff };
  } catch {
    return null;
  }
}

export async function launchMacUpdate({
  installation,
  arch,
  prepared,
  parentPid,
  root,
  launch,
  shutdown,
}) {
  const active = macUpdateInstallation(installation.executable);
  const name = 'Capri-' + parseVersion(prepared.tag).version + '-macOS-' + arch + '.zip';
  if (
    !active ||
    active.hash !== installation.hash ||
    !['x64', 'arm64'].includes(arch) ||
    !Number.isSafeInteger(parentPid) ||
    parentPid <= 1 ||
    name !== prepared.asset.name ||
    !/^[0-9a-f]{64}$/.test(prepared.asset.sha256)
  )
    throw new Error('Invalid macOS update handoff.');
  return launchArchiveInstaller({
    platform: 'macos',
    installer: active.installer,
    handoff: active.handoff,
    root,
    prepared,
    name,
    parentPid,
    launch,
    shutdown,
    env: {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      HOME: process.env.HOME,
      CAPRI_APPLICATIONS: active.apps,
      CAPRI_UPDATE_APP: active.name,
      CAPRI_UPDATE_HASH: active.hash,
    },
  });
}

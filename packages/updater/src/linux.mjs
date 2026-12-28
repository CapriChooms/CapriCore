// SPDX-License-Identifier: GPL-3.0-only
import { accessSync, constants, existsSync, lstatSync, readFileSync } from 'node:fs';
import { launchArchiveInstaller } from './archive-installer.mjs';
import path from 'node:path';
import { noLinks } from '../../installer/src/policy.mjs';
import { parseVersion } from './releases.mjs';

const linuxInstaller = 'scripts/install/install-capri.sh';
const handoffScript = 'packages/updater/linux/handoff.sh';
const failureMarker = 'logs/linux-update-failed';

function ownedFile(file) {
  if (!existsSync(file)) return false;
  const stat = lstatSync(file);
  return stat.isFile() && stat.nlink === 1 && (!process.getuid || stat.uid === process.getuid());
}

export function linuxUpdateInstallation(root, tag) {
  try {
    noLinks(root);
    accessSync(root, constants.W_OK);
    accessSync(path.dirname(root), constants.W_OK);
    if (path.basename(root) === 'app') {
      const home = path.dirname(root);
      const receipt = path.join(home, '.capri-linux-install');
      if (
        ownedFile(receipt) &&
        readFileSync(receipt, 'utf8').trimEnd() === `CapriCore-linux-v1\n${home}`
      )
        return { home };
    }
    const marker = path.join(root, '.capri-linux-release');
    if (
      !existsSync(path.join(root, '.git')) &&
      ownedFile(marker) &&
      readFileSync(marker, 'utf8').trim() === tag
    )
      return { directory: root };
  } catch {
    // Unknown and unowned locations keep the manual archive update path.
  }
  return null;
}

export function linuxUpdateFailed(root) {
  return ownedFile(path.join(root, failureMarker));
}

export async function launchLinuxUpdate({
  root,
  installation,
  node,
  prepared,
  parentPid,
  launch,
  shutdown,
}) {
  const version = parseVersion(prepared.tag).version;
  const name = `Capri-${version}-linux-x86_64.tar.gz`;
  if (
    prepared.asset.name !== name ||
    !/^[a-f0-9]{64}$/.test(prepared.asset.sha256) ||
    !Number.isSafeInteger(parentPid) ||
    parentPid <= 1
  )
    throw new Error('Invalid Linux update handoff.');
  const installer = path.join(root, linuxInstaller);
  const handoff = path.join(root, handoffScript);
  return launchArchiveInstaller({
    platform: 'linux',
    installer,
    handoff,
    root,
    prepared,
    name,
    parentPid,
    launch,
    shutdown,
    env: {
      ...process.env,
      CAPRI_HOME: installation.home ?? '',
      CAPRI_UPDATE_DIRECTORY: installation.directory ?? '',
      CAPRI_NODE_PATH: node,
    },
  });
}

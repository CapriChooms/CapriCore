// SPDX-License-Identifier: GPL-3.0-only
import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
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
  for (const file of [installer, handoff, prepared.archive]) {
    noLinks(file);
    if (!lstatSync(file).isFile()) throw new Error('The Linux update files are missing.');
  }
  const log = path.join(root, 'logs/linux-update.log');
  noLinks(log);
  mkdirSync(path.dirname(log), { recursive: true });
  if (existsSync(log) && !ownedFile(log)) throw new Error('The Linux update log is unavailable.');
  const job = mkdtempSync(path.join(realpathSync(tmpdir()), 'capri-linux-update.'));
  let started = false;
  try {
    await copyFile(prepared.archive, path.join(job, name));
    await copyFile(installer, path.join(job, 'install.sh'));
    await copyFile(handoff, path.join(job, 'handoff.sh'));
    writeFileSync(path.join(job, name + '.sha256'), `${prepared.asset.sha256}  ${name}\n`);
    const output = openSync(log, 'w', 0o600);
    try {
      const child = launch(
        '/bin/bash',
        [path.join(job, 'handoff.sh'), String(parentPid), root, name],
        {
          cwd: job,
          env: {
            ...process.env,
            CAPRI_HOME: installation.home ?? '',
            CAPRI_UPDATE_DIRECTORY: installation.directory ?? '',
            CAPRI_NODE_PATH: node,
          },
          detached: true,
          stdio: ['ignore', output, output],
        },
      );
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      started = true;
      child.unref();
    } finally {
      closeSync(output);
    }
    await shutdown();
    writeFileSync(path.join(job, 'proceed'), '', { flag: 'wx' });
  } catch (error) {
    if (started) writeFileSync(path.join(job, 'cancel'), '', { flag: 'a' });
    else rmSync(job, { recursive: true, force: true });
    throw error;
  }
}

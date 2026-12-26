// SPDX-License-Identifier: GPL-3.0-only
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { noLinks } from '../../installer/src/policy.mjs';

// Stage a private copy so the installer survives replacement of the running bundle.
export async function launchArchiveInstaller({
  platform,
  installer,
  handoff,
  root,
  prepared,
  name,
  parentPid,
  launch,
  shutdown,
  env,
}) {
  for (const file of [installer, handoff, prepared.archive]) {
    noLinks(file);
    if (!lstatSync(file).isFile()) throw new Error('The update files are missing.');
  }
  const log = path.join(root, 'logs/' + platform + '-update.log');
  noLinks(log);
  mkdirSync(path.dirname(log), { recursive: true });
  if (existsSync(log)) {
    const stat = lstatSync(log);
    if (!stat.isFile() || (process.getuid && stat.uid !== process.getuid()))
      throw new Error('The update log is unavailable.');
  }
  const job = mkdtempSync(path.join(realpathSync(tmpdir()), 'capri-' + platform + '-update.'));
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
          env,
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

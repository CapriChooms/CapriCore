// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import { parseArgs } from 'node:util';
import { installCohereAsr } from '../../packages/installer/src/asr-models.mjs';
import { installationLock } from '../../packages/installer/src/lock.mjs';

const { values } = parseArgs({ options: { root: { type: 'string' }, model: { type: 'string' } } });
const root = path.resolve(values.root ?? process.cwd());
const controller = new AbortController();
process.once('SIGINT', () => controller.abort(new Error('Recognition installation cancelled.')));
const unlock = installationLock(path.join(root, '.runtime/installer'));
try {
  await installCohereAsr(values.model, {
    root,
    signal: controller.signal,
    emit: ({ message, progress }) => {
      if (message) console.log(message);
      if (progress?.total)
        console.log(`${Math.floor((100 * progress.received) / progress.total)}%`);
    },
  });
} finally {
  unlock();
}

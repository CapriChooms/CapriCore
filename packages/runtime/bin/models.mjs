// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import { modelsCommand } from '../src/providers/models-command.mjs';
import {
  root,
  settings,
  runtime,
  startLlama,
  request,
  writeJsonAtomic,
} from '../src/index.mjs';
import { managedProcessAsync, stopProcess } from '../src/host/processes.mjs';
import { ensureNativeLanguageModel } from '../src/providers/native-model.mjs';
import { pullModel } from '../src/providers/pull-model.mjs';

await modelsCommand(process.argv.slice(2), {
  settings,
  runtime,
  llamaRunning: async () => Boolean(await managedProcessAsync('llama')),
  startLlama,
  stopLlama: (expected) => stopProcess('llama', { expected }),
  pullModel,
  ensureNativeLanguageModel,
  saveInventory: async (rt) =>
    writeJsonAtomic(
      path.join(root, 'data/model-inventory.json'),
      await request(`${rt.ollamaUrl}/api/tags`),
    ),
  progress: Boolean(process.env.CAPRI_INSTALL_FILE_PROGRESS),
});

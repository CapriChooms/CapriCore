// SPDX-License-Identifier: GPL-3.0-only
import { modelPlan } from './model-plan.mjs';

export const MODELS_USAGE =
  'Usage: npm run models:pull -- [model ...] [--plan] [--embedding-only] [--repair-selected]\n' +
  'Downloads the configured language model and the memory embedding model. Name models to download those instead.';

/**
 * Runs `capri.mjs models`. A llama.cpp service started only for the download is
 * stopped afterwards; on Linux and macOS it would otherwise outlive the command.
 */
export async function modelsCommand(
  args,
  {
    settings,
    runtime,
    llamaRunning,
    startLlama,
    stopLlama,
    pullModel,
    ensureNativeLanguageModel,
    saveInventory,
    log = console.log,
    progress = false,
  },
) {
  if (args.includes('--help') || args.includes('-h')) {
    log(MODELS_USAGE);
    return { help: true };
  }
  const unknown = args.find(
    (value) =>
      value.startsWith('-') && !['--plan', '--embedding-only', '--repair-selected'].includes(value),
  );
  if (unknown) throw new Error(`Unknown option ${unknown}. Run npm run models:pull -- --help.`);
  const plan = modelPlan(settings, args);
  if (plan.preview) {
    log(JSON.stringify(plan));
    return plan;
  }
  const rt = runtime();
  const alreadyRunning = await llamaRunning();
  let owned;
  try {
    await startLlama(rt, {
      onStarted: (marker) => {
        if (!alreadyRunning) owned = marker;
      },
    });
    for (const model of plan.models) {
      log(`Preparing ${model}...`);
      await pullModel(rt, model, {
        repair: plan.repairSelected === true,
        onProgress: ({ file, fileCompleted, fileTotal, completed, total }) => {
          if (progress && file && total > 0) {
            log(
              JSON.stringify({
                capriFileTransfer: file,
                received: fileCompleted,
                total: fileTotal,
                stageFraction: completed / total,
              }),
            );
          }
        },
      });
    }
    if (!plan.embeddingOnly || plan.repairSelected) await ensureNativeLanguageModel(rt);
    await saveInventory(rt);
    log('Models ready. Memory embeddings run on the CPU.');
    return plan;
  } finally {
    if (owned) await stopLlama(owned);
  }
}

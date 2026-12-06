// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const root = path.resolve(import.meta.dirname, '..', '..');
const models = ['capri-qwen3.5:0.8b', 'capri-qwen3.5:4b', 'capri-qwen3.5:9b'];
const { values } = parseArgs({ options: { since: { type: 'string' } } });
const since = Date.parse(values.since);
assert(Number.isFinite(since), 'Specify the ISO timestamp of the assessment with --since.');
const cases = JSON.parse(
  readFileSync(path.join(import.meta.dirname, 'computer-control-scenarios.json'), 'utf8'),
);
const reportFolders = ['computer-control-benchmark', 'browser-catalog-benchmark'];
const attempts = new Map();
for (const name of reportFolders) {
  const folder = path.join(root, '.runtime', name);
  if (!existsSync(folder)) continue;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = ['report.json', 'office-report.json']
      .map((name) => path.join(folder, entry.name, name))
      .find(existsSync);
    if (!file) continue;
    const modified = statSync(file).mtimeMs;
    if (modified < since) continue;
    const report = JSON.parse(readFileSync(file, 'utf8'));
    const requests = report.plannerCalls ?? report.plannerRequests;
    const modelCalls = Array.isArray(requests)
      ? requests.filter(({ httpStatus }) => httpStatus === 200).length
      : Number(report.modelCalls ?? 0);
    const nativeVerified = Boolean(
      report.passed &&
      report.nativeActions?.some(
        ({ action, applied }) => action === 'computer_calculate' && applied,
      ),
    );
    const started =
      modelCalls > 0 || nativeVerified || report.nativeActions?.some(({ applied }) => applied);
    const outcome = report.passed
      ? 'passed'
      : !started
        ? 'setup_blocked'
        : report.outcome === 'unscored' && report.agentResult?.ok === true
          ? 'unscored'
          : 'failed';
    const key = `${report.caseId}/${report.model}`;
    const previous = attempts.get(key);
    // Show the last live trial, or a setup block when no live trial was observed.
    if (
      !previous ||
      (previous.outcome === 'setup_blocked' && started) ||
      (modified >= previous.modified && (started || previous.outcome === 'setup_blocked'))
    )
      attempts.set(key, {
        modified,
        outcome,
        execution: nativeVerified ? 'native' : modelCalls ? 'model' : null,
        observedEndState:
          report.endStateVerified ??
          (report.package && report.package.outcome === 'package-proof-passed') ??
          (report.checks?.length > 0 && report.checks.every(({ passed }) => passed)),
        report: file,
      });
  }
}
const matrix = models.flatMap((model) =>
  cases.map(({ id, partition, family }) => ({
    model,
    id,
    partition,
    family,
    ...(attempts.get(`${id}/${model}`) ?? { outcome: 'not_run' }),
  })),
);
const summary = models.flatMap((model) =>
  ['development', 'holdout'].map((partition) => {
    const cases = matrix.filter((row) => row.model === model && row.partition === partition);
    const count = (outcome) => cases.filter((row) => row.outcome === outcome).length;
    const passed = count('passed');
    const observed = passed + count('failed');
    const planned = cases.filter(
      (row) => row.execution === 'model' && ['passed', 'failed'].includes(row.outcome),
    );
    return {
      model,
      partition,
      requested: cases.length,
      passed,
      nativePasses: cases.filter((row) => row.outcome === 'passed' && row.execution === 'native')
        .length,
      modelPlanned: planned.length,
      modelPasses: planned.filter((row) => row.outcome === 'passed').length,
      matchingEndStates: cases.filter((row) => row.observedEndState === true).length,
      failed: count('failed'),
      setupBlocked: count('setup_blocked'),
      unscored: count('unscored'),
      notRun: count('not_run'),
      observedRate: observed ? passed / observed : null,
      fullRate: observed === cases.length ? passed / observed : null,
    };
  }),
);
console.log(JSON.stringify({ since: new Date(since).toISOString(), summary, matrix }, null, 2));

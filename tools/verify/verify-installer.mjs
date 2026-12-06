// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { MODEL_CHOICES } from '../../packages/runtime/src/hardware/model-catalog.mjs';
import { validateInstallerCatalog } from '../localization/installer-catalog.mjs';
if (process.platform !== 'win32') throw new Error('Native installer verification runs on Windows');
const parent = path.join(root, '.runtime/installer-verification');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'ui-'));
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const { tag } = JSON.parse(readFileSync(path.join(root, 'config/release.json'), 'utf8'));
const experimental = /^v(\d+\.\d+\.\d+)-experimental\.(\d+)$/u.exec(tag);
const displayVersion = experimental?.[1] === version ? `${version}E${experimental[2]}` : version;
const catalog = JSON.parse(readFileSync(path.join(root, 'config/installer-text.json'), 'utf8'));
const comparison = JSON.parse(
  readFileSync(path.join(root, 'config/installer-model-comparison.json'), 'utf8'),
);
const locales = JSON.parse(
  readFileSync(path.join(root, 'config/interface-locales.json'), 'utf8'),
).locales;
const available = validateInstallerCatalog(catalog, locales);
const pages = [
  'interface',
  'license',
  'character',
  'location',
  'conversation',
  'device',
  'model',
  'voice',
  'components',
  'review',
  'progress',
  'finish',
];
const comparisonRows = [
  'bestFor',
  'quality',
  'ram',
  'vram',
  'speed',
  'fit',
  'disk',
  'inputs',
  'model',
  'parameters',
  'status',
];
const modelIds = MODEL_CHOICES.map(({ id }) => id).sort();
assert.equal(comparison.schemaVersion, 1, 'Unknown model comparison schema');
assert.deepEqual(Object.keys(comparison.models).sort(), modelIds, 'Model details are incomplete');
assert.deepEqual(
  comparison.families.flatMap(({ models }) => models).sort(),
  modelIds,
  'Model families must contain each installer profile exactly once',
);
const familyIds = comparison.families.map(({ id }) => id);
assert.equal(new Set(familyIds).size, familyIds.length, 'Duplicate model comparison family');
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
for (const { id, logo } of comparison.families) {
  assert.match(id, /^[a-z][a-z0-9-]+$/u, 'Invalid model family ID');
  assert.equal(logo, `config/installer-model-logos/${id}.png`, 'Model family logo path mismatch');
  assert.ok(
    readFileSync(path.join(root, logo)).subarray(0, 8).equals(pngSignature),
    `Invalid model family logo for ${id}`,
  );
}

function verifyModelComparison(report, language) {
  const text = catalog[language].modelCompare;
  const translate = (key) => text[key.split('.').at(-1)];
  assert.deepEqual(
    report.rowLabels,
    comparisonRows.map((key) => text[key]),
    `Comparison row labels are incomplete or out of order in ${language}`,
  );
  assert.deepEqual(
    report.columns.map(({ id }) => id),
    familyIds,
    `Comparison families are incomplete or out of order in ${language}`,
  );
  const displayedModels = report.columns.map(({ id, models, index, values }, position) => {
    const expected = comparison.families[position].models;
    assert.deepEqual(models, expected, `Model options differ for ${id} in ${language}`);
    assert.ok(
      Number.isInteger(index) && index >= 0 && index < expected.length,
      `No model displayed for ${id} in ${language}`,
    );
    assert.equal(values.length, comparisonRows.length, `Missing values for ${id} in ${language}`);
    assert.ok(
      values.every(
        (value, row) =>
          typeof value === 'string' && (value.trim() || comparisonRows[row] === 'status'),
      ),
      `Empty comparison value for ${id} in ${language}`,
    );
    const displayed = models[index];
    const { name, purposeKey, qualityKey, speedKey, inputKey, parametersKey, parameters, size } =
      comparison.models[displayed];
    const expectedValues = {
      bestFor: translate(purposeKey),
      quality: translate(qualityKey),
      speed: translate(speedKey),
      inputs: translate(inputKey),
      model: name,
      parameters: parametersKey ? translate(parametersKey) : (parameters ?? size),
    };
    for (const [row, value] of Object.entries(expectedValues))
      assert.equal(
        values[comparisonRows.indexOf(row)],
        value,
        `Incorrect ${row} for ${displayed} in ${language}`,
      );
    return displayed;
  });
  assert.ok(
    displayedModels.includes(report.profile),
    `The selected installation profile is missing from the comparison in ${language}`,
  );
  const inventory = report.items.map((row) => row.split(' | '));
  assert.deepEqual(
    inventory.map(([id]) => id).sort(),
    modelIds,
    `Installer model diagnostics are incomplete in ${language}`,
  );
  for (const { id, model, experimental } of MODEL_CHOICES) {
    const row = inventory.find(([profileId]) => profileId === id);
    assert.ok(
      row.includes(model + (experimental ? ' (BETA)' : '')) &&
        row.some((field) => field.startsWith('RAM ')) &&
        row.some((field) => field.startsWith('VRAM ')),
      `Model requirements or model state are incomplete for ${id} in ${language}`,
    );
  }
}
const options = process.argv.slice(2);
if (options.some((arg) => !/^--(?:dpi=\d+|locales=[A-Za-z,-]+|page-cache)$/.test(arg)))
  throw new Error('Supported options are --dpi=96, --locales=en,ru and --page-cache');
const checkPageCache = options.includes('--page-cache');
const languages =
  options
    .find((arg) => arg.startsWith('--locales='))
    ?.slice(10)
    .split(',') ?? (checkPageCache ? ['en'] : available);
if (languages.some((id) => !available.includes(id)))
  throw new Error('Unknown installer verification language');
if (checkPageCache && languages.length !== 1)
  throw new Error('Use one starting locale for a page-cache verification run');
const dpi = Number(options.find((arg) => arg.startsWith('--dpi='))?.slice(6) ?? 96);
if (![96, 120, 144, 168, 192, 240, 288, 384].includes(dpi))
  throw new Error('Unsupported verification DPI');
const result = spawnSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-STA',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    path.join(root, 'packages/installer/windows/wizard.ps1'),
    '-VerificationDirectory',
    folder,
    '-VerificationLanguages',
    languages.join(','),
    '-VerificationDpi',
    String(dpi),
    ...(checkPageCache ? ['-VerificationFault', 'page-cache', '-Language', languages[0]] : []),
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    // Rendering every locale needs more time on shared CI than a small locale
    // sample. Keep a finite per-language allowance without dropping coverage.
    timeout: Math.max(90000, 30000 + languages.length * 8500),
  },
);
if (result.error || result.status !== 0) throw new Error(result.error?.message || result.stderr);
if (checkPageCache) {
  const report = JSON.parse(readFileSync(path.join(folder, 'page-cache.json'), 'utf8'));
  assert.equal(report.passed, true);
  assert.equal(report.pagesPrepared, pages.length);
  assert.ok(report.roundTrips >= 5, 'Rapid page changes were not verified');
  assert.equal(report.initialDpi, dpi);
  assert.notEqual(report.newDpi, dpi);
  assert.equal(report.initialLanguage, languages[0]);
  assert.notEqual(report.newLanguage, languages[0]);
  assert.equal(report.device, 'cpu');
  assert.equal(report.profile, 'balanced');
  assert.equal(report.installationStarted, false);
  const events = readFileSync(path.join(folder, 'ui.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const exceptions = events.filter(({ kind }) => /^ui-.*-exception$/.test(kind));
  assert.deepEqual(exceptions, [], 'The wizard logged an exception during page-cache verification');
  const cacheEvents = events.filter(({ kind }) => kind === 'page-cache-ready');
  assert.equal(cacheEvents.length, 3, 'Only startup, locale, and DPI should prepare the cache');
  const firstVisible = events.findIndex(
    ({ kind, message }) => kind === 'ui-visibility' && message === 'True',
  );
  assert.ok(
    firstVisible >= 0 && firstVisible < events.indexOf(cacheEvents[0]),
    'The first page must paint while the remaining pages are being prepared',
  );
  console.log(JSON.stringify({ ...report, folder }));
  process.exit(0);
}
const expectedImages = languages.flatMap((language) =>
  pages.map((page) => `${language}-${page}.png`),
);
const files = new Set(readdirSync(folder));
if (expectedImages.some((name) => !files.has(name)))
  throw new Error('Not every installer page rendered');
for (const language of languages) {
  const choice = JSON.parse(readFileSync(path.join(folder, language + '-selection.json'), 'utf8'));
  if (choice.index < 0 || !choice.text.startsWith(language + ' | '))
    throw new Error('Installer language selection is not initialized');
  if (choice.items.length !== available.length)
    throw new Error('Installer language picker is incomplete');
  if (choice.appIndex < 0 || choice.appItems.length !== available.length)
    throw new Error('Capri interface language picker is incomplete');
  const models = JSON.parse(readFileSync(path.join(folder, language + '-models.json'), 'utf8'));
  verifyModelComparison(models, language);
  const layout = JSON.parse(readFileSync(path.join(folder, language + '-layout.json'), 'utf8'));
  if (layout.versionLabel !== 'v' + displayVersion)
    throw new Error('Installer does not display its exact package version: ' + language);
  if (
    layout.rtl !== (locales.find(({ id }) => id === language).direction === 'rtl') ||
    !layout.scrollable
  )
    throw new Error('Installer direction or scrolling is incorrect: ' + language);
  if (
    layout.voiceError !== catalog[language].voiceProfileMissing ||
    layout.title !== catalog[language].title
  )
    throw new Error('Installer errors or title are not translated: ' + language);
  if (
    layout.dpi !== dpi ||
    layout.fontUnit !== 'Pixel' ||
    !layout.perMonitorV2 ||
    layout.footerBottom > layout.clientHeight
  )
    throw new Error('Installer DPI or footer bounds are incorrect: ' + language);
}
console.log(
  JSON.stringify({
    passed: true,
    nativePages: expectedImages.length,
    languages,
    dpi,
    folder,
    installationStarted: false,
    ownerDataAccessed: false,
  }),
);

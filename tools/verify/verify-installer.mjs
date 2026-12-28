// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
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
// Recovery reuses the finish view. The two additional prewarmed views are
// the alternate progress character and the successful completion layout.
const steps = ['character', 'model', 'components', 'review', 'progress', 'finish'];
const pages = [...steps, 'recovery', 'model-api', 'model-huggingface'];
const cacheViews = [...steps, 'progress-johnny', 'finish-success'];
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

// The native fixture tests company switching and the picker itself. Check all
// translated details consumed by both the compact selector and comparison dialog.
function verifyModelCatalog(language) {
  const text = catalog[language].modelCompare;
  const checkKey = (key) => {
    assert.ok(
      key.startsWith('modelCompare.') && text[key.split('.').at(-1)]?.trim(),
      `Missing ${key} in ${language}`,
    );
  };
  for (const { descriptionKey } of comparison.families) checkKey(descriptionKey);
  for (const id of modelIds) {
    const { name, purposeKey, qualityKey, speedKey, inputKey, parametersKey, parameters, size } =
      comparison.models[id];
    assert.ok(name?.trim(), `Missing model name for ${id}`);
    for (const key of [purposeKey, qualityKey, speedKey, inputKey]) checkKey(key);
    if (parametersKey) checkKey(parametersKey);
    else assert.ok(parameters || size, `Missing parameter count for ${id}`);
  }
}

function verifyScreenshots(names) {
  const seen = new Set();
  for (const name of names) {
    const frame = readFileSync(path.join(folder, name));
    assert.ok(frame.subarray(0, 8).equals(pngSignature), `Invalid installer screenshot: ${name}`);
    assert.ok(frame.readUInt32BE(16) > 0 && frame.readUInt32BE(20) > 0, `Empty frame: ${name}`);
    const digest = createHash('sha256').update(frame).digest('hex');
    assert.ok(!seen.has(digest), `Wizard did not change pages before rendering ${name}`);
    seen.add(digest);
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
    // Each locale now also tests company/model changes and edits from review.
    timeout: Math.max(90000, 30000 + languages.length * 30000),
  },
);
if (result.error || result.status !== 0) throw new Error(result.error?.message || result.stderr);
const events = readFileSync(path.join(folder, 'ui.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
const exceptions = events.filter(({ kind }) => /^ui-.*-exception$/.test(kind));
assert.deepEqual(exceptions, [], 'The wizard logged an exception during verification');
if (checkPageCache) {
  const report = JSON.parse(readFileSync(path.join(folder, 'page-cache.json'), 'utf8'));
  assert.equal(report.passed, true);
  assert.equal(report.pagesPrepared, cacheViews.length);
  verifyScreenshots([
    'model-after-character.png',
    'character-after-model.png',
    'license-feedback.png',
  ]);
  assert.ok(report.roundTrips >= 5, 'Rapid page changes were not verified');
  assert.equal(report.initialDpi, dpi);
  assert.notEqual(report.newDpi, dpi);
  assert.equal(report.initialLanguage, languages[0]);
  assert.notEqual(report.newLanguage, languages[0]);
  assert.equal(report.device, 'cpu');
  assert.equal(report.profile, 'balanced');
  assert.equal(report.installationStarted, false);
  const cacheEvents = events.filter(({ kind }) => kind === 'page-cache-ready');
  assert.equal(cacheEvents.length, 3, 'Only startup, locale, and DPI should prepare the cache');
  const firstVisible = events.findIndex(
    ({ kind, message }) => kind === 'ui-visibility' && message === 'True',
  );
  assert.ok(
    firstVisible >= 0 && firstVisible > events.indexOf(cacheEvents[0]),
    'The entire cache must be ready before revealing the first page',
  );
  console.log(JSON.stringify({ ...report, folder }));
  process.exit(0);
}
for (const language of languages) {
  verifyScreenshots(pages.map((page) => `${language}-${page}.png`));
  verifyModelCatalog(language);
  const modes = JSON.parse(readFileSync(path.join(folder, language + '-model-cache.json'), 'utf8'));
  assert.equal(modes.passed, true);
  assert.deepEqual(
    modes.samples.map(({ mode }) => mode),
    ['api', 'huggingface', 'local', 'api', 'huggingface', 'local'],
  );
  const choice = JSON.parse(readFileSync(path.join(folder, language + '-selection.json'), 'utf8'));
  assert.ok(available.includes(choice.interfaceLanguage), `Invalid app locale for ${language}`);
  assert.ok(choice.conversationLanguage, `Missing conversation language for ${language}`);
  assert.ok(choice.characterId, `Missing selected character for ${language}`);
  assert.ok(
    ['local', 'api'].includes(choice.inferenceMode),
    `Invalid inference mode for ${language}`,
  );
  if (choice.inferenceMode === 'local' && choice.modelSource === 'catalog') {
    assert.ok(modelIds.includes(choice.profile), `Invalid selected model for ${language}`);
  }
  const layout = JSON.parse(readFileSync(path.join(folder, language + '-layout.json'), 'utf8'));
  assert.equal(layout.languageCount, available.length, `Incomplete locales for ${language}`);
  assert.equal(layout.rtl, locales.find(({ id }) => id === language).direction === 'rtl');
  assert.equal(layout.title, catalog[language].title, `Invalid installer title for ${language}`);
  assert.equal(
    layout.versionLabel.replace(/^v/, ''),
    displayVersion,
    `Wrong version for ${language}`,
  );
  if (
    layout.dpi !== dpi ||
    layout.fontUnit !== 'Pixel' ||
    !layout.perMonitorV2 ||
    !(layout.footerBottom > 0 && layout.footerBottom <= layout.clientHeight)
  )
    throw new Error('Installer DPI or footer bounds are incorrect: ' + language);
}
console.log(
  JSON.stringify({
    passed: true,
    nativePages: pages.length * languages.length,
    languages,
    dpi,
    folder,
    installationStarted: false,
    ownerDataAccessed: false,
  }),
);

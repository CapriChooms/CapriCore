// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformPreviewSource } from '../tools/preview/build-installer-cyberpunk.mjs';
import { auditInstallerPreview } from '../tools/verify/verify-installer-cyberpunk.mjs';

test('the preview changes only reversible visual constructors and the three theme hooks', () => {
  for (const [file, wizard] of [
    ['wizard-ui.ps1', true],
    ['memory-budget-ui.ps1', false],
  ]) {
    const original = readFileSync(
      new URL('../packages/installer/windows/' + file, import.meta.url),
      'utf8',
    );
    const result = transformPreviewSource(original, { wizard, budget: !wizard });
    assert.equal(result.normalized, original);
    assert.notEqual(result.text, original);
    if (wizard) assert.match(result.text, /Update-CapriCyberpunkPreview \$body/u);
    assert.ok(
      result.patches.every(
        ({ name }) =>
          name.startsWith('constructor:') ||
          name.startsWith('palette:') ||
          ['theme import', 'theme initialization', 'theme refresh'].includes(name),
      ),
    );
    assert.equal(
      result.patches.filter(({ name }) => !name.startsWith('constructor:')).length,
      wizard ? 3 : original.includes('New-Object Capri.Setup.Cyberpunk.') ? 0 : 4,
    );
    for (const expression of [
      'Start-CapriInstall',
      'Save-CapriPage',
      '$script:uiLease',
      'New-CapriSession',
    ])
      assert.equal(result.text.split(expression).length, original.split(expression).length);
  }
});

test('the preview audit recognizes the selected skin with shared production controls', () => {
  const parent = fileURLToPath(new URL('../.runtime/', import.meta.url));
  mkdirSync(parent, { recursive: true });
  using source = mkdtempDisposableSync(path.join(parent, 'skin-audit-'));
  const windows = path.join(source.path, 'packages/installer/windows');
  mkdirSync(path.dirname(windows), { recursive: true });
  cpSync(new URL('../packages/installer/windows/', import.meta.url), windows, { recursive: true });
  assert.equal(auditInstallerPreview(source.path)[0].production, true);

  for (const [file, options] of [
    ['wizard-ui.ps1', { wizard: true }],
    ['memory-budget-ui.ps1', { budget: true }],
  ]) {
    const staged = path.join(windows, file);
    const original = readFileSync(staged, 'utf8');
    writeFileSync(staged, transformPreviewSource(original, options).text);
  }
  assert.match(
    readFileSync(path.join(windows, 'wizard-ui.ps1'), 'utf8'),
    /New-Object Capri\.Setup\.Cyberpunk\./u,
  );
  assert.equal(auditInstallerPreview(source.path)[0].production, false);
});

test('ambiguous or absent wizard hook anchors refuse a preview instead of guessing', () => {
  const original = readFileSync(
    new URL('../packages/installer/windows/wizard-ui.ps1', import.meta.url),
    'utf8',
  );
  assert.throws(
    () =>
      transformPreviewSource(
        original.replace('Initialize-CapriCyberpunkTheme', 'Missing-ThemeInitialization'),
        {
          wizard: true,
        },
      ),
    /theme initialization anchor/,
  );
  assert.throws(
    () =>
      transformPreviewSource(
        original +
          '\nInitialize-CapriCyberpunkTheme $form $sidebar $body $footer $brand $releaseLabel $steps $back $next $cancel $pause',
        {
          wizard: true,
        },
      ),
    /theme initialization anchor/,
  );
  assert.throws(
    () =>
      transformPreviewSource(
        original.replace('Update-CapriCyberpunkTheme $body', 'Update-CapriCyberpunkTheme $form'),
        { wizard: true },
      ),
    /theme refresh anchor/,
  );
});

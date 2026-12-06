// SPDX-License-Identifier: GPL-3.0-only
// A full-installer update started by Capri reuses the installation's choices:
// Setup accepts --update <folder>, hands it to the wizard, and the wizard starts
// installing at once (falling back to its first page if it cannot).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { root } from '../packages/runtime/src/host/paths.mjs';
import { temporaryFolders } from './temporary-folders.mjs';

const windows = process.platform === 'win32';
const folder = temporaryFolders('capri-installer-quiet-update-', path.join(root, '.runtime'));
const windowsDir = path.join(root, 'packages/installer/windows');

let harness;
function compile() {
  if (harness) return harness;
  harness = path.join(folder(), 'update-arguments-harness.exe');
  const compiled = spawnSync(
    path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
    [
      '/nologo',
      '/target:exe',
      '/main:InstallerUpdateArgumentsHarness',
      '/out:' + harness,
      '/reference:System.Web.Extensions.dll',
      '/reference:System.IO.Compression.dll',
      '/reference:System.IO.Compression.FileSystem.dll',
      path.join(windowsDir, 'launcher.cs'),
      path.join(windowsDir, 'setup-localization.cs'),
      path.join(root, 'tests/fixtures/installer-update-arguments-harness.cs'),
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30000 },
  );
  assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
  return harness;
}
const parse = (...args) =>
  spawnSync(compile(), args, { encoding: 'utf8', windowsHide: true, timeout: 8000 }).stdout;

test(
  'Setup reads --update with an installation folder, alone or with a language',
  { skip: !windows },
  () => {
    assert.equal(parse(), '|');
    assert.equal(parse('--language=de'), 'de|');
    assert.equal(parse('--update', 'C:\\Users\\Someone\\Capri'), '|C:\\Users\\Someone\\Capri');
    assert.equal(parse('--update', 'C:/Users/Someone/Capri/'), '|C:\\Users\\Someone\\Capri');
    assert.equal(parse('--language=en', '--update', 'D:\\Apps\\Capri\\'), 'en|D:\\Apps\\Capri');
    assert.equal(parse('--update', '\\\\server\\share\\Capri'), '|\\\\server\\share\\Capri');
  },
);

test('Setup refuses a malformed or repeated update folder', { skip: !windows }, () => {
  for (const args of [
    ['--update'],
    ['--update', 'Capri'],
    ['--update', 'C:Capri'],
    ['--update', '\\Capri'],
    ['--update', 'C:\\'],
    ['--update', 'C:\\Capri" -VerificationDirectory "x'],
    ['--update', 'C:\\A', '--update', 'C:\\B'],
    ['--language=de', '--language=en'],
    ['--language='],
    ['--extract-only'],
    ['--unknown'],
  ])
    assert.equal(parse(...args), 'rejected', JSON.stringify(args));
});

test('the launcher passes the update folder to the wizard as -UpdateTarget', () => {
  const launcher = readFileSync(path.join(windowsDir, 'launcher.cs'), 'utf8');
  assert.match(launcher, /" -UpdateTarget \\""\+wizardArguments\.UpdateTarget\+"\\""/);
  const wizard = readFileSync(path.join(windowsDir, 'wizard.ps1'), 'utf8');
  assert.match(wizard.split(/\r?\n/)[0], /\[string\]\$UpdateTarget\)$/);
});

test('the wizard starts a quiet update only when asked, and never for verification or reconnection', () => {
  const ui = readFileSync(path.join(windowsDir, 'wizard-ui.ps1'), 'utf8');
  assert.match(
    ui,
    /^if\(\$UpdateTarget -and -not \$ReconnectSession -and -not \$VerificationDirectory\)\{\$form\.Add_Shown\(\{Start-CapriQuietUpdate\}\)\}$/m,
  );
  const quiet = ui.slice(
    ui.indexOf('function Start-CapriQuietUpdate'),
    ui.indexOf('function Show-CapriCompletionNotice'),
  );
  // Same preselection as the wizard, Capri stopped first, and a clean fallback.
  assert.ok(quiet.indexOf('Load-CapriRepairSettings') < quiet.indexOf('Start-CapriInstall'));
  assert.ok(quiet.indexOf('Wait-CapriInstallationStopped') < quiet.indexOf('Start-CapriInstall'));
  assert.match(quiet, /status -ne 'complete'/);
  assert.match(
    quiet,
    /catch\{[\s\S]*acceptLicense=\$false[\s\S]*acceptDownloads=\$false[\s\S]*\$script:page='interface'/,
  );
});

test('the changed installer scripts parse without errors', { skip: !windows }, () => {
  const script = ['wizard.ps1', 'wizard-ui.ps1']
    .map(
      (name) =>
        `$e=$null;[void][Management.Automation.Language.Parser]::ParseFile('${path.join(windowsDir, name)}',[ref]$null,[ref]$e);if($e.Count){$e|%{$_.ToString()};exit 1}`,
    )
    .join(';');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test(
  'Capri stops the installation it hands to Setup only after its processes exit',
  { skip: !windows },
  () => {
    // Wait-CapriInstallationStopped is a plain function: load it alone and run it
    // against a synthetic installation whose marker names this test's own process.
    const ui = readFileSync(path.join(windowsDir, 'wizard-ui.ps1'), 'utf8');
    const start = ui.indexOf('function Wait-CapriInstallationStopped');
    const body = ui.slice(start, ui.indexOf('function Start-CapriQuietUpdate'));
    const target = folder();
    const run = (pid, seconds) =>
      spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          [
            'Add-Type -AssemblyName System.Windows.Forms',
            `. '${path.join(windowsDir, 'common.ps1')}'`,
            body,
            `New-Item -ItemType Directory -Force '${path.join(target, 'data/run')}' | Out-Null`,
            `Set-Content -LiteralPath '${path.join(target, 'data/run/desktop.json')}' -Value '{"pid":${pid}}'`,
            `if(Wait-CapriInstallationStopped '${target}' ${seconds}){'stopped'}else{'running'}`,
          ].join('\n'),
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 60000 },
      ).stdout.trim();
    assert.equal(run(process.pid, 1), 'running');
    assert.equal(run(0, 1), 'stopped');
    assert.equal(run(2147483646, 1), 'stopped');
  },
);

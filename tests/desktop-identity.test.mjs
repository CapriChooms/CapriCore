// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync, statSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { applicationId } from '../packages/runtime/src/host/desktop-identity.mjs';
import { root } from '../packages/runtime/src/host/paths.mjs';
import { temporaryFolders } from './temporary-folders.mjs';

const folder = temporaryFolders('capri-desktop-identity-unit-');

test('Windows application identity is stable per installation, independent of letter case', () => {
  assert.equal(applicationId(root), applicationId(root.toUpperCase()));
  assert.notEqual(applicationId(root), applicationId(root + '-other'));
  assert.match(applicationId(root), /^Overyx\.Capri\.[a-f0-9]{16}$/);
});

test(
  'private desktop branding works with an invalid inherited LIB and preserves Electron',
  { skip: process.platform !== 'win32' },
  async () => {
    // Never rebuild the owner's running desktop or its identity receipt.
    const fixture = folder();
    for (const name of [
      'package.json',
      'assets/default/app.ico',
      'packages/installer/windows/desktop-branding.cs',
      'tools/setup/prepare-desktop-identity.ps1',
      'packages/runtime/src/host/desktop-identity.mjs',
      'packages/runtime/src/host/windows-activation.mjs',
      'packages/runtime/src/host/paths.mjs',
      'packages/runtime/src/host/llama-bundle.mjs',
      'packages/runtime/src/atomic-json.mjs',
      'packages/runtime/src/huggingface/artifacts.mjs',
      'packages/runtime/src/huggingface/transport.mjs',
    ]) {
      const target = path.join(fixture, name);
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(path.join(root, name), target);
    }
    const installed = createRequire(import.meta.url)('electron');
    const original = path.join(fixture, 'node_modules/electron/dist/electron.exe');
    mkdirSync(path.dirname(original), { recursive: true });
    copyFileSync(installed, original);
    const wer = path.join(path.dirname(installed), 'electron_wer.dll');
    if (existsSync(wer)) copyFileSync(wer, path.join(path.dirname(original), 'electron_wer.dll'));
    const { ensureDesktopIdentity } = await import(
      pathToFileURL(path.join(fixture, 'packages/runtime/src/host/desktop-identity.mjs')).href
    );
    const hash = () => createHash('sha256').update(readFileSync(original)).digest('hex');
    const before = hash();
    const previousLibraryPath = process.env.LIB;
    const invalidLibraryPath = path.join(fixture, 'missing wxWidgets', 'lib');
    let executable;
    process.env.LIB = invalidLibraryPath;
    try {
      executable = await ensureDesktopIdentity(original);
      assert.equal(process.env.LIB, invalidLibraryPath);
    } finally {
      if (previousLibraryPath === undefined) delete process.env.LIB;
      else process.env.LIB = previousLibraryPath;
    }
    assert.equal(path.basename(executable), 'Capri.exe');
    assert.equal(path.dirname(executable), path.dirname(original));
    const modified = statSync(executable).mtimeMs;
    assert.equal(await ensureDesktopIdentity(original), executable);
    assert.equal(statSync(executable).mtimeMs, modified, 'A normal launch reuses the receipt');
    assert.equal(hash(), before);
    // Installed copies must also handle Windows launching Capri.exe with
    // no application argument. A receipt hit must repair a missing entry.
    const app = path.join(path.dirname(original), 'resources/app');
    assert.equal(existsSync(app), false);
    copyFileSync(executable, path.join(fixture, 'Capri.exe'));
    await ensureDesktopIdentity(original);
    const entry = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8')).main;
    assert.equal(entry, 'windows-activation.mjs');
    assert.equal(
      readFileSync(path.join(app, entry), 'utf8'),
      readFileSync(path.join(root, 'packages/runtime/src/host', entry), 'utf8'),
    );
    assert.equal(statSync(executable).mtimeMs, modified);
    const encoded = Buffer.from(executable, 'utf16le').toString('base64');
    const command = `$file=[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${encoded}')); (Get-Item -LiteralPath $file).VersionInfo | Select-Object FileDescription,ProductName | ConvertTo-Json -Compress`;
    const info = JSON.parse(
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
        windowsHide: true,
        encoding: 'utf8',
      }),
    );
    assert.equal(info.FileDescription, 'CapriCore');
    assert.equal(info.ProductName, 'CapriCore');
  },
);

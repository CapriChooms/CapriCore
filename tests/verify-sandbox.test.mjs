// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  _electron,
  sandboxedElectron,
  sandboxedLaunchOptions,
} from '../tools/verify/sandboxed-electron.mjs';

const root = path.resolve(import.meta.dirname, '..');

test('verification launches keep the Chromium sandbox on', () => {
  assert.deepEqual(sandboxedLaunchOptions({ args: ['main.mjs'], timeout: 5 }), {
    args: ['main.mjs'],
    timeout: 5,
    chromiumSandbox: true,
  });
  assert.deepEqual(sandboxedLaunchOptions(), { chromiumSandbox: true });
  assert.deepEqual(sandboxedLaunchOptions({ chromiumSandbox: true }), { chromiumSandbox: true });
});

test('verification refuses launches that would disable the sandbox', () => {
  assert.throws(() => sandboxedLaunchOptions({ chromiumSandbox: false }), /sandbox enabled/);
  for (const arg of ['--no-sandbox', '--no-sandbox=1'])
    assert.throws(() => sandboxedLaunchOptions({ args: ['main.mjs', arg] }), /sandbox enabled/);
  assert.doesNotThrow(() => sandboxedLaunchOptions({ args: ['--no-sandbox-and-more-text'] }));
  for (const value of [null, [], 'options'])
    assert.throws(() => sandboxedLaunchOptions(value), TypeError);
});

test('the wrapper forwards sandboxed options to Playwright', async () => {
  const calls = [];
  const electron = sandboxedElectron({ launch: async (options) => (calls.push(options), 'app') });
  assert.equal(await electron.launch({ args: ['x'] }), 'app');
  assert.deepEqual(calls, [{ args: ['x'], chromiumSandbox: true }]);
  await assert.rejects(electron.launch({ chromiumSandbox: false }), /sandbox enabled/);
  assert.equal(calls.length, 1);
  assert.equal(typeof _electron.launch, 'function');
});

test('every verify script launches Electron through the sandboxed wrapper', () => {
  const folder = path.join(root, 'tools/verify');
  const offenders = readdirSync(folder, { recursive: true })
    .filter((name) => /\.m?js$/.test(name) && path.basename(name) !== 'sandboxed-electron.mjs')
    .filter((name) => {
      const source = readFileSync(path.join(folder, name), 'utf8');
      return (
        /import\s*\{[^}]*\b_electron\b[^}]*\}\s*from\s*'playwright(?:-core)?'/.test(source) ||
        /chromiumSandbox:\s*false/.test(source)
      );
    });
  assert.deepEqual(offenders, []);
});

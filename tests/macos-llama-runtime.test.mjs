// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempDisposableSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import lock from '../config/upstream-lock.json' with { type: 'json' };
import {
  bundledLlamaPath,
  llamaBundleReady,
  LEGACY_LLAMA_VERSION,
  LLAMA_MACOS_X64_FILES,
  LLAMA_METAL_FILES,
  LLAMA_VULKAN_FILES,
} from '../packages/runtime/src/host/llama-bundle.mjs';
import { resolveExecutables } from '../packages/runtime/src/host/paths.mjs';
import { ensureQwen4Runtime } from '../packages/runtime/src/providers/services.mjs';
import {
  parseLlamaDevices,
  languageDeviceLaunch,
} from '../packages/runtime/src/hardware/model-devices.mjs';
import { saveModelDevices } from '../packages/runtime/src/model-device-settings.mjs';

test('managed Metal runtime requires the real Darwin libraries beside the executable', () => {
  using folder = mkdtempDisposableSync(path.join(realpathSync(os.tmpdir()), 'capri-metal-'));
  for (const [version, abi] of [
    [lock.llama.version, 1],
    [LEGACY_LLAMA_VERSION, 0],
  ]) {
    const executable = bundledLlamaPath(folder.path, version, 'darwin', 'arm64');
    const directory = path.dirname(executable);
    mkdirSync(directory, { recursive: true });
    for (const name of LLAMA_METAL_FILES)
      writeFileSync(path.join(directory, name.replace(/\.1\.dylib$/, `.${abi}.dylib`)), 'fixture');
    assert.equal(llamaBundleReady(executable), true);
    writeFileSync(path.join(directory, `libggml-metal.${abi}.dylib`), '');
    assert.equal(llamaBundleReady(executable), false);
  }
});

test('Intel macOS selects its CPU bundle and keeps it separate from Apple Silicon', () => {
  using folder = mkdtempDisposableSync(path.join(realpathSync(os.tmpdir()), 'capri-mac-x64-'));
  const { version } = lock.llama;
  const intel = bundledLlamaPath(folder.path, version, 'darwin', 'x64');
  const apple = bundledLlamaPath(folder.path, version, 'darwin', 'arm64');
  assert.notEqual(intel, apple);
  const resolve = (arch) =>
    resolveExecutables(
      { llamaVersion: version },
      { platform: 'darwin', arch, installation: folder.path, env: {} },
    ).llama;
  mkdirSync(path.dirname(apple), { recursive: true });
  writeFileSync(apple, 'Apple Silicon');
  assert.equal(resolve('x64'), null);
  mkdirSync(path.dirname(intel), { recursive: true });
  for (const name of LLAMA_MACOS_X64_FILES)
    writeFileSync(path.join(path.dirname(intel), name), 'fixture');
  assert.equal(resolve('x64'), intel);
  assert.equal(resolve('arm64'), apple);
  assert.equal(llamaBundleReady(intel), true);
  writeFileSync(path.join(path.dirname(intel), 'libggml-cpu.1.dylib'), '');
  assert.equal(llamaBundleReady(intel), false);
});

test('Windows chooses the new bundled engine or keeps a complete legacy installation usable', () => {
  using folder = mkdtempDisposableSync(path.join(realpathSync(os.tmpdir()), 'capri-llama-'));
  const legacy = bundledLlamaPath(folder.path, LEGACY_LLAMA_VERSION, 'win32');
  const current = bundledLlamaPath(folder.path, lock.llama.version, 'win32');
  const resolve = () =>
    resolveExecutables(
      { llamaVersion: lock.llama.version },
      { platform: 'win32', installation: folder.path, env: {} },
    ).llama;
  mkdirSync(path.dirname(legacy), { recursive: true });
  writeFileSync(legacy, 'incomplete');
  assert.equal(resolve(), null);
  for (const name of LLAMA_VULKAN_FILES)
    writeFileSync(path.join(path.dirname(legacy), name), 'fixture');
  assert.equal(resolve(), legacy);
  mkdirSync(path.dirname(current), { recursive: true });
  for (const name of LLAMA_VULKAN_FILES)
    writeFileSync(path.join(path.dirname(current), name), 'fixture');
  assert.equal(resolve(), current);
});

test('the Qwen4 preflight checks the actual llama.cpp build without blocking ordinary models', async () => {
  const version = (stdout) => async () => ({ stdout });
  const old = {
    execute: version('version: 12317 (783a59a7)'),
    executable: 'fixture',
    platform: 'win32',
  };
  await ensureQwen4Runtime('qwen3.5:0.8b', old);
  await assert.rejects(ensureQwen4Runtime('qwen4:35b-a3b', old), {
    code: 'CAPRI_LLAMA_QWEN4_RUNTIME',
    message: /Run CapriCore Setup/,
  });
  await ensureQwen4Runtime('qwen4:35b-a3b', {
    ...old,
    execute: version('version: 1.1.1-dev (build 13030, commit a0292428f)'),
  });
  await assert.rejects(
    ensureQwen4Runtime('qwen4:35b-a3b', { ...old, executable: null, platform: 'linux' }),
    {
      code: 'CAPRI_LLAMA_QWEN4_RUNTIME',
      message: /Update llama-server/,
    },
  );
});

test('the reported MTL ordinal can be saved and passed back to llama.cpp for language only', async () => {
  using folder = mkdtempDisposableSync(path.join(realpathSync(os.tmpdir()), 'capri-mtl-device-'));
  const rows = parseLlamaDevices(
    '  MTL0: Apple M1 (5461 MiB, 5460 MiB free)\n  BLAS: Accelerate (0 MiB, 0 MiB free)',
    'metal',
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Apple M1');
  assert.equal(rows[0].totalBytes, 5461 * 2 ** 20);
  saveModelDevices(folder.path, { language: rows[0].id, voice: 'cpu' });
  const launch = await languageDeviceLaunch(folder.path, 'llama-server', {
    probe: async () => rows,
  });
  assert.equal(launch.env.CAPRI_LLAMA_DEVICE, 'MTL0');
  assert.throws(() => saveModelDevices(folder.path, { language: 'cpu', voice: rows[0].id }));
});

test(
  'a bad local release archive never replaces an installed macOS engine',
  {
    skip: process.platform !== 'darwin' || !['x64', 'arm64'].includes(process.arch),
  },
  () => {
    using folder = mkdtempDisposableSync(
      path.join(realpathSync(os.tmpdir()), 'capri-mac-archive-'),
    );
    const executable = bundledLlamaPath(folder.path, lock.llama.version, 'darwin');
    mkdirSync(path.dirname(executable), { recursive: true });
    writeFileSync(executable, 'existing runtime');
    const archive = path.join(folder.path, 'bad.tar.gz');
    writeFileSync(archive, 'invalid archive');
    const script = fileURLToPath(
      new URL('../tools/setup/prepare-macos-llama.mjs', import.meta.url),
    );
    const result = spawnSync(process.execPath, [script, folder.path, archive], {
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /pinned size or SHA-256/);
    assert.ok(existsSync(executable));
  },
);

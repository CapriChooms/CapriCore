// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from '../packages/runtime/src/host/paths.mjs';
import { processStartedAt } from '../packages/runtime/src/host/processes.mjs';
import {
  desktopPlatformSupported,
  prepareLinuxElectron,
} from '../packages/runtime/src/desktop-launcher.mjs';
import { randomUUID } from 'node:crypto';
import { ELECTRON_RUNTIME_FILES } from '../packages/runtime/src/host/electron-bundle.mjs';

const parent = path.join(root, '.runtime/desktop-launcher-tests');
mkdirSync(parent, { recursive: true });

test('a stalled Linux Electron download has a bounded wait and leaves no running installer', () => {
  using download = mkdtempDisposableSync(path.join(parent, 'linux-electron-'));
  const pidFile = path.join(download.path, 'installer.pid');
  writeFileSync(
    path.join(download.path, 'install.js'),
    `import { writeFileSync } from 'node:fs';
     writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
     process.on('SIGTERM', () => {});
     setInterval(() => {}, 1000);`,
  );
  assert.throws(() => prepareLinuxElectron(download.path, { timeoutMs: 1500 }), {
    code: 'CAPRI_ELECTRON_INSTALL_TIMEOUT',
    message: /Check your connection/u,
  });
  const pid = Number(readFileSync(pidFile, 'utf8'));
  assert.ok(Number.isInteger(pid) && pid > 0);
  assert.equal(processStartedAt(pid), null);
});

function fixture() {
  const folder = mkdtempSync(path.join(parent, 'fixture-'));
  cpSync(path.join(root, 'packages/runtime/src'), path.join(folder, 'packages/runtime/src'), {
    recursive: true,
  });
  mkdirSync(path.join(folder, 'config'), { recursive: true });
  for (const name of ['core.json', 'core.schema.json', 'core.local.schema.json'])
    cpSync(path.join(root, 'config', name), path.join(folder, 'config', name));
  writeFileSync(path.join(folder, 'config/core.local.json'), '{}');
  const records = {
    'data/openclaw/openclaw.json': JSON.stringify({
      agents: { defaults: { model: { primary: 'capri-api/fixture/model' }, skipBootstrap: false } },
      models: { providers: { 'capri-api': { apiKey: '${CAPRI_REMOTE_PROXY_TOKEN}' } } },
    }),
    'data/openclaw/gateway-token': 'synthetic-local-fixture-token\n',
    'data/workspace/USER.md': '# User\n\nSynthetic fixture preference.\n',
    'data/workspace/MEMORY.md': '# Memory\n\nSynthetic fixture memory.\n',
    'data/desktop/inference-api.json': '{"enabled":true,"profileId":"fixture-profile"}',
    'data/secrets/inference-api-profiles.json': '{"schemaVersion":1,"profiles":[]}',
  };
  for (const [name, text] of Object.entries(records)) {
    const file = path.join(folder, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  const snapshot = () =>
    Object.fromEntries(
      Object.keys(records).map((name) => {
        const file = path.join(folder, name);
        return [
          name,
          {
            hash: createHash('sha256').update(readFileSync(file)).digest('hex'),
            mtime: statSync(file).mtimeMs,
          },
        ];
      }),
    );
  return {
    folder,
    snapshot,
    launcher: () =>
      import(pathToFileURL(path.join(folder, 'packages/runtime/src/desktop-launcher.mjs')).href),
  };
}

test(
  'a verified running desktop is restored without initializing config, memory or credentials',
  { skip: process.platform !== 'win32' || process.arch !== 'x64' },
  async (t) => {
    const f = fixture();
    const marker = {
      pid: process.pid,
      startedAt: processStartedAt(process.pid),
      projectRoot: f.folder,
    };
    assert(marker.startedAt);
    mkdirSync(path.join(f.folder, 'data/run'), { recursive: true });
    writeFileSync(path.join(f.folder, 'data/run/desktop.json'), JSON.stringify(marker));
    const before = f.snapshot();
    const previous = process.env.CAPRI_LAUNCH_NONCE;
    process.env.CAPRI_LAUNCH_NONCE = '1'.repeat(32);
    t.after(() => {
      if (previous === undefined) delete process.env.CAPRI_LAUNCH_NONCE;
      else process.env.CAPRI_LAUNCH_NONCE = previous;
    });
    const { startDesktop } = await f.launcher();
    const started = [];
    const result = await startDesktop({ wait: true, onStarted: (value) => started.push(value) });
    assert.deepEqual(result, { ...marker, alreadyRunning: true });
    assert.deepEqual(started, [result]);
    assert.deepEqual(f.snapshot(), before);
    assert.equal(existsSync(path.join(f.folder, 'data/workspace/PERSONALITY.md')), false);
    assert.deepEqual(
      JSON.parse(readFileSync(path.join(f.folder, 'data/run/desktop.show'), 'utf8')),
      { show: true, launchNonce: '1'.repeat(32) },
    );
  },
);

test(
  'a missing desktop runtime cannot initialize owner files before reporting a repair error',
  { skip: process.platform !== 'win32' || process.arch !== 'x64' },
  async () => {
    const f = fixture(),
      before = f.snapshot();
    const { startDesktop } = await f.launcher();
    await assert.rejects(startDesktop(), /desktop download is incomplete/);
    assert.deepEqual(f.snapshot(), before);
    assert.equal(existsSync(path.join(f.folder, 'data/workspace/PERSONALITY.md')), false);
  },
);

test(
  'waiting for the desktop preserves an exit code after the native process has started',
  { skip: process.platform !== 'win32' || process.arch !== 'x64', timeout: 20000 },
  async (t) => {
    const f = fixture();
    t.after(() => rmSync(f.folder, { recursive: true, force: true }));
    cpSync(path.join(root, 'config/workspace'), path.join(f.folder, 'config/workspace'), {
      recursive: true,
    });
    const electron = path.join(f.folder, 'node_modules/electron');
    for (const name of ELECTRON_RUNTIME_FILES) {
      const file = path.join(electron, 'dist', name);
      mkdirSync(path.dirname(file), { recursive: true });
      if (name === 'electron.exe') copyFileSync(process.execPath, file);
      else writeFileSync(file, 'fixture component');
    }
    writeFileSync(path.join(electron, 'package.json'), '{"version":"45.5.0"}');
    writeFileSync(path.join(electron, 'dist/version'), '45.5.0');
    writeFileSync(
      path.join(f.folder, 'packages/runtime/src/host/desktop-identity.mjs'),
      'export const ensureDesktopIdentity = async (executable) => executable;',
    );
    const entry = path.join(f.folder, 'apps/desktop/main.mjs');
    mkdirSync(path.dirname(entry), { recursive: true });
    writeFileSync(
      entry,
      `import { existsSync } from 'node:fs';
      const release = new URL('./exit-fixture', import.meta.url);
      setInterval(() => { if (existsSync(release)) process.exit(17); }, 20);
      setTimeout(() => process.exit(1), 15000);`,
    );
    const { startDesktop } = await f.launcher();
    await assert.rejects(
      startDesktop({
        wait: true,
        onStarted: () => writeFileSync(path.join(path.dirname(entry), 'exit-fixture'), ''),
      }),
      { code: 'CAPRI_DESKTOP_EXIT', exitCode: 17 },
    );
  },
);

test(
  'a committed update receipt cannot trap the desktop launcher while interrupted installation remains blocked',
  { skip: process.platform !== 'win32' || process.arch !== 'x64' },
  async () => {
    const f = fixture();
    const id = randomUUID();
    const saved = path.join(f.folder, '.runtime/updates/backups', id);
    mkdirSync(saved, { recursive: true });
    writeFileSync(
      path.join(f.folder, '.runtime/updates/active.json'),
      JSON.stringify({ schemaVersion: 1, id }),
    );
    const journal = path.join(saved, 'journal.json');
    writeFileSync(journal, JSON.stringify({ schemaVersion: 1, id, phase: 'installing' }));
    const { startDesktop } = await f.launcher();
    const before = f.snapshot();
    await assert.rejects(startDesktop(), /update is in progress or was interrupted/);
    for (const phase of ['complete', 'rolled-back']) {
      writeFileSync(journal, JSON.stringify({ schemaVersion: 1, id, phase }));
      await assert.rejects(startDesktop(), /desktop download is incomplete/);
    }
    assert.deepEqual(f.snapshot(), before);
    assert.equal(existsSync(path.join(f.folder, '.runtime/updates/active.json')), true);
  },
);

test('the desktop supports native Intel and Apple Silicon Macs and existing platforms', () => {
  for (const [platform, arch] of [
    ['win32', 'x64'],
    ['linux', 'x64'],
    ['linux', 'arm64'],
    ['darwin', 'arm64'],
    ['darwin', 'x64'],
  ])
    assert.equal(desktopPlatformSupported(platform, arch), true, platform + ' ' + arch);
  for (const [platform, arch] of [
    ['win32', 'arm64'],
    ['linux', 'ia32'],
    ['darwin', 'ia32'],
    ['freebsd', 'x64'],
  ])
    assert.equal(desktopPlatformSupported(platform, arch), false, platform + ' ' + arch);
});

test(
  'the Linux launcher script accepts x86-64 and arm64 machines',
  { skip: process.platform === 'win32' },
  async () => {
    const { spawnSync } = await import('node:child_process');
    using bin = mkdtempDisposableSync(path.join(parent, 'uname-'));
    const run = (machine) => {
      writeFileSync(
        path.join(bin.path, 'uname'),
        `#!/bin/sh
case "$1" in -s) echo Linux ;; -m) echo ${machine} ;; esac
`,
        { mode: 0o755 },
      );
      return spawnSync('bash', [path.join(root, 'start-capri.sh')], {
        encoding: 'utf8',
        env: { PATH: bin.path + path.delimiter + process.env.PATH, DISPLAY: '' },
      });
    };
    for (const machine of ['x86_64', 'aarch64']) {
      const result = run(machine);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /desktop session with X11 or XWayland/);
    }
    const other = run('riscv64');
    assert.equal(other.status, 1);
    assert.match(other.stderr, /This preview uses Linux on x86-64 or arm64/);
  },
);

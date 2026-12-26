// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  openSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  acquireInstallationLease,
  installationLeaseActive,
} from '../packages/runtime/src/host/installation-lease.mjs';
import { updateBlocksStartup } from '../packages/runtime/src/host/update-state.mjs';
import { beginSetup, recoverSetup } from '../packages/installer/src/setup-transaction.mjs';

const scratch = () => mkdtempDisposableSync(path.join(tmpdir(), 'capri-setup-recovery-'));
const cachePath = (root) => path.join(root, '.runtime', 'installer');
function put(root, name, contents) {
  const file = path.join(root, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, contents);
}
const contents = (root, name) => readFileSync(path.join(root, name), 'utf8');

test('an interrupted Setup restores source, settings and dependencies before startup', async () => {
  using fixture = scratch();
  const root = fixture.path;
  put(root, 'apps/desktop/main.mjs', 'old application');
  put(root, 'node_modules/package/inventory', 'old dependency');
  put(root, 'data/desktop/languages.json', 'old preference');
  const asr = 'data/desktop/asr-model.json';
  const oldAsr = JSON.stringify({ schemaVersion: 1, modelId: 'auto' });
  put(root, asr, oldAsr);
  put(root, 'data/openclaw/character-scope', 'legacy');
  put(root, 'data/openclaw/openclaw.json', 'old gateway config');
  put(root, 'data/characters/johnny/openclaw/openclaw.json', 'old scoped gateway config');
  put(root, 'data/workspace/MEMORY.md', 'owner memory');
  put(root, 'data/characters/johnny/openclaw/agents/private.sqlite', 'owner session data');
  const operation = await beginSetup(root);
  await operation.snapshotFiles([
    'apps/desktop/main.mjs',
    'apps/desktop/new.mjs',
    'data/characters/johnny/openclaw/openclaw.json',
  ]);
  await assert.rejects(
    operation.snapshotFiles(['data/characters/johnny/openclaw/agents/private.sqlite']),
    /unsafe update file path/i,
  );
  operation.replaceDirectory('node_modules');
  put(root, 'apps/desktop/main.mjs', 'new application');
  put(root, 'apps/desktop/new.mjs', 'new file');
  put(root, 'node_modules/package/inventory', 'new dependency');
  put(root, 'data/desktop/languages.json', 'new preference');
  put(root, asr, JSON.stringify({ schemaVersion: 1, modelId: 'cohere-transcribe-2.0' }));
  put(root, 'data/openclaw/character-scope', 'isolated');
  put(root, 'data/openclaw/openclaw.json', 'new gateway config');
  put(root, 'data/characters/johnny/openclaw/openclaw.json', 'new scoped gateway config');
  put(root, 'data/models/downloaded.bin', 'reusable download');

  assert.equal(updateBlocksStartup(root), true);
  assert.equal(await recoverSetup(root), true);
  assert.equal(await recoverSetup(root), false);
  assert.equal(updateBlocksStartup(root), false);
  assert.equal(contents(root, 'apps/desktop/main.mjs'), 'old application');
  assert.equal(contents(root, 'node_modules/package/inventory'), 'old dependency');
  assert.equal(contents(root, 'data/desktop/languages.json'), 'old preference');
  assert.equal(contents(root, asr), oldAsr);
  assert.equal(contents(root, 'data/openclaw/character-scope'), 'legacy');
  assert.equal(contents(root, 'data/openclaw/openclaw.json'), 'old gateway config');
  assert.equal(
    contents(root, 'data/characters/johnny/openclaw/openclaw.json'),
    'old scoped gateway config',
  );
  assert.equal(
    contents(root, 'data/characters/johnny/openclaw/agents/private.sqlite'),
    'owner session data',
  );
  assert.equal(contents(root, 'data/workspace/MEMORY.md'), 'owner memory');
  assert.equal(contents(root, 'data/models/downloaded.bin'), 'reusable download');
  assert.equal(existsSync(path.join(root, 'apps/desktop/new.mjs')), false);
});

test('Setup rollback refuses an altered backup and leaves the startup gate closed', async () => {
  using fixture = scratch();
  const root = fixture.path;
  put(root, 'apps/desktop/main.mjs', 'old application');
  const operation = await beginSetup(root);
  await operation.snapshotFiles(['apps/desktop/main.mjs']);
  put(root, 'apps/desktop/main.mjs', 'new application');
  const { id } = JSON.parse(contents(root, '.runtime/installer/setup-active.json'));
  put(root, `.runtime/installer/backups/${id}/apps/desktop/main.mjs`, 'corrupted backup');

  await assert.rejects(recoverSetup(root), /backup did not pass verification/i);
  assert.equal(contents(root, 'apps/desktop/main.mjs'), 'new application');
  assert.equal(updateBlocksStartup(root), true);
});

test('a failed durable commit leaves the generation eligible for rollback', async () => {
  using fixture = scratch();
  const root = fixture.path;
  put(root, 'apps/desktop/main.mjs', 'old application');
  const operation = await beginSetup(root);
  await operation.snapshotFiles(['apps/desktop/main.mjs']);
  operation.verified();
  put(root, 'apps/desktop/main.mjs', 'new application');
  const { id } = JSON.parse(contents(root, '.runtime/installer/setup-active.json'));
  const journal = path.join(root, '.runtime/installer/backups', id, 'journal.json');
  renameSync(journal, journal + '.real');
  mkdirSync(journal);
  try {
    assert.throws(() => operation.commit());
  } finally {
    rmdirSync(journal);
    renameSync(journal + '.real', journal);
  }
  await operation.rollback();
  assert.equal(contents(root, 'apps/desktop/main.mjs'), 'old application');
  assert.equal(updateBlocksStartup(root), false);
});

test('a stale directory and reused PID do not prevent acquiring the Setup lease', () => {
  using fixture = scratch();
  const cache = cachePath(fixture.path);
  mkdirSync(path.join(cache, 'install.lock.json'), { recursive: true });
  const releaseEmpty = acquireInstallationLease(cache);
  assert.equal(updateBlocksStartup(fixture.path), true);
  releaseEmpty();
  const id = randomUUID();
  put(
    cache,
    `install.lock.json/owner-${id}.json`,
    JSON.stringify({ schemaVersion: 1, id, pid: process.pid, startedAt: '0' }),
  );
  assert.equal(installationLeaseActive(cache), false);
  const release = acquireInstallationLease(cache);
  assert.throws(() => acquireInstallationLease(cache), /another installation/i);
  assert.throws(
    () => openSync(path.join(cache, 'install.lock.json'), 'wx'),
    (error) => ['EEXIST', 'EISDIR', 'EPERM', 'EACCES'].includes(error.code),
  );
  release();
  assert.equal(installationLeaseActive(cache), false);
});

test('a process exiting while it holds a lease does not block the next installer', async () => {
  using fixture = scratch();
  const cache = cachePath(fixture.path);
  const script = `
    import { acquireInstallationLease } from ${JSON.stringify(new URL('../packages/runtime/src/host/installation-lease.mjs', import.meta.url).href)};
    acquireInstallationLease(process.argv[1]);
    console.log('ready');
    process.stdin.resume();
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, cache], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const closed = once(child, 'close');
  try {
    assert.equal((await once(child.stdout, 'data'))[0].toString().trim(), 'ready');
    assert.equal(updateBlocksStartup(fixture.path), true);
    assert.throws(() => acquireInstallationLease(cache), /another installation/i);
  } finally {
    child.kill();
    await closed;
  }
  const release = acquireInstallationLease(cache);
  assert.equal(installationLeaseActive(cache), true);
  release();
});

test(
  'PowerShell bootstrap and the Node installer contend on one lease',
  { skip: process.platform !== 'win32' },
  () => {
    using fixture = scratch();
    const root = path.resolve(import.meta.dirname, '..');
    const childScript = path.join(fixture.path, 'check-child.mjs');
    put(
      fixture.path,
      'check-child.mjs',
      `import { acquireInstallationLease } from ${JSON.stringify(new URL('../packages/runtime/src/host/installation-lease.mjs', import.meta.url).href)}; try { acquireInstallationLease(process.argv[2])(); } catch { process.exitCode = 2; }`,
    );
    const script = `
      $ErrorActionPreference='Stop'
      . (Join-Path $env:CAPRI_LEASE_TEST_SOURCE 'packages/installer/windows/common.ps1')
      . (Join-Path $env:CAPRI_LEASE_TEST_SOURCE 'packages/installer/windows/install-lease.ps1')
      $lease=Enter-CapriInstallLease $env:CAPRI_LEASE_TEST_CACHE
      try {
        & $env:CAPRI_LEASE_TEST_NODE $env:CAPRI_LEASE_TEST_CHILD $env:CAPRI_LEASE_TEST_CACHE
        if($LASTEXITCODE -ne 2){throw 'Node installer ignored its bootstrap lease.'}
        if(-not (Test-CapriInstallLeaseOwner (Get-CapriInstallLease $lease.directory))){throw 'The parent did not retain the lease.'}
      } finally {Remove-CapriInstallLease $lease.directory $lease.owner}
      & $env:CAPRI_LEASE_TEST_NODE $env:CAPRI_LEASE_TEST_CHILD $env:CAPRI_LEASE_TEST_CACHE
      if($LASTEXITCODE){throw 'The Node installer could not claim the released lease.'}
    `;
    const result = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 10000,
        env: {
          ...process.env,
          CAPRI_LEASE_TEST_SOURCE: root,
          CAPRI_LEASE_TEST_CACHE: cachePath(fixture.path),
          CAPRI_LEASE_TEST_NODE: process.execPath,
          CAPRI_LEASE_TEST_CHILD: childScript,
        },
      },
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(installationLeaseActive(cachePath(fixture.path)), false);
  },
);

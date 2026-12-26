// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdtempDisposableSync,
  mkdirSync,
  cpSync,
  copyFileSync,
  writeFileSync,
  readFileSync,
  existsSync,
  unlinkSync,
} from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { root, paths } from '../packages/runtime/src/host/paths.mjs';
import { nodePath } from '../packages/runtime/src/host/executables.mjs';
import { runtime, initialize } from '../packages/runtime/src/context.mjs';
import { privateLog } from '../packages/runtime/src/privacy-log.mjs';
import {
  launch,
  markerPath,
  processStartedAt,
  stopProcess,
} from '../packages/runtime/src/host/processes.mjs';

// Service logs belong to the real installation; the Save report ZIP includes them.
function removeServiceLogs(name) {
  for (const stream of ['stdout', 'stderr']) {
    const file = path.join(paths.logs, name + '.' + stream + '.log');
    if (existsSync(file)) unlinkSync(file);
  }
}

test('the detached Gateway host retains a recognized startup failure and exit without raw output', () => {
  const base = path.join(paths.cache, 'shutdown-test');
  mkdirSync(base, { recursive: true });
  using fixture = mkdtempDisposableSync(path.join(base, 'gateway-diagnostics-'));
  const runtimeDir = path.join(fixture.path, 'packages/runtime');
  const upstream = path.join(fixture.path, 'node_modules/openclaw');
  mkdirSync(path.join(runtimeDir, 'bin'), { recursive: true });
  mkdirSync(upstream, { recursive: true });
  cpSync(path.join(root, 'packages/runtime/src'), path.join(runtimeDir, 'src'), {
    recursive: true,
  });
  for (const file of ['gateway-host.mjs', 'response-timing-preload.mjs'])
    copyFileSync(path.join(root, 'packages/runtime/bin', file), path.join(runtimeDir, 'bin', file));
  writeFileSync(
    path.join(upstream, 'openclaw.mjs'),
    `
    process.stderr.write('Error: SQLI');
    setTimeout(() => {
      process.stderr.write('TE_CORRUPT at private conversation file');
      process.exitCode = 1;
    }, 25);
  `,
  );
  const result = spawnSync(
    process.execPath,
    [path.join(runtimeDir, 'bin/gateway-host.mjs'), 'fixture'],
    {
      env: { ...process.env, CAPRI_GATEWAY_PORT: '18789' },
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10000,
    },
  );
  assert.equal(result.status, 1, result.error?.message ?? result.stderr);
  assert.equal(result.stderr, '');
  const persisted = readFileSync(path.join(fixture.path, 'logs/gateway-startup.jsonl'), 'utf8');
  assert.equal(persisted.includes('private conversation file'), false);
  const records = privateLog(persisted)
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    records.map(({ stage }) => stage),
    ['gateway-child-start', 'gateway-child-output', 'gateway-child-exit'],
  );
  assert.equal(records[1].code, 'SQLITE_CORRUPT');
  assert.equal(records[2].exitCode, 1);
  assert.equal(records[2].requestedStop, false);
});

test(
  'Windows process ownership can be verified and released when PowerShell is missing from PATH',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const name = 'shutdown-path-' + randomUUID();
    const savedPath = process.env.PATH;
    t.after(async () => {
      await stopProcess(name);
      removeServiceLogs(name);
    });
    try {
      process.env.PATH = path.dirname(process.execPath);
      const marker = await launch(
        name,
        process.execPath,
        ['-e', 'setTimeout(() => {}, 5000)'],
        null,
        {
          cleanEnv: true,
          env: process.env,
        },
      );
      assert.match(marker.startedAt, /^\d+$/);
      assert.equal(processStartedAt(marker.pid), marker.startedAt);
      await stopProcess(name);
      assert.equal(existsSync(markerPath(name)), false);
    } finally {
      if (savedPath === undefined) delete process.env.PATH;
      else process.env.PATH = savedPath;
    }
  },
);

test(
  'Windows launcher exit leaves only explicitly independent services running',
  { skip: process.platform !== 'win32', timeout: 25000 },
  async () => {
    const base = path.join(paths.cache, 'shutdown-test');
    mkdirSync(base, { recursive: true });
    using fixture = mkdtempDisposableSync(path.join(base, 'launcher-lifetime-'));
    assert.equal(path.dirname(fixture.path), base);
    const runtimeDir = path.join(fixture.path, 'packages/runtime/src');
    cpSync(path.join(root, 'packages/runtime/src'), runtimeDir, { recursive: true });
    mkdirSync(path.join(fixture.path, 'config'));
    for (const name of ['core.json', 'core.schema.json', 'core.local.schema.json'])
      copyFileSync(path.join(root, 'config', name), path.join(fixture.path, 'config', name));
    const launcher = path.join(fixture.path, 'launcher.mjs');
    const worker = path.join(fixture.path, 'worker.mjs');
    writeFileSync(
      launcher,
      `import { existsSync } from 'node:fs';
       import { setTimeout as delay } from 'node:timers/promises';
       import { launch } from './packages/runtime/src/host/processes.mjs';
       const [name, worker, ready, release, completed] = process.argv.slice(2);
       const marker = await launch(name, process.execPath, [worker, ready, release, completed], null, {
         cleanEnv: true, env: process.env, surviveLauncher: name === 'independent',
       });
       for (let count = 0; count < 100 && !existsSync(ready); count++) await delay(20);
       if (!existsSync(ready)) throw new Error('Fixture did not start');
       console.log(JSON.stringify(marker));`,
    );
    writeFileSync(
      worker,
      `import { existsSync, writeFileSync } from 'node:fs';
       const [ready, release, completed] = process.argv.slice(2);
       const deadline = setTimeout(() => process.exit(1), 12000);
       const timer = setInterval(() => {
         if (!existsSync(release)) return;
         clearInterval(timer);
         clearTimeout(deadline);
         if (existsSync(ready)) writeFileSync(completed, '');
       }, 20);
       writeFileSync(ready, '');`,
    );
    for (const independent of [false, true]) {
      const name = independent ? 'independent' : 'attached';
      const [ready, release, completed] = ['ready', 'release', 'completed'].map((suffix) =>
        path.join(fixture.path, `${name}.${suffix}`),
      );
      const result = spawnSync(
        process.execPath,
        [launcher, name, worker, ready, release, completed],
        {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 8000,
        },
      );
      assert.equal(result.status, 0, result.error?.message ?? result.stderr);
      const { pid, startedAt } = JSON.parse(result.stdout);
      assert.equal(existsSync(ready), true);
      if (independent) {
        assert.equal(processStartedAt(pid), startedAt);
        writeFileSync(release, '');
        for (let count = 0; count < 100 && !existsSync(completed); count++) await delay(20);
        assert.equal(existsSync(completed), true);
        // The worker writes the marker before Windows releases its working directory.
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline && processStartedAt(pid) === startedAt) await delay(20);
        assert.notEqual(
          processStartedAt(pid),
          startedAt,
          'The fixture worker must exit before cleanup',
        );
      } else {
        assert.notEqual(processStartedAt(pid), startedAt);
      }
    }
  },
);

test('a transient start-time lookup failure is retried before writing an ownership marker', async (t) => {
  const name = 'shutdown-retry-' + randomUUID();
  let probes = 0;
  const marker = await launch(name, process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], null, {
    cleanEnv: true,
    env: process.env,
    probeStartedAt(pid) {
      return ++probes === 1 ? null : processStartedAt(pid);
    },
  });
  t.after(async () => {
    await stopProcess(name);
    removeServiceLogs(name);
  });
  assert.equal(probes, 2);
  assert.equal(processStartedAt(marker.pid), marker.startedAt);
});

test('startup failure distinguishes a child exit code from inability to identify a running service', async (t) => {
  const exited = 'shutdown-exited-' + randomUUID();
  const unidentified = 'shutdown-unverified-' + randomUUID();
  t.after(() => [exited, unidentified].forEach(removeServiceLogs));
  await assert.rejects(
    launch(exited, process.execPath, ['-e', 'process.exit(23)'], null, {
      cleanEnv: true,
      env: process.env,
      probeStartedAt() {
        // The real child can exit while the synchronous Windows lookup is pending.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 750);
        return null;
      },
    }),
    { code: 'CAPRI_SERVICE_EXITED', exitCode: 23, message: /exit code 23/ },
  );
  assert.equal(existsSync(markerPath(exited)), false);

  const stopped = Promise.withResolvers();
  await assert.rejects(
    launch(unidentified, process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], null, {
      cleanEnv: true,
      env: process.env,
      onExit: stopped.resolve,
      probeStartedAt: () => null,
    }),
    { code: 'CAPRI_SERVICE_IDENTITY_UNAVAILABLE', message: /Could not verify/ },
  );
  assert.notEqual(
    await Promise.race([stopped.promise, delay(4000, 'still running', { ref: false })]),
    'still running',
  );
  assert.equal(existsSync(markerPath(unidentified)), false);
  const diagnostic = readFileSync(path.join(paths.logs, unidentified + '.stderr.log'), 'utf8');
  assert.match(diagnostic, /"code":"CAPRI_SERVICE_IDENTITY_UNAVAILABLE"/);
});

test('managed shutdown waits for the lifeline drain and removes its own marker', async (t) => {
  const base = path.join(paths.cache, 'shutdown-test');
  mkdirSync(base, { recursive: true });
  const folder = mkdtempSync(path.join(base, 'run-'));
  const rt = runtime({
    stateDir: path.join(folder, 'openclaw'),
    workspace: path.join(folder, 'workspace'),
    logPrefix: 'shutdown-unit',
  });
  initialize(rt);
  const script = path.join(folder, 'gateway-host.mjs');
  const name = 'shutdown-test-' + randomUUID();
  const stop = path.join(paths.data, 'run', name + '.stop');
  const drained = path.join(folder, 'drained');
  writeFileSync(
    script,
    `import { existsSync, writeFileSync } from 'node:fs';
    const timer = setInterval(() => {
      if (existsSync(process.argv[2])) {
        clearInterval(timer);
        setTimeout(() => writeFileSync(process.argv[3], 'drained'), 80);
      }
    }, 40);`,
  );
  let childExited = false;
  const child = await launch(name, nodePath, [script, stop, drained], rt, {
    onExit: () => {
      childExited = true;
    },
  });
  t.after(() => {
    try {
      process.kill(child.pid);
    } catch {}
    for (const file of [markerPath(name), stop]) if (existsSync(file)) unlinkSync(file);
    removeServiceLogs(name);
  });
  const start = performance.now();
  await stopProcess(name);
  t.diagnostic(`Graceful owned-process shutdown: ${Math.round(performance.now() - start)} ms`);
  assert.equal(readFileSync(drained, 'utf8'), 'drained');
  assert.equal(existsSync(markerPath(name)), false);
  assert.equal(childExited, true, 'The persistent launcher is released after its child exits');
});

test('a stale timestamp or another checkout cannot terminate a reused PID', async (t) => {
  const child = spawn(nodePath, ['-e', 'setInterval(() => {}, 1000)'], {
    windowsHide: true,
    stdio: 'ignore',
  });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  const name = 'shutdown-test-' + randomUUID();
  t.after(() => {
    child.kill();
    if (existsSync(markerPath(name))) unlinkSync(markerPath(name));
  });
  mkdirSync(path.dirname(markerPath(name)), { recursive: true });
  const original = {
    pid: child.pid,
    startedAt: processStartedAt(child.pid),
    executable: nodePath,
    args: [],
    projectRoot: root,
  };
  writeFileSync(markerPath(name), JSON.stringify({ ...original, startedAt: '1' }));
  await stopProcess(name);
  assert.equal(processStartedAt(child.pid), original.startedAt);
  writeFileSync(
    markerPath(name),
    JSON.stringify({ ...original, projectRoot: path.join(root, 'another-checkout') }),
  );
  await stopProcess(name);
  assert.equal(processStartedAt(child.pid), original.startedAt);
});

test('a fresh stop during gateway host startup prevents the upstream process from spawning', async (t) => {
  const base = path.join(paths.cache, 'shutdown-test');
  mkdirSync(base, { recursive: true });
  const folder = mkdtempSync(path.join(base, 'delayed-'));
  const name = 'shutdown-delay-' + randomUUID();
  const stop = path.join(paths.data, 'run', name + '.stop');
  const script = path.join(folder, 'gateway-host.mjs');
  const hostUrl = pathToFileURL(path.join(root, 'packages/runtime/bin/gateway-host.mjs')).href;
  mkdirSync(path.dirname(stop), { recursive: true });
  writeFileSync(stop, 'stale request from an exited instance');
  writeFileSync(
    script,
    `import childProcess from 'node:child_process';
    import {readFileSync} from 'node:fs';
    import {syncBuiltinESMExports} from 'node:module';
    import {setTimeout as delay} from 'node:timers/promises';
    const stop = process.argv[3];
    const deadline = Date.now() + 10_000;
    for (;;) {
      try {
        if (readFileSync(stop, 'utf8') === 'stop\\n') break;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (Date.now() >= deadline) throw new Error('Fresh stop request never arrived');
      await delay(25);
    }
    childProcess.spawn = () => { throw new Error('Upstream Gateway must not spawn after a stop'); };
    syncBuiltinESMExports();
    await import(${JSON.stringify(hostUrl)});`,
  );
  const rt = runtime({
    stateDir: path.join(folder, 'openclaw'),
    workspace: path.join(folder, 'workspace'),
    logPrefix: name,
  });
  initialize(rt);
  const exited = Promise.withResolvers();
  let child;
  t.after(() => {
    try {
      if (child && processStartedAt(child.pid) === child.startedAt) process.kill(child.pid);
    } catch {}
    for (const file of [markerPath(name), stop]) if (existsSync(file)) unlinkSync(file);
    removeServiceLogs(name);
  });
  child = await launch(name, nodePath, [script, name, stop], rt, {
    probeStartedAt(pid) {
      assert.equal(
        existsSync(stop),
        false,
        'The launcher clears a previous stop before publishing',
      );
      return processStartedAt(pid);
    },
    onExit: exited.resolve,
  });
  await stopProcess(name);
  assert.equal(await exited.promise, 0);
  assert.equal(readFileSync(stop, 'utf8'), 'stop\n');
  assert.equal(existsSync(markerPath(name)), false);
});

test(
  'a POSIX service that ignores SIGTERM is killed after the stop deadline',
  { skip: process.platform === 'win32', timeout: 45000 },
  async (t) => {
    const name = 'shutdown-stubborn-' + randomUUID();
    const marker = await launch(
      name,
      process.execPath,
      ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"],
      null,
      { cleanEnv: true, env: process.env },
    );
    t.after(() => {
      if (processStartedAt(marker.pid) === marker.startedAt) process.kill(marker.pid, 'SIGKILL');
      removeServiceLogs(name);
    });
    await delay(300);
    await stopProcess(name);
    assert.equal(processStartedAt(marker.pid), null);
    assert.equal(existsSync(markerPath(name)), false);
  },
);

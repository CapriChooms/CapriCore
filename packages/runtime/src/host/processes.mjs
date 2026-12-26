import { spawn, execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import {
  existsSync,
  readFileSync,
  mkdirSync,
  appendFileSync,
  lstatSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { root, paths } from './paths.mjs';
import { runtime } from '../context.mjs';
import { environment } from './environment.mjs';
import { writeJsonAtomic } from '../atomic-json.mjs';
import { waitFor } from '../http.mjs';
import { assertPrivatePath } from '../safe-file.mjs';
import { LIFELINE_ENV } from './lifeline.mjs';
import { privateLogRecord } from '../privacy-log.mjs';
const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
let darwinProcessUsage;

function darwinProcessStartedAt(pid) {
  darwinProcessUsage ??= require('koffi')
    .load('/usr/lib/libproc.dylib')
    .func('int proc_pid_rusage(int pid, int flavor, void *buffer)');
  // Darwin <sys/resource.h>, rusage_info_v0: UUID, eight uint64 counters,
  // then the full-resolution Mach start and exit times. PID reuse changes the start time.
  const startOffset = 16 + 8 * 8;
  const usage = Buffer.alloc(startOffset + 2 * 8);
  if (darwinProcessUsage(pid, 0, usage) !== 0) return null;
  const start = usage.readBigUInt64LE(startOffset);
  return start > 0n ? start.toString() : null;
}

export function markerPath(name) {
  if (!/^[a-z0-9-]{1,64}$/i.test(name)) throw new Error('Invalid managed process name');
  return path.join(paths.data, 'run', name + '.json');
}
function systemPowerShell() {
  const windows = process.env.SystemRoot || process.env.WINDIR;
  return windows && path.isAbsolute(windows)
    ? path.join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    : 'powershell.exe';
}

export function processStartedAt(pid) {
  if (!Number.isInteger(pid) || pid < 1 || pid > 0x7fffffff) return null;
  try {
    if (process.platform === 'darwin') return darwinProcessStartedAt(pid);
    if (process.platform === 'win32')
      return execFileSync(
        systemPowerShell(),
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `$capriProcess=Get-Process -Id ${pid} -ErrorAction Stop; $capriProcess.StartTime.ToUniversalTime().Ticks`,
        ],
        { windowsHide: true, encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'] },
      ).trim();
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  } catch {
    return null;
  }
}

export async function readProcessStarts(
  pids,
  { signal, platform = process.platform, execute = execFileAsync } = {},
) {
  signal?.throwIfAborted();
  const requested = new Set(
    pids.filter((pid) => Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff),
  );
  if (!requested.size) return new Map();
  if (platform !== 'win32')
    return new Map(
      [...requested].flatMap((pid) => {
        const start = processStartedAt(pid);
        return start ? [[pid, start]] : [];
      }),
    );
  const command =
    '$capriIds=@(' +
    [...requested].join(',') +
    '); ' +
    'foreach($capriProcess in (Get-Process -Id $capriIds -ErrorAction SilentlyContinue)) {' +
    "try { [Console]::WriteLine(('{0},{1}' -f $capriProcess.Id,$capriProcess.StartTime.ToUniversalTime().Ticks)) } catch {} }";
  try {
    const { stdout } = await execute(
      systemPowerShell(),
      ['-NoProfile', '-NonInteractive', '-Command', command],
      {
        windowsHide: true,
        encoding: 'utf8',
        timeout: 10_000,
        maxBuffer: 8 * 1024,
        signal,
      },
    );
    signal?.throwIfAborted();
    const starts = new Map();
    for (const line of stdout.split(/\r?\n/)) {
      const match = /^(\d+),(\d+)$/.exec(line.trim());
      if (match && requested.has(Number(match[1]))) starts.set(Number(match[1]), match[2]);
    }
    return starts;
  } catch {
    signal?.throwIfAborted();
    return new Map();
  }
}
function readMarker(name) {
  const file = markerPath(name);
  if (!existsSync(file)) return null;
  try {
    const bytes = readFileSync(file);
    if (bytes.length > 65536) return null;
    const marker = JSON.parse(bytes.toString('utf8'));
    if (!markerBelongsHere(marker)) return null;
    return Number.isInteger(marker.pid) && marker.pid > 0 && /^\d+$/.test(marker.startedAt)
      ? marker
      : null;
  } catch {
    return null;
  }
}
// Consumers that batch their OS reads must independently match the start stamp.
export { readMarker as readManagedProcessMarker };
export function managedProcess(name) {
  const marker = readMarker(name);
  return marker && processStartedAt(marker.pid) === marker.startedAt ? marker : null;
}

export async function managedProcesses(names, { signal, readStarts = readProcessStarts } = {}) {
  const markers = new Map(
    names.flatMap((name) => {
      const marker = readMarker(name);
      return marker ? [[name, marker]] : [];
    }),
  );
  const starts = await readStarts(
    [...markers.values()].map(({ pid }) => pid),
    { signal },
  );
  signal?.throwIfAborted();
  for (const [name, marker] of markers) {
    const current = readMarker(name);
    if (
      starts.get(marker.pid) !== marker.startedAt ||
      current?.pid !== marker.pid ||
      current?.startedAt !== marker.startedAt
    )
      markers.delete(name);
  }
  return markers;
}

export async function managedProcessAsync(name, options) {
  return (await managedProcesses([name], options)).get(name) ?? null;
}

export const PRIVATE_SERVICE_LOG_SCHEMA = 1;

/** Finder starts the bundled desktop directly, so it has no CLI launcher to publish its PID. */
export function registerDesktopProcess() {
  const startedAt = processStartedAt(process.pid);
  if (!startedAt) throw new Error('Could not identify the running desktop.');
  const file = markerPath('desktop');
  assertPrivatePath(file);
  const existing = managedProcess('desktop');
  if (existing && existing.pid !== process.pid)
    throw new Error('Another desktop owns this installation.');
  writeJsonAtomic(file, {
    pid: process.pid,
    startedAt,
    executable: process.execPath,
    projectRoot: root,
    privateLogSchema: PRIVATE_SERVICE_LOG_SCHEMA,
  });
  return () => {
    const marker = readMarker('desktop');
    if (marker?.pid !== process.pid || marker.startedAt !== startedAt) return;
    try {
      unlinkSync(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  };
}

export function requiresPrivacyRestart(marker) {
  return Boolean(marker && marker.privateLogSchema !== PRIVATE_SERVICE_LOG_SCHEMA);
}

export function markerBelongsHere(marker) {
  if (!marker || typeof marker !== 'object') return false;
  const normalize = (value) =>
    process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  if (typeof marker.projectRoot === 'string')
    return path.isAbsolute(marker.projectRoot) && normalize(marker.projectRoot) === normalize(root);
  // Adopt pre-migration markers only when their executable/script is inside this checkout.
  return [marker.executable, marker.args?.[0]].some(
    (value) =>
      typeof value === 'string' &&
      path.isAbsolute(value) &&
      normalize(value).startsWith(normalize(root) + path.sep),
  );
}
export async function launch(
  name,
  executable,
  args,
  rt = runtime(),
  {
    onExit,
    env = {},
    deviceKey,
    desktopVersion,
    cleanEnv = false,
    surviveLauncher = false,
    lifeline = false,
    cwd = root,
    probeStartedAt = async (pid) => (await readProcessStarts([pid])).get(pid) ?? null,
  } = {},
) {
  const existing = await managedProcessAsync(name);
  if (existing) {
    onExit?.();
    return Promise.resolve(existing);
  }
  if (!executable || !existsSync(executable))
    return Promise.reject(new Error(`Executable for ${name} is missing. Run npm run doctor.`));
  mkdirSync(paths.logs, { recursive: true });
  mkdirSync(path.dirname(markerPath(name)), { recursive: true });
  // Only the launcher may discard a previous instance's stop request. A slow
  // child must never erase a fresh request after its PID has been published.
  try {
    unlinkSync(path.join(paths.data, 'run', name + '.stop'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const logFiles = {
    stdout: path.join(paths.logs, name + '.stdout.log'),
    stderr: path.join(paths.logs, name + '.stderr.log'),
  };
  // Detached launchers cannot own filtering pipes after they exit. Do not send
  // raw child output straight to disk: it can include prompts and tool output.
  // Preserve lifecycle/error classes without personal text instead.
  for (const file of Object.values(logFiles)) {
    assertPrivatePath(file);
    if (existsSync(file)) {
      const info = lstatSync(file);
      if (!info.isFile() || info.nlink !== 1)
        throw new Error('Service log storage is unavailable.');
    }
    writeFileSync(file, '', { mode: 0o600 });
  }
  const record = (stream, value) => {
    try {
      const file = logFiles[stream];
      assertPrivatePath(file);
      const info = lstatSync(file);
      if (!info.isFile() || info.nlink !== 1) return;
      if (info.size > 1024 * 1024) writeFileSync(file, '');
      appendFileSync(
        file,
        JSON.stringify({
          ...privateLogRecord(JSON.stringify(value), { service: name, stream }),
          time: new Date().toISOString(),
        }) + '\n',
      );
    } catch {
      /* Logging must not interrupt service shutdown. */
    }
  };
  const parentPipe = lifeline && !surviveLauncher && process.platform !== 'win32';
  const childEnv = { ...(!cleanEnv ? environment(rt) : {}), ...env };
  // Only hosts explicitly owned by this process receive the pipe, never CLI daemons.
  if (parentPipe) childEnv[LIFELINE_ENV] = 'stdin';
  else delete childEnv[LIFELINE_ENV];
  const child = spawn(executable, args, {
    cwd,
    env: childEnv,
    windowsHide: true,
    // On Windows, Node attaches children to a kill-on-close job unless detached.
    // Only short-lived launchers opt their services out of that cleanup.
    detached: process.platform !== 'win32' || surviveLauncher,
    stdio: parentPipe ? ['pipe', 'ignore', 'ignore'] : 'ignore',
  });
  child.stdin?.unref();
  child.once('error', (error) => record('stderr', { event: 'spawn-failed', code: error.code }));
  child.once('exit', (code, signal) =>
    record(code || signal ? 'stderr' : 'stdout', {
      event: 'exited',
      ...(Number.isInteger(code) ? { exitCode: code } : {}),
      ...(signal ? { exitSignal: signal } : {}),
    }),
  );
  return new Promise((resolve, reject) => {
    if (onExit) child.once('exit', onExit);
    child.once('error', reject);
    child.once('spawn', async () => {
      record('stdout', { event: 'started' });
      try {
        let startedAt = await probeStartedAt(child.pid);
        const exited = () => child.exitCode !== null || child.signalCode !== null;
        if (!startedAt) {
          // Give Node a turn to receive a pending native exit and retry a
          // transient lookup failure once before discarding ownership.
          await delay(125);
          if (!exited()) startedAt = await probeStartedAt(child.pid);
        }
        if (exited()) {
          const status = child.exitCode === null ? child.signalCode : `exit code ${child.exitCode}`;
          reject(
            Object.assign(new Error(`${name} exited during startup (${status}).`), {
              code: 'CAPRI_SERVICE_EXITED',
              exitCode: child.exitCode ?? undefined,
              servicePid: child.pid,
            }),
          );
          return;
        }
        if (!startedAt) {
          const code = 'CAPRI_SERVICE_IDENTITY_UNAVAILABLE';
          record('stderr', { event: 'spawn-failed', code });
          throw Object.assign(
            new Error(
              `${code}: Could not verify the ${name} process start time. Retry starting Capri.`,
            ),
            { code },
          );
        }
        const marker = {
          pid: child.pid,
          startedAt,
          executable,
          args,
          projectRoot: root,
          privateLogSchema: PRIVATE_SERVICE_LOG_SCHEMA,
          ...(name === 'desktop' && desktopVersion ? { version: desktopVersion } : {}),
          ...(cleanEnv ? { isolatedEnvironment: true } : {}),
          ...(typeof deviceKey === 'string' && deviceKey.length <= 128 ? { deviceKey } : {}),
        };
        writeJsonAtomic(markerPath(name), marker);
        if (!onExit) child.unref();
        resolve(marker);
      } catch (error) {
        child.kill();
        reject(error);
      }
    });
  });
}
export async function stopProcess(name, { expected, expectedExecutable } = {}) {
  const marker = readMarker(name);
  if (
    !marker ||
    (expected && (marker.pid !== expected.pid || marker.startedAt !== expected.startedAt)) ||
    (expectedExecutable &&
      (!expected ||
        expected.version !== marker.version ||
        expected.executable !== marker.executable))
  ) {
    if (expectedExecutable) throw new Error('Desktop ownership changed during startup.');
    return;
  }
  if (marker) {
    const supervised = marker.args?.[0]?.endsWith('gateway-host.mjs');
    const graceful = supervised || ['desktop', 'companion-voice', 'llama'].includes(name);
    const forceDesktop = process.platform === 'win32' && name === 'desktop' && !supervised;
    const timeout = supervised ? 350000 : forceDesktop ? 15000 : graceful ? 60000 : 20000;
    if (process.platform === 'win32') {
      await execFileAsync(
        systemPowerShell(),
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          path.join(root, 'packages/runtime/src/host/stop-windows-process.ps1'),
          '-ProcessId',
          String(marker.pid),
          '-StartedAt',
          marker.startedAt,
          '-StopFile',
          path.join(paths.data, 'run', name + '.stop'),
          '-WaitMilliseconds',
          String(timeout),
          ...(expectedExecutable ? ['-ExpectedExecutable', expectedExecutable] : []),
          ...(graceful ? ['-Graceful'] : []),
          ...(forceDesktop ? ['-ForceAfterGrace'] : []),
        ],
        { windowsHide: true, timeout: timeout + 10000, maxBuffer: 65536 },
      );
    } else if (processStartedAt(marker.pid) === marker.startedAt) {
      if (graceful) writeFileSync(path.join(paths.data, 'run', name + '.stop'), 'stop\n');
      else process.kill(marker.pid, 'SIGTERM');
      try {
        await waitFor(() => !managedProcess(name), {
          timeout,
          interval: 100,
          label: 'Stopping ' + name,
        });
      } catch (error) {
        // A native runner busy in a long computation can ignore SIGTERM for
        // minutes. Services with their own shutdown keep the reported failure.
        if (graceful || processStartedAt(marker.pid) !== marker.startedAt) throw error;
        process.kill(marker.pid, 'SIGKILL');
        await waitFor(() => !managedProcess(name), {
          timeout: 5000,
          interval: 100,
          label: 'Stopping ' + name,
        });
      }
    }
  }
  // A concurrent relaunch must not lose its new marker.
  const latest = readMarker(name);
  if (latest?.pid !== marker.pid || latest?.startedAt !== marker.startedAt) return;
  if (name === 'desktop') {
    for (const signal of ['desktop.stop', 'desktop.show']) {
      try {
        unlinkSync(path.join(paths.data, 'run', signal));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }
  try {
    unlinkSync(markerPath(name));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

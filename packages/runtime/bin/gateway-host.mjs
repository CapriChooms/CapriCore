import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { LIFELINE_ENV, watchParentLifeline } from '../src/host/lifeline.mjs';
import { root, resourceRoot } from '../src/host/paths.mjs';
import { gatewayDiagnostics } from '../src/host/gateway-diagnostics.mjs';

// Closing the supported stdin host lifeline asks OpenClaw to drain and release
// SQLite ownership cleanly. SIGTERM alone force-kills Node on Windows.
const name = process.argv[2];
if (!name || !/^[a-z0-9-]+$/i.test(name)) throw new Error('Invalid Gateway host name');
const stopFile = path.join(root, 'data/run', `${name}.stop`);
// The launcher cleared the previous instance's stop request before spawning us.
if (existsSync(stopFile)) process.exit(0);
const diagnostics = gatewayDiagnostics(path.join(root, 'logs/gateway-startup.jsonl'));
const gatewayEnv = { ...process.env };
delete gatewayEnv[LIFELINE_ENV];
const child = spawn(
  process.execPath,
  [
    '--optimize-for-size',
    '--max-semi-space-size=8',
    '--import',
    pathToFileURL(path.join(root, 'packages/runtime/bin/response-timing-preload.mjs')).href,
    path.join(root, 'node_modules/openclaw/openclaw.mjs'),
    'gateway',
    'run',
    '--port',
    process.env.CAPRI_GATEWAY_PORT,
    '--bind',
    'loopback',
  ],
  {
    cwd: root,
    env: {
      ...gatewayEnv,
      // Node retains serialized module code in the long-lived gateway and its workers.
      NODE_DISABLE_COMPILE_CACHE: '1',
      OPENCLAW_GATEWAY_HOST_LIFELINE: 'stdin',
      OPENCLAW_NO_RESPAWN: '1',
      // OpenClaw enables Bonjour by default on Mac, even for a loopback-only gateway.
      ...(process.platform === 'darwin' &&
        root !== resourceRoot && { OPENCLAW_DISABLE_BONJOUR: '1' }),
    },
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  },
);
diagnostics.observe(child.stdout);
diagnostics.observe(child.stderr);
child.once('spawn', () => diagnostics.record('gateway-child-start'));
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  child.stdin.end();
}
const timer = setInterval(() => {
  if (existsSync(stopFile)) stop();
}, 250);
process.on('SIGINT', stop);
watchParentLifeline(stop);
process.on('SIGTERM', stop);
child.on('error', (error) => {
  clearInterval(timer);
  diagnostics.record('gateway-child-start', { code: error.code });
  process.exitCode = 1;
});
let drainTimer;
child.once('exit', () => {
  clearInterval(timer);
  // A descendant may also hold an output pipe. Never wait for it to exit.
  drainTimer = setTimeout(() => {
    child.stdout.destroy();
    child.stderr.destroy();
  }, 250).unref();
});
// Close follows EOF on both pipes, including a final line without a newline.
child.once('close', (code, signal) => {
  clearInterval(timer);
  clearTimeout(drainTimer);
  diagnostics.record('gateway-child-exit', {
    exitCode: code,
    exitSignal: signal,
    requestedStop: stopping,
  });
  void diagnostics.flush();
  process.exitCode = code ?? 1;
});

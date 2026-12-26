// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import {
  headers,
  initialize,
  launch,
  nodePath,
  request,
  root,
  settings,
  writeJsonAtomic,
} from '../../packages/runtime/src/index.mjs';
import { waitForOwnedService } from '../../packages/runtime/src/host/readiness.mjs';
import { applyDependencySecurityPatches } from '../../packages/runtime/src/providers/dependency-security.mjs';
import { migrateGatewayStorage } from '../../packages/runtime/src/providers/gateway-storage.mjs';
import { applyOpenClawCompatibility } from '../../packages/runtime/src/providers/openclaw-compat.mjs';

const fixturePlugins = new Map([
  ['capri-applications', 'application_control'],
  ['capri-filesystem', 'filesystem_control'],
]);

export async function startIsolatedTestGateway(rt, { tool, pluginStates = {} } = {}) {
  const cache = realpathSync(path.join(root, '.runtime'));
  const run = realpathSync(path.dirname(rt.stateDir));
  const relative = path.relative(cache, run);
  assert(
    relative &&
      relative !== '..' &&
      !relative.startsWith('..' + path.sep) &&
      !path.isAbsolute(relative),
  );
  assert.equal(rt.stateDir, path.join(run, 'openclaw'));
  assert.equal(rt.workspace, path.join(run, 'workspace'));
  assert.equal(rt.configPath, path.join(rt.stateDir, 'openclaw.json'));
  assert.equal(rt.tokenPath, path.join(rt.stateDir, 'gateway-token'));
  assert.equal(rt.gatewayUrl, `http://127.0.0.1:${rt.gatewayPort}`);
  for (const directory of [rt.stateDir, rt.workspace])
    if (existsSync(directory)) assert.equal(realpathSync(directory), directory);

  // Production startup reapplies the managed policy. Prepare the stock config
  // first, then launch this disposable Gateway with a narrower fixture policy.
  initialize(rt);
  const config = JSON.parse(readFileSync(rt.configPath, 'utf8'));
  config.tools.allow = ['session_status'];
  for (const [id, directory] of Object.entries(pluginStates)) {
    assert(fixturePlugins.has(id));
    assert.equal(path.dirname(directory), run);
    assert(directory !== rt.stateDir && directory !== rt.workspace);
    mkdirSync(directory, { recursive: true });
    assert.equal(realpathSync(directory), directory);
    config.plugins.entries[id].config = { stateDirectory: path.relative(root, directory) };
  }
  if (tool) {
    assert(Object.keys(pluginStates).some((id) => fixturePlugins.get(id) === tool));
    config.tools.allow.push(tool);
  }
  writeJsonAtomic(rt.configPath, config);

  applyDependencySecurityPatches(root, { verifyOnly: true });
  applyOpenClawCompatibility(root, { verifyOnly: true });
  const occupied = await fetch(`${rt.gatewayUrl}/readyz`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(1500),
  }).catch(() => null);
  if (occupied) await occupied.body?.cancel();
  assert(!occupied, 'Choose a free loopback port for the isolated Gateway.');
  await migrateGatewayStorage(rt);
  const scope = createHash('sha256')
    .update(JSON.stringify([rt.stateDir, rt.workspace, rt.sessionKey]))
    .digest('hex');
  const expected = await launch(
    rt.logPrefix,
    nodePath,
    [path.join(root, 'packages/runtime/bin/gateway-host.mjs'), rt.logPrefix, 'verification', scope],
    rt,
  );
  await waitForOwnedService(
    async () => {
      await request(`${rt.gatewayUrl}/startupz`, { timeout: 3000 });
      await request(`${rt.gatewayUrl}/readyz`, { timeout: 3000 });
      const state = await request(`${rt.gatewayUrl}/tools/invoke`, {
        method: 'POST',
        headers: headers(rt),
        timeout: 10000,
        body: JSON.stringify({
          tool: 'session_status',
          args: {},
          sessionKey: rt.sessionKey ?? settings.sessionKey,
        }),
      });
      return state?.ok && state.result?.details?.agentId === settings.agentId;
    },
    { name: rt.logPrefix, expected, label: 'isolated verification Gateway', timeout: 180000 },
  );
}

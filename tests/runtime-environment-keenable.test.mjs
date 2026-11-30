// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { environment } from '../packages/runtime/src/host/environment.mjs';

test('runtime services do not inherit KEENABLE_API_KEY', (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'capri-env-'));
  const tokenPath = path.join(directory, 'gateway-token');
  writeFileSync(tokenPath, 'gateway-token-value');
  const previous = process.env.KEENABLE_API_KEY;
  process.env.KEENABLE_API_KEY = 'keen_example';
  t.after(() => {
    if (previous === undefined) delete process.env.KEENABLE_API_KEY;
    else process.env.KEENABLE_API_KEY = previous;
  });
  const env = environment({
    stateDir: path.join(directory, 'state'),
    configPath: path.join(directory, 'openclaw.json'),
    workspace: path.join(directory, 'workspace'),
    gatewayPort: 18789,
    tokenPath,
  });
  assert.equal(Object.hasOwn(env, 'KEENABLE_API_KEY'), false);
  assert.equal(env.OPENCLAW_GATEWAY_TOKEN, 'gateway-token-value');
  assert.equal(process.env.KEENABLE_API_KEY, 'keen_example');
});

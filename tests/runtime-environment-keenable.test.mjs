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
  const mixedName = 'Keenable_Api_Key';
  const previousMixed = process.env[mixedName];
  process.env[mixedName] = 'keen_example';
  t.after(() => {
    if (previous === undefined) delete process.env.KEENABLE_API_KEY;
    else process.env.KEENABLE_API_KEY = previous;
    if (previousMixed === undefined) delete process.env[mixedName];
    else process.env[mixedName] = previousMixed;
  });
  const env = environment({
    stateDir: path.join(directory, 'state'),
    configPath: path.join(directory, 'openclaw.json'),
    workspace: path.join(directory, 'workspace'),
    gatewayPort: 18789,
    tokenPath,
  });
  assert.equal(
    Object.keys(env).some((name) => name.toUpperCase() === 'KEENABLE_API_KEY'),
    false,
  );
  assert.equal(env.OPENCLAW_GATEWAY_TOKEN, 'gateway-token-value');
  assert.equal(process.env[mixedName], 'keen_example');
});

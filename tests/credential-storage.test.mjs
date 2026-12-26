// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { credentialStorage } from '../apps/desktop/github-access.mjs';

test('a secure storage check that never answers reports storage as unavailable', async () => {
  let calls = 0;
  let answer;
  const storage = credentialStorage(
    {
      isAsyncEncryptionAvailable: () => {
        calls++;
        return new Promise((resolve) => (answer = resolve));
      },
      getSelectedStorageBackend: () => 'kwallet',
    },
    'linux',
    { timeoutMs: 20 },
  );
  assert.equal(await storage.available(), false);
  assert.equal(await storage.available(), false);
  assert.equal(calls, 1, 'a waiting wallet check is not started again');
  answer(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await storage.available(), true, 'a later answer is used by the next request');
  assert.equal(calls, 2);
});

test('secure storage availability keeps the existing backend rules', async () => {
  const available = (backend, value = true, platform = 'linux') =>
    credentialStorage(
      {
        isAsyncEncryptionAvailable: async () => value,
        getSelectedStorageBackend: () => backend,
      },
      platform,
    ).available();
  assert.equal(await available('gnome_libsecret'), true);
  assert.equal(await available('basic_text'), false);
  assert.equal(await available('basic_text', true, 'darwin'), true);
  assert.equal(await available('kwallet', false), false);
  const failing = credentialStorage({
    isAsyncEncryptionAvailable: async () => {
      throw new Error('D-Bus failed');
    },
  });
  assert.equal(await failing.available(), false);
  const sync = credentialStorage({ isEncryptionAvailable: () => true }, 'win32');
  assert.equal(await sync.available(), true);
});

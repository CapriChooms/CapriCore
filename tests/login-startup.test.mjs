// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { loginStartup } from '../apps/desktop/main/login-startup.mjs';
import { applicationId } from '../packages/runtime/src/host/desktop-identity.mjs';

const root = path.resolve('fixture', 'Capri Test');
const launcher = path.join(root, 'Capri.exe');
const name = applicationId(root);

test('Windows stores only the opt-in startup item for this installation', () => {
  let own;
  const writes = [];
  const app = {
    getLoginItemSettings(options) {
      assert.deepEqual(options, { path: launcher });
      return {
        launchItems: [
          { scope: 'machine', enabled: true, name },
          { scope: 'user', enabled: true, name: 'Different.Capri' },
          ...(own ? [own] : []),
        ],
      };
    },
    setLoginItemSettings(value) {
      writes.push(value);
      own = value.openAtLogin ? { scope: 'user', enabled: value.enabled, name: value.name } : null;
    },
  };
  const startup = loginStartup(app, {
    root,
    platform: 'win32',
    exists: (file) => file === launcher,
  });
  assert.deepEqual(startup.snapshot(), { available: true, enabled: false });
  assert.deepEqual(writes, []);
  assert.throws(() => startup.set({ openAtLogin: true }), /Could not change/);
  assert.deepEqual(startup.set(true), { available: true, enabled: true });
  own.enabled = false;
  assert.deepEqual(startup.snapshot(), { available: true, enabled: false });
  assert.deepEqual(startup.set(false), { available: true, enabled: false });
  assert.deepEqual(
    writes,
    [true, false].map((openAtLogin) => ({
      openAtLogin,
      path: launcher,
      name,
      enabled: true,
    })),
  );
});

test('macOS exposes pending approval without claiming the app already starts at login', () => {
  let registered = false;
  const startup = loginStartup(
    {
      isPackaged: true,
      getLoginItemSettings: () => ({
        openAtLogin: false,
        status: registered ? 'requires-approval' : 'not-registered',
      }),
      setLoginItemSettings(value) {
        assert.deepEqual(Object.keys(value), ['openAtLogin']);
        registered = value.openAtLogin;
      },
    },
    { root, platform: 'darwin' },
  );
  assert.deepEqual(startup.snapshot(), {
    available: true,
    enabled: false,
    requiresApproval: false,
  });
  assert.deepEqual(startup.set(true), { available: true, enabled: true, requiresApproval: true });
  assert.deepEqual(startup.set(false), {
    available: true,
    enabled: false,
    requiresApproval: false,
  });
});

test('unsupported and verification sessions never call the OS login settings', () => {
  const app = {
    isPackaged: false,
    getLoginItemSettings: () => assert.fail('Unexpected OS read'),
    setLoginItemSettings: () => assert.fail('Unexpected OS write'),
  };
  for (const options of [
    { platform: 'win32', exists: () => false },
    { platform: 'win32', verification: true, exists: () => true },
    { platform: 'darwin' },
    { platform: 'linux' },
  ]) {
    const startup = loginStartup(app, { root, ...options });
    assert.deepEqual(startup.snapshot(), { available: false, enabled: false });
    assert.throws(() => startup.set(true), /Could not change/);
  }
});

test('a native registration failure is reported after readback', () => {
  const startup = loginStartup(
    { getLoginItemSettings: () => ({ launchItems: [] }), setLoginItemSettings() {} },
    { root, platform: 'win32', exists: () => true },
  );
  assert.throws(() => startup.set(true), /Could not change/);
  assert.equal(startup.snapshot().enabled, false);
});

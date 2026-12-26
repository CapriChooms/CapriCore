// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanionRendererLifecycle } from '../apps/desktop/main/companion-renderer-lifecycle.mjs';

const url = 'capri://desktop/index.html';

function fixture() {
  const lifecycle = new CompanionRendererLifecycle(url);
  const events = [];
  const started = Promise.withResolvers();
  const navigation = Promise.withResolvers();
  let destroyed = false;
  const view = {
    isDestroyed: () => destroyed,
    webContents: {
      isDestroyed: () => destroyed,
      isCrashed: () => false,
      getBackgroundThrottling: () => true,
      setBackgroundThrottling: (value) => events.push(['throttling', value]),
      loadURL(value) {
        events.push(['load', value]);
        started.resolve();
        return navigation.promise;
      },
      stop() {
        events.push(['stop']);
        navigation.reject(new Error('Stopped navigation'));
      },
      navigationHistory: { clear: () => events.push(['clear']) },
    },
  };
  return { lifecycle, events, started, navigation, view, destroy: () => (destroyed = true) };
}

test('a renderer crash switches the existing character operation to one owned reload', async () => {
  const f = fixture();
  const inPlace = Promise.withResolvers();
  const transition = f.lifecycle.activate(f.view, {
    epoch: 1,
    notify: inPlace.resolve,
    beforeReload: () => f.events.push(['fallback']),
    inPlaceMs: 2000,
    fallbackMs: 2000,
  });
  const staleAttempt = await inPlace.promise;
  assert.equal(f.lifecycle.crashed(f.view), true);
  await f.started.promise;

  const newAttempt = f.lifecycle.attempt(f.view, 1);
  assert.notEqual(newAttempt, staleAttempt);
  assert.equal(f.lifecycle.acknowledge(f.view, 1, staleAttempt), false);
  assert.equal(f.lifecycle.acknowledge(f.view, 2, newAttempt), false);
  assert.throws(() => f.lifecycle.restore(f.view), /already changing/);
  assert.equal(f.lifecycle.acknowledge(f.view, 1, newAttempt), true);
  f.navigation.resolve();
  assert.equal(await transition, true);
  assert.deepEqual(f.events, [
    ['throttling', false],
    ['fallback'],
    ['load', url],
    ['clear'],
    ['throttling', true],
  ]);
});

test('a crash during fallback stops that reload before the character rollback can navigate', async () => {
  const f = fixture();
  const transition = f.lifecycle.activate(f.view, {
    epoch: 1,
    beforeReload() {},
    fallbackMs: 2000,
  });
  await f.started.promise;
  const failedAttempt = f.lifecycle.attempt(f.view, 1);
  assert.equal(f.lifecycle.crashed(f.view), true);
  assert.throws(() => f.lifecycle.restore(f.view), /already changing/);
  assert.equal(await transition, false);
  assert.deepEqual(f.events, [
    ['throttling', false],
    ['load', url],
    ['stop'],
    ['throttling', true],
  ]);

  const rollback = fixture();
  const restored = f.lifecycle.activate(rollback.view, {
    epoch: 2,
    beforeReload() {},
    fallbackMs: 2000,
  });
  await rollback.started.promise;
  assert.equal(f.lifecycle.acknowledge(f.view, 1, failedAttempt), false);
  const attempt = f.lifecycle.attempt(rollback.view, 2);
  assert.ok(attempt > failedAttempt);
  assert.equal(f.lifecycle.acknowledge(rollback.view, 2, attempt), true);
  rollback.navigation.resolve();
  assert.equal(await restored, true);
});

test('a destroyed window releases a pending recovery and cannot acknowledge a new view', async () => {
  const f = fixture();
  const recovery = f.lifecycle.restore(f.view);
  await f.started.promise;
  f.destroy();
  f.lifecycle.close(f.view);
  assert.equal(await recovery, false);
  const next = fixture();
  const restored = f.lifecycle.restore(next.view);
  await next.started.promise;
  assert.equal(f.lifecycle.crashed(f.view), false);
  next.navigation.resolve();
  assert.equal(await restored, true);
});

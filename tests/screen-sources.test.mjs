// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { boundedScreenSources, chooseWaylandSourceType } from '../apps/desktop/screen-sources.mjs';
import {
  SCREEN_PERMISSION_MESSAGE,
  SCREEN_PORTAL_MESSAGE,
  screenSourcesError,
} from '../apps/desktop/renderer/screen-source-errors.mjs';

test('screen sources are listed when the desktop answers', async () => {
  const calls = [];
  const sources = boundedScreenSources(
    async (options) => {
      calls.push(options);
      return [{ id: 'screen:1:0' }];
    },
    { platform: 'linux' },
  );
  assert.deepEqual(await sources({ types: ['screen'] }), [{ id: 'screen:1:0' }]);
  assert.deepEqual(calls, [{ types: ['screen'] }]);
});

test('the Wayland recovery dialog localizes the types and treats closing as cancellation', async () => {
  for (const [response, expected] of [
    [0, 'screen'],
    [1, 'window'],
    [2, 'both'],
    [3, null],
    [-1, null],
  ]) {
    const type = await chooseWaylandSourceType(
      async (options) => {
        assert.deepEqual(options.buttons, [
          't:Monitor',
          't:Window',
          't:Refresh sources',
          't:Cancel',
        ]);
        assert.equal(options.cancelId, 3);
        return { response };
      },
      (text) => 't:' + text,
    );
    assert.equal(type, expected);
  }
});

test('a screen sharing portal that never answers fails with guidance instead of hanging', async () => {
  let calls = 0;
  const sources = boundedScreenSources(
    () => {
      calls++;
      return new Promise(() => {});
    },
    { platform: 'linux', timeoutMs: 20 },
  );
  const first = sources({ types: ['screen'] });
  const second = sources({ types: ['screen'] });
  await assert.rejects(first, {
    message: SCREEN_PORTAL_MESSAGE,
    code: 'CAPRI_SCREEN_SOURCES_TIMEOUT',
  });
  await assert.rejects(second, { message: SCREEN_PORTAL_MESSAGE });
  assert.equal(calls, 1, 'the open portal request is reused, not opened twice');
});

test('other Linux failures are passed through unchanged', async () => {
  const sources = boundedScreenSources(
    async () => {
      throw new Error('boom');
    },
    { platform: 'linux', wayland: false },
  );
  await assert.rejects(sources({}), { message: 'boom' });
});

test('Wayland rejection gives actionable guidance, no second prompt and a bounded diagnostic', async () => {
  const failures = [];
  let calls = 0;
  const sources = boundedScreenSources(
    async () => {
      calls++;
      if (calls === 1) throw 'Failed to get sources.';
      if (calls === 2) throw new Error('private window title');
      return [{ id: 'window:31:0:s' }];
    },
    { platform: 'linux', wayland: true, onFailure: (failure) => failures.push(failure) },
  );
  const options = { types: ['window', 'screen'] };
  await assert.rejects(sources(options), { message: SCREEN_PORTAL_MESSAGE });
  assert.equal(calls, 1);
  assert.equal(failures[0].nativeRejection, true);
  await assert.rejects(sources(options), { message: SCREEN_PORTAL_MESSAGE });
  assert.equal(failures[1].nativeRejection, false);
  assert.doesNotMatch(JSON.stringify(failures), /private|window title/);
  assert.equal((await sources(options))[0].id, 'window:31:0:s');
});

test('an empty Wayland picker shows guidance and records a bounded failure', async () => {
  const failures = [];
  const sources = boundedScreenSources(async () => [], {
    platform: 'linux',
    wayland: true,
    onFailure: (failure) => failures.push(failure),
  });
  await assert.rejects(sources({ types: ['screen'] }), {
    message: SCREEN_PORTAL_MESSAGE,
    code: 'CAPRI_SCREEN_SOURCE_LIST_EMPTY',
  });
  assert.deepEqual(failures, [{ code: 'CAPRI_SCREEN_SOURCE_LIST_EMPTY', wayland: true }]);
});

test('Windows retries a native listing error once without changing the source options', async () => {
  const options = { types: ['screen'], thumbnailSize: { width: 0, height: 0 } };
  const calls = [];
  const sources = boundedScreenSources(
    async (value) => {
      calls.push(value);
      if (calls.length === 1) throw new Error('Transient native failure');
      return [{ id: 'screen:1:0' }];
    },
    { platform: 'win32' },
  );
  assert.deepEqual(await sources(options), [{ id: 'screen:1:0' }]);
  assert.deepEqual(calls, [options, options]);

  let failures = 0;
  const unavailable = boundedScreenSources(
    () => {
      failures++;
      throw new Error('Native source unavailable');
    },
    { platform: 'win32' },
  );
  await assert.rejects(unavailable(options), { message: 'Native source unavailable' });
  assert.equal(failures, 2);
});

test('Windows source timeouts never display Linux portal instructions or schedule a late retry', async () => {
  let rejectLookup;
  let calls = 0;
  const sources = boundedScreenSources(
    () => {
      calls++;
      return new Promise((_, reject) => {
        rejectLookup = reject;
      });
    },
    { platform: 'win32', timeoutMs: 1 },
  );
  const keepAlive = setTimeout(() => {}, 250);
  try {
    await assert.rejects(sources({ types: ['screen'] }), {
      message: 'Screen sources could not be listed.',
      code: 'CAPRI_SCREEN_SOURCES_TIMEOUT',
    });
    rejectLookup(new Error('Late native error'));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls, 1);
  } finally {
    clearTimeout(keepAlive);
  }
});

test('a different pending Wayland request reports busy without opening a second portal', async () => {
  const pending = Promise.withResolvers();
  const failures = [];
  const list = boundedScreenSources(() => pending.promise, {
    platform: 'linux',
    wayland: true,
    onFailure: (failure) => failures.push(failure),
  });
  const first = list({ types: ['screen'] });
  await assert.rejects(list({ types: ['window', 'screen'] }), {
    code: 'CAPRI_SCREEN_SOURCES_BUSY',
  });
  assert.deepEqual(failures, [{ code: 'CAPRI_SCREEN_SOURCES_BUSY', wayland: true }]);
  pending.resolve([{ id: 'secret' }]);
  assert.equal((await first).length, 1);
});

test('a stuck portal cannot substitute a thumbnail request or block a manual retry', async () => {
  let calls = 0;
  const sources = boundedScreenSources(
    (options) => (++calls === 1 ? new Promise(() => {}) : Promise.resolve(options)),
    { platform: 'linux', wayland: false, timeoutMs: 20 },
  );
  const enumeration = sources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  const preview = { types: ['screen'], thumbnailSize: { width: 8, height: 8 } };
  await assert.rejects(sources(preview), { code: 'CAPRI_SCREEN_SOURCES_TIMEOUT' });
  await assert.rejects(enumeration, { code: 'CAPRI_SCREEN_SOURCES_TIMEOUT' });
  assert.deepEqual(await sources(preview), preview);
  assert.equal(calls, 2);
});

test('macOS without screen recording permission explains where to allow it', async () => {
  let called = false;
  for (const status of ['denied', 'restricted']) {
    const sources = boundedScreenSources(
      async () => {
        called = true;
        return [];
      },
      { platform: 'darwin', permission: () => status },
    );
    await assert.rejects(sources({}), {
      message: SCREEN_PERMISSION_MESSAGE,
      code: 'CAPRI_SCREEN_PERMISSION',
    });
  }
  assert.equal(called, false);
});

test('a macOS listing failure distinguishes confirmed permission denial from a capture error', async () => {
  const cause = new Error('Failed to get sources.');
  const recorded = [];
  let status = 'granted';
  const sources = boundedScreenSources(
    async () => {
      throw cause;
    },
    {
      platform: 'darwin',
      permission: () => status,
      onFailure: (failure) => recorded.push(failure),
    },
  );
  await assert.rejects(sources({}), (error) => {
    assert.equal(error.message, 'Screen sources could not be listed.');
    assert.equal(error.code, 'CAPRI_SCREEN_SOURCE_LIST_FAILED');
    assert.equal(error.cause, cause);
    return true;
  });
  assert.deepEqual(recorded, [
    { code: 'CAPRI_SCREEN_SOURCE_LIST_FAILED', screenPermission: 'granted' },
  ]);
  const rejectedAfterPrompt = boundedScreenSources(
    async () => {
      status = 'denied';
      throw cause;
    },
    { platform: 'darwin', permission: () => status },
  );
  await assert.rejects(rejectedAfterPrompt({}), { code: 'CAPRI_SCREEN_PERMISSION' });
  const slow = boundedScreenSources(() => new Promise(() => {}), {
    platform: 'darwin',
    timeoutMs: 10,
  });
  await assert.rejects(slow({}), { code: 'CAPRI_SCREEN_SOURCES_TIMEOUT' });
});

test('the screen panel shows the specific reason carried by an IPC error', () => {
  const ipc = (text) => new Error("Error invoking remote method 'capri:screen': Error: " + text);
  assert.equal(screenSourcesError(ipc(SCREEN_PERMISSION_MESSAGE)), SCREEN_PERMISSION_MESSAGE);
  assert.equal(screenSourcesError(ipc(SCREEN_PORTAL_MESSAGE)), SCREEN_PORTAL_MESSAGE);
  assert.equal(screenSourcesError(ipc('other')), 'Screen sources could not be listed.');
  assert.equal(screenSourcesError(undefined), 'Screen sources could not be listed.');
});

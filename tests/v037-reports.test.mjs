// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { syncAwareness } from '../apps/desktop/awareness-sync.mjs';
import {
  voiceStartupDetails,
  voiceExitKind,
  voiceStartupError,
  voiceStartupMessage,
} from '../integrations/voice_runtime/startup-error.mjs';
import { responsiveness } from '../packages/runtime/src/hardware/responsiveness.mjs';
test('Windows native voice failures are classified without guessing from a generic exit', () => {
  assert.equal(voiceExitKind(3221225477, 'win32'), 'access_violation');
  assert.equal(voiceExitKind(-1073741819, 'win32'), 'access_violation');
  assert.equal(voiceExitKind(1, 'win32'), undefined);
  assert.equal(voiceExitKind(3221225477, 'linux'), undefined);
});

test('startup reduces concurrent model pressure when free RAM is low even on a larger-memory PC', () => {
  assert.equal(
    responsiveness({ ramBytes: 32 * 1024 ** 3, availableRamBytes: 3 * 1024 ** 3 }).sequentialModels,
    true,
  );
  assert.equal(
    responsiveness({ ramBytes: 32 * 1024 ** 3, availableRamBytes: 16 * 1024 ** 3 })
      .sequentialModels,
    false,
  );
});
test('concurrent startup/show callbacks share the observer; disabling still cancels it', async () => {
  let resolve,
    starts = 0,
    stops = 0;
  const observer = {
    status: 'off',
    child: null,
    start() {
      starts++;
      this.child = {};
      this.status = 'starting';
      this.starting = new Promise((r) => (resolve = r));
      return this.starting;
    },
    stop() {
      stops++;
      this.child = null;
      this.status = 'off';
    },
    snapshot() {
      return { active: true };
    },
  };
  const first = syncAwareness({ observer, enabled: true, prepare() {} });
  const second = syncAwareness({ observer, enabled: true, prepare() {} });
  assert.equal(starts, 1);
  assert.equal(stops, 0);
  observer.status = 'active';
  resolve({ active: true });
  assert.deepEqual(await first, await second);
  await syncAwareness({ observer, enabled: true, prepare() {} });
  assert.equal(starts, 1);
  await syncAwareness({ observer, enabled: false, prepare() {} });
  assert.equal(stops, 1);
});
test('memory failure is shown only for the current voice process, never a stale report', () => {
  const now = Date.now(),
    value = {
      schemaVersion: 1,
      pid: 10,
      at: now,
      code: 'CAPRI_VOICE_COMMIT_LIMIT',
      memory: { availableCommit: 12 },
    };
  const error = voiceStartupError(value, { pid: 10, startedAt: now - 100 });
  assert.match(error.message, /paging file/);
  assert.equal(error.code, value.code);
  assert.equal(voiceStartupError(value, { pid: 11, startedAt: now - 100 }), null);
  assert.equal(voiceStartupError(value, { pid: 10, startedAt: now + 100 }), null);
});

test('voice diagnosis keeps the last startup stage even when the native process cannot report an error', () => {
  const at = Date.now();
  const owner = { pid: 23, startedAt: at - 1 };
  const record = { schemaVersion: 1, pid: 23, at, startupStage: 'voice-imports', elapsedMs: 42 };
  assert.deepEqual(voiceStartupDetails(record, owner), {
    startupStage: 'voice-imports',
    startupElapsedMs: 42,
  });
  assert.deepEqual(
    voiceStartupDetails(
      {
        ...record,
        code: 'CAPRI_VOICE_NATIVE_LIBRARY',
        errorClass: 'ImportError',
        detail: 'private file',
      },
      owner,
    ),
    {
      startupStage: 'voice-imports',
      startupElapsedMs: 42,
      code: 'CAPRI_VOICE_NATIVE_LIBRARY',
      workerErrorClass: 'ImportError',
    },
  );
  assert.equal(voiceStartupDetails({ ...record, startupStage: 'voice-ready' }, owner), null);
  assert.equal(voiceStartupDetails(record, { ...owner, pid: 24 }), null);
});

test('classified voice startup failures expose actionable guidance without private Python errors', () => {
  const at = Date.now();
  const owner = { pid: 31, startedAt: at - 1 };
  const cause = Object.assign(new Error('private worker failure'), { exitCode: 1 });
  const error = voiceStartupError(
    {
      schemaVersion: 1,
      pid: 31,
      at,
      startupStage: 'voice-device',
      errorClass: 'RuntimeError',
      code: 'CAPRI_VOICE_GPU_UNAVAILABLE',
      message: 'private native error',
    },
    owner,
    cause,
  );
  assert.equal(error.code, 'CAPRI_VOICE_GPU_UNAVAILABLE');
  assert.equal(error.exitCode, 1);
  assert.equal(error.startupStage, 'voice-device');
  assert.match(error.message, /driver or select CPU in Model devices/);
  assert.doesNotMatch(error.message, /private native error/);
  assert.match(voiceStartupMessage('CAPRI_VOICE_PROCESS_EXITED'), /text replies/i);
});

// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { ComputerControl } from '../apps/desktop/computer-control.mjs';
import { DesktopCatalog } from '../apps/desktop/desktop-catalog.mjs';
import { desktopTask } from '../apps/desktop/realtime/task.mjs';
import { SpeechGate } from '../apps/desktop/realtime/turns.mjs';
import { firstInput } from '../apps/desktop/realtime/turn-origin.mjs';
import { launchDestination } from '../apps/desktop/realtime/desktop.mjs';

// Keep the real serial operation queue. No filesystem, microphone, window or
// model access is required to exercise the gap between planning and dispatch.
async function fixture(
  t,
  { launch, missingWindow = false, beforeInput, onDispatch, tabGuard, plan, page } = {},
) {
  const calls = [];
  const gate = new SpeechGate();
  const abort = new AbortController();
  const queued = Promise.withResolvers();
  let now = 100;
  const app = {
    id: 'a'.repeat(36),
    name: 'Player',
    packageId: 'Player_1234567890123!App',
    launch: true,
  };
  const receipt = {
    ok: true,
    launched: true,
    windowVerified: true,
    windowId: '42',
    processId: 123,
    startedAtTicks: '456',
    focused: true,
    ...launch,
  };
  const db = new DatabaseSync(':memory:');
  db.exec(
    'CREATE TABLE operations(id TEXT PRIMARY KEY,fingerprint TEXT,state TEXT,result TEXT,created INTEGER)',
  );
  const catalog = Object.assign(Object.create(DesktopCatalog.prototype), {
    db,
    waiting: 0,
    tail: Promise.resolve(),
    nextReceiptMaintenance: Infinity,
    now: () => now,
    accessSignal: () => null,
    accessAllowed: () => true,
    fullAccess: () => true,
    currentTurn: () => null,
    availableApps: () => [app],
    operation(...args) {
      queued.resolve();
      return DesktopCatalog.prototype.operation.call(this, ...args);
    },
    bridge: async (_, command) => {
      calls.push(command);
      return receipt;
    },
    openDefaultBrowser: async () => calls.push({ action: 'open_url' }),
  });
  const control = new ComputerControl({
    now: () => now,
    allowed: () => true,
    canStart: () => false,
    registerEscape: () => true,
    unregisterEscape() {},
    showBorder() {},
    hideBorder() {},
    visionAvailable: () => false,
    bridge: async (command) => {
      calls.push(command);
      onDispatch?.(command, gate);
      if (command.action !== 'computer_state') return { ok: true };
      if (missingWindow)
        throw Object.assign(Error('No foreground'), { code: 'COMPUTER_APPLICATION_UNAVAILABLE' });
      return {
        ...receipt,
        executable: 'Player.exe',
        untrustedTitle: 'Player',
        ...page?.(),
        x: 0,
        y: 0,
        width: 500,
        height: 500,
        liveChecked: true,
        untrustedControls: [
          {
            id: 'p',
            untrustedName: 'Preview',
            type: 'ControlType.Button',
            clickKind: 'control',
            x: 5,
            y: 5,
            width: 50,
            height: 25,
          },
        ],
      };
    },
  });
  const cap = {
    desktop: true,
    mode: 'live',
    id: 'test',
    valid: () => true,
    waitForSpeech: (signal) => gate.wait(signal),
  };
  await control.beginRealtime(cap, abort.signal);
  t.after(async () => {
    gate.finish(17);
    await control.stop();
    db.close();
  });
  const run = (goal) =>
    desktopTask(
      control,
      cap,
      goal,
      abort.signal,
      {
        applications: catalog,
        maxDecisions: 4,
        plan:
          plan ??
          (async ({ currentObservation }) =>
            currentObservation.observationUnavailable
              ? { action: 'launch', query: app.name }
              : { action: 'click', targetId: currentObservation.targets[0].targetId }),
      },
      undefined,
      { beforeInput, tabGuard, withinWindow: !!tabGuard },
    );
  return {
    calls,
    gate,
    abort,
    run,
    catalog,
    receipt,
    cap,
    advance: (ms) => {
      now += ms;
    },
    async speakWhileQueued(start) {
      const release = Promise.withResolvers();
      catalog.tail = release.promise;
      const result = start();
      await Promise.race([queued.promise, result.then(() => assert.fail('No queued input'))]);
      gate.start(17);
      release.resolve();
      await setImmediate();
      return { result };
    },
  };
}

test('every live decision is bound to the page it observed, including a retry after a stale target', async (t) => {
  for (const change of [
    'tab',
    'document',
    'location',
    'title',
    'tab lost',
    'none',
    'title with proof',
    'stale',
  ]) {
    let second = false;
    const writes = [];
    const f = await fixture(t, {
      page() {
        const ids =
          change === 'title'
            ? {}
            : {
                selectedTabId:
                  second && change === 'tab lost'
                    ? undefined
                    : second && ['tab', 'stale'].includes(change)
                      ? '2'
                      : '1',
                documentId: second && change === 'document' ? 'b' : 'a',
                documentKey: (second && change === 'location' ? 'b' : 'a').repeat(64),
              };
        return {
          ...ids,
          untrustedTitle: second && change.startsWith('title') ? 'Document B' : 'Document A',
        };
      },
      plan: async ({ currentObservation }) => {
        if (!writes.length)
          return { action: 'click', targetId: currentObservation.targets[0].targetId };
        if (second) return { action: 'ask_user', summary: 'End of test' };
        second = true;
        return { action: 'press_keys', keys: ['TAB'] };
      },
      onDispatch({ action }) {
        if (!['computer_click', 'computer_keys'].includes(action)) return;
        writes.push(action);
        if (change === 'stale' && writes.length === 1)
          throw Object.assign(Error('Changed'), {
            code: 'COMPUTER_TARGET_STALE',
            inputPerformed: false,
          });
      },
    });
    const result = await f.run('Focus the next field after using Preview');
    const stable = ['none', 'title with proof'].includes(change);
    assert.ok(second, change);
    assert.deepEqual(
      writes,
      stable ? ['computer_click', 'computer_keys'] : ['computer_click'],
      change,
    );
    if (!stable) assert.equal(result.verified === true, false);
  }
});

test('speech starting inside a tab check still prevents a queued click and allows cancellation', async (t) => {
  const checking = Promise.withResolvers();
  let scanned = false;
  const f = await fixture(t, {
    onDispatch({ action }) {
      if (action === 'computer_state') scanned = true;
    },
    plan: Object.assign(async () => assert.fail('Out of scope'), {
      inWindow: async ({ currentObservation }) => ({
        action: 'click',
        targetId: currentObservation.targets[0].targetId,
      }),
    }),
    async tabGuard() {
      if (scanned) {
        f.gate.start(17);
        checking.resolve();
      }
      return true;
    },
  });
  const result = f.run('Press “Preview”');
  const cancelled = result.catch((error) => error.name);
  await Promise.race([checking.promise, result]);
  await setImmediate();
  f.abort.abort();
  f.gate.finish(17);
  assert.equal(
    f.calls.some((c) => c.action === 'computer_click'),
    false,
  );
  assert.equal(await cancelled, 'AbortError');
});

test('a nested live plan launches through the foreground-aware catalog exactly once', async (t) => {
  const f = await fixture(t, { missingWindow: true });
  const result = await f.run('Open Player.');
  assert.equal(result.verified, true);
  assert.deepEqual(
    f.calls.filter((c) => c.action === 'catalog_launch').map((c) => c.liveLaunch),
    [true],
  );
});

test('a partial launch never becomes verified through an agent or an executable path', async (t) => {
  for (const [launch, reason] of [
    [{ focused: false }, 'notFocused'],
    [{ maximized: false }, 'notMaximized'],
    [{ windowVerified: false }, 'launchRequested'],
    [{ windowVerified: 'false' }, 'launchRequested'],
    [{ inputPerformed: false }, 'uncertain'],
  ]) {
    const f = await fixture(t, { launch, missingWindow: true });
    const windows = [];
    const direct = await launchDestination(
      { queries: ['Player'] },
      {
        applications: f.catalog,
        onWindow: (window) => windows.push(window.windowId),
        validate() {},
        signal: f.abort.signal,
        language: 'en',
      },
    );
    assert.equal(direct.reason, reason);
    assert.deepEqual(windows, ['notFocused', 'notMaximized'].includes(reason) ? ['42'] : []);
    const named = await f.run('Open Player.');
    assert.equal(f.calls.filter((c) => c.action === 'catalog_launch').length, 2);
    // The test executable is a literal instruction, never resolved or launched.
    f.catalog.execute = async (_id, args, options) => {
      assert.equal(args.action, 'launch_executable');
      assert.equal(options.realtime, true);
      return f.receipt;
    };
    const exact = await f.run('Launch C:\\Programs\\Player.exe');
    for (const outcome of [named, exact]) {
      assert.equal(outcome.ok, false);
      assert.equal(outcome.verified, false);
      assert.equal(outcome.reason, reason);
      assert.equal(outcome.steps, 1);
    }
  }
});

test('speech starting in the operation queue pauses a click until an empty final', async (t) => {
  const f = await fixture(t);
  const { result } = await f.speakWhileQueued(() => f.run('Press “Preview”'));
  assert.deepEqual(
    f.calls.map((c) => c.action),
    ['computer_state'],
  );
  f.gate.finish(17);
  assert.equal((await result).ok, true);
  assert.equal(f.calls.filter((c) => c.action === 'computer_click').length, 1);
});

test('a superseding command cancels queued live input before native dispatch', async (t) => {
  for (const kind of ['click', 'launch', 'url']) {
    const f = await fixture(t, { missingWindow: kind === 'launch' });
    const { result } = await f.speakWhileQueued(() =>
      kind === 'url'
        ? launchDestination(
            { url: 'https://example.org/' },
            {
              applications: f.catalog,
              validate() {},
              signal: f.abort.signal,
              waitForSpeech: f.cap.waitForSpeech,
              language: 'en',
            },
          )
        : f.run(kind === 'launch' ? 'Open Player.' : 'Press “Preview”'),
    );
    f.abort.abort();
    await assert.rejects(result, { name: 'AbortError' });
    assert.deepEqual(
      f.calls.filter((c) => c.action !== 'computer_state'),
      [],
    );
  }
});

test('an observation expiring during speech must be refreshed before the click', async (t) => {
  const checks = [];
  const f = await fixture(t, {
    beforeInput: () => {
      checks.push(f.calls.map(({ action, windowOnly }) => [action, !!windowOnly]));
    },
  });
  const { result } = await f.speakWhileQueued(() => f.run('Press “Preview”'));
  f.advance(31000);
  f.gate.finish(17);
  await result;
  assert.deepEqual(
    f.calls.slice(0, 2).map((c) => c.action),
    ['computer_state', 'computer_state'],
  );
  assert.equal(f.calls.filter((c) => c.action === 'computer_click').length, 1);
  // Only the renewed observation reaches the final, window-only proof.
  assert.deepEqual(checks, [
    [
      ['computer_state', false],
      ['computer_state', false],
      ['computer_state', true],
    ],
  ]);
});

test('the original context is checked after speech and can veto a queued application or click', async (t) => {
  for (const goal of ['Open Player.', 'Press “Preview”']) {
    let checks = 0;
    const f = await fixture(t, {
      missingWindow: goal.startsWith('Open'),
      beforeInput: async () => {
        checks++;
        throw Object.assign(Error('Changed'), { code: 'COMPUTER_FOREGROUND_CHANGED' });
      },
    });
    const { result } = await f.speakWhileQueued(() => f.run(goal));
    assert.equal(checks, 0);
    f.gate.finish(17);
    assert.equal((await result).reason, 'changed');
    assert.equal(checks, 1);
    assert.deepEqual(
      f.calls.filter((c) => c.action !== 'computer_state'),
      [],
    );
  }
});

test('input release never waits for a new utterance after dispatch', async (t) => {
  const released = Promise.withResolvers();
  const f = await fixture(t, {
    onDispatch(command, gate) {
      if (command.action === 'computer_click') gate.start(17);
      if (command.action === 'computer_release') released.resolve();
    },
  });
  const task = f.run('Press “Preview”');
  await Promise.race([released.promise, task.then(() => assert.fail('No release'))]);
  assert.ok(f.gate.pending);
  f.gate.finish(17);
  assert.equal((await task).ok, true);
});

test('a stale native target never releases the source for the next attempt', async (t) => {
  let checks = 0,
    dispatches = 0;
  const f = await fixture(t, {
    beforeInput: firstInput(async () => {
      if (++checks > 1)
        throw Object.assign(Error('Changed'), { code: 'COMPUTER_FOREGROUND_CHANGED' });
    }),
    onDispatch({ action }) {
      if (action === 'computer_click' && ++dispatches === 1)
        throw Object.assign(Error('Stale'), {
          code: 'COMPUTER_OBSERVATION_CHANGED',
          inputPerformed: false,
        });
    },
  });
  const result = await f.run('Press “Preview”');
  assert.equal(dispatches, 1);
  assert.equal(checks, 2);
  assert.equal(result.reason, 'changed');
});

test('only an acknowledged first input releases the task origin', async (t) => {
  for (const goal of ['Open Player.', 'Press “Preview”']) {
    let checks = 0;
    const check = firstInput(async () => {
      checks++;
    });
    const f = await fixture(t, { missingWindow: goal.startsWith('Open'), beforeInput: check });
    assert.equal((await f.run(goal)).ok, true);
    assert.equal(checks, 1);
    await check(f.abort.signal);
    assert.equal(checks, 1);
  }
});

test('even a completed empty utterance during preflight invalidates its old evidence', async (t) => {
  for (const goal of ['Open Player.', 'Press “Preview”']) {
    let checks = 0;
    const f = await fixture(t, {
      missingWindow: goal.startsWith('Open'),
      beforeInput: firstInput(async () => {
        if (++checks > 1)
          throw Object.assign(Error('Changed'), { code: 'COMPUTER_FOREGROUND_CHANGED' });
        f.gate.start(17);
        await setImmediate();
        f.gate.finish(17);
      }),
    });
    const result = await f.run(goal);
    assert.equal(checks, 2, goal);
    assert.equal(result.reason, 'changed');
    assert.ok(f.calls.every((c) => c.action === 'computer_state'));
  }
});

test('an utterance arriving during a slow origin check still cancels delivery', async (t) => {
  const entered = Promise.withResolvers();
  const f = await fixture(t, {
    beforeInput: async () => {
      f.gate.start(17);
      entered.resolve();
    },
  });
  const result = f.run('Press “Preview”');
  await entered.promise;
  await setImmediate();
  f.abort.abort();
  await assert.rejects(result, { name: 'AbortError' });
  assert.deepEqual(
    f.calls.map(({ action, windowOnly }) => [action, !!windowOnly]),
    [
      ['computer_state', false],
      ['computer_state', true],
    ],
  );
});

test('queued browser navigation and text can be cancelled without a journal entry', async (t) => {
  for (const payload of [
    { action: 'open_url', url: 'https://example.org/' },
    { action: 'browser_input', text: 'sample' },
  ]) {
    const f = await fixture(t);
    const appId = f.catalog.availableApps()[0].id;
    f.catalog.allowed = () => ({ id: appId, name: 'Browser', executable: 'chrome.exe' });
    const { result } = await f.speakWhileQueued(() =>
      f.catalog.execute(
        'sample',
        { ...payload, appId },
        {
          realtime: true,
          beforeInput: f.cap.waitForSpeech,
          propose: (proposal) => proposal.execute(),
        },
        f.abort.signal,
      ),
    );
    f.abort.abort();
    await assert.rejects(result, { name: 'AbortError' });
    assert.deepEqual(f.calls, []);
    assert.deepEqual(f.catalog.journal(), []);
  }
});

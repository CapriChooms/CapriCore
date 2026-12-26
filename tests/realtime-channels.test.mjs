// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { ForegroundChannels } from '../apps/desktop/realtime/foreground-channels.mjs';
import { WindowsObservation } from '../apps/desktop/realtime/windows-reader.mjs';

function fakeObservation(t) {
  const session = new AbortController();
  const state = { epoch: 0, workers: [], hold: false };
  const observation = new WindowsObservation({
    root: '.',
    valid: () => !session.signal.aborted,
    signal: session.signal,
    executable: () => 'fixture',
    spawnImpl() {
      const child = new EventEmitter();
      state.workers.push(child);
      child.stdin = new PassThrough();
      child.stdout = new PassThrough();
      child.kill = () => child.emit('close');
      child.requests = [];
      child.stdin.on('data', (chunk) => {
        const text = chunk.toString().trim();
        if (!child.init) {
          child.init = JSON.parse(text);
          return;
        }
        child.requests.push(text);
        if (text === 'sample' ? state.holdFocus : state.hold) return;
        const reply =
          text === 'sample'
            ? { ok: true, generation: 'f'.repeat(32), epoch: state.epoch }
            : { ok: true, windowId: '23', surfaceProbe: !!state.probe && text !== 'identity' };
        queueMicrotask(() => child.stdout.write(JSON.stringify(reply) + '\n'));
      });
      return child;
    },
  });
  t.after(() => {
    session.abort();
    observation.close();
  });
  const signal = session.signal;
  const read = (command, requestSignal = signal) =>
    observation.readState(
      {
        action: 'computer_state',
        liveObservation: 'controls',
        ...command,
      },
      { signal: requestSignal },
    );
  return { state, observation, signal, read };
}

test('one observation pipe scopes each read independently and never carries over desktop surfaces', async (t) => {
  const { state, read } = fakeObservation(t);
  await read({ windowOnly: true, deferVisualTree: true });
  await read({ windowOnly: true });
  await read({ windowOnly: true, liveObservation: 'identity' });
  await read({ deferVisualTree: true });
  await read();
  assert.equal(state.workers.length, 1);
  assert.deepEqual(state.workers[0].requests, [
    'windowPreview',
    'window',
    'identity',
    'preview',
    'controls',
  ]);
});

test('a planner reuses only the current reader’s surface proof and falls back after rotation', async (t) => {
  const { state, read } = fakeObservation(t);
  const verify = { windowOnly: true, verifySurface: true };
  await read(verify);
  state.probe = true;
  await read();
  await read(verify);
  await read({ liveObservation: 'identity' });
  await read(verify);
  assert.deepEqual(state.workers[0].requests, [
    'window',
    'controls',
    'surface',
    'identity',
    'window',
  ]);
});

test('a stalled UIA provider never blocks focus checks or reauthorizes an earlier reader', async (t) => {
  const { state, observation, signal, read } = fakeObservation(t);
  const check = await observation.pin(signal);
  const job = new AbortController();
  state.hold = true;
  const pending = read({}, job.signal);
  await assert.rejects(read(), { code: 'COMPUTER_INPUT_BUSY' });
  await Promise.all([check(), check()]);
  state.epoch += 2;
  await assert.rejects(check(), { code: 'COMPUTER_FOREGROUND_CHANGED' });
  job.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  const renewed = await observation.pin(signal);
  observation.close();
  await (
    await observation.pin(signal)
  )();
  await assert.rejects(renewed(), { code: 'COMPUTER_FOREGROUND_CHANGED' });
  state.hold = false;
  assert.equal((await read()).windowId, '23');
  assert.deepEqual(
    state.workers.map((w) => w.init.action),
    [
      'computer_realtime_epoch',
      'computer_realtime_state',
      'computer_realtime_epoch',
      'computer_realtime_state',
    ],
  );
});

test('aborting a stuck foreground sample retires its generation without delaying another turn', async (t) => {
  const { state, observation, signal } = fakeObservation(t);
  const previous = await observation.pin(signal);
  for (const phase of ['initial', 'recheck']) {
    const turn = new AbortController();
    const check = phase === 'recheck' ? await observation.pin(turn.signal) : null;
    state.holdFocus = true;
    const stale = observation.monitor;
    const result = check ? check() : observation.pin(turn.signal);
    await new Promise((resolve) => setImmediate(resolve));
    const cancelled = assert.rejects(result, { name: 'AbortError' });
    turn.abort();
    assert.equal(stale.closed, true);
    await cancelled;
    state.holdFocus = false;
    const next = await observation.pin(signal);
    await next();
    assert.notEqual(observation.monitor, stale);
    await assert.rejects(previous, { code: 'COMPUTER_FOREGROUND_CHANGED' });
  }
});

test('planner pipe only accepts fixed reads, rotates at its budget and receives no arbitrary payload', async (t) => {
  const { state, read } = fakeObservation(t);
  await assert.rejects(read({ action: 'computer_keys' }));
  await assert.rejects(read({ liveObservation: 'controls\nanything' }));
  assert.equal(state.workers.length, 0);
  await read({ liveObservation: 'identity', text: 'private' });
  await read({ deferVisualTree: true, windowId: '999' });
  for (let i = 0; i < 63; i++) await read();
  const [first, second] = state.workers;
  assert.deepEqual(Object.keys(first.init).sort(), ['action', 'ignoreProcessId']);
  assert.deepEqual(first.requests, ['identity', 'preview', ...Array(62).fill('controls')]);
  assert.deepEqual(second.requests, ['controls']);
});

test('only a new fixed-window result can follow one acknowledged shortcut transition', async (t) => {
  const { state, observation, signal } = fakeObservation(t);
  const { first, helper } = open();
  helper.bind(first);
  const check = await observation.pin(signal);
  const command = { ...first, action: 'computer_keys' };
  await helper.dispatch(command, {}, check);
  state.epoch++;
  assert.equal(await helper.read('instant', check), first);
  state.epoch++;
  await assert.rejects(helper.read('instant', check), { code: 'COMPUTER_FOREGROUND_CHANGED' });
  const next = await observation.pin(signal);
  await helper.dispatch(command, {}, next);
  state.epoch += 2;
  await assert.rejects(helper.read('instant', next), { code: 'COMPUTER_FOREGROUND_CHANGED' });
  helper.close();
});

function open() {
  const signal = new AbortController().signal;
  const first = { windowId: '1', processId: '19', startedAtTicks: '13', foreground: true };
  const second = { ...first, windowId: '2' };
  const state = {
    fresh: first,
    reads: 0,
    opened: 0,
    closed: 0,
    writes: 0,
    discoveries: 0,
    valid: true,
    time: 0,
  };
  const channel = ({ foregroundOnly }) => {
    assert.equal(foregroundOnly, true);
    state.opened++;
    return {
      async read(detail) {
        assert.equal(detail, 'instant');
        state.reads++;
        if (state.error) throw state.error;
        return state.fresh;
      },
      async dispatch() {
        state.writes++;
        if (state.error) throw state.error;
        return { ok: true };
      },
      close() {
        state.closed++;
      },
    };
  };
  const helper = new ForegroundChannels({
    reader: channel,
    input: channel,
    valid: () => state.valid,
    signal,
    now: () => state.time,
  });
  const capture = async () =>
    helper.acquire(async () => {
      state.discoveries++;
      return state.fresh;
    }, signal);
  return { first, second, helper, state, capture };
}
test('a joined speech read invalidated by a focus switch cannot silently retarget', async () => {
  const { first, helper, capture, state } = open();
  helper.bind(first);
  const drift = Object.assign(Error('Changed'), { code: 'COMPUTER_FOREGROUND_CHANGED' });
  helper.prepareRead({
    pin: async () => async () => {
      throw drift;
    },
  });
  await assert.rejects(capture(), drift);
  assert.equal(state.discoveries, 0);
  assert.equal(state.closed, 2);
  assert.deepEqual(await capture(), first);
});

test('a borrowed reader survives release but retires on an unfinished request', async () => {
  const { first, helper, state } = open();
  helper.bind(first);
  const reader = helper.borrow(first);
  helper.prepareRead();
  await reader.read('instant');
  reader.close();
  assert.equal(state.reads, 1);
  assert.equal(state.closed, 0);
  assert.throws(() => reader.read('instant'));
  const next = helper.borrow(first);
  helper.active.reader.pending = true;
  next.close();
  assert.equal(state.closed, 2);
});

test('foreground navigation reuses helpers but never targets or observations', async () => {
  const { first, second, helper, state, capture } = open();
  helper.bind(await capture());
  await helper.dispatch(first);
  helper.park();
  state.fresh = { ...first, stamp: 'changed tab' };
  const view = await capture();
  assert.equal(view.stamp, 'changed tab');
  helper.bind(view);
  assert.equal(state.discoveries, 1);
  assert.equal(state.opened, 2);
  assert.equal(state.reads, 1);
  state.fresh = second;
  helper.bind(await capture());
  assert.equal(state.discoveries, 2);
  assert.equal(state.closed, 2);
  assert.equal(state.opened, 4);
  assert.throws(() => helper.dispatch(first));
  assert.equal(state.writes, 1);
  helper.close();
  assert.equal(state.closed, 4);
});
test('a failed sample permits rediscovery but a failed input is never replayed', async () => {
  const { first, helper, state, capture } = open();
  helper.bind(await capture());
  state.error = Error('lost helper');
  await assert.rejects(helper.dispatch(first), /lost helper/);
  assert.equal(state.writes, 1);
  assert.equal(state.discoveries, 1);
  assert.deepEqual(await capture(), first);
  assert.equal(state.discoveries, 2);
  assert.equal(state.writes, 1);
  state.valid = false;
  assert.throws(() => helper.bind(first));
});
test('foreground helpers are retired on expiry, pause, revoked access, and before the input budget', async () => {
  const { first, helper, state, capture } = open();
  helper.bind(await capture());
  state.time += 560000;
  helper.bind(await capture());
  assert.equal(state.discoveries, 2);
  for (let i = 0; i < 69; i++) await helper.dispatch(first);
  helper.bind(await capture());
  assert.equal(state.discoveries, 3);
  assert.throws(() => helper.bind({ ...first, sensitive: true }));
  state.valid = false;
  assert.throws(() => helper.dispatch(first));
  helper.park();
  assert.equal(state.opened, state.closed);
  await assert.rejects(capture(), /Stopped/);
  assert.equal(state.discoveries, 3);
  helper.close();
  assert.equal(state.opened, state.closed);
});

test('speech can prepare helpers, but it never preauthorizes input or reuses UI state', async () => {
  const { first, second, helper, state, capture } = open();
  await helper.warm(async () => first);
  assert.equal(state.writes, 0);
  assert.equal(state.opened, 2);
  assert.equal(state.reads, 0);
  state.fresh = { ...first, stamp: 'changed during speech' };
  assert.deepEqual(await capture(), state.fresh);
  assert.equal(state.reads, 1);
  state.fresh = second;
  assert.deepEqual(await capture(), second);
  assert.throws(() => helper.dispatch(first));
  assert.equal(state.closed, 2);
  helper.close();
});

test('a late speech warmup cannot rebind a closed or sensitive window', async () => {
  const { first, helper, state } = open();
  await helper.warm(async () => ({ ...first, sensitive: true }));
  const ready = Promise.withResolvers();
  const locked = helper.warm(() => ready.promise);
  await Promise.resolve();
  helper.close();
  ready.resolve(first);
  await locked;
  assert.equal(state.opened, 0);
});

test('a command never waits for optional speech warmup or lets it rebind a newer window', async () => {
  const { first, second, helper, capture, state } = open();
  const pending = Promise.withResolvers();
  let background;
  const warming = helper.warm((signal) => {
    background = signal;
    return pending.promise;
  });
  await Promise.resolve();
  state.fresh = second;
  try {
    const now = await Promise.race([capture(), new Promise((resolve) => setImmediate(resolve))]);
    assert.deepEqual(now, second);
    assert.ok(background.aborted);
    helper.bind(now);
    pending.resolve(first);
    await warming;
    assert.equal(helper.active.binding.windowId, second.windowId);
    assert.equal(state.opened, 2);
    assert.equal(state.writes, 0);
  } finally {
    pending.resolve(first);
    helper.close();
  }
});

test('interrupting a stuck foreground sample releases the next command immediately and retires only that pipe', async () => {
  for (const when of ['decode', 'acquire', 'verify']) {
    const { first, second, helper, state, capture } = open();
    const current = new AbortController();
    const pending = Promise.withResolvers();
    const started = Promise.withResolvers();
    helper.bind(first);
    helper.active.reader.read = () => {
      started.resolve();
      return pending.promise;
    };
    if (when === 'decode') helper.prepareRead();
    const read =
      when === 'verify'
        ? helper.read('instant', undefined, current.signal)
        : helper.acquire(() => assert.fail('abandoned discovery'), current.signal);
    try {
      await started.promise;
      current.abort();
      const stopped = await Promise.race([
        read.then(
          () => false,
          (err) => err === current.signal.reason,
        ),
        new Promise((resolve) => setImmediate(resolve, false)),
      ]);
      assert.equal(stopped, true, when);
      assert.equal(state.closed, 2);
      state.fresh = second;
      helper.bind(await capture());
      pending.reject(Error('old pipe is gone'));
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(helper.active.binding.windowId, second.windowId);
      assert.deepEqual(await capture(), second);
      assert.equal(state.writes, 0);
    } finally {
      pending.resolve(first);
      helper.close();
    }
  }
});

test('decode overlaps a pending foreground read but never reuses a completed view', async () => {
  const { first, helper, capture, state } = open();
  helper.bind(first);
  helper.prepareRead();
  const during = await capture();
  assert.equal(during, first);
  assert.equal(state.reads, 1);
  helper.prepareRead();
  await new Promise((resolve) => setImmediate(resolve));
  state.fresh = { ...first, stamp: 'fresh' };
  assert.deepEqual(await capture(), state.fresh);
  assert.equal(state.reads, 3);
  assert.equal(state.writes, 0);
  helper.close();
});

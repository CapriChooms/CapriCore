// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DesktopShutdown,
  awaitDesktopStop,
  awaitTranscriptShutdown,
} from '../apps/desktop/main/shutdown.mjs';

test('busy setup blocks all shutdown work and competing requests share the accepted intent', async () => {
  const events = [];
  let busy = true;
  const stopping = Promise.withResolvers();
  const shutdown = new DesktopShutdown({
    installerBusy: () => busy,
    begin: ({ message }) => events.push(['begin', message]),
    async stop({ message }) {
      events.push(['stop', message]);
      await stopping.promise;
    },
    failed: () => assert.fail('Expected a normal shutdown'),
  });
  await assert.rejects(shutdown.prepare({ message: 'Restart' }), /VB-CABLE/);
  assert.deepEqual(events, []);
  busy = false;
  const active = shutdown.prepare({ message: 'Restart' });
  assert.equal(shutdown.prepare({ message: 'Quit' }), active);
  assert.equal(shutdown.ready, false);
  stopping.resolve();
  await active;
  assert.equal(shutdown.ready, true);
  assert.deepEqual(events, [
    ['begin', 'Restart'],
    ['stop', 'Restart'],
  ]);
});

test('a failed attempt returns to idle so stopping may be retried', async () => {
  const errors = [];
  let tries = 0;
  const shutdown = new DesktopShutdown({
    installerBusy: () => false,
    begin() {},
    stop() {
      if (++tries === 1) throw new Error('Fixture stop failure');
    },
    failed: (error) => errors.push(error.message),
  });
  await assert.rejects(shutdown.prepare({ message: 'Quit' }), /Fixture stop failure/);
  assert.equal(shutdown.ready, false);
  await shutdown.prepare({ message: 'Quit' });
  assert.equal(shutdown.ready, true);
  assert.equal(tries, 2);
  assert.deepEqual(errors, ['Fixture stop failure']);
});

test('shutdown waits for pending work but reports a hanging stop at its deadline', async () => {
  const stalled = Promise.withResolvers();
  await assert.rejects(awaitDesktopStop([stalled.promise], 10), /did not finish in time/);
  stalled.resolve('stopped');
  assert.deepEqual(await awaitDesktopStop([stalled.promise]), [
    { status: 'fulfilled', value: 'stopped' },
  ]);
});

test('ordinary shutdown requires a durable transcript while an explicit override preserves the opaque journal', async () => {
  let flushes = 0;
  let available = false;
  const journal = {
    flush: async () => {
      flushes++;
      return available;
    },
  };
  await assert.rejects(awaitTranscriptShutdown(journal), { code: 'CAPRI_TRANSCRIPT_FLUSH_FAILED' });
  await awaitTranscriptShutdown(journal, { allowUnsavedTranscript: true });
  await awaitTranscriptShutdown({ ...journal, restoreFailed: true });
  assert.equal(flushes, 1);
  available = true;
  await awaitTranscriptShutdown(journal);
  assert.equal(flushes, 2);
});

test('a termination signal quits gracefully and forces exit after the grace period', async () => {
  const { signalShutdown } = await import('../apps/desktop/main/shutdown.mjs');
  const calls = [];
  let pending = null;
  const timers = {
    setTimeout: (callback, ms) => ((pending = { callback, ms }), 7),
    clearTimeout: (id) => calls.push('clear:' + id),
  };
  const onSignal = signalShutdown({
    quit: () => calls.push('quit'),
    handOff: () => calls.push('handOff'),
    exit: () => calls.push('exit'),
    timers,
  });
  onSignal();
  assert.deepEqual(calls, ['quit']);
  assert.equal(pending.ms, 10000);
  pending.callback();
  assert.deepEqual(calls, ['quit', 'clear:7', 'handOff', 'exit']);
  onSignal();
  pending.callback();
  assert.equal(calls.filter((call) => call === 'exit').length, 1, 'exit runs once');
});

test('a second signal forces exit at once, even if the hand-off fails', async (t) => {
  const { signalShutdown } = await import('../apps/desktop/main/shutdown.mjs');
  const errors = t.mock.method(console, 'error', () => {});
  const calls = [];
  const onSignal = signalShutdown({
    quit: () => calls.push('quit'),
    handOff: () => {
      throw new Error('spawn failed');
    },
    exit: () => calls.push('exit'),
    graceMs: 60000,
  });
  onSignal();
  onSignal();
  assert.deepEqual(calls, ['quit', 'exit']);
  assert.match(errors.mock.calls[0].arguments.join(' '), /spawn failed/);
});

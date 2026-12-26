// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { request } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { randomUUID } from 'node:crypto';
import { TimeService } from '../packages/runtime/src/time/service.mjs';
import { desktopSync, grantsFor } from '../apps/desktop/main/mobile/sync.mjs';
import { listenMobile } from '../apps/desktop/main/mobile/host.mjs';
import { portableIdentity } from '../apps/desktop/main/mobile/identity.mjs';

function fixture(t) {
  const dir = mkdtempDisposableSync(path.join(tmpdir(), 'mobile-clock-'));
  const listeners = new Set();
  const state = { now: Date.now(), enabled: true, connected: true };
  const time = new TimeService({
    file: path.join(dir.path, 'time.sqlite'),
    now: () => state.now,
    monotonic: () => state.now,
    changed: () => {
      for (const wake of listeners) wake();
    },
  });
  t.after(() => {
    time.close();
    dir.remove();
  });
  const session = (grants = ['clockAlerts']) =>
    desktopSync({
      grants: grantsFor(grants),
      allowed: () => state.connected,
      name: 'Capri',
      clocks: {
        enabled: () => state.enabled,
        snapshot: () => time.snapshot(),
        watch: (wake) => {
          listeners.add(wake);
          return () => listeners.delete(wake);
        },
      },
    });
  const sync = session();
  const linked = state.now;
  const read = (cursor = '', signal = new AbortController().signal) =>
    sync.clockAlerts(cursor, linked, signal);
  const execute = (args) => time.execute(randomUUID(), args);
  const advance = async (n) => {
    state.now += n;
    await time.tick();
  };
  return { session, sync, state, listeners, read, execute, advance };
}

test('Clock alerts require a separate grant and a live session, also after a waiting read', async (t) => {
  const { session, sync, state, listeners, read, execute } = fixture(t);
  const unprivileged = session(['history', 'actions']);
  const controller = new AbortController();
  await assert.rejects(unprivileged.clockAlerts('', state.now, controller.signal));
  assert.ok(sync.capabilities().includes('clockAlerts'));
  const first = await read();
  const canceled = read(first.cursor, controller.signal);
  assert.equal(listeners.size, 1);
  controller.abort();
  await assert.rejects(canceled, { name: 'AbortError' });
  assert.equal(listeners.size, 0);
  const waiting = read(first.cursor);
  state.connected = false;
  await execute({ action: 'timer', seconds: 1 });
  await assert.rejects(waiting);
  assert.equal(listeners.size, 0);
  state.connected = true;
  state.enabled = false;
  assert.ok(!sync.capabilities().includes('clockAlerts'));
  await assert.rejects(read());
});

test('TimeService due, reconnect, pause, cancel, snooze, title safety and no historical or future text', async (t) => {
  const { session, state, listeners, read, execute, advance } = fixture(t);
  const timer = await execute({ action: 'timer', seconds: 2 });
  const reminder = await execute({ action: 'remind', seconds: 3, title: 'Drink\nwater' });
  const cancelled = await execute({ action: 'remind', seconds: 1, title: 'cancelled' });
  await execute({ action: 'cancel', id: cancelled.id });
  await execute({ action: 'stopwatch', title: 'private' });
  await execute({ action: 'pause', id: timer.id });
  const initial = await read();
  assert.deepEqual(initial.alerts, []);
  const waiting = read(initial.cursor);
  await advance(3000);
  const due = await waiting;
  assert.equal(listeners.size, 0);
  assert.equal(due.alerts.length, 1);
  const [event] = due.alerts;
  assert.match(event.id, /^[a-f0-9]{64}$/);
  assert.deepEqual(event, { id: event.id, title: 'Drink water', kind: 'reminder' });
  assert.deepEqual(await read(), due);
  const fresh = await session().clockAlerts('', state.now + 1, new AbortController().signal);
  assert.deepEqual(fresh.alerts, []);
  await execute({ action: 'snooze', id: reminder.id, seconds: 5 });
  assert.deepEqual((await read(due.cursor)).alerts, []);
  await execute({ action: 'resume', id: timer.id });
  await advance(5000);
  const both = (await read()).alerts;
  assert.equal(both.length, 2);
  assert.notEqual(both.find((row) => row.kind === 'reminder').id, event.id);
  assert.ok(both.some((row) => row.kind === 'timer'));
  await execute({ action: 'cancel', id: timer.id });
  assert.equal((await read()).alerts.length, 1);
});

test('A reconnect only gets bounded, sanitized alert records, with no pending text or private data', async () => {
  const rows = Array.from({ length: 70 }, (_, index) => ({
    id: randomUUID(),
    kind: 'reminder',
    title: 'Row ' + index + '\u202e' + 'x'.repeat(1000),
    state: 'due',
    dueAt: index,
    clockRevision: index,
    other: 'private metadata',
  }));
  rows.push({ state: 'running', kind: 'timer', title: 'Future', clockRevision: 100 });
  const sync = desktopSync({
    grants: grantsFor(['clockAlerts']),
    allowed: () => true,
    name: 'Capri',
    clocks: { enabled: () => true, snapshot: () => rows },
  });
  const batch = await sync.clockAlerts('', 0, new AbortController().signal);
  assert.equal(batch.alerts.length, 64);
  assert.ok(batch.alerts.every((row) => row.title.length === 180));
  assert.match(batch.alerts[0].title, /^Row 69 /);
  assert.doesNotMatch(JSON.stringify(batch), /private metadata|Future|\u202e/);
});

test('A paired TLS phone receives a due reminder without fetching chat. Unpaired, malformed and revoked sessions fail.', async (t) => {
  const { sync, state, execute, advance } = fixture(t);
  const ip = '10.0.2.2';
  const identity = portableIdentity(ip),
    phone = portableIdentity(ip);
  const host = await listenMobile({
    ip,
    bind: '127.0.0.1',
    identity,
    sync,
    now: () => state.now,
    confirm: () => true,
  });
  t.after(host.close);
  const send = (route, args = {}, who = phone) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: host.port,
          agent: false,
          method: 'POST',
          path: '/v1/' + route,
          headers: { 'content-type': 'application/json' },
          ca: identity.certificate.toString(),
          ...who.tls,
          checkServerIdentity: (_, cert) => checkServerIdentity(ip, cert),
          signal: AbortSignal.timeout(3500),
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => resolve({ code: res.statusCode, ...JSON.parse(raw) }));
        },
      );
      req.on('error', reject);
      req.end(JSON.stringify({ v: 1, ...args }));
    });
  const poll = (cursor = '') => send('clock-alerts', { cursor });
  assert.equal((await poll()).code, 403);
  const pair = await send('pair', { nonce: host.invitation.split('|')[4] });
  assert.ok(pair.capabilities.includes('clockAlerts'));
  assert.equal((await send('clock-alerts', { cursor: '' }, portableIdentity(ip))).code, 403);
  assert.equal((await poll('bad')).code, 400);
  assert.equal((await send('clock-alerts', { cursor: '', extra: true })).code, 400);
  await execute({ action: 'remind', seconds: 1, title: 'Time for tea' });
  const initial = await poll();
  assert.equal(initial.code, 200);
  assert.deepEqual(initial.alerts, []);
  const waiting = poll(initial.cursor);
  await advance(1000);
  const batch = await waiting;
  assert.equal(batch.alerts[0].title, 'Time for tea');
  assert.equal(batch.history, undefined);
  state.connected = false;
  assert.equal((await poll()).code, 403);
});

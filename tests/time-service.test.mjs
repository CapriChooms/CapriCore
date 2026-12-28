// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { TimeService, reminderInstant } from '../packages/runtime/src/time/service.mjs';
import { TimeConversation } from '../apps/desktop/time-conversation.mjs';
import { confirmedReceiptRetentionMs } from '../packages/runtime/src/operation-receipts.mjs';
import {
  standaloneTimeRequest,
  explicitTimeRequest,
  clockReadRequest,
  resolveTimeRequest,
} from '../packages/skills/src/timers/requests.mjs';
const parent = path.resolve('.runtime/time-unit');
mkdirSync(parent, { recursive: true });
function fixture(options = {}) {
  let wall = Date.parse('2026-10-31T12:00:00Z'),
    tick = 0;
  const file = path.join(mkdtempSync(path.join(parent, 'case-')), 'time.sqlite');
  const delivered = [];
  const opts = {
    file,
    now: () => wall,
    monotonic: () => tick,
    timeZone: 'Europe/Berlin',
    deliver: async (o) => delivered.push(o),
    ...options,
  };
  return {
    file,
    opts,
    get service() {
      return new TimeService(opts);
    },
    delivered,
    advance(ms, wallDelta = ms) {
      tick += ms;
      wall += wallDelta;
    },
  };
}
test('relative timers use monotonic time, persist and deliver once with an idempotent receipt', async () => {
  const f = fixture(),
    s = f.service;
  const created = await s.execute('create', { action: 'timer', seconds: 10 });
  const replay = await s.execute('create', { seconds: 10, action: 'timer' });
  assert.equal(created.id, replay.id);
  assert.equal(s.snapshot().length, 1);
  await assert.rejects(s.execute('create', { action: 'timer', seconds: 20 }), /cannot change/);
  f.advance(4000, 3600000);
  assert.equal(s.select(created.id).remainingMs, 6000);
  s.close();
  const restored = f.service;
  assert.equal(restored.select(created.id).remainingMs, 6000);
  f.advance(6100);
  await restored.tick();
  await restored.tick();
  assert.equal(f.delivered.length, 1);
  assert.equal(f.delivered[0].id, created.id);
  restored.close();
});
test('stopwatch pause/resume and cancelled reminders never reset or re-fire unexpectedly', async () => {
  const f = fixture(),
    s = f.service;
  const stopwatch = await s.execute('sw', { action: 'stopwatch' });
  await assert.rejects(s.execute('dup', { action: 'stopwatch' }), /already running/);
  f.advance(2100);
  await s.execute('pause', { action: 'pause', id: stopwatch.id });
  f.advance(5000);
  assert.equal(s.select(stopwatch.id).elapsedMs, 2100);
  await s.execute('resume', { action: 'resume', id: stopwatch.id });
  f.advance(2000);
  assert.equal(s.select(stopwatch.id).elapsedMs, 4100);
  const reminder = await s.execute('r', { action: 'remind', title: 'Tea', seconds: 1 });
  await s.execute('cancel', { action: 'cancel', id: reminder.id });
  f.advance(2000);
  await s.tick();
  assert.equal(f.delivered.length, 0);
  s.close();
});
test('missed reminders survive process restart, rejected delivery and shutdown during delivery', async () => {
  let attempts = 0;
  const f = fixture({
      deliver: async () => {
        if (++attempts === 1) throw new Error('unavailable');
      },
    }),
    s = f.service;
  await s.execute('r', { action: 'remind', title: 'Tea', seconds: 1 });
  s.close();
  f.advance(3000);
  const restarted = f.service;
  await restarted.tick();
  await restarted.tick();
  assert.equal(attempts, 1);
  f.advance(1000);
  await restarted.tick();
  await restarted.tick();
  assert.equal(attempts, 2);
  await restarted.execute('snooze', { action: 'snooze', seconds: 1 });
  restarted.deliver = async () => restarted.close();
  f.advance(2000);
  await restarted.tick();
});
test('legacy receipt shapes remain usable and a full journal does not block cancelling a timer', async () => {
  const f = fixture();
  const db = new DatabaseSync(f.file);
  const legacyArgs = { action: 'timer', seconds: 60 };
  const fingerprint = createHash('sha256').update(JSON.stringify(legacyArgs)).digest('hex');
  db.exec(`
    CREATE TABLE time_calls(id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, result TEXT NOT NULL);
    CREATE TABLE time_outbox(id TEXT PRIMARY KEY, object_id TEXT NOT NULL, due REAL NOT NULL, state TEXT NOT NULL);
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<9999)
      INSERT INTO time_calls SELECT 'legacy-' || i, 'fixture', '{}' FROM n;
  `);
  db.prepare('INSERT INTO time_calls VALUES(?,?,?)').run('legacy-call', fingerprint, '{"ok":true}');
  db.close();

  let reopened = f.service;
  try {
    assert.deepEqual(await reopened.execute('legacy-call', legacyArgs), { ok: true });
    const timer = await reopened.execute('newer', legacyArgs);
    assert.equal(
      (await reopened.execute('cancel-newer', { action: 'cancel', id: timer.id })).object.state,
      'cancelled',
    );
    // Both previous positional inserts remain valid after opening the new runtime.
    reopened.db
      .prepare('INSERT INTO time_calls VALUES(?,?,?)')
      .run('rollback-call', fingerprint, '{}');
    reopened.db
      .prepare('INSERT INTO time_outbox VALUES(?,?,?,?)')
      .run('rollback-notice', timer.id, 0, 'notified');
    reopened.close();
    reopened = f.service;
    assert.deepEqual(await reopened.execute('rollback-call', legacyArgs), {});
    f.advance(confirmedReceiptRetentionMs + 1);
    await reopened.execute('new-timer', legacyArgs);
    assert.equal(reopened.db.prepare('SELECT count(*) AS n FROM time_calls').get().n, 1);
    assert.equal(reopened.snapshot().find((clock) => clock.id === timer.id).state, 'cancelled');
  } finally {
    reopened.close();
  }
});

test('a failed reminder is backed off across restarts without blocking a later timer', async () => {
  const receipts = [];
  const f = fixture({
    deliver: async (item) => {
      receipts.push(item.title);
      if (item.title === 'first') throw new Error('Temporary notification failure');
    },
  });
  let service = f.service;
  try {
    await service.execute('first', { action: 'remind', title: 'first', seconds: 1 });
    await service.execute('second', { action: 'timer', title: 'second', seconds: 2 });
    f.advance(3000);
    await service.tick();
    assert.deepEqual(receipts, ['first', 'second']);
    service.close();
    service = f.service;
    await service.tick();
    assert.deepEqual(receipts, ['first', 'second']);
    f.advance(1000);
    await service.tick();
    assert.deepEqual(receipts, ['first', 'second', 'first']);
  } finally {
    service.close();
  }
});

test('a timer wakes at the nearest deadline and resumes delivery after suspension', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture(),
    service = f.service;
  try {
    service.start();
    assert.equal(service.timer, null);
    await service.execute('far', { action: 'timer', title: 'far', seconds: 20 });
    await service.execute('near', { action: 'timer', title: 'near', seconds: 2 });
    f.advance(2000);
    t.mock.timers.tick(2000);
    await new Promise(setImmediate);
    assert.deepEqual(
      f.delivered.map(({ title }) => title),
      ['near'],
    );
    service.suspend();
    f.advance(18_000);
    t.mock.timers.tick(18_000);
    assert.deepEqual(
      f.delivered.map(({ title }) => title),
      ['near'],
    );
    service.start();
    t.mock.timers.tick(25);
    await new Promise(setImmediate);
    assert.deepEqual(
      f.delivered.map(({ title }) => title),
      ['near', 'far'],
    );
  } finally {
    service.close();
  }
});
test('absolute reminders reject nonexistent and ambiguous local times without guessing DST', () => {
  assert.throws(() => reminderInstant('2026-03-29T02:30', 'Europe/Berlin'), /ambiguous/);
  assert.throws(() => reminderInstant('2026-10-25T02:30', 'Europe/Berlin'), /ambiguous/);
  assert.equal(
    reminderInstant('2026-10-25T02:30+02:00', 'Europe/Berlin'),
    Date.parse('2026-10-25T00:30Z'),
  );
});

test('explicit chat requests create real timers and reminders with durable receipts', async () => {
  const { service } = fixture();
  try {
    const exam = standaloneTimeRequest('Remind me to prepare to my english exams in 2 minutes');
    assert.deepEqual(exam, {
      action: 'remind',
      title: 'prepare to my english exams',
      seconds: 120,
    });
    const saved = await service.execute('exam-chat', exam);
    const repeated = await service.execute('exam-chat', exam);
    assert.equal(saved.id, repeated.id);
    assert.equal(saved.object.kind, 'reminder');
    assert.equal(saved.object.remainingMs, 120000);
    const water = await service.execute(
      'water-chat',
      standaloneTimeRequest('Set the reminder in 2 minutes to drink some water'),
    );
    assert.equal(water.object.title, 'drink some water');
    assert.equal(water.object.remainingMs, 120000);
    const stopwatch = await service.execute('time-chat', standaloneTimeRequest('Засеки время'));
    assert.equal(stopwatch.object.kind, 'stopwatch');
    assert.equal(stopwatch.object.state, 'running');
    const timer = await service.execute('timer-chat', standaloneTimeRequest('Start a 2m timer'));
    assert.equal(timer.object.remainingMs, 120000);
    const cancel = standaloneTimeRequest('Отмени мой таймер');
    const command = resolveTimeRequest(cancel, service.snapshot());
    assert.deepEqual(command, { action: 'cancel', id: timer.id });
    await service.execute('cancel-chat', command);
    assert.equal(resolveTimeRequest(cancel, service.snapshot()), null);
    assert.equal(service.snapshot().find((row) => row.id === saved.id).state, 'running');
    await service.execute('first-timer', standaloneTimeRequest('Set timer for 10s'));
    await service.execute('second-timer', standaloneTimeRequest('Поставь таймер на 5 минут'));
    assert.equal(resolveTimeRequest(cancel, service.snapshot()), null);
  } finally {
    service.close();
  }
});

test('standalone timer parsing handles natural numeric units and does not invent an incomplete request', () => {
  assert.deepEqual(standaloneTimeRequest('Johnny, can you please start a five-minute timer?'), {
    action: 'timer',
    seconds: 300,
  });
  assert.deepEqual(standaloneTimeRequest('Напомни мне через 2,5 минуты проверить чай.'), {
    action: 'remind',
    title: 'проверить чай',
    seconds: 150,
  });
  assert.deepEqual(standaloneTimeRequest('Remind me to call Alex at 2027-01-15T10:00+02:00'), {
    action: 'remind',
    title: 'call Alex',
    at: '2027-01-15T10:00+02:00',
  });
  assert.deepEqual(
    standaloneTimeRequest('Remind me to check the oven and start a timer in 5 minutes'),
    {
      action: 'remind',
      title: 'check the oven and start a timer',
      seconds: 300,
    },
  );
  for (const text of [
    'How do I start a timer for 2 minutes?',
    'Can you explain how to start a timer?',
    'What is the timer for?',
    'Save reminder',
    'Start a timer for 2 minutes, then open my mail',
    'Remind me to check the oven in 5 minutes, then start a timer',
    'Remind me to check the oven in 5 minutes and start a timer in 10 minutes',
    'Напомни мне проверить духовку через 5 минут и включи таймер через 10 минут',
    'Напомни мне про экзамен завтра утром',
  ])
    assert.equal(standaloneTimeRequest(text), null, text);
});

test('the offline composer and host share clock reads without treating a follow-up as a command', () => {
  for (const [phrase, read] of [
    ['Сколько осталось времени по таймеру?', 'remaining'],
    ['How much time is left on the timer?', 'remaining'],
    ['Покажи список активных таймеров', 'list'],
    ['Capri, show me the list of active timers.', 'list'],
    ['Сколько времени прошло?', 'elapsed'],
  ]) {
    assert.deepEqual(explicitTimeRequest(phrase), { read }, phrase);
    assert.equal(clockReadRequest(phrase), read);
    assert.equal(standaloneTimeRequest(phrase), null);
  }
  for (const phrase of ['And now?', 'А сейчас?']) {
    assert.equal(clockReadRequest(phrase), 'follow');
    assert.equal(explicitTimeRequest(phrase), null);
  }
  for (const text of ['How are you?', 'List timers then restart', 'What is a timer?', '', null])
    assert.equal(explicitTimeRequest(text), null);
  assert.deepEqual(explicitTimeRequest('Поставь таймер на 5 минут'), {
    command: { action: 'timer', seconds: 300 },
  });
});

test('timer chat reads the local clock in Russian and English and sets a colloquial reminder', async () => {
  const f = fixture();
  const service = new TimeService(f.opts);
  try {
    let language = 'ru';
    const chat = new TimeConversation({ service: () => service, language: () => language });
    const remaining = 'Сколько осталось времени по таймеру?';
    assert.equal(chat.read(remaining), 'Нет активных таймеров.');
    const timer = await service.execute('example', { action: 'timer', seconds: 300 });
    assert.equal(chat.read(remaining), 'Осталось времени: 00:05:00.');
    f.advance(1000);
    assert.equal(chat.read('А сейчас?'), 'Осталось времени: 00:04:59.');
    assert.match(
      chat.read('Покажи список активных таймеров'),
      /Активные таймеры:\n- .+ · 00:04:59/u,
    );
    language = 'en';
    assert.equal(chat.read('How much time is left on the timer?'), 'Time remaining: 00:04:59.');
    await service.execute('pause-example', { action: 'pause', id: timer.id });
    assert.match(chat.read('Show me the list of active timers'), /00:04:59 · Paused/u);
    assert.equal(chat.read('What kinds of timers are used in electronics?'), null);
    const request = standaloneTimeRequest('Поставь напоминалку через 2 минуты: тест');
    assert.deepEqual(request, { action: 'remind', seconds: 120, title: 'тест' });
    const reminder = await service.execute('example-reminder', request);
    assert.equal(reminder.object?.title ?? reminder.title, 'тест');
    assert.doesNotMatch(chat.read('List active timers'), /тест/u);
  } finally {
    service.close();
  }
});

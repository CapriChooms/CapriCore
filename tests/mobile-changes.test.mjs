// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { phoneSnapshots, progressSince } from '../apps/desktop/main/mobile/changes.mjs';
import { desktopSync } from '../apps/desktop/main/mobile/sync.mjs';

const hash = (str) => createHash('sha256').update(str).digest('hex');
const bytes = (data) => Buffer.byteLength(JSON.stringify(data));
const row = (id, answer = 'reply') => ({ id, question: 'request', answer, at: 1 });

test('Phone delta preserves replacements, deletions and order, recovers lost reads and discards old grants', () => {
  let capabilities = ['history', 'memory'];
  let rows = [row('A'), row('B'), row('C')];
  let facts = { items: [{ id: 'one', text: 'first' }] };
  let turn = 0;
  let character = 'Capri';
  const read = phoneSnapshots({
    snapshot: () => ({
      capabilities,
      character,
      cursor: hash(String(++turn)),
      ...(capabilities.includes('history') && {
        history: { value: rows, revision: hash(JSON.stringify(rows)) },
      }),
      ...(capabilities.includes('memory') && {
        memory: { value: facts, revision: hash(JSON.stringify(facts)) },
      }),
    }),
  });
  const first = read('');
  assert.deepEqual(first.history.value, rows);
  assert.deepEqual(first.memory.value, facts);
  rows = [row('C'), row('B', 'edited'), row('D'), row('A')];
  const next = read(first.cursor);
  assert.deepEqual(next.history.value, [2, row('B', 'edited'), row('D'), 0]);
  assert.equal(next.history.base, first.cursor);
  assert.equal(next.memory.base, first.cursor);
  assert.equal(next.memory.value, undefined);
  rows = [row('D')];
  facts = { items: [] };
  const last = read(next.cursor);
  assert.deepEqual(last.history.value, [2]);
  assert.deepEqual(last.memory.value.items, []);
  const missed = read(next.cursor);
  assert.deepEqual(missed.history.value, rows);
  assert.equal(missed.history.base, undefined);
  character = 'Second';
  const changed = read(missed.cursor);
  assert.deepEqual(changed.history.value, rows);
  capabilities = ['chat'];
  const revoked = read(changed.cursor);
  assert.equal(revoked.history, undefined);
  assert.equal(revoked.memory, undefined);
  capabilities = ['history', 'memory'];
  const restored = read(revoked.cursor);
  assert.deepEqual(restored.history.value, rows);
  assert.deepEqual(restored.memory.value, facts);
  rows = [row('D'), row('D')];
  const duplicate = read(restored.cursor);
  assert.deepEqual(duplicate.history.value, rows);
  rows = [row('D')];
  assert.deepEqual(read(duplicate.cursor).history.value, rows);
});

test('Busy conversations use a compact projection while legacy clients retain their original format', () => {
  const history = [];
  let allowed = true;
  const append = () => {
    const turnId = randomUUID();
    for (const role of ['user', 'assistant'])
      history.push({
        role,
        text: role === 'user' ? 'Question ' + history.length : 'Пример '.repeat(180),
        turnId,
        status: 'complete',
        source: 'desktop',
        mobileText: true,
        createdAt: new Date().toISOString(),
      });
  };
  for (let i = 0; i < 99; i++) append();
  const sync = desktopSync({
    grants: ['settings', 'history'],
    name: 'Capri',
    allowed: () => allowed,
    history: () => history,
    preferences: { snapshot: () => ({ teleportTravelMs: 650 }) },
    status: () => ({ version: '1.5.0-experimental.2' }),
  });
  const read = phoneSnapshots(sync);
  const initial = read('');
  assert.equal(initial.settings, undefined);
  assert.equal(initial.hostStatus.version, '1.5.0E2');
  assert.equal(initial.history.value.length, 99);
  assert.deepEqual(read(initial.cursor), { cursor: initial.cursor });
  append();
  const update = read(initial.cursor);
  const legacy = sync.snapshot('');
  assert.equal(legacy.settings.value.teleportTravelMs, 650);
  assert.equal(legacy.history.value.length, 100);
  assert.deepEqual(
    update.history.value.map((entry) =>
      Number.isInteger(entry) ? initial.history.value[entry] : entry,
    ),
    legacy.history.value,
  );
  assert.ok(bytes(update) < bytes(legacy) / 30);
  append();
  const shifted = read(update.cursor);
  assert.equal(shifted.history.value[0], 1);
  assert.equal(shifted.history.value.length, 100);
  allowed = false;
  assert.throws(() => read(shifted.cursor));
});

test('Continuation is accepted only for an identical prefix, including UTF-16 and rewritten replies', () => {
  const text = 'Привет 🌙';
  const progress = { id: 'id', status: 'running', partial: text + ' test' };
  const previous = { prefix: hash(text), offset: text.length };
  assert.deepEqual(progressSince(progress, previous), {
    id: 'id',
    status: 'running',
    offset: text.length,
    suffix: ' test',
  });
  assert.equal(progressSince({ ...progress, partial: text }, previous).suffix, '');
  for (const partial of ['replacement', 'Привет', 'Привет 🌞 test', '']) {
    const other = { ...progress, partial };
    assert.deepEqual(progressSince(other, previous), other);
  }
  for (const status of ['done', 'failed', 'canceled']) {
    const end = { id: 'id', status };
    assert.deepEqual(progressSince(end, previous), end);
  }
});

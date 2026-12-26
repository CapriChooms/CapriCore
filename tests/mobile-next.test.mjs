// SPDX-License-Identifier: GPL-3.0-only
import { CapriCore } from '../packages/core/src/index.mjs';
import { timerSkill, timerClient } from '../packages/skills/src/timers/index.mjs';
import { TimeService } from '../packages/runtime/src/time/service.mjs';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { apiSettings, scopedDialogueProvider } from '../apps/desktop/inference-api.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { mobileJobs } from '../apps/desktop/main/mobile/jobs.mjs';
import {
  mobileActions,
  MobileActionDeclined,
  MobileReminderTimeError,
} from '../apps/desktop/main/mobile/actions.mjs';
import { portableIdentity } from '../apps/desktop/main/mobile/identity.mjs';
import { mobileSchema, fieldPatch } from '../apps/desktop/main/mobile/preferences.mjs';
import {
  COMPANION_DEFAULTS,
  validateCompanionSettings,
} from '../apps/desktop/companion-settings.mjs';

test('Only visible model deltas reach mobile and incomplete streams never commit', async (t) => {
  let finish = true;
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    assert.equal(JSON.parse(body).stream, true);
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
    const event = (delta, reason = null) =>
      'data: ' + JSON.stringify({ choices: [{ delta, finish_reason: reason }] }) + '\r\n\r\n';
    res.write(event({ reasoning_content: 'hidden' }));
    const b = Buffer.from(event({ content: 'Привет' }));
    const pos = b.indexOf(Buffer.from('П')) + 1;
    res.write(b.subarray(0, pos));
    await tick();
    res.write(b.subarray(pos));
    if (finish) res.write(event({ content: '!' }, 'stop'));
    res.end('data: [DONE]\n\n');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const partial = [];
  const fn = scopedDialogueProvider({
    api: { config: apiSettings() },
    allowed: () => true,
    progress: (text) => partial.push(text),
    local: { url: 'http://127.0.0.1:' + server.address().port, model: 'test', contextTokens: 8192 },
    prepareLocal: async () => {},
  });
  const messages = [
    { role: 'system', content: 'test' },
    { role: 'user', content: 'hi' },
  ];
  assert.equal(await fn(messages), 'Привет!');
  assert.deepEqual(partial, ['Привет', 'Привет!']);
  finish = false;
  await assert.rejects(fn(messages));
});
test('Portable host uses a new signed leaf with a single IP SAN', () => {
  const first = portableIdentity('10.0.2.2'),
    other = portableIdentity('10.0.2.2');
  assert.notEqual(first.certificate.fingerprint256, other.certificate.fingerprint256);
  assert.equal(first.certificate.checkIP('10.0.2.3'), undefined);
  assert.ok(first.certificate.verify(first.certificate.publicKey));
  assert.throws(() => portableIdentity('invalid'));
});
test('Receipts survive a dropped request, reject changed replay, expire and cancel on revoke', async () => {
  const life = new AbortController();
  let calls = 0,
    now = 1,
    stopped = false;
  const jobs = mobileJobs({
    lifetime: life.signal,
    now: () => now,
    execute: async ({ text, signal }) => {
      calls++;
      if (text === 'wait')
        await new Promise((r) =>
          signal.addEventListener(
            'abort',
            () => {
              stopped = true;
              r();
            },
            { once: true },
          ),
        );
      return 'ok';
    },
  });
  assert.equal(jobs.submit('id', 'go').status, 'running');
  assert.equal(jobs.submit('id', 'other'), null);
  assert.equal(jobs.submit('second', 'go'), null);
  await tick();
  assert.equal(jobs.submit('id', 'go').text, 'ok');
  assert.equal(calls, 1);
  now += 600001;
  assert.equal(jobs.read('id'), null);
  assert.equal(jobs.submit('id', 'go'), null);
  jobs.submit('stop', 'wait');
  await tick();
  jobs.cancel('stop');
  await tick();
  assert.equal(jobs.read('stop').status, 'canceled');
  stopped = false;
  jobs.submit('other', 'wait');
  await tick();
  life.abort();
  await tick();
  assert.ok(stopped);
  assert.equal(jobs.read('other'), null);
});
test('All mobile setting boundaries agree with the real PC validator', () => {
  for (const [field, s] of Object.entries(mobileSchema())) {
    const values = s.flag
      ? [true, false]
      : s.color
        ? ['#000000', '#ffffff']
        : (s.choices ?? [s.min, s.max]);
    for (const value of values) {
      const patch = fieldPatch({ field, value });
      assert.equal(validateCompanionSettings({ ...COMPANION_DEFAULTS, ...patch })[field], value);
    }
    assert.equal(fieldPatch({ field, reset: true })[field], COMPANION_DEFAULTS[field]);
    assert.throws(() => fieldPatch({ field, value: null }));
    assert.throws(() => fieldPatch({ field, reset: true, value: true }));
  }
});
test('Phone confirmation reaches the real timer skill, SQLite deduplicates and forbids remote cancellation', async (t) => {
  const temp = mkdtempDisposableSync(path.join(tmpdir(), 'capri-phone-time-'));
  const core = new CapriCore();
  t.after(async () => {
    await core.close();
    temp.remove();
  });
  core.register(timerSkill, {
    formatElapsed: (v) => v,
    formatClock: (v) => v,
    createTimeService: (changed) =>
      new TimeService({ file: path.join(temp.path, 'time.sqlite'), changed }),
  });
  const timers = timerClient(core);
  timers.start();
  const service = mobileActions({
    enabled: () => true,
    current: () => true,
    dialog: { showMessageBox: async () => ({ response: 1 }) },
    clock: (id, args, signal) => timers.execute(id, args, { source: 'mobile', signal }),
  });
  const request = {
    id: 'timer-1',
    action: 'timer',
    seconds: 120,
    signal: new AbortController().signal,
  };
  assert.ok((await service.run(request)).ok);
  assert.ok((await service.run(request)).ok);
  assert.equal(timers.snapshot().length, 1);
  assert.ok((await service.run({ ...request, id: 'timer-2', action: 'remind', title: 'Tea' })).ok);
  await assert.rejects(async () =>
    timers.execute(
      'mobile-3',
      { action: 'cancel', id: timers.snapshot()[0].id },
      { source: 'mobile' },
    ),
  );
  assert.equal(timers.snapshot().length, 2);
});
test('A dated reminder keeps its deadline across PC approval and cannot silently move to another time', async () => {
  const origin = Date.parse('2026-12-15T17:00:00Z');
  let now = origin,
    promptMs = 7_000,
    promptCount = 0,
    authorized = true;
  const calls = [];
  const service = mobileActions({
    enabled: () => true,
    current: () => true,
    now: () => now,
    dialog: {
      showMessageBox: async ({ detail }) => {
        assert.match(detail, /\(PC time\)\nTea$/);
        promptCount++;
        now += promptMs;
        return { response: Number(authorized) };
      },
    },
    clock: async (id, args) => {
      calls.push({ id, ...args });
      return { ok: true };
    },
  });
  const remind = (extra) =>
    service.run({
      id: 'due',
      action: 'remind',
      seconds: 20,
      atMillis: origin + 20_000,
      title: 'Tea',
      signal: new AbortController().signal,
      ...extra,
    });
  assert.ok((await remind({})).ok);
  assert.deepEqual(calls, [{ id: 'mobile-due', action: 'remind', seconds: 13, title: 'Tea' }]);
  for (const atMillis of [null, 'soon', NaN, 1.1, [], false])
    await assert.rejects(remind({ atMillis }));
  for (const atMillis of [origin, origin + 3600_000, now + 86400_001])
    await assert.rejects(remind({ atMillis }), MobileReminderTimeError);
  await assert.rejects(remind({ action: 'timer', title: undefined }));
  assert.equal(promptCount, 1);
  authorized = false;
  await assert.rejects(remind({}), MobileActionDeclined);
  authorized = true;
  promptMs = 6_000;
  await assert.rejects(remind({}), MobileReminderTimeError);
  assert.equal(calls.length, 1);
});
test('Remote actions require a permission, explicit local approval, valid arguments and a current session', async () => {
  let approved = false,
    current = true,
    count = 0,
    allowed = true;
  const execute = async () => {
    count++;
    return { ok: true };
  };
  const service = mobileActions({
    enabled: () => allowed,
    windows: true,
    current: () => current,
    dialog: {
      showMessageBox: async () => ({ response: approved ? 1 : 0 }),
    },
    clock: execute,
    launch: execute,
    capture: async () => Buffer.from([1, 2]),
  });
  const run = (action, extra = {}) =>
    service.run({ id: 'id', action, signal: new AbortController().signal, ...extra });
  await assert.rejects(run('timer', { seconds: 30 }), MobileActionDeclined);
  approved = true;
  for (const bad of ['shell', 'run', '__proto__', 'timer', 'remind'])
    await assert.rejects(run(bad));
  await assert.rejects(run('timer', { seconds: 0 }));
  await assert.rejects(run('notepad', { title: 'file' }));
  assert.equal(count, 0);
  assert.ok((await run('timer', { seconds: 10 })).ok);
  assert.ok((await run('remind', { seconds: 10, title: 'test' })).ok);
  assert.ok((await run('calculator')).ok);
  assert.equal((await run('screen')).jpeg, 'AQI=');
  allowed = false;
  await assert.rejects(run('screen'));
  current = false;
  allowed = true;
  await assert.rejects(run('notepad'));
  assert.equal(count, 3);
});

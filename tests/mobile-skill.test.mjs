// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { request } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { randomUUID } from 'node:crypto';
import { CapriCore } from '../packages/core/src/index.mjs';
import { mobileSkill } from '../packages/skills/src/mobile.mjs';
import { SkillSettings } from '../apps/desktop/main/skill-settings.mjs';
import { settingsSection, SKILL_BY_SECTION } from '../apps/desktop/renderer/settings-registry.mjs';
import { listenMobile } from '../apps/desktop/main/mobile/host.mjs';
import {
  MobileActionDeclined,
  MobileReminderTimeError,
} from '../apps/desktop/main/mobile/actions.mjs';
import { portableIdentity } from '../apps/desktop/main/mobile/identity.mjs';

const skillId = 'capri.mobile';
const options = { network: 'relay', grants: ['voice'] };
const idle = { active: false, opening: false, paired: false, grants: [] };

function setup(t, open) {
  const parent = resolve('.runtime/skill-settings-tests');
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, 'mobile-'));
  const file = join(dir, 'skills.json');
  const settings = new SkillSettings(file);
  const core = new CapriCore({ operationSignal: (request) => settings.operationSignal(request) });
  t.after(async () => {
    await core.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const calls = [],
    events = [];
  let cleared = 0;
  core.register(mobileSkill, {
    open(session) {
      calls.push(session);
      return open(session);
    },
    clearGuests: () => cleared++,
  });
  core.subscribe({ skillId }, ({ data }) => events.push(data));
  return {
    settings,
    core,
    calls,
    events,
    file,
    cleared: () => cleared,
    enable: (enabled = true) => settings.set({ id: skillId, enabled }),
    call: (command, input, source = 'settings') =>
      core.call({ skillId, command, input }, { source }),
  };
}

test('phone is an opt-in, cross-platform skill with an independent settings section', (t) => {
  const { core, calls, call, file, enable, settings } = setup(t, () =>
    assert.fail('unexpected pairing'),
  );
  assert.equal(core.describeSkills()[0].active, false);
  assert.equal(SKILL_BY_SECTION[settingsSection('mobile')].id, skillId);
  assert.equal(core.describeSkills()[0].ui.sectionId, 'mobile');
  assert.equal(settings.enabled(skillId), false);
  assert.throws(() => call('start', options), { code: 'skill_disabled' });
  assert.deepEqual(call('snapshot'), idle);
  assert.deepEqual(call('stop', undefined, 'host'), idle);
  enable();
  for (const platform of ['darwin', 'linux', 'win32']) {
    const saved = new SkillSettings(file, { platform });
    assert.equal(saved.enabled(skillId), true);
    assert.equal(saved.enabled('capri.telegram'), false);
  }
  for (const source of ['chat', 'companion', 'tool', 'telegram', 'guest', 'mobile']) {
    for (const cmd of ['start', 'stop', 'snapshot']) {
      assert.throws(() => call(cmd, cmd === 'start' ? options : undefined, source), {
        code: 'skill_access_denied',
      });
    }
  }
  for (const input of [
    undefined,
    {},
    null,
    { ...options, network: 'other' },
    { ...options, network: 'lan' },
    { ...options, network: 'mesh' },
    { ...options, grants: ['files'] },
    { ...options, grants: ['voice', 'voice'] },
    { ...options, grants: Array(1) },
    { ...options, ip: '10.0.0.1' },
  ]) {
    assert.throws(() => call('start', input), { code: 'invalid_skill_input' });
  }
  assert.equal(calls.length, 0);
});

test('one session, isolated grants, sanitized status and exact revocation on reset or shutdown', async (t) => {
  let closed = 0;
  const { core, settings, enable, call, calls, cleared, events } = setup(t, ({ onClose }) => ({
    invitation: 'private',
    paired: true,
    close() {
      closed++;
      onClose();
    },
  }));
  enable();
  const grants = ['voice'];
  const first = await call('start', { network: 'relay', grants });
  grants.push('history');
  assert.equal(calls[0].current(), true);
  assert.deepEqual(first, {
    active: true,
    opening: false,
    paired: true,
    network: 'relay',
    grants: ['voice'],
  });
  assert.deepEqual(await call('start', { network: 'relay', grants }), first);
  assert.equal(calls.length, 1);
  assert.doesNotMatch(JSON.stringify(events), /private|invitation|history/);
  settings.replace({});
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(calls[0].current(), false);
  assert.deepEqual(events.at(-1), idle);
  enable();
  assert.deepEqual(call('snapshot'), idle);
  await call('start', { network: 'relay', grants: [] });
  calls[0].onClose();
  assert.equal(calls[1].current(), true);
  call('stop', undefined, 'host');
  call('stop');
  assert.equal(cleared(), 2);
  assert.equal(closed, 2);
  await call('start', options);
  await core.close();
  assert.equal(cleared(), 3);
  assert.equal(closed, 3);
});

test('disable during pairing cannot leak a late listener or cancel the next session', async (t) => {
  const slow = Promise.withResolvers();
  let first = true,
    lateClosed = 0;
  const { calls, enable, call } = setup(t, () => {
    if (first) {
      first = false;
      return slow.promise;
    }
    return { paired: true, close() {} };
  });
  enable();
  const old = call('start', options);
  assert.equal(call('snapshot').opening, true);
  assert.equal((await call('start', options)).opening, true);
  enable(false);
  assert.equal(calls[0].signal.aborted, true);
  enable();
  await call('start', { network: 'relay', grants: [] });
  slow.resolve({
    close() {
      lateClosed++;
      calls[0].onClose();
    },
  });
  await assert.rejects(old, { name: 'AbortError' });
  assert.equal(lateClosed, 1);
  assert.equal(calls[1].current(), true);
  assert.deepEqual(call('snapshot').grants, []);
  calls[1].onClose();
  assert.deepEqual(call('snapshot'), idle);
});

test('a cancelled session and relay failures leave no access or private diagnostics', async (t) => {
  let error;
  const { enable, call } = setup(t, () => {
    if (error) throw Error(error);
  });
  enable();
  assert.deepEqual(await call('start', options), idle);
  for (const reason of ['mobile-route', 'sensitive details']) {
    error = reason;
    assert.deepEqual(await call('start', options), {
      ...idle,
      problem: reason === 'mobile-route' ? reason : 'mobile-start',
    });
    assert.deepEqual(call('snapshot'), idle);
  }
});

test('an aborted opening never starts TLS and an old pairing cannot publish new events', async (t) => {
  const ip = '10.1.1.1';
  await assert.rejects(listenMobile({ ip, bind: '127.0.0.1', signal: AbortSignal.abort() }), {
    name: 'AbortError',
  });
  const { core, calls, enable, events, call } = setup(t, () => ({ paired: false, close() {} }));
  enable();
  const controller = new AbortController();
  await core.call(
    { skillId, command: 'start', input: options },
    { source: 'settings', signal: controller.signal },
  );
  controller.abort();
  assert.equal(calls[0].signal.aborted, true);
  await call('start', options);
  const count = events.length;
  calls[0].onChange();
  calls[0].onClose();
  assert.equal(events.length, count);
  assert.equal(call('snapshot').active, true);
});

test(
  'disabling the skill revokes a real paired TLS connection and aborts a pending turn',
  { timeout: 15000 },
  async (t) => {
    const ip = '10.1.1.1';
    const identity = portableIdentity(ip, { server: true }),
      client = portableIdentity(ip);
    const entered = Promise.withResolvers();
    let host;
    const { enable, call } = setup(t, async (session) => {
      host = await listenMobile({
        ip,
        bind: '127.0.0.1',
        identity,
        signal: session.signal,
        onClose: session.onClose,
        confirm: () => true,
        actions: {
          available: () => ['timer', 'remind'],
          run: async ({ seconds, atMillis }) => {
            if (atMillis === 1800000000000) throw new MobileReminderTimeError();
            if (seconds === 10) throw new MobileActionDeclined('Denied');
            throw new Error('Failure after dispatch');
          },
        },
        async chat({ signal }) {
          assert.equal(session.current(), true);
          entered.resolve(signal);
          await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
          return 'stale';
        },
      });
      return host;
    });
    const send = (route, body) =>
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
            ...client.tls,
            checkServerIdentity: (_, cert) => checkServerIdentity(ip, cert),
          },
          (res) => {
            let text = '';
            res.on('data', (chunk) => {
              text += chunk;
            });
            res.on('end', () => resolve(JSON.parse(text)));
          },
        );
        req.on('error', reject);
        req.end(JSON.stringify({ v: 1, ...body }));
      });
    enable();
    await call('start', options);
    assert.equal((await send('pair', { nonce: host.invitation.split('|')[4] })).status, 'paired');
    assert.equal(call('snapshot').paired, true);
    for (const [seconds, reason] of [
      [10, 'action_declined'],
      [11, undefined],
    ]) {
      const result = await send('action', { action: 'timer', id: randomUUID(), seconds });
      assert.equal(result.reason, reason);
      assert.equal(result.ok, undefined);
    }
    const dated = {
      action: 'remind',
      id: randomUUID(),
      seconds: 60,
      title: 'Call',
      atMillis: 1800000000000,
    };
    assert.equal((await send('action', dated)).reason, 'reminder_time');
    assert.equal((await send('action', dated)).reason, undefined);
    const waiting = send('turn', { id: randomUUID(), text: 'test' }).catch(() => null);
    const signal = await entered.promise;
    enable(false);
    assert.equal(signal.aborted, true);
    assert.equal(await waiting, null);
    assert.equal(host.route, 'closed');
    await assert.rejects(send('hello', {}));
    assert.deepEqual(call('snapshot'), idle);
  },
);

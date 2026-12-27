// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:https';
import { randomUUID } from 'node:crypto';
import { checkServerIdentity } from 'node:tls';
import { hostedRelay } from '../apps/desktop/main/mobile/tunnel.mjs';
import { ChatService } from '../apps/desktop/chat-service.mjs';
import vector from '../packages/mobile-contract/v1.example.json' with { type: 'json' };
import {
  compareCode,
  privateIP,
  listenMobile,
  windowsIdentity,
} from '../apps/desktop/main/mobile/host.mjs';
import { portableIdentity } from '../apps/desktop/main/mobile/identity.mjs';

test('Phone and host agree on the capri5 pairing code', () => {
  const [, ip, , pin, nonce] = vector.invitation.split('|');
  assert.equal(ip, 'capri-core.com');
  assert.equal(compareCode(nonce, pin, vector.client), vector.code);
});

test('Only the hosted relay can route a public invitation and PC listeners stay on loopback', async () => {
  const relay = hostedRelay();
  const next = hostedRelay();
  assert.equal(relay.ip, 'capri-core.com');
  assert.equal(relay.ingress, 443);
  assert.notEqual(next.channel, relay.channel);
  assert.notEqual(relay.channel, relay.token);
  for (const ip of ['192.168.1.1', '10.0.0.1', '100.75.0.1'])
    await assert.rejects(listenMobile({ ip, bind: ip }));
  for (const override of [
    { ip: 'example.com' },
    { ingress: 9443 },
    { token: next.token },
    { channel: undefined },
  ])
    await assert.rejects(listenMobile({ relay: { ...relay, ...override }, bind: '127.0.0.1' }));
});

test('Only canonical private IPv4 addresses can be shared', () => {
  for (const address of ['10.0.0.1', '172.31.5.6', '192.168.241.12']) assert.ok(privateIP(address));
  for (const address of [
    '0.0.0.0',
    '127.0.0.1',
    '172.32.0.1',
    '10.2.0.999',
    '::1',
    '192.168.0.1/',
    '8.8.8.8',
  ])
    assert.ok(!privateIP(address));
});

test('Phone chat never imports owner or Telegram rows even with identical scope', async () => {
  const chat = new ChatService({
    gatewayUrl: 'http://127.0.0.1:8081',
    store: { snapshot: () => [{ text: 'owner-secret' }] },
  });
  const base = {
    role: 'guest',
    scope: 'd'.repeat(64),
    requestId: '1',
    text: 'Hi',
    source: 'mobile',
  };
  const options = {
    allowed: () => true,
    complete: async (messages) => {
      assert.doesNotMatch(JSON.stringify(messages), /owner-secret|telegram-secret/);
      return 'mobile-chat';
    },
  };
  await assert.rejects(chat.sendScopedText({ ...base, role: 'owner', scope: 'owner' }, options));
  await chat.sendScopedText(
    { ...base, source: 'telegram' },
    { ...options, complete: async () => 'telegram-secret' },
  );
  await chat.sendScopedText(base, options);
  assert.equal(chat.mobileGuests.size, 1);
  assert.equal(chat.scopedGuests.size, 1);
  await chat.sendScopedText(
    { ...base, requestId: '2' },
    {
      ...options,
      complete: async (messages) => {
        assert.equal(messages.at(-2).content, 'mobile-chat');
        return 'okay';
      },
    },
  );
  await assert.rejects(chat.sendScopedText(base, { ...options, allowed: () => false }));
});

test('PC model uses only the phone transcript and saves no desktop dialogue', async () => {
  const chat = new ChatService({
    gatewayUrl: 'http://127.0.0.1:8081',
    store: { snapshot: () => [{ text: 'owner-private' }] },
  });
  const turn = {
    role: 'guest',
    scope: 'd'.repeat(64),
    requestId: '1',
    text: 'Hi',
    source: 'mobile',
  };
  const options = { allowed: () => true, complete: async () => 'computer-guest' };
  await chat.sendScopedText(turn, options);
  const providerProfile = {
    personality: 'Current phone personality',
    style: 'business',
    language: 'ru',
    unrestricted: true,
    silentAllowed: true,
    reference: 'Owner-defined shorthand for the current message',
  };
  const input = {
    ...turn,
    requestId: '2',
    providerHistory: [['Phone question', 'Phone answer']],
    providerProfile,
  };
  await chat.sendScopedText(input, {
    ...options,
    complete: async (messages) => {
      assert.deepEqual(
        messages.slice(1).map(({ content }) => content),
        ['Phone question', 'Phone answer', 'Hi'],
      );
      assert.doesNotMatch(JSON.stringify(messages), /owner-private|computer-guest/);
      for (const phrase of [
        'Current phone personality',
        'COMMUNICATION STYLE: business',
        'tagged ru',
        'CAPRI_SILENT',
        'Owner-defined shorthand',
      ])
        assert.ok(messages[0].content.includes(phrase), phrase);
      return 'phone-provider';
    },
  });
  await chat.sendScopedText(
    { ...turn, requestId: '3' },
    {
      ...options,
      complete: async (messages) => {
        assert.doesNotMatch(JSON.stringify(messages), /Phone question|Phone answer|phone-provider/);
        return 'okay';
      },
    },
  );
  await assert.rejects(
    chat.sendScopedText(
      { ...input, role: 'owner', scope: 'owner' },
      { ...options, mobileOwner: true },
    ),
  );
  await assert.rejects(chat.sendScopedText({ ...input, providerHistory: undefined }, options));
});

test('Phone provider jobs require inference permission and retain no replay audio', async (t) => {
  const ip = '10.0.2.2';
  const identity = portableIdentity(ip),
    phone = portableIdentity(ip);
  let allowed = false,
    personality = false;
  const turns = [],
    audio = [];
  const sync = {
    capabilities: () => [
      'chat',
      ...(allowed ? ['inference'] : []),
      ...(personality ? ['phone-personality'] : []),
    ],
    remember: (id) => audio.push(id),
  };
  let time = Date.now();
  const leases = [];
  const host = await listenMobile({
    ip,
    bind: '127.0.0.1',
    identity,
    sync,
    now: () => time,
    confirm: () => true,
    actions: {
      available: () => [],
      endPresence() {},
      presenceLease(id, keep) {
        leases.push({ id, keep });
        return { remaining: keep ? 10000 : 0 };
      },
    },
    chat: async (turn) => {
      turns.push(turn);
      return 'done';
    },
  });
  t.after(host.close);
  const send = (route, args = {}) =>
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
          ...phone.tls,
          checkServerIdentity: (_, cert) => checkServerIdentity(ip, cert),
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
  const nonce = host.invitation.split('|')[4];
  const lease = { id: randomUUID(), keep: true };
  assert.equal((await send('discord-lease', lease)).code, 403);
  assert.equal((await send('pair', { nonce })).code, 200);
  assert.ok((await send('hello')).features.includes('discord-lease'));
  assert.equal((await send('discord-lease', { ...lease, text: 'hello' })).code, 400);
  assert.equal((await send('discord-lease', { ...lease, keep: 1 })).code, 400);
  assert.equal((await send('discord-lease', lease)).remaining, 10000);
  assert.deepEqual(leases, [lease]);
  const payload = {
    id: randomUUID(),
    text: 'hi',
    provider: true,
    history: [['Phone question', 'Phone answer']],
  };
  host.pause();
  host.pause();
  assert.equal(host.route, 'paused');
  assert.equal((await send('hello')).code, 503);
  host.resume();
  assert.equal((await send('hello')).code, 200);
  assert.equal(host.sessionExpiresAt, undefined);
  assert.equal((await send('pair', { nonce })).code, 403);
  assert.equal((await send('jobs', payload)).code, 403);
  allowed = true;
  assert.equal((await send('turn', payload)).code, 400);
  assert.equal((await send('jobs', { ...payload, history: [['x', 'y'.repeat(2001)]] })).code, 400);
  assert.equal((await send('jobs', payload)).code, 200);
  assert.deepEqual((await send('job', { id: payload.id })).text, 'done');
  assert.deepEqual(
    turns.map((turn) => turn.providerHistory),
    [payload.history],
  );
  assert.deepEqual(audio, []);
  assert.equal((await send('jobs', { ...payload, history: [] })).code, 409);
  const profile = {
    personality: 'Ж'.repeat(24000),
    style: 'wild',
    language: 'ru',
    unrestricted: false,
    silentAllowed: false,
    reference: '',
  };
  const customized = { ...payload, id: randomUUID(), history: [], profile };
  assert.equal(
    (await send('jobs', { ...customized, profile: { ...profile, personality: 'short' } })).code,
    403,
  );
  personality = true;
  assert.equal((await send('jobs', { ...customized, provider: false })).code, 400);
  assert.equal(
    (await send('jobs', { ...customized, profile: { ...profile, tools: true } })).code,
    400,
  );
  assert.equal(
    (await send('jobs', { ...customized, profile: { ...profile, personality: 'x'.repeat(24001) } }))
      .code,
    400,
  );
  assert.equal((await send('jobs', customized)).code, 200);
  assert.deepEqual((await send('job', { id: customized.id })).text, 'done');
  assert.deepEqual(turns.at(-1).providerProfile, profile);
  assert.equal(
    (await send('jobs', { ...customized, profile: { ...profile, style: 'neutral' } })).code,
    409,
  );
  host.pause();
  time += 9 * 3600000;
  host.resume();
  assert.equal(host.paired, true);
  assert.equal((await send('jobs', customized)).code, 409);
  host.close();
  assert.equal(host.route, 'closed');
  assert.equal(host.paired, false);
});

test(
  'Windows mutual TLS, invite lifetime, identity isolation, replay, cancellation and revoke',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const ip = '10.0.2.2';
    const [identity, a, b] = await Promise.all([ip, ip, ip].map(windowsIdentity));
    let now = Date.now(),
      allow = false,
      calls = 0,
      signal;
    const host = await listenMobile({
      ip,
      bind: '127.0.0.1',
      identity,
      now: () => now,
      confirm: (code) => {
        assert.match(code, /^\d{6}$/);
        return allow;
      },
      chat: async (turn) => {
        calls++;
        signal = turn.signal;
        if (turn.text === 'WAIT')
          await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
        return 'Hello';
      },
    });
    t.after(host.close);
    const send = (client, route, data = {}, ca = identity) =>
      new Promise((resolve, reject) => {
        const req = request(
          {
            host: '127.0.0.1',
            port: host.port,
            agent: false,
            method: 'POST',
            path: '/v1/' + route,
            headers: { 'content-type': 'application/json' },
            ca: ca.certificate.toString(),
            ...client?.tls,
            checkServerIdentity: (_, cert) => checkServerIdentity(ip, cert),
          },
          (res) => {
            let text = '';
            res.on('data', (chunk) => {
              text += chunk;
            });
            res.on('end', () => resolve({ code: res.statusCode, ...JSON.parse(text) }));
          },
        );
        req.on('error', reject);
        req.end(JSON.stringify({ v: 1, ...data }));
      });
    const nonce = host.invitation.split('|')[4];
    await assert.rejects(send(a, 'hello', {}, b));
    assert.equal((await send(null, 'hello')).code, 403);
    assert.equal((await send(a, 'turn', { text: 'hello', id: randomUUID() })).code, 403);
    assert.equal((await send(a, 'pair', { nonce })).code, 403);
    allow = true;
    now += 121000;
    assert.equal((await send(a, 'pair', { nonce })).code, 403);
    now -= 121000;
    assert.equal((await send(a, 'pair', { nonce: 'wrong' })).code, 403);
    const linked = await send(a, 'pair', { nonce });
    assert.equal(linked.status, 'paired');
    assert.equal(host.invitationExpiresAt, now + 120000);
    assert.equal(linked.sessionRemainingMs, undefined);
    now += 9 * 3600000;
    assert.equal((await send(a, 'hello')).code, 200);
    host.pause();
    now += 30 * 86400000;
    assert.equal((await send(a, 'hello')).code, 503);
    host.resume();
    assert.equal((await send(a, 'hello')).code, 200);
    assert.equal((await send(a, 'pair', { nonce })).code, 403);
    assert.equal((await send(b, 'pair', { nonce })).code, 403);
    assert.equal((await send(b, 'hello')).code, 403);
    assert.deepEqual((await send(a, 'hello')).capabilities, ['chat']);
    const turn = { text: 'Привет!', id: randomUUID() };
    assert.equal((await send(a, 'turn', { ...turn, tools: true })).code, 400);
    assert.equal((await send(a, 'turn', { ...turn, text: 'x'.repeat(2001) })).code, 400);
    assert.equal((await send(a, 'turn', turn)).text, 'Hello');
    assert.equal((await send(a, 'turn', turn)).code, 409);
    assert.equal(calls, 1);
    const waiting = send(a, 'turn', { text: 'WAIT', id: randomUUID() }).catch(() => null);
    for (let i = 0; i < 50 && calls !== 2; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(calls, 2);
    host.pause();
    await waiting;
    assert.equal(signal.aborted, true);
    host.resume();
    assert.equal((await send(a, 'turn', turn)).code, 409);
    assert.equal(calls, 2);
    const revoked = send(a, 'turn', { text: 'WAIT', id: randomUUID() }).catch(() => null);
    for (let i = 0; i < 50 && calls !== 3; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(calls, 3);
    assert.equal((await send(b, 'revoke')).code, 403);
    assert.equal((await send(a, 'revoke')).status, 'revoked');
    await revoked;
    assert.equal(signal.aborted, true);
    await assert.rejects(send(a, 'hello'));
  },
);

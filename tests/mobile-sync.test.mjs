// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  awaitVoiceWorker,
  desktopSync,
  grantsFor,
  mobileSpeech,
} from '../apps/desktop/main/mobile/sync.mjs';
import { ChatService } from '../apps/desktop/chat-service.mjs';
import { TranscriptStore } from '../apps/desktop/storage.mjs';
import {
  COMPANION_DEFAULTS,
  validateCompanionSettings,
} from '../apps/desktop/companion-settings.mjs';
import { listOwnerFacts, saveOwnerFact } from '../apps/desktop/owner-notes.mjs';

test('mobile synthesis waits for an occupied worker and stops waiting when access is revoked', async () => {
  let attempts = 0;
  const ready = await awaitVoiceWorker(
    async () => new Response(null, { status: ++attempts === 1 ? 409 : 200 }),
    new AbortController().signal,
  );
  assert.equal(ready.status, 200);
  assert.equal(attempts, 2);
  const disconnected = new AbortController();
  await assert.rejects(
    awaitVoiceWorker(async () => {
      disconnected.abort();
      return new Response(null, { status: 409 });
    }, disconnected.signal),
    { name: 'AbortError' },
  );
});

function fixture(t, grants, cachedSpeech, status) {
  const temp = mkdtempDisposableSync(path.join(tmpdir(), 'capri-sync-'));
  t.after(() => temp.remove());
  const store = new TranscriptStore(path.join(temp.path, 'journal.json'));
  let open = true,
    enabled = true;
  const preferences = {
    value: { ...COMPANION_DEFAULTS },
    snapshot() {
      return { ...this.value };
    },
    set(next) {
      return (this.value = validateCompanionSettings(next));
    },
  };
  let changed = 0;
  const sync = desktopSync({
    grants: grantsFor(grants),
    allowed: () => open,
    name: 'Capri',
    cachedSpeech,
    status,
    history: () => store.snapshot(),
    workspace: temp.path,
    preferences,
    memoryEnabled: () => enabled,
    canSpeak: () => true,
    settingsChanged() {
      changed++;
    },
    memoryChanged() {
      changed++;
    },
    async *synthesize(text) {
      yield Buffer.from(text);
    },
  });
  return {
    sync,
    store,
    preferences,
    directory: temp.path,
    disable() {
      enabled = false;
    },
    revoke() {
      open = false;
    },
    writes: () => changed,
  };
}
function pair(id, source, extras = {}) {
  return ['user', 'assistant'].map((role, i) => ({
    id: randomUUID(),
    turnId: id,
    role,
    source,
    createdAt: new Date().toISOString(),
    text: id + '-' + role,
    status: 'complete',
    ...(i ? extras : {}),
  }));
}

test('paired permissions stay distinct from services that can run now', (t) => {
  const { sync, disable } = fixture(t, ['memory', 'clockAlerts']);
  assert.deepEqual(sync.sessionGrants, ['memory', 'clockAlerts']);
  assert.deepEqual(sync.capabilities(), ['chat', 'sync', 'memory']);
  disable();
  assert.deepEqual(sync.sessionGrants, ['memory', 'clockAlerts']);
  assert.deepEqual(sync.capabilities(), ['chat', 'sync']);
  assert.throws(() => sync.sessionGrants.push('history'));
  const phone = sync.snapshot('', { phone: true });
  assert.equal(phone.memory, undefined);
  assert.equal(phone.history, undefined);
});

test('No implicit PC grants, no settings secrets or writes after revoke', (t) => {
  for (const bad of [null, {}, ['files'], ['memory', 'memory'], ['voice', true]])
    assert.throws(() => grantsFor(bad));
  const { sync, revoke } = fixture(t, []);
  assert.deepEqual(sync.capabilities(), ['chat', 'sync']);
  assert.deepEqual(Object.keys(sync.snapshot('')).sort(), ['capabilities', 'character', 'cursor']);
  for (const section of ['settings', 'memory'])
    assert.throws(() => sync.patch({ section, change: {} }));
  revoke();
  assert.throws(() => sync.snapshot(''));
});

test('Desktop status discloses only allowlisted metadata under the corresponding grant', (t) => {
  let hosted = {
    version: 'v1.5.0-experimental.2',
    model: 'qwen:9b',
    modelSource: 'local',
    modelState: 'ready',
    conversationLanguage: 'ru',
    speaker: 'system',
    baseUrl: 'https://private.example/',
    secret: 'secret',
    telegramPhase: 'connected',
    discordPhase: 'private application id',
  };
  const view = () => hosted;
  assert.equal(fixture(t, [], undefined, view).sync.snapshot('').hostStatus, undefined);
  const model = fixture(t, ['inference'], undefined, view).sync.snapshot('');
  assert.deepEqual(model.hostStatus, {
    model: 'qwen:9b',
    modelSource: 'local',
    modelState: 'ready',
  });
  const { sync } = fixture(t, ['settings'], undefined, view);
  const previous = sync.snapshot('');
  assert.equal(previous.hostStatus.version, '1.5.0E2');
  hosted = { ...hosted, version: 'v1.5.0' };
  const stable = sync.snapshot(previous.cursor);
  assert.equal(stable.hostStatus.version, '1.5.0');
  assert.notEqual(stable.cursor, previous.cursor);
  assert.equal(previous.hostStatus.conversationLanguage, 'ru');
  assert.equal(previous.hostStatus.secret, undefined);
  assert.equal(previous.hostStatus.baseUrl, undefined);
  assert.equal(previous.hostStatus.telegramPhase, 'connected');
  assert.equal(previous.hostStatus.discordPhase, undefined);
  hosted = { ...hosted, modelState: 'busy', discordPhase: 'waiting' };
  const updated = sync.snapshot(previous.cursor);
  assert.equal(updated.hostStatus.modelState, 'busy');
  assert.equal(updated.hostStatus.discordPhase, 'waiting');
});

test('Plain shared turns synchronize both ways, other channels and private records stay out', async (t) => {
  const { store, sync } = fixture(t, ['history']);
  await store.putMany([
    ...pair('phone-safe', 'desktop', { mobileText: true }),
    ...pair('foreign', 'telegram', { sharedOwnerText: true }),
    ...pair('task', undefined, { computerTask: { status: 'done' } }),
    ...pair('restricted', 'desktop', { mobileText: false }),
    ...pair('legacy', undefined),
    ...pair('stream', 'desktop', { status: 'streaming' }),
  ]);
  const first = sync.snapshot('');
  assert.deepEqual(
    first.history.value.map((v) => v.id),
    ['phone-safe', 'legacy'],
  );
  assert.deepEqual(sync.snapshot(first.cursor), { cursor: first.cursor });
  const chat = new ChatService({ store, gatewayUrl: 'http://127.0.0.1:8081' });
  const events = [];
  const id = randomUUID();
  await chat.sendScopedText(
    { role: 'owner', scope: 'owner', requestId: id, text: 'Hello', source: 'mobile' },
    {
      allowed: () => true,
      mobileOwner: true,
      emit: (event) => events.push(event.type),
      complete: async (messages) => {
        assert.match(JSON.stringify(messages), /phone-safe/);
        assert.doesNotMatch(
          JSON.stringify(messages),
          /foreign-user|legacy-user|restricted-user|stream-user/,
        );
        return 'Hello again';
      },
    },
  );
  assert.deepEqual(events, ['turn.started', 'turn.delta', 'turn.completed']);
  assert.equal(sync.snapshot(first.cursor).history.value.at(-1).answer, 'Hello again');
  assert.equal(new TranscriptStore(store.file).snapshot().at(-1).source, 'mobile');
  await store.clear();
  assert.deepEqual(sync.snapshot(first.cursor).history.value, []);
});

for (const direct of [true, false])
  test(
    'Phone follow-ups on PC respect context reset via ' + (direct ? 'direct model' : 'gateway'),
    async (t) => {
      const { store, sync } = fixture(t, ['history']);
      const requests = [];
      const answer = (body) => {
        requests.push(body);
        return new Response(
          'data: {"choices":[{"delta":{"content":"PC_ANSWER"}}]}\n\ndata: [DONE]\n\n',
          { headers: { 'content-type': 'text/event-stream' } },
        );
      };
      const chat = new ChatService({
        store,
        gatewayUrl: 'http://127.0.0.1:8081',
        agentId: 'capri',
        sessionKey: 'qa',
        token: () => 'qa',
        persona: () => 'QA',
        interfaceState: () => ({ modelToolsAvailable: false }),
        requestRouter: { classify: async () => ({ mode: 'fast', reason: 'simple-dialogue' }) },
        ...(direct
          ? { directLocalDialogue: answer, fetchImpl: () => assert.fail('Expected direct route') }
          : {
              externalInference: true,
              fetchImpl: async (_url, options) => answer(JSON.parse(options.body)),
            }),
      });
      await chat.sendScopedText(
        {
          role: 'owner',
          scope: 'owner',
          source: 'mobile',
          text: 'PHONE_MARKER',
          requestId: randomUUID(),
        },
        { allowed: () => true, mobileOwner: true, complete: async () => 'Mobile reply' },
      );
      const send = () => chat.send({ id: randomUUID(), text: 'What did I just say?' }, () => {});
      await send();
      assert.match(JSON.stringify(requests[0]), /PHONE_MARKER/);
      assert.doesNotMatch(requests[0].messages[0].content, /PHONE_MARKER/);
      assert.equal(sync.snapshot('').history.value.at(-1).answer, 'PC_ANSWER');
      await store.excludeContext();
      await send();
      assert.doesNotMatch(JSON.stringify(requests[1]), /PHONE_MARKER/);
    },
  );

test('Memory uses the desktop fact store, rejects stale edits and respects skill disable', (t) => {
  const f = fixture(t, ['memory']);
  const patch = (base, change) => f.sync.patch({ section: 'memory', base, change });
  const a = f.sync.snapshot('').memory;
  const b = patch(a.revision, { op: 'add', text: 'I like tea' });
  const id = listOwnerFacts(f.directory).items[0].id;
  assert.equal(patch(a.revision, { op: 'remove', id }).conflict, true);
  const c = patch(b.revision, { op: 'edit', id, text: 'I like coffee' });
  const note = f.sync.snapshot('').memory.value.items[0];
  assert.equal(note.text, 'I like coffee');
  assert.throws(() => patch(c.revision, { op: 'edit', id: note.id, text: null }));
  assert.throws(() => patch(c.revision, { op: 'add', text: 'x\ny' }));
  patch(c.revision, { op: 'remove', id: note.id });
  assert.deepEqual(listOwnerFacts(f.directory).items, []);
  saveOwnerFact(f.directory, 'From desktop');
  assert.equal(f.sync.snapshot('').memory.value.items[0].text, 'From desktop');
  f.disable();
  assert.equal(f.sync.snapshot('').memory, undefined);
  assert.throws(() => patch(c.revision, { op: 'add', text: 'one' }));
  assert.equal(f.writes(), 3);
});

test('Settings patch is narrow, validated, conflict-safe and independent of memory', (t) => {
  const { sync, preferences, writes, revoke } = fixture(t, ['settings']);
  const shared = sync.snapshot('').settings;
  assert.deepEqual(Object.keys(shared.value), Object.keys(shared.schema));
  assert.ok(Object.keys(shared.value).length >= 50);
  assert.equal(shared.value.microphoneOnStart, undefined);
  const patch = (field, value) =>
    sync.patch({ section: 'settings', base: shared.revision, change: { field, value } });
  for (const key of ['microphoneOnStart', 'unrestrictedConversation', 'constructor', '__proto__'])
    assert.throws(() => patch(key, true));
  assert.throws(() => patch('teleportTravelMs', 253));
  assert.throws(() => patch('teleportColor', 'red'));
  assert.throws(() => patch('teleportSound', 'unknown'));
  assert.throws(() => patch('holidayLights', 1));
  assert.ok(patch('teleportTravelMs', 850).applied);
  assert.equal(preferences.value.teleportTravelMs, 850);
  assert.equal(patch('holidayLights', false).conflict, true);
  assert.equal(writes(), 1);
  revoke();
  assert.throws(() => patch('holidayLights', false));
});

test('Mobile teleport color and sound round trip with the settings grant', (t) => {
  const { sync, preferences } = fixture(t, ['settings']);
  function patch(change) {
    const base = sync.snapshot('').settings.revision;
    return sync.patch({ section: 'settings', base, change });
  }
  assert.ok(patch({ field: 'teleportColor', value: '#6633cc' }).applied);
  assert.ok(patch({ field: 'teleportSound', value: 'thunder' }).applied);
  const shared = sync.snapshot('').settings;
  assert.equal(shared.value.teleportColor, '#6633cc');
  assert.equal(shared.value.teleportSound, 'thunder');
  assert.ok(patch({ field: 'avatarDragTetherColor', value: '#d52f59' }).applied);
  assert.ok(patch({ field: 'avatarDragTetherGlowColor', value: '#2274aa' }).applied);
  assert.equal(sync.snapshot('').settings.value.avatarDragTetherGlowColor, '#2274aa');
  assert.throws(() => patch({ field: 'avatarDragTetherColor', value: 'blue' }));
  assert.ok(patch({ field: 'teleportSound', reset: true }).applied);
  assert.equal(preferences.value.teleportSound, COMPANION_DEFAULTS.teleportSound);
});

test('PC voice is bound to completed IDs and current grants, never arbitrary client text', async (t) => {
  const signal = new AbortController().signal;
  const none = fixture(t, []);
  none.sync.remember('one', 'text');
  await assert.rejects(Array.fromAsync(none.sync.audio('one', signal)));
  const f = fixture(t, ['voice']);
  for (let i = 0; i < 5; i++) f.sync.remember(String(i), 'audio' + i);
  await assert.rejects(Array.fromAsync(f.sync.audio('0', signal)));
  assert.equal((await Array.fromAsync(f.sync.audio('4', signal)))[0].toString(), 'audio4');
  const g = fixture(t, ['history', 'voice']);
  await g.store.putMany(pair('desktop-replay', 'desktop'));
  assert.equal(
    (await Array.fromAsync(g.sync.audio('desktop-replay', signal)))[0].toString(),
    'desktop-replay-assistant',
  );
  await g.store.clear();
  await assert.rejects(Array.fromAsync(g.sync.audio('desktop-replay', signal)));
});

test('Desktop speech changes the cursor when ready and is never synthesized again on a cache miss', async (t) => {
  const cache = new Map();
  const { store, sync } = fixture(t, ['history', 'voice'], (id) => cache.get(id));
  const rows = pair('on-pc', 'desktop', { mobileText: true });
  await store.putMany(rows);
  const before = sync.snapshot('');
  const packet = { sampleRate: 24000, pcm: new Uint8Array(new Float32Array([0, 1]).buffer) };
  cache.set(rows[1].id, [packet, packet]);
  const after = sync.snapshot(before.cursor);
  assert.equal(after.spoken, 'on-pc');
  const signal = new AbortController().signal;
  const stream = sync.audio('on-pc', signal, true);
  assert.deepEqual([...(await stream.next()).value], [0, 0, 255, 127]);
  cache.clear();
  await assert.rejects(stream.next());
  await assert.rejects(Array.fromAsync(sync.audio('on-pc', signal, true)));
  const mobile = pair('on-phone', 'mobile', { mobileText: true });
  await store.putMany(mobile);
  cache.set(mobile[1].id, [packet]);
  assert.equal(sync.snapshot('').spoken, undefined);
  await assert.rejects(Array.fromAsync(sync.audio('on-phone', signal, true)));
});

test('Speech packets are PCM16LE at 24 kHz with cancellation and validation', async () => {
  const controller = new AbortController();
  const run = (rate, nums = [-2, 0, 1]) =>
    Array.fromAsync(
      mobileSpeech(
        'First sentence. Second one.',
        'en',
        async () =>
          new Response(new Float32Array(nums), {
            headers: { 'content-type': 'application/octet-stream', 'x-sample-rate': rate },
          }),
        controller.signal,
      ),
    );
  const packets = await run('24000');
  assert.equal(packets.length, 2);
  assert.deepEqual([...packets[0]], [1, 128, 0, 0, 255, 127]);
  await assert.rejects(run('16000'));
  await assert.rejects(run('24000', [NaN]));
  controller.abort();
  await assert.rejects(run('24000'));
});

for (const source of ['mobile', 'telegram']) {
  test('a desktop follow-up cannot carry ' + source + ' history to another channel', async (t) => {
    const { store, sync } = fixture(t, ['history']);
    const desktop = [];
    let session = 'active';
    const chat = new ChatService({
      store,
      gatewayUrl: 'http://127.0.0.1:8081',
      agentId: 'capri',
      sessionKey: 'qa',
      token: () => 'qa',
      ownerDialogueSession: () => session,
      persona: () => 'QA',
      interfaceState: () => ({ modelToolsAvailable: false }),
      requestRouter: { classify: async () => ({ mode: 'fast', reason: 'simple-dialogue' }) },
      directLocalDialogue: async (body) => {
        desktop.push(JSON.stringify(body));
        return new Response(
          'data: {"choices":[{"delta":{"content":"DESKTOP_PRIVATE"}}]}\n\ndata: [DONE]\n\n',
          { headers: { 'content-type': 'text/event-stream' } },
        );
      },
    });
    const send = (channel, complete) =>
      chat.sendScopedText(
        {
          role: 'owner',
          scope: 'owner',
          source: channel,
          text: 'My message',
          requestId: randomUUID(),
        },
        { allowed: () => true, mobileOwner: channel === 'mobile', complete },
      );
    await send(source, async () => 'ONE_CHANNEL_ONLY');
    const followup = () => chat.send({ id: randomUUID(), text: 'What did I just say?' }, () => {});
    await followup();
    assert.match(desktop[0], /ONE_CHANNEL_ONLY/);
    if (source === 'telegram') {
      session = null;
      await followup();
      assert.doesNotMatch(
        JSON.stringify(sync.snapshot('').history.value),
        /DESKTOP_PRIVATE|ONE_CHANNEL_ONLY/,
      );
    }
    await send(source === 'mobile' ? 'telegram' : 'mobile', async (messages) => {
      assert.doesNotMatch(JSON.stringify(messages), /DESKTOP_PRIVATE|ONE_CHANNEL_ONLY/);
      return 'OK';
    });
  });
}

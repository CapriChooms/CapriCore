// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import {
  CharacterManager,
  restoreAvailableCharacter,
} from '../apps/desktop/main/character-manager.mjs';
import { characterArchiveFetch } from '../apps/desktop/main/character-download.mjs';
import { CharacterPreferences } from '../apps/desktop/main/character-preferences.mjs';
import { settleCharacterActivity } from '../apps/desktop/main/character-activity.mjs';
import { characterProfile } from '../apps/desktop/main/character-profile.mjs';
import {
  COMPANION_DEFAULTS,
  validateCompanionSettings,
} from '../apps/desktop/companion-settings.mjs';
import {
  DRAG_TETHER_DEFAULTS,
  TELEPORT_EFFECT_DEFAULTS,
  resolveDragTetherStyle,
  resolveTeleportStyle,
} from '../apps/desktop/renderer/teleport-effects.mjs';
import { TranscriptStore } from '../apps/desktop/storage.mjs';
import { characterVoiceBinding } from '../packages/characters/src/voice-binding.mjs';
import { initialize, personaPrompt, runtime } from '../packages/runtime/src/context.mjs';
import { environment } from '../packages/runtime/src/host/environment.mjs';
import {
  johnnyPackPersonality,
  savedCharacterId,
} from '../packages/runtime/src/character-context.mjs';
import { settings } from '../packages/runtime/src/config/settings.mjs';

const target = (characterId) => ({ characterId, revision: '1.0.0' });

test('each character has separate OpenClaw sessions, memory index and personality files', (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'capri-character-runtime-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const data = path.join(directory, 'data');
  const stateDir = path.join(data, 'openclaw');
  const workspace = path.join(data, 'workspace');
  const select = (id) =>
    runtime({
      stateDir,
      workspace,
      character: { id, data, sessionKey: settings.sessionKey },
    });

  assert.equal(savedCharacterId(data), 'capri');
  const capri = select('capri');
  initialize(capri);
  assert.equal(capri.stateDir, stateDir);
  assert.equal(capri.workspace, workspace);
  assert.equal(capri.sessionKey, settings.sessionKey);
  writeFileSync(path.join(capri.workspace, 'PERSONALITY.md'), 'Capri custom speech.');
  writeFileSync(path.join(capri.workspace, 'memory', 'profile.md'), 'Capri-only memory.');
  mkdirSync(path.join(capri.stateDir, 'memory'), { recursive: true });
  writeFileSync(path.join(capri.stateDir, 'memory', 'capri.sqlite'), 'Legacy index fixture.');

  const active = target('johnny');
  writeFileSync(
    path.join(data, 'characters.json'),
    JSON.stringify({ schemaVersion: 1, initialized: true, active, installed: [active] }),
  );
  assert.equal(savedCharacterId(data), 'johnny');
  const johnny = select(savedCharacterId(data));
  initialize(johnny);
  assert.match(personaPrompt(johnny), /silver cybernetic left arm/);
  assert.equal(johnny.characterName, 'Johnny Silverhand');
  assert.match(personaPrompt(johnny), /You are Johnny Silverhand/);
  assert.doesNotMatch(personaPrompt(johnny), /Capri custom speech/);
  assert.match(johnny.sessionKey, /^agent:capri:[a-z0-9-]{1,100}$/);
  assert.notEqual(johnny.sessionKey, capri.sessionKey);
  assert.notEqual(environment(johnny).OPENCLAW_STATE_DIR, environment(capri).OPENCLAW_STATE_DIR);
  assert.notEqual(environment(johnny).OPENCLAW_HOME, environment(capri).OPENCLAW_HOME);
  assert.equal(johnny.configPath, capri.configPath);
  assert.throws(() => readFileSync(path.join(johnny.stateDir, 'memory', 'capri.sqlite')), {
    code: 'ENOENT',
  });
  assert.throws(() => readFileSync(path.join(johnny.workspace, 'memory', 'profile.md')), {
    code: 'ENOENT',
  });
  const gateway = () => JSON.parse(readFileSync(capri.configPath, 'utf8'));
  assert.equal(gateway().agents.defaults.workspace, johnny.workspace);
  assert.equal(gateway().agents.entries[settings.agentId].workspace, johnny.workspace);
  assert.equal(gateway().agents.entries[settings.agentId].identity.name, 'Johnny Silverhand');
  assert.equal(gateway().plugins.entries['capri-perception'].config.sessionKey, johnny.sessionKey);

  writeFileSync(path.join(johnny.workspace, 'PERSONALITY.md'), 'Johnny custom speech.');
  initialize(capri);
  assert.match(personaPrompt(capri), /Capri custom speech/);
  assert.equal(gateway().agents.entries[settings.agentId].workspace, capri.workspace);
  assert.equal(
    readFileSync(path.join(capri.stateDir, 'memory', 'capri.sqlite'), 'utf8'),
    'Legacy index fixture.',
  );
  assert.equal(
    readFileSync(path.join(capri.workspace, 'memory', 'profile.md'), 'utf8'),
    'Capri-only memory.',
  );
  initialize(johnny);
  assert.match(personaPrompt(johnny), /Johnny custom speech/);

  const updatedPersona = johnnyPackPersonality();
  const personaSource = new URL(
    '../assets/character-sources/johnny/Personality/default.md',
    import.meta.url,
  );
  if (existsSync(personaSource)) {
    const packedPersona = readFileSync(personaSource, 'utf8').trim().replace(/\r\n/g, '\n');
    assert.notEqual(updatedPersona, packedPersona);
    assert.equal(johnnyPackPersonality(packedPersona), updatedPersona);
  }
  assert.equal(johnny.defaultPersonality, updatedPersona);
  const oldFallback =
    "You are Johnny Silverhand, the active companion in CapriCore. Speak in the owner's selected language. Describe your appearance from the current avatar state.";
  const pack = path.join(directory, 'pack');
  mkdirSync(pack);
  const activeJohnny = { ...target('johnny'), root: pack, manifest: { personality: 'default.md' } };
  const desktopDefault = () =>
    characterProfile(directory, stateDir, activeJohnny, settings.sessionKey).defaultPersona;
  writeFileSync(path.join(pack, 'default.md'), oldFallback);
  assert.equal(desktopDefault(), updatedPersona);
  writeFileSync(path.join(pack, 'default.md'), 'Johnny from a custom pack.');
  assert.equal(desktopDefault(), 'Johnny from a custom pack.');
  mkdirSync(johnny.workspace, { recursive: true });
  const personaFile = path.join(johnny.workspace, 'PERSONALITY.md');
  writeFileSync(personaFile, oldFallback);
  initialize(johnny);
  assert.equal(readFileSync(personaFile, 'utf8'), updatedPersona);
  writeFileSync(personaFile, oldFallback + '\nMy own stage voice.');
  initialize(johnny);
  assert.match(personaPrompt(johnny), /My own stage voice/);
});

test('upgrading a previously shared character database preserves it outside the active stores', (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'capri-character-upgrade-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const data = path.join(folder, 'data');
  const stateDir = path.join(data, 'openclaw');
  const workspace = path.join(data, 'workspace');
  const oldDb = path.join(stateDir, 'agents', settings.agentId, 'agent', 'openclaw-agent.sqlite');
  const select = (id) =>
    runtime({
      stateDir,
      workspace,
      character: { id, data, sessionKey: settings.sessionKey },
    });
  mkdirSync(path.dirname(oldDb), { recursive: true });
  writeFileSync(oldDb, 'Prior shared state.');
  const lucy = select('lucy');
  mkdirSync(lucy.workspace, { recursive: true });
  writeFileSync(path.join(lucy.workspace, 'PERSONALITY.md'), 'Lucy user settings.');
  mkdirSync(workspace, { recursive: true });
  writeFileSync(path.join(workspace, 'USER.md'), 'Capri saved facts.');
  const capri = select('capri');
  assert.equal(capri.stateDir, path.join(data, 'characters/capri/openclaw'));
  assert.equal(capri.workspace, workspace);
  assert.equal(existsSync(path.join(stateDir, 'character-scope')), false);

  initialize(capri);
  assert.equal(readFileSync(oldDb, 'utf8'), 'Prior shared state.');
  assert.equal(readFileSync(path.join(workspace, 'USER.md'), 'utf8'), 'Capri saved facts.');
  rmSync(lucy.workspace, { recursive: true });
  assert.equal(select('capri').stateDir, capri.stateDir);
});

function fixture() {
  const entries = ['capri', 'test-avatar'].map((id) => ({
    id,
    availableRevision: '1.0.0',
    name: id,
    accessTier: 'free',
    demo: id === 'test-avatar',
    installed: [],
    artifact: { bytes: 500 },
    voices:
      id === 'capri'
        ? [
            {
              id: 'capri-en-v1',
              name: 'English',
              revision: '1.0.0',
              bytes: 200,
              unpackedBytes: 300,
            },
          ]
        : [],
  }));
  let active = null;
  let initialized = false;
  const calls = [];
  let pending;
  return {
    calls,
    blockDownload(promise) {
      pending = promise;
    },
    store: {
      snapshot: () => ({ initialized, active, characters: entries }),
      resolve: (value) =>
        entries
          .find((entry) => entry.id === value.characterId)
          .installed.find((entry) => entry.revision === value.revision) && value,
      prepare: (value) => ({ ...value, bytes: 500, unpackedBytes: 600, requiredFreeBytes: 1500 }),
      async install(value, { acceptDownload, signal, onProgress }) {
        calls.push(['install', value.characterId, value.voiceId, acceptDownload]);
        onProgress({ phase: 'downloading', received: 102, total: 500 });
        await pending;
        signal.throwIfAborted();
        const item = entries.find((entry) => entry.id === value.characterId);
        if (value.voiceId) item.voices[0].installed = true;
        else item.installed.push({ revision: value.revision, bytes: 600 });
      },
      async activate(value) {
        active = value;
        initialized = true;
      },
      async deactivate() {
        active = null;
        initialized = true;
      },
      async remove(value) {
        calls.push(['remove', value.characterId]);
        const item = entries.find((entry) => entry.id === value.characterId);
        if (value.voiceId) item.voices[0].installed = false;
        else item.installed = [];
      },
    },
  };
}

test('an old selection outside the catalog falls back to local Johnny or Capri', async () => {
  const { store } = fixture();
  const { characters } = store.snapshot();
  characters.splice(1);
  const old = target('lucy');
  await store.activate(old);
  const johnny = { id: 'johnny', availableRevision: '1.0.3', installed: [] };
  characters.push(johnny);
  const next = { characterId: johnny.id, revision: johnny.availableRevision };
  const manager = new CharacterManager({ store });
  assert.deepEqual(
    manager.snapshot().entries.map(({ id }) => id),
    ['capri', 'johnny'],
  );
  await assert.rejects(manager.request({ action: 'activate', ...old }), /Unknown character/);

  store.install = async (value, options) => {
    assert.deepEqual(value, next);
    assert.equal(options.archive, 'johnny.tar.gz');
    johnny.installed.push({ revision: next.revision });
  };
  await restoreAvailableCharacter(store, { archive: 'johnny.tar.gz' });
  assert.deepEqual(store.snapshot().active, next);

  johnny.installed.length = 0;
  const capri = target('capri');
  characters[0].installed.push({ revision: capri.revision });
  await store.activate(old);
  await restoreAvailableCharacter(store);
  assert.deepEqual(store.snapshot().active, capri);

  characters[0].installed.length = 0;
  await store.activate(old);
  await restoreAvailableCharacter(store);
  assert.equal(store.snapshot().active, null);
});

test('character selection requires an explicit choice on both new and previously skipped profiles', async () => {
  const { store, calls } = fixture();
  const manager = new CharacterManager({ store });
  assert.equal(manager.snapshot().firstRun, true);
  assert.equal(manager.snapshot().entries[1].placeholder, true);
  assert.equal(
    (await manager.request({ action: 'plan', characterId: 'test-avatar' })).downloadBytes,
    500,
  );
  await assert.rejects(
    manager.request({ action: 'install', characterId: 'test-avatar' }),
    /Confirm/,
  );
  await assert.rejects(
    manager.request({ action: 'install', characterId: '../test-avatar', confirmed: true }),
    /Invalid/,
  );
  await assert.rejects(
    manager.request({ action: 'activate', characterId: 'test-avatar' }),
    /Install/,
  );
  assert.deepEqual(calls, []);
  await assert.rejects(manager.request({ action: 'skip' }), /Invalid/);
  await store.deactivate();
  assert.equal(store.snapshot().initialized, true);
  assert.equal(manager.snapshot().firstRun, true);
  assert.equal(manager.snapshot().active, null);
});

test('repairing damaged active artwork reloads the same character', async () => {
  const { store } = fixture();
  const capri = target('capri');
  await store.activate(capri);
  const activations = [];
  const manager = new CharacterManager({
    store,
    afterActivate: async (target) => activations.push(target),
  });
  manager.markDamaged(capri);
  assert.equal(manager.snapshot().entries[0].state, 'damaged');
  await assert.rejects(manager.request({ action: 'repair', ...capri }), /Confirm/);
  const result = await manager.request({ action: 'repair', confirmed: true, ...capri });
  assert.deepEqual(result.active, capri);
  assert.equal(result.entries[0].state, 'installed');
  assert.equal(result.epoch, 1);
  assert.deepEqual(activations, [capri]);
});

test('removal returns to the picker rather than automatically activating an installed paid character', async () => {
  const f = fixture();
  const manager = new CharacterManager({ store: f.store });
  await manager.request({
    action: 'install',
    characterId: 'capri',
    confirmed: true,
    activate: true,
  });
  await manager.request({ action: 'install', characterId: 'test-avatar', confirmed: true });
  f.store.snapshot().characters.find((item) => item.id === 'test-avatar').accessTier = 'paid';
  await manager.request({ action: 'remove', characterId: 'capri', confirmed: true });
  assert.equal(manager.snapshot().active, null);
  assert.equal(manager.snapshot().firstRun, true);
  assert.equal(
    manager.snapshot().entries.find((item) => item.id === 'test-avatar').installed,
    true,
  );
});

test('transfer progress is separate from activation and cancellation keeps the current character', async () => {
  const f = fixture();
  const events = [];
  const manager = new CharacterManager({ store: f.store, notify: (value) => events.push(value) });
  await manager.request({
    action: 'install',
    characterId: 'capri',
    confirmed: true,
    activate: true,
  });
  assert.deepEqual(manager.snapshot().active, target('capri'));
  const pending = Promise.withResolvers();
  f.blockDownload(pending.promise);
  const operation = manager.request({
    action: 'install',
    characterId: 'test-avatar',
    confirmed: true,
    activate: true,
  });
  await assert.rejects(
    manager.request({ action: 'remove', characterId: 'capri', confirmed: true }),
    /Wait/,
  );
  await manager.request({ action: 'cancel' });
  pending.resolve();
  await operation;
  assert.equal(manager.snapshot().operation.phase, 'cancelled');
  assert.equal(manager.snapshot().epoch, 1);
  assert.deepEqual(manager.snapshot().active, target('capri'));
  assert.ok(events.some((event) => event.operation.receivedBytes === 102));
});

test('pausing a package transfer keeps the active character and resumes only the confirmed selection', async () => {
  const f = fixture();
  const manager = new CharacterManager({ store: f.store });
  await manager.request({
    action: 'install',
    characterId: 'capri',
    confirmed: true,
    activate: true,
  });
  const pending = Promise.withResolvers();
  f.blockDownload(pending.promise);
  const install = manager.request({
    action: 'install',
    characterId: 'test-avatar',
    revision: '1.0.0',
    confirmed: true,
    activate: true,
  });
  await manager.request({ action: 'pause' });
  assert.equal(manager.snapshot().operation.stage, 'pausing');
  pending.resolve();
  await install;
  assert.equal(manager.snapshot().operation.phase, 'paused');
  assert.equal(manager.snapshot().operation.receivedBytes, 102);
  assert.deepEqual(manager.snapshot().active, target('capri'));
  await assert.rejects(
    manager.request({ action: 'remove', characterId: 'capri', confirmed: true }),
    /Wait/,
  );

  await manager.request({ action: 'resume', characterId: 'capri' });
  assert.deepEqual(manager.snapshot().active, target('test-avatar'));
  assert.equal(manager.snapshot().operation.phase, 'complete');
  assert.deepEqual(f.calls.slice(-2), [
    ['install', 'test-avatar', undefined, true],
    ['install', 'test-avatar', undefined, true],
  ]);
});

test('switching cancels and drains an unrelated character download before committing', async () => {
  const f = fixture();
  const manager = new CharacterManager({ store: f.store });
  await manager.request({
    action: 'install',
    characterId: 'capri',
    confirmed: true,
    activate: true,
  });
  await manager.request({ action: 'install', characterId: 'test-avatar', confirmed: true });
  const pending = Promise.withResolvers();
  f.blockDownload(pending.promise);
  const transfer = manager.request({
    action: 'voice-install',
    characterId: 'capri',
    voiceId: 'capri-en-v1',
    confirmed: true,
  });
  const change = manager.request({ action: 'activate', characterId: 'test-avatar' });
  assert.equal(manager.snapshot().operation.stage, 'stopping');
  assert.deepEqual(manager.snapshot().active, target('capri'));
  await assert.rejects(manager.request({ action: 'activate', characterId: 'test-avatar' }), /Wait/);
  pending.resolve();
  assert.equal((await transfer).operation.phase, 'cancelled');
  assert.deepEqual((await change).active, target('test-avatar'));
});

test('character activation reports the tasks it cancels and waits for their cleanup and safe writes', async () => {
  let streaming = true;
  let saving = true;
  let stops = 0;
  const release = Promise.withResolvers();
  const progress = [];
  const settling = settleCharacterActivity(
    [
      {
        name: 'Conversation',
        active: () => streaming,
        stop: async () => {
          stops++;
          await release.promise;
          streaming = false;
        },
      },
      { name: 'Private memory', active: () => saving },
    ],
    { intervalMs: 1, onProgress: (detail) => progress.push(detail) },
  );
  assert.deepEqual(progress, ['Conversation · Private memory']);
  await Promise.resolve();
  assert.equal(stops, 1);
  saving = false;
  release.resolve();
  assert.deepEqual(await settling, []);
  assert.equal(progress.at(-1), '');
  assert.equal(stops, 1);
  assert.deepEqual(
    await settleCharacterActivity([{ name: 'Model update', active: () => true }], { timeoutMs: 1 }),
    ['Model update'],
  );
});

test('a failed renderer handoff reactivates the old verified profile before releasing the barrier', async () => {
  const { store } = fixture();
  const order = [];
  const manager = new CharacterManager({
    store,
    beforeActivate: (next) => order.push(['prepare', next.characterId]),
    afterActivate: (current, epoch) => {
      order.push(['activate', current.characterId, epoch]);
      if (current.characterId === 'test-avatar') throw new Error('Renderer did not load.');
    },
    rollbackActivate: (current, epoch) => order.push(['rollback', current.characterId, epoch]),
    finishActivation: () => order.push(['release']),
  });
  await manager.request({
    action: 'install',
    characterId: 'capri',
    confirmed: true,
    activate: true,
  });
  await assert.rejects(
    manager.request({
      action: 'install',
      characterId: 'test-avatar',
      confirmed: true,
      activate: true,
    }),
    /Renderer did not load/,
  );
  assert.deepEqual(manager.snapshot().active, target('capri'));
  assert.deepEqual(order.slice(-4), [
    ['prepare', 'test-avatar'],
    ['activate', 'test-avatar', 2],
    ['rollback', 'capri', 3],
    ['release'],
  ]);
});

test('voice operations are independent and active art is released before its removal', async () => {
  const f = fixture();
  const manager = new CharacterManager({
    store: f.store,
    afterActivate: (next) => f.calls.push(['activate', next?.characterId ?? null]),
    beforeVoiceRemove: () => f.calls.push(['stop-voice']),
  });
  await manager.request({
    action: 'install',
    characterId: 'capri',
    confirmed: true,
    activate: true,
  });
  await manager.request({
    action: 'voice-install',
    characterId: 'capri',
    voiceId: 'capri-en-v1',
    confirmed: true,
  });
  assert.equal(manager.snapshot().entries[0].voices[0].installed, true);
  await manager.request({
    action: 'voice-remove',
    characterId: 'capri',
    voiceId: 'capri-en-v1',
    confirmed: true,
  });
  assert.equal(manager.snapshot().entries[0].installed, true);
  await manager.request({ action: 'install', characterId: 'test-avatar', confirmed: true });
  await manager.request({ action: 'remove', characterId: 'capri', confirmed: true });
  assert.deepEqual(f.calls.slice(-2), [
    ['activate', 'test-avatar'],
    ['remove', 'capri'],
  ]);
  assert.deepEqual(manager.snapshot().active, target('test-avatar'));
});

test('the character profile isolates conversations and appearance while sharing window preferences', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-profiles-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const legacy = path.join(root, 'data/desktop');
  const capri = characterProfile(root, legacy, target('capri'), 'original');
  const otherAvatar = characterProfile(root, legacy, target('johnny'), 'original');
  assert.equal(capri.state, legacy);
  assert.equal(capri.sessionKey, 'original');
  assert.notEqual(otherAvatar.sessionKey, capri.sessionKey);
  assert.equal(otherAvatar.name, 'Johnny Silverhand');
  const record = (profile) =>
    new TranscriptStore(path.join(profile.state, 'transcript.json'), {
      character: { id: profile.characterId, name: profile.name },
    });
  await record(capri).put({
    role: 'assistant',
    id: 'test',
    turnId: 'turn',
    text: 'Capri history',
    createdAt: 'today',
    status: 'complete',
  });
  assert.equal(record(capri).snapshot()[0].characterName, 'Capri');
  assert.deepEqual(record(otherAvatar).snapshot(), []);
  const defaults = {
    avatarColors: { hair: 'red' },
    avatarSizePercent: 100,
    windowLayout: 'vertical',
  };
  const settings = new CharacterPreferences(legacy, defaults, (value) => value, capri);
  settings.set({ ...defaults, avatarSizePercent: 130 });
  settings.use(otherAvatar);
  assert.equal(settings.value.avatarSizePercent, 100);
  settings.set({ ...settings.value, avatarSizePercent: 75, windowLayout: 'horizontal' });
  settings.use(capri);
  assert.equal(settings.value.avatarSizePercent, 130);
  assert.equal(settings.value.windowLayout, 'horizontal');
  settings.use(otherAvatar);
  assert.equal(settings.value.avatarSizePercent, 75);
});

test('existing Johnny profiles pick up the desktop scale without changing their portrait size', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-desktop-size-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const capri = { characterId: 'capri', state: root };
  const johnny = { characterId: 'johnny', state: path.join(root, 'johnny') };
  mkdirSync(johnny.state);
  writeFileSync(
    path.join(johnny.state, 'appearance.json'),
    JSON.stringify({
      schemaVersion: 1,
      settings: { avatarSizePercent: 125 },
    }),
  );
  const settings = new CharacterPreferences(
    root,
    COMPANION_DEFAULTS,
    validateCompanionSettings,
    johnny,
  );
  assert.equal(settings.value.avatarSizePercent, 125);
  assert.equal(settings.value.johnnyDesktopSizePercent, 150);
  settings.set({ ...settings.value, johnnyDesktopSizePercent: 200 });
  settings.use(capri);
  assert.equal(settings.value.avatarSizePercent, 100);
  assert.equal(settings.value.johnnyDesktopSizePercent, 150);
  settings.set({ ...settings.value, avatarSizePercent: 70 });
  settings.use(johnny);
  assert.equal(settings.value.avatarSizePercent, 125);
  assert.equal(settings.value.johnnyDesktopSizePercent, 200);
});

test('teleport cues retain legacy settings and persist separate choices for Capri and Johnny', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-teleport-sounds-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const capri = { characterId: 'capri', state: root };
  const johnny = { characterId: 'johnny', state: path.join(root, 'johnny') };
  mkdirSync(johnny.state);
  writeFileSync(
    path.join(root, 'companion.json'),
    JSON.stringify({
      schemaVersion: 1,
      settings: { teleportSound: 'thunder' },
    }),
  );
  writeFileSync(
    path.join(johnny.state, 'appearance.json'),
    JSON.stringify({
      schemaVersion: 1,
      settings: { avatarSizePercent: 123 },
    }),
  );
  const preferences = (profile) =>
    new CharacterPreferences(root, COMPANION_DEFAULTS, validateCompanionSettings, profile);
  const settings = preferences(johnny);
  assert.equal(settings.value.avatarSizePercent, 123);
  assert.equal(settings.value.teleportSound, 'johnny');
  settings.use(capri);
  assert.equal(settings.value.teleportSound, 'thunder');
  settings.set({ ...settings.value, teleportSound: 'johnny' });
  settings.use(johnny);
  assert.equal(settings.value.teleportSound, 'johnny');
  settings.set({ ...settings.value, teleportSound: 'pulse' });
  assert.equal(preferences(capri).value.teleportSound, 'johnny');
  assert.equal(preferences(johnny).value.teleportSound, 'pulse');
  for (const teleportSound of ['spark', 'thunder', 'pulse', 'johnny', 'off'])
    assert.equal(validateCompanionSettings({ teleportSound }).teleportSound, teleportSound);
  assert.throws(() => validateCompanionSettings({ teleportSound: 'invalid' }));
});

test('teleport effects migrate the shared values once and stay independent across switches and restarts', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-teleport-effects-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const capri = { characterId: 'capri', state: root };
  const johnny = { characterId: 'johnny', state: path.join(root, 'johnny') };
  const preferences = (profile) =>
    new CharacterPreferences(root, COMPANION_DEFAULTS, validateCompanionSettings, profile);
  const manualSettings = {
    teleportStyle: 'sandevistan',
    teleportTravelMs: 900,
    sandevistanCopies: 5,
    teleportGlow: 40,
    teleportReducedFlash: true,
    avatarDragTetherStyle: 'classic',
  };
  writeFileSync(
    path.join(root, 'companion.json'),
    JSON.stringify({
      schemaVersion: 1,
      settings: manualSettings,
    }),
  );
  const effects = (settings) =>
    Object.fromEntries(
      [
        ...Object.keys(TELEPORT_EFFECT_DEFAULTS),
        ...Object.keys(DRAG_TETHER_DEFAULTS),
        'teleportSound',
      ].map((key) => [key, settings[key]]),
    );
  const legacy = effects(validateCompanionSettings(manualSettings));
  const settings = preferences(capri);
  assert.deepEqual(effects(settings.value), legacy);
  const capriEffects = {
    ...legacy,
    teleportStyle: 'lightning',
    teleportTravelMs: 750,
    teleportColor: '#abcdef',
    avatarDragTether: false,
    avatarDragTetherIntensity: 80,
    avatarDragTetherReducedFlash: false,
  };
  settings.set({ ...settings.value, ...capriEffects });
  settings.use(johnny);
  assert.deepEqual(effects(settings.value), { ...legacy, teleportSound: 'johnny' });
  const johnnyEffects = {
    ...legacy,
    teleportStyle: 'digital',
    teleportSound: 'off',
    teleportTravelMs: 400,
    avatarDragTetherStyle: 'realistic',
    avatarDragTetherBloom: 175,
    avatarDragTetherFlyingSpeed: 60,
  };
  settings.set({ ...settings.value, ...johnnyEffects, windowLayout: 'horizontal' });
  settings.use(capri);
  assert.deepEqual(effects(settings.value), capriEffects);
  assert.equal(settings.value.windowLayout, 'horizontal');
  assert.deepEqual(effects(preferences(johnny).value), johnnyEffects);
  settings.set({ ...settings.value, ...TELEPORT_EFFECT_DEFAULTS, ...DRAG_TETHER_DEFAULTS });
  assert.equal(resolveTeleportStyle(preferences(capri).value.teleportStyle), 'lightning');
  assert.equal(resolveDragTetherStyle(preferences(capri).value.avatarDragTetherStyle), 'classic');
  assert.deepEqual(effects(preferences(johnny).value), johnnyEffects);
  assert.equal(resolveTeleportStyle(COMPANION_DEFAULTS.teleportStyle, true), 'digital');
  assert.equal(resolveDragTetherStyle(COMPANION_DEFAULTS.avatarDragTetherStyle, true), 'realistic');
});

test('voice launch binding invalidates reuse across model, locale and device', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-voice-binding-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const input = {
    language: 'en',
    modelId: 'chatterbox-turbo',
    device: 'auto',
    profileDir: 'data/voices/capri/en/exports/capri-en-v1',
  };
  const first = characterVoiceBinding(root, input);
  assert.equal(first.profileDir, input.profileDir);
  assert.equal(first.environment.CAPRI_CHARACTER_EN_VOICE, '');
  assert.match(first.key, /^[a-f0-9]{64}$/u);
  assert.equal(first.key, characterVoiceBinding(root, input).key);
  for (const change of [{ device: 'cpu' }, { language: 'fr' }, { modelId: 'other' }])
    assert.notEqual(first.key, characterVoiceBinding(root, { ...input, ...change }).key);
});

test('Johnny’s standard multilingual worker starts without binding either character reference pack', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'capri-johnny-stock-voice-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const active = target('johnny');
  mkdirSync(path.join(root, 'data'));
  writeFileSync(
    path.join(root, 'data/characters.json'),
    JSON.stringify({
      schemaVersion: 1,
      initialized: true,
      active,
      installed: [{ ...active, directory: 'Johnny', bytes: 1, inventorySha256: 'a'.repeat(64) }],
    }),
  );
  const german = characterVoiceBinding(root, { language: 'de', device: 'cuda:0' });
  assert.equal(german.model.id, 'chatterbox-multilingual-v3');
  assert.equal(german.profile.id, german.model.id);
  assert.deepEqual(german.environment, {
    CAPRI_TTS_CHARACTER: 'johnny',
    CAPRI_JOHNNY_MULTILINGUAL: '1',
    CAPRI_CHARACTER_VOICE_BINDING: german.key,
  });
  const russian = { language: 'ru', device: 'auto' };
  assert.throws(() => characterVoiceBinding(root, russian), /Install the Johnny voice/);
  assert.notEqual(
    characterVoiceBinding(root, { ...russian, modelId: german.model.id }).key,
    german.key,
  );
});

test('private character transfers use the official pinned asset and never send credentials to the CDN', async () => {
  const tag = 'v1.4.2-test';
  const artifact = {
    url: `https://github.com/CapriChooms/Capri/releases/download/${tag}/fixture.tar.gz`,
    file: 'fixture.tar.gz',
    bytes: 42,
    sha256: 'a'.repeat(64),
  };
  const token = 'fixture';
  const cdn = 'https://release-assets.githubusercontent.com/verified-character';
  const requests = [];
  const matching = {
    id: 123,
    name: artifact.file,
    size: artifact.bytes,
    digest: 'sha256:' + artifact.sha256,
    state: 'uploaded',
  };
  const load = characterArchiveFetch({
    catalog: { characters: [{ revisions: [{ artifact }], voices: [] }] },
    credential: async () => token,
    releases: async () => [{ tag_name: tag, prerelease: true, assets: [matching] }],
    fetchImpl: async (url, options) => {
      requests.push({ url: String(url), ...options });
      return new Response(null, { status: 307, headers: { location: cdn } });
    },
  });
  const response = await load(artifact.url, { headers: { range: 'bytes=10-' } });
  await load(response.headers.get('location'), { headers: { range: 'bytes=10-' } });
  assert.match(
    requests[0].url,
    /api\.github\.com\/repos\/CapriChooms\/Capri\/releases\/assets\/123$/,
  );
  assert.equal(requests[0].headers.authorization, 'Bearer ' + token);
  assert.equal(requests[0].headers.range, 'bytes=10-');
  assert.equal(requests[1].headers.authorization, undefined);
  matching.size--;
  await assert.rejects(load(artifact.url, {}), /verified character archive/);
  assert.equal(requests.length, 2);
});

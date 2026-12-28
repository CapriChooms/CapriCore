// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempDisposableSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import {
  LinuxSystemVoice,
  systemVoiceDialect,
  systemVoicePcm,
} from '../apps/desktop/linux-system-voice.mjs';
import {
  linuxSystemVoiceChosen,
  selectedVoiceModel,
  VoiceCatalogService,
} from '../apps/desktop/voice-catalog-service.mjs';
import { VoiceService } from '../apps/desktop/voice-service.mjs';

const inventory = Buffer.from(
  ' 5  fr-be --/M French-Belgium roa/fr-BE\n 5  fr-fr --/M French-France roa/fr\n 5  en-us --/M English gmw/en-US\n 5  nb --/M Norwegian gmq/nb\n',
);

function wave() {
  const bytes = Buffer.alloc(48);
  bytes.write('RIFF');
  bytes.writeUInt32LE(0x7ffff024, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(0x7ffff000, 40);
  bytes.writeInt16LE(24000, 44);
  return bytes;
}

test('selects the requested installed dialect without substituting English', () => {
  assert.equal(systemVoiceDialect(inventory.toString(), 'fr'), 'fr-fr');
  assert.equal(systemVoiceDialect(inventory.toString(), 'no'), 'nb');
  assert.equal(systemVoiceDialect(inventory.toString(), 'de'), null);
  assert.equal(systemVoiceDialect(inventory.toString(), '--stdout'), null);
});

test('converts eSpeak streaming WAVE into bounded mono 24 kHz float audio', () => {
  const pcm = systemVoicePcm(wave());
  assert.equal(pcm.length, 6 * 4);
  assert.ok(pcm.readFloatLE(0) > pcm.readFloatLE(4));
  assert.equal(pcm.readFloatLE(12), 0);
  const invalid = wave();
  invalid.writeUInt16LE(2, 22);
  assert.throws(() => systemVoicePcm(invalid), /invalid audio/);
});

test('sends reply text over stdin and delivers audio through the normal speaker queue', async () => {
  const calls = [];
  const native = new LinuxSystemVoice({
    executable: () => '/fixture/espeak-ng',
    command: async (executable, args, options) => {
      calls.push({ executable, args, input: options.input });
      return options.input === undefined ? inventory : wave();
    },
  });
  const audio = Promise.withResolvers();
  const speaker = new VoiceService({
    url: 'http://127.0.0.1:8101',
    language: 'fr',
    native: (language) => native.forLanguage(language),
    fetchImpl: () => assert.fail('A local system voice should not request a server'),
    emit: (event) => {
      if (event.type === 'voice.audio') audio.resolve(event);
    },
  });
  await speaker.prepareLanguage();
  assert.equal(speaker.ready, true);
  speaker.preview('fr-preview', 'Bonjour, tout va bien.');
  const event = await audio.promise;
  assert.equal(event.sampleRate, 24000);
  assert.ok(event.pcm.length > 0);
  assert.deepEqual(calls, [
    { executable: '/fixture/espeak-ng', args: ['--voices'], input: undefined },
    {
      executable: '/fixture/espeak-ng',
      args: ['--stdin', '--stdout', '-b', '1', '-v', 'fr-fr'],
      input: 'Bonjour, tout va bien.',
    },
  ]);
  await assert.rejects(native.forLanguage('de').prepare(), /this language is unavailable/);
  speaker.close();
});

test('the Linux catalog persists explicit selection and never offers it on Windows', async () => {
  using temporary = mkdtempDisposableSync(path.join(tmpdir(), 'capri-linux-voice-'));
  const root = temporary.path;
  mkdirSync(path.join(root, 'config'));
  copyFileSync(
    new URL('../config/tts-catalog.json', import.meta.url),
    path.join(root, 'config/tts-catalog.json'),
  );
  const systemVoice = new LinuxSystemVoice({
    executable: () => '/fixture/espeak-ng',
    command: async () => inventory,
  });
  const library = new VoiceCatalogService({ root, platform: 'linux', systemVoice });
  const system = library.snapshot().models.find(({ id }) => id === 'linux-system-voice');
  assert.equal(system.installed, true);
  assert.equal(library.snapshot().platform, 'linux');
  assert.equal(selectedVoiceModel(root, 'fr', root, 'linux').backend, 'espeak-ng');
  // eSpeak NG is the only Linux engine, so the panel offers it before anything is chosen.
  assert.equal(library.snapshot().defaults.fr, system.id);
  assert.equal(library.snapshot().defaults.multilingual, system.id);
  const snapshot = await library.select({ language: 'fr', modelId: system.id });
  assert.equal(snapshot.selections.fr, system.id);
  assert.equal(selectedVoiceModel(root, 'fr', root, 'linux').backend, 'espeak-ng');
  const windows = new VoiceCatalogService({ root, platform: 'win32' }).snapshot();
  assert.equal(
    windows.models.some(({ id }) => system.id === id),
    false,
  );
  assert.equal(windows.selections.fr, undefined);
  assert.equal(selectedVoiceModel(root, 'fr', root, 'win32').backend, 'chatterbox-multilingual-v3');
});

test('portable voice catalogs ignore copied Windows character voice runtime receipts', () => {
  using temporary = mkdtempDisposableSync(path.join(tmpdir(), 'capri-portable-voice-'));
  const models = (platform) =>
    new VoiceCatalogService({
      root: temporary.path,
      platform,
      capriProfile: false,
      characterId: 'johnny',
      characterVoiceReady: (_id, _language, modelId) => modelId !== 'chatterbox-multilingual-v3',
    }).snapshot().models;
  assert.equal(models('win32').filter(({ installed }) => installed).length, 2);
  assert.equal(
    models('win32').find(({ voiceIdentity }) => voiceIdentity === 'standard').installed,
    false,
  );
  assert.deepEqual(models('darwin'), []);
  assert.deepEqual(
    models('linux').map(({ backend }) => backend),
    ['espeak-ng'],
  );
});

test('the Linux system voice is chosen until another voice is saved, and only on Linux', () => {
  assert.equal(linuxSystemVoiceChosen(undefined, 'en', 'linux'), true);
  assert.equal(linuxSystemVoiceChosen('linux-system-voice', 'en', 'linux'), true);
  assert.equal(linuxSystemVoiceChosen('chatterbox-turbo', 'en', 'linux'), false);
  assert.equal(linuxSystemVoiceChosen(undefined, 'not-a-language', 'linux'), false);
  assert.equal(linuxSystemVoiceChosen(undefined, 'en', 'win32'), false);
  assert.equal(linuxSystemVoiceChosen('linux-system-voice', 'en', 'darwin'), false);
});

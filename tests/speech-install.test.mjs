// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { processStartedAt } from '../packages/runtime/src/host/processes.mjs';
import { root } from '../packages/runtime/src/host/paths.mjs';
import {
  installSpeechComponents,
  speechComponentSelection,
  speechPackAsset,
  SPEECH_GPU_UNSUPPORTED,
  SPEECH_INSTALL_PLATFORM_UNSUPPORTED,
} from '../packages/installer/src/speech-components.mjs';
import { SpeechInstallService } from '../apps/desktop/speech-install-service.mjs';
import { LanguagePanel } from '../apps/desktop/renderer/language-panel.mjs';
import { LANGUAGE_DEFAULTS } from '../apps/desktop/renderer/language-settings.mjs';
import {
  SPEECH_ROCM_GPU_UNSUPPORTED,
  SPEECH_ROCM_WINDOWS_UNSUPPORTED,
  windowsVoiceBackend,
  windowsVoiceGpuError,
} from '../packages/runtime/src/hardware/voice-gpu.mjs';
import { cacheBundledVoicePack } from '../packages/installer/src/voice-pack.mjs';
import {
  cohereAsrArtifactUrl,
  cohereAsrStorage,
  installCohereAsr,
} from '../packages/installer/src/asr-models.mjs';
import { runtimePython } from '../apps/desktop/python-venv.mjs';
import { listReleases } from '../packages/updater/src/github.mjs';
import { downloadUpdate } from '../packages/updater/src/download.mjs';
import { REPOSITORY } from '../packages/updater/src/releases.mjs';
import { temporaryFolders } from './temporary-folders.mjs';

const scratch = temporaryFolders('capri-speech-install-unit-', path.join(root, '.runtime'));

test(
  'repairing Cohere adds the alignment package without downloading PyTorch again',
  { skip: process.platform !== 'win32' || process.arch !== 'x64' },
  async () => {
    const root = scratch();
    const python = runtimePython(root, 'cohere-asr-venv');
    const receipt = path.join(root, '.runtime/cohere-asr-venv/.capri-ready.json');
    for (const file of [
      python,
      runtimePython(root, 'asr-venv'),
      path.join(root, '.runtime/uv/uv.exe'),
    ]) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, '');
    }
    writeFileSync(
      receipt,
      JSON.stringify({
        schemaVersion: 1,
        transformers: '5.27.0',
        torch: '2.7.1',
        backend: 'windows-cuda',
      }),
    );
    const id = 'cohere-transcribe-2.0-nano';
    const before = cohereAsrStorage(root, id);
    const stop = new Error('Weights would download next');
    let verified = false;
    await assert.rejects(
      installCohereAsr(id, {
        root,
        hardware: () => assert.fail('Repair must use the installed PyTorch backend'),
        execute: async (_program, argv, options) => {
          if (argv[0] === '-I') {
            if (argv.at(-1).includes('sys.version_info')) return options.output('3.11');
            assert.match(argv.at(-1), /from torchaudio\.functional import forced_align/);
            verified = true;
          } else {
            assert.equal(argv[0], 'pip');
            assert.match(argv.at(-1), /^torchaudio @ .*cu128.*#sha256=/);
          }
        },
        download: async (artifact, cache) => {
          if (artifact.url.startsWith('https://huggingface.co/')) throw stop;
          assert.match(artifact.url, /\/cu128\/torchaudio-2\.7\.1/);
          mkdirSync(cache, { recursive: true });
          const file = path.join(cache, 'verified');
          writeFileSync(file, 'fixture');
          return file;
        },
      }),
      stop,
    );
    assert.ok(verified);
    assert.equal(JSON.parse(readFileSync(receipt, 'utf8')).torchaudio, '2.7.1');
    assert.equal(before.downloadBytes - cohereAsrStorage(root, id).downloadBytes, 4660477);
  },
);

function fixture() {
  const folder = scratch();
  mkdirSync(path.join(folder, 'config'), { recursive: true });
  for (const file of [
    'companion-asr.json',
    'installer.json',
    'companion-voice.json',
    'voice-upstream.json',
    'release.json',
  ])
    copyFileSync(path.join(root, 'config', file), path.join(folder, 'config', file));
  return folder;
}

test('the macOS preview does not download Windows speech dependencies', async () => {
  const service = new SpeechInstallService({
    root: fixture(),
    node: process.execPath,
    install: (selection, options) =>
      installSpeechComponents(selection, {
        ...options,
        platform: 'darwin',
        recognitionReady: () => false,
        download: () => assert.fail('Windows artifacts must not be downloaded on macOS.'),
        execute: () => assert.fail('Windows setup scripts must not run on macOS.'),
      }),
  });
  service.start({ speech: 'off', recognition: 'en' });
  await service.task;
  assert.equal(service.snapshot().errorCode, 'CAPRI_SPEECH_INSTALL_PLATFORM_UNSUPPORTED');
  assert.equal(service.snapshot().error, SPEECH_INSTALL_PLATFORM_UNSUPPORTED);
  assert.equal(service.snapshot().failedStage, 'checking');
});

test('Linux voice installation points to platform voice options without a Windows GPU check', async () => {
  const service = new SpeechInstallService({
    root: fixture(),
    node: process.execPath,
    install: (selection, options) =>
      installSpeechComponents(selection, {
        ...options,
        platform: 'linux',
        voiceReady: () => false,
        hardware: () => assert.fail('Windows GPU requirements do not apply on Linux.'),
        execute: () => assert.fail('Windows setup scripts must not run on Linux.'),
      }),
  });
  service.start({ speech: 'es', recognition: 'off' });
  await service.task;
  assert.equal(service.snapshot().errorCode, 'CAPRI_SPEECH_INSTALL_PLATFORM_UNSUPPORTED');
  assert.match(service.snapshot().error, /See Spoken replies for voice options/);
});

test('a bundled personal voice installs without a Capri voice download when the shared engine is ready', async () => {
  const folder = fixture();
  let installed = false;
  const service = new SpeechInstallService({
    root: folder,
    node: process.execPath,
    install: (selection, options) =>
      installSpeechComponents(selection, {
        ...options,
        platform: 'win32',
        voiceReady: (location, language, character) => {
          assert.deepEqual([location, language, character], [folder, 'en', 'johnny']);
          return installed;
        },
        hardware: () => assert.fail('An installed runtime does not need to be provisioned.'),
        releases: () => assert.fail('The Capri voice must never replace a personal voice.'),
        execute: () => assert.fail('No setup command is needed for a local voice pack.'),
      }),
  });
  service.start(
    { speech: 'en', recognition: 'off' },
    {
      voiceCharacter: 'johnny',
      prepareCharacterVoice: async (signal) => {
        signal.throwIfAborted();
        installed = true;
      },
    },
  );
  await service.task;
  assert.equal(service.snapshot().phase, 'ready');
  assert.equal(installed, true);
});

test('Apply languages in Spoken replies starts installation for a missing Johnny voice', async () => {
  const selection = { ...LANGUAGE_DEFAULTS, interface: 'en', conversation: 'en', speech: 'follow' };
  const panel = {
    value: selection,
    characterId: 'johnny',
    platform: 'win32',
    installScope: 'voice',
    draft: () => selection,
    characterVoice: (id) => (id === 'en' ? { id: 'johnny-en-v1' } : undefined),
    canInstallCharacterVoice: LanguagePanel.prototype.canInstallCharacterVoice,
    api: {
      speechAvailability: async () => ({ en: false }),
      setLanguages: () => assert.fail('Save the language only after the voice install finishes.'),
    },
    async installSelected(draft) {
      assert.equal(draft.speech, 'follow');
    },
  };
  assert.equal(await LanguagePanel.prototype.apply.call(panel), false);
});

test('changing Johnny conversation language saves the choice without starting a voice download', async () => {
  const selection = { ...LANGUAGE_DEFAULTS, conversation: 'ru', speech: 'follow' };
  let saved;
  const panel = {
    value: LANGUAGE_DEFAULTS,
    characterId: 'johnny',
    platform: 'win32',
    installScope: null,
    draft: () => selection,
    characterVoice: (id) => (id === 'ru' ? { id: 'johnny-ru-v1' } : undefined),
    canInstallCharacterVoice: LanguagePanel.prototype.canInstallCharacterVoice,
    api: {
      speechAvailability: async () => ({ ru: false }),
      setLanguages: async (draft) => draft,
    },
    show: (draft) => {
      saved = draft;
    },
    installSelected: () =>
      assert.fail('Language settings may offer the voice models without downloading files'),
  };
  assert.equal(await LanguagePanel.prototype.apply.call(panel), true);
  assert.equal(saved.conversation, 'ru');
  assert.equal(saved.speech, 'follow');
});

test('Russian Johnny repair prepares the character pack and provisions shared Qwen on CPU', async () => {
  const folder = fixture();
  let packReady = false;
  let runtimeReady = false;
  await installSpeechComponents(
    { speech: 'ru', recognition: 'off' },
    {
      root: folder,
      node: process.execPath,
      platform: 'win32',
      voiceCharacter: 'johnny',
      prepareCharacterVoice: async () => {
        packReady = true;
      },
      voiceReady: (location, language, character) => {
        assert.deepEqual([location, language, character], [folder, 'ru', 'johnny']);
        return packReady && runtimeReady;
      },
      hardware: () => assert.fail('CPU Qwen does not require a supported GPU'),
      releases: () => assert.fail('Johnny must keep his own voice pack'),
      free: () => 64 * 2 ** 30,
      ownerStamp: () => '1',
      download: async () => 'verified-fixture.zip',
      execute: async (_program, data) => {
        const command = unpackCommand(data);
        if (command[0].endsWith('archive.ps1')) {
          mkdirSync(path.join(folder, '.runtime/uv'), { recursive: true });
          writeFileSync(path.join(folder, '.runtime/uv/uv.exe'), 'fixture');
          return;
        }
        assert.ok(command[0].endsWith('setup-qwen-tts.ps1'));
        assert.deepEqual(command.slice(1), ['-Russian', '-SharedModelOnly']);
        assert.equal(packReady, true);
        runtimeReady = true;
      },
    },
  );
  assert.equal(runtimeReady, true);
});

test('Johnny’s standard multilingual voice installs without replacing either character voice pack', async () => {
  const folder = fixture();
  const modelId = 'chatterbox-multilingual-v3';
  const steps = [];
  let ready = false;
  await installSpeechComponents(
    { speech: 'en', recognition: 'off', modelId },
    {
      root: folder,
      node: process.execPath,
      platform: 'win32',
      voiceCharacter: 'johnny',
      voiceReady: (_root, language, character, platform, model) => {
        assert.deepEqual(
          [language, character, platform, model],
          ['en', 'johnny', 'win32', modelId],
        );
        return ready;
      },
      hardware: () => ({ gpus: [{ name: 'NVIDIA GeForce RTX 4070' }] }),
      releases: () => assert.fail('The standard voice does not need a character voice pack.'),
      free: () => 64 * 2 ** 30,
      ownerStamp: () => '1',
      download: async () => 'verified-fixture.zip',
      execute: async (_program, data) => {
        const command = unpackCommand(data);
        if (command[0] === 'archive.ps1') {
          const destination = command[command.indexOf('-Destination') + 1];
          const executable = path.join(
            destination,
            path.basename(destination) === 'uv' ? 'uv.exe' : 'cmd/git.exe',
          );
          mkdirSync(path.dirname(executable), { recursive: true });
          writeFileSync(executable, 'fixture');
          return;
        }
        steps.push(command);
        if (command[0] === 'setup-multilingual-voice.ps1') ready = true;
      },
    },
  );
  assert.deepEqual(steps, [
    ['setup-voice-training.ps1', '-DependenciesOnly'],
    ['setup-multilingual-voice.ps1', '-Language', 'all', '-StockVoice'],
  ]);
});

function unpackCommand(args) {
  const component = args[args.indexOf('-Component') + 1];
  const names = {
    archive: 'archive.ps1',
    voice: 'setup-voice-training.ps1',
    multilingual: 'setup-multilingual-voice.ps1',
    qwen: 'setup-qwen-tts.ps1',
    'recognition-en': 'setup-streaming-asr.ps1',
    'recognition-multi': 'setup-multilingual-asr.ps1',
    'recognition-fast-multi': 'setup-fast-multilingual-asr.ps1',
  };
  assert.equal(path.basename(args[args.indexOf('-File') + 1]), 'owned-speech.ps1');
  return [
    names[component],
    ...JSON.parse(
      Buffer.from(args[args.indexOf('-ArgumentsBase64') + 1], 'base64').toString('utf8'),
    ),
  ];
}
function publicVoiceRepair({ credential = async () => null, releases, signal } = {}) {
  const folder = fixture();
  const model = JSON.parse(
    readFileSync(path.join(folder, 'config/voice-upstream.json'), 'utf8'),
  ).model;
  const tag = JSON.parse(readFileSync(path.join(folder, 'config/release.json'), 'utf8')).tag;
  const bytes = Buffer.from('synthetic voice archive; extraction is simulated');
  const hash = (value) => createHash('sha256').update(value).digest('hex');
  const calls = [];
  let ready = false;
  const fetchImpl = async (url, options) => {
    const authorization = new Headers(options.headers).get('authorization');
    calls.push({ url: url.href, authorization });
    assert.equal(url.origin, 'https://api.github.com');
    assert(url.pathname.startsWith(`/repos/${REPOSITORY}/releases`));
    // Simulate a token retained from a private preview which GitHub now rejects.
    if (authorization) return new Response('untrusted credential failure', { status: 401 });
    if (url.pathname.endsWith('/releases'))
      return new Response(
        JSON.stringify([
          {
            tag_name: tag,
            draft: false,
            prerelease: false,
            assets: [
              {
                id: 42,
                name: 'capri-en-v1.zip',
                state: 'uploaded',
                size: bytes.length,
                digest: 'sha256:' + hash(bytes),
              },
            ],
          },
        ]),
      );
    assert.equal(url.pathname, `/repos/${REPOSITORY}/releases/assets/42`);
    return new Response(bytes);
  };
  const options = {
    root: folder,
    node: process.execPath,
    platform: 'win32',
    free: () => 20 * 2 ** 30,
    ownerStamp: () => '1',
    voiceReady: () => ready,
    hardware: async () => ({ gpus: [{ vendor: 'NVIDIA' }] }),
    credential,
    signal,
    releases:
      releases ??
      ((options) => {
        assert.equal(options.allowAnonymousFallback, true);
        return listReleases({ ...options, fetchImpl });
      }),
    downloadPack: (asset, destination, options) =>
      downloadUpdate(asset, destination, { ...options, fetchImpl }),
    download: async () => 'verified-runtime-fixture.zip',
    execute: async (_file, command) => {
      const args = unpackCommand(command);
      if (args[0] === 'archive.ps1') {
        const destination = args[args.indexOf('-Destination') + 1];
        if (destination.includes('speech-packs')) {
          mkdirSync(path.join(destination, 'references'), { recursive: true });
          writeFileSync(path.join(destination, 'adapter.json'), '{}');
          writeFileSync(path.join(destination, 'adapter.safetensors'), 'adapter fixture');
          writeFileSync(path.join(destination, 'references/neutral.wav'), 'reference fixture');
          writeFileSync(
            path.join(destination, 'voice-profile.json'),
            JSON.stringify({
              schemaVersion: 1,
              id: 'capri-en-v1',
              language: 'en',
              engine: 'chatterbox-turbo',
              baseModel: model,
              adapter: 'adapter.safetensors',
              adapterConfig: 'adapter.json',
              adapterSha256: hash('adapter fixture'),
              references: {
                neutral: { file: 'references/neutral.wav', sha256: hash('reference fixture') },
              },
            }),
          );
        } else {
          const executable = path.join(
            destination,
            destination.endsWith('git') ? 'cmd/git.exe' : 'uv.exe',
          );
          mkdirSync(path.dirname(executable), { recursive: true });
          writeFileSync(executable, 'synthetic runtime fixture');
        }
      }
      if (args[0] === 'setup-voice-training.ps1') ready = true;
    },
  };
  return {
    folder,
    calls,
    repair: () => installSpeechComponents({ speech: 'en', recognition: 'off' }, options),
    ready: () => ready,
  };
}

test('missing public voice packs repair without credentials or with unreadable and malformed saved access', async (t) => {
  for (const [name, credential] of [
    ['anonymous', async () => null],
    [
      'unreadable saved access',
      async () => {
        throw new Error('Saved GitHub access could not be read');
      },
    ],
    ['malformed access', async () => 'synthetic\ncredential'],
    ['rejected optional token', async () => 'synthetic-private-preview-token'],
  ]) {
    await t.test(name, async () => {
      const f = publicVoiceRepair({ credential });
      const secret = path.join(f.folder, 'data/secrets/github-updates.json');
      mkdirSync(path.dirname(secret), { recursive: true });
      const ciphertext = JSON.stringify({
        schemaVersion: 1,
        ciphertext: 'synthetic-retained-ciphertext',
      });
      writeFileSync(secret, ciphertext);
      await f.repair();
      assert.equal(f.ready(), true);
      const anonymous = f.calls.filter((call) => !call.authorization);
      assert.equal(anonymous.length, 2);
      assert.equal(f.calls.length, name === 'rejected optional token' ? 4 : 2);
      assert.equal(readFileSync(secret, 'utf8'), ciphertext);
      const settings = JSON.parse(
        readFileSync(path.join(f.folder, 'config/companion-voice.json'), 'utf8'),
      );
      assert.equal(settings.profileDir, 'data/voices/capri/en/exports/capri-en-v1');
      assert.equal(existsSync(path.join(f.folder, '.runtime/installer/install.lock.json')), false);
    });
  }
});

test('optional speech credentials never swallow cancellation or metadata failures', async (t) => {
  await t.test('cancelled credential retrieval', async () => {
    const controller = new AbortController();
    const error = new Error('Synthetic speech cancellation');
    const f = publicVoiceRepair({
      signal: controller.signal,
      credential: async () => {
        controller.abort(error);
        throw error;
      },
    });
    await assert.rejects(f.repair(), (failure) => failure === error);
    assert.equal(f.calls.length, 0);
    assert.equal(existsSync(path.join(f.folder, '.runtime/installer/install.lock.json')), false);
  });
  await t.test('provider AbortError', async () => {
    const error = new DOMException('Synthetic credential cancellation', 'AbortError');
    const f = publicVoiceRepair({
      credential: async () => {
        throw error;
      },
    });
    await assert.rejects(f.repair(), (failure) => failure === error);
    assert.equal(f.calls.length, 0);
  });
  await t.test('metadata path policy failure', async () => {
    const error = new Error('Installation paths cannot contain filesystem links');
    const f = publicVoiceRepair({
      releases: async () => {
        throw error;
      },
    });
    await assert.rejects(f.repair(), (failure) => failure === error);
    assert.equal(f.calls.length, 0);
    assert.equal(f.ready(), false);
  });
});
test('speech installation accepts only fixed supported component IDs and reviewed release attachments', () => {
  assert.deepEqual(speechComponentSelection({ speech: 'pt', recognition: 'off' }), {
    speech: 'pt',
    recognition: 'off',
  });
  for (const value of [
    { speech: '../../bad', recognition: 'en' },
    { speech: 'off', recognition: 'off' },
    { speech: 'en', recognition: 'en', target: 'elsewhere' },
  ])
    assert.throws(() => speechComponentSelection(value));
  const asset = {
    name: 'capri-en-v1.zip',
    state: 'uploaded',
    id: 2,
    size: 100,
    digest: 'sha256:' + 'a'.repeat(64),
  };
  const release = { tag_name: 'v0.3.5', draft: false, prerelease: false, assets: [asset] };
  assert.equal(speechPackAsset([release], 'v0.3.5').id, 2);
  for (const changed of [
    { draft: true },
    { tag_name: 'v9.0.0' },
    { assets: [{ ...asset, digest: null }] },
    { assets: [{ ...asset, name: 'other.zip' }] },
  ])
    assert.throws(() => speechPackAsset([{ ...release, ...changed }], 'v0.3.5'));
});
test('component repair releases its lock on invalid configuration and never installs voice on an unsupported GPU', async () => {
  const folder = fixture();
  const options = {
    root: folder,
    node: process.execPath,
    platform: 'win32',
    hardware: async () => ({ gpus: [] }),
    voiceReady: () => false,
    recognitionReady: () => true,
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(
      installSpeechComponents({ speech: 'ru', recognition: 'off' }, options),
      /NVIDIA/,
    );
    assert.equal(existsSync(path.join(folder, '.runtime/installer/install.lock.json')), false);
  }
  writeFileSync(path.join(folder, 'config/companion-asr.json'), 'broken');
  await assert.rejects(installSpeechComponents({ speech: 'ru', recognition: 'off' }, options));
  assert.equal(existsSync(path.join(folder, '.runtime/installer/install.lock.json')), false);
});
test('optional recognition repair uses the existing base and installs only the selected Cohere model', async () => {
  const root = fixture();
  const id = 'cohere-transcribe-2.0-nano';
  let ready = false;
  const events = [];
  await installSpeechComponents(
    { speech: 'off', recognition: 'en', recognitionModel: id },
    {
      root,
      platform: 'linux',
      recognitionReady: (_root, language) => language === 'en',
      cohereReady: (_root, model) => ready && model === id,
      installCohere: async (model, options) => {
        assert.equal(model, id);
        assert.equal(options.root, root);
        options.emit({ progress: { received: 10, total: 10 } });
        ready = true;
      },
      execute: () =>
        assert.fail('Must not replace the base recognizer or install voice dependencies'),
      emit: (event) => events.push(event),
    },
  );
  assert.deepEqual(events.at(-1), {
    stage: 'recognition-model',
    progress: { received: 10, total: 10 },
  });
});

test('recognition-only installation downloads the necessary recognizer without voice dependencies', async (t) => {
  for (const [language, setup] of [
    ['en', 'setup-streaming-asr.ps1'],
    ['pt-BR', 'setup-fast-multilingual-asr.ps1'],
  ])
    await t.test(language, async () => {
      const folder = fixture(),
        commands = [];
      let ready = false;
      await installSpeechComponents(
        { speech: 'off', recognition: language },
        {
          root: folder,
          node: process.execPath,
          platform: 'win32',
          free: () => 4 * 2 ** 30,
          ownerStamp: () => '1',
          hardware: () => {
            throw new Error('GPU probe must not run');
          },
          recognitionReady: () => ready,
          download: async () => 'verified-fixture.zip',
          execute: async (file, args) => {
            args = unpackCommand(args);
            commands.push(args);
            if (args.some((v) => v.endsWith('archive.ps1'))) {
              mkdirSync(path.join(folder, '.runtime/uv'), { recursive: true });
              writeFileSync(path.join(folder, '.runtime/uv/uv.exe'), 'fixture');
            }
            if (args.some((v) => v.endsWith(setup))) ready = true;
          },
        },
      );
      assert.equal(ready, true);
      assert.equal(
        commands.some((args) =>
          args.some((v) => /voice-training|multilingual-voice|setup-multilingual-asr/.test(v)),
        ),
        false,
      );
    });
});
test('speech preflight reports required and available space before downloading', async () => {
  await assert.rejects(
    installSpeechComponents(
      { speech: 'en', recognition: 'off' },
      {
        root: fixture(),
        node: process.execPath,
        platform: 'win32',
        hardware: async () => ({ gpus: [{ vendor: 'NVIDIA' }] }),
        voiceReady: () => false,
        free: () => 2 * 2 ** 30,
        download: () => assert.fail('must check disk space before downloading'),
      },
    ),
    { code: 'CAPRI_DISK_SPACE', message: /Required: .* GiB\. Available: 2\.00 GiB/ },
  );
});
test('RX 9070 GRE installs a multilingual voice without downloading English weights', async () => {
  const folder = fixture(),
    calls = [];
  const model = JSON.parse(
    readFileSync(path.join(folder, 'config/voice-upstream.json'), 'utf8'),
  ).model;
  // A minimal checksum-valid profile fixture, never model weights or user recordings.
  const { createHash } = await import('node:crypto');
  const hash = (value) => createHash('sha256').update(value).digest('hex');
  const pack = path.join(folder, 'data/voices/capri/en/exports/capri-en-v1');
  mkdirSync(path.join(pack, 'references'), { recursive: true });
  writeFileSync(path.join(pack, 'adapter.json'), '{}');
  writeFileSync(path.join(pack, 'adapter.safetensors'), 'fixture');
  writeFileSync(path.join(pack, 'references/neutral.wav'), 'reference');
  writeFileSync(
    path.join(pack, 'voice-profile.json'),
    JSON.stringify({
      schemaVersion: 1,
      id: 'capri-en-v1',
      language: 'en',
      engine: 'chatterbox-turbo',
      baseModel: model,
      adapter: 'adapter.safetensors',
      adapterConfig: 'adapter.json',
      adapterSha256: hash('fixture'),
      references: { neutral: { file: 'references/neutral.wav', sha256: hash('reference') } },
    }),
  );
  const seeded = fixture();
  const seed = cacheBundledVoicePack(pack, seeded, model);
  assert.equal(existsSync(path.join(seed, 'voice-profile.json')), true);
  assert.equal(
    existsSync(path.join(seeded, 'data/voices/capri/en/exports')),
    false,
    'The included seed must not overwrite editable voice exports',
  );
  let ready = false;
  await installSpeechComponents(
    { speech: 'pt', recognition: 'off' },
    {
      root: folder,
      node: process.execPath,
      platform: 'win32',
      free: () => 40 * 2 ** 30,
      voiceReady: () => ready,
      ownerStamp: () => '1',
      hardware: async () => ({
        platform: 'win32',
        osRelease: '10.0.26100',
        gpus: [{ vendor: 'amd', name: 'AMD Radeon RX 9070 GRE' }],
      }),
      download: async () => 'verified-fixture.zip',
      releases: () => {
        throw new Error('An installed profile must not require GitHub');
      },
      execute: async (file, args) => {
        args = unpackCommand(args);
        calls.push(args);
        if (args.some((v) => v.endsWith('archive.ps1'))) {
          const destination = args[args.indexOf('-Destination') + 1];
          const exe = path.join(
            destination,
            destination.endsWith('git') ? 'cmd/git.exe' : 'uv.exe',
          );
          mkdirSync(path.dirname(exe), { recursive: true });
          writeFileSync(exe, 'fixture');
        }
        if (args.some((v) => v.endsWith('setup-multilingual-voice.ps1'))) ready = true;
      },
    },
  );
  const dependencies = calls.find((args) =>
    args.some((v) => v.endsWith('setup-voice-training.ps1')),
  );
  assert.equal(dependencies.includes('-DependenciesOnly'), true);
  const multilingual = calls.find((args) =>
    args.some((v) => v.endsWith('setup-multilingual-voice.ps1')),
  );
  assert.equal(multilingual.at(-1), 'pt');
  assert.equal(
    calls.some((args) => args.some((v) => /setup-multilingual-asr|capri.mjs/.test(v))),
    false,
  );
});
test(
  'native speech command stops when its exact Capri owner exits',
  { skip: process.platform !== 'win32', timeout: 30000 },
  async () => {
    const folder = fixture();
    for (const name of [
      'tools/setup/owned-speech.ps1',
      'packages/installer/windows/speech-owner.cs',
    ]) {
      const target = path.join(folder, name);
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(path.join(root, name), target);
    }
    const marker = path.join(folder, 'worker-started');
    writeFileSync(
      path.join(folder, 'tools/setup/setup-voice-training.ps1'),
      "param([switch]$DependenciesOnly); if(-not $DependenciesOnly){throw 'The named dependency-only switch was lost'}; [IO.File]::WriteAllText((Join-Path $PSScriptRoot '../../worker-started'),'started'); Start-Sleep -Seconds 30",
    );
    const owner = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
      windowsHide: true,
      stdio: 'ignore',
    });
    let worker,
      closed = false,
      errorOutput = '';
    try {
      await new Promise((resolve, reject) => {
        owner.once('spawn', resolve);
        owner.once('error', reject);
      });
      const stamp = processStartedAt(owner.pid);
      assert.match(stamp, /^[0-9]+$/);
      worker = spawn(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          path.join(folder, 'tools/setup/owned-speech.ps1'),
          '-Component',
          'voice',
          '-OwnerPid',
          String(owner.pid),
          '-OwnerStamp',
          stamp,
          '-ArgumentsBase64',
          Buffer.from(JSON.stringify(['-DependenciesOnly'])).toString('base64'),
        ],
        { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
      );
      worker.stderr.on('data', (chunk) => {
        errorOutput = (errorOutput + chunk.toString()).slice(-4000);
      });
      worker.once('exit', () => {
        closed = true;
      });
      const deadline = Date.now() + 12000;
      while (!existsSync(marker) && !closed && Date.now() < deadline) await delay(50);
      assert.equal(
        existsSync(marker),
        true,
        'The owned fixture must start before owner-loss verification: ' + errorOutput,
      );
      owner.kill();
      const stopDeadline = Date.now() + 8000;
      while (!closed && Date.now() < stopDeadline) await delay(50);
      assert.equal(closed, true, 'No unattended speech command may survive its owner');
    } finally {
      if (owner.exitCode === null) owner.kill();
      if (worker && !closed) worker.kill();
    }
  },
);
test('speech progress reconnects, cancellation stops the owned task, and retry completes without changing user settings', async () => {
  const folder = fixture(),
    events = [];
  let calls = 0,
    prepared = 0;
  const service = new SpeechInstallService({
    root: folder,
    node: process.execPath,
    emit: (event) => events.push(event),
    before: async (_signal, selection) => {
      assert.equal(selection.recognition, 'off');
    },
    ready: async () => {
      prepared++;
    },
    install: async (selection, { signal, emit }) => {
      calls++;
      emit({ stage: 'voice-models', progress: { received: 10, total: 20 } });
      if (calls === 1)
        await new Promise((resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
        );
    },
  });
  service.start({ speech: 'ru', recognition: 'off' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(service.snapshot().phase, 'installing');
  assert.equal(service.busy('speech'), true);
  assert.equal(service.busy('recognition'), false);
  assert.equal(service.snapshot().progress.received, 10);
  assert.throws(() => service.start({ speech: 'en', recognition: 'off' }), /already running/);
  await service.close();
  assert.equal(service.snapshot().phase, 'cancelled');
  assert.equal(prepared, 0);
  service.start({ speech: 'ru', recognition: 'off' });
  await service.task;
  assert.equal(service.snapshot().phase, 'ready');
  assert.equal(prepared, 1);
  assert.equal(existsSync(path.join(folder, 'data/desktop/languages.json')), false);
  const status = path.join(folder, '.runtime/installer/speech-status.json');
  writeFileSync(
    status,
    JSON.stringify({ phase: 'installing', selection: { speech: 'ru', recognition: 'off' } }),
  );
  assert.equal(
    new SpeechInstallService({ root: folder, node: process.execPath }).snapshot().phase,
    'interrupted',
  );
});

test('recognition repair still holds the microphone until the installer settles', async () => {
  const service = new SpeechInstallService({
    root: fixture(),
    node: process.execPath,
    install: async () => {},
  });
  service.start({ speech: 'off', recognition: 'vi' });
  assert.equal(service.busy('recognition'), true);
  assert.equal(service.busy('speech'), false);
  await service.task;
  assert.equal(service.busy('recognition'), false);
});

test('voice download status shows the safe current filename and its aggregate percentage', async () => {
  const events = [];
  const service = new SpeechInstallService({
    root: fixture(),
    node: process.execPath,
    emit: (event) => events.push(event),
    install: async (_selection, { emit }) => {
      for (const message of [
        'Voice model file 1/10: t3_turbo_v1.safetensors',
        'Connecting: t3_turbo_v1.safetensors (1915.5 MB)',
        'Download interrupted: t3_turbo_v1.safetensors (network timeout; host=example.invalid; stage=connect). Retrying 2/5 in 1 s; 0.0 MB retained.',
        '25% overall | t3_turbo_v1.safetensors: 40% | 765.2/1915.5 MB',
        'Voice model file 2/10: https://example.invalid/private?credential=test-only',
        'Voice model file 2/10: synthetic_private_value',
        '100% overall | Voice model download verified.',
      ])
        emit({ stage: 'voice-runtime', message });
    },
  });
  service.start({ speech: 'en', recognition: 'off' });
  await service.task;
  assert.deepEqual(events.find(({ progress }) => progress?.received === 25)?.progress, {
    received: 25,
    total: 100,
  });
  assert.equal(
    events.find(({ progress }) => progress?.received === 25)?.currentFile,
    't3_turbo_v1.safetensors',
  );
  assert.deepEqual(
    events.filter(({ transferState }) => transferState).map(({ transferState }) => transferState),
    ['connecting', 'retrying'],
  );
  assert.equal(events.find(({ progress }) => progress?.received === 25)?.transferState, null);
  assert.equal(events.find(({ progress }) => progress?.received === 100)?.currentFile, null);
  assert.doesNotMatch(JSON.stringify(events), /example\.invalid|test-only|synthetic_private_value/);
});

test('Cohere updates from PyTorch byte progress to weight progress without carrying a stale total', async () => {
  const events = [];
  const service = new SpeechInstallService({
    root: fixture(),
    node: process.execPath,
    emit: (event) => events.push(event),
    install: async (_selection, { emit }) => {
      const report = (event) => emit({ stage: 'recognition-model', ...event });
      report({ recognitionStage: 'dependencies', message: '50% of unrelated uv output' });
      report({
        recognitionStage: 'runtime-download',
        currentFile: 'PyTorch',
        progress: {
          received: 125 * 1024 ** 2,
          total: 500 * 1024 ** 2,
          unit: 'bytes',
        },
      });
      report({ message: 'Below the same download' });
      report({ recognitionStage: 'runtime-install' });
      report({
        recognitionStage: 'weights-download',
        currentFile: 'model.safetensors',
        progress: {
          received: 7,
          total: 9,
          unit: 'bytes',
        },
      });
      report({ recognitionStage: 'verify', currentFile: 'Z:/some/private/cache' });
    },
  });
  service.start({
    speech: 'off',
    recognition: 'en',
    recognitionModel: 'cohere-transcribe-2.0-nano',
  });
  await service.task;
  const at = (stage) => events.find(({ recognitionStage }) => recognitionStage === stage);
  assert.equal(at('dependencies').progress, null);
  assert.equal(at('runtime-download').currentFile, 'PyTorch');
  assert.equal(at('runtime-download').progress.unit, 'bytes');
  assert.equal(at('runtime-install').progress, null);
  assert.equal(at('weights-download').progress.total, 9);
  assert.equal(at('verify').progress, null);
  assert.equal(at('verify').currentFile, null);
  assert.equal(service.snapshot().phase, 'ready');
});

test('Cohere allows the official Xet weight redirect while rejecting unrelated destinations', () => {
  const signedWeight = 'https://us.aws.cdn.hf.co/xet-bridge-us/model/weights?token=fixture';
  assert.equal(cohereAsrArtifactUrl(signedWeight).href, signedWeight);
  for (const url of [
    'https://us.aws.cdn.hf.co/unrelated/weights',
    'https://us.aws.cdn.hf.co.example.invalid/xet-bridge-us/model/weights',
    'https://user@us.aws.cdn.hf.co/xet-bridge-us/model/weights',
  ])
    assert.throws(() => cohereAsrArtifactUrl(url), /Unapproved/);
});

test('an unsupported GPU is shown as a specific voice installation error', async () => {
  const service = new SpeechInstallService({
    root: fixture(),
    node: process.execPath,
    install: (selection, options) =>
      installSpeechComponents(selection, {
        ...options,
        platform: 'win32',
        voiceReady: () => false,
        hardware: async () => ({ gpus: [] }),
      }),
  });
  service.start({ speech: 'en', recognition: 'off' });
  await service.task;
  assert.equal(service.snapshot().phase, 'error');
  assert.equal(service.snapshot().error, SPEECH_GPU_UNSUPPORTED);
  assert.equal(service.snapshot().errorCode, 'CAPRI_VOICE_GPU_UNSUPPORTED');
});

test('French voice on an unsupported Radeon stops before disk or network work with an actionable error', async () => {
  const folder = fixture();
  const service = new SpeechInstallService({
    root: folder,
    node: process.execPath,
    install: (selection, options) =>
      installSpeechComponents(selection, {
        ...options,
        platform: 'win32',
        voiceReady: () => false,
        hardware: async () => ({
          platform: 'win32',
          osRelease: '10.0.26300',
          gpus: [
            { vendor: 'amd', name: 'AMD Radeon RX 7600 XT', memoryKind: 'dedicated' },
            { vendor: 'amd', name: 'AMD Radeon(TM) Graphics', memoryKind: 'shared' },
          ],
        }),
        free: () => assert.fail('Unsupported GPU is checked before storage.'),
        download: () => assert.fail('Unsupported GPU must not download CUDA or model files.'),
        execute: () => assert.fail('Unsupported GPU must not run any voice runtime.'),
      }),
  });
  service.start({ speech: 'fr', recognition: 'off' });
  await service.task;
  assert.equal(service.snapshot().phase, 'error');
  assert.equal(service.snapshot().failedStage, 'checking');
  assert.equal(service.snapshot().selection.speech, 'fr');
  assert.equal(service.snapshot().errorCode, 'CAPRI_VOICE_ROCM_GPU_UNSUPPORTED');
  assert.equal(service.snapshot().error, SPEECH_ROCM_GPU_UNSUPPORTED);
  assert.equal(service.snapshot().progress, null);
  const { event, code, stage, ...metadata } = JSON.parse(
    readFileSync(path.join(folder, 'logs/speech-install.log'), 'utf8').trim(),
  );
  assert.deepEqual(
    { event, code, stage },
    {
      event: 'failure',
      code: 'CAPRI_VOICE_ROCM_GPU_UNSUPPORTED',
      stage: 'checking',
    },
  );
  assert.equal(metadata.component, 'voice');
  assert.equal(metadata.step, 'install');
  assert.deepEqual(Object.keys(metadata).sort(), [
    'component',
    'schemaVersion',
    'service',
    'step',
    'time',
  ]);
});

test('ROCm distinguishes a Windows version requirement from an unsupported card and defers to CUDA', () => {
  const hardware = {
    platform: 'win32',
    osRelease: '10.0.19045',
    gpus: [{ vendor: 'amd', name: 'AMD Radeon RX 9070 GRE' }],
  };
  assert.equal(windowsVoiceGpuError(hardware).message, SPEECH_ROCM_WINDOWS_UNSUPPORTED);
  assert.equal(windowsVoiceGpuError(hardware).code, 'CAPRI_VOICE_ROCM_WINDOWS_UNSUPPORTED');
  assert.equal(windowsVoiceBackend({ ...hardware, osRelease: '10.0.26100' }), 'rocm');
  assert.equal(
    windowsVoiceBackend({ ...hardware, gpus: [...hardware.gpus, { vendor: 'nvidia' }] }),
    'cuda',
  );
});

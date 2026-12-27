import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import net from 'node:net';
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  symlinkSync,
  cpSync,
  copyFileSync,
  unlinkSync,
  chmodSync,
  truncateSync,
  readdirSync,
  renameSync,
  linkSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { root } from '../packages/runtime/src/host/paths.mjs';
import { writeJsonAtomic } from '../packages/runtime/src/atomic-json.mjs';
import {
  validateTarget,
  validateRequest,
  profilesAgree,
} from '../packages/installer/src/policy.mjs';
import { fetchArtifact, artifactUrl, fileHash } from '../packages/installer/src/download.mjs';
import { runCommand } from '../packages/installer/src/commands.mjs';
import { install } from '../packages/installer/src/engine.mjs';
import {
  installSetupCharacter,
  retainSetupCharacterArchive,
  setupCharacterCacheBytes,
  setupCharacterCatalog,
  setupCharacterVoice,
} from '../packages/installer/src/character-selection.mjs';
import localJohnny from '../packages/characters/local-johnny.json' with { type: 'json' };
import { estimateInstallStorage } from '../packages/installer/src/storage-estimate.mjs';
import {
  BUNDLED_VOICE_PROFILE,
  copyRussianVoicePack,
  importVoicePack,
  validateRussianVoicePack,
  validateVoicePack,
} from '../packages/installer/src/voice-pack.mjs';
import { findFreePort } from '../packages/installer/src/ports.mjs';
import { installationLock } from '../packages/installer/src/lock.mjs';
import { ACTIVE_AVATAR_CATALOG } from '../apps/desktop/avatar-catalog.mjs';
import { exportCharacterArchive } from '../packages/characters/src/archive.mjs';
import { characterCatalog } from '../packages/characters/src/catalog.mjs';
import { openCharacterStore } from '../packages/characters/src/store.mjs';
import { LLAMA_VULKAN_FILES } from '../packages/runtime/src/host/llama-bundle.mjs';
import {
  readModelDevices,
  saveModelDevices,
} from '../packages/runtime/src/model-device-settings.mjs';
import {
  ELECTRON_RUNTIME_FILES,
  electronBundleReady,
} from '../packages/runtime/src/host/electron-bundle.mjs';
import { temporaryFolders } from './temporary-folders.mjs';

const folder = temporaryFolders(
  'capri-installer-unit-',
  process.platform === 'win32' ? path.join(root, '.runtime', 'test-tmp') : undefined,
);
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const digest = (value) => createHash('sha256').update(value).digest('hex');
const spec = json(path.join(root, 'config/installer.json'));
function extractElectronFixture(target) {
  const base = path.join(target, 'node_modules/electron/dist');
  for (const name of [...ELECTRON_RUNTIME_FILES, 'version']) {
    const file = path.join(base, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      name === 'version'
        ? spec.artifacts.electron.version
        : name === 'electron.exe'
          ? 'MZ runtime fixture - never executed'
          : 'runtime fixture - never executed',
    );
  }
}
const hardware = {
  ramBytes: 48 * 2 ** 30,
  cpuThreads: 32,
  gpus: [{ name: 'NVIDIA fixture', vendor: 'NVIDIA', memoryKind: 'dedicated', vramMiB: 12282 }],
};
const request = (target) => ({
  schemaVersion: 1,
  target,
  profile: 'balanced',
  interfaceLanguage: 'ru',
  conversationLanguage: 'en',
  recognition: false,
  router: false,
  downloadModels: false,
  voicePack: '',
  desktopShortcut: false,
  startMenuShortcut: false,
  acceptLicense: true,
  acceptDownloads: true,
});

test('versioned Setup requests require the selected record from the pinned character catalog', () => {
  const target = folder();
  const [capri] = characterCatalog.characters.find(({ id }) => id === 'capri').revisions;
  const options = { sourceRoot: root, version: '1.4.0', hardware, freeBytes: Infinity };
  const selected = {
    ...request(target),
    schemaVersion: 2,
    characterId: 'capri',
    characterRevision: capri.revision,
    characterSha256: capri.artifact.sha256,
  };
  assert.equal(validateRequest(selected, options).character.characterId, 'capri');
  assert.throws(
    () => validateRequest({ ...selected, characterId: 'lucy' }, options),
    /unknown character/i,
  );
  for (const characterId of ['none', '', null, undefined]) {
    assert.throws(
      () =>
        validateRequest(
          { ...selected, characterId, characterRevision: '', characterSha256: '' },
          options,
        ),
      /choose a character/i,
    );
  }
  assert.throws(
    () => validateRequest({ ...request(target), characterId: 'none' }, options),
    /choose a character/i,
  );
  assert.throws(
    () => validateRequest({ ...selected, voiceMode: 'qwen-ru' }, options),
    /unavailable|language/i,
  );
  assert.throws(
    () => validateRequest({ ...selected, characterSha256: '0'.repeat(64) }, options),
    /catalog/,
  );
  assert.throws(() => validateRequest({ ...selected, acceptDownloads: false }, options), /consent/);
  const spoken = validateRequest(
    {
      ...selected,
      characterId: 'capri',
      characterRevision: capri.revision,
      characterSha256: capri.artifact.sha256,
      voiceMode: 'bundled',
    },
    options,
  );
  assert.equal(spoken.characterVoice.voiceId, 'capri-en-v1');
  assert.ok(spoken.characterVoice.requiredBytes > spoken.characterVoice.downloadBytes);
});

test('Setup downloads Johnny when no copy exists and verifies included packs before caching them', async () => {
  const sourceRoot = folder();
  const target = folder();
  const version = '1.4.0';
  const [johnny] = localJohnny.revisions;
  const selected = {
    ...request(target),
    schemaVersion: 2,
    characterId: 'johnny',
    characterRevision: johnny.revision,
    characterSha256: johnny.artifact.sha256,
  };
  const context = { sourceRoot, version, hardware };
  assert.equal(validateRequest(selected, context).character.downloadBytes, johnny.artifact.bytes);
  const bundled = path.join(sourceRoot, '.bundled-characters');
  mkdirSync(bundled);
  writeFileSync(path.join(bundled, johnny.artifact.file), 'altered package');
  assert.equal(validateRequest(selected, context).character.downloadBytes, 0);
  assert.throws(() => validateRequest({ ...selected, voiceMode: 'qwen' }, context), /unavailable/);
  assert.throws(
    () => validateRequest({ ...selected, voiceMode: 'bundled' }, context),
    /local voice package is missing/,
  );
  const [english, russian] = localJohnny.voices;
  for (const { artifact } of [english, russian])
    writeFileSync(path.join(bundled, artifact.file), 'bundled candidate');
  const englishPlan = validateRequest({ ...selected, voiceMode: 'bundled' }, context);
  assert.equal(englishPlan.characterVoice.voiceId, english.id);
  assert.equal(englishPlan.characterVoice.downloadBytes, 0);
  const russianVoiceRequest = { ...selected, conversationLanguage: 'ru', voiceMode: 'qwen-ru' };
  const cpu = { ...context, hardware: { ...hardware, gpus: [] } };
  assert.equal(validateRequest(russianVoiceRequest, cpu).characterVoice.voiceId, russian.id);
  assert.throws(
    () => validateRequest({ ...selected, voiceMode: 'bundled' }, cpu),
    /GPU|CUDA|ROCm/i,
  );
  assert.throws(
    () => validateRequest({ ...russianVoiceRequest, voiceMode: 'bundled' }, context),
    /conversation language/,
  );
  assert.throws(
    () => validateRequest({ ...selected, voiceMode: 'qwen-ru' }, context),
    /conversation language/,
  );
  assert.throws(
    () => validateRequest({ ...selected, voiceMode: 'bundled', voicePack: bundled }, context),
    /included voice pack/,
  );
  await assert.rejects(
    retainSetupCharacterArchive(sourceRoot, target, version),
    /failed verification/,
  );
  assert.equal(existsSync(path.join(target, '.runtime/character-artifacts')), false);
});

test('Setup estimates and installs the pinned Capri voice from its local bundle or cache', async () => {
  const sourceRoot = folder();
  const target = folder();
  const bundled = path.join(sourceRoot, '.bundled-characters');
  const cache = path.join(target, '.runtime/character-artifacts');
  const version = 'v1.4.0-experimental.2';
  const { artifact } = characterCatalog.characters[0].voices.find(({ id }) => id === 'capri-en-v1');
  const bundleFile = path.join(bundled, artifact.file);
  const cacheFile = path.join(cache, artifact.file);
  const character = { characterId: 'capri' };
  mkdirSync(bundled, { recursive: true });
  mkdirSync(cache, { recursive: true });
  writeFileSync(bundleFile, 'bundled candidate');
  writeFileSync(cacheFile, 'cached candidate');
  const plan = setupCharacterVoice(character, 'bundled', target, version, sourceRoot);
  assert.equal(plan.downloadBytes, 0);
  assert.equal(plan.requiredBytes, artifact.unpackedBytes + 4 * 1024 ** 2);
  assert.equal(setupCharacterCacheBytes(sourceRoot, target, version), artifact.bytes);
  const checked = [];
  const store = {
    install(selection, options) {
      assert.deepEqual(selection, { ...character, voiceId: plan.voiceId, revision: plan.revision });
      assert.equal(options.acceptDownload, true);
      assert.equal(options.sourceRoot, undefined);
      checked.push(options.archive);
    },
  };
  const selection = { ...character, voiceId: plan.voiceId, revision: plan.revision };
  const options = { file: artifact.file, sourceRoot, target, legacyRoot: target };
  await installSetupCharacter(store, selection, options);
  // Both sources are intentionally fake; the real store verifies the package.
  await assert.rejects(
    retainSetupCharacterArchive(sourceRoot, target, version),
    /failed verification/,
  );
  unlinkSync(bundleFile);
  assert.equal(
    setupCharacterVoice(character, 'bundled', target, version, sourceRoot).downloadBytes,
    0,
  );
  await installSetupCharacter(store, selection, options);
  assert.deepEqual(checked, [bundleFile, cacheFile]);
});

test('a missing private character asset identifies the same pinned file and sidecar recovery', async () => {
  const sourceRoot = folder();
  const target = folder();
  const file = 'capri-1.0.0.tar.gz';
  const selection = { characterId: 'capri', revision: '1.0.0' };
  const visited = [];
  const failedDownload = Object.assign(new Error('Dependency download failed: HTTP 404'), {
    httpStatus: 404,
  });
  const store = {
    install(requested, options) {
      assert.equal(requested, selection);
      visited.push(options.sourceRoot);
      if (options.sourceRoot)
        throw Object.assign(new Error('Legacy character files differ'), {
          code: 'CHARACTER_LEGACY_MISMATCH',
        });
      throw failedDownload;
    },
  };
  await assert.rejects(
    installSetupCharacter(store, selection, { file, sourceRoot, target, legacyRoot: target }),
    (error) => {
      assert.equal(error.code, 'CHARACTER_DOWNLOAD_NOT_FOUND');
      assert.equal(error.httpStatus, 404);
      assert.equal(error.cause, failedDownload);
      assert.match(error.message, /capri-1.0.0.tar.gz \(HTTP 404\)/u);
      assert.match(error.message, /same release.*next to the Setup .exe and retry/u);
      return true;
    },
  );
  assert.deepEqual(visited, [target, undefined]);
});

test(
  'a rejected character archive preserves the previous application source',
  {
    skip: process.platform !== 'win32',
  },
  async ({ mock }) => {
    const target = folder();
    const release = folder();
    const [johnny] = localJohnny.revisions;
    writeJsonAtomic(path.join(target, '.capri-install.json'), {
      schemaVersion: 1,
      productId: 'capri.desktop',
      installId: randomUUID(),
      root: target,
      version: '1.3.1',
    });
    const core = path.join(target, 'config/core.json');
    writeJsonAtomic(core, { fixture: 'previous application' });
    writeFileSync(path.join(release, johnny.artifact.file), 'damaged archive fixture');
    // The pinned public download is tried after a damaged sidecar.
    mock.method(
      globalThis,
      'fetch',
      async () => new Response('damaged pinned download', { headers: { 'content-length': '23' } }),
    );
    const previous = process.env.CAPRI_SETUP_LAUNCHER;
    process.env.CAPRI_SETUP_LAUNCHER = path.join(release, 'fake-setup.exe');
    try {
      await assert.rejects(
        install(
          {
            ...request(target),
            schemaVersion: 2,
            characterId: 'johnny',
            characterRevision: johnny.revision,
            characterSha256: johnny.artifact.sha256,
          },
          {
            sourceRoot: root,
            nodeExecutable: process.execPath,
            hardware,
            free: () => 512 * 2 ** 30,
            register: false,
            execute: () => assert.fail('A rejected character may not install the application'),
          },
        ),
        /archive|checksum|size/iu,
      );
      assert.deepEqual(JSON.parse(readFileSync(core, 'utf8')), { fixture: 'previous application' });
      assert.equal(openCharacterStore(target).snapshot().active, null);
    } finally {
      if (previous === undefined) delete process.env.CAPRI_SETUP_LAUNCHER;
      else process.env.CAPRI_SETUP_LAUNCHER = previous;
    }
  },
);

test(
  'resumable dependency downloads reject existing hard-linked or dangling-link partials before any request or write',
  { skip: process.platform !== 'win32' },
  async () => {
    const bytes = Buffer.from('reviewed download bytes'),
      sha256 = digest(bytes);
    for (const kind of ['hardlink', 'dangling']) {
      const base = folder(),
        cache = path.join(base, 'downloads'),
        outside = path.join(base, 'outside.dat');
      mkdirSync(cache);
      const partial = path.join(cache, sha256 + '.zip.part');
      if (kind === 'hardlink') {
        writeFileSync(outside, 'old');
        linkSync(outside, partial);
      } else symlinkSync(outside, partial, 'file');
      let requests = 0;
      await assert.rejects(
        fetchArtifact(
          {
            url: 'https://github.com/ollama/ollama/releases/download/fixture/runtime.zip',
            sha256,
            bytes: bytes.length,
          },
          cache,
          {
            pauseFile: path.join(base, 'pause'),
            fetchImpl: async () => {
              requests++;
              return new Response(bytes);
            },
          },
        ),
        /filesystem links/,
      );
      assert.equal(requests, 0);
      if (kind === 'hardlink') assert.equal(readFileSync(outside, 'utf8'), 'old');
      else assert.equal(existsSync(outside), false);
    }
  },
);

test('installer manifests match reviewed runtimes, hardware profiles and all interface languages', () => {
  assert.ok(profilesAgree(spec));
  const upstream = json(path.join(root, 'config/upstream-lock.json'));
  for (const name of ['node', 'llama', 'uv'])
    assert.equal(spec.artifacts[name].version, upstream[name].version);
  assert.equal(spec.artifacts.llama.sha256, upstream.llama.windowsArchiveSha256);
  assert.equal(
    spec.artifacts.electron.version,
    json(path.join(root, 'package.json')).devDependencies.electron,
  );
  assert.equal(
    spec.artifacts.electron.sha256,
    json(path.join(root, 'node_modules/electron/checksums.json'))[
      'electron-v' + spec.artifacts.electron.version + '-win32-x64.zip'
    ],
  );
  const ui = json(path.join(root, 'apps/shared/interface-locales.json')).locales;
  assert.deepEqual(
    json(path.join(root, 'config/installer-languages.json')),
    Object.values(ui).map(({ id, nativeName }) => ({ id, nativeName })),
  );
  const text = json(path.join(root, 'config/installer-text.json'));
  assert.deepEqual(Object.keys(text.en), Object.keys(text.ru));
  assert.deepEqual(Object.keys(text.en.stages), Object.keys(text.ru.stages));
});

test('desktop readiness requires the actual runtime, not just its npm package', () => {
  const target = folder(),
    base = path.join(target, 'node_modules/electron');
  writeJsonAtomic(path.join(base, 'package.json'), { version: spec.artifacts.electron.version });
  assert.equal(electronBundleReady(base), false);
  extractElectronFixture(target);
  assert.equal(electronBundleReady(base, spec.artifacts.electron.version), true);
  assert.equal(electronBundleReady(base, '0.0.1'), false);
  unlinkSync(path.join(base, 'dist/resources.pak'));
  assert.equal(electronBundleReady(base), false);
});
test('installer rejects source roots, unrelated files, filesystem links and mismatched repairs', () => {
  assert.throws(() => validateTarget(root, root, '0.3.0'), /cannot/);
  assert.throws(() => validateTarget(path.dirname(root), root, '0.3.0'), /cannot/);
  const target = folder();
  writeFileSync(path.join(target, 'private.txt'), 'do not overwrite');
  assert.throws(() => validateTarget(target, root, '0.3.0'), /unrelated/);
  writeJsonAtomic(path.join(target, '.capri-install.json'), {
    schemaVersion: 1,
    productId: 'capri.desktop',
    root: target,
    installId: randomUUID(),
    version: '0.3.0',
  });
  assert.equal(validateTarget(target, root, '0.3.0'), target);
  assert.equal(validateTarget(target, root, '0.4.0'), target);
  assert.throws(() => validateTarget(target, root, '0.2.0'), /newer/);
  const linked = path.join(folder(), 'link');
  symlinkSync(target, linked, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => validateTarget(linked, root, '0.3.0'), /links/);
  assert.equal(readFileSync(path.join(target, 'private.txt'), 'utf8'), 'do not overwrite');
});
test('installer requires explicit consent, sufficient resources and supported language/voice combinations', () => {
  const context = { sourceRoot: root, version: '0.3.0', hardware, freeBytes: 100 * 2 ** 30 },
    input = request(path.join(folder(), 'new'));
  assert.throws(() => validateRequest({ ...input, acceptLicense: false }, context), /acceptance/);
  assert.throws(() => validateRequest({ ...input, router: 'yes' }, context), /option/);
  assert.throws(() => validateRequest(input, { ...context, freeBytes: 1 }), /free space/);
  assert.throws(
    () => validateRequest({ ...input, interfaceLanguage: 'invented' }, context),
    /language/,
  );
  assert.throws(
    () =>
      validateRequest(
        { ...input, voicePack: folder() },
        { ...context, hardware: { ...hardware, gpus: [] } },
      ),
    /NVIDIA/,
  );
  const plan = validateRequest(input, context);
  assert.equal(plan.languages.speech, 'off');
  assert.equal(plan.languages.recognition, 'off');
});

test('Setup accepts RX 9070 GRE for Chatterbox on Windows 11 and uses the ROCm estimate', () => {
  const voicePack = folder();
  const input = { ...request(path.join(folder(), 'new')), voiceMode: 'bundled', voicePack };
  const context = { sourceRoot: root, version: '1.2.3', hardware, freeBytes: 100 * 2 ** 30 };
  const radeon = (name, osRelease = '10.0.26100') => ({
    ...context,
    hardware: {
      ...hardware,
      platform: 'win32',
      osRelease,
      gpus: [{ name, vendor: 'amd', memoryKind: 'dedicated', vramMiB: 12288 }],
    },
  });
  const detected = radeon('AMD Radeon RX 9070 GRE');
  const plan = validateRequest(input, detected);
  const estimate = estimateInstallStorage(input, { hardware: detected.hardware, rocmVoice: true });
  assert.equal(plan.voiceMode, 'bundled');
  assert.equal(plan.requiredBytes, estimate.requiredBytes);
  assert.throws(() => validateRequest(input, radeon('AMD Radeon RX 9070 GRE', '10.0.19045')), {
    code: 'CAPRI_VOICE_ROCM_WINDOWS_UNSUPPORTED',
  });
  assert.throws(() => validateRequest(input, radeon('AMD Radeon RX 9070 GRE Mobile')), {
    code: 'CAPRI_VOICE_ROCM_GPU_UNSUPPORTED',
  });
  const rx7600 = radeon('AMD Radeon RX 7600 XT');
  assert.throws(() => validateRequest({ ...input, conversationLanguage: 'fr' }, rx7600), {
    code: 'CAPRI_VOICE_ROCM_GPU_UNSUPPORTED',
  });
  assert.equal(
    validateRequest(
      { ...input, conversationLanguage: 'fr', voiceMode: 'qwen', voicePack: '' },
      rx7600,
    ).voiceMode,
    'qwen',
  );
});
test('dependency downloads verify bytes and checksum, reuse verified cache and reject hostile redirects', async () => {
  const bytes = Buffer.from('approved dependency fixture'),
    info = { url: 'https://nodejs.org/fixture.zip', bytes: bytes.length, sha256: digest(bytes) };
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return new Response(bytes, { headers: { 'content-length': String(bytes.length) } });
  };
  const target = folder(),
    file = await fetchArtifact(info, target, { fetchImpl });
  assert.equal(await fileHash(file), info.sha256);
  await fetchArtifact(info, target, { fetchImpl });
  assert.equal(calls, 1);
  await assert.rejects(
    fetchArtifact({ ...info, sha256: '0'.repeat(64) }, folder(), { fetchImpl }),
    /checksum/,
  );
  await assert.rejects(
    fetchArtifact(info, folder(), {
      fetchImpl: async () =>
        new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/private' } }),
    }),
    /Unapproved/,
  );
  for (const url of [
    'file:///secret',
    'https://github.com.evil.example/file',
    'https://name:secret@github.com/file',
  ])
    assert.throws(() => artifactUrl(url), /Unapproved/);
});
test('cancellation never promotes a partial dependency to the verified cache', async () => {
  const signal = new AbortController(),
    bytes = Buffer.from('complete'),
    info = { url: 'https://nodejs.org/fixture.zip', bytes: bytes.length, sha256: digest(bytes) },
    target = folder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, 2));
      setTimeout(() => signal.abort(new Error('cancel fixture')), 25);
    },
    cancel() {},
  });
  await assert.rejects(
    fetchArtifact(info, target, {
      signal: signal.signal,
      fetchImpl: async () => new Response(stream),
    }),
  );
  assert.equal(existsSync(path.join(target, info.sha256 + '.zip')), false);
  assert.equal(existsSync(path.join(target, info.sha256 + '.zip.part')), false);
});
test(
  'installation rejects an insufficient disk probe before writing or running dependencies',
  { skip: process.platform !== 'win32' },
  async () => {
    const target = path.join(folder(), 'disk-space-install');
    const events = [];
    let probes = 0;
    await assert.rejects(
      install(request(target), {
        sourceRoot: root,
        nodeExecutable: process.execPath,
        hardware,
        free: (selected) => {
          assert.equal(selected, target);
          probes++;
          return 0;
        },
        emit: (event) => events.push(event),
        execute: async () => assert.fail('Disk guard must run before runtime commands'),
        download: async () => assert.fail('Disk guard must run before downloads'),
      }),
      { code: 'CAPRI_DISK_SPACE' },
    );
    assert.equal(probes, 1);
    assert.equal(existsSync(target), false);
    assert.deepEqual(events, []);
  },
);

test('voice pack imports only approved files, checks hashes and rejects path escapes', () => {
  const source = folder(),
    destination = folder(),
    model = { repository: 'fixture', revision: 'pinned' };
  const adapter = Buffer.from('adapter'),
    wav = Buffer.from('reference');
  mkdirSync(path.join(source, 'references'));
  writeFileSync(path.join(source, 'adapter.safetensors'), adapter);
  writeFileSync(path.join(source, 'references/neutral.wav'), wav);
  writeJsonAtomic(path.join(source, 'adapter.json'), {});
  const profile = {
    schemaVersion: 1,
    id: 'voice-fixture',
    engine: 'chatterbox-turbo',
    language: 'en',
    baseModel: model,
    adapter: 'adapter.safetensors',
    adapterConfig: 'adapter.json',
    adapterSha256: digest(adapter),
    references: { neutral: { file: 'references/neutral.wav', sha256: digest(wav) } },
  };
  writeJsonAtomic(path.join(source, 'voice-profile.json'), profile);
  writeFileSync(path.join(source, 'private-notes.txt'), 'must not copy');
  const relative = importVoicePack(source, destination, model);
  assert.equal(existsSync(path.join(destination, relative, 'private-notes.txt')), false);
  writeFileSync(path.join(source, 'adapter.safetensors'), 'corrupt');
  assert.throws(() => validateVoicePack(source, model), /checksum/);
  writeJsonAtomic(path.join(source, 'voice-profile.json'), { ...profile, adapter: '../escape' });
  assert.throws(() => validateVoicePack(source, model), /filenames/);
});
test('service-port selection avoids occupied and already reserved ports', async () => {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const used = server.address().port,
      reserved = new Set([used + 1]),
      free = await findFreePort(used, reserved);
    assert.ok(free > used + 1);
    assert.ok(reserved.has(free));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
test('installer child cancellation terminates its own command with bounded diagnostics', async () => {
  const controller = new AbortController();
  const running = runCommand(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
    signal: controller.signal,
    timeoutMs: 10000,
  });
  setTimeout(() => controller.abort(new Error('cancel owned child')), 100);
  await assert.rejects(running, /cancel owned child/);
  await assert.rejects(
    runCommand('capri-missing-executable-fixture', [], { timeoutMs: 1000 }),
    /ENOENT/,
  );
});

const fixturePortrait = {
  name: 'Portraits/fixture.png',
  bytes: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=',
    'base64',
  ),
};

async function stageCharacterFixture(target, entry, mock) {
  const [revision] = entry.revisions;
  const file = revision.artifact.file;
  const archive = path.join(target, '.runtime/character-artifacts', file);
  mkdirSync(path.dirname(archive), { recursive: true });
  const artifact = await exportCharacterArchive(archive, [
    {
      name: 'pack.json',
      bytes: Buffer.from(
        JSON.stringify({
          schemaVersion: 1,
          id: entry.id,
          directory: entry.directory,
          revision: revision.revision,
          kind: 'art',
          rigFormat: entry.id === 'johnny' ? 'mesh-3d-v1' : 'sprite-2d-v1',
          rig: 'Rig/rig.json',
          portrait: fixturePortrait.name,
          personality: 'Personality/default.md',
          voiceCatalog: 'voice-catalog.json',
        }),
      ),
    },
    { name: 'Rig/rig.json', bytes: Buffer.from('{}') },
    { name: 'Personality/default.md', bytes: Buffer.from('Installer character fixture') },
    { name: 'voice-catalog.json', bytes: Buffer.from('{}') },
    fixturePortrait,
  ]);
  // Pin the fixture for this test so Setup still verifies the actual archive and its inventory.
  mock.property(revision, 'artifact', { ...revision.artifact, ...artifact });
  return archive;
}

async function transactionFixture({
  fail = false,
  cancel = false,
  cancelModels = false,
  missingEmbedding = false,
  voiceLanguage = '',
  damageAvatar = false,
  selectedCharacter = damageAvatar ? 'capri' : '',
  characterMock,
  readOnlySource = false,
  damagedLlama = false,
  inferenceMode,
  modelSource,
  voiceMode,
  includedReference = false,
  repairReference = false,
  addRecognitionLater = false,
  previousVoice,
  gpuName,
  llamaState,
  failLlamaPromotion = false,
  missingLlamaWindowsLibraries = false,
  failStop = false,
  failRegistration = false,
  selectedProfile,
  languageDeviceChoice,
  languageUpgrade,
  routerFailure,
  russianAdapter,
} = {}) {
  const qwen = voiceMode === 'qwen' || voiceMode === 'qwen-ru';
  const target = folder(),
    controller = new AbortController(),
    events = [],
    modelCommands = [];
  const selectedEntry = setupCharacterCatalog.characters.find(({ id }) => id === selectedCharacter);
  const selection = selectedEntry?.revisions[0];
  const characterArchive =
    selection && (await stageCharacterFixture(target, selectedEntry, characterMock));
  if (selectedCharacter === 'johnny') {
    const store = openCharacterStore(target, { catalog: setupCharacterCatalog });
    const installed = { characterId: selectedCharacter, revision: selection.revision };
    await store.install(installed, { acceptDownload: true, archive: characterArchive });
    await store.activate(installed);
  }
  const characterFolder =
    selection &&
    path.join(target, 'Characters', selectedEntry.directory, 'revisions', selection.revision);
  writeJsonAtomic(path.join(target, '.capri-install.json'), {
    schemaVersion: 1,
    productId: 'capri.desktop',
    root: target,
    installId: randomUUID(),
    version: selectedCharacter === 'johnny' ? '1.4.1' : '0.3.0',
  });
  const previousModel = {
    model: 'capri-qwen3.5:2b',
    upstreamModel: 'qwen3.5:2b',
    resourceProfile: 'balanced',
    gatewayPort: 19876,
    ollamaPort: 19877,
    contextTokens: 65536,
  };
  if (selectedProfile) writeJsonAtomic(path.join(target, 'config/core.local.json'), previousModel);
  const languageFile = path.join(target, 'data/desktop/languages.json');
  if (languageUpgrade)
    writeJsonAtomic(languageFile, { schemaVersion: 1, settings: languageUpgrade.previous });
  const previousDevices = { language: 'auto', voice: 'cuda:0:1234567890abcdef' };
  if (languageDeviceChoice) saveModelDevices(target, previousDevices);
  const canary = path.join(target, 'data/workspace/memory.md');
  mkdirSync(path.dirname(canary), { recursive: true });
  writeFileSync(canary, 'private memory canary');
  const replaced = path.join(target, 'tools/setup/python-runtime.ps1');
  if (readOnlySource) {
    mkdirSync(path.dirname(replaced), { recursive: true });
    writeFileSync(replaced, 'old managed source fixture');
    chmodSync(replaced, 0o444);
  }
  const bundle = path.join(target, '.runtime', spec.artifacts.llama.directory);
  const exe = path.join(bundle, 'llama-server.exe');
  const extractLlama = (destination = bundle) => {
    mkdirSync(destination, { recursive: true });
    for (const name of LLAMA_VULKAN_FILES)
      writeFileSync(path.join(destination, name), 'fixture llama.cpp runtime');
  };
  extractLlama();
  const receiptFile = path.join(target, '.runtime/installer/llama.json');
  const files = {};
  for (const name of LLAMA_VULKAN_FILES) files[name] = await fileHash(path.join(bundle, name));
  writeJsonAtomic(receiptFile, {
    sha256: spec.artifacts.llama.sha256,
    executableSha256: await fileHash(exe),
    files,
  });
  const previousReceipt = readFileSync(receiptFile, 'utf8');
  const plugin = path.join(bundle, 'ggml-vulkan.dll');
  if (damagedLlama) unlinkSync(plugin);
  if (llamaState === 'corrupt') writeFileSync(plugin, 'corrupt Vulkan backend');
  if (llamaState === 'empty') writeFileSync(plugin, '');
  if (llamaState === 'stale') {
    writeFileSync(plugin, 'corrupt Vulkan backend');
    writeFileSync(path.join(bundle, 'stale-backend.dll'), 'legacy file');
  }
  let voicePack = '';
  let oldVoiceConfig;
  const upstream = json(path.join(root, 'config/voice-upstream.json'));
  const cachedVoice = path.join(target, 'data/speech/bundled-voice');
  const referenceArchive = path.join(target, '.runtime/verified-reference-fixture.zip');
  const multilingualCalls = [];
  const speechSetupCalls = [];
  let runtimeDownloads = 0;
  if (voiceLanguage) {
    voicePack = folder();
    const adapter = Buffer.from('adapter fixture'),
      wav = Buffer.from('reference fixture');
    mkdirSync(path.join(voicePack, 'references'));
    writeFileSync(path.join(voicePack, 'adapter.safetensors'), adapter);
    writeFileSync(path.join(voicePack, 'references/neutral.wav'), wav);
    writeJsonAtomic(path.join(voicePack, 'adapter.json'), {});
    writeJsonAtomic(path.join(voicePack, 'voice-profile.json'), {
      schemaVersion: 1,
      id: includedReference || repairReference ? 'capri-en-v1' : 'language-fixture',
      engine: 'chatterbox-turbo',
      language: 'en',
      baseModel: upstream.model,
      adapter: 'adapter.safetensors',
      adapterConfig: 'adapter.json',
      adapterSha256: digest(adapter),
      references: { neutral: { file: 'references/neutral.wav', sha256: digest(wav) } },
    });
  }
  if (repairReference) {
    mkdirSync(path.dirname(cachedVoice), { recursive: true });
    cpSync(voicePack, cachedVoice, { recursive: true });
    writeFileSync(path.join(cachedVoice, 'references/neutral.wav'), 'damaged cached reference');
    const exported = path.join(target, BUNDLED_VOICE_PROFILE);
    mkdirSync(exported, { recursive: true });
    writeFileSync(path.join(exported, 'voice-profile.json'), 'damaged exported profile');
  }
  if (previousVoice) {
    const oldPack = folder();
    cpSync(voicePack, oldPack, { recursive: true });
    const oldUpstream = { ...upstream };
    delete oldUpstream.bundledPack;
    oldVoiceConfig = {
      upstream: oldUpstream,
      adapter: { rank: 8, alpha: previousVoice === 'different' ? 8 : 16 },
    };
    writeJsonAtomic(path.join(oldPack, 'adapter.json'), oldVoiceConfig);
    importVoicePack(oldPack, target, upstream.model);
    writeJsonAtomic(path.join(voicePack, 'adapter.json'), {
      upstream,
      adapter: { rank: 8, alpha: 16 },
    });
  }
  if (russianAdapter) copyRussianVoicePack(russianAdapter, path.join(voicePack, 'russian'));
  for (const name of voiceLanguage && !qwen ? ['uv', 'git'] : ['uv']) {
    const executable = path.join(
      target,
      '.runtime',
      name,
      name === 'uv' ? 'uv.exe' : 'cmd/git.exe',
    );
    mkdirSync(path.dirname(executable), { recursive: true });
    writeFileSync(executable, 'fixture executable - never executed');
    writeJsonAtomic(path.join(target, '.runtime/installer', name + '.json'), {
      sha256: spec.artifacts[name].sha256,
      executableSha256: await fileHash(executable),
    });
  }
  const execute = async (file, args, options) => {
    assert.equal(options.env.OPENCLAW_GATEWAY_TOKEN, undefined);
    if (args.at(-1) === 'stop' && failStop) throw Error('fixture stop failure');
    if (
      failRegistration &&
      args.some((arg) => arg.endsWith('/register.ps1') || arg.endsWith('\\register.ps1'))
    )
      throw Error('fixture registration failure');
    if (args.some((arg) => arg.endsWith('setup-voice-training.ps1'))) {
      options.output('Downloading torch (2.4GiB)');
      options.output(
        JSON.stringify({
          capriFileTransfer: 'torch.whl',
          received: 9,
          total: 30,
          stageFraction: 0.2,
        }),
      );
    }
    if (args.some((arg) => arg.endsWith('setup-request-router.ps1'))) {
      speechSetupCalls.push('router');
      if (routerFailure)
        throw Object.assign(new Error('Component exited ' + routerFailure.exitCode), routerFailure);
    }
    if (args.some((arg) => arg.endsWith('setup-qwen-tts.ps1'))) {
      assert.ok(args.includes('-DependenciesOnly'));
      speechSetupCalls.push('qwen-dependencies');
    }
    if (args.includes('integrations.voice_runtime.qwen_provision')) {
      assert.equal(file, path.join(target, '.runtime/qwen-tts-venv/Scripts/python.exe'));
      assert.equal(args.includes('--russian'), voiceMode === 'qwen-ru');
      speechSetupCalls.push('qwen-weights');
    }
    if (args.some((arg) => /setup-(voice-training|multilingual-voice)\.ps1$/.test(arg)))
      assert.equal(
        options.timeoutMs,
        8 * 60 * 60 * 1000,
        'Slow speech downloads need more than one hour',
      );
    if (args.includes('--version') && path.basename(file) === 'llama-server.exe') {
      assert.equal(options.timeoutMs, 10000);
      if (missingLlamaWindowsLibraries)
        throw Object.assign(new Error('fixture Windows loader failure'), { exitCode: 0xc0000135 });
    }
    if (args.includes('setup') || args.includes('doctor'))
      assert.equal(options.timeoutMs, 60 * 60 * 1000, 'Local setup keeps its original deadline');
    if (args.some((arg) => arg.endsWith('archive.ps1'))) {
      const destination = args[args.indexOf('-Destination') + 1];
      if (repairReference && args.includes(referenceArchive)) {
        cpSync(voicePack, destination, { recursive: true });
        return;
      }
      if (destination === path.join(target, 'node_modules/electron/dist')) {
        extractElectronFixture(target);
        return;
      }
      assert.ok(damagedLlama || llamaState);
      assert.ok(destination.startsWith(path.join(target, '.runtime/installer/staging') + path.sep));
      extractLlama(destination);
    }
    if (args.includes('ci')) {
      if (fail) throw new Error('network fixture failure');
      for (const name of ['electron', 'openclaw'])
        writeJsonAtomic(path.join(target, 'node_modules', name, 'package.json'), {
          name,
          version: spec.artifacts.electron.version,
        });
      if (cancel) controller.abort(new Error('cancel transaction fixture'));
      if (damageAvatar) {
        const damaged = Buffer.from(fixturePortrait.bytes);
        damaged[0] ^= 0xff;
        writeFileSync(path.join(characterFolder, fixturePortrait.name), damaged);
      }
    }
    if (args.includes('setup'))
      writeJsonAtomic(path.join(target, 'config/core.local.json'), {
        model: 'capri-qwen3.5:2b',
        resourceProfile: 'balanced',
      });
    if (args.includes('models')) {
      if (languageDeviceChoice)
        assert.deepEqual(readModelDevices(target), {
          schemaVersion: 1,
          ...previousDevices,
          language: inferenceMode === 'api' ? previousDevices.language : languageDeviceChoice,
        });
      modelCommands.push(args.slice(args.indexOf('models') + 1));
      if (selectedProfile) {
        const selected = spec.profiles.find((profile) => profile.id === selectedProfile);
        assert.equal(
          json(path.join(target, 'config/core.local.json')).upstreamModel,
          selected.model,
        );
      }
      if (cancelModels) controller.abort(new Error('cancel embedding fixture'));
      writeJsonAtomic(path.join(target, 'data/model-inventory.json'), {
        models: missingEmbedding
          ? []
          : [
              { name: 'capri-embed:latest' },
              ...(selectedProfile
                ? [{ name: json(path.join(target, 'config/core.local.json')).model }]
                : []),
            ],
      });
    }
    if (args.some((arg) => arg.endsWith('setup-multilingual-voice.ps1')))
      multilingualCalls.push(args.slice(args.indexOf('-Language')));
  };
  const running = install(
    {
      ...request(target),
      ...(selection && {
        schemaVersion: 2,
        characterId: selectedCharacter,
        characterRevision: selection.revision,
        characterSha256: selection.artifact.sha256,
      }),
      ...(routerFailure && { router: true }),
      voicePack: (includedReference && voiceMode !== 'bundled') || repairReference ? '' : voicePack,
      ...(includedReference ? { bundledVoicePack: voicePack } : {}),
      ...(repairReference ? { bundledVoicePack: cachedVoice } : {}),
      ...(voiceMode ? { voiceMode } : {}),
      conversationLanguage: languageUpgrade?.conversation ?? (voiceLanguage || 'en'),
      ...(inferenceMode ? { inferenceMode, downloadModels: true } : {}),
      ...(languageDeviceChoice && { languageDevice: languageDeviceChoice }),
      ...(modelSource ? { modelSource, downloadModels: true } : {}),
      ...(selectedProfile
        ? {
            profile: selectedProfile,
            downloadModels: true,
            inferenceMode: 'local',
            modelSource: 'catalog',
          }
        : {}),
    },
    {
      sourceRoot: root,
      nodeExecutable: process.execPath,
      free: () => 1024 ** 4,
      signal: controller.signal,
      emit: (event) => events.push(event),
      execute,
      hardware: gpuName
        ? {
            ...hardware,
            gpus: [{ name: gpuName, vendor: 'amd', memoryKind: 'dedicated', vramMiB: 12282 }],
          }
        : qwen
          ? { ...hardware, gpus: [] }
          : hardware,
      register: failRegistration,
      renameRuntime: (from, to) => {
        if (
          failLlamaPromotion &&
          from.startsWith(path.join(target, '.runtime/installer/staging') + path.sep)
        )
          throw new Error('fixture promotion failure');
        renameSync(from, to);
      },
      download: async (selected, _folder, { progress }) => {
        if (selected.sha256 === spec.artifacts.electron.sha256)
          return path.join(target, '.runtime/electron-fixture.zip');
        if (repairReference && selected.sha256 === upstream.bundledPack.sha256) {
          progress({ received: selected.bytes, total: selected.bytes });
          return referenceArchive;
        }
        assert.ok(damagedLlama || llamaState);
        assert.equal(selected.sha256, spec.artifacts.llama.sha256);
        progress({ received: selected.bytes, total: selected.bytes });
        runtimeDownloads++;
        return path.join(target, '.runtime/verified-archive-fixture.zip');
      },
    },
  );
  if (failStop) {
    await assert.rejects(running, /recovery could not finish/i);
    assert.equal(existsSync(path.join(target, '.runtime/installer/setup-active.json')), true);
    assert.equal(readFileSync(canary, 'utf8'), 'private memory canary');
    assert.equal(
      events.some(({ type }) => type === 'complete'),
      false,
    );
    return;
  }
  if (failRegistration) {
    await assert.rejects(running, /files were installed and verified/i);
    assert.equal(existsSync(path.join(target, '.runtime/installer/setup-active.json')), false);
    assert.equal(
      json(path.join(target, '.capri-install.json')).version,
      json(path.join(root, 'package.json')).version,
    );
    assert.equal(readFileSync(canary, 'utf8'), 'private memory canary');
    return;
  }
  if (missingLlamaWindowsLibraries) {
    await assert.rejects(running, /0xC0000135.*Microsoft Visual C\+\+ Redistributable/);
    const state = json(path.join(target, '.runtime/installer/state.json'));
    assert.equal(state.steps.ollama.status, 'failed');
    assert.deepEqual(modelCommands, []);
    assert.deepEqual(json(path.join(target, 'config/core.local.json')), previousModel);
    assert.equal(readFileSync(canary, 'utf8'), 'private memory canary');
    assert.equal(
      events.some(({ type }) => type === 'complete'),
      false,
    );
    return;
  }
  if (damageAvatar) {
    await assert.rejects(running, {
      code: 'CHARACTER_INVALID_ARCHIVE',
      message: 'Character asset checksum mismatch',
    });
    assert.equal(
      json(path.join(target, '.runtime/installer/state.json')).steps.verify.status,
      'failed',
    );
  } else if (missingEmbedding)
    await assert.rejects(running, /A required model is not ready: capri-embed/);
  else if (fail || cancel || cancelModels || failLlamaPromotion) await assert.rejects(running);
  else await running;
  if (routerFailure) {
    assert.ok(speechSetupCalls.includes('router'));
    const complete = events.find((event) => event.type === 'complete');
    assert.equal(
      complete?.routerNativeLibraryUnavailable,
      routerFailure.exitCode === 22 || undefined,
    );
    assert.equal(complete?.routerNetworkUnavailable, routerFailure.exitCode === 23 || undefined);
    assert.equal(json(path.join(target, 'config/request-router.json')).enabled, false);
  }
  if (selectedProfile) {
    const local = json(path.join(target, 'config/core.local.json'));
    if (cancelModels) assert.deepEqual(local, previousModel);
    else {
      assert.equal(local.resourceProfile, selectedProfile);
      assert.equal(local.gatewayPort, previousModel.gatewayPort);
      assert.equal(local.contextTokens, previousModel.contextTokens);
    }
  }
  assert.equal(readFileSync(canary, 'utf8'), 'private memory canary');
  if (languageUpgrade)
    assert.deepEqual(
      json(languageFile).settings,
      cancelModels ? languageUpgrade.previous : languageUpgrade.expected,
    );
  if (languageDeviceChoice)
    assert.deepEqual(readModelDevices(target), {
      schemaVersion: 1,
      ...previousDevices,
      language:
        cancelModels || inferenceMode === 'api' ? previousDevices.language : languageDeviceChoice,
    });
  const state = json(path.join(target, '.runtime/installer/state.json'));
  if (state.status === 'complete' && voiceLanguage && !qwen) {
    const voiceActivities = events.filter(
      (event) => event.type === 'activity' && event.step === 'voice-runtime',
    );
    assert(voiceActivities.some((event) => event.action === 'installDependencies'));
    assert.deepEqual(voiceActivities.at(-1), {
      type: 'activity',
      step: 'voice-runtime',
      action: 'downloadRuntime',
      component: 'PyTorch',
    });
    assert(
      events.some(
        (event) =>
          event.type === 'download' &&
          event.step === 'voice-runtime' &&
          event.file === 'torch.whl' &&
          event.received === 9 &&
          event.total === 30 &&
          event.stageFraction === 0.2,
      ),
    );
  }
  assert.equal(
    state.status,
    cancel || cancelModels
      ? 'cancelled'
      : fail || damageAvatar || missingEmbedding || failLlamaPromotion
        ? 'failed'
        : 'complete',
  );
  assert.equal(existsSync(path.join(target, '.runtime/installer/install.lock.json')), false);
  assert.equal(
    events.some((event) => event.type === 'complete'),
    !(fail || cancel || cancelModels || damageAvatar || missingEmbedding || failLlamaPromotion),
  );
  if (
    !fail &&
    !cancel &&
    !cancelModels &&
    !damageAvatar &&
    !missingEmbedding &&
    !failLlamaPromotion
  ) {
    assert.deepEqual(modelCommands, [selectedProfile ? [] : ['--embedding-only']]);
    assert.equal(state.steps.models.status, 'complete');
    assert.equal(
      events.some((event) => event.type === 'stage' && event.step === 'models'),
      true,
    );
    assert.deepEqual(json(path.join(target, 'data/model-inventory.json')).models, [
      { name: 'capri-embed:latest' },
      ...(selectedProfile
        ? [{ name: json(path.join(target, 'config/core.local.json')).model }]
        : []),
    ]);
    assert.equal(json(path.join(target, 'config/request-router.json')).enabled, !routerFailure);
    assert.equal(speechSetupCalls[0], 'router');
    if (previousVoice) {
      const active = json(path.join(target, 'config/companion-voice.json')).profileDir;
      assert.deepEqual(
        json(path.join(target, BUNDLED_VOICE_PROFILE, 'adapter.json')),
        oldVoiceConfig,
      );
      if (previousVoice === 'different') {
        assert.match(active, /^data\/speech\/voice-pack-revisions\/capri-en-v1-/);
        assert.equal(json(path.join(target, active, 'adapter.json')).adapter.alpha, 16);
      } else assert.equal(active, BUNDLED_VOICE_PROFILE);
      validateVoicePack(path.join(target, active), upstream.model);
    }
    if (qwen) {
      assert.deepEqual(speechSetupCalls, ['router', 'qwen-dependencies', 'qwen-weights']);
      assert.deepEqual(json(path.join(target, 'data/speech/voice-selections.json')), {
        schemaVersion: 1,
        languages: {
          [voiceLanguage]:
            voiceMode === 'qwen-ru' ? 'qwen3-tts-1.7b-capri-ru' : 'qwen3-tts-0.6b-base',
        },
      });
      assert.equal(
        json(path.join(target, 'data/desktop/languages.json')).settings.speech,
        'follow',
      );
      if (includedReference) {
        validateVoicePack(
          path.join(target, 'data/speech/bundled-voice'),
          json(path.join(root, 'config/voice-upstream.json')).model,
        );
        const profileDir = json(path.join(target, 'config/companion-voice.json')).profileDir;
        assert.equal(profileDir, 'data/voices/capri/en/exports/capri-en-v1');
        validateVoicePack(
          path.join(target, profileDir),
          json(path.join(root, 'config/voice-upstream.json')).model,
        );
      }
      if (repairReference) {
        const profile = path.join(target, BUNDLED_VOICE_PROFILE);
        validateVoicePack(profile, upstream.model);
        const parent = path.dirname(profile);
        const backup = readdirSync(parent).find((name) => name.startsWith('capri-en-v1.backup-'));
        assert.ok(backup);
        assert.equal(
          readFileSync(path.join(parent, backup, 'voice-profile.json'), 'utf8'),
          'damaged exported profile',
        );
      }
      if (russianAdapter)
        validateRussianVoicePack(path.join(target, 'data/speech/bundled-voice/russian'));
    }
    assert.equal(
      events.find((event) => event.type === 'complete').modelsReady,
      Boolean(selectedProfile),
    );
    assert.equal(existsSync(path.join(target, ACTIVE_AVATAR_CATALOG)), false);
    const store = openCharacterStore(target);
    const current = store.resolveActive();
    assert.equal(current?.characterId ?? '', selectedCharacter);
    if (selection) {
      assert.equal(current.revision, selection.revision);
      assert.equal(current.inventorySha256, selection.artifact.inventorySha256);
      assert.deepEqual(
        readFileSync(path.join(current.root, fixturePortrait.name)),
        fixturePortrait.bytes,
      );
      assert.deepEqual(
        json(path.join(target, 'data/characters.json')).installed.map(
          ({ characterId, voiceId }) => ({
            characterId,
            voiceId,
          }),
        ),
        [{ characterId: selectedCharacter, voiceId: undefined }],
      );
    }
    if (inferenceMode === 'api') {
      assert.deepEqual(modelCommands, [['--embedding-only']]);
      assert.deepEqual(json(path.join(target, 'data/desktop/inference-api.json')), {
        setupRequired: true,
      });
      assert.equal(existsSync(path.join(target, 'data/secrets/inference-api.json')), false);
    }
    if (modelSource === 'huggingface') {
      assert.deepEqual(modelCommands, [['--embedding-only']]);
      assert.equal(json(path.join(target, 'config/core.local.json')).modelSetupRequired, true);
      assert.equal(events.find((event) => event.type === 'complete').modelSetupRequired, true);
      assert.equal(existsSync(path.join(target, 'data/desktop/inference-api.json')), false);
    }
  }
  if (voiceLanguage && !fail && !cancel && !cancelModels && !missingEmbedding)
    assert.deepEqual(multilingualCalls, qwen ? [] : [['-Language', voiceLanguage]]);
  if (readOnlySource) {
    assert.equal(
      readFileSync(replaced, 'utf8'),
      fail
        ? 'old managed source fixture'
        : readFileSync(path.join(root, 'tools/setup/python-runtime.ps1'), 'utf8'),
    );
    const backups = path.join(target, '.runtime/installer/backups');
    assert.ok(
      readdirSync(backups).some((id) => {
        const backup = path.join(backups, id, 'tools/setup/python-runtime.ps1');
        return existsSync(backup) && readFileSync(backup, 'utf8') === 'old managed source fixture';
      }),
    );
  }
  assert.equal(runtimeDownloads, damagedLlama || llamaState ? 1 : 0);
  if (addRecognitionLater) {
    const calls = [];
    const identity = path.join(target, '.capri-install.json');
    assert.equal(json(identity).previousReleaseTag, '0.3.0');
    await install(
      { ...request(target), recognition: true, reuseDependencies: true },
      {
        sourceRoot: root,
        hardware,
        register: false,
        free: () => 1024 ** 4,
        nodeExecutable: process.execPath,
        execute: async (...args) => {
          calls.push(args[1]);
          return execute(...args);
        },
        download: async () => assert.fail('Existing bundled runtimes should be reused'),
      },
    );
    assert.ok(calls.some((args) => args.includes('ls') && args.includes('--offline')));
    assert.equal(
      calls.some((args) => args.includes('ci')),
      false,
    );
    assert.ok(calls.some((args) => args.some((arg) => arg.endsWith('setup-streaming-asr.ps1'))));
    assert.equal(json(languageFile).settings.recognition, 'follow');
    assert.equal(json(identity).previousReleaseTag, '0.3.0');
    assert.equal(readFileSync(canary, 'utf8'), 'private memory canary');
  }
  if (failLlamaPromotion) {
    assert.equal(readFileSync(plugin, 'utf8'), 'corrupt Vulkan backend');
    assert.equal(readFileSync(receiptFile, 'utf8'), previousReceipt);
  } else if (runtimeDownloads) {
    const receipt = json(receiptFile);
    for (const name of LLAMA_VULKAN_FILES)
      assert.equal(receipt.files[name], await fileHash(path.join(bundle, name)));
    assert.equal(existsSync(path.join(bundle, 'stale-backend.dll')), false);
  }
}

test(
  'repeat setup adds recognition to a text installation and reuses the core',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ addRecognitionLater: true }),
);

test(
  'NVIDIA and Radeon installations use the same pinned llama.cpp distribution',
  { skip: process.platform !== 'win32' },
  async () => {
    await transactionFixture({ gpuName: 'AMD Radeon RX 7900 XTX', damagedLlama: true });
    await transactionFixture({ gpuName: 'AMD Radeon RX 6400', inferenceMode: 'api' });
    await transactionFixture({ damagedLlama: true });
  },
);
test(
  'repair restores a missing llama.cpp Vulkan backend even when the executable receipt is valid',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ damagedLlama: true }),
);
test(
  'installation transaction preserves private data and distinguishes deferred models from readiness',
  { skip: process.platform !== 'win32' },
  () => transactionFixture(),
);

test(
  'deferred local installation cannot complete without its mandatory memory embedding',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ missingEmbedding: true }),
);

test(
  'deferred local embedding cancellation never reports installation success',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ cancelModels: true }),
);
test(
  'API installation downloads only memory embeddings and defers API credentials until first launch',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ inferenceMode: 'api' }),
);
test(
  'Hugging Face installation defers the local model, downloads embeddings and opens model setup',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ modelSource: 'huggingface' }),
);
test(
  'repair replaces a read-only managed script, retaining its backup and private memory',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ readOnlySource: true }),
);
test(
  'a failed dependency install rolls back Setup source replacement',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ fail: true, readOnlySource: true }),
);
test(
  'an unverified Setup shutdown retains the interrupted-installation receipt',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ failStop: true }),
);
test(
  'a shell registration failure follows verification and preserves the committed Setup',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ failRegistration: true }),
);
test(
  'installation transaction never reports success after a failed component',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ fail: true }),
);

test(
  'installation verifies artwork even when voice and model downloads are disabled',
  { skip: process.platform !== 'win32' },
  (t) => transactionFixture({ damageAvatar: true, characterMock: t.mock }),
);
test(
  'Setup installs and activates only the confirmed character art',
  { skip: process.platform !== 'win32' },
  (t) => transactionFixture({ selectedCharacter: 'capri', characterMock: t.mock }),
);
test(
  'installation transaction persists cancellation without losing private data',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ cancel: true }),
);

test(
  'selected voice language is passed through setup so Russian does not require Chinese resources',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ voiceLanguage: 'ru' }),
);
test(
  'Setup repairs a bundled voice install across both metadata-only and real ID conflicts',
  { skip: process.platform !== 'win32' },
  async () => {
    for (const previousVoice of ['archive changed', 'different'])
      await transactionFixture({
        voiceLanguage: 'ru',
        voiceMode: 'bundled',
        includedReference: true,
        previousVoice,
      });
  },
);
test(
  'a CPU-only installation provisions Hugging Face speech and enables it only for the chosen language',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ voiceLanguage: 'ru', voiceMode: 'qwen', inferenceMode: 'api' }),
);

test(
  'CPU Qwen setup uses its separately supplied reference without selecting a Chatterbox pack',
  { skip: process.platform !== 'win32' },
  () =>
    transactionFixture({
      voiceLanguage: 'en',
      voiceMode: 'qwen',
      inferenceMode: 'api',
      includedReference: true,
    }),
);
test(
  'an upgrade restores Qwen voice when the cached and exported references are damaged',
  { skip: process.platform !== 'win32' },
  () =>
    transactionFixture({
      voiceLanguage: 'en',
      voiceMode: 'qwen',
      inferenceMode: 'api',
      repairReference: true,
    }),
);
test(
  'Russian LoRA setup provisions Russian assets and persists the correct voice selection',
  { skip: process.platform !== 'win32' || !process.env.CAPRI_VERIFICATION_RUSSIAN_VOICE_PACK },
  () =>
    transactionFixture({
      voiceLanguage: 'ru',
      voiceMode: 'qwen-ru',
      inferenceMode: 'api',
      includedReference: true,
      russianAdapter: process.env.CAPRI_VERIFICATION_RUSSIAN_VOICE_PACK,
    }),
);
test(
  'repair atomically replaces corrupted, empty and stale llama.cpp backend files',
  { skip: process.platform !== 'win32' },
  async () => {
    for (const llamaState of ['empty', 'corrupt', 'stale'])
      await transactionFixture({ llamaState });
  },
);
test(
  'failed llama.cpp promotion restores the previous backend and receipt',
  { skip: process.platform !== 'win32' },
  () => transactionFixture({ llamaState: 'corrupt', failLlamaPromotion: true }),
);
test(
  'a missing included reference is rejected before installing dependencies',
  { skip: process.platform !== 'win32' },
  async () => {
    const target = folder();
    const context = {
      sourceRoot: root,
      version: json(path.join(root, 'package.json')).version,
      hardware,
    };
    assert.throws(
      () =>
        validateRequest({ ...request(target), bundledVoicePack: 'relative-reference' }, context),
      /included voice reference needs an absolute folder/,
    );
    await assert.rejects(
      install(
        {
          ...request(target),
          voiceMode: 'qwen',
          bundledVoicePack: path.join(target, 'missing-reference'),
        },
        {
          sourceRoot: root,
          nodeExecutable: process.execPath,
          free: () => 1024 ** 4,
          hardware,
          execute: async () =>
            assert.fail('Invalid reference must fail before any runtime command'),
        },
      ),
      /existing exported voice-pack folder/,
    );
    assert.equal(existsSync(path.join(target, '.capri-install.json')), false);
  },
);

test('only one installation transaction can own a folder at a time', () => {
  const cache = folder(),
    release = installationLock(cache);
  assert.throws(() => installationLock(cache), /Another installation/);
  release();
  const second = installationLock(cache);
  second();
});

test(
  'an empty voice folder produces an actionable error and prevents all installation work',
  { skip: process.platform !== 'win32' },
  async () => {
    const source = path.join(folder(), 'пустой голос');
    mkdirSync(source);
    const expected = (code) => (error) => error.code === code && !error.message.includes('ENOENT');
    assert.throws(() => validateVoicePack(source, {}), expected('VOICE_PACK_PROFILE_MISSING'));
    assert.throws(
      () => validateVoicePack(path.join(source, 'missing'), {}),
      expected('VOICE_PACK_FOLDER_MISSING'),
    );
    const target = path.join(folder(), 'install'),
      events = [];
    let commands = 0;
    await assert.rejects(
      install(
        { ...request(target), voicePack: source },
        {
          sourceRoot: root,
          nodeExecutable: process.execPath,
          free: () => 1024 ** 4,
          hardware,
          register: false,
          emit: (event) => events.push(event),
          execute: async () => {
            commands++;
          },
        },
      ),
      expected('VOICE_PACK_PROFILE_MISSING'),
    );
    assert.equal(commands, 0);
    assert.deepEqual(events, []);
    assert.equal(existsSync(target), false);
  },
);

test(
  'a fresh install runs its real postinstall without a preinstalled runtime and configures only a verified owned runtime',
  { skip: process.platform !== 'win32' },
  async () => {
    const target = path.join(folder(), 'новая установка'),
      events = [];
    const llama = path.join(target, '.runtime', spec.artifacts.llama.directory, 'llama-server.exe');
    const inherited = process.env.CAPRI_LLAMA_PATH;
    process.env.CAPRI_LLAMA_PATH = path.join(target, 'inherited-missing.exe');
    let postinstallPassed = false,
      downloaded = false,
      embeddingPrepared = false;
    try {
      await install(request(target), {
        sourceRoot: root,
        nodeExecutable: process.execPath,
        free: () => 1024 ** 4,
        hardware,
        register: false,
        emit: (event) => events.push(event),
        download: async (artifact) => {
          if (artifact.sha256 === spec.artifacts.electron.sha256)
            return path.join(target, 'electron-fixture.zip');
          if (artifact.sha256 === spec.artifacts.uv.sha256)
            return path.join(target, 'uv-fixture.zip');
          assert.equal(artifact.sha256, spec.artifacts.llama.sha256);
          assert.ok(postinstallPassed);
          downloaded = true;
          return path.join(target, 'fixture-archive.zip');
        },
        execute: async (file, args, options) => {
          if (args.includes('ci')) {
            assert.equal(existsSync(llama), false);
            assert.equal(options.env.CAPRI_LLAMA_PATH, undefined);
            // Exercise the actual pinned compatibility patcher, not a mocked
            // lifecycle exit. Only its reviewed dependency files are needed.
            const patches = json(path.join(root, 'integrations/openclaw-compat/patches.json'));
            for (const name of ['package.json', ...patches.patches.map((patch) => patch.file)]) {
              const destination = path.join(target, 'node_modules/openclaw', name);
              mkdirSync(path.dirname(destination), { recursive: true });
              copyFileSync(path.join(root, 'node_modules/openclaw', name), destination);
            }
            const security = json(path.join(root, 'config/dependency-security-patches.json'));
            for (const name of new Set(
              security.targets.flatMap((target) => [target.packageFile, target.file]),
            )) {
              const destination = path.join(target, name);
              mkdirSync(path.dirname(destination), { recursive: true });
              copyFileSync(path.join(root, name), destination);
            }
            writeJsonAtomic(path.join(target, 'node_modules/electron/package.json'), {
              name: 'electron',
              version: spec.artifacts.electron.version,
            });
            const result = spawnSync(
              process.execPath,
              ['packages/runtime/bin/patch-openclaw.mjs'],
              {
                cwd: target,
                env: options.env,
                encoding: 'utf8',
                windowsHide: true,
                timeout: 10000,
              },
            );
            assert.equal(result.status, 0, result.stderr);
            // Even a stray invalid runtime override must not affect this
            // source-only installation hook.
            const standalone = spawnSync(
              process.execPath,
              ['packages/runtime/bin/patch-openclaw.mjs'],
              {
                cwd: target,
                env: { ...options.env, CAPRI_LLAMA_PATH: path.join(target, 'missing.exe') },
                encoding: 'utf8',
                windowsHide: true,
                timeout: 10000,
              },
            );
            assert.equal(standalone.status, 0, standalone.stderr);
            postinstallPassed = true;
          } else if (args.some((arg) => arg.endsWith('archive.ps1'))) {
            if (args[args.indexOf('-Destination') + 1] === path.join(target, '.runtime/uv')) {
              const uv = path.join(target, '.runtime/uv/uv.exe');
              mkdirSync(path.dirname(uv), { recursive: true });
              writeFileSync(uv, 'owned UV fixture');
              return;
            }
            if (
              args[args.indexOf('-Destination') + 1] ===
              path.join(target, 'node_modules/electron/dist')
            ) {
              extractElectronFixture(target);
              return;
            }
            assert.ok(downloaded);
            assert.equal(options.env.CAPRI_LLAMA_PATH, undefined);
            const staged = args[args.indexOf('-Destination') + 1];
            mkdirSync(staged, { recursive: true });
            for (const name of LLAMA_VULKAN_FILES)
              writeFileSync(path.join(staged, name), 'owned backend fixture');
          } else if (args.includes('setup')) {
            assert.equal(options.env.CAPRI_LLAMA_PATH, llama);
            assert.equal(
              json(path.join(target, '.runtime/installer/llama.json')).executableSha256,
              await fileHash(llama),
            );
            writeJsonAtomic(path.join(target, 'config/core.local.json'), {
              model: 'capri-qwen3.5:2b',
              resourceProfile: 'balanced',
            });
          } else if (args.includes('models')) {
            assert.deepEqual(args.slice(args.indexOf('models') + 1), ['--embedding-only']);
            assert.equal(options.env.CAPRI_LLAMA_PATH, llama);
            writeJsonAtomic(path.join(target, 'data/model-inventory.json'), {
              models: [{ name: json(path.join(target, 'config/core.json')).embeddingModel }],
            });
            embeddingPrepared = true;
          }
        },
      });
      assert.ok(postinstallPassed && downloaded);
      assert.equal(embeddingPrepared, true);
      assert.ok(electronBundleReady(path.join(target, 'node_modules/electron')));
      assert.equal(
        readFileSync(path.join(target, 'node_modules/electron/path.txt'), 'utf8'),
        'electron.exe',
      );
      const completed = events
        .filter((event) => event.type === 'stage-complete')
        .map((event) => event.step);
      assert.ok(completed.indexOf('dependencies') < completed.indexOf('ollama'));
      assert.ok(completed.indexOf('ollama') < completed.indexOf('configuration'));
      assert.equal(json(path.join(target, '.runtime/installer/state.json')).status, 'complete');
    } finally {
      if (inherited === undefined) delete process.env.CAPRI_LLAMA_PATH;
      else process.env.CAPRI_LLAMA_PATH = inherited;
    }
  },
);

test(
  'upgrade applies the newly selected model before downloading it and preserves ports and context',
  { skip: process.platform !== 'win32' },
  async () => {
    await transactionFixture({ selectedProfile: 'quality' });
  },
);

test(
  'Setup reports missing Windows libraries before downloads and preserves the installed model',
  { skip: process.platform !== 'win32' },
  async () => {
    await transactionFixture({ selectedProfile: 'quality', missingLlamaWindowsLibraries: true });
  },
);

test(
  'a native ONNX loader failure leaves an upgraded installation usable without the optional classifier',
  { skip: process.platform !== 'win32' },
  async () => {
    await transactionFixture({
      routerFailure: { exitCode: 22, outputTail: 'CAPRI_ROUTER_NATIVE_LIBRARY_UNAVAILABLE' },
    });
  },
);

test(
  'Setup completes in API mode when the optional request encoder exhausts network retries',
  { skip: process.platform !== 'win32' },
  async () => {
    await transactionFixture({
      inferenceMode: 'api',
      routerFailure: { exitCode: 23, outputTail: 'CAPRI_ROUTER_NETWORK_UNAVAILABLE' },
    });
    await assert.rejects(
      transactionFixture({
        inferenceMode: 'api',
        routerFailure: { exitCode: 23, outputTail: 'Model download checksum mismatch' },
      }),
      /Component exited 23/,
    );
  },
);

test(
  'interrupted upgrade model download restores the previously selected model',
  { skip: process.platform !== 'win32' },
  async () => {
    await transactionFixture({ selectedProfile: 'quality', cancelModels: true });
  },
);

test(
  'installer applies CPU before preparing models and retains the voice device',
  { skip: process.platform !== 'win32' },
  async () => {
    await transactionFixture({ languageDeviceChoice: 'cpu' });
  },
);

test(
  'installer does not overwrite a device in API mode and restores it on cancellation',
  { skip: process.platform !== 'win32' },
  async () => {
    await transactionFixture({ languageDeviceChoice: 'cpu', inferenceMode: 'api' });
    await transactionFixture({ languageDeviceChoice: 'cpu', cancelModels: true });
  },
);

const englishSettings = {
  interface: 'en',
  conversation: 'en',
  customConversation: '',
  recognition: 'auto',
  speech: 'en',
  autoDetect: true,
};
const russianUpgrade = {
  previous: englishSettings,
  conversation: 'ru',
  expected: { ...englishSettings, interface: 'ru', conversation: 'ru', speech: 'follow' },
};

test(
  'upgrade persists Russian conversation and interface selections while keeping automatic recognition',
  { skip: process.platform !== 'win32' },
  async () => {
    await transactionFixture({ languageUpgrade: russianUpgrade });
  },
);

test(
  'upgrading a non-Capri character retains the chosen spoken voice mode',
  { skip: process.platform !== 'win32' },
  async (t) => {
    for (const speech of ['follow', 'en', 'off']) {
      const previous = { ...englishSettings, speech };
      await t.test(speech, (voiceTest) =>
        transactionFixture({
          selectedCharacter: 'johnny',
          characterMock: voiceTest.mock,
          languageUpgrade: {
            previous,
            conversation: 'en',
            expected: { ...previous, interface: 'ru' },
          },
        }),
      );
    }
  },
);

test(
  'interrupted upgrade leaves the previous conversation and interface languages intact',
  { skip: process.platform !== 'win32' },
  async () => {
    await transactionFixture({ languageUpgrade: russianUpgrade, cancelModels: true });
  },
);

test(
  'an upgrade can retain a custom conversation language from the app',
  { skip: process.platform !== 'win32' },
  async () => {
    const previous = {
      ...englishSettings,
      conversation: 'custom',
      customConversation: 'Esperanto',
      speech: 'off',
    };
    await transactionFixture({
      languageUpgrade: {
        previous,
        conversation: 'custom',
        expected: { ...previous, interface: 'ru' },
      },
    });
  },
);

test('installer accepts BETA model choices with finite disk estimates and enforces system RAM', () => {
  for (const id of [
    'gemma4-e2b',
    'ministral-3-3b',
    'lfm3-1.7b-qad',
    'lfm3-1.7b',
    'lfm3-vl-2b',
    'qwen4-35b-a3b',
  ]) {
    const input = { ...request(folder()), profile: id, downloadModels: true };
    const context = { sourceRoot: root, version: '0.4.5', hardware, freeBytes: 100 * 2 ** 30 };
    const plan = validateRequest(input, context);
    const model = spec.profiles.find((row) => row.id === id);
    assert.equal(model.experimental, true);
    assert.ok(model.recommendedVramGiB > 0);
    assert.equal(plan.profile, id);
    assert.equal(plan.requiredBytes, estimateInstallStorage(input).requiredBytes);
    if (id === 'qwen4-35b-a3b') {
      const deferred = estimateInstallStorage({ ...input, downloadModels: false });
      assert.equal(
        estimateInstallStorage(input).downloadBytes - deferred.downloadBytes,
        26612994336,
      );
      assert.equal(plan.requiredBytes - deferred.requiredBytes, 26612994336);
    }
    assert.throws(() => validateRequest(input, { ...context, freeBytes: 1 }), /space/);
    assert.throws(
      () =>
        validateRequest(input, { ...context, hardware: { ...hardware, ramBytes: 6 * 2 ** 30 } }),
      /RAM/,
    );
    assert.equal(
      validateRequest(input, { ...context, hardware: { ...hardware, gpus: [] } }).profile,
      id,
    );
  }
});

test('installer disk guard counts only the bytes remaining in a split model download', () => {
  const target = folder();
  const input = { ...request(target), profile: 'qwen4-35b-a3b', downloadModels: true };
  const context = { sourceRoot: root, version: '1.4.0', hardware };
  const clean = validateRequest(input, context).requiredBytes;
  writeJsonAtomic(path.join(target, '.capri-install.json'), {
    schemaVersion: 1,
    productId: 'capri.desktop',
    root: target,
    installId: randomUUID(),
    version: '1.4.0',
  });
  const { extraWeights } = json(path.join(root, 'config/llama-models.json'))['qwen4:35b-a3b'];
  const blobs = path.join(target, 'data/models/blobs');
  mkdirSync(blobs, { recursive: true });
  writeFileSync(
    path.join(blobs, 'sha256-' + extraWeights[0].sha256 + '.partial'),
    Buffer.alloc(32),
  );
  assert.throws(() => validateRequest(input, { ...context, freeBytes: clean - 33 }), /space/);
  assert.equal(
    validateRequest(input, { ...context, freeBytes: clean - 32 }).requiredBytes,
    clean - 32,
  );
});

test('installer disk guard reuses installed speech models and pinned environments for API upgrades', () => {
  const target = folder();
  const home = folder();
  const write = (base, relative, contents = 'fixture') => {
    const file = path.join(base, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, contents);
    return file;
  };
  const sized = (relative, bytes) => truncateSync(write(target, relative), bytes);
  const fixture = (name) => json(path.join(root, 'config', name + '.json'));
  const environment = (directory, requirements, name, version) => {
    write(home, requirements, `${name}==${version}\n`);
    const base = `.runtime/${directory}`;
    write(target, `${base}/pyvenv.cfg`, 'version_info = 3.11.17\n');
    write(target, `${base}/Scripts/python.exe`);
    write(target, `${base}/Lib/site-packages/${name}-${version}.dist-info/METADATA`);
  };
  write(
    target,
    '.capri-install.json',
    JSON.stringify({
      schemaVersion: 1,
      productId: 'capri.desktop',
      root: target,
      installId: randomUUID(),
      version: '1.4.0',
    }),
  );
  write(target, '.runtime/python/cpython-3.11.17-windows-x86_64-none/python.exe');
  environment('asr-venv', 'config/asr-requirements.lock.txt', 'sherpa_onnx', '1.13.8');
  environment('router-venv', 'config/router-requirements.lock.txt', 'onnxruntime', '1.26.0');
  environment(
    'voice-training-venv',
    'config/requirements-voice-training.lock',
    'torch',
    '2.6.0+cu124',
  );
  write(
    target,
    '.runtime/voice-runtime.json',
    JSON.stringify({
      profile: 'legacy',
      backend: 'cu124',
      torch: '2.6.0+cu124',
    }),
  );
  for (const [directory, name] of [
    ['data/speech/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8', 'asr-model-upstream'],
    ['data/speech/silero-vad-v5', 'asr-vad-upstream'],
    ['data/models/request-router/minilm-int8', 'request-router-upstream'],
  ])
    for (const { file, bytes } of Object.values(fixture(name).files))
      sized(`${directory}/${file}`, bytes);
  for (const [file, { bytes }] of Object.entries(fixture('voice-model-download').files))
    sized(`data/speech/chatterbox-turbo/${file}`, bytes);
  for (const { digest, size } of fixture('llama-models')['bge-m3:latest'].layers)
    sized(`data/models/blobs/${digest.replace(':', '-')}`, size);

  const input = {
    ...request(target),
    recognition: true,
    inferenceMode: 'api',
    voicePack: home,
    voiceMode: 'bundled',
  };
  const context = {
    sourceRoot: home,
    version: '1.4.0',
    hardware,
    freeBytes: Math.floor(6.76 * 2 ** 30),
  };
  const plan = validateRequest(input, context);
  assert.deepEqual(plan.speechPackages, {
    asr: true,
    router: true,
    qwen: false,
    voiceProfile: 'legacy',
  });
  assert.throws(
    () => validateRequest({ ...input, repair: true, reuseDependencies: false }, context),
    /free space/,
  );
  assert.throws(() => validateRequest({ ...input, target: folder() }, context), /free space/);
  unlinkSync(
    path.join(
      target,
      '.runtime/voice-training-venv/Lib/site-packages/torch-2.6.0+cu124.dist-info/METADATA',
    ),
  );
  assert.throws(() => validateRequest(input, context), /free space/);
});

test('API selection ignores a local model profile and its RAM and disk requirements', () => {
  const input = { ...request(folder()), profile: 'quality', downloadModels: true };
  const context = {
    sourceRoot: root,
    version: '0.4.6',
    hardware: { ...hardware, ramBytes: 8 * 2 ** 30, gpus: [] },
    freeBytes: 8 * 2 ** 30,
  };
  assert.throws(() => validateRequest(input, context), /RAM/);
  const plan = validateRequest({ ...input, inferenceMode: 'api' }, context);
  assert.equal(plan.downloadModels, false);
  assert.equal(plan.profile, 'minimal');
  assert.throws(() => validateRequest({ ...input, inferenceMode: null }, context), /source/);
});

test('CPU model requirements apply even with VRAM or a saved CPU selection', () => {
  const target = folder();
  const input = { ...request(target), profile: 'desktop' };
  const context = {
    sourceRoot: root,
    version: '1.2.0',
    hardware: { ...hardware, ramBytes: 16 * 2 ** 30 },
  };
  assert.equal(validateRequest(input, context).languageDevice, undefined);
  assert.equal(
    validateRequest({ ...input, languageDevice: 'auto' }, context).languageDevice,
    'auto',
  );
  assert.throws(() => validateRequest({ ...input, languageDevice: 'cpu' }, context), /24 GiB RAM/);
  assert.throws(
    () => validateRequest({ ...input, languageDevice: 'fake' }, context),
    /language model device/,
  );
  writeJsonAtomic(path.join(target, '.capri-install.json'), {
    schemaVersion: 1,
    productId: 'capri.desktop',
    root: target,
    installId: randomUUID(),
    version: '1.1.2',
  });
  writeJsonAtomic(path.join(target, 'config/core.local.json'), { acceleration: 'cpu' });
  assert.throws(() => validateRequest(input, context), /24 GiB RAM/);
  saveModelDevices(target, { language: 'cpu', voice: 'auto' });
  assert.throws(() => validateRequest(input, context), /24 GiB RAM/);
  assert.throws(() => validateRequest({ ...input, languageDevice: '' }, context), /24 GiB RAM/);
  assert.equal(validateRequest({ ...input, languageDevice: 'auto' }, context).profile, 'desktop');
  assert.equal(
    validateRequest({ ...input, inferenceMode: 'api', languageDevice: 'cpu' }, context)
      .languageDevice,
    undefined,
  );
});

test('Setup retains known recognition model choices and keeps legacy requests automatic', () => {
  const input = { ...request(folder()), recognition: true };
  const context = { sourceRoot: root, version: '1.4.2', hardware };
  const legacy = validateRequest(input, context);
  assert.equal(legacy.asrModel, undefined);
  const parakeet = validateRequest({ ...input, asrModel: 'parakeet-tdt-0.6b-v2' }, context);
  assert.equal(parakeet.requiredBytes, legacy.requiredBytes);
  assert.equal(parakeet.asrModel, 'parakeet-tdt-0.6b-v2');
  const nano = validateRequest({ ...input, asrModel: 'cohere-transcribe-2.0-nano' }, context);
  const full = validateRequest({ ...input, asrModel: 'cohere-transcribe-2.0' }, context);
  assert.equal(nano.asrModel, 'cohere-transcribe-2.0-nano');
  assert.equal(full.asrModel, 'cohere-transcribe-2.0');
  assert.ok(full.requiredBytes > nano.requiredBytes && nano.requiredBytes > legacy.requiredBytes);
  const skipped = { ...input, recognition: false, asrModel: nano.asrModel };
  assert.equal(validateRequest(skipped, context).asrModel, undefined);
  assert.deepEqual(
    estimateInstallStorage(skipped),
    estimateInstallStorage({ ...skipped, asrModel: 'auto' }),
  );
  assert.throws(
    () => validateRequest({ ...input, asrModel: '../other' }, context),
    /recognition model/,
  );
});

test('download totals sum selected components independently of the disk-space reserve', () => {
  const base = { inferenceMode: 'api', profile: 'quality', conversationLanguage: 'ru' };
  const text = estimateInstallStorage(base);
  assert.deepEqual(
    text,
    estimateInstallStorage({ ...base, profile: 'minimal', downloadModels: true }),
  );
  const asr = estimateInstallStorage({ ...base, recognition: true });
  const router = estimateInstallStorage({ ...base, router: false });
  const voice = estimateInstallStorage({ ...base, voicePack: true });
  const all = estimateInstallStorage({ ...base, recognition: true, router: true, voicePack: true });
  assert.ok(
    asr.downloadBytes >
      estimateInstallStorage({ ...base, recognition: true, conversationLanguage: 'en' })
        .downloadBytes,
  );
  assert.deepEqual(router, text);
  assert.ok(voice.downloadBytes > text.downloadBytes);
  assert.ok(all.downloadBytes < 14 * 2 ** 30);
  assert.ok(all.requiredBytes > all.downloadBytes);
  assert.equal(all.downloadBytes, asr.downloadBytes + voice.downloadBytes - text.downloadBytes);
});

test('deferred local storage includes the same mandatory memory embedding as API and Hugging Face', () => {
  const base = {
    inferenceMode: 'local',
    profile: 'balanced',
    conversationLanguage: 'en',
    downloadModels: false,
  };
  const deferred = estimateInstallStorage(base);
  assert.deepEqual(deferred, estimateInstallStorage({ ...base, inferenceMode: 'api' }));
  assert.deepEqual(deferred, estimateInstallStorage({ ...base, modelSource: 'huggingface' }));
  const full = estimateInstallStorage({ ...base, downloadModels: true });
  const profile = spec.profiles.find(({ id }) => id === base.profile);
  const textModelBytes = json(path.join(root, 'config/qwen-download-sizes.json')).models[
    profile.model
  ];
  assert.equal(full.downloadBytes - deferred.downloadBytes, textModelBytes);
  assert.equal(full.requiredBytes - deferred.requiredBytes, textModelBytes);
});

test('Hugging Face selection skips the stock model while retaining optional component budgets', () => {
  const input = {
    ...request(folder()),
    inferenceMode: 'local',
    modelSource: 'huggingface',
    profile: 'quality',
    downloadModels: true,
  };
  const context = {
    sourceRoot: root,
    version: '0.4.6',
    hardware: { ...hardware, ramBytes: 8 * 2 ** 30, gpus: [] },
    freeBytes: 8 * 2 ** 30,
  };
  const plan = validateRequest(input, context);
  assert.equal(plan.inferenceMode, 'local');
  assert.equal(plan.modelSource, 'huggingface');
  assert.equal(plan.modelSetupRequired, true);
  assert.equal(plan.downloadModels, false);
  assert.equal(plan.profile, 'minimal');
  assert.equal(plan.router, true);
  const qwen = validateRequest(
    { ...input, voiceMode: 'qwen' },
    { ...context, freeBytes: 32 * 2 ** 30 },
  );
  assert.equal(qwen.voiceMode, 'qwen');
  const russian = { ...input, voiceMode: 'qwen-ru', conversationLanguage: 'ru' };
  assert.equal(
    validateRequest(russian, { ...context, freeBytes: 32 * 2 ** 30 }).voiceMode,
    'qwen-ru',
  );
  assert.throws(
    () => validateRequest({ ...russian, conversationLanguage: 'en' }, context),
    /does not support/,
  );
  assert.ok(
    estimateInstallStorage(russian).downloadBytes >
      estimateInstallStorage({ ...russian, voiceMode: 'qwen' }).downloadBytes,
  );
  assert.throws(
    () => validateRequest({ ...input, voiceMode: 'qwen', conversationLanguage: 'tr' }, context),
    /does not support/,
  );
  const text = estimateInstallStorage(input);
  assert.deepEqual(text, estimateInstallStorage({ ...input, downloadModels: false }));
  assert.deepEqual(text, estimateInstallStorage({ ...input, inferenceMode: 'api' }));
  assert.ok(
    estimateInstallStorage({ ...input, recognition: true }).downloadBytes > text.downloadBytes,
  );
  assert.ok(
    estimateInstallStorage({ ...input, voicePack: true }).downloadBytes > text.downloadBytes,
  );
  assert.throws(
    () => validateRequest({ ...input, modelSource: 'remote-code' }, context),
    /catalog/,
  );
  assert.throws(() => validateRequest({ ...input, modelSource: null }, context), /catalog/);
});

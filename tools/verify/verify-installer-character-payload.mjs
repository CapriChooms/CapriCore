// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  readSync,
  readdirSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from '../../packages/runtime/src/host/paths.mjs';

if (process.platform !== 'win32') throw new Error('Use Windows to verify the Setup executable.');
const [exe, ...options] = process.argv.slice(2);
if (!exe || path.extname(exe).toLowerCase() !== '.exe' || options.some((arg) => arg !== '--johnny'))
  throw new Error(
    'Usage: node tools/verify/verify-installer-character-payload.mjs <Setup.exe> [--johnny]',
  );
const expectJohnny = options.includes('--johnny');
const parent = path.join(root, '.runtime/installer-character-payload');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'setup-'));
const isolated = path.join(folder, 'isolated-launcher');
mkdirSync(isolated);
const launcher = path.join(isolated, path.basename(exe));
copyFileSync(path.resolve(exe), launcher);
assert.deepEqual(readdirSync(isolated), [path.basename(exe)], 'Setup must work without sidecars');

function run(file, args) {
  const child = spawnSync(file, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 90000,
  });
  if (child.error) throw child.error;
  assert.equal(child.status, 0, [file, child.stdout, child.stderr].join('\n'));
  return child.stdout.trim();
}

const source = path.join(folder, 'payload');
run(launcher, ['--extract-only', source]);
const load = (file) => import(pathToFileURL(path.join(source, file)).href);
const [
  { verifySetupPayload },
  { validateRequest },
  { install },
  { fileHash },
  { setupCharacterCatalog, setupCharacterArchive },
  { openCharacterStore },
  { characterVoiceBinding },
  { ELECTRON_RUNTIME_FILES },
  { LLAMA_VULKAN_FILES },
] = await Promise.all([
  load('packages/installer/src/payload.mjs'),
  load('packages/installer/src/policy.mjs'),
  load('packages/installer/src/engine.mjs'),
  load('packages/installer/src/download.mjs'),
  load('packages/installer/src/character-selection.mjs'),
  load('packages/characters/src/store.mjs'),
  load('packages/characters/src/voice-binding.mjs'),
  load('packages/runtime/src/host/electron-bundle.mjs'),
  load('packages/runtime/src/host/llama-bundle.mjs'),
]);
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const { version } = json(path.join(source, 'package.json'));
const { tag } = json(path.join(source, 'config/release.json'));
const { artifacts } = json(path.join(source, 'config/installer.json'));
const { embeddingModel } = json(path.join(source, 'config/core.json'));
const bundled = path.join(source, '.bundled-characters');
const artifactFiles = [];
await verifySetupPayload(source);

const characters = ['capri', ...(expectJohnny ? ['johnny'] : [])].map((id) =>
  setupCharacterCatalog.characters.find((character) => character.id === id),
);
for (const character of characters) {
  assert.ok(character, 'The packaged catalog is missing the selected character');
  for (const { artifact } of [character.revisions[0], ...character.voices]) {
    const file = path.join(bundled, artifact.file);
    assert.ok(existsSync(file), 'The isolated executable did not include ' + artifact.file);
    assert.equal(statSync(file).size, artifact.bytes);
    assert.equal(await fileHash(file), artifact.sha256);
    artifactFiles.push({ file: artifact.file, bytes: artifact.bytes, sha256: artifact.sha256 });
  }
}
assert.deepEqual(
  readdirSync(bundled)
    .filter((file) => file.endsWith('.tar.gz'))
    .sort(),
  artifactFiles.map(({ file }) => file).sort(),
  'Unexpected character archives were embedded',
);

const estimateScript = path.join(folder, 'estimate.ps1');
writeFileSync(
  estimateScript,
  String.raw`
param([string]$SourceRoot,[string]$ReleaseTag,[string]$Target)
$ErrorActionPreference='Stop'
. (Join-Path $SourceRoot 'packages/installer/windows/common.ps1')
. (Join-Path $SourceRoot 'packages/installer/windows/character-options.ps1')
$capri=Get-CapriSetupCharacterCatalog $SourceRoot $ReleaseTag | Where-Object {$_.id -eq 'capri'}
$voices=@(Get-CapriSetupStockVoice $capri 'bundled';Get-CapriSetupStockVoice $capri 'qwen-ru')
@{
    character=Get-CapriSetupCharacterEstimate $capri $Target
    voices=@($voices | ForEach-Object {Get-CapriSetupCharacterEstimate $_ $Target})
} | ConvertTo-Json -Compress -Depth 4
`,
);
function nativeEstimates(target) {
  return JSON.parse(
    run('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      estimateScript,
      '-SourceRoot',
      source,
      '-ReleaseTag',
      tag,
      '-Target',
      target,
    ]),
  );
}

const hardware = {
  ramBytes: 32 * 2 ** 30,
  cpuThreads: 8,
  gpus: [{ name: 'GPU fixture', vendor: 'nvidia', memoryKind: 'dedicated', vramMiB: 8192 }],
};
const request = (target, character) => ({
  schemaVersion: 2,
  target,
  characterId: character.id,
  characterRevision: character.revisions[0].revision,
  characterSha256: character.revisions[0].artifact.sha256,
  profile: 'balanced',
  interfaceLanguage: 'en',
  conversationLanguage: 'en',
  recognition: false,
  router: false,
  downloadModels: false,
  voiceMode: 'off',
  voicePack: '',
  desktopShortcut: false,
  startMenuShortcut: false,
  acceptLicense: true,
  acceptDownloads: true,
});
const write = (target, relative, body) => {
  const file = path.join(target, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
};
const previous = {
  version: '1.3.2',
  profile: 'Previous Capri profile',
  transcript: [{ role: 'user', text: 'My historical conversation stays' }],
};
function legacy(target) {
  const installId = randomUUID();
  write(target, '.capri-install.json', {
    schemaVersion: 1,
    productId: 'capri.desktop',
    installId,
    root: target,
    version: previous.version,
  });
  write(target, 'data/workspace/PERSONALITY.md', previous.profile);
  write(target, 'data/desktop/transcript.json', previous.transcript);
  return installId;
}

function toggleFirstByte(file) {
  const fd = openSync(file, 'r+');
  try {
    const first = Buffer.alloc(1);
    assert.equal(readSync(fd, first, 0, 1, 0), 1);
    first[0] ^= 0xff;
    assert.equal(writeSync(fd, first, 0, 1, 0), 1);
  } finally {
    closeSync(fd);
  }
}

async function installWithoutExternalComponents(selected) {
  const target = selected.target;
  const events = [];
  const voiceRuntime = [];
  const englishJohnny = selected.characterId === 'johnny' && selected.voiceMode === 'bundled';
  const russianJohnny = selected.characterId === 'johnny' && selected.voiceMode === 'qwen-ru';
  await install(selected, {
    sourceRoot: source,
    nodeExecutable: process.execPath,
    hardware: russianJohnny ? { ...hardware, gpus: [] } : hardware,
    free: () => 512 * 2 ** 30,
    register: false,
    emit: (event) => events.push(event),
    download: async (artifact) => {
      const downloads = [artifacts.electron.sha256, artifacts.llama.sha256];
      if (englishJohnny || russianJohnny) downloads.push(artifacts.uv.sha256);
      if (englishJohnny) downloads.push(artifacts.git.sha256);
      assert.ok(downloads.includes(artifact.sha256));
      return path.join(folder, 'external-component-fixture.zip');
    },
    execute: async (program, args, { cwd }) => {
      assert.equal(cwd, target);
      if (args.length === 1 && args[0] === '--version') {
        assert.equal(
          program,
          path.join(target, '.runtime', artifacts.llama.directory, 'llama-server.exe'),
        );
        return;
      }
      if (args[0].endsWith('npm-cli.js') && args[1] === 'ci') {
        write(target, 'node_modules/electron/package.json', {
          version: artifacts.electron.version,
        });
        write(target, 'node_modules/openclaw/package.json', { name: 'openclaw' });
        return;
      }
      if (args.some((arg) => arg.endsWith('/archive.ps1') || arg.endsWith('\\archive.ps1'))) {
        const destination = args[args.indexOf('-Destination') + 1];
        assert.ok(destination.startsWith(target + path.sep));
        if (destination === path.join(target, 'node_modules/electron/dist')) {
          write(destination, 'version', artifacts.electron.version);
          for (const file of ELECTRON_RUNTIME_FILES) {
            const body = file === 'electron.exe' ? 'MZ desktop fixture' : 'desktop fixture';
            write(destination, file, body);
          }
        } else if (destination === path.join(target, '.runtime/uv')) {
          write(destination, 'uv.exe', 'Python runtime fixture');
        } else if (destination === path.join(target, '.runtime/git')) {
          assert.ok(englishJohnny);
          write(destination, 'cmd/git.exe', 'Git runtime fixture');
        } else {
          assert.ok(
            destination.startsWith(path.join(target, '.runtime/installer/staging') + path.sep),
          );
          for (const file of LLAMA_VULKAN_FILES) write(destination, file, 'model runtime fixture');
        }
        return;
      }
      if (args[0].endsWith('capri.mjs') && args[1] === 'models')
        return write(target, 'data/model-inventory.json', { models: [{ name: embeddingModel }] });
      if (args.some((arg) => path.basename(arg) === 'setup-voice-training.ps1')) {
        assert.ok(englishJohnny);
        assert.ok(!args.includes('-DependenciesOnly'));
        voiceRuntime.push('chatterbox');
        return;
      }
      if (args.some((arg) => path.basename(arg) === 'setup-qwen-tts.ps1')) {
        assert.ok(russianJohnny);
        assert.ok(args.includes('-DependenciesOnly'));
        voiceRuntime.push('qwen-dependencies');
        return;
      }
      if (args.includes('integrations.voice_runtime.qwen_provision')) {
        assert.ok(russianJohnny);
        assert.deepEqual(args.slice(-2), ['--russian', '--shared-model-only']);
        voiceRuntime.push('qwen-model');
        return;
      }
      assert.ok(
        (args[0].endsWith('capri.mjs') && ['setup', 'doctor'].includes(args[1])) ||
          (args[0].endsWith('core.mjs') && args[1] === 'stop') ||
          args.some((arg) => path.basename(arg) === 'setup-request-router.ps1'),
        'Unexpected installer subprocess: ' + JSON.stringify(args),
      );
    },
  });
  assert.ok(events.some(({ type, step }) => type === 'stage-complete' && step === 'character'));
  assert.ok(events.some(({ type }) => type === 'complete'));
  assert.ok(!events.some(({ type, step }) => type === 'download' && step === 'character'));
  assert.deepEqual(
    voiceRuntime,
    englishJohnny ? ['chatterbox'] : russianJohnny ? ['qwen-dependencies', 'qwen-model'] : [],
  );
}

const previousFetch = globalThis.fetch;
const previousLauncher = process.env.CAPRI_SETUP_LAUNCHER;
let networkCalls = 0;
const cases = [];
globalThis.fetch = () => {
  networkCalls++;
  return Promise.resolve(new Response(null, { status: 404 }));
};
process.env.CAPRI_SETUP_LAUNCHER = launcher;
try {
  for (const [label, character] of [
    ['fresh-capri', characters[0]],
    ['legacy-capri-upgrade', characters[0]],
    ...(expectJohnny ? [['fresh-johnny', characters[1]]] : []),
  ]) {
    const target = path.join(folder, label);
    const upgrade = label === 'legacy-capri-upgrade';
    const installId = upgrade ? legacy(target) : null;
    const selected = request(target, character);
    const plan = validateRequest(selected, { sourceRoot: source, version, hardware });
    assert.equal(plan.character.downloadBytes, 0);
    const nativePlan = nativeEstimates(target);
    assert.equal(nativePlan.character.downloadBytes, 0);
    assert.equal(nativePlan.voices.length, 2);
    assert.ok(nativePlan.voices.every(({ downloadBytes }) => downloadBytes === 0));
    await installWithoutExternalComponents(selected);
    const store = openCharacterStore(target, { version: tag, catalog: setupCharacterCatalog });
    const snapshot = store.snapshot();
    assert.deepEqual(snapshot.active, {
      characterId: character.id,
      revision: selected.characterRevision,
    });
    if (!upgrade) {
      assert.equal(snapshot.characters.filter((item) => item.installed.length).length, 1);
      assert.ok(
        snapshot.characters.every((item) => item.voices.every((voice) => !voice.installed)),
      );
    }
    if (upgrade) {
      const identity = json(path.join(target, '.capri-install.json'));
      assert.equal(identity.installId, installId);
      assert.equal(identity.previousReleaseTag, previous.version);
      assert.equal(
        readFileSync(path.join(target, 'data/workspace/PERSONALITY.md'), 'utf8'),
        previous.profile,
      );
      assert.deepEqual(
        json(path.join(target, 'data/desktop/transcript.json')),
        previous.transcript,
      );
    }
    if (label === 'fresh-capri') {
      // Check selected voice sizing in the actual worker policy, then unpack
      // the authentic model through the same verified store without booting TTS.
      for (const [mode, language] of [
        ['bundled', 'en'],
        ['qwen-ru', 'ru'],
      ]) {
        const voicePlan = validateRequest(
          { ...selected, voiceMode: mode, conversationLanguage: language },
          { sourceRoot: source, version, hardware },
        );
        assert.equal(voicePlan.characterVoice.downloadBytes, 0);
        const voice = voicePlan.characterVoice;
        const archive = setupCharacterArchive(voice.file, source, target);
        assert.equal(archive, path.join(bundled, voice.file));
        await store.install(voice, { archive, acceptDownload: true });
        assert.ok(
          store.resolve(voice),
          'The selected voice could not be resolved after installation',
        );
      }
    }
    cases.push(label);
  }

  if (expectJohnny) {
    const johnny = characters[1];
    for (const [voiceMode, language] of [
      ['bundled', 'en'],
      ['qwen-ru', 'ru'],
    ]) {
      const label = 'fresh-johnny-voice-' + language;
      const target = path.join(folder, label);
      const selected = { ...request(target, johnny), voiceMode, conversationLanguage: language };
      await installWithoutExternalComponents(selected);
      const store = openCharacterStore(target, { version: tag, catalog: setupCharacterCatalog });
      const installed = store.resolve({
        characterId: 'johnny',
        voiceId: 'johnny-' + language + '-v1',
      });
      assert.ok(installed, 'The selected Johnny voice is missing or damaged');
      const binding = characterVoiceBinding(target, { language, device: 'auto' });
      assert.equal(binding.environment.CAPRI_TTS_CHARACTER, 'johnny');
      assert.equal(path.resolve(target, binding.profileDir), installed.root);
      assert.equal(binding.model.backend, language === 'en' ? 'chatterbox-turbo' : 'qwen3-tts');
      assert.equal(
        json(path.join(target, 'data/desktop/languages.json')).settings.speech,
        'follow',
      );
      assert.equal(
        json(path.join(target, 'config/companion-voice.json')).profileDir,
        json(path.join(source, 'config/companion-voice.json')).profileDir,
      );
      assert.ok(!existsSync(path.join(target, 'data/speech/voice-selections.json')));
      assert.ok(!existsSync(path.join(target, 'data/speech/bundled-voice')));
      cases.push(label);
    }
  }

  assert.equal(networkCalls, 0, 'Valid packaged archives must install offline');
  const target = path.join(folder, 'corrupted-payload-upgrade');
  legacy(target);
  write(target, 'config/core.json', { previousApplication: true });
  const selected = request(target, characters[0]);
  // Alter only the disposable extracted copy. The safe fallback is unavailable
  // in this test, so the upgrade must fail and preserve the existing profile.
  const archive = path.join(bundled, characters[0].revisions[0].artifact.file);
  toggleFirstByte(archive);
  try {
    await assert.rejects(
      install(selected, {
        sourceRoot: source,
        nodeExecutable: process.execPath,
        hardware,
        register: false,
        free: () => 512 * 2 ** 30,
        execute: () => assert.fail('Corrupt character archive reached runtime installation'),
        download: () => assert.fail('Corrupt character archive triggered a runtime transfer'),
      }),
      { code: 'CHARACTER_DOWNLOAD_NOT_FOUND', httpStatus: 404 },
    );
  } finally {
    toggleFirstByte(archive);
  }
  assert.deepEqual(json(path.join(target, 'config/core.json')), { previousApplication: true });
  assert.deepEqual(json(path.join(target, 'data/desktop/transcript.json')), previous.transcript);
  assert.equal(openCharacterStore(target, { version: tag }).snapshot().active, null);
  cases.push('same-size-corruption-rejected');
  assert.ok(networkCalls > 0, 'A corrupt archive must try the verified download fallback');
} finally {
  globalThis.fetch = previousFetch;
  if (previousLauncher === undefined) delete process.env.CAPRI_SETUP_LAUNCHER;
  else process.env.CAPRI_SETUP_LAUNCHER = previousLauncher;
}

const result = {
  folder,
  launcher,
  launcherSha256: await fileHash(launcher),
  version,
  tag,
  artifactFiles,
  cases,
  networkCalls,
};
writeFileSync(path.join(folder, 'report.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));

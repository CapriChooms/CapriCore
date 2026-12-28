// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import { LANGUAGE_PACKS } from '../../../apps/desktop/renderer/language-settings.mjs';
import {
  speechModelsInstalled,
  recognitionModelsInstalled,
} from '../../../apps/desktop/language-models.mjs';
import { noLinks, readJson, diskFree, assertDiskSpace } from './policy.mjs';
import { estimateSpeechStorage } from './storage-estimate.mjs';
import { runCommand } from './commands.mjs';
import { fetchArtifact, fileHash } from './download.mjs';
import { installationLock } from './lock.mjs';
import { BUNDLED_VOICE_LOCATIONS, validateVoicePack, importVoicePack } from './voice-pack.mjs';
import { writeJsonAtomic } from '../../runtime/src/atomic-json.mjs';
import { probeHardware } from '../../runtime/src/hardware/probe.mjs';
import {
  windowsVoiceBackend,
  windowsVoiceGpuError,
} from '../../runtime/src/hardware/voice-gpu.mjs';
import { listReleases } from '../../updater/src/github.mjs';
import { downloadUpdate } from '../../updater/src/download.mjs';
import { compareVersions } from '../../updater/src/releases.mjs';
import { processStartedAt } from '../../runtime/src/host/processes.mjs';
import { johnnyVoiceModel, JOHNNY_STOCK_VOICE } from '../../characters/src/voice-binding.mjs';
import {
  cohereAsrInstalled,
  cohereAsrModel,
  installCohereAsr,
  PARAKEET_ASR_MODEL,
} from './asr-models.mjs';

export { SPEECH_GPU_UNSUPPORTED } from '../../runtime/src/hardware/voice-gpu.mjs';
export const SPEECH_INSTALL_PLATFORM_UNSUPPORTED =
  'Automatic installation of downloadable speech components is available on Windows. See Spoken replies for voice options on this platform.';

export function speechComponentSelection(value) {
  if (
    !value ||
    Object.keys(value).some(
      (key) => !['speech', 'recognition', 'modelId', 'recognitionModel'].includes(key),
    ) ||
    !['off', ...LANGUAGE_PACKS.filter((p) => p.speechReady).map((p) => p.id)].includes(
      value.speech,
    ) ||
    !['off', 'auto', 'auto-europe', ...LANGUAGE_PACKS.map((p) => p.id)].includes(
      value.recognition,
    ) ||
    (value.speech === 'off' && value.recognition === 'off') ||
    (value.recognitionModel !== undefined &&
      (value.recognition !== 'en' ||
        (value.recognitionModel !== PARAKEET_ASR_MODEL &&
          !cohereAsrModel(value.recognitionModel)))) ||
    (value.modelId !== undefined &&
      johnnyVoiceModel(value.speech, value.modelId)?.id !== value.modelId)
  )
    throw new Error('Choose a supported voice or recognition language.');
  return {
    speech: value.speech,
    recognition: value.recognition,
    ...(value.modelId && { modelId: value.modelId }),
    ...(value.recognitionModel && { recognitionModel: value.recognitionModel }),
  };
}

/** Only the named voice attachment from an actual stable Capri release is accepted. */
export function speechPackAsset(releases, tag) {
  const choices = releases
    .filter((r) => {
      try {
        return !r.draft && !r.prerelease && compareVersions(r.tag_name, tag) <= 0;
      } catch {
        return false;
      }
    })
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name));
  for (const release of choices) {
    const asset = release.assets?.find(
      (a) => a.name === 'capri-en-v1.zip' && a.state === 'uploaded',
    );
    if (
      asset &&
      Number.isSafeInteger(asset.id) &&
      asset.id > 0 &&
      Number.isSafeInteger(asset.size) &&
      asset.size > 0 &&
      asset.size <= 200 * 1024 ** 2 &&
      /^sha256:[a-f0-9]{64}$/.test(asset.digest ?? '')
    )
      return { id: asset.id, bytes: asset.size, sha256: asset.digest.slice(7), name: asset.name };
  }
  throw new Error(
    'The included Capri voice pack is unavailable. Use Capri Setup with its included voice pack.',
  );
}

/** Component-only repair: no source replacement, npm install, model pull or user-language mutation. */
export async function installSpeechComponents(
  selection,
  {
    root,
    node,
    signal,
    emit = () => {},
    execute = runCommand,
    download = fetchArtifact,
    hardware = probeHardware,
    free = diskFree,
    credential = async () => null,
    releases = listReleases,
    downloadPack = downloadUpdate,
    voiceReady = speechModelsInstalled,
    recognitionReady = recognitionModelsInstalled,
    cohereReady = cohereAsrInstalled,
    installCohere = installCohereAsr,
    ownerStamp = () => processStartedAt(process.pid),
    platform = process.platform,
    voiceCharacter = 'capri',
    prepareCharacterVoice,
  } = {},
) {
  selection = speechComponentSelection(selection);
  const stockVoice = selection.modelId === JOHNNY_STOCK_VOICE.id;
  if (selection.modelId && voiceCharacter !== 'johnny')
    throw new Error('Choose a voice available for this character in Spoken replies.');
  if (!path.isAbsolute(root))
    throw new Error('Speech installation requires an absolute Capri folder.');
  signal?.throwIfAborted();
  const cache = path.join(root, '.runtime/installer');
  noLinks(cache);
  mkdirSync(cache, { recursive: true });
  const unlock = installationLock(cache);
  let stage = 'checking';
  const report = (patch) => emit({ stage, ...patch });
  try {
    const config = readJson(path.join(root, 'config/companion-asr.json'));
    if (selection.speech !== 'off' && prepareCharacterVoice) {
      stage = 'voice-pack';
      report({ progress: null, message: null });
      await prepareCharacterVoice(signal);
      signal?.throwIfAborted();
    }
    const voiceInstalled = () =>
      voiceReady(root, selection.speech, voiceCharacter, platform, selection.modelId);
    const needVoice = selection.speech !== 'off' && !voiceInstalled();
    const johnnyRussian =
      needVoice && !stockVoice && voiceCharacter === 'johnny' && selection.speech === 'ru';
    const needAsr =
      selection.recognition !== 'off' && !recognitionReady(root, selection.recognition, config);
    const needCohere =
      cohereAsrModel(selection.recognitionModel) && !cohereReady(root, selection.recognitionModel);
    if (!needVoice && !needAsr && !needCohere) return;
    if (platform !== 'win32' && (needVoice || needAsr))
      throw Object.assign(new Error(SPEECH_INSTALL_PLATFORM_UNSUPPORTED), {
        code: 'CAPRI_SPEECH_INSTALL_PLATFORM_UNSUPPORTED',
      });
    const downloadCohere = async () => {
      stage = 'recognition-model';
      report({ progress: null, message: null });
      const env = { ...process.env };
      delete env.CAPRI_INSTALL_PAUSE_FILE;
      await installCohere(selection.recognitionModel, { root, signal, emit: report, env });
      if (!cohereReady(root, selection.recognitionModel))
        throw new Error(
          'Recognition files are still incomplete. Retry installation or save a diagnostic report.',
        );
    };
    if (!needVoice && !needAsr) return await downloadCohere();
    let rocmVoice = false;
    if (needVoice && !johnnyRussian) {
      const detected = await hardware();
      signal?.throwIfAborted();
      const gpuError = windowsVoiceGpuError(detected);
      if (gpuError) throw gpuError;
      rocmVoice = windowsVoiceBackend(detected) === 'rocm';
    }
    const { requiredBytes } = estimateSpeechStorage(
      {
        speechLanguage: needVoice ? selection.speech : 'off',
        stockVoice,
        ...(johnnyRussian && { voiceMode: 'qwen-ru' }),
        recognition: needAsr ? selection.recognition : 'off',
      },
      { rocmVoice },
    );
    assertDiskSpace(root, free(root), requiredBytes);
    const env = {
      ...process.env,
      PATH: [
        path.dirname(node),
        path.join(root, '.runtime/uv'),
        path.join(root, '.runtime/git/cmd'),
        process.env.PATH ?? process.env.Path ?? '',
      ].join(path.delimiter),
      UV_NO_CONFIG: '1',
      UV_CACHE_DIR: path.join(root, '.runtime/uv-cache'),
      TEMP: path.join(root, '.runtime/tmp'),
      TMP: path.join(root, '.runtime/tmp'),
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
    };
    for (const name of [
      'NODE_OPTIONS',
      'NODE_PATH',
      'PYTHONPATH',
      'CAPRI_INSTALL_PAUSE_FILE',
      'CAPRI_DESKTOP_VERIFICATION_DIR',
    ])
      delete env[name];
    noLinks(env.TEMP);
    mkdirSync(env.TEMP, { recursive: true });
    const stamp = ownerStamp();
    if (!/^[0-9]+$/.test(stamp ?? ''))
      throw new Error('The speech installer owner could not be verified. Restart Capri and retry.');
    const scripts = {
      'packages/installer/windows/archive.ps1': 'archive',
      'tools/setup/setup-voice-training.ps1': 'voice',
      'tools/setup/setup-multilingual-voice.ps1': 'multilingual',
      'tools/setup/setup-qwen-tts.ps1': 'qwen',
      'tools/setup/setup-streaming-asr.ps1': 'recognition-en',
      'tools/setup/setup-multilingual-asr.ps1': 'recognition-multi',
      'tools/setup/setup-fast-multilingual-asr.ps1': 'recognition-fast-multi',
    };
    const ps = (name, args = []) =>
      execute(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          path.join(root, 'tools/setup/owned-speech.ps1'),
          '-Component',
          scripts[name],
          '-OwnerPid',
          String(process.pid),
          '-OwnerStamp',
          stamp,
          '-ArgumentsBase64',
          Buffer.from(JSON.stringify(args), 'utf8').toString('base64'),
        ],
        {
          cwd: root,
          env,
          signal,
          output: (message) => report({ message }),
        },
      );
    const step = async (name, task) => {
      signal?.throwIfAborted();
      stage = name;
      report({ progress: null, message: null });
      await task();
      signal?.throwIfAborted();
    };
    const manifest = readJson(path.join(root, 'config/installer.json'));
    const runtime = async (name, relative) => {
      const spec = manifest.artifacts[name],
        executable = path.join(root, relative),
        stamp = path.join(cache, name + '.json');
      noLinks(executable);
      noLinks(stamp);
      try {
        const receipt = readJson(stamp);
        if (
          receipt.sha256 === spec.sha256 &&
          receipt.executableSha256 === (await fileHash(executable, signal))
        )
          return;
      } catch {
        signal?.throwIfAborted();
      }
      const archive = await download(spec, path.join(cache, 'downloads'), {
        signal,
        progress: (progress) => report({ progress }),
      });
      const destination = path.join(root, '.runtime', spec.directory);
      noLinks(destination);
      await ps('packages/installer/windows/archive.ps1', [
        '-Archive',
        archive,
        '-Destination',
        destination,
      ]);
      if (!existsSync(executable))
        throw new Error('A required speech runtime could not be installed.');
      writeJsonAtomic(stamp, {
        sha256: spec.sha256,
        version: spec.version,
        executableSha256: await fileHash(executable, signal),
      });
    };
    await step('python', () => runtime('uv', '.runtime/uv/uv.exe'));
    if (needAsr)
      await step('recognition', () =>
        ps(
          'tools/setup/' +
            (selection.recognition === 'en'
              ? 'setup-streaming-asr.ps1'
              : ['auto-europe', 'pt-BR'].includes(selection.recognition)
                ? 'setup-fast-multilingual-asr.ps1'
                : 'setup-multilingual-asr.ps1'),
        ),
      );
    if (needCohere) await downloadCohere();
    if (needVoice && !prepareCharacterVoice && !stockVoice) {
      await step('voice-pack', async () => {
        const settings = readJson(path.join(root, 'config/companion-voice.json'));
        const expected = readJson(path.join(root, 'config/voice-upstream.json')).model;
        let folder = path.resolve(root, settings.profileDir);
        if (!folder.startsWith(root + path.sep))
          throw new Error('The voice profile must stay inside Capri.');
        try {
          validateVoicePack(folder, expected);
          return;
        } catch {}
        folder = BUNDLED_VOICE_LOCATIONS.map((relative) => path.join(root, relative)).find(
          (candidate) => {
            try {
              validateVoicePack(candidate, expected);
              return true;
            } catch {
              return false;
            }
          },
        );
        if (!folder) {
          let token = null;
          try {
            const candidate = await credential(root);
            if (typeof candidate === 'string' && candidate && !/[\x00-\x20\x7f]/.test(candidate))
              token = candidate;
          } catch (error) {
            signal?.throwIfAborted();
            if (error?.name === 'AbortError') throw error;
            // Public voice packs do not depend on decrypting optional saved GitHub access.
          }
          signal?.throwIfAborted();
          const available = await releases({ token, signal, allowAnonymousFallback: true });
          const asset = speechPackAsset(
            available,
            readJson(path.join(root, 'config/release.json')).tag,
          );
          const archive = await downloadPack(asset, path.join(cache, 'downloads'), {
            token,
            signal,
            progress: (progress) => report({ progress }),
          });
          const parent = path.join(cache, 'speech-packs');
          noLinks(parent);
          mkdirSync(parent, { recursive: true });
          folder = mkdtempSync(path.join(parent, 'pack-'));
          await ps('packages/installer/windows/archive.ps1', [
            '-Archive',
            archive,
            '-Destination',
            folder,
            '-MaximumBytes',
            String(256 * 1024 ** 2),
          ]);
        }
        settings.profileDir = importVoicePack(folder, root, expected, { bundled: true });
        writeJsonAtomic(path.join(root, 'config/companion-voice.json'), settings);
      });
    }
    if (johnnyRussian) {
      await step('voice-models', () =>
        ps('tools/setup/setup-qwen-tts.ps1', ['-Russian', '-SharedModelOnly']),
      );
    } else if (needVoice) {
      await step('voice-runtime', async () => {
        await runtime('git', '.runtime/git/cmd/git.exe');
        await ps(
          'tools/setup/setup-voice-training.ps1',
          selection.speech === 'en' && !stockVoice ? [] : ['-DependenciesOnly'],
        );
      });
      if (selection.speech !== 'en' || stockVoice)
        await step('voice-models', () =>
          ps(
            'tools/setup/setup-multilingual-voice.ps1',
            stockVoice ? ['-Language', 'all', '-StockVoice'] : ['-Language', selection.speech],
          ),
        );
    }
    await step('verify', async () => {
      if (selection.speech !== 'off' && !voiceInstalled())
        throw new Error(
          'Voice files are still incomplete. Retry installation or save a diagnostic report.',
        );
      if (selection.recognition !== 'off' && !recognitionReady(root, selection.recognition, config))
        throw new Error(
          'Recognition files are still incomplete. Retry installation or save a diagnostic report.',
        );
    });
  } finally {
    unlock();
  }
}

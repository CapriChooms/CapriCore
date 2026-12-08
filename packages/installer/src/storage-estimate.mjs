// SPDX-License-Identifier: GPL-3.0-only
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import manifest from '../../../config/installer.json' with { type: 'json' };
import modelSizes from '../../../config/qwen-download-sizes.json' with { type: 'json' };
import modelRegistry from '../../../config/llama-models.json' with { type: 'json' };
import asr from '../../../config/asr-model-upstream.json' with { type: 'json' };
import vad from '../../../config/asr-vad-upstream.json' with { type: 'json' };
import classifier from '../../../config/request-router-upstream.json' with { type: 'json' };
import candidates from '../../../config/multilingual-candidates.json' with { type: 'json' };
import speech from '../../../config/multilingual-runtime.json' with { type: 'json' };
import qwenVoice from '../../../config/qwen-tts-upstream.json' with { type: 'json' };
import russianVoice from '../../../config/qwen-ru-voice.json' with { type: 'json' };
import englishVoice from '../../../config/voice-model-download.json' with { type: 'json' };
import voiceTraining from '../../../config/voice-training.json' with { type: 'json' };
import { noLinks } from '../../runtime/src/huggingface/artifacts.mjs';
import {
  installedFileBytes,
  setupPythonInstalled,
  setupSpeechPackages,
} from './installed-speech.mjs';
import { LLAMA_VULKAN_FILES } from '../../runtime/src/host/llama-bundle.mjs';
import { cohereAsrStorage } from './asr-models.mjs';

const MiB = 2 ** 20;
const { artifacts, storage } = manifest;
function missingBytes(target, directory, { files }, fallback) {
  return Object.values(files).reduce((remaining, { file, bytes }) => {
    if (!target || !directory) return remaining + bytes;
    const targetFile = path.join(target, directory, file);
    if (
      installedFileBytes(targetFile) === bytes ||
      (fallback && installedFileBytes(path.join(target, fallback, file)) === bytes)
    )
      return remaining;
    const partial = installedFileBytes(targetFile + '.partial');
    return remaining + bytes - (partial < bytes ? partial : 0);
  }, 0);
}

function installedDirectory(target, name, fallback, property) {
  if (!target) return fallback;
  const file = path.join(target, 'config', name + '.json');
  if (!installedFileBytes(file)) return fallback;
  try {
    const config = JSON.parse(readFileSync(file, 'utf8'));
    const model = property ? config[property]?.modelDir : config.modelDir;
    if (/^data[/\\](speech|models)([/\\][\da-z_][\da-z_.-]*)+$/iu.test(model)) return model;
  } catch {
    /* An unknown location is still charged. */
  }
  return '';
}

/** Split downloads already occupy space at their final path or contiguous resume checkpoint. */
function missingSplitModelBytes(target, spec) {
  const artifacts = [spec.nativeModel, ...(spec.extraWeights ?? [])];
  if (spec.extraProjector) artifacts.push(spec.extraProjector);
  return artifacts.reduce((remaining, { bytes, sha256 }) => {
    if (typeof target !== 'string' || !path.isAbsolute(target) || /^\\\\/.test(target))
      return remaining + bytes;
    const blob = path.join(target, 'data/models/blobs', 'sha256-' + sha256);
    try {
      const file = lstatSync(noLinks(blob), { throwIfNoEntry: false });
      if (file?.isFile() && file.size === bytes) return remaining;
      const checkpoint = lstatSync(noLinks(blob + '.partial'), { throwIfNoEntry: false });
      if (checkpoint?.isFile() && checkpoint.nlink === 1 && checkpoint.size < bytes)
        return remaining + bytes - checkpoint.size;
    } catch {
      // An inaccessible location cannot count toward cache reuse.
    }
    return remaining + bytes;
  }, 0);
}

function runtimeDownloadBytes(target, name) {
  const spec = artifacts[name];
  if (!target) return spec.bytes;
  const cache = path.join(target, '.runtime/installer');
  const archive = path.join(
    cache,
    name === 'node' ? spec.sha256 + '.zip' : 'downloads/' + spec.sha256 + '.zip',
  );
  if (installedFileBytes(archive) === spec.bytes) return 0;
  const exe = { node: 'node.exe', llama: 'llama-server.exe', uv: 'uv.exe', git: 'cmd/git.exe' }[
    name
  ];
  if (exe) {
    try {
      const stamp = path.join(cache, name + '.json');
      if (installedFileBytes(stamp) > 65536) return spec.bytes;
      const receipt = JSON.parse(readFileSync(noLinks(stamp), 'utf8'));
      const location = path.join(target, '.runtime', spec.directory);
      if (
        receipt.sha256 === spec.sha256 &&
        /^[a-f0-9]{64}$/u.test(receipt.executableSha256) &&
        installedFileBytes(path.join(location, exe)) &&
        (name !== 'llama' ||
          LLAMA_VULKAN_FILES.every(
            (file) =>
              /^[a-f0-9]{64}$/u.test(receipt.files?.[file] ?? '') &&
              installedFileBytes(path.join(location, file)),
          ))
      )
        return 0;
    } catch {
      /* Missing receipt means no install reuse can be assumed. */
    }
  }
  const partial = name === 'node' ? installedFileBytes(archive + '.part') : 0;
  return spec.bytes - (partial < spec.bytes ? partial : 0);
}

function npmCacheReady(target, sourceRoot) {
  if (!target || !sourceRoot) return false;
  try {
    const entries = Object.values(
      JSON.parse(readFileSync(path.join(sourceRoot, 'package-lock.json'), 'utf8')).packages,
    );
    const platformMatches = (allowed, current) =>
      !allowed ||
      (!allowed.includes('!' + current) &&
        (allowed.includes(current) || allowed.every((name) => name.startsWith('!'))));
    return entries.every(({ integrity, os, cpu }) => {
      if (!integrity || !platformMatches(os, 'win32') || !platformMatches(cpu, 'x64')) return true;
      const pin = /^(sha512|sha1)-([a-z0-9+/]+={0,2})$/iu.exec(integrity);
      if (!pin) return false;
      const digest = Buffer.from(pin[2], 'base64').toString('hex');
      return (
        installedFileBytes(
          path.join(
            target,
            '.runtime/npm-cache/_cacache/content-v2',
            pin[1],
            digest.slice(0, 2),
            digest.slice(2, 4),
            digest.slice(4),
          ),
        ) > 0
      );
    });
  } catch {
    return false;
  }
}

function registryDownloadBytes(target, spec, cleanBytes) {
  if (!target || !spec) return cleanBytes;
  if (spec.nativeModel) return missingSplitModelBytes(target, spec);
  const files = spec.layers
    ?.filter(({ mediaType }) => /\.(model|projector|license)$/u.test(mediaType))
    .map(({ digest, size }) => ({ file: digest.replace(':', '-'), bytes: size }));
  return files?.length ? missingBytes(target, 'data/models/blobs', { files }) : cleanBytes;
}

/** Budget for missing speech components, including their shared package runtime. */
export function estimateSpeechStorage(
  { recognition = 'off', speechLanguage = 'off', router = false, voiceMode, stockVoice = false },
  { rocmVoice = false, target, packages = {} } = {},
) {
  const qwen = voiceMode === 'qwen' || voiceMode === 'qwen-ru';
  const voice = speechLanguage !== 'off' && !qwen;
  let downloadBytes = 0;
  let extraBytes = storage.reserveMiB * MiB;
  const addPackages = ({ downloadMiB, expandedMiB }, ready) => {
    if (ready) return;
    downloadBytes += downloadMiB * MiB;
    extraBytes += expandedMiB * MiB;
  };
  if (recognition !== 'off' || router || voice || qwen) {
    downloadBytes += runtimeDownloadBytes(target, 'uv');
    addPackages(storage.python, target && setupPythonInstalled(target));
  }
  if (recognition !== 'off') {
    addPackages(storage.recognition, packages.asr);
    const asrDirectory = installedDirectory(
      target,
      'companion-asr',
      'data/speech/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8',
    );
    const vadDirectory = installedDirectory(
      target,
      'companion-asr',
      'data/speech/silero-vad-v5',
      'vad',
    );
    downloadBytes +=
      missingBytes(target, asrDirectory, asr) + missingBytes(target, vadDirectory, vad);
    if (recognition !== 'en')
      downloadBytes += missingBytes(target, candidates.asr.directory, candidates.asr);
    if (!['en', 'auto-europe', 'pt-BR'].includes(recognition))
      downloadBytes += missingBytes(target, speech.whisper.directory, speech.whisper);
  }
  if (router) {
    addPackages(storage.router, packages.router);
    downloadBytes += missingBytes(
      target,
      installedDirectory(target, 'request-router', 'data/models/request-router/minilm-int8'),
      classifier,
    );
  }
  if (qwen) {
    addPackages(storage.qwenVoice, packages.qwen);
    const models = voiceMode === 'qwen-ru' ? [russianVoice, russianVoice.accent] : [qwenVoice];
    for (const model of models) downloadBytes += missingBytes(target, model.directory, model);
  } else if (voice) {
    addPackages(rocmVoice ? storage.rocmVoice : storage.cudaVoice, packages.voiceProfile);
    const multilingual = speechLanguage === 'pt-BR' ? speech['tts-pt-br'] : speech.tts;
    downloadBytes += runtimeDownloadBytes(target, 'git');
    if (speechLanguage === 'en' && !stockVoice) {
      const files = Object.entries(englishVoice.files).map(([file, spec]) => ({ file, ...spec }));
      downloadBytes += target
        ? missingBytes(
            target,
            installedDirectory(target, 'voice-training', voiceTraining.modelDir),
            { files },
          )
        : storage.englishVoiceBytes;
    } else {
      const fallback =
        speechLanguage === 'pt-BR' ? '' : 'data/speech/candidates/chatterbox-multilingual-v2';
      downloadBytes += missingBytes(target, multilingual.directory, multilingual, fallback);
    }
    if (stockVoice)
      downloadBytes += missingBytes(target, speech['tts-stock'].directory, speech['tts-stock']);
    if (rocmVoice) addPackages(storage.python, target && setupPythonInstalled(target, '3.12.12'));
    if (speechLanguage === 'zh' || stockVoice) {
      const missing = missingBytes(target, speech.chinese.directory, speech.chinese);
      if (missing > 0) {
        downloadBytes += missingBytes(target, path.dirname(speech.chinese.directory), {
          files: [{ file: 'spacy_ontonotes.zip', bytes: speech.chinese.archiveBytes }],
        });
        // A missing model file causes spaCy's bundled directory to be re-extracted.
        extraBytes += missingBytes(null, null, speech.chinese);
      }
    }
  }
  return { downloadBytes, requiredBytes: downloadBytes + extraBytes };
}

/** Setup estimate with separate network and required disk totals. */
export function estimateInstallStorage(selection, options = {}) {
  const { recognition, voicePack, voiceMode, inferenceMode, modelSource, conversationLanguage } =
    selection;
  const deferredHub = inferenceMode !== 'api' && modelSource === 'huggingface';
  const downloadModels = inferenceMode !== 'api' && !deferredHub && selection.downloadModels;
  const { sourceRoot } = options;
  const target =
    typeof selection.target === 'string' &&
    path.isAbsolute(selection.target) &&
    !/^\\\\/u.test(selection.target)
      ? selection.target
      : null;
  const hasVoicePack = Boolean(voicePack || selection.hasVoicePack);
  const reuseSpeech = !(selection.repair === true && selection.reuseDependencies === false);
  const packages = setupSpeechPackages(reuseSpeech ? target : null, sourceRoot, {
    recognition,
    voiceMode,
    hasVoicePack,
    ...options,
  });
  const speechBudget = estimateSpeechStorage(
    {
      recognition: recognition ? conversationLanguage : 'off',
      speechLanguage: hasVoicePack ? conversationLanguage : 'off',
      router: true,
      voiceMode,
    },
    { ...options, target, packages },
  );
  const asrBudget = recognition
    ? cohereAsrStorage(target, selection.asrModel)
    : { downloadBytes: 0, requiredBytes: 0 };
  let downloadBytes = ['node', 'electron', 'llama'].reduce(
    (sum, name) => sum + runtimeDownloadBytes(target, name),
    0,
  );
  if (!npmCacheReady(target, sourceRoot)) downloadBytes += storage.npmDownloadMiB * MiB;
  downloadBytes += registryDownloadBytes(
    target,
    modelRegistry['bge-m3:latest'],
    storage.embeddingBytes,
  );
  if (downloadModels && !selection.installedModel) {
    const profile = manifest.profiles.find(({ id }) => id === selection.profile);
    downloadBytes += registryDownloadBytes(
      target,
      modelRegistry[profile.model],
      modelSizes.models[profile.model],
    );
  }
  return {
    downloadBytes:
      downloadBytes +
      speechBudget.downloadBytes +
      asrBudget.downloadBytes +
      (selection.characterDownloadBytes ?? 0),
    requiredBytes:
      downloadBytes +
      artifacts.llama.expandedBytes +
      (storage.coreExpandedMiB + storage.nodeExpandedMiB) * MiB +
      speechBudget.requiredBytes +
      asrBudget.requiredBytes +
      (selection.characterBytes ?? 0),
    speechPackages: packages,
  };
}

// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import catalog from '../../../config/asr-model-catalog.json' with { type: 'json' };
import torchWheels from '../../../config/cohere-asr-torch.json' with { type: 'json' };
import torchaudioWheels from '../../../config/cohere-asr-torchaudio.json' with { type: 'json' };
import languages from '../../../apps/shared/languages.json' with { type: 'json' };
import { runtimePython } from '../../../apps/desktop/python-venv.mjs';
import { writeJsonAtomic } from '../../runtime/src/atomic-json.mjs';
import { probeHardware } from '../../runtime/src/hardware/probe.mjs';
import { findExecutable } from '../../runtime/src/host/paths.mjs';
import { runCommand } from './commands.mjs';
import { fileHash } from './download.mjs';
import { waitWhilePaused } from './pause.mjs';
import { assertDiskSpace, diskFree, noLinks, readJson } from './policy.mjs';
import { resumableArtifact } from './resumable-download.mjs';

export const DEFAULT_ASR_MODEL = 'auto';
export const PARAKEET_ASR_MODEL = 'parakeet-tdt-0.6b-v2';
export const COHERE_ASR_ENV = 'cohere-asr-venv';
export const cohereAsrModels = catalog.models;
export const cohereAsrModel = (id) => catalog.models.find((model) => model.id === id);
export const validAsrModel = (id) =>
  id === DEFAULT_ASR_MODEL || id === PARAKEET_ASR_MODEL || Boolean(cohereAsrModel(id));

export function asrModelSupports(id, language) {
  if (language === 'off') return false;
  if (id === DEFAULT_ASR_MODEL) return true;
  if (id === PARAKEET_ASR_MODEL) return language === 'en';
  const model = cohereAsrModel(id);
  const code =
    languages.find(({ id: selected }) => selected === language)?.modelLanguage ?? language;
  return Boolean(model && (language === 'auto' || model.languages.includes(code)));
}

export const asrModelFile = (root) => path.join(root, 'data/desktop/asr-model.json');

export function readAsrModel(root) {
  try {
    const file = asrModelFile(root);
    noLinks(file);
    const saved = readJson(file);
    if (saved.schemaVersion === 1 && validAsrModel(saved.modelId)) return saved.modelId;
  } catch {}
  return DEFAULT_ASR_MODEL;
}

export function writeAsrModel(root, modelId) {
  if (!validAsrModel(modelId)) throw new Error('Choose a supported recognition model.');
  const file = asrModelFile(root);
  noLinks(file);
  writeJsonAtomic(file, { schemaVersion: 1, modelId });
}

function runtimeStamp(root) {
  return path.join(root, '.runtime', COHERE_ASR_ENV, '.capri-ready.json');
}

const torchVersion = '2.7.1';

function cohereRuntimeReceipt(root) {
  try {
    const file = runtimeStamp(root);
    noLinks(file);
    const stamp = readJson(file);
    if (
      stamp.schemaVersion === 1 &&
      stamp.transformers === '5.27.0' &&
      stamp.torch === torchVersion &&
      Object.hasOwn(torchWheels, stamp.backend) &&
      statSync(runtimePython(root, COHERE_ASR_ENV)).isFile()
    )
      return stamp;
  } catch {}
  return null;
}

function cohereRuntimeInstalled(root) {
  return cohereRuntimeReceipt(root)?.torchaudio === torchVersion;
}

function cohereRuntimeStorage(root) {
  const receipt = cohereRuntimeReceipt(root);
  if (!receipt) return catalog.runtime;
  return receipt.torchaudio === torchVersion
    ? { downloadBytes: 0, requiredBytes: 0 }
    : {
        downloadBytes: catalog.runtime.alignmentDownloadBytes,
        requiredBytes: catalog.runtime.alignmentRequiredBytes,
      };
}

function fileAtSize(file, bytes) {
  try {
    noLinks(file);
    const info = statSync(file);
    return info.isFile() && info.size === bytes;
  } catch {
    return false;
  }
}

export function cohereAsrInstalled(root, id) {
  const model = cohereAsrModel(id);
  return Boolean(
    model &&
    cohereRuntimeInstalled(root) &&
    model.files.every(({ file, bytes }) =>
      fileAtSize(path.join(root, model.directory, file), bytes),
    ),
  );
}

export function cohereAsrStorage(root, id) {
  const model = cohereAsrModel(id);
  const missingBytes =
    model?.files.reduce(
      (sum, { file, bytes }) =>
        sum + (root && fileAtSize(path.join(root, model.directory, file), bytes) ? 0 : bytes),
      0,
    ) ?? 0;
  const runtime = model ? cohereRuntimeStorage(root) : null;
  return {
    downloadBytes: missingBytes + (runtime?.downloadBytes ?? 0),
    requiredBytes: missingBytes + (runtime?.requiredBytes ?? 0),
  };
}

const platformWheels = new Map([
  ['win32:x64', 'windows-cpu'],
  ['linux:x64', 'linux-cpu'],
  ['darwin:arm64', 'macos-cpu'],
]);

function cohereUv(root) {
  const uv = findExecutable('uv', {
    extra: [path.join(root, '.runtime/uv', process.platform === 'win32' ? 'uv.exe' : 'uv')],
  });
  return uv && path.isAbsolute(uv) ? uv : null;
}

export function cohereAsrSupported(root) {
  return (
    platformWheels.has(process.platform + ':' + process.arch) &&
    (process.platform === 'win32' ||
      Boolean(cohereUv(root) && existsSync(runtimePython(root, 'asr-venv'))))
  );
}

export function cohereAsrArtifactUrl(value) {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    (url.hostname !== 'huggingface.co' &&
      !/^cdn-lfs(?:-[a-z]+)?\.(?:huggingface\.co|hf\.co)$/.test(url.hostname) &&
      url.hostname !== 'cas-bridge.xethub.hf.co' &&
      !(url.hostname === 'us.aws.cdn.hf.co' && url.pathname.startsWith('/xet-bridge-us/')))
  )
    throw Object.assign(new Error('Unapproved recognition model download URL'), {
      code: 'CAPRI_ASR_DOWNLOAD_SOURCE',
    });
  return url;
}

function torchArtifactUrl(value) {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !['download.pytorch.org', 'download-r2.pytorch.org', 'files.pythonhosted.org'].includes(
      url.hostname,
    )
  )
    throw new Error('Unapproved PyTorch download URL');
  return url;
}

const byteProgress = (received, total) => ({ received, total, unit: 'bytes' });

async function downloadRuntimeWheel(wheel, cache, { download, signal, env, fetchImpl, progress }) {
  const name = decodeURIComponent(path.posix.basename(torchArtifactUrl(wheel.url).pathname));
  if (!/^torch(?:audio)?-[A-Za-z0-9._+-]+\.whl$/.test(name))
    throw new Error('Invalid PyTorch wheel name');
  const target = path.join(cache, name);
  noLinks(target);
  if (fileAtSize(target, wheel.bytes) && (await fileHash(target, signal)) === wheel.sha256) {
    progress(wheel.bytes);
    return target;
  }
  progress(0);
  const verified = await download(
    wheel,
    cache,
    {
      signal,
      fetchImpl,
      pauseFile: env.CAPRI_INSTALL_PAUSE_FILE,
      progress: ({ received }) => progress(received),
    },
    { artifactUrl: torchArtifactUrl, fileHash },
  );
  noLinks(target);
  renameSync(verified, target);
  progress(wheel.bytes);
  return target;
}

async function provisionRuntime(
  root,
  { cache, execute, signal, env, emit, hardware, download, fetchImpl },
) {
  const existing = cohereRuntimeReceipt(root);
  if (existing?.torchaudio === torchVersion) return;
  emit({ recognitionStage: 'runtime', progress: null });
  const uv = cohereUv(root);
  const base = runtimePython(root, 'asr-venv');
  if (!uv || !existsSync(base))
    throw new Error('Install the base speech recognition runtime first.');
  const environment = path.join(root, '.runtime', COHERE_ASR_ENV);
  const python = runtimePython(root, COHERE_ASR_ENV);
  const temp = path.join(root, '.runtime/tmp');
  noLinks(environment);
  noLinks(temp);
  mkdirSync(temp, { recursive: true });
  const childEnv = {
    ...env,
    TEMP: temp,
    TMP: temp,
    TMPDIR: temp,
    UV_NO_CONFIG: '1',
    UV_NO_PROGRESS: '1',
    UV_PYTHON_DOWNLOADS: 'never',
    PYTHONNOUSERSITE: '1',
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
  };
  for (const key of Object.keys(childEnv)) {
    if (
      /^(?:PYTHONPATH|PYTHONHOME|UV_|PIP_)/i.test(key) &&
      !['UV_NO_CONFIG', 'UV_NO_PROGRESS', 'UV_PYTHON_DOWNLOADS'].includes(key)
    )
      delete childEnv[key];
  }
  const options = { cwd: root, env: childEnv, signal, output: (message) => emit({ message }) };
  let version;
  await execute(
    existing ? python : base,
    ['-I', '-B', '-c', 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")'],
    {
      ...options,
      output: (line) => {
        if (/^\d+\.\d+$/.test(line)) version = line;
      },
    },
  );
  let backend = existing?.backend ?? platformWheels.get(process.platform + ':' + process.arch);
  if (
    !existing &&
    backend === 'windows-cpu' &&
    (await hardware()).gpus?.some((gpu) => gpu.vendor === 'nvidia')
  )
    backend = 'windows-cuda';
  const torch = torchWheels[backend]?.[version];
  const torchaudio = torchaudioWheels[backend]?.[version];
  if (!torch || !torchaudio)
    throw new Error(
      'Cohere speech recognition requires a supported platform and Python 3.11–3.13.',
    );
  const pip = [
    'pip',
    'install',
    '--no-cache',
    '--require-hashes',
    '--only-binary',
    ':all:',
    '--python',
    python,
  ];
  if (!existing) {
    await waitWhilePaused(env.CAPRI_INSTALL_PAUSE_FILE, { signal });
    await execute(
      uv,
      ['venv', '--allow-existing', '--relocatable', '--python', base, environment],
      options,
    );
    emit({ recognitionStage: 'dependencies', progress: null });
    await execute(
      uv,
      [
        ...pip,
        '--default-index',
        'https://pypi.org/simple',
        '-r',
        path.join(root, 'config/cohere-asr-requirements.lock.txt'),
      ],
      options,
    );
  }
  const wheels = existing ? { torchaudio } : { torch, torchaudio };
  const wheelFiles = [];
  const total = Object.values(wheels).reduce((sum, wheel) => sum + wheel.bytes, 0);
  let transferred = 0;
  for (const [name, wheel] of Object.entries(wheels)) {
    await waitWhilePaused(env.CAPRI_INSTALL_PAUSE_FILE, { signal });
    const file = await downloadRuntimeWheel(wheel, cache, {
      download,
      signal,
      env,
      fetchImpl,
      progress: (received) =>
        emit({
          recognitionStage: 'runtime-download',
          currentFile: 'PyTorch',
          progress: byteProgress(transferred + received, total),
        }),
    });
    transferred += wheel.bytes;
    wheelFiles.push({
      file,
      requirement: name + ' @ ' + pathToFileURL(file).href + '#sha256=' + wheel.sha256,
    });
  }
  emit({ recognitionStage: 'runtime-install', currentFile: 'PyTorch', progress: null });
  await execute(
    uv,
    [...pip, '--no-deps', ...wheelFiles.map(({ requirement }) => requirement)],
    options,
  );
  emit({ recognitionStage: 'verify', progress: null });
  await execute(
    python,
    [
      '-I',
      '-B',
      '-c',
      'import sherpa_onnx, torch; from torchaudio.functional import forced_align; from transformers import CohereAsrV2ForConditionalGeneration, CohereAsrV2Processor',
    ],
    {
      ...options,
      env: { ...childEnv, HF_HUB_OFFLINE: '1' },
    },
  );
  signal?.throwIfAborted();
  const receipt = runtimeStamp(root);
  noLinks(receipt);
  writeJsonAtomic(receipt, {
    schemaVersion: 1,
    transformers: '5.27.0',
    torch: torchVersion,
    torchaudio: torchVersion,
    backend,
  });
  for (const { file } of wheelFiles) {
    try {
      unlinkSync(file);
    } catch (error) {
      if (error.code !== 'ENOENT')
        emit({ message: 'Could not remove a downloaded PyTorch wheel.' });
    }
  }
}

/** Publishes each file only after checking its pinned size and hash. */
export async function installCohereAsr(
  id,
  {
    root,
    signal,
    env = process.env,
    emit = () => {},
    execute = runCommand,
    hardware = probeHardware,
    download = resumableArtifact,
    fetchImpl = fetch,
  } = {},
) {
  const model = cohereAsrModel(id);
  if (!model || !path.isAbsolute(root ?? '') || !cohereAsrSupported(root))
    throw new Error('Cohere speech recognition is unavailable on this installation.');
  const folder = path.join(root, model.directory);
  noLinks(folder);
  emit({ recognitionStage: 'checking', progress: null });
  const pending = [];
  for (const item of model.files) {
    const target = path.join(folder, item.file);
    if (fileAtSize(target, item.bytes) && (await fileHash(target, signal)) === item.sha256)
      continue;
    pending.push({ item, target });
  }
  const total = pending.reduce((sum, { item }) => sum + item.bytes, 0);
  const runtimeBytes = cohereRuntimeStorage(root).requiredBytes;
  assertDiskSpace(root, diskFree(root), total + runtimeBytes);
  const folderCache = path.join(root, '.runtime/installer/downloads/cohere-asr');
  await provisionRuntime(root, {
    cache: folderCache,
    execute,
    signal,
    env,
    emit,
    hardware,
    download,
    fetchImpl,
  });
  let received = 0;
  for (const { item, target } of pending) {
    signal?.throwIfAborted();
    const currentFile = path.posix.basename(item.file);
    emit({
      recognitionStage: 'weights-download',
      currentFile,
      progress: byteProgress(received, total),
    });
    const verified = await download(
      item,
      folderCache,
      {
        signal,
        fetchImpl,
        pauseFile: env.CAPRI_INSTALL_PAUSE_FILE,
        progress: (progress) =>
          emit({ progress: byteProgress(received + progress.received, total) }),
      },
      { artifactUrl: cohereAsrArtifactUrl, fileHash },
    );
    noLinks(target);
    mkdirSync(path.dirname(target), { recursive: true });
    renameSync(verified, target);
    received += item.bytes;
    emit({ progress: byteProgress(received, total) });
  }
  emit({ recognitionStage: 'verify', progress: null });
}

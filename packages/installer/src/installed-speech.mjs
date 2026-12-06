// SPDX-License-Identifier: GPL-3.0-only
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import voiceRuntime from '../../../config/voice-runtime.json' with { type: 'json' };
import { noLinks } from '../../runtime/src/huggingface/artifacts.mjs';

export const setupPythonVersion = '3.11.17';

export function installedFileBytes(file) {
  try {
    const info = lstatSync(noLinks(file));
    return info.isFile() ? info.size : 0;
  } catch {
    return 0;
  }
}

export function setupPythonInstalled(target, version = setupPythonVersion) {
  const root = path.join(target, '.runtime/python', `cpython-${version}-windows-x86_64-none`);
  return Boolean(installedFileBytes(path.join(root, 'python.exe')));
}

function installedMetadata(file, maximum = 8192) {
  const bytes = installedFileBytes(file);
  if (!bytes || bytes > maximum) return '';
  return readFileSync(file, 'utf8');
}

const normalizedName = (name) => name.toLowerCase().replace(/[-_.]+/gu, '_');

function packagesMatch(target, sourceRoot, environment, requirements, version) {
  if (!target || !sourceRoot || !setupPythonInstalled(target, version)) return false;
  const env = path.join(target, '.runtime', environment);
  const site = path.join(env, 'Lib/site-packages');
  if (!installedFileBytes(path.join(env, 'Scripts/python.exe'))) return false;
  try {
    const series = version.split('.').slice(0, 2).join('.');
    const settings = installedMetadata(path.join(env, 'pyvenv.cfg'));
    const installedVersion = /^version(?:_info)?\s*=\s*(\d+\.\d+)(?:\.\d+)?\s*$/mu.exec(settings);
    if (installedVersion?.[1] !== series) return false;
    const entries = new Map();
    for (const name of readdirSync(noLinks(site))) {
      const pkg = /^(.+?)-([^-]+)\.dist-info$/u.exec(name);
      if (pkg)
        entries.set(normalizedName(pkg[1]), { version: pkg[2], folder: path.join(site, name) });
    }
    const lock = readFileSync(path.join(sourceRoot, requirements), 'utf8');
    let pins = 0;
    for (const line of lock.split(/\r?\n/u)) {
      if (!/^[\da-z]/iu.test(line)) continue;
      const pinned =
        /^([\w.-]+)==([^\s;]+)(?:\s*;\s*python_version\s*>=\s*'(\d+\.\d+)')?\s*\\?\s*$/u.exec(line);
      const direct = /^([\w.-]+)\s+@\s+(\S+)$/u.exec(line);
      if (!pinned && !direct) return false;
      if (pinned?.[3] && Number(series.split('.')[1]) < Number(pinned[3].split('.')[1])) continue;
      const installed = entries.get(normalizedName((pinned ?? direct)[1]));
      if (!installed || !installedFileBytes(path.join(installed.folder, 'METADATA'))) return false;
      if (pinned && installed.version !== pinned[2]) return false;
      if (direct) {
        const origin = JSON.parse(
          installedMetadata(path.join(installed.folder, 'direct_url.json')),
        );
        const git = /^git\+(.+)@([0-9a-f]{40})$/u.exec(direct[2]);
        if (
          git
            ? origin.url !== git[1] || origin.vcs_info?.commit_id !== git[2]
            : decodeURIComponent(origin.url) !== decodeURIComponent(direct[2].split('#sha256=')[0])
        )
          return false;
      }
      pins++;
    }
    return pins > 0;
  } catch {
    return false;
  }
}

export function setupSpeechPackages(
  target,
  sourceRoot,
  { recognition, voiceMode, hasVoicePack, rocmVoice, hardware } = {},
) {
  const qwen = voiceMode === 'qwen' || voiceMode === 'qwen-ru';
  const chatterbox = hasVoicePack && !qwen;
  const matches = (environment, requirements, version = setupPythonVersion) =>
    packagesMatch(target, sourceRoot, environment, requirements, version);
  const asr = recognition && matches('asr-venv', 'config/asr-requirements.lock.txt');
  const router = matches('router-venv', 'config/router-requirements.lock.txt');
  let voiceProfile = null;
  if (chatterbox && target && sourceRoot) {
    const wanted = rocmVoice
      ? 'amd'
      : hardware?.gpus?.some(({ name }) => /Blackwell|\bRTX\s*(?:PRO\s*)?50\d{2}\b/iu.test(name))
        ? 'blackwell'
        : 'legacy';
    const spec = voiceRuntime.profiles[wanted];
    try {
      const receipt = JSON.parse(
        installedMetadata(path.join(target, '.runtime/voice-runtime.json')),
      );
      if (
        receipt.profile === wanted &&
        receipt.backend === spec.backend &&
        receipt.torch === spec.torch &&
        matches('voice-training-venv', spec.requirements, spec.python)
      )
        voiceProfile = wanted;
    } catch {
      /* Missing or outdated receipt needs the full voice budget. */
    }
  }
  return {
    asr: Boolean(asr),
    router,
    qwen: Boolean(qwen && matches('qwen-tts-venv', 'config/requirements-qwen-tts.lock')),
    voiceProfile,
  };
}

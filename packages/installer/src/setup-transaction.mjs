// SPDX-License-Identifier: GPL-3.0-only
import {
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  renameSync,
  unlinkSync,
} from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { writeJsonAtomic } from '../../runtime/src/atomic-json.mjs';
import { openCharacterStore } from '../../characters/src/store.mjs';
import { setupCharacterCatalog } from './character-selection.mjs';
import { updateSourcePath } from '../../updater/src/payload-policy.mjs';
import { fileHash } from './download.mjs';
import { noLinks, readJson } from './policy.mjs';
import { replaceSourceFile } from './replace-source-file.mjs';

const receipt = '.runtime/installer/setup-active.json';
const backupRoot = '.runtime/installer/backups';
const generation = /^setup-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
const settings = new Set([
  '.capri-install.json',
  'config/core.local.json',
  'config/companion-voice.json',
  'config/companion-asr.json',
  'config/voice-training.json',
  'config/request-router.json',
  'data/characters.json',
  'data/desktop/asr-model.json',
  'data/desktop/inference-api.json',
  'data/desktop/languages.json',
  'data/desktop/model-devices.json',
  'data/speech/voice-selections.json',
  'data/openclaw/openclaw.json',
  'data/openclaw/character-scope',
  '.runtime/capri-camera/active.json',
  '.runtime/updates/active.json',
  '.runtime/voice-runtime.json',
  '.runtime/installer/legacy-source-files.json',
  '.runtime/installer/source-files.json',
  ...['electron', 'llama', 'uv', 'git'].map((name) => `.runtime/installer/${name}.json`),
]);

function checkedName(name, kind) {
  if (kind === 'directory') {
    if (
      !['node_modules', 'node_modules/electron/dist'].includes(name) &&
      !/^\.runtime\/(?:asr-venv|router-venv|voice-training-venv|qwen-tts-venv|uv|git|llama-[a-zA-Z0-9_-]+)$/u.test(
        name,
      )
    )
      throw new Error('Invalid Setup rollback directory.');
    return name;
  }
  if (kind !== 'file') throw new Error('Invalid Setup rollback entry.');
  if (settings.has(name)) return name;
  if (
    typeof name === 'string' &&
    /^data\/characters\/[a-z][a-z0-9-]{0,62}\/openclaw\/openclaw\.json$/u.test(name)
  ) {
    return name;
  }
  return updateSourcePath(name, { compatibleOnly: false });
}

function transaction(root, id, journal) {
  if (!generation.test(id) || journal?.schemaVersion !== 1 || journal.id !== id)
    throw new Error('Invalid interrupted Setup receipt.');
  const folder = path.join(root, backupRoot, id);
  const journalFile = path.join(folder, 'journal.json');
  const active = path.join(root, receipt);
  const pathFor = (base, name) => {
    const file = path.join(base, name);
    noLinks(file);
    return file;
  };
  const save = (next = journal) => writeJsonAtomic(journalFile, next);
  const setPhase = (phase) => {
    save({ ...journal, phase });
    journal.phase = phase;
  };
  const clearActive = () => {
    try {
      unlinkSync(active);
    } catch (error) {
      if (!['ENOENT', 'EPERM', 'EBUSY'].includes(error.code)) throw error;
    }
  };
  const known = new Set();
  for (const entry of journal.entries) {
    checkedName(entry.path, entry.kind);
    const key = entry.path.toLowerCase();
    if (
      known.has(key) ||
      typeof entry.existed !== 'boolean' ||
      (entry.kind === 'file' && entry.existed && !/^[a-f0-9]{64}$/u.test(entry.sha256 ?? ''))
    )
      throw new Error('Invalid Setup rollback record.');
    known.add(key);
  }
  return {
    async snapshotFiles(names, signal) {
      for (const name of names) {
        signal?.throwIfAborted();
        if (known.has(name.toLowerCase())) continue;
        checkedName(name, 'file');
        const target = pathFor(root, name);
        const existed = existsSync(target);
        const entry = { kind: 'file', path: name, existed };
        if (existed) {
          const info = lstatSync(target);
          if (!info.isFile()) throw new Error('Setup rollback expected a regular file.');
          const saved = pathFor(folder, name);
          mkdirSync(path.dirname(saved), { recursive: true });
          copyFileSync(target, saved, constants.COPYFILE_EXCL);
          if (process.platform === 'win32') chmodSync(saved, 0o600);
          const descriptor = openSync(saved, 'r+');
          try {
            fsyncSync(descriptor);
          } finally {
            closeSync(descriptor);
          }
          entry.mode = info.mode;
          entry.sha256 = await fileHash(saved, signal);
        }
        journal.entries.push(entry);
        known.add(name.toLowerCase());
      }
      save();
    },
    replaceDirectory(name, move = renameSync) {
      checkedName(name, 'directory');
      if (
        known.has(name.toLowerCase()) ||
        (name.startsWith('node_modules/') && known.has('node_modules'))
      )
        return;
      const target = pathFor(root, name);
      const existed = existsSync(target);
      if (existed && !lstatSync(target).isDirectory())
        throw new Error('Setup rollback expected a runtime directory.');
      const saved = pathFor(folder, name);
      mkdirSync(path.dirname(saved), { recursive: true });
      journal.entries.push({ kind: 'directory', path: name, existed });
      known.add(name.toLowerCase());
      save();
      if (existed) move(target, saved);
    },
    verified() {
      setPhase('verified');
    },
    commit() {
      setPhase('committed');
      clearActive();
    },
    async rollback() {
      if (['committed', 'reverted'].includes(journal.phase)) {
        clearActive();
        return;
      }
      // Check recovery inputs before writing any live file. A missing directory
      // backup can mean the process exited before the corresponding rename.
      for (const { path: name, kind, existed, sha256 } of journal.entries) {
        if (kind === 'file' && existed && (await fileHash(pathFor(folder, name))) !== sha256)
          throw new Error('A Setup backup did not pass verification.');
      }
      for (const { path: name, kind, existed, mode } of [...journal.entries].reverse()) {
        const target = pathFor(root, name);
        const saved = pathFor(folder, name);
        if (name === 'data/characters.json' && existsSync(target)) {
          const store = openCharacterStore(root, { catalog: setupCharacterCatalog });
          if (await store.restoreSetupInventory(existed ? saved : undefined)) {
            if (Number.isInteger(mode)) chmodSync(target, mode & 0o777);
            continue;
          }
        }
        if (kind === 'directory') {
          if (existed && !existsSync(saved)) continue;
          if (existsSync(target)) {
            const discard = pathFor(folder, 'discarded/' + randomUUID());
            mkdirSync(path.dirname(discard), { recursive: true });
            renameSync(target, discard);
          }
          if (existed) renameSync(saved, target);
        } else if (existed) {
          mkdirSync(path.dirname(target), { recursive: true });
          await replaceSourceFile(saved, target, { root });
          if (Number.isInteger(mode)) chmodSync(target, mode & 0o777);
        } else if (existsSync(target)) {
          if (!lstatSync(target).isFile())
            throw new Error('Setup rollback expected a regular file.');
          if (process.platform === 'win32') chmodSync(target, 0o600);
          unlinkSync(target);
        }
      }
      setPhase('reverted');
      clearActive();
    },
  };
}

export async function recoverSetup(root) {
  const active = path.join(root, receipt);
  noLinks(active);
  if (!existsSync(active)) return false;
  const pending = readJson(active);
  if (pending.schemaVersion !== 1 || !generation.test(pending.id ?? ''))
    throw new Error('Invalid interrupted Setup receipt.');
  const journalFile = path.join(root, backupRoot, pending.id, 'journal.json');
  noLinks(journalFile);
  const journal = readJson(journalFile, 4 * 1024 ** 2);
  if (
    !Array.isArray(journal.entries) ||
    !['staged', 'verified', 'committed', 'reverted'].includes(journal.phase)
  )
    throw new Error('Invalid Setup rollback journal.');
  await transaction(root, pending.id, journal).rollback();
  return true;
}

export async function beginSetup(root, signal) {
  const id = 'setup-' + randomUUID();
  const folder = path.join(root, backupRoot, id);
  const active = path.join(root, receipt);
  noLinks(folder);
  noLinks(active);
  if (existsSync(active)) throw new Error('An interrupted Setup must be recovered first.');
  mkdirSync(path.dirname(folder), { recursive: true });
  mkdirSync(folder);
  const journal = { schemaVersion: 1, id, phase: 'staged', entries: [] };
  const operation = transaction(root, id, journal);
  await operation.snapshotFiles(settings, signal);
  writeJsonAtomic(active, { schemaVersion: 1, id });
  return operation;
}

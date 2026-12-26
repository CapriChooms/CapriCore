// SPDX-License-Identifier: GPL-3.0-only
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statfsSync,
  unlinkSync,
} from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { installationLock } from '../../installer/src/lock.mjs';
import { compareVersions } from '../../updater/src/releases.mjs';
import { writeJsonAtomic } from '../../runtime/src/atomic-json.mjs';
import { BoundedDiagnosticLog } from '../../runtime/src/diagnostic-log.mjs';
import {
  downloadCharacterArchive,
  ensureExactTree,
  inspectCharacterFiles,
  isIncompleteCharacterPack,
  readCharacterMetadata,
  unpackCharacterArchive,
} from './archive.mjs';
import {
  characterCatalog,
  characterReleaseSupported,
  characterTarget,
  freeEntitlements,
  validateCharacterCatalog,
} from './catalog.mjs';
import {
  PACK_SCHEMA,
  characterError,
  checkCharacterPathLinks,
  isCharacterDirectory,
  isCharacterHash,
  isCharacterId,
  isCharacterRevision,
  isRecord,
} from './contracts.mjs';
import { copyCharacterSource } from './sources.mjs';

const empty = () => ({
  schemaVersion: PACK_SCHEMA,
  initialized: false,
  active: null,
  installed: [],
});
const same = (a, b) =>
  a?.characterId === b?.characterId && a?.revision === b?.revision && a?.voiceId === b?.voiceId;
const sameVoice = (a, b) => a?.characterId === b?.characterId && a?.voiceId === b?.voiceId;
const receiptFields = ({ characterId, revision, directory, voiceId, artifact }, inspection) => ({
  characterId,
  revision,
  directory,
  ...(voiceId && { voiceId }),
  bytes: inspection.bytes,
  inventorySha256: inspection.inventorySha256,
  artifactSha256: artifact.sha256,
});
const transactionPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;
const registryError = () =>
  characterError('CHARACTER_INVALID_REGISTRY', 'The character registry is invalid');
const unavailableLocalArchive = new Set(['CHARACTER_INVALID_ARCHIVE', 'ENOENT']);

function validReceipt(item) {
  return (
    isRecord(item) &&
    isCharacterId(item.characterId) &&
    isCharacterRevision(item.revision) &&
    (item.voiceId === undefined || isCharacterId(item.voiceId)) &&
    isCharacterDirectory(item.directory, item.characterId) &&
    isCharacterHash(item.inventorySha256) &&
    (item.artifactSha256 === undefined || isCharacterHash(item.artifactSha256)) &&
    Number.isSafeInteger(item.bytes) &&
    item.bytes > 0
  );
}

function updateInventory(state, item, keep) {
  const installed = state.installed.filter((entry) => !same(entry, item));
  if (keep) installed.push(item);
  const next = { ...state, installed };
  if (item.voiceId) {
    next.removedVoices = (state.removedVoices ?? []).filter((entry) => !sameVoice(entry, item));
    if (!keep && !installed.some((entry) => sameVoice(entry, item)))
      next.removedVoices.push({ characterId: item.characterId, voiceId: item.voiceId });
  }
  return next;
}

function receiptPath(root, item) {
  const folder = path.join(root, 'Characters', item.directory);
  return item.voiceId
    ? path.join(folder, 'Voices', item.voiceId, item.revision)
    : path.join(folder, 'revisions', item.revision);
}

function isDirectory(file) {
  checkCharacterPathLinks(file);
  return lstatSync(file, { throwIfNoEntry: false })?.isDirectory() === true;
}

export function openCharacterStore(
  root,
  {
    catalog = characterCatalog,
    version,
    experimental,
    entitlements = freeEntitlements,
    fetchImpl,
  } = {},
) {
  root = path.resolve(root);
  checkCharacterPathLinks(root);
  catalog = validateCharacterCatalog(structuredClone(catalog));
  const compatibility = { version, experimental };
  const registry = path.join(root, 'data', 'characters.json');
  const cache = path.join(root, '.runtime', 'characters');
  const transactions = path.join(cache, 'transfers');
  const downloads = path.join(cache, 'downloads');
  const diagnostics = new BoundedDiagnosticLog(path.join(cache, 'operations.jsonl'), {
    maximumBytes: 64 * 1024,
    record: (value) => value,
  });

  function read(file = registry) {
    checkCharacterPathLinks(file);
    if (file === registry && !existsSync(file)) return empty();
    const { data } = readCharacterMetadata(file);
    if (
      !isRecord(data) ||
      data.schemaVersion !== PACK_SCHEMA ||
      typeof data.initialized !== 'boolean' ||
      !Array.isArray(data.installed) ||
      data.installed.length > 256 ||
      !data.installed.every(validReceipt) ||
      data.installed.some((item, index) =>
        data.installed.slice(0, index).some((prior) => same(item, prior)),
      ) ||
      (data.active !== null &&
        (!isRecord(data.active) ||
          data.active.voiceId !== undefined ||
          !data.installed.some((item) => same(item, data.active)))) ||
      (data.removedVoices !== undefined &&
        (!Array.isArray(data.removedVoices) ||
          data.removedVoices.length > 256 ||
          !data.removedVoices.every(
            (item) => isCharacterId(item?.characterId) && isCharacterId(item?.voiceId),
          ) ||
          data.removedVoices.some((item, index) =>
            data.removedVoices.slice(0, index).some((prior) => sameVoice(item, prior)),
          ))) ||
      (data.pending !== undefined &&
        (!isRecord(data.pending) ||
          !transactionPattern.test(data.pending.transaction ?? '') ||
          !['install', 'remove'].includes(data.pending.kind) ||
          !validReceipt(data.pending.item)))
    )
      throw registryError();
    return data;
  }
  function save(data) {
    checkCharacterPathLinks(registry);
    writeJsonAtomic(registry, data);
  }

  // Setup rolls back preferences, but character folders commit independently.
  // Keep only new receipts that can be reconstructed from the pinned catalog.
  async function restoreSetupInventory(backup) {
    let previous;
    try {
      previous = backup ? read(backup) : empty();
      if (previous.pending) return false;
      read();
    } catch (error) {
      // Fall back to the original byte-for-byte rollback for unreadable registries.
      if (['CHARACTER_INVALID_REGISTRY', 'CHARACTER_INVALID_ARCHIVE'].includes(error.code))
        return false;
      throw error;
    }
    return withLock((current) => {
      const count = previous.installed.length;
      for (const item of current.installed) {
        if (previous.installed.some((prior) => same(prior, item))) continue;
        if (item.voiceId && previous.removedVoices?.some((voice) => sameVoice(voice, item)))
          continue;
        try {
          const target = characterTarget(catalog, item, compatibility);
          if (target.artifact.inventorySha256 !== item.inventorySha256) continue;
          const inspection = inspectCharacterFiles(receiptPath(root, target), target);
          previous.installed.push(receiptFields(target, inspection));
        } catch (error) {
          if (!error.code?.startsWith('CHARACTER_') && error.code !== 'ENOENT') throw error;
        }
      }
      if (previous.installed.length === count || previous.installed.length > 256) return false;
      save(previous);
      return true;
    });
  }

  function getStage(transaction) {
    if (!transactionPattern.test(transaction)) throw registryError();
    const directory = path.join(transactions, transaction);
    checkCharacterPathLinks(directory);
    return directory;
  }

  function cleanupStage(directory) {
    const relative = path.relative(transactions, path.resolve(directory));
    if (!transactionPattern.test(relative)) throw registryError();
    checkCharacterPathLinks(directory);
    rmSync(directory, { recursive: true, force: true });
  }

  function checkedInstalled(item, options) {
    const folder = receiptPath(root, item);
    const checked = inspectCharacterFiles(folder, item, options);
    if (checked.bytes !== item.bytes) throw registryError();
    return {
      characterId: item.characterId,
      revision: item.revision,
      ...(item.voiceId && { voiceId: item.voiceId }),
      root: folder,
      manifest: checked.manifest,
      files: checked.files,
      inventorySha256: checked.inventorySha256,
    };
  }

  function matchesRevision(directory, item) {
    try {
      return inspectCharacterFiles(directory, item).bytes === item.bytes;
    } catch {
      return false;
    }
  }

  function clearDownload(item) {
    if (!item.artifactSha256) return;
    const cached = path.join(downloads, item.artifactSha256 + '.zip');
    const info = lstatSync(cached, { throwIfNoEntry: false });
    if (!info?.isFile() || info.nlink !== 1) return;
    try {
      checkCharacterPathLinks(cached);
      unlinkSync(cached);
    } catch (error) {
      if (!['ENOENT', 'EPERM', 'EBUSY', 'EACCES', 'CHARACTER_INVALID_PATH'].includes(error.code))
        throw error;
    }
  }

  function recover(data) {
    if (!data.pending) return data;
    const { transaction, item, kind } = data.pending;
    const directory = getStage(transaction);
    const destination = receiptPath(root, item);
    const bak = path.join(directory, 'previous');
    const staged = path.join(directory, 'payload');
    let next = { ...data };
    delete next.pending;
    if (kind === 'install') {
      if (!matchesRevision(destination, item)) {
        if (!existsSync(destination) && matchesRevision(staged, item)) {
          renameSync(staged, destination);
        } else if (!existsSync(destination) && isDirectory(bak)) {
          renameSync(bak, destination);
        }
      }
      if (matchesRevision(destination, item)) next = updateInventory(next, item, true);
    } else if (!existsSync(destination)) {
      next = updateInventory(next, item, false);
    }
    save(next);
    if (kind === 'remove' && !existsSync(destination)) clearDownload(item);
    if (existsSync(directory)) cleanupStage(directory);
    return next;
  }

  async function withLock(operation, report) {
    checkCharacterPathLinks(transactions);
    mkdirSync(transactions, { recursive: true, mode: 0o700 });
    const release = installationLock(cache);
    const started = Date.now();
    function record(outcome, error) {
      if (!report) return;
      const { action, target } = report;
      diagnostics.write({
        at: new Date().toISOString(),
        action,
        outcome,
        durationMs: Date.now() - started,
        ...(isCharacterId(target?.characterId) && { characterId: target.characterId }),
        ...(isCharacterRevision(target?.revision) && { revision: target.revision }),
        ...(isCharacterId(target?.voiceId) && { voiceId: target.voiceId }),
        ...(error && {
          code: /^(?:[A-Z][A-Z0-9_]{1,63})$/.test(error.code ?? '') ? error.code : 'UNKNOWN',
        }),
      });
    }
    try {
      const state = recover(read());
      for (const entry of readdirSync(transactions, { withFileTypes: true })) {
        if (entry.isDirectory() && transactionPattern.test(entry.name)) {
          try {
            cleanupStage(getStage(entry.name));
          } catch (error) {
            if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
          }
        }
      }
      const result = await operation(state);
      record('success');
      return result;
    } catch (error) {
      record(error.name === 'AbortError' ? 'cancelled' : 'failed', error);
      throw error;
    } finally {
      try {
        await diagnostics.flush();
      } finally {
        release();
      }
    }
  }

  function snapshot() {
    const state = read();
    return {
      initialized: state.initialized,
      active: state.active,
      characters: catalog.characters.map(
        ({ id, name, demo, hidden, portrait, accessTier, voiceModes, revisions, voices }) => {
          const head = revisions
            .filter((entry) => characterReleaseSupported(entry, compatibility))
            .sort((a, b) => compareVersions(b.revision, a.revision))[0];
          const owned = state.installed.filter(({ characterId }) => characterId === id);
          return {
            id,
            name,
            label: name,
            ...(demo && { demo: true }),
            ...(hidden && { hidden: true }),
            portrait,
            accessTier,
            ...(voiceModes && { voiceModes }),
            availableRevision: head?.revision ?? null,
            artifact: head
              ? {
                  bytes: head.artifact.bytes,
                  unpackedBytes: head.artifact.unpackedBytes,
                  ...(head.artifact.localOnly && { localArchiveFile: head.artifact.file }),
                }
              : null,
            installed: owned
              .filter((entry) => !entry.voiceId)
              .map(({ revision, bytes }) => ({ revision, bytes })),
            voices: voices
              .filter((entry) => characterReleaseSupported(entry, compatibility))
              .map((entry) => ({
                id: entry.id,
                name: entry.name,
                revision: entry.revision,
                language: entry.language,
                engineId: entry.engineId,
                bytes: entry.artifact.bytes,
                unpackedBytes: entry.artifact.unpackedBytes,
                installed: owned.some(
                  ({ voiceId, revision }) => voiceId === entry.id && revision === entry.revision,
                ),
              })),
          };
        },
      ),
    };
  }

  function prepare(selection) {
    const target = characterTarget(catalog, selection, compatibility);
    const { bytes, unpackedBytes } = target.artifact;
    const current = read().installed.find((entry) => same(entry, target));
    return {
      characterId: target.characterId,
      revision: target.revision,
      ...(target.voiceId && { voiceId: target.voiceId }),
      bytes,
      unpackedBytes,
      ...(target.artifact.localOnly && { localOnly: true, localArchiveFile: target.artifact.file }),
      requiredFreeBytes: bytes + unpackedBytes + 4 * 1024 ** 2,
      installed: Boolean(current),
    };
  }

  function resolve(selection, { verifyBytes = true } = {}) {
    if (!selection) return null;
    const state = read();
    const item = state.installed
      .filter(
        (entry) =>
          entry.characterId === selection.characterId &&
          entry.voiceId === selection.voiceId &&
          (selection.revision === undefined || entry.revision === selection.revision),
      )
      .sort((a, b) => compareVersions(b.revision, a.revision))[0];
    return item ? checkedInstalled(item, { exact: false, verifyBytes }) : null;
  }

  function resolveActive() {
    const state = read();
    const item = state.installed.find((entry) => state.active && same(entry, state.active));
    return item ? checkedInstalled(item, { exact: false }) : null;
  }

  function voiceRemoved(selection) {
    if (!isCharacterId(selection?.characterId) || !isCharacterId(selection?.voiceId)) return false;
    return (read().removedVoices ?? []).some((item) => sameVoice(item, selection));
  }

  async function install(
    selection,
    {
      acceptDownload,
      signal,
      onProgress = () => {},
      pauseFile,
      sourceRoot,
      archive,
      downloadIfArchiveInvalid = false,
      repair = false,
    } = {},
  ) {
    if (acceptDownload !== true)
      throw characterError(
        'CHARACTER_CONSENT_REQUIRED',
        'Character installation requires confirmation',
      );
    const target = characterTarget(catalog, selection, compatibility);
    const unknownRevision = (cause) =>
      characterError(
        'CHARACTER_UNKNOWN_FILES',
        'The character folder belongs to an unknown revision',
        cause,
      );
    return withLock(
      async (state) => {
        signal?.throwIfAborted();
        const permission = await entitlements.authorize(target);
        if (
          !['available', 'offlineAllowed'].includes(permission) ||
          (permission === 'offlineAllowed' && !sourceRoot && !archive)
        )
          throw characterError(
            'CHARACTER_ENTITLEMENT_REQUIRED',
            'Character package access is unavailable',
          );
        const prior = state.installed.find((entry) => same(entry, target));
        const destination = receiptPath(root, target);
        if (prior && matchesRevision(destination, prior) && !repair) return snapshot();
        const incomplete = () => {
          try {
            return isIncompleteCharacterPack(destination, target);
          } catch (error) {
            throw unknownRevision(error);
          }
        };
        let repairingPartial = false;
        if (!prior && existsSync(destination)) {
          if (!isDirectory(destination)) throw unknownRevision();
          if (readdirSync(destination).length) {
            // A missing receipt is recoverable only when every file still matches the catalog.
            let inspection;
            try {
              inspection = inspectCharacterFiles(destination, target);
            } catch (error) {
              if (!incomplete()) throw unknownRevision(error);
              repairingPartial = true;
            }
            if (inspection) {
              save(updateInventory(state, receiptFields(target, inspection), true));
              const { bytes } = target.artifact;
              onProgress({
                characterId: target.characterId,
                voiceId: target.voiceId,
                revision: target.revision,
                phase: 'installed',
                received: bytes,
                total: bytes,
              });
              return snapshot();
            }
          }
        }
        const plan = prepare(selection);
        const requireSpace = (bytes) => {
          const disk = statfsSync(root, { bigint: true });
          if (disk.bavail * disk.bsize < BigInt(bytes))
            throw characterError(
              'CHARACTER_NO_SPACE',
              'There is not enough room for this character package',
            );
        };
        requireSpace(sourceRoot || archive ? plan.unpackedBytes : plan.requiredFreeBytes);
        const transaction = randomUUID();
        const directory = getStage(transaction);
        mkdirSync(directory, { mode: 0o700 });
        const payload = path.join(directory, 'payload');
        const report = (phase, fields) =>
          onProgress({
            characterId: target.characterId,
            voiceId: target.voiceId,
            revision: target.revision,
            phase,
            ...fields,
          });
        try {
          let verified;
          if (sourceRoot && !archive) {
            report('verifying');
            verified = copyCharacterSource(target, path.resolve(sourceRoot), payload);
          } else if (archive) {
            report('verifying');
            try {
              verified = await unpackCharacterArchive(archive, payload, target, { signal });
            } catch (error) {
              // An automatically found partial archive must not mask a published package.
              // Once extraction has started, keep the original staging error.
              if (
                !downloadIfArchiveInvalid ||
                permission !== 'available' ||
                target.artifact.localOnly ||
                !target.artifact.url ||
                signal?.aborted ||
                existsSync(payload) ||
                !unavailableLocalArchive.has(error?.code)
              )
                throw error;
              requireSpace(plan.requiredFreeBytes);
            }
          }
          if (!verified) {
            if (target.artifact.localOnly)
              throw characterError(
                'CHARACTER_LOCAL_REQUIRED',
                'Local character files are missing.',
              );
            report('downloading', { received: 0, total: plan.bytes });
            const downloaded = await downloadCharacterArchive(target.artifact, downloads, {
              signal,
              fetchImpl,
              pauseFile: pauseFile ?? path.join(cache, 'resume-transfer'),
              progress: (value) => report('downloading', value),
            });
            report('verifying');
            verified = await unpackCharacterArchive(downloaded, payload, target, { signal });
          }
          signal?.throwIfAborted();
          const item = receiptFields(target, verified);
          checkCharacterPathLinks(destination);
          if (existsSync(destination)) {
            // The same signed inventory safely repairs a missing inventory file or
            // manifest, provided nothing foreign has been added to the directory.
            if (!prior) {
              if (
                !isDirectory(destination) ||
                (readdirSync(destination).length && !(repairingPartial && incomplete()))
              )
                throw unknownRevision();
            } else if (prior.inventorySha256 === item.inventorySha256) {
              ensureExactTree(destination, verified.files);
            } else {
              inspectCharacterFiles(destination, prior, { verifyBytes: false, readPackage: false });
            }
          }
          mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
          save({ ...state, pending: { kind: 'install', transaction, item } });
          if (existsSync(destination)) renameSync(destination, path.join(directory, 'previous'));
          renameSync(payload, destination);
          save(updateInventory(state, item, true));
          report('installed', { received: plan.bytes, total: plan.bytes });
        } finally {
          if (!read().pending && existsSync(directory)) cleanupStage(directory);
        }
        return snapshot();
      },
      { action: repair ? 'repair' : 'install', target },
    );
  }

  function activate(selection) {
    const target = characterTarget(catalog, selection, compatibility);
    if (target.voiceId)
      throw characterError('CHARACTER_INVALID_PACK', 'A voice cannot be activated as a character');
    return withLock(
      async (state) => {
        const item = state.installed.find((entry) => same(entry, target));
        if (!item)
          throw characterError(
            'CHARACTER_NOT_INSTALLED',
            'Install the character before activating it',
          );
        const permission = await entitlements.authorize(target);
        if (!['available', 'offlineAllowed'].includes(permission))
          throw characterError(
            'CHARACTER_ENTITLEMENT_REQUIRED',
            'Character package access is unavailable',
          );
        checkedInstalled(item, { exact: false });
        save({
          ...state,
          initialized: true,
          active: { characterId: item.characterId, revision: item.revision },
        });
        return snapshot();
      },
      { action: 'activate', target },
    );
  }

  function deactivate() {
    return withLock(
      (state) => {
        save({ ...state, initialized: true, active: null });
        return snapshot();
      },
      { action: 'deactivate' },
    );
  }

  function remove(selection) {
    return withLock(
      (state) => {
        const item = state.installed.find(
          (entry) =>
            entry.characterId === selection?.characterId &&
            entry.voiceId === selection?.voiceId &&
            entry.revision === selection?.revision,
        );
        if (!item) return snapshot();
        if (state.active && same(state.active, item))
          throw characterError(
            'CHARACTER_ACTIVE',
            'Select a different character or text mode before removing this character',
          );
        const destination = receiptPath(root, item);
        if (!existsSync(destination)) {
          save(updateInventory(state, item, false));
          clearDownload(item);
          return snapshot();
        }
        inspectCharacterFiles(destination, item, { verifyBytes: false, readPackage: false });
        const transaction = randomUUID();
        const directory = getStage(transaction);
        mkdirSync(directory, { mode: 0o700 });
        save({ ...state, pending: { kind: 'remove', transaction, item } });
        renameSync(destination, path.join(directory, 'previous'));
        save(updateInventory(state, item, false));
        cleanupStage(directory);
        clearDownload(item);
        return snapshot();
      },
      { action: 'remove', target: selection },
    );
  }

  return Object.freeze({
    snapshot,
    prepare,
    resolve,
    resolveActive,
    voiceRemoved,
    restoreSetupInventory,
    install,
    activate,
    deactivate,
    remove,
    recover: () => withLock(() => snapshot()),
  });
}

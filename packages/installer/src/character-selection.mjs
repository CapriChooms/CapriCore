// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, lstatSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  characterCatalog,
  characterReleaseSupported,
  characterTarget,
  validateCharacterCatalog,
} from '../../characters/src/catalog.mjs';
import { checkCharacterPathLinks } from '../../characters/src/contracts.mjs';
import { openCharacterStore } from '../../characters/src/store.mjs';
import localJohnny from '../../characters/local-johnny.json' with { type: 'json' };
import { fileHash } from './download.mjs';
import { replaceSourceFile } from './replace-source-file.mjs';

export const setupCharacterCatalog = validateCharacterCatalog({
  ...characterCatalog,
  characters: [...characterCatalog.characters, localJohnny],
});

export function setupCharacterSelection(request, target, version, sourceRoot) {
  // An older request can still repair the application without selecting a new
  // character or implicitly fetching a pack.
  if (request.schemaVersion === 1 && !Object.hasOwn(request, 'characterId')) return null;
  if (!request.characterId || request.characterId === 'none')
    throw new Error('Choose a character before continuing setup.');
  if (typeof request.characterRevision !== 'string' || typeof request.characterSha256 !== 'string')
    throw new Error('Character selection does not match this Setup catalog.');
  const selection = { characterId: request.characterId, revision: request.characterRevision };
  const entry = characterTarget(setupCharacterCatalog, selection, { version });
  if (entry.artifact.sha256 !== request.characterSha256 || entry.accessTier !== 'free')
    throw new Error('Character selection does not match this Setup catalog.');
  const store = openCharacterStore(target, { version, catalog: setupCharacterCatalog });
  const { voiceModes } = setupCharacterCatalog.characters.find(
    ({ id }) => id === entry.characterId,
  );
  const estimate = store.prepare(selection);
  const localArchive = setupCharacterArchive(entry.artifact.file, sourceRoot, target);
  if (entry.artifact.localOnly && !estimate.installed && !localArchive)
    throw new Error('The local character package is missing from this setup.');
  return {
    ...selection,
    requiredBytes: estimate.installed
      ? 0
      : estimate.requiredFreeBytes - (localArchive ? estimate.bytes : 0),
    downloadBytes: estimate.installed || localArchive ? 0 : estimate.bytes,
    voiceModes,
    file: entry.artifact.file,
  };
}

export function setupCharacterArchive(file, sourceRoot, target) {
  for (const directory of [
    sourceRoot && path.join(sourceRoot, '.bundled-characters'),
    target && path.join(target, '.runtime/character-artifacts'),
  ]) {
    if (!directory) continue;
    const archive = path.join(directory, file);
    if (existsSync(archive)) return archive;
  }
  return neighboringCharacterArchive(file);
}

export async function installSetupCharacter(
  store,
  selection,
  { file, sourceRoot, target, legacyRoot, ...options },
) {
  const archive = setupCharacterArchive(file, sourceRoot, target);
  try {
    try {
      await store.install(selection, {
        ...options,
        acceptDownload: true,
        archive,
        downloadIfArchiveInvalid: true,
        ...(!archive && legacyRoot && { sourceRoot: legacyRoot }),
      });
    } catch (error) {
      if (archive || !legacyRoot || error?.code !== 'CHARACTER_LEGACY_MISMATCH') throw error;
      await store.install(selection, { ...options, acceptDownload: true });
    }
  } catch (error) {
    if (error?.httpStatus !== 404) throw error;
    throw Object.assign(
      new Error(
        'Could not download ' +
          file +
          ' (HTTP 404). For a private preview, sign in to GitHub in your browser and download this file from the same release as CapriCore Setup. Put the file next to the Setup .exe and retry. You can also use the full Setup from that release.',
        { cause: error },
      ),
      { code: 'CHARACTER_DOWNLOAD_NOT_FOUND', httpStatus: 404 },
    );
  }
}

function bundledCharacterArtifacts(sourceRoot, version) {
  return setupCharacterCatalog.characters
    .flatMap(({ revisions, voices }) => [...revisions, ...voices])
    .filter(
      ({ artifact, ...entry }) =>
        characterReleaseSupported(entry, { version }) &&
        existsSync(path.join(sourceRoot, '.bundled-characters', artifact.file)),
    )
    .map(({ artifact }) => artifact);
}

export function setupCharacterCacheBytes(sourceRoot, target, version) {
  return bundledCharacterArtifacts(sourceRoot, version).reduce((total, { file, bytes }) => {
    const destination = path.join(target, '.runtime/character-artifacts', file);
    checkCharacterPathLinks(destination);
    const existing = existsSync(destination) ? lstatSync(destination) : undefined;
    return total + (existing?.isFile() && existing.size === bytes ? 0 : bytes);
  }, 0);
}

export async function retainSetupCharacterArchive(sourceRoot, target, version, signal) {
  for (const artifact of bundledCharacterArtifacts(sourceRoot, version))
    await retainBundledArchive(artifact, sourceRoot, target, signal);
}

async function retainBundledArchive({ file, bytes, sha256 }, sourceRoot, target, signal) {
  const source = path.join(sourceRoot, '.bundled-characters', file);
  if (!existsSync(source)) return;
  checkCharacterPathLinks(source);
  const info = lstatSync(source);
  if (!info.isFile() || info.size !== bytes || (await fileHash(source)) !== sha256)
    throw new Error('The included character package failed verification.');
  const destination = path.join(target, '.runtime/character-artifacts', file);
  checkCharacterPathLinks(destination);
  if (source === destination) return;
  const existing = existsSync(destination) ? lstatSync(destination) : undefined;
  if (existing?.isFile() && existing.size === bytes && (await fileHash(destination)) === sha256)
    return;
  mkdirSync(path.dirname(destination), { recursive: true });
  await replaceSourceFile(source, destination, { root: target, signal });
}

export function setupCharacterVoice(character, voiceMode, target, version, sourceRoot) {
  const characterId = character?.characterId;
  const modes = characterId === 'capri' ? ['bundled', 'qwen', 'qwen-ru'] : ['bundled', 'qwen-ru'];
  if (!['capri', 'johnny'].includes(characterId) || !modes.includes(voiceMode)) return null;
  const voiceId = characterId + (voiceMode === 'qwen-ru' ? '-ru-v1' : '-en-v1');
  const selection = { characterId, voiceId };
  const entry = characterTarget(setupCharacterCatalog, selection, { version });
  const pinned = { ...selection, revision: entry.revision };
  const store = openCharacterStore(target, { version, catalog: setupCharacterCatalog });
  const estimate = store.prepare(pinned);
  const localArchive = setupCharacterArchive(entry.artifact.file, sourceRoot, target);
  if (entry.artifact.localOnly && !localArchive && !store.resolve(pinned))
    throw new Error('The local voice package is missing from this setup.');
  return {
    ...pinned,
    file: entry.artifact.file,
    requiredBytes: estimate.installed
      ? 0
      : estimate.requiredFreeBytes - (localArchive ? estimate.bytes : 0),
    downloadBytes: estimate.installed || localArchive ? 0 : estimate.bytes,
  };
}

export function neighboringCharacterArchive(file) {
  const setup = process.env.CAPRI_SETUP_LAUNCHER;
  if (!file || !path.isAbsolute(setup ?? '')) return undefined;
  const archive = path.join(path.dirname(setup), file);
  return existsSync(archive) ? archive : undefined;
}

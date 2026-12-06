// SPDX-License-Identifier: GPL-3.0-only
import { verify } from 'node:crypto';
import { compareVersions, parseVersion } from '../../updater/src/releases.mjs';
import rawCatalog from '../catalog.json' with { type: 'json' };
import coreRelease from '../../../config/release.json' with { type: 'json' };
import {
  MAX_CHARACTER_BYTES,
  MAX_METADATA_BYTES,
  PACK_SCHEMA,
  characterError,
  isCharacterDirectory,
  isCharacterHash,
  isCharacterId,
  isCharacterRevision,
  isRecord,
} from './contracts.mjs';

const trustedDownloadHosts = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

export function characterArtifactUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw characterError('CHARACTER_DOWNLOAD_URL', 'Invalid character archive URL');
  }
  if (
    url.protocol !== 'https:' ||
    !trustedDownloadHosts.has(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    (url.hostname === 'github.com' &&
      !/^\/CapriChooms\/(?:CapriCore|Capri)\/releases\/download\/v[a-zA-Z\d.-]+\/[a-zA-Z\d.-]+$/.test(
        url.pathname,
      ))
  )
    throw characterError('CHARACTER_DOWNLOAD_URL', 'Unapproved character archive URL');
  return url;
}

function validateArtifact(artifact) {
  if (
    !isRecord(artifact) ||
    typeof artifact.file !== 'string' ||
    !/^[a-z0-9][a-z0-9.-]{1,82}\.tar\.gz$/.test(artifact.file) ||
    ![artifact.sha256, artifact.inventorySha256].every(isCharacterHash) ||
    ![artifact.bytes, artifact.unpackedBytes].every(
      (value) => Number.isSafeInteger(value) && value > 0 && value <= MAX_CHARACTER_BYTES,
    )
  )
    throw characterError('CHARACTER_INVALID_CATALOG', 'Invalid character archive specification');
  if (artifact.localOnly === true && artifact.url === undefined) return artifact;
  if (
    decodeURIComponent(characterArtifactUrl(artifact.url).pathname.split('/').at(-1)) !==
    artifact.file
  )
    throw characterError(
      'CHARACTER_INVALID_CATALOG',
      'Character archive URL does not match the selected asset',
    );
  return artifact;
}

function validateRevision(revision) {
  if (
    !isRecord(revision) ||
    !isCharacterRevision(revision.revision) ||
    !['stable', 'experimental'].includes(revision.channel) ||
    !isCharacterRevision(revision.minimumCore) ||
    !isCharacterRevision(revision.beforeCore) ||
    compareVersions(revision.minimumCore, revision.beforeCore) >= 0
  )
    throw characterError('CHARACTER_INVALID_CATALOG', 'Invalid character revision compatibility');
  validateArtifact(revision.artifact);
}

function validateVoice(voice) {
  if (
    !isRecord(voice) ||
    !isCharacterId(voice.id) ||
    typeof voice.name !== 'string' ||
    !voice.name ||
    voice.name.length > 100 ||
    !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(voice.language) ||
    !['chatterbox-turbo', 'qwen3-tts'].includes(voice.engineId)
  )
    throw characterError('CHARACTER_INVALID_CATALOG', 'Invalid character voice catalog entry');
  validateRevision(voice);
}

export function validateCharacterCatalog(catalog) {
  if (
    !isRecord(catalog) ||
    catalog.schemaVersion !== PACK_SCHEMA ||
    !Number.isSafeInteger(catalog.sequence) ||
    catalog.sequence < 1 ||
    !Array.isArray(catalog.characters) ||
    !catalog.characters.length ||
    catalog.characters.length > 64
  )
    throw characterError('CHARACTER_INVALID_CATALOG', 'Invalid character catalog');
  const ids = new Set();
  const directories = new Set();
  for (const item of catalog.characters) {
    if (
      !isRecord(item) ||
      !isCharacterId(item.id) ||
      ids.has(item.id) ||
      typeof item.name !== 'string' ||
      !item.name ||
      item.name.length > 60 ||
      !isCharacterDirectory(item.directory, item.id) ||
      directories.has(item.directory.toLowerCase()) ||
      item.portrait !== item.id ||
      !['free', 'paid'].includes(item.accessTier) ||
      (item.hidden !== undefined && typeof item.hidden !== 'boolean') ||
      !Array.isArray(item.revisions) ||
      item.revisions.length > 64 ||
      !Array.isArray(item.voices) ||
      item.voices.length > 64
    )
      throw characterError(
        'CHARACTER_INVALID_CATALOG',
        'Invalid or duplicate character catalog entry',
      );
    ids.add(item.id);
    directories.add(item.directory.toLowerCase());
    for (const revision of item.revisions) validateRevision(revision);
    for (const voice of item.voices) validateVoice(voice);
    if (
      new Set(item.revisions.map(({ revision }) => revision)).size !== item.revisions.length ||
      new Set(item.voices.map(({ id, revision }) => id + '/' + revision)).size !==
        item.voices.length
    )
      throw characterError('CHARACTER_INVALID_CATALOG', 'Duplicate catalog revisions');
  }
  return catalog;
}

export const characterCatalog = validateCharacterCatalog(rawCatalog);

export function characterReleaseSupported(
  revision,
  { version = coreRelease.tag, experimental } = {},
) {
  const pre = parseVersion(version).pre.length > 0;
  if ((experimental ?? pre) === false && revision.channel === 'experimental') return false;
  return (
    compareVersions(version, revision.minimumCore) >= 0 &&
    compareVersions(version, revision.beforeCore) < 0
  );
}

export function findCharacter(catalog, characterId) {
  if (!isCharacterId(characterId)) throw characterError('CHARACTER_UNKNOWN', 'Unknown character');
  const entry = catalog.characters.find(({ id }) => id === characterId);
  if (!entry) throw characterError('CHARACTER_UNKNOWN', 'Unknown character');
  return entry;
}

export function characterTarget(catalog, selection, compatibility) {
  const item = findCharacter(catalog, selection?.characterId);
  if (
    (selection.revision !== undefined && !isCharacterRevision(selection.revision)) ||
    (selection.voiceId !== undefined && !isCharacterId(selection.voiceId))
  )
    throw characterError('CHARACTER_REVISION_UNAVAILABLE', 'Invalid character revision');
  const records = selection.voiceId
    ? item.voices.filter(({ id }) => id === selection.voiceId)
    : item.revisions;
  const entry = records
    .filter(
      (candidate) =>
        (selection.revision === undefined || candidate.revision === selection.revision) &&
        characterReleaseSupported(candidate, compatibility),
    )
    .sort((a, b) => compareVersions(b.revision, a.revision))[0];
  if (!entry)
    throw characterError(
      'CHARACTER_REVISION_UNAVAILABLE',
      'This character revision is unavailable',
    );
  return {
    ...entry,
    characterId: item.id,
    directory: item.directory,
    accessTier: item.accessTier,
    ...(selection.voiceId && { voiceId: selection.voiceId }),
  };
}

export const freeEntitlements = Object.freeze({
  async authorize({ accessTier }) {
    return accessTier === 'free' ? 'available' : 'needsAccount';
  },
});

export function verifySignedCharacterCatalog(
  payload,
  signature,
  key,
  { minimumSequence = 1, now = Date.now(), experimental = false } = {},
) {
  if (
    !Buffer.isBuffer(payload) ||
    payload.length > MAX_METADATA_BYTES ||
    !Buffer.isBuffer(signature) ||
    signature.length !== 64 ||
    key?.asymmetricKeyType !== 'ed25519' ||
    !verify(null, payload, key, signature)
  )
    throw characterError('CHARACTER_INVALID_SIGNATURE', 'Character catalog signature is invalid');
  const catalog = validateCharacterCatalog(JSON.parse(payload.toString('utf8')));
  if (
    catalog.sequence < minimumSequence ||
    !Number.isFinite(Date.parse(catalog.expires)) ||
    now >= Date.parse(catalog.expires) ||
    !['stable', 'experimental'].includes(catalog.channel) ||
    (!experimental && catalog.channel === 'experimental')
  )
    throw characterError('CHARACTER_CATALOG_STALE', 'Character catalog is expired or incompatible');
  return catalog;
}

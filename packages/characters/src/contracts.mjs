// SPDX-License-Identifier: GPL-3.0-only
import { lstatSync } from 'node:fs';
import path from 'node:path';

export const PACK_SCHEMA = 1;
export const MAX_CHARACTER_FILES = 2048;
export const MAX_CHARACTER_BYTES = 2 * 1024 ** 3;
export const MAX_METADATA_BYTES = 512 * 1024;
export const packageFile = 'pack.json';
export const inventoryFile = 'files.manifest.json';

const safeAsset = /\.(?:json|md|txt|png|webp|jpe?g|wav|ogg|onnx|safetensors|meshbin)$/i;
const windowsDevice = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i;
const idPattern = /^[a-z][a-z0-9-]{0,39}$/;
const revisionPattern =
  /^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})(?:-[a-z0-9]+(?:[.-][a-z0-9]+)*)?$/;
const shaPattern = /^[a-f0-9]{64}$/;

export const isRecord = (value) => value && typeof value === 'object' && !Array.isArray(value);
export const isCharacterId = (value) =>
  typeof value === 'string' && idPattern.test(value) && !windowsDevice.test(value);
export const isCharacterDirectory = (value, id) =>
  typeof value === 'string' &&
  /^[A-Z][a-zA-Z0-9-]{0,39}$/.test(value) &&
  value.toLowerCase() === id &&
  isCharacterId(id);
export const isCharacterRevision = (value) =>
  typeof value === 'string' && value.length <= 45 && revisionPattern.test(value);
export const isCharacterHash = (value) => typeof value === 'string' && shaPattern.test(value);

export function characterError(code, message, cause) {
  return Object.assign(new Error(message, { cause }), { code });
}

export function isCharacterPath(file) {
  return (
    typeof file === 'string' &&
    file.length <= 100 &&
    safeAsset.test(file) &&
    file
      .split('/')
      .every(
        (segment) =>
          /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(segment) &&
          !segment.endsWith('.') &&
          !windowsDevice.test(segment),
      )
  );
}

export function checkedCharacterPath(root, name) {
  if (!isCharacterPath(name))
    throw characterError('CHARACTER_INVALID_PATH', 'Invalid character resource path');
  return path.join(root, ...name.split('/'));
}

export function checkCharacterPathLinks(filename) {
  for (let current = path.resolve(filename); ; current = path.dirname(current)) {
    const info = lstatSync(current, { throwIfNoEntry: false });
    if (info && (info.isSymbolicLink() || (info.isFile() && info.nlink !== 1)))
      throw characterError(
        'CHARACTER_INVALID_PATH',
        'Character paths cannot contain filesystem links',
      );
    if (current === path.dirname(current)) return;
  }
}

export function validateInventory(entries, limit = MAX_CHARACTER_BYTES) {
  if (!Array.isArray(entries) || !entries.length || entries.length > MAX_CHARACTER_FILES)
    throw characterError('CHARACTER_INVALID_INVENTORY', 'Invalid character package inventory');
  let bytes = 0;
  const files = new Set();
  const spellings = new Map();
  for (const entry of entries) {
    if (
      !isRecord(entry) ||
      !isCharacterPath(entry.path) ||
      entry.path.toLowerCase() === inventoryFile ||
      !Number.isSafeInteger(entry.bytes) ||
      entry.bytes < 1 ||
      !isCharacterHash(entry.sha256)
    )
      throw characterError('CHARACTER_INVALID_INVENTORY', 'Invalid character inventory entry');
    let prefix = '';
    for (const segment of entry.path.split('/')) {
      prefix += (prefix ? '/' : '') + segment;
      const spelling = spellings.get(prefix.toLowerCase());
      if (spelling && spelling !== prefix)
        throw characterError(
          'CHARACTER_INVALID_INVENTORY',
          'Character inventory contains a case collision',
        );
      spellings.set(prefix.toLowerCase(), prefix);
    }
    const key = entry.path.toLowerCase();
    if (files.has(key))
      throw characterError('CHARACTER_INVALID_INVENTORY', 'Duplicate character inventory path');
    files.add(key);
    bytes += entry.bytes;
    if (bytes > limit)
      throw characterError(
        'CHARACTER_INVALID_INVENTORY',
        'Character inventory exceeds the unpacked size limit',
      );
  }
  for (const entry of files) {
    const segments = entry.split('/');
    while (segments.pop()) {
      if (files.has(segments.join('/')))
        throw characterError(
          'CHARACTER_INVALID_INVENTORY',
          'Character inventory contains a file and directory at the same path',
        );
    }
  }
  return bytes;
}

export function validatePackManifest(manifest, target, files) {
  const resources = new Set(files.map(({ path: name }) => name));
  if (
    !isRecord(manifest) ||
    manifest.schemaVersion !== PACK_SCHEMA ||
    manifest.id !== target.characterId ||
    manifest.revision !== target.revision ||
    manifest.directory !== target.directory ||
    manifest.kind !== (target.voiceId ? 'voice' : 'art') ||
    !resources.has(packageFile)
  )
    throw characterError(
      'CHARACTER_INVALID_PACK',
      'Character package identity did not match the catalog',
    );

  if (target.voiceId) {
    if (
      manifest.voiceId !== target.voiceId ||
      !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(manifest.language) ||
      !['chatterbox-turbo', 'qwen3-tts'].includes(manifest.engineId) ||
      !resources.has(manifest.voiceProfile)
    )
      throw characterError('CHARACTER_INVALID_PACK', 'Invalid character voice package metadata');
    return manifest;
  }

  if (
    !['sprite-2d-v1', 'mesh-3d-v1'].includes(manifest.rigFormat) ||
    ![manifest.rig, manifest.portrait, manifest.personality, manifest.voiceCatalog].every(
      (name) => isCharacterPath(name) && resources.has(name),
    )
  )
    throw characterError('CHARACTER_INVALID_PACK', 'Invalid character resource references');
  return manifest;
}

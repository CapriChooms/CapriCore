// SPDX-License-Identifier: GPL-3.0-only
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  ACTIVE_AVATAR_CATALOG,
  ACTIVE_AVATAR_POSES,
  requireCapriAvatar,
} from '../../../apps/desktop/avatar-catalog.mjs';
import { loadMusicArtwork, musicArtworkSourceFiles } from '../../../apps/desktop/music-artwork.mjs';
import { startupIntroSourceFiles } from '../../../apps/desktop/startup-intro-assets.mjs';
import { hangingCelAssetNames } from '../../../apps/desktop/renderer/hanging-cels.mjs';
import { gripArt } from '../../../apps/desktop/renderer/music-grip-art.mjs';
import {
  BUNDLED_VOICE_LOCATIONS,
  validateRussianVoicePack,
  validateVoicePack,
} from '../../installer/src/voice-pack.mjs';
import voiceUpstream from '../../../config/voice-upstream.json' with { type: 'json' };
import russian from '../../../config/qwen-ru-voice.json' with { type: 'json' };
import {
  PACK_SCHEMA,
  characterError,
  checkedCharacterPath,
  checkCharacterPathLinks,
  isCharacterId,
  packageFile,
  inventoryFile,
} from './contracts.mjs';
import { inspectCharacterFiles } from './archive.mjs';

const project = path.resolve(import.meta.dirname, '../../..');
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export const capriOptionalSourceFiles = [
  'assets/default/capri-blink-pose.png',
  'assets/default/capri-blink-eyes.png',
  'assets/default/capri-face-poses.png',
  'assets/default/capri-face-poses.json',
  'assets/default/capri-face-gestures.png',
  'assets/default/capri-face-gestures.json',
  'assets/default/capri-wave.webp',
  'assets/default/capri-headpat.png',
  'assets/default/hanging-cels/geometry.json',
  ...Object.keys(gripArt).map((id) => 'assets/default/music-grip-plates/' + id + '.png'),
  ...hangingCelAssetNames.map((name) => 'assets/default/hanging-cels/' + name + '.webp'),
];

export function isCharacterSource(name) {
  return (
    name.startsWith('assets/capri/') ||
    name.startsWith('assets/character-sources/') ||
    name.startsWith('assets/default/capri-music-v1/') ||
    capriOptionalSourceFiles.includes(name)
  );
}

function readSource(root, name) {
  const filename = checkedCharacterPath(root, name);
  checkCharacterPathLinks(filename);
  const info = lstatSync(filename);
  if (!info.isFile() || info.size < 1 || info.size > 64 * 1024 ** 2)
    throw characterError('CHARACTER_INVALID_SOURCE', 'Character source asset is invalid');
  const bytes = readFileSync(filename);
  if (/\.(?:json|txt|md)$/.test(name))
    return Buffer.from(
      bytes
        .toString('utf8')
        .replace(/^\uFEFF/, '')
        .replace(/\r\n/g, '\n'),
    );
  return bytes;
}

function sourceTree(root, prefix = '') {
  const folder = path.join(root, prefix);
  checkCharacterPathLinks(folder);
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const name = prefix + entry.name;
    return entry.isDirectory() ? sourceTree(root, name + '/') : [name];
  });
}

function capriSourceFiles(root) {
  const catalog = requireCapriAvatar(root, { source: true });
  loadMusicArtwork(root, { optional: false });
  return [
    ...new Set([
      ACTIVE_AVATAR_CATALOG,
      ACTIVE_AVATAR_POSES,
      ...catalog.frames
        .map((frame) => path.relative(root, frame.file).split(path.sep).join('/'))
        .filter((name) => name.startsWith('assets/capri/')),
      ...startupIntroSourceFiles(root),
      ...musicArtworkSourceFiles(root),
      ...capriOptionalSourceFiles,
    ]),
  ];
}

export function hasCharacterArtSource(root, characterId) {
  if (!isCharacterId(characterId)) return false;
  if (characterId === 'capri') return existsSync(path.join(root, ACTIVE_AVATAR_CATALOG));
  const marker = characterId === 'johnny' ? 'Rig/character.meshbin' : 'Rig/rig.json';
  return existsSync(path.join(root, 'assets', 'character-sources', characterId, marker));
}

export function makeArtSource(target, sourceRoot = project) {
  const name = target.characterId;
  if (!isCharacterId(name))
    throw characterError('CHARACTER_INVALID_SOURCE', 'No local source for this character');
  const capri = name === 'capri';
  const artRoot = capri ? sourceRoot : path.join(sourceRoot, 'assets', 'character-sources', name);
  const files = (capri ? capriSourceFiles(artRoot) : sourceTree(artRoot)).map((file) => ({
    name: file,
    bytes: readSource(artRoot, file),
  }));
  const metadata = new Set(files.map((file) => file.name));
  const manifest = {
    schemaVersion: PACK_SCHEMA,
    id: name,
    ...(!capri && {
      name: name === 'johnny' ? 'Johnny Silverhand' : (target.name ?? target.directory),
    }),
    kind: 'art',
    directory: target.directory,
    revision: target.revision,
    rigFormat: name === 'johnny' ? 'mesh-3d-v1' : 'sprite-2d-v1',
    rig: 'Rig/rig.json',
    portrait: 'Portraits/neutral.webp',
    personality: 'Personality/default.md',
    voiceCatalog: 'voice-catalog.json',
  };

  const add = (name, bytes) => {
    if (metadata.has(name))
      throw characterError(
        'CHARACTER_INVALID_SOURCE',
        'A local character asset shadows package metadata',
      );
    files.push({ name, bytes });
  };
  add(packageFile, json(manifest));
  if (!metadata.has(manifest.portrait))
    add(manifest.portrait, readSource(project, 'packages/characters/previews/' + name + '.webp'));
  if (!metadata.has(manifest.personality)) {
    const personality = capri
      ? 'You are Capri, the vivid black, red and green companion in CapriCore. Respond naturally as Capri. Use the app’s current avatar context when describing your visible position, expression or movements.\n'
      : 'You are ' +
        manifest.name +
        ' in CapriCore. Use the current avatar context to describe your appearance and pose.\n';
    add(manifest.personality, Buffer.from(personality));
  }
  if (!metadata.has(manifest.voiceCatalog))
    add(
      manifest.voiceCatalog,
      json({
        schemaVersion: PACK_SCHEMA,
        voices: capri ? ['capri-en-v1', 'capri-ru-v1'] : [],
        models: capri
          ? [
              'chatterbox-turbo',
              'chatterbox-multilingual-v3',
              'chatterbox-multilingual-pt-br',
              'qwen3-tts-0.6b-base',
              'qwen3-tts-1.7b-capri-ru',
              'breeze-tts-2-q4-k',
            ]
          : [],
      }),
    );
  if (capri)
    add(
      manifest.rig,
      json({
        schemaVersion: PACK_SCHEMA,
        kind: 'capri',
        spriteManifest: ACTIVE_AVATAR_CATALOG,
        poseManifest: ACTIVE_AVATAR_POSES,
      }),
    );
  return files;
}

export function makeVoiceSource(target, root) {
  if (target.characterId !== 'capri' || !['capri-en-v1', 'capri-ru-v1'].includes(target.voiceId))
    throw characterError('CHARACTER_INVALID_SOURCE', 'No reviewed local source for this voice');
  const english = target.voiceId === 'capri-en-v1';
  const manifest = {
    schemaVersion: PACK_SCHEMA,
    id: target.characterId,
    kind: 'voice',
    directory: target.directory,
    revision: target.revision,
    voiceId: target.voiceId,
    language: english ? 'en' : 'ru',
    engineId: english ? 'chatterbox-turbo' : 'qwen3-tts',
    voiceProfile: 'voice-profile.json',
  };
  const metadata = { name: packageFile, bytes: json(manifest) };
  if (english) {
    const { entries } = validateVoicePack(root, voiceUpstream.model);
    return [
      metadata,
      ...entries.map(({ file: name }) => ({ name, bytes: readSource(root, name) })),
    ];
  }
  validateRussianVoicePack(root);
  return [
    metadata,
    {
      name: manifest.voiceProfile,
      bytes: json({
        schemaVersion: PACK_SCHEMA,
        id: target.voiceId,
        engine: manifest.engineId,
        language: manifest.language,
        files: russian.pack.files,
      }),
    },
    ...russian.pack.files.map(({ file: name }) => ({ name, bytes: readSource(root, name) })),
  ];
}

function sourceInventory(files) {
  files.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return json({
    schemaVersion: PACK_SCHEMA,
    files: files.map(({ name, bytes }) => ({
      path: name,
      bytes: bytes.length,
      sha256: sha256(bytes),
    })),
  });
}

/** A verified development or legacy source seeds the same package as the release archive. */
export function copyCharacterSource(target, sourceRoot, destination) {
  const candidates =
    target.voiceId === 'capri-en-v1' ? BUNDLED_VOICE_LOCATIONS : [russian.pack.directory];
  let files;
  if (target.voiceId) {
    for (const folder of candidates) {
      const source = path.join(sourceRoot, folder);
      if (!existsSync(source)) continue;
      try {
        const candidate = makeVoiceSource(target, source);
        if (sha256(sourceInventory(candidate)) === target.artifact.inventorySha256) {
          files = candidate;
          break;
        }
      } catch (error) {
        if (error.code === 'CHARACTER_INVALID_PATH') throw error;
      }
    }
  } else {
    files = makeArtSource(target, sourceRoot);
  }
  if (!files)
    throw characterError('CHARACTER_LEGACY_MISMATCH', 'No reviewed local voice pack is available');
  const inventory = sourceInventory(files);
  if (sha256(inventory) !== target.artifact.inventorySha256)
    throw characterError(
      'CHARACTER_LEGACY_MISMATCH',
      'Existing files differ from the reviewed character package',
    );
  mkdirSync(destination, { mode: 0o700 });
  for (const { name, bytes } of [...files, { name: inventoryFile, bytes: inventory }]) {
    const file = checkedCharacterPath(destination, name);
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
  }
  return inspectCharacterFiles(destination, target);
}

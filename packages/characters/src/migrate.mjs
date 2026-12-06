// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../../runtime/src/atomic-json.mjs';
import { readCharacterMetadata } from './archive.mjs';
import { checkCharacterPathLinks } from './contracts.mjs';
import { openCharacterStore } from './store.mjs';

const markers = [
  '.capri-install.json',
  'data/desktop/transcript.json',
  'data/desktop/profile',
  'data/speech/voice-selections.json',
  'data/workspace/PERSONALITY.md',
];

export function hasLegacyCapriProfile(root) {
  return markers.some((entry) => {
    const file = path.join(root, entry);
    checkCharacterPathLinks(file);
    return existsSync(file);
  });
}

function preserveLegacyReceipt(root, sourceRoot) {
  const prior = path.join(sourceRoot, '.runtime/installer/source-files.json');
  const backup = path.join(root, '.runtime/characters/legacy-source-files.json');
  if (!existsSync(prior) || existsSync(backup)) return;
  checkCharacterPathLinks(backup);
  const { data } = readCharacterMetadata(prior);
  mkdirSync(path.dirname(backup), { recursive: true });
  writeJsonAtomic(backup, data);
}

/** Reuse verified art and keep the original encrypted profile and files in place. */
export async function migrateLegacyCapri(
  root,
  { sourceRoot = root, store = openCharacterStore(root), activate = true } = {},
) {
  const before = store.snapshot();
  if (before.initialized) return { status: 'already-configured', snapshot: before };
  if (!hasLegacyCapriProfile(root) && !hasLegacyCapriProfile(sourceRoot))
    return { status: 'not-found', snapshot: before };
  const capri = before.characters.find(({ id }) => id === 'capri');
  const revision = capri?.availableRevision;
  if (!revision)
    return {
      status: 'artwork-unavailable',
      snapshot: before,
      code: 'CHARACTER_REVISION_UNAVAILABLE',
    };
  const selection = { characterId: 'capri', revision };
  try {
    await store.install(selection, { acceptDownload: true, sourceRoot });
  } catch (error) {
    if (
      ![
        'CHARACTER_LEGACY_MISMATCH',
        'CHARACTER_INVALID_SOURCE',
        'CAPRI_ARTWORK_SOURCE_INVALID',
        'ENOENT',
      ].includes(error.code)
    )
      throw error;
    return { status: 'artwork-unavailable', snapshot: before, code: error.code };
  }
  for (const voice of capri.voices) {
    if (voice.installed || store.voiceRemoved({ characterId: 'capri', voiceId: voice.id }))
      continue;
    try {
      await store.install(
        { characterId: 'capri', voiceId: voice.id, revision: voice.revision },
        {
          acceptDownload: true,
          sourceRoot,
        },
      );
    } catch (error) {
      if (!['CHARACTER_LEGACY_MISMATCH', 'CHARACTER_NO_SPACE'].includes(error.code)) throw error;
    }
  }
  // Some older builds used a receipt that exceeded the metadata budget. Its
  // absence does not invalidate a verified pack or change the existing profile.
  try {
    preserveLegacyReceipt(root, sourceRoot);
  } catch (error) {
    if (!['CHARACTER_INVALID_ARCHIVE', 'ENOENT'].includes(error.code)) throw error;
  }
  return {
    status: 'migrated',
    snapshot: activate ? await store.activate(selection) : store.snapshot(),
  };
}

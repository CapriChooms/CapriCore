// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { characterCatalog } from '../../../packages/characters/src/catalog.mjs';
import {
  characterDirectory,
  characterSessionKey,
  johnnyPackPersonality,
} from '../../../packages/runtime/src/character-context.mjs';

const legacyFiles = ['data/desktop/transcript.json', 'data/workspace/PERSONALITY.md'];

export function legacyCharacterProfile(root) {
  return legacyFiles.some((file) => existsSync(path.join(root, file)));
}

export function characterProfile(root, state, active, sessionKey, { legacy = false } = {}) {
  const characterId = active?.characterId ?? (legacy ? 'capri' : null);
  const id = characterId ?? 'no-character';
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(id)) throw new Error('Invalid character profile.');
  if (id === 'capri')
    return {
      id,
      characterId,
      name: 'Capri',
      state,
      sessionKey,
      workspace: null,
      defaultPersona: null,
    };
  const directory = characterDirectory(path.join(root, 'data'), id);
  const name =
    id === 'johnny'
      ? 'Johnny Silverhand'
      : (characterCatalog.characters.find((entry) => entry.id === id)?.name ?? null);
  if (name !== null && (typeof name !== 'string' || !/^[\p{L}\p{N} .'-]{1,48}$/u.test(name)))
    throw new Error('Invalid character name.');
  const packPersona =
    active?.root && active.manifest?.personality
      ? readFileSync(path.join(active.root, active.manifest.personality), 'utf8').trim()
      : null;
  const defaultPersona =
    id === 'johnny'
      ? johnnyPackPersonality(packPersona)
      : (packPersona ??
        (name
          ? `You are ${name}, the active companion in CapriCore. Speak in the owner's selected language. Describe your appearance from the current avatar state.`
          : 'You are the text assistant in CapriCore. No desktop character is selected. Help the owner in their chosen language and follow the existing permissions for desktop actions.'));
  return {
    id,
    characterId,
    name: name ?? 'CapriCore',
    state: directory,
    workspace: path.join(directory, 'workspace'),
    sessionKey: characterSessionKey(sessionKey, characterId),
    defaultPersona,
  };
}

// SPDX-License-Identifier: GPL-3.0-only
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  characterCatalog,
  characterReleaseSupported,
} from '../../packages/characters/src/catalog.mjs';
import { checkCharacterPathLinks } from '../../packages/characters/src/contracts.mjs';
import { fileHash } from '../../packages/installer/src/download.mjs';
import { exportCharacters } from './character-pack-export.mjs';

const repository = path.resolve(import.meta.dirname, '../..');

export async function stageCharacterArtifacts(
  output,
  tag,
  {
    voiceDirectory = path.join(repository, '.runtime/character-artifacts'),
    packDirectory,
    requireVoices = false,
  } = {},
) {
  if (!packDirectory) {
    const produced = await exportCharacters({ output, tag });
    const generated = JSON.parse(readFileSync(produced.catalog, 'utf8'));
    if (JSON.stringify(generated) !== JSON.stringify(characterCatalog))
      throw new Error(
        'Character artifacts differ from the built-in catalog. Review and regenerate the catalog before building.',
      );
  }
  const assets = [];
  for (const character of characterCatalog.characters) {
    for (const entry of [...character.revisions, ...character.voices]) {
      if (!characterReleaseSupported(entry, { version: tag })) continue;
      const { file, bytes, sha256 } = entry.artifact;
      const destination = path.join(output, file);
      checkCharacterPathLinks(destination);
      const source = packDirectory
        ? path.join(packDirectory, file)
        : entry.engineId && !existsSync(destination)
          ? path.join(voiceDirectory, file)
          : destination;
      checkCharacterPathLinks(source);
      if (!existsSync(source) && !packDirectory && entry.engineId && !requireVoices) continue;
      if (
        !existsSync(source) ||
        !statSync(source).isFile() ||
        statSync(source).size !== bytes ||
        (await fileHash(source)) !== sha256
      ) {
        throw new Error('Character artifact missing or differs from the built-in catalog: ' + file);
      }
      if (source !== destination) copyFileSync(source, destination);
      assets.push({ file, bytes, sha256 });
    }
  }
  return assets;
}

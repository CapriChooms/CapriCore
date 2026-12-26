// SPDX-License-Identifier: GPL-3.0-only
import { existsSync, mkdirSync, mkdtempDisposableSync, renameSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadCharacterAvatar } from '../../apps/desktop/avatar-catalog.mjs';
import { parseVersion } from '../../packages/updater/src/releases.mjs';
import { writeJsonAtomic } from '../../packages/runtime/src/atomic-json.mjs';
import { fileHash } from '../../packages/installer/src/download.mjs';
import {
  exportCharacterArchive,
  unpackCharacterArchive,
} from '../../packages/characters/src/archive.mjs';
import {
  characterCatalog,
  validateCharacterCatalog,
} from '../../packages/characters/src/catalog.mjs';
import { checkCharacterPathLinks } from '../../packages/characters/src/contracts.mjs';
import { makeArtSource, makeVoiceSource } from '../../packages/characters/src/sources.mjs';
import voiceUpstream from '../../config/voice-upstream.json' with { type: 'json' };

const project = path.resolve(import.meta.dirname, '../..');
const catalogFile = path.join(project, 'packages/characters/catalog.json');

async function openEnglishSeed(archive, destination) {
  checkCharacterPathLinks(archive);
  if ((await fileHash(archive)) !== voiceUpstream.bundledPack.sha256)
    throw new Error('The English source archive does not match the released voice pin.');
  mkdirSync(destination);
  const [program, args] =
    process.platform === 'win32'
      ? ['tar.exe', ['-xf', archive, '-C', destination]]
      : ['unzip', ['-qq', archive, '-d', destination]];
  const result = spawnSync(program, args, { encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0)
    throw new Error('Could not extract the verified English voice archive.', {
      cause: result.error,
    });
}

export async function exportCharacters({
  output,
  tag = 'v1.4.0',
  sourceRoot = project,
  englishArchive,
  russianSource,
  writeBuiltin = false,
} = {}) {
  if (!output) throw new Error('Specify a character artifact output directory.');
  const release = parseVersion(tag);
  if (release.numbers[0] !== 1 || release.numbers[1] < 4)
    throw new Error('Character artifacts require a CapriCore 1.4.0 or newer tag.');
  const channel = release.pre.length ? 'experimental' : 'stable';
  const repository = channel === 'experimental' ? 'Capri' : 'CapriCore';
  const releaseTag = tag.startsWith('v') ? tag : 'v' + tag;
  const root = path.resolve(output);
  checkCharacterPathLinks(root);
  mkdirSync(root, { recursive: true });
  using temporary = mkdtempDisposableSync(path.join(root, 'character-export-'));
  const catalog = structuredClone(characterCatalog);
  let englishSource;
  if (englishArchive) {
    englishSource = path.join(temporary.path, 'english');
    await openEnglishSeed(path.resolve(englishArchive), englishSource);
  }
  const revision = '1.0.0';
  const compatibility = { revision, channel, minimumCore: '1.4.0-0', beforeCore: '2.0.0' };
  async function build(target, files, filename) {
    const temporaryFile = path.join(temporary.path, filename);
    const artifact = {
      file: filename,
      url:
        'https://github.com/CapriChooms/' +
        repository +
        '/releases/download/' +
        releaseTag +
        '/' +
        filename,
      ...(await exportCharacterArchive(temporaryFile, files)),
    };
    const check = path.join(temporary.path, 'verified-' + filename);
    const verified = await unpackCharacterArchive(temporaryFile, check, { ...target, artifact });
    if (!target.voiceId) {
      const avatar = loadCharacterAvatar(
        { ...target, root: check, manifest: verified.manifest },
        sourceRoot,
      );
      if (!avatar.catalog.animated || avatar.warning)
        throw new Error('Character rig failed runtime validation: ' + filename);
    }
    const destination = path.join(root, filename);
    checkCharacterPathLinks(destination);
    if (existsSync(destination)) {
      if ((await fileHash(destination)) !== artifact.sha256)
        throw new Error('Existing character artifact differs from this build: ' + filename);
    } else {
      renameSync(temporaryFile, destination);
    }
    return artifact;
  }

  for (const entry of catalog.characters) {
    const identity = {
      characterId: entry.id,
      directory: entry.directory,
      name: entry.name,
      revision,
    };
    const artifact = await build(
      identity,
      makeArtSource(identity, path.resolve(sourceRoot)),
      entry.id + '-' + revision + '.tar.gz',
    );
    entry.revisions = [
      ...entry.revisions.filter((record) => record.revision !== revision),
      {
        ...compatibility,
        artifact,
      },
    ];
    if (entry.id !== 'capri') continue;

    for (const voice of [
      {
        id: 'capri-en-v1',
        name: 'Capri English',
        language: 'en',
        engineId: 'chatterbox-turbo',
        source: englishSource,
      },
      {
        id: 'capri-ru-v1',
        name: 'Capri Russian',
        language: 'ru',
        engineId: 'qwen3-tts',
        source: russianSource,
      },
    ]) {
      const prior = entry.voices.find(
        ({ id, revision: version }) => id === voice.id && version === revision,
      );
      if (!voice.source && !prior) continue;
      const { source, ...metadata } = voice;
      const target = { ...identity, voiceId: metadata.id, ...metadata };
      const filename = metadata.id + '-' + revision + '.tar.gz';
      const voiceArtifact = source
        ? await build(target, makeVoiceSource(target, path.resolve(source)), filename)
        : {
            ...prior.artifact,
            url:
              'https://github.com/CapriChooms/' +
              repository +
              '/releases/download/' +
              releaseTag +
              '/' +
              filename,
          };
      entry.voices = [
        ...entry.voices.filter(
          ({ id, revision: version }) => id !== voice.id || version !== revision,
        ),
        { ...compatibility, ...metadata, artifact: voiceArtifact },
      ];
    }
  }
  validateCharacterCatalog(catalog);
  const outputCatalog = path.join(root, 'characters-catalog.json');
  checkCharacterPathLinks(outputCatalog);
  writeJsonAtomic(outputCatalog, catalog);
  if (writeBuiltin) {
    checkCharacterPathLinks(catalogFile);
    writeJsonAtomic(catalogFile, catalog);
  }
  return {
    output: root,
    catalog: outputCatalog,
    characters: catalog.characters.map(({ id, revisions, voices }) => ({ id, revisions, voices })),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values: args } = parseArgs({
      options: {
        output: { type: 'string' },
        tag: { type: 'string' },
        'english-archive': { type: 'string' },
        'russian-source': { type: 'string' },
        'write-builtin': { type: 'boolean' },
      },
    });
    console.log(
      JSON.stringify(
        await exportCharacters({
          output: args.output,
          tag: args.tag,
          englishArchive: args['english-archive'],
          russianSource: args['russian-source'],
          writeBuiltin: args['write-builtin'],
        }),
      ),
    );
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

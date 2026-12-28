// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import {
  readFileSync,
  mkdirSync,
  mkdtempDisposableSync,
  copyFileSync,
  statSync,
  existsSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { exportSource } from './source-export.mjs';
import { writeZip } from './zip-writer.mjs';
import { buildCamera } from './build-camera.mjs';
import { root, writeJsonAtomic } from '../../packages/runtime/src/index.mjs';
import { fetchArtifact, fileHash } from '../../packages/installer/src/download.mjs';
import { exportVoicePack } from './voice-pack-export.mjs';
import { parseVersion, REPOSITORY } from '../../packages/updater/src/releases.mjs';
import { validateInstallerCatalog } from '../localization/installer-catalog.mjs';
import { copyRussianVoicePack } from '../../packages/installer/src/voice-pack.mjs';
import russianVoice from '../../config/qwen-ru-voice.json' with { type: 'json' };
import localJohnny from '../../packages/characters/local-johnny.json' with { type: 'json' };
import { characterReleaseSupported } from '../../packages/characters/src/catalog.mjs';
import { checkCharacterPathLinks } from '../../packages/characters/src/contracts.mjs';
import { stageCharacterArtifacts } from './stage-character-artifacts.mjs';
if (process.platform !== 'win32') throw new Error('The setup launcher is built on Windows');
const options = process.argv.slice(2);
const voiceOptions = options.filter((arg) => arg.startsWith('--voice-pack='));
const russianOptions = options.filter((arg) => arg.startsWith('--test-russian-voice='));
const characterOptions = options.filter((arg) => arg.startsWith('--character-artifacts='));
const characterDirectory = characterOptions[0]?.slice('--character-artifacts='.length);
const signed = options.includes('--sign');
const includeJohnny = options.includes('--include-local-johnny');
if (
  voiceOptions.length > 1 ||
  russianOptions.length > 1 ||
  characterOptions.length > 1 ||
  (characterOptions.length && !characterDirectory) ||
  (russianOptions.length && !voiceOptions.length) ||
  options.length !==
    voiceOptions.length +
      russianOptions.length +
      characterOptions.length +
      Number(signed) +
      Number(includeJohnny)
)
  throw new Error(
    'Supported options: --sign, --include-local-johnny, --character-artifacts=<verified pack folder>, --voice-pack=<exported voice folder> and --test-russian-voice=<verified Russian adapter folder>.',
  );
let signingArguments = [];
if (signed) {
  const signTool = process.env.CAPRI_SIGNTOOL ?? '';
  const thumbprint = process.env.CAPRI_SIGNING_THUMBPRINT?.trim() ?? '';
  const timestamp = URL.parse(process.env.CAPRI_SIGNING_TIMESTAMP_URL ?? '');
  if (
    !path.isAbsolute(signTool) ||
    path.basename(signTool).toLowerCase() !== 'signtool.exe' ||
    !existsSync(signTool)
  )
    throw new Error('Set CAPRI_SIGNTOOL to the full path of Windows SDK signtool.exe.');
  if (!/^[a-f0-9]{40}$/iu.test(thumbprint))
    throw new Error('Set CAPRI_SIGNING_THUMBPRINT to the code-signing certificate thumbprint.');
  if (
    !timestamp ||
    !['http:', 'https:'].includes(timestamp.protocol) ||
    timestamp.username ||
    timestamp.password
  )
    throw new Error('Set CAPRI_SIGNING_TIMESTAMP_URL to your RFC 3161 timestamp server.');
  signingArguments = [
    '-SignTool',
    signTool,
    '-SigningThumbprint',
    thumbprint,
    '-TimestampUrl',
    timestamp.href,
  ];
}
validateInstallerCatalog(
  JSON.parse(readFileSync(path.join(root, 'config/installer-text.json'), 'utf8')),
  JSON.parse(readFileSync(path.join(root, 'config/interface-locales.json'), 'utf8')).locales,
);
using source = exportSource({ temporary: true, windowsLaunchers: true });
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const release = JSON.parse(readFileSync(path.join(root, 'config/release.json'), 'utf8'));
if (release.repository !== REPOSITORY || parseVersion(release.tag).version !== version)
  throw new Error('Release tag must match the package version and repository');
const parent = path.join(root, 'release');
mkdirSync(parent, { recursive: true });
const build = mkdtempDisposableSync(path.join(parent, 'installer-' + version + '-'));
const folder = build.path;
let complete = false;
using incompleteBuild = {
  [Symbol.dispose]() {
    if (!complete) build.remove();
  },
};
const characterArtifacts = await stageCharacterArtifacts(folder, release.tag, {
  requireVoices: true,
  packDirectory: characterDirectory && path.resolve(characterDirectory),
});
if (characterArtifacts.length === 0)
  throw new Error('The character catalog has no packs compatible with this installer release.');
let johnnyArchive;
const johnnyVoiceFiles = [];
if (includeJohnny) {
  const revision = localJohnny.revisions.find((entry) =>
    characterReleaseSupported(entry, { version: release.tag }),
  );
  if (!revision) throw new Error('This core version does not support the local Johnny package.');
  const { file, bytes, sha256 } = revision.artifact;
  // A verified, external staging directory can supply the optional packs too.
  // Local builds may still keep these separately from the public catalog.
  const optionalPack = (name) => {
    const staged = characterDirectory && path.resolve(characterDirectory, name);
    return staged && existsSync(staged)
      ? staged
      : path.join(root, '.runtime/character-artifacts', name);
  };
  const localArchive = optionalPack(file);
  checkCharacterPathLinks(localArchive);
  if (
    !existsSync(localArchive) ||
    statSync(localArchive).size !== bytes ||
    (await fileHash(localArchive)) !== sha256
  )
    throw new Error('The local Johnny archive is missing or differs from the pinned artifact.');
  johnnyArchive = path.join(folder, file);
  copyFileSync(localArchive, johnnyArchive);
  for (const voice of localJohnny.voices) {
    if (!characterReleaseSupported(voice, { version: release.tag })) continue;
    const voiceFile = optionalPack(voice.artifact.file);
    checkCharacterPathLinks(voiceFile);
    if (existsSync(voiceFile)) {
      if (
        statSync(voiceFile).size !== voice.artifact.bytes ||
        (await fileHash(voiceFile)) !== voice.artifact.sha256
      )
        throw new Error('The local Johnny voice differs from the pinned artifact.');
      copyFileSync(voiceFile, path.join(folder, voice.artifact.file));
      johnnyVoiceFiles.push(voice.artifact.file);
    }
  }
}
const voice = voiceOptions.length
  ? exportVoicePack({
      source: path.resolve(voiceOptions[0].slice('--voice-pack='.length)),
      destination: path.join(folder, 'voice-pack'),
    })
  : null;
if (russianOptions.length)
  copyRussianVoicePack(
    path.resolve(russianOptions[0].slice('--test-russian-voice='.length)),
    path.join(voice.directory, 'russian'),
  );
const camera = await buildCamera(path.join(folder, 'camera-pack'));
const { uv } = JSON.parse(
  readFileSync(path.join(source.destination, 'config/installer.json'), 'utf8'),
).artifacts;
const uvArchive = path.join(folder, 'uv-runtime.zip');
copyFileSync(await fetchArtifact(uv, path.join(root, '.runtime/installer/downloads')), uvArchive);
// The same payload is published as the source ZIP for Linux and macOS.
writeZip(path.join(folder, 'source.zip'), source.destination);
const result = spawnSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    path.join(root, 'tools/release/build-installer.ps1'),
    '-Source',
    source.destination,
    '-Destination',
    folder,
    '-Version',
    version,
    '-CameraPack',
    camera,
    '-UvArchive',
    uvArchive,
    ...(characterArtifacts.length
      ? ['-StagedCharacterFiles', characterArtifacts.map(({ file }) => file).join(',')]
      : []),
    ...(voice ? ['-VoicePack', voice.directory] : []),
    ...(johnnyArchive ? ['-JohnnyArchive', johnnyArchive] : []),
    ...(johnnyVoiceFiles.length ? ['-StagedJohnnyVoiceFiles', johnnyVoiceFiles.join(',')] : []),
    ...signingArguments,
  ],
  { encoding: 'utf8', windowsHide: true },
);
if (result.error || result.status !== 0)
  throw new Error(result.error?.message || result.stdout + '\n' + result.stderr);
const executable = path.join(folder, 'CapriSetup-' + version + '.exe');
const sourceManifest = path.join(source.destination, 'SOURCE_MANIFEST.json');
const dependencyLocks = Object.fromEntries(
  JSON.parse(readFileSync(sourceManifest, 'utf8'))
    .files.filter(
      ({ path: file }) =>
        file === 'package-lock.json' ||
        file === 'native/desktop-teleport/Cargo.lock' ||
        file === 'config/upstream-lock.json' ||
        /^config\/[^/]*requirements[^/]*\.lock(?:\.txt)?$/.test(file),
    )
    .map(({ path: file, sha256 }) => [file, sha256]),
);
const require = createRequire(import.meta.url);
const npmCli = path.join(path.dirname(require.resolve('npm/package.json')), 'bin/npm-cli.js');
const inventory = spawnSync(
  process.execPath,
  [npmCli, 'sbom', '--package-lock-only', '--sbom-format=cyclonedx', '--offline'],
  {
    cwd: source.destination,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    maxBuffer: 8 * 1024 * 1024,
  },
);
if (inventory.error || inventory.status !== 0)
  throw new Error('Could not generate the release npm SBOM.', {
    cause: inventory.error || inventory.stderr,
  });
const npmSbom = JSON.parse(inventory.stdout);
if (
  npmSbom.bomFormat !== 'CycloneDX' ||
  npmSbom.metadata?.component?.version !== version ||
  !npmSbom.components?.length
)
  throw new Error('The npm SBOM does not describe the exported release.');
const npmSbomFile = 'npm-sbom.cdx.json';
writeFileSync(path.join(folder, npmSbomFile), inventory.stdout);
let voiceArtifact;
if (voice) {
  const file = russianOptions.length ? 'capri-test-voices.zip' : voice.manifest.id + '.zip';
  copyFileSync(path.join(folder, 'voice.zip'), path.join(folder, file));
  voiceArtifact = {
    id: voice.manifest.id,
    file,
    bytes: statSync(path.join(folder, file)).size,
    sha256: await fileHash(path.join(folder, file)),
    files: voice.manifest.files,
    ...(russianOptions.length
      ? {
          russianTestVoice: {
            repository: russianVoice.model,
            revision: russianVoice.revision,
            files: russianVoice.pack.files.map(({ file, bytes, sha256 }) => ({
              path: 'russian/' + file,
              bytes,
              sha256,
            })),
          },
        }
      : {}),
  };
}
const manifest = {
  schemaVersion: 1,
  version,
  releaseTag: release.tag,
  executable: path.basename(executable),
  sha256: await fileHash(executable),
  sourcePayloadSha256: await fileHash(path.join(folder, 'source.zip')),
  sourceManifestSha256: await fileHash(sourceManifest),
  dependencyLocks,
  npmSbom: { file: npmSbomFile, sha256: await fileHash(path.join(folder, npmSbomFile)) },
  sourceFiles: source.files,
  characterArtifacts,
  bundledCharacterFiles: [
    ...characterArtifacts.map(({ file }) => file),
    ...(johnnyArchive ? [path.basename(johnnyArchive)] : []),
    ...johnnyVoiceFiles,
  ],
  ...(johnnyArchive && { bundledCharacter: localJohnny.id }),
  ...(johnnyVoiceFiles.length && { bundledCharacterVoice: johnnyVoiceFiles[0] }),
  ...(voiceArtifact ? { bundledVoice: voiceArtifact } : {}),
  signature: signed ? 'Authenticode signed and timestamped' : 'unsigned release build',
};
writeJsonAtomic(path.join(folder, 'BUILD_MANIFEST.json'), manifest);
complete = true;
console.log(JSON.stringify({ executable, manifest }));

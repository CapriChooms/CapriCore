// SPDX-License-Identifier: GPL-3.0-only
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { buildMacApp } from './build-macos.mjs';
import { sourceFiles, validateSource } from './source-export.mjs';
import { parseVersion, REPOSITORY } from '../../packages/updater/src/releases.mjs';
import { stageCharacterArtifacts } from './stage-character-artifacts.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const read = (name) => JSON.parse(readFileSync(path.join(root, name), 'utf8'));
const {
  values: { output, 'character-artifacts': characterArtifactsDirectory },
  positionals: [target, ...rest],
} = parseArgs({
  allowPositionals: true,
  options: {
    output: { type: 'string', default: path.join(root, 'release/platform-previews') },
    'character-artifacts': { type: 'string' },
  },
});
if (!['linux', 'macos'].includes(target) || rest.length)
  throw new Error(
    'Usage: node tools/release/build-platform-preview.mjs <linux|macos> [--output DIRECTORY] [--character-artifacts DIRECTORY]',
  );

if (target === 'linux' && (process.platform !== 'linux' || process.arch !== 'x64'))
  throw new Error('The Linux build needs a native linux:x64 host.');
if (
  target === 'macos' &&
  (process.platform !== 'darwin' || !['arm64', 'x64'].includes(process.arch))
)
  throw new Error('The macOS build needs a Mac with arm64 or x64 Node.');
const { tag, repository } = read('config/release.json');
const { version } = parseVersion(tag);
if (
  repository !== REPOSITORY ||
  !/^v\d+\.\d+\.\d+(?:-experimental\.[1-9]\d*)?$/.test(tag) ||
  read('package.json').version !== version ||
  read('apps/desktop/package.json').version !== version ||
  read('package-lock.json').version !== version
)
  throw new Error(
    'Build from a Capri stable or experimental source snapshot with matching release metadata.',
  );

const files = sourceFiles();
const manifest = validateSource(files);
const base = 'Capri-' + version;
mkdirSync(output, { recursive: true });
using stage = mkdtempDisposableSync(path.join(path.resolve(output), '.capri-'));
const characterArtifacts = await stageCharacterArtifacts(stage.path, tag, {
  packDirectory: characterArtifactsDirectory && path.resolve(characterArtifactsDirectory),
});
const name =
  target === 'linux' ? base + '-linux-x86_64.tar.gz' : base + '-macOS-' + process.arch + '.zip';
const archive = path.join(stage.path, name);
let app;
if (target === 'linux') {
  const folder = name.slice(0, -'.tar.gz'.length);
  for (const { path: name } of manifest) {
    const dest = path.join(stage.path, folder, name);
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(path.join(root, name), dest);
  }
  writeFileSync(path.join(stage.path, folder, '.capri-linux-release'), tag + '\n');
  chmodSync(path.join(stage.path, folder, 'start-capri.sh'), 0o755);
  execFileSync('tar', ['-czf', archive, '-C', stage.path, folder], { stdio: 'inherit' });
} else {
  ({ app } = buildMacApp({ files }));
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, archive], {
    stdio: 'inherit',
  });
}
const digest = createHash('sha256');
for await (const chunk of createReadStream(archive)) digest.update(chunk);
copyFileSync(archive, path.join(output, name));
writeFileSync(path.join(output, name + '.sha256'), digest.digest('hex') + '  ' + name + '\n');
for (const { file } of characterArtifacts)
  copyFileSync(path.join(stage.path, file), path.join(output, file));
console.log(
  JSON.stringify({
    target,
    tag,
    file: path.resolve(output, name),
    characterArtifacts,
    ...(app && { app, architecture: process.arch }),
  }),
);

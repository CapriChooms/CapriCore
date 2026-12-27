// SPDX-License-Identifier: GPL-3.0-only
import {
  readdirSync,
  readFileSync,
  statSync,
  mkdirSync,
  mkdtempDisposableSync,
  copyFileSync,
  writeFileSync,
  existsSync,
  lstatSync,
} from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { hostname, userInfo } from 'node:os';
import { interfaceSounds } from '../../apps/desktop/renderer/interface-sounds.mjs';
import { desktopResourceErrors } from './desktop-resources.mjs';
import { root, writeJsonAtomic } from '../../packages/runtime/src/index.mjs';
import { assertEmptyOwnerTemplates } from '../../packages/runtime/src/owner-memory.mjs';
import {
  characterOnlySource,
  sourceFiles,
  forbiddenSource as forbidden,
} from '../../packages/installer/src/payload.mjs';
export { sourceFiles };
const sourceAudio = new Set([
  'assets/default/screenshot-capture.mp3',
  'assets/default/clip-saved.mp3',
  ...interfaceSounds.map((sound) => 'assets/default/ui-sounds/' + sound + '.wav'),
]);
export function hasSourceCredential(text) {
  return (
    /\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{20,}|hf_[a-zA-Z0-9]{20,}|sk-(?:or-v1-)?[a-zA-Z0-9]{30,}|AKIA[A-Z0-9]{16})\b/.test(
      text,
    ) ||
    /(?<![A-Za-z0-9_-])AIza[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/u.test(text) ||
    /https:\/\/(?:www\.)?github\.com\/[^\s"'<>]*[?&](?:amp;)?email_token=[A-Za-z0-9_-]{20,}/iu.test(
      text,
    ) ||
    /https:\/\/(?:www\.)?github\.com\/notifications\/(?:unsubscribe-auth|mobile\/(?:ios|android))\/[A-Za-z0-9_-]{20,}/iu.test(
      text,
    )
  );
}
export function assertPublicVoiceConfiguration(training, companion) {
  if (
    training?.datasetDir !== 'data/voices/capri/en' ||
    training?.modelDir !== 'data/speech/chatterbox-turbo' ||
    companion?.profileDir !== 'data/voices/capri/en/exports/capri-en-v1'
  )
    throw new Error(
      'Source release requires the public voice defaults; local imported recordings and trained profile selections must not be exported.',
    );
}
export function validateSource(files) {
  assertEmptyOwnerTemplates(root);
  assertPublicVoiceConfiguration(
    JSON.parse(readFileSync(path.join(root, 'config/voice-training.json'), 'utf8')),
    JSON.parse(readFileSync(path.join(root, 'config/companion-voice.json'), 'utf8')),
  );
  const errors = [];
  const homeUser = RegExp.escape(userInfo().username);
  const localWindowsHome = new RegExp(
    `[A-Z]:[\\\\/]+Users[\\\\/]+${homeUser}(?=[\\\\/\\s"']|$)`,
    'iu',
  );
  for (const name of [
    'packages/characters/catalog.json',
    'packages/characters/previews/capri.webp',
    'packages/characters/previews/capri.png',
    'packages/characters/previews/johnny.png',
    'packages/characters/previews/johnny-guide.webp',
    'packages/characters/previews/johnny-sleep.png',
    'packages/characters/previews/johnny-sit-floor.png',
    'packages/characters/previews/johnny-sit-edge.png',
    'assets/default/johnny-seated/high.meshbin',
    'assets/default/johnny-seated/medium.meshbin',
    'assets/default/johnny-seated/low.meshbin',
    'assets/default/johnny-wide-strum/high.meshbin',
    'assets/default/johnny-wide-strum/medium.meshbin',
    'assets/default/johnny-wide-strum/low.meshbin',
    'assets/default/johnny-floor-guitar/high.meshbin',
    'assets/default/johnny-floor-guitar/medium.meshbin',
    'assets/default/johnny-floor-guitar/low.meshbin',
  ])
    if (!files.includes(name)) errors.push('Missing character catalog resource: ' + name);
  for (const name of [
    '.gitattributes',
    'README.md',
    'package.json',
    'package-lock.json',
    'docs/CONTRIBUTING.md',
    'docs/SECURITY.md',
    'docs/ROADMAP.md',
    'docs/LINUX-PREVIEW.md',
    'scripts/windows/README.md',
    'LICENSE',
  ])
    if (!files.includes(name)) errors.push('Missing release document: ' + name);
  const scripts = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).scripts;
  for (const command of Object.values(scripts))
    for (const match of command.matchAll(/\bnode\s+([a-zA-Z0-9_./-]+\.(?:mjs|cjs|js))\b/g))
      if (!files.includes(match[1])) errors.push('Missing command implementation: ' + match[1]);
  for (const name of files) {
    if (
      path.isAbsolute(name) ||
      name.split(/[\\/]/).includes('..') ||
      forbidden.test(name) ||
      characterOnlySource(name) ||
      /^Characters\//i.test(name)
    ) {
      errors.push(name + ': outside the source boundary');
      continue;
    }
    const file = path.join(root, name);
    const info = lstatSync(file);
    if (!info.isFile() || info.isSymbolicLink()) {
      errors.push(name + ': source must be a regular file');
      continue;
    }
    if (info.size > 20 * 1024 * 1024) {
      errors.push(name + ': exceeds source size budget');
      continue;
    }
    const bytes = readFileSync(file);
    if (
      !sourceAudio.has(name) &&
      /\.(?:onnx|safetensors|gguf|ckpt|pth?|bin|wav|mp3|mp4|mov|webm|flac|ogg|zip|7z|exe|dll)$/i.test(
        name,
      )
    )
      errors.push(name + ': runtime/model/media binary');
    if (/\.(?:mjs|js|cjs|py|cs|ps1|cmd|sh|json|md|toml|ya?ml|txt)$/.test(name)) {
      const text = bytes.toString('utf8');
      if (
        /[A-Z]:[\\/]+AI[ _]ASSISTANT/i.test(text) ||
        text.includes(hostname()) ||
        localWindowsHome.test(text)
      )
        errors.push(name + ': private machine path/name');
      if (hasSourceCredential(text)) errors.push(name + ': credential-like content');
    }
  }
  if (
    !files.includes('LICENSE') ||
    !readFileSync(path.join(root, 'LICENSE'), 'utf8').includes('GNU GENERAL PUBLIC LICENSE')
  )
    errors.push('GPL license is missing');
  if (!errors.length) errors.push(...desktopResourceErrors(root, files));
  if (errors.length) throw new Error('Source release checks failed:\n' + errors.join('\n'));
  return files.map((name) => ({
    path: name,
    bytes: statSync(path.join(root, name)).size,
    sha256: createHash('sha256')
      .update(readFileSync(path.join(root, name)))
      .digest('hex'),
  }));
}
// Older Windows installers and updaters move root-level commands to Support.
// Keep these entry points in Setup's payload without duplicating them in Git.
function prepareWindowsLayout(destination, manifest) {
  // Registration moves the root commands and README into Support. Adjust links
  // only in the Windows copy, before its manifest is signed off.
  for (const entry of manifest) {
    if (!entry.path.endsWith('.md') || !entry.path.includes('/')) continue;
    const filename = path.join(destination, entry.path);
    const original = readFileSync(filename, 'utf8');
    const updated = original.replace(
      /(\]\(<?)((?:\.\.\/)+)(README\.md|THIRD_PARTY_NOTICES\.md|LICENSE|Install Capri\.cmd|capri\.cmd)(?=[#)>])/g,
      (match, start, prefix, name) =>
        path.posix.join(path.posix.dirname(entry.path), prefix, name) === name
          ? start + prefix + 'Support/' + name
          : match,
    );
    if (updated === original) continue;
    writeFileSync(filename, updated);
    entry.bytes = Buffer.byteLength(updated);
    entry.sha256 = createHash('sha256').update(updated).digest('hex');
  }
  const aliases = [];
  for (const entry of manifest) {
    if (!/^scripts\/windows\/[\w -]+\.cmd$/i.test(entry.path)) continue;
    const name = path.posix.basename(entry.path);
    const target = path.join(destination, name);
    const bytes = Buffer.from(
      [
        '@echo off',
        'setlocal',
        'set "CAPRI_HOME=%~dp0"',
        'if not exist "%CAPRI_HOME%package.json" set "CAPRI_HOME=%~dp0..\\"',
        '"%CAPRI_HOME%scripts\\windows\\%~nx0" %*',
        '',
      ].join('\r\n'),
    );
    // Repackaging an extracted Setup must never overwrite a different root command.
    if (existsSync(target)) {
      if (!readFileSync(target).equals(bytes))
        throw new Error('Conflicting Windows launcher: ' + name);
      continue;
    }
    writeFileSync(target, bytes, { flag: 'wx' });
    aliases.push({
      path: name,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  manifest.push(...aliases);
  manifest.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
export function exportSource({ check = false, temporary = false, windowsLaunchers = false } = {}) {
  const manifest = validateSource(sourceFiles());
  if (check) return { passed: true, files: manifest.length };
  const parent = path.join(root, 'release');
  mkdirSync(parent, { recursive: true });
  if (lstatSync(parent).isSymbolicLink()) throw new Error('Release staging cannot follow a link.');
  const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version))
    throw new Error('Invalid release version');
  const prefix = path.join(parent, 'capri-source-' + version + '-');
  const staging = mkdtempDisposableSync(prefix);
  const destination = staging.path;
  try {
    for (const entry of manifest) {
      const target = path.join(destination, entry.path);
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(path.join(root, entry.path), target);
    }
    if (windowsLaunchers) prepareWindowsLayout(destination, manifest);
    // A Git checkout of a release must preserve the bytes attested by its manifest.
    // The development checkout can continue to normalize line endings as usual.
    const attributes = manifest.find((entry) => entry.path === '.gitattributes');
    const attributesFile = path.join(destination, attributes.path);
    const original = readFileSync(attributesFile);
    if (createHash('sha256').update(original).digest('hex') !== attributes.sha256)
      throw new Error('Git attributes changed while exporting the release');
    const rules = original.toString('utf8');
    const releaseRule = '* -text !eol\n';
    if (!rules.endsWith('\n' + releaseRule)) {
      const addition =
        '\n# Preserve the exact bytes listed in SOURCE_MANIFEST.json.\n' + releaseRule;
      const updated = Buffer.concat([original, Buffer.from(addition)]);
      writeFileSync(attributesFile, updated);
      attributes.bytes = updated.length;
      attributes.sha256 = createHash('sha256').update(updated).digest('hex');
    }
    writeJsonAtomic(path.join(destination, 'SOURCE_MANIFEST.json'), {
      // Clients from 1.3 must use the full Setup to migrate the previous art.
      schemaVersion: 2,
      license: 'GPL-3.0-only',
      files: manifest,
    });
  } catch (error) {
    staging.remove();
    throw error;
  }
  return {
    passed: true,
    destination,
    files: manifest.length,
    ...(temporary && { [Symbol.dispose]: () => staging.remove() }),
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  try {
    console.log(JSON.stringify(exportSource({ check: process.argv.includes('--check') })));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }

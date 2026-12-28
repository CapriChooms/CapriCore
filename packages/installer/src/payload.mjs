// SPDX-License-Identifier: GPL-3.0-only
import { readdirSync, existsSync, lstatSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { root } from '../../runtime/src/host/paths.mjs';
import { readJson } from './policy.mjs';
import { isCharacterSource } from '../../characters/src/sources.mjs';
export const characterOnlySource = (name) =>
  name !== 'assets/default/hanging-cels/geometry.json' && isCharacterSource(name);
const directories = [
  'apps',
  'packages',
  'integrations',
  'native/desktop-teleport',
  'scripts',
  'tools',
  'tests',
  'config',
  'docs',
  '.github',
  'assets/default',
  'assets/fonts',
];
const rootFiles = [
  'package.json',
  'package-lock.json',
  'pyproject.toml',
  'README.md',
  'LINUX-PREVIEW.md',
  'start-capri.sh',
  'ROADMAP.md',
  'LICENSE',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'THIRD_PARTY_NOTICES.md',
  '.gitignore',
  '.gitattributes',
  '.editorconfig',
  '.npmrc',
  '.node-version',
  '.python-version',
  '.prettierignore',
  '.prettierrc.json',
];
export const forbiddenSource =
  /(?:^|\/)(?:node_modules|\.runtime|\.git|\.venv|__pycache__)(?:\/|$)|^(?:data|logs|vendor|archive|release)(?:\/|$)|^docs\/audit\/(?!npm-sbom\.cdx\.json$)|^(?:apps|packages|integrations)\/[^/]+\/(?:dist|build)(?:\/|$)|^native\/desktop-teleport\/target(?:\/|$)|\.local\.(?:json|ps1)$|\.pyc$|\.env(?:\.|$)/i;
export function sourceFiles(sourceRoot = root) {
  const result = [];
  function walk(directory) {
    if (!existsSync(directory)) return;
    if (lstatSync(directory).isSymbolicLink())
      throw new Error('A source export cannot follow a directory link');
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name),
        name = path.relative(sourceRoot, file).split(path.sep).join('/');
      if (
        ['apps/mobile-android', 'apps/mobile-ios', 'apps/mobile-relay'].includes(name) ||
        forbiddenSource.test(name) ||
        characterOnlySource(name)
      )
        continue;
      if (entry.isSymbolicLink()) throw new Error('A source export cannot follow a link: ' + name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) result.push(name);
    }
  }
  for (const name of directories) {
    let current = sourceRoot;
    for (const segment of name.split('/')) {
      current = path.join(current, segment);
      if (existsSync(current) && lstatSync(current).isSymbolicLink())
        throw new Error('A source export cannot follow a directory link: ' + name);
    }
    walk(path.join(sourceRoot, name));
  }
  for (const name of [
    ...rootFiles,
    ...readdirSync(sourceRoot).filter((name) => name.endsWith('.cmd')),
  ]) {
    const file = path.join(sourceRoot, name);
    if (!existsSync(file)) continue;
    if (lstatSync(file).isSymbolicLink())
      throw new Error('A source export cannot follow a file link: ' + name);
    if (lstatSync(file).isFile()) result.push(name);
  }
  return [...new Set(result)].sort();
}

export async function verifySetupPayload(sourceRoot, signal) {
  const names = sourceFiles(sourceRoot);
  const manifest = path.join(sourceRoot, 'SOURCE_MANIFEST.json');
  let expected;
  if (existsSync(manifest)) {
    const metadata = readJson(manifest, 2 * 1024 ** 2);
    if (![1, 2].includes(metadata.schemaVersion) || !Array.isArray(metadata.files))
      throw new Error('Invalid source payload manifest');
    const pinned = metadata.files;
    expected = new Map(pinned.map(({ path: name, sha256 }) => [name, sha256]));
    const actual = new Set(names);
    const missing = [...expected.keys()].filter((name) => !actual.has(name));
    const extra = names.filter((name) => !expected.has(name));
    if (missing.length || extra.length || expected.size !== pinned.length) {
      const details = [
        ...(missing.length
          ? [`missing (${missing.length}): ${missing.slice(0, 3).join(', ')}`]
          : []),
        ...(extra.length ? [`unexpected (${extra.length}): ${extra.slice(0, 3).join(', ')}`] : []),
        ...(expected.size !== pinned.length ? ['duplicate manifest paths'] : []),
      ];
      throw new Error(`Source payload file list differs from its manifest (${details.join('. ')})`);
    }
  }

  const files = [];
  const backoff = [200, 500, 1000];
  for (const name of names) {
    const file = path.join(sourceRoot, name);
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      try {
        const info = lstatSync(file);
        if (!info.isFile() || info.size > 20 * 1024 ** 2)
          throw new Error('Invalid source payload file: ' + name);
        const sha256 = createHash('sha256').update(readFileSync(file)).digest('hex');
        if (expected && expected.get(name) !== sha256)
          throw new Error('Source payload checksum mismatch: ' + name);
        files.push({ path: name, bytes: info.size, sha256 });
        break;
      } catch (error) {
        // A scanner can hold an extracted file briefly. Keep verification mandatory.
        if (
          process.platform !== 'win32' ||
          !['ENOENT', 'EPERM', 'EACCES', 'EBUSY'].includes(error.code)
        )
          throw error;
        if (attempt >= backoff.length)
          throw Object.assign(
            new Error(
              error.code === 'ENOENT'
                ? `Source payload file disappeared during verification: ${name}. Retry with a freshly downloaded Setup. If Windows Security or your antivirus reports a detection, check its protection history.`
                : `Cannot read source payload file ${name} (${error.code}). The file may be in use or blocked by Windows.`,
              { cause: error },
            ),
            { code: error.code },
          );
        await delay(backoff[attempt], undefined, { signal });
      }
    }
  }
  return files;
}

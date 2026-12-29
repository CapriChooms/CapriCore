// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { temporaryFolders } from './temporary-folders.mjs';

const root = path.join(import.meta.dirname, '..');
const scratch = temporaryFolders('capri-readme-');
const tool = 'tools/release/update-readme-links.mjs';
function release(tag, names) {
  return {
    id: 100,
    tag_name: tag,
    draft: false,
    prerelease: false,
    published_at: '2026-01-01T10:00:00Z',
    assets: names.map((name) => ({
      name,
      state: 'uploaded',
      size: 1,
      digest: 'sha256:' + 'a'.repeat(64),
    })),
  };
}

test('README uses only the requested channel, checks drafts read-only and verifies both aliases', () => {
  const temp = scratch();
  const script = path.join(temp, tool);
  const pages = [
    'README.md',
    ...readdirSync(path.join(root, 'docs/readme'))
      .filter((name) => /^README\.[\w-]+\.md$/.test(name))
      .map((name) => 'docs/readme/' + name),
  ];
  assert.ok(pages.length > 1);
  const qr = 'docs/readme/android-qr.svg';
  const dependencies = [
    'tools/release/android-version.mjs',
    'packages/runtime/src/release-version.mjs',
  ];
  for (const name of [tool, ...dependencies, ...pages, qr]) {
    const target = path.join(temp, name);
    mkdirSync(path.dirname(target), { recursive: true });
    copyFileSync(path.join(root, name), target);
  }
  mkdirSync(path.join(temp, 'config'));
  writeFileSync(path.join(temp, 'config/release.json'), JSON.stringify({ tag: 'v1.5.0' }));
  const read = (file) => readFileSync(path.join(temp, file), 'utf8');

  // Do not touch GitHub or depend on a locally installed gh binary.
  const hook = path.join(temp, 'fake-gh.mjs');
  writeFileSync(
    hook,
    `import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
cp.execFileSync = (_file, [verb, endpoint]) => {
  if (verb !== 'api' || !endpoint.startsWith('repos/CapriChooms/')) throw Error('unexpected command');
  const response = JSON.parse(process.env.FAKE_RELEASES)[endpoint.slice('repos/CapriChooms/'.length)];
  if (!response) throw Error('unexpected endpoint ' + endpoint);
  return JSON.stringify(response);
};
syncBuiltinESMExports();
`,
  );
  const archives = ['linux-x86_64.tar.gz', 'macOS-x64.zip', 'macOS-arm64.zip'];
  const versioned = archives.map((suffix) => 'Capri-1.5.0-' + suffix);
  const common = [
    'CapriSetup-1.5.0.exe',
    'CapriSetup.exe',
    'SHA256SUMS.txt',
    'CapriCore-Mobile-Android.apk',
    ...versioned,
  ];
  const stable = release('v1.5.0', [
    ...common,
    'CapriCore-Android-1.0.0.apk',
    'Capri-1.5.0-source.zip',
    ...versioned.map((name) => name + '.sha256'),
  ]);
  const experimental = release('v1.5.0-experimental.11', [
    ...common,
    'CapriCore-Mobile-0.8.6-Android.apk',
    ...archives.map((suffix) => 'Capri-' + suffix),
  ]);
  const releases = {
    'CapriCore/releases/latest': stable,
    'CapriCore/releases?per_page=100': [{ ...stable, draft: true }],
    'Capri/releases/latest': experimental,
    'Capri/releases?per_page=100': [experimental],
  };
  function run(args, status = 0) {
    const res = spawnSync(
      process.execPath,
      ['--import', pathToFileURL(hook).href, script, ...args],
      {
        env: {
          ...process.env,
          NODE_PATH: [
            path.join(root, 'node_modules'),
            path.join(root, 'apps/desktop/node_modules'),
            process.env.NODE_PATH,
          ]
            .filter(Boolean)
            .join(path.delimiter),
          FAKE_RELEASES: JSON.stringify(releases),
        },
        encoding: 'utf8',
        windowsHide: true,
      },
    );
    assert.equal(res.status, status, res.stderr + res.stdout);
    return res.stderr + res.stdout;
  }
  run(['--write']);
  const before = [...pages, qr].map(read);
  for (const page of pages) {
    const text = read(page);
    assert.doesNotMatch(text, /CapriChooms\/Capri\//);
    assert.match(text, /CapriCore\/releases\/latest\/download\/CapriCore-Mobile-Android.apk/);
    for (const file of versioned) assert.ok(text.includes('/download/v1.5.0/' + file), page);
  }
  run(['--private', '--write']);
  for (const page of pages) {
    assert.equal(
      read(page).split('CapriChooms/Capri/releases/latest/download/').length - 1,
      7,
      page,
    );
  }
  assert.notEqual(read(qr), before.at(-1));
  releases['Capri/releases?per_page=100'].push(
    release('mobile-v1.0.2-experimental.10', [
      'CapriCore-Android-1.0.2E10.apk',
      'CapriCore-Mobile-1.0.3E1-Prototype-99.apk',
    ]),
    release('v1.5.1-experimental.2', ['CapriCore-Android-1.0.2E2.apk']),
  );
  assert.match(run(['--private', '--write']), /Android 1\.0\.2E10/);
  for (const page of pages) assert.ok(read(page).includes('Android 1.0.2E10'), page);
  assert.match(run(['--draft=v1.5.0'], 1), /Would update README.md/);
  run(['--write']);
  assert.deepEqual([...pages, qr].map(read), before);
  releases['CapriCore/releases/latest'] = { ...stable, tag_name: 'v1.4.3' };
  assert.match(run(['--write'], 1), /Expected public release/);
  assert.match(run(['--draft=v1.5.0', '--write'], 1), /read-only/);
  assert.match(run(['--draft=v1.5.0']), /0 files with changes/);
  const production = stable.assets.find((a) => a.name === 'CapriCore-Android-1.0.0.apk');
  production.name = 'CapriCore-Mobile-1.0.0-Android.apk';
  assert.match(run(['--draft=v1.5.0'], 1), /Verify the Android aliases/);
  production.name = 'CapriCore-Android-1.0.0.apk';
  for (const alias of ['CapriSetup.exe', 'CapriCore-Mobile-Android.apk']) {
    const asset = stable.assets.find((a) => a.name === alias);
    asset.size++;
    assert.match(run(['--draft=v1.5.0'], 1), /Verify .* and /);
    asset.size--;
  }
  assert.deepEqual([...pages, qr].map(read), before);
});

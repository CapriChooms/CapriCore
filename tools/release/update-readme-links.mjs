// SPDX-License-Identifier: GPL-3.0-only
// After publishing either private channel, run with --private --write --sync-assets.
// Without --sync-assets the release assets are read-only.
import { execFileSync } from 'node:child_process';
import {
  openSync,
  closeSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  renameSync,
  createReadStream,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    draft: { type: 'string' },
    private: { type: 'boolean' },
    write: { type: 'boolean' },
    'sync-assets': { type: 'boolean' },
  },
});
const sync = values['sync-assets'];
if (sync && !(values.private && values.write))
  throw Error('Use --private --write with --sync-assets.');
const root = path.resolve(import.meta.dirname, '../..');
const images = 'docs/readme/';
const pending = new Map();
const pages = [
  'README.md',
  ...readdirSync(path.join(root, images))
    .filter((name) => /^README\.[\w-]+\.md$/.test(name))
    .map((name) => images + name),
];
const read = (file) => readFileSync(path.join(root, file), 'utf8');
function stage(file, content) {
  if (read(file) !== content) pending.set(file, content);
}
function get(endpoint) {
  return JSON.parse(
    execFileSync(process.env.GH_BIN || 'gh', ['api', 'repos/CapriChooms/' + endpoint], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    }),
  );
}
function has(release, name) {
  return release.assets.some((a) => a.name === name && a.state === 'uploaded' && a.size > 0);
}
const privateRepo = 'CapriChooms/Capri';
const latestUrl = 'https://github.com/' + privateRepo + '/releases/latest/download/';
const gh = (...args) => execFileSync(process.env.GH_BIN || 'gh', args, { encoding: 'utf8' });
const uploaded = (release, name) =>
  release.assets.find((a) => a.name === name && a.state === 'uploaded' && a.size > 0);

// Only manage the fixed download names. Never rename a versioned package.
async function ensureAlias(latest, source, name) {
  const old = latest.assets.find((a) => a.name === name);
  if (!source?.digest?.match(/^sha256:[a-f0-9]{64}$/) || source.name === name)
    throw Error('Missing source or SHA-256 for ' + name);
  const matches = (asset) =>
    asset?.state === 'uploaded' && asset.size === source.size && asset.digest === source.digest;
  if (matches(old)) return;
  if (!sync) throw Error('Run with --private --write --sync-assets to refresh ' + name);
  if (latest.immutable || !get('Capri').private) throw Error('Expected a mutable private release.');
  const folder = mkdtempSync(path.join(tmpdir(), 'capri-download-'));
  const api = (method, id, label) =>
    gh(
      'api',
      '-X',
      method,
      'repos/' + privateRepo + '/releases/assets/' + id,
      ...(label ? ['-f', 'name=' + label] : []),
    );
  try {
    const file = path.join(folder, name);
    const fd = openSync(file, 'wx');
    try {
      execFileSync(
        process.env.GH_BIN || 'gh',
        [
          'api',
          'repos/' + privateRepo + '/releases/assets/' + source.id,
          '-H',
          'Accept: application/octet-stream',
        ],
        { stdio: ['ignore', fd, 'inherit'] },
      );
    } finally {
      closeSync(fd);
    }
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    if ('sha256:' + hash.digest('hex') !== source.digest) throw Error('Invalid download: ' + name);
    const tempName = old ? 'pending-' + randomUUID() + '-' + name : name;
    const temp = path.join(folder, tempName);
    if (old) renameSync(file, temp);
    if (get('Capri/releases/latest').id !== latest.id) throw Error('Latest changed. Run again.');
    gh('release', 'upload', latest.tag_name, temp, '-R', privateRepo);
    const next = uploaded(get('Capri/releases/' + latest.id), tempName);
    if (!matches(next)) throw Error('Invalid upload: ' + name);
    if (old) {
      api('PATCH', old.id, tempName + '.previous');
      try {
        api('PATCH', next.id, name);
      } catch (error) {
        api('PATCH', old.id, name);
        throw error;
      }
      api('DELETE', old.id);
    }
    console.log('Verified', name, source.digest);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
const draft = values.draft !== undefined;
if (draft && (values.private || values.write || sync))
  throw Error('Use --draft=vX.Y.Z on its own for a read-only public release check.');
const configuredTag = JSON.parse(read('config/release.json')).tag;
if (draft && values.draft !== configuredTag)
  throw Error('Expected the configured release tag ' + configuredTag);
const published = draft
  ? get('CapriCore/releases?per_page=100').find(
      (release) => release.draft && release.tag_name === values.draft,
    )
  : get('CapriCore/releases/latest');
if (!published || (!values.private && published.tag_name !== configuredTag))
  throw Error(
    'Expected public release ' +
      configuredTag +
      (draft ? ' in drafts.' : ' as Latest. Check the draft before publication.'),
  );

const version = published.tag_name.match(/^v(\d+\.\d+\.\d+)$/)?.[1];
const files = [
  'CapriSetup-' + version + '.exe',
  'Capri-' + version + '-linux-x86_64.tar.gz',
  'Capri-' + version + '-macOS-arm64.zip',
];
if (
  !version ||
  published.draft !== draft ||
  published.prerelease ||
  !files.every((name) => has(published, name))
) {
  throw Error('Check the public release and its three installer names before updating the README.');
}
const publicBase = 'https://github.com/CapriChooms/CapriCore/releases/';
const testBase = 'https://github.com/CapriChooms/Capri/releases/tag/';
const publicDownloads = publicBase + 'latest/download/';
const downloads = values.private ? latestUrl : publicDownloads;
const apk = 'CapriCore-Mobile-Android.apk';
const aliases = [
  'CapriSetup.exe',
  'Capri-linux-x86_64.tar.gz',
  'Capri-macOS-arm64.zip',
  'Capri-macOS-x64.zip',
  apk,
];
function assertAlias(release, file, alias) {
  const item = uploaded(release, file);
  const target = uploaded(release, alias);
  if (
    !item ||
    !target ||
    !/^sha256:[a-f0-9]{64}$/.test(item.digest) ||
    item.digest !== target.digest ||
    item.size !== target.size
  )
    throw Error('Verify ' + file + ' and ' + alias + ' on ' + release.tag_name);
}

let desktop, mobile;
const installers = [...files, 'Capri-' + version + '-macOS-x64.zip'];
// The Linux installer derives its version from the archive name. Keep the
// public archives and their adjacent .sha256 files under their original names.
const buttons = values.private
  ? aliases.slice(0, 4).map((name) => latestUrl + name)
  : [
      publicDownloads + aliases[0],
      ...installers.slice(1).map((name) => publicBase + 'download/v' + version + '/' + name),
    ];

if (values.private) {
  const latest = get('Capri/releases/latest');
  const v = latest.tag_name.match(/^v(\d+\.\d+\.\d+)-experimental\.\d+$/)?.[1];
  const asset = (name) => uploaded(latest, name);
  const packages = [
    'Capri-' + v + '-linux-x86_64.tar.gz',
    'Capri-' + v + '-macOS-arm64.zip',
    'Capri-' + v + '-macOS-x64.zip',
  ];
  const windows = 'CapriSetup.exe';
  if (!v || !asset('CapriSetup-' + v + '.exe') || !packages.every(asset))
    throw Error('Verify the Latest desktop files before updating links.');
  desktop = latest;
  for (const original of ['CapriSetup-' + v + '.exe', ...packages]) {
    const name = original.startsWith('CapriSetup-')
      ? windows
      : original.replace('-' + v + '-', '-');
    await ensureAlias(latest, asset(original), name);
  }
  const tests = get('Capri/releases?per_page=100')
    .filter((r) => !r.draft && r.published_at)
    .sort((a, b) => b.published_at.localeCompare(a.published_at));
  mobile = tests
    .flatMap((r) =>
      r.assets.map((a) => ({
        release: r,
        version: a.name.match(
          /^CapriCore-Mobile-(\d+\.\d+\.\d+(?:E[1-9]\d{0,3})?)-Android\.apk$/,
        )?.[1],
      })),
    )
    .filter(
      (m) =>
        m.version &&
        /^(?:mobile-v\d+\.\d+\.\d+|v\d+\.\d+\.\d+-experimental\.\d+)$/.test(m.release.tag_name) &&
        has(m.release, 'CapriCore-Mobile-' + m.version + '-Android.apk'),
    )
    .sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))[0];
  if (!desktop || !mobile) throw Error('No matching private desktop build or Android APK found.');
  await ensureAlias(
    desktop,
    uploaded(mobile.release, 'CapriCore-Mobile-' + mobile.version + '-Android.apk'),
    apk,
  );
  const confirmed = get('Capri/releases/latest');
  if (confirmed.id !== desktop.id) throw Error('Latest changed. Run again.');
  if (!aliases.every((file) => uploaded(confirmed, file)) || !uploaded(confirmed, 'SHA256SUMS.txt'))
    throw Error('Latest does not contain all five download aliases.');
} else {
  desktop = published;
  const versions = published.assets.filter(
    (asset) =>
      /^CapriCore-Android-\d+\.\d+\.\d+\.apk$/.test(asset.name) && has(published, asset.name),
  );
  if (
    versions.length !== 1 ||
    !has(published, apk) ||
    !has(published, 'SHA256SUMS.txt') ||
    !has(published, 'Capri-' + version + '-source.zip')
  )
    throw Error('Verify the Android aliases, checksums and source ZIP on the public release.');
  mobile = { release: published, version: versions[0].name.slice('CapriCore-Android-'.length, -4) };
  assertAlias(published, files[0], aliases[0]);
  assertAlias(published, versions[0].name, apk);
  for (const archive of installers.slice(1)) {
    if (!has(published, archive) || !has(published, archive + '.sha256'))
      throw Error('Verify the public archive and matching checksum for ' + archive);
  }
}
const build = desktop.tag_name.slice(1).replace('-experimental.', 'E');
const releaseBase = values.private ? testBase : publicBase + 'tag/';
const desktopUrl = releaseBase + desktop.tag_name;
// The QR is documentation, never a pairing credential or an automatic APK download.
const mobileUrl =
  'https://github.com/CapriChooms/' +
  (values.private ? 'Capri' : 'CapriCore') +
  '/blob/' +
  desktop.tag_name +
  '/docs/readme/skills.md#mobile-connection';
const qr = createRequire(path.join(root, 'apps/desktop/package.json'))('qrcode');
stage(
  images + 'android-qr.svg',
  (
    await qr.toString(mobileUrl, {
      type: 'svg',
      margin: 4,
      errorCorrectionLevel: 'M',
    })
  ).trimEnd() + '\n',
);
for (const file of pages) {
  let text = read(file);
  const icons = ['windows', 'linux', 'macos', 'macos-intel'];
  const android = downloads + apk;
  const androidLabel = 'Android ' + mobile.version;
  for (const [index, icon] of icons.entries()) {
    const target = new RegExp(
      'href="https://github\\.com/CapriChooms/Capri(?:Core)?/releases/(?:latest/)?download/[^"]+"(?=><img src="[^"]*?/' +
        icon +
        '\\.svg")',
    );
    if (!target.test(text)) throw Error('Check the ' + icon + ' button in ' + file);
    text = text.replace(target, 'href="' + buttons[index] + '"');
  }
  text = text
    .replace(
      /(href="https:\/\/github\.com\/CapriChooms\/CapriCore\/releases\/tag\/v)[\d.]+(">[^<]*? )[\d.]+(?=<\/a>)/,
      (_, prefix, label) => prefix + version + label + version,
    )
    .replace(
      /\[Desktop [\d.E]+\]\(https:\/\/github\.com\/CapriChooms\/Capri(?:Core)?\/releases\/tag\/[^)]+\)/,
      '[Desktop ' + build + '](' + desktopUrl + ')',
    )
    .replace(/\[Android [^\]]+\]\([^)]+\)/, '[' + androidLabel + '](' + android + ')')
    .replace(/href="[^"]+"(?=><img src="[^"]*\/android\.svg")/, 'href="' + android + '"')
    .replace(/href="[^"]+"(?=><img src="[^"]*android-qr\.svg")/, 'href="' + mobileUrl + '"')
    .replace(
      /https:\/\/github\.com\/CapriChooms\/Capri(?:Core)?\/releases\/latest\/download\/SHA256SUMS\.txt/,
      downloads + 'SHA256SUMS.txt',
    )
    .replace(
      /https:\/\/github\.com\/CapriChooms\/CapriCore\/releases\/download\/v[\d.]+\/Capri-[\d.]+-source\.zip/,
      publicBase + 'download/v' + version + '/Capri-' + version + '-source.zip',
    );
  if (
    !text.includes(publicBase + 'tag/v' + version + '"') ||
    !text.includes(publicBase + 'download/v' + version + '/Capri-' + version + '-source.zip') ||
    !text.includes('[Desktop ' + build + '](' + desktopUrl + ')') ||
    !text.includes('[' + androidLabel + '](' + android + ')') ||
    !text.includes('href="' + android + '"><img') ||
    !text.includes('href="' + mobileUrl + '"><img') ||
    !text.includes(downloads + 'SHA256SUMS.txt') ||
    (!values.private && text.includes('github.com/CapriChooms/Capri/'))
  )
    throw Error('Check release links in ' + file);
  stage(file, text);
}
console.log(
  'Public',
  version,
  ...(values.private ? ['Desktop', desktop.tag_name, 'Android', mobile.version] : []),
);
for (const [file, text] of pending) {
  console.log(values.write ? 'Updating' : 'Would update', file);
  if (values.write) writeFileSync(path.join(root, file), text);
}
console.log(pages.length + ' pages checked, ' + pending.size + ' files with changes.');
if (draft && pending.size) process.exitCode = 1;

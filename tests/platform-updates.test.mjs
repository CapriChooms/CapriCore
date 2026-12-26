// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { UpdateService } from '../apps/desktop/update-service.mjs';
import { UpdatesPanel } from '../apps/desktop/renderer/updates-panel.mjs';
import { REPOSITORY, releaseAsset, selectRelease } from '../packages/updater/src/releases.mjs';
import { listLinuxReleases } from '../packages/updater/src/linux-release.mjs';
import { downloadUpdate } from '../packages/updater/src/download.mjs';

test('only Windows update modes with private release controls query GitHub credentials', async () => {
  for (const mode of ['linux', 'macos', 'archive', 'manual', 'installer', 'managed']) {
    const calls = [];
    const panel = Object.assign(Object.create(UpdatesPanel.prototype), {
      api: {
        updateStatus: async () => ({ mode }),
        githubStatus: async () => calls.push(mode),
      },
      show(value) {
        this.value = value;
      },
      showAccess() {},
    });
    await panel.refresh();
    assert.deepEqual(calls, ['installer', 'managed'].includes(mode) ? [mode] : []);
  }
});

const previewTag = 'v1.3.0-experimental.1';
const asset = (name, size = 123) => ({
  id: 1,
  name,
  size,
  state: 'uploaded',
  digest: 'sha256:' + 'a'.repeat(64),
});
const release = (tag_name, assets) => ({ tag_name, assets, prerelease: true, draft: false });
const linux = asset('Capri-1.3.0-linux-x86_64.tar.gz');
const mac = asset('Capri-1.3.0-macOS-arm64.zip', 550 * 1024 ** 2);
const macIntel = asset('Capri-1.3.0-macOS-x64.zip', 525 * 1024 ** 2);
const body = '## Desktop updates\n\n- Platform fixes.';
const combined = { ...release(previewTag, [linux, mac, macIntel]), body };

test('public platform previews are invisible to both Windows update paths', () => {
  for (const kind of ['installer', 'source']) {
    assert.equal(releaseAsset(combined, kind), null);
    assert.equal(selectRelease([combined], { current: 'v1.2.2', experimental: true, kind }), null);
  }
});

for (const [platform, arch, current, matchingAsset, newerForeign] of [
  ['linux', 'x64', 'v1.2.3-linux-preview.1', linux, asset('Capri-1.3.1-macOS-arm64.zip')],
  ['darwin', 'arm64', 'v1.2.2-macos-preview.1', mac, asset('Capri-1.3.1-macOS-x64.zip')],
  ['darwin', 'x64', 'v1.2.2-macos-preview.1', macIntel, asset('Capri-1.3.1-macOS-arm64.zip')],
]) {
  test(
    platform +
      ' ' +
      arch +
      ' notifies for its archive only, without credentials or local installation',
    async () => {
      using dir = mkdtempDisposableSync(
        path.join(realpathSync(tmpdir()), 'capri-platform-updates-'),
      );
      mkdirSync(path.join(dir.path, 'config'));
      mkdirSync(path.join(dir.path, 'state'));
      writeFileSync(path.join(dir.path, 'config/release.json'), JSON.stringify({ tag: current }));
      const updates = new UpdateService({
        root: dir.path,
        state: path.join(dir.path, 'state'),
        node: process.execPath,
        platform,
        arch,
        installSupported: false,
        credential: () => assert.fail('Platform archive checks do not use credentials'),
        download: () => assert.fail('Platform archives open their release page'),
        releases: async ({ token }) => {
          assert.equal(token, null);
          return [release('v1.3.1-experimental.1', [newerForeign]), combined];
        },
      });
      try {
        const result = await updates.checkOnStartup();
        assert.deepEqual(result.notification, { tag: previewTag });
        assert.equal(result.release.bytes, matchingAsset.size);
        assert.equal(
          updates.archiveReleaseUrl(),
          'https://github.com/' + REPOSITORY + '/releases/tag/' + previewTag,
        );
        const { cached } = JSON.parse(
          readFileSync(path.join(dir.path, 'state/patch-notes.json'), 'utf8'),
        );
        assert.deepEqual(cached, { tag: previewTag, body });
        assert.deepEqual(
          (await updates.history(true)).releases.map(({ tag }) => tag),
          [previewTag],
        );
      } finally {
        updates.close();
      }
    },
  );
}

test('a packaged Linux desktop only hands off an exact verified archive after confirmation', async () => {
  using dir = mkdtempDisposableSync(path.join(realpathSync(tmpdir()), 'capri-linux-desktop-'));
  const root = dir.path;
  const current = 'v1.4.1';
  const tag = 'v1.4.2';
  const name = 'Capri-1.4.2-linux-x86_64.tar.gz';
  const payload = 'verified archive fixture';
  const sha256 = createHash('sha256').update(payload).digest('hex');
  for (const [file, contents] of [
    ['config/release.json', JSON.stringify({ tag: current })],
    ['.capri-linux-release', current],
    ['scripts/install/install-capri.sh', '# fixture'],
    ['packages/updater/linux/handoff.sh', '# fixture'],
    ['cache', payload],
  ]) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, contents);
  }
  let job;
  let shutdown = false;
  const updates = new UpdateService({
    root,
    state: path.join(root, 'state'),
    node: process.execPath,
    platform: 'linux',
    arch: 'x64',
    installSupported: false,
    credential: () => assert.fail('Public Linux downloads are anonymous'),
    releases: async () => [
      {
        tag_name: tag,
        assets: [{ ...asset(name, Buffer.byteLength(payload)), digest: `sha256:${sha256}` }],
      },
    ],
    download: async () => path.join(root, 'cache'),
    launch(executable, args, options) {
      assert.equal(executable, '/bin/bash');
      assert.deepEqual(args.slice(1), [String(process.pid), root, name]);
      assert.equal(options.env.CAPRI_UPDATE_DIRECTORY, root);
      job = options.cwd;
      assert.equal(readFileSync(path.join(job, name), 'utf8'), payload);
      assert.equal(readFileSync(path.join(job, name + '.sha256'), 'utf8'), `${sha256}  ${name}\n`);
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit('spawn'));
      return child;
    },
  });
  try {
    assert.equal((await updates.check()).mode, 'linux');
    assert.equal((await updates.prepare()).phase, 'ready');
    assert.equal(job, undefined);
    const install = () =>
      updates.install({
        parentPid: process.pid,
        shutdown() {
          assert.equal(existsSync(path.join(job, 'proceed')), false);
          shutdown = true;
        },
      });
    writeFileSync(path.join(root, 'cache'), 'tampered');
    await assert.rejects(install, /checksum/);
    assert.equal(job, undefined);
    writeFileSync(path.join(root, 'cache'), payload);
    assert.equal(await install(), true);
    assert.equal(shutdown, true);
    assert.equal(existsSync(path.join(job, 'proceed')), true);
  } finally {
    updates.close();
    if (job) rmSync(job, { recursive: true, force: true });
  }
});

for (const arch of ['arm64', 'x64']) {
  test(
    'installer-managed macOS ' + arch + ' checks the receipt and hands off only the verified ZIP',
    async () => {
      using dir = mkdtempDisposableSync(path.join(realpathSync(tmpdir()), 'capri-mac-desktop-'));
      const root = dir.path;
      const current = 'v1.4.1';
      const tag = 'v1.4.2';
      const name = 'Capri-1.4.2-macOS-' + arch + '.zip';
      const apps = path.join(root, 'My Apps');
      const bundle = 'My Apps/CapriCore.app/Contents';
      const executable = path.join(root, bundle, 'MacOS/CapriCore');
      const receipt = path.join(apps, '.capricore-install-receipt');
      const record = 'capricore-macos-install-v1\napp\tCapriCore.app\t' + 'b'.repeat(40) + '\n';
      const payload = 'verified archive fixture';
      const sha256 = createHash('sha256').update(payload).digest('hex');
      for (const [file, contents] of [
        ['config/release.json', JSON.stringify({ tag: current })],
        [bundle + '/MacOS/CapriCore', 'fixture'],
        [bundle + '/Resources/capri/scripts/install/install-capri-macos.sh', '# fixture'],
        [bundle + '/Resources/capri/packages/updater/macos/handoff.sh', '# fixture'],
        ['My Apps/.capricore-install-receipt', record],
        ['updater.json', '{"command":"never-execute-this"}'],
        ['cache', payload],
      ]) {
        const target = path.join(root, file);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, contents);
      }
      // The installation check refuses group- or world-writable files, so set the
      // modes a real install has instead of inheriting the umask (002 on Ubuntu).
      chmodSync(apps, 0o755);
      chmodSync(path.join(apps, 'CapriCore.app'), 0o755);
      for (const file of [
        'MacOS/CapriCore',
        'Resources/capri/scripts/install/install-capri-macos.sh',
        'Resources/capri/packages/updater/macos/handoff.sh',
      ])
        chmodSync(path.join(root, bundle, file), 0o644);
      chmodSync(receipt, 0o644);
      let job;
      let shutdown = false;
      const updates = new UpdateService({
        root,
        state: path.join(root, 'state'),
        node: process.execPath,
        platform: 'darwin',
        arch,
        executable,
        installSupported: false,
        credential: () => assert.fail('Public macOS downloads are anonymous'),
        releases: async () => [
          {
            tag_name: tag,
            assets: [{ ...asset(name, Buffer.byteLength(payload)), digest: `sha256:${sha256}` }],
          },
        ],
        download: async () => path.join(root, 'cache'),
        launch(executable, args, options) {
          assert.equal(executable, '/bin/bash');
          assert.deepEqual(args.slice(1), [String(process.pid), root, name]);
          assert.equal(options.env.CAPRI_APPLICATIONS, apps);
          assert.equal(options.env.CAPRI_UPDATE_HASH, 'b'.repeat(40));
          assert.equal(options.env.BASH_ENV, undefined);
          assert.equal(options.env.CAPRI_UPDATE_APP, 'CapriCore.app');
          job = options.cwd;
          assert.equal(readFileSync(path.join(job, name), 'utf8'), payload);
          assert.equal(
            readFileSync(path.join(job, name + '.sha256'), 'utf8'),
            `${sha256}  ${name}\n`,
          );
          const child = new EventEmitter();
          child.unref = () => {};
          queueMicrotask(() => child.emit('spawn'));
          return child;
        },
      });
      try {
        assert.equal((await updates.check()).mode, 'macos');
        assert.equal((await updates.prepare()).phase, 'ready');
        assert.equal(job, undefined);
        const install = () =>
          updates.install({
            parentPid: process.pid,
            shutdown() {
              assert.equal(existsSync(path.join(job, 'proceed')), false);
              shutdown = true;
            },
          });
        writeFileSync(path.join(root, 'cache'), 'tampered');
        await assert.rejects(install, /checksum/);
        assert.equal(job, undefined);
        writeFileSync(path.join(root, 'cache'), payload);
        writeFileSync(receipt, record.replace('b'.repeat(40), 'c'.repeat(40)));
        await assert.rejects(install, /handoff/);
        assert.equal(job, undefined);
        assert.equal(shutdown, false);
        writeFileSync(receipt, record);
        assert.equal(await install(), true);
        assert.equal(shutdown, true);
        assert.equal(existsSync(path.join(job, 'proceed')), true);
      } finally {
        updates.close();
        writeFileSync(receipt, 'invalid');
        const manual = new UpdateService({
          root,
          state: path.join(root, 'state'),
          executable,
          platform: 'darwin',
          arch,
          installSupported: false,
        });
        assert.equal(manual.mode, 'archive');
        manual.close();
        if (job) rmSync(job, { recursive: true, force: true });
      }
    },
  );
}

test('Linux release metadata and downloads fall back to the public assets after HTTP 403', async () => {
  using dir = mkdtempDisposableSync(path.join(realpathSync(tmpdir()), 'capri-linux-assets-'));
  const tag = 'v1.4.2';
  const name = 'Capri-1.4.2-linux-x86_64.tar.gz';
  const payload = 'verified release fixture';
  const sha256 = createHash('sha256').update(payload).digest('hex');
  const release = `https://github.com/${REPOSITORY}/releases`;
  const assetPage = `${release}/download/${tag}/${name}`;
  const cdn = 'https://release-assets.githubusercontent.com/linux-fixture';
  const fetchImpl = async (target, options) => {
    const url = String(target);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers?.authorization, undefined);
    if (url.startsWith('https://api.github.com/')) return new Response(null, { status: 403 });
    if (url === release + '/latest')
      return new Response(null, { status: 302, headers: { location: `${release}/tag/${tag}` } });
    if (url === assetPage + '.sha256') return new Response(`${sha256}  ${name}\n`);
    if (url === assetPage) return new Response(null, { status: 302, headers: { location: cdn } });
    assert.equal(url, cdn);
    return new Response(options.method === 'HEAD' ? null : payload, {
      headers: { 'content-length': payload.length },
    });
  };
  const [discovered] = await listLinuxReleases({ fetchImpl });
  assert.equal(discovered.tag_name, tag);
  const selected = releaseAsset(discovered, 'linux-x64');
  assert.equal(selected.sha256, sha256);
  const saved = await downloadUpdate(selected, dir.path, {
    tag,
    source: discovered.downloadSource,
    fetchImpl,
  });
  assert.equal(readFileSync(saved, 'utf8'), payload);
  const savedFromApi = await downloadUpdate({ ...selected, id: 2 }, dir.path, { tag, fetchImpl });
  assert.equal(readFileSync(savedFromApi, 'utf8'), payload);
});

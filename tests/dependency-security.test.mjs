// SPDX-License-Identifier: GPL-3.0-only
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { applyDependencySecurityPatches } from '../packages/runtime/src/providers/dependency-security.mjs';

const root = path.resolve('.');
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, 'config/dependency-security-patches.json'), 'utf8'),
);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const require = createRequire(import.meta.url);

function fixture() {
  const parent = path.join(root, '.runtime/test-data/dependency-security');
  fs.mkdirSync(parent, { recursive: true });
  const directory = fs.mkdtempSync(path.join(parent, 'fixture-'));
  for (const target of manifest.targets) {
    const file = path.join(directory, target.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let source = fs.readFileSync(path.join(root, target.file), 'utf8');
    if (hash(source) === target.afterSha256)
      for (const edit of target.edits.slice().reverse())
        source = source.split(edit.after).join(edit.before);
    assert.equal(hash(source), target.beforeSha256);
    fs.writeFileSync(file, source);
    const packageFile = path.join(directory, target.packageFile);
    fs.mkdirSync(path.dirname(packageFile), { recursive: true });
    fs.writeFileSync(
      packageFile,
      JSON.stringify({ name: target.package, version: target.version }),
    );
  }
  return directory;
}

test('security checks preflight all vendor hashes, are idempotent, and retain truthful upstream versions', () => {
  const directory = fixture();
  const first = applyDependencySecurityPatches(directory, { manifest });
  assert.equal(first.changed, 0);
  assert.equal(
    first.targets.filter(
      (item) =>
        item.advisories.includes('GHSA-qxr8-q827-836c') &&
        item.advisories.includes('GHSA-c859-jr93-m5j4'),
    ).length,
    2,
  );
  assert.equal(applyDependencySecurityPatches(directory, { manifest }).changed, 0);
  for (const target of manifest.targets) {
    assert.equal(hash(fs.readFileSync(path.join(directory, target.file))), target.afterSha256);
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(directory, target.packageFile), 'utf8')).version,
      target.version,
    );
  }
});

test('unknown source, versions and duplicate targets fail before any reviewed vendor file is overwritten', () => {
  const directory = fixture();
  const last = path.join(directory, manifest.targets.at(-1).file);
  fs.appendFileSync(last, '\n/* synthetic unknown source */');
  assert.throws(() => applyDependencySecurityPatches(directory, { manifest }), /differs/);
  for (const target of manifest.targets.slice(0, -1))
    assert.equal(hash(fs.readFileSync(path.join(directory, target.file))), target.beforeSha256);
  assert.throws(
    () =>
      applyDependencySecurityPatches(directory, { manifest: { schemaVersion: 1, targets: [] } }),
    /manifest/,
  );
  assert.throws(
    () =>
      applyDependencySecurityPatches(directory, {
        manifest: { schemaVersion: 1, targets: [manifest.targets[0], manifest.targets[0]] },
      }),
    /Duplicate/,
  );
  const changedVersion = fixture();
  fs.writeFileSync(
    path.join(changedVersion, manifest.targets.at(-1).packageFile),
    JSON.stringify({ name: 'glob', version: '999.0.0' }),
  );
  assert.throws(() => applyDependencySecurityPatches(changedVersion, { manifest }), /version/);
  for (const target of manifest.targets)
    assert.equal(
      hash(fs.readFileSync(path.join(changedVersion, target.file))),
      target.beforeSha256,
    );
  assert.throws(
    () =>
      applyDependencySecurityPatches(fixture(), {
        manifest: { ...manifest, targets: [{ ...manifest.targets[0], file: '../outside.js' }] },
      }),
    /path/,
  );
});

test('installed minimatch CJS and ESM copies bound amplification and match OpenClaw patterns', async () => {
  for (const directory of ['node_modules/minimatch']) {
    const cjs = require(path.join(root, directory));
    const esm = await import(
      pathToFileURL(path.join(root, directory, 'dist/esm/index.min.js')).href
    );
    for (const api of [cjs, esm]) {
      for (const literal of ['!notes.txt', '#1.txt', '!!two']) {
        for (const windowsPathsNoEscape of [true, false]) {
          const options = { windowsPathsNoEscape };
          const escaped = api.escape(literal, options);
          assert.equal(api.minimatch(literal, escaped, options), true);
          assert.equal(api.minimatch('unrelated.txt', escaped, options), false);
        }
      }
      assert.throws(
        () =>
          new api.Minimatch(Array(12).fill('**/../a/b').join('/'), {
            optimizationLevel: 2,
            braceExpandMax: 64,
          }),
        /too many patterns/,
      );
      const ordinary = new api.Minimatch('**/../a/b/**/../c/d', { optimizationLevel: 2 });
      assert.equal(ordinary.set.length, 4);
      assert.equal(ordinary.match('x/a/b/y/c/d'), true);
      const large = new api.Minimatch('{x,*}/{0..999}', { optimizationLevel: 2 });
      assert.equal(large.match('y/1000'), false);
      assert.equal(large.match('y/999'), true);
    }
  }
});

test('OpenClaw uses the reviewed CLI adapter with no nested npm distribution', () => {
  const openclaw = createRequire(path.join(root, 'node_modules/openclaw/package.json'));
  const cliRoot = path.dirname(openclaw.resolve('npm/package.json'));
  assert.equal(openclaw('npm/package.json').name, '@capri/node-cli');
  assert.equal(openclaw('minimatch/package.json').version, '11.0.28');
  const lock = require('../package-lock.json');
  assert.equal(lock.packages['node_modules/npm'].resolved, 'packages/runtime/node-cli');
  assert.deepEqual(
    Object.keys(lock.packages).filter((p) => /\/npm\/node_modules\/|\/node_modules\/npm$/.test(p)),
    [],
  );
  assert.equal(fs.existsSync(path.join(cliRoot, 'node_modules/npm')), false);
  assert.equal(applyDependencySecurityPatches(root, { verifyOnly: true }).changed, 0);
});

test('the Node CLI adapter generates the actual release inventory offline', () => {
  const cli = path.join(root, 'packages/runtime/node-cli/bin/npm-cli.js');
  const result = spawnSync(
    process.execPath,
    [cli, 'sbom', '--offline', '--package-lock-only', '--sbom-format=cyclonedx'],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  );
  assert.equal(result.status, 0, result.stderr);
  const sbom = JSON.parse(result.stdout);
  assert.equal(sbom.metadata.component.version, require('../package.json').version);
  assert.ok(sbom.components.some((p) => p.name === 'openclaw'));
  assert.ok(sbom.components.some((p) => p.name === 'minimatch' && p.version === '11.0.28'));
});

test('systemd wildcard segments match service names with minimatch 11', () => {
  const [parts] = new (require('minimatch').Minimatch)('/etc/*.service', {
    nobrace: true,
    noext: true,
    noglobstar: true,
    platform: 'linux',
    optimizationLevel: 0,
  }).set;
  assert.equal(parts[2].test('capri.service'), true);
  assert.equal(parts[2].test('capri.socket'), false);
  const patch = require('../integrations/openclaw-compat/patches.json').patches.find((item) =>
    item.file.startsWith('dist/systemd-service-files-'),
  );
  const installed = fs.readFileSync(path.join(root, 'node_modules/openclaw', patch.file), 'utf8');
  assert.ok(installed.includes(patch.edits[0].after));
});

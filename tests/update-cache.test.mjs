// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readdirSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileHash } from '../packages/installer/src/download.mjs';
import { resumableArtifact } from '../packages/installer/src/resumable-download.mjs';
import { pruneUpdateCache, rememberPreparedUpdate } from '../packages/updater/src/cache.mjs';
import { stageUpdate } from '../packages/updater/src/stage.mjs';

const scratch = () => mkdtempDisposableSync(path.join(tmpdir(), 'capri-update-cache-'));
const day = 24 * 60 * 60 * 1000;

function fixtureFile(root, relative, bytes, updated) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  utimesSync(file, updated / 1000, updated / 1000);
  return file;
}

test('frequent Setup runs retain two finished backups including the last success', () => {
  using fixture = scratch();
  const root = fixture.path;
  const now = Date.now();
  const base = '.runtime/installer/backups';
  function backup(phase, age) {
    const id = 'setup-' + randomUUID();
    fixtureFile(
      root,
      `${base}/${id}/journal.json`,
      JSON.stringify({ schemaVersion: 1, id, phase, entries: [] }),
      now - age,
    );
    return id;
  }
  const active = backup('committed', 2000);
  fixtureFile(
    root,
    '.runtime/installer/setup-active.json',
    JSON.stringify({ schemaVersion: 1, id: active }),
    now,
  );
  const pending = backup('verified', 3000);
  const success = backup('committed', 1000);
  const latest = backup('reverted', 0);
  const obsolete = backup('committed', 1500);
  backup('reverted', 500);
  const invalid = backup('committed', 4000);
  fixtureFile(root, `${base}/${invalid}/journal.json`, '{', now);
  const live = fixtureFile(root, 'apps/desktop/main.mjs', 'live', now);
  const modules = path.join(root, base, obsolete, 'node_modules');
  mkdirSync(modules);
  symlinkSync(path.dirname(live), path.join(modules, 'capri-desktop'), 'junction');
  pruneUpdateCache(root, now);
  pruneUpdateCache(root, now);
  assert.deepEqual(
    readdirSync(path.join(root, base)).sort(),
    [active, pending, invalid, success, latest].sort(),
  );
  assert.ok(existsSync(live));
});

test('update cleanup preserves current archives, resumable bytes, pending backups and unknown files', () => {
  using fixture = scratch();
  const root = fixture.path;
  const now = Date.now();
  const downloads = '.runtime/updates/downloads/';
  const old = now - 20 * day;
  const expired = fixtureFile(root, downloads + 'a'.repeat(64) + '.zip', 'stale', old);
  const prepared = fixtureFile(root, downloads + 'b'.repeat(64) + '.zip', 'prepared', old);
  const partial = fixtureFile(root, downloads + 'c'.repeat(64) + '.zip.part', 'partial', now);
  const stranger = fixtureFile(root, downloads + 'notes.txt', 'outside the schema', old);
  const memory = fixtureFile(root, 'data/workspace/MEMORY.md', 'owner memory', old);
  const current = randomUUID();
  const backups = [];
  for (const [phase, age] of [
    ['complete', 0],
    ['complete', 1],
    ['complete', 30],
    ['installing', 45],
  ]) {
    const id = phase === 'installing' ? current : randomUUID();
    backups.push(
      fixtureFile(
        root,
        `.runtime/updates/backups/${id}/journal.json`,
        JSON.stringify({ schemaVersion: 1, id, phase }),
        now - age * day,
      ),
    );
  }
  fixtureFile(
    root,
    '.runtime/updates/active.json',
    JSON.stringify({ schemaVersion: 1, id: current }),
    old,
  );
  rememberPreparedUpdate(root, { archive: prepared }, now);

  pruneUpdateCache(root, now);
  assert.equal(existsSync(expired), false);
  assert.equal(existsSync(backups[2]), false);
  for (const retained of [prepared, partial, backups[0], backups[1], backups[3], stranger, memory])
    assert.equal(existsSync(retained), true);

  pruneUpdateCache(root, now + 15 * day);
  assert.equal(existsSync(prepared), false);
  assert.equal(existsSync(partial), false);
  assert.equal(existsSync(backups[3]), true);
  assert.equal(existsSync(memory), true);
});

test('failed staging removes only its derived extraction and preserves the verified archive', async () => {
  using fixture = scratch();
  const root = fixture.path;
  const bytes = 'verified cache canary';
  const archive = fixtureFile(root, '.runtime/updates/downloads/fixture.zip', bytes, Date.now());
  const asset = { sha256: createHash('sha256').update(bytes).digest('hex') };
  await assert.rejects(
    stageUpdate(
      { root, archive, asset, tag: 'v1.4.0' },
      {
        execute: async (_program, args) => {
          const directory = args[args.indexOf('-Destination') + 1];
          writeFileSync(path.join(directory, 'owned-extraction'), bytes);
          throw new Error('injected extraction failure');
        },
      },
    ),
    /injected extraction failure/,
  );
  assert.deepEqual(readdirSync(path.join(root, '.runtime/updates/staged')), []);
  assert.equal(existsSync(archive), true);
});

test('a slow update with continuous progress has no idle deadline failure', async () => {
  using fixture = scratch();
  const contents = Buffer.from('abcd');
  const sha256 = createHash('sha256').update(contents).digest('hex');
  const url = new URL('https://primary.test/asset.zip');
  let bytes = 0;
  const result = await resumableArtifact(
    { url: url.href, sha256, bytes: contents.length },
    fixture.path,
    {
      bodyIdleTimeoutMs: 180,
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            async pull(stream) {
              await delay(65);
              stream.enqueue(contents.subarray(bytes, ++bytes));
              if (bytes === contents.length) stream.close();
            },
          }),
        ),
    },
    { artifactUrl: (value) => new URL(value), fileHash },
  );
  assert.equal(await fileHash(result), sha256);
  assert.equal(bytes, contents.length);
});

test('a stalled update body is canceled and verified bytes arrive from a mirror', async () => {
  using fixture = scratch();
  const contents = 'mirror fixture';
  const sha256 = createHash('sha256').update(contents).digest('hex');
  const primary = new URL('https://primary.test/asset.zip');
  const mirror = new URL('https://mirror.test/asset.zip');
  const requests = [];
  let canceled = false;
  const keepProcessAlive = setInterval(() => {}, 50);
  try {
    const result = await resumableArtifact(
      { url: primary.href, sha256, bytes: contents.length },
      fixture.path,
      {
        bodyIdleTimeoutMs: 50,
        fetchImpl: async (target) => {
          requests.push(target.hostname);
          return target.hostname === primary.hostname
            ? new Response(
                new ReadableStream({
                  cancel: () => {
                    canceled = true;
                  },
                }),
              )
            : new Response(contents);
        },
      },
      { artifactUrl: (value) => new URL(value), fileHash, sources: [primary, mirror] },
    );
    assert.equal(await fileHash(result), sha256);
    assert.deepEqual(requests, [primary.hostname, mirror.hostname]);
    assert.equal(canceled, true);
  } finally {
    clearInterval(keepProcessAlive);
  }
});

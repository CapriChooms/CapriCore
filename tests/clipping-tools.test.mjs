// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { findTools, toolPreparation, windowsPackage } from '../integrations/clipping/toolchain.mjs';

const pin = (text) => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash('sha256').update(text).digest('hex'),
});
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'capri-clipping-install-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const archive = 'fixture archive';
  const spec = {
    ...windowsPackage,
    archive: { url: windowsPackage.archive.url, ...pin(archive) },
    files: { ffmpeg: pin('encode'), ffprobe: pin('inspect') },
  };
  const calls = [],
    events = [];
  const opts = {
    spec,
    searchPath: '',
    allowInstall: true,
    progress: (p) => events.push(p),
    async fetchImpl() {
      calls.push('download');
      return new Response(archive);
    },
    async unpack(file, dir, artifact) {
      calls.push('extract');
      const target = path.join(dir, artifact.prefix);
      await mkdir(target, { recursive: true });
      await writeFile(path.join(target, 'ffmpeg.exe'), 'encode');
      await writeFile(path.join(target, 'ffprobe.exe'), 'inspect');
    },
    async check() {
      calls.push('probe');
      return true;
    },
  };
  return { root, opts, events, calls, parent: path.join(root, '.runtime/ffmpeg') };
}

test('clipping installs only on demand and validates the pair again before reuse or repair', async (t) => {
  const { root, opts, events, calls, parent } = await fixture(t);
  await assert.rejects(findTools(root, { ...opts, allowInstall: false }), /tools/);
  assert.deepEqual(calls, []);
  const pair = await findTools(root, opts);
  assert.deepEqual(calls, ['download', 'extract', 'probe']);
  assert.ok(events.some((e) => e.step === 'download' && e.received === e.total));
  assert.equal(events.at(-1).step, 'verify');
  assert.deepEqual(await findTools(root, opts), pair);
  assert.deepEqual(calls.splice(0), ['download', 'extract', 'probe', 'probe']);
  // A file of exactly the right length with the wrong hash must never run.
  await writeFile(pair.ffprobe, 'damaged');
  await findTools(root, opts);
  assert.deepEqual(calls, ['download', 'extract', 'probe']);
  assert.equal(await readFile(pair.ffprobe, 'utf8'), 'inspect');
  assert.deepEqual(await readdir(parent), [windowsPackage.id]);
});

test('manual installation stays intact when incompatible and skips download when compatible', async (t) => {
  const { root, opts, calls, parent } = await fixture(t);
  const local = path.join(parent, 'bin');
  await mkdir(local, { recursive: true });
  const names = ['ffmpeg', 'ffprobe'].map((n) => n + (process.platform === 'win32' ? '.exe' : ''));
  for (const name of names) await writeFile(path.join(local, name), 'manual', { mode: 0o700 });
  const tools = await findTools(root, opts);
  assert.equal(path.dirname(tools.ffmpeg), local);
  assert.deepEqual(calls, ['probe']);
  const managed = await findTools(root, {
    ...opts,
    check: async (tools) => path.dirname(tools.ffmpeg) !== local,
  });
  assert.notEqual(managed.ffmpeg, tools.ffmpeg);
  for (const name of names) assert.equal(await readFile(path.join(local, name), 'utf8'), 'manual');
});

test('clipping rejects invalid archives and invalid executable hashes before probing', async (t) => {
  const { root, opts, calls, parent } = await fixture(t);
  await assert.rejects(
    findTools(root, { ...opts, fetchImpl: async () => new Response('invalid archive') }),
    /integrity/,
  );
  assert.deepEqual(calls, []);
  opts.spec.files.ffmpeg = pin('broken');
  await assert.rejects(findTools(root, opts), /integrity/);
  assert.deepEqual(calls, ['download', 'extract']);
  assert.deepEqual(await readdir(parent), []);
});

test('a graphics driver error never causes repeated downloads of intact files', async (t) => {
  const { root, opts, calls } = await fixture(t);
  const offlineGpu = { ...opts, check: async () => false };
  await assert.rejects(findTools(root, offlineGpu), /encoder/);
  await assert.rejects(findTools(root, offlineGpu), /encoder/);
  assert.ok((await findTools(root, opts)).ffmpeg);
  assert.equal(calls.filter((s) => s === 'download').length, 1);
});

test('network loss leaves no files and the next retry works', async (t) => {
  const { root, opts, parent } = await fixture(t);
  await assert.rejects(
    findTools(root, { ...opts, fetchImpl: async () => new Response(null, { status: 503 }) }),
    /install/,
  );
  assert.deepEqual(await readdir(parent), []);
  assert.ok((await findTools(root, opts)).ffmpeg);
});

test('switch and panel share a job, revocation cancels it and re-enabling waits for cleanup', async (t) => {
  const { root, opts, parent } = await fixture(t);
  const started = Promise.withResolvers();
  let calls = 0;
  const jobs = toolPreparation(
    root,
    () => {},
    (dir, settings) => {
      calls++;
      const fetchImpl =
        calls > 1
          ? opts.fetchImpl
          : (_url, { signal }) =>
              new Promise((resolve, reject) => {
                signal.addEventListener('abort', () => reject(signal.reason), { once: true });
                started.resolve();
              });
      return findTools(dir, { ...opts, ...settings, fetchImpl });
    },
  );
  const first = jobs.prepare();
  await started.promise;
  assert.equal(first, jobs.prepare());
  jobs.cancel();
  const next = jobs.prepare();
  await assert.rejects(first, { name: 'AbortError' });
  await next;
  await jobs.settled();
  assert.equal(calls, 2);
  assert.deepEqual(await readdir(parent), [windowsPackage.id]);
});

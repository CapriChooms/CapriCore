// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempDisposableSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createClipEditor } from '../apps/desktop/main/clip-editor.mjs';
import { processOptions, run } from '../integrations/clipping/toolchain.mjs';

const tools = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' };
const local = {
  skip:
    (!/\blibx264\b/.test(spawnSync('ffmpeg', ['-encoders'], processOptions()).stdout) ||
      spawnSync('ffprobe', ['-version'], processOptions()).status !== 0) &&
    'Requires FFmpeg with libx264 and ffprobe',
};

test('library includes earlier captures and edits only, retains IDs, and rejects stale files or paths', async () => {
  using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-library-'));
  const captures = ['Clip', 'Recording', 'Trim', 'Edit'].map(
    (type) => 'CapriCore-' + type + '-1.mp4',
  );
  for (const name of [...captures, 'other.mp4', 'CapriCore-Clip-1.mp4.partial'])
    await writeFile(path.join(dir.path, name), 'content');
  await mkdir(path.join(dir.path, 'CapriCore-Clip-dir.mp4'));
  const original = path.join(dir.path, captures[0]);
  const editor = createClipEditor({ available: () => true });
  const list = async () => (await editor.request({ action: 'list' }, dir.path)).clips;
  const clips = await list();
  assert.deepEqual(clips.map((item) => item.name).sort(), captures.slice().sort());
  assert.deepEqual(await list(), clips);
  assert(!JSON.stringify(clips).includes('capri-library-'));
  let inspected = 0;
  const open = (id) =>
    editor.request({ action: 'info', id, token: randomUUID() }, dir.path, () => {
      inspected++;
      return tools;
    });
  assert.equal((await open(original)).error, 'source');
  assert.equal(inspected, 0);
  const old = clips.find((item) => item.name === captures[0]);
  await rename(original, original + '.old');
  await writeFile(original, 'content');
  assert.equal((await open(old.id)).error, 'source');
  assert.notEqual((await list()).find((c) => c.name === old.name).id, old.id);
  await editor.settled();
});

test('native selection is scoped to the current editor and cannot be supplied by the renderer', async () => {
  using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-picker-'));
  const picked = path.join(dir.path, 'Моё видео.mp4');
  await writeFile(picked, 'content');
  const editor = createClipEditor({ available: () => true, chooseVideo: () => picked });
  const result = await editor.request({ action: 'pick', file: 'invalid' }, dir.path);
  assert.equal(result.name, path.basename(picked));
  assert.equal(result.file, undefined);
  assert.match(result.id, /^[0-9a-f-]{36}$/);
  await editor.settled();
});

test(
  'exports outlive preview, can be cancelled in the queue, and appear in a new session',
  local,
  async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-editor-jobs-'));
    const original = path.join(dir.path, 'CapriCore-Clip-test.mp4');
    await run(
      'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=s=160x90:r=30',
        '-t',
        '3',
        '-g',
        '15',
        '-c:v',
        'libx264',
        '-bf',
        '0',
        original,
      ],
      processOptions(),
    );
    const before = await readFile(original);
    let finished = Promise.withResolvers();
    let selected, revealed;
    const editor = createClipEditor({
      available: () => true,
      navigate: (id) => {
        selected = id;
      },
      shell: {
        showItemInFolder(file) {
          revealed = file;
        },
      },
      notify(jobs) {
        const completed = jobs.find((job) => ['done', 'failed'].includes(job.phase));
        if (completed) finished.resolve(completed);
      },
    });
    try {
      await editor.remember(original, tools);
      assert(await editor.open(editor.id));
      assert.equal(selected, editor.id);
      const token = randomUUID();
      const request = (action, data) =>
        editor.request({ action, token, ...data }, dir.path, () => tools);
      const { clips } = await request('list');
      assert.equal(clips[0].id, selected);
      const { url } = await request('info', { id: selected });
      const stream = (address) =>
        editor.stream(new Request(address, { headers: { range: 'bytes=0-31' } }));
      const response = await stream(url);
      assert.equal(response.status, 206);
      assert.equal((await response.arrayBuffer()).byteLength, 32);
      assert.equal((await stream(url + '?file=other')).status, 404);
      assert.equal((await request('save', { edits: { start: 0.12, end: 2 } })).accepted, undefined);
      const first = await request('save', { edits: { start: 0.12, end: 2, lossless: false } });
      assert.equal(first.mode, 'render');
      const second = await request('save', { edits: { start: 0, end: 1.5 } });
      assert.equal(second.mode, 'copy');
      assert.equal((await request('cancel', { id: second.id })).ok, true);
      await request('release');
      assert.equal((await stream(url)).status, 404);
      const done = await finished.promise;
      assert.equal(done.id, first.id);
      assert.equal(done.phase, 'done');
      assert.equal(done.progress, 100);
      await request('folder', { id: done.id });
      assert.equal(revealed, path.join(dir.path, done.name));
      assert.deepEqual(await readFile(original), before);

      // Replace the same recording and immediately reopen its original handle.
      await request('info', { id: selected });
      await request('dismiss', { id: done.id });
      finished = Promise.withResolvers();
      const edit = { start: 0.5, end: 2, replace: true };
      const replacement = await request('save', { edits: edit });
      assert.equal(replacement.accepted, true);
      assert.equal((await request('save', { edits: edit })).error, 'busy');
      const replaced = await finished.promise;
      assert.equal(replaced.id, replacement.id);
      assert.equal(replaced.phase, 'done');
      assert.equal(replaced.name, path.basename(original));
      const again = await request('info', { id: selected, token: randomUUID() });
      assert.ok(Math.abs(again.info.duration - 1.5) < 0.1);
      assert.equal(
        (await request('list')).clips.find((item) => item.name === replaced.name).id,
        selected,
      );
    } finally {
      await editor.settled();
    }
    assert.equal((await readdir(dir.path)).length, 2);
    const next = createClipEditor({ available: () => true });
    const { clips } = await next.request({ action: 'list' }, dir.path);
    assert.equal(clips.length, 2);
    const copy = clips.find(({ name }) => name.startsWith('CapriCore-Edit-'));
    const reopened = await next.request(
      { action: 'info', id: copy.id, token: randomUUID() },
      dir.path,
      () => tools,
    );
    assert.equal(reopened.info.codec, 'h264');
    await next.settled();
  },
);

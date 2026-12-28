// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { savedClip, streamClip } from '../apps/desktop/main/clip-source.mjs';
import { createClipEditor } from '../apps/desktop/main/clip-editor.mjs';
import { Timeline, parseStamp, stamp } from '../apps/desktop/clip-editor/timeline.mjs';
import { processOptions, run } from '../integrations/clipping/toolchain.mjs';

async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'capri-clip-editor-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'Мой клип.mp4');
  await writeFile(file, '0123456789');
  const source = await savedClip(file, {});
  const request = (range, method = 'GET', signal = new AbortController().signal) =>
    streamClip(
      source,
      new Request('https://clip.local/video', {
        method,
        headers: range === undefined ? {} : { range },
      }),
      signal,
    );
  return { file, source, request };
}

test('clip streams support HEAD and bounded, open and suffix byte ranges for seeking', async (t) => {
  const { request } = await fixture(t);
  const head = await request(undefined, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal(head.headers.get('content-type'), 'video/mp4');
  assert.equal(head.headers.get('accept-ranges'), 'bytes');
  assert.equal(head.headers.get('cache-control'), 'no-store');
  assert.equal(head.headers.get('content-length'), '10');
  for (const [range, span, expected] of [
    [undefined, null, '0123456789'],
    ['bytes=0-0', '0-0', '0'],
    ['bytes=2-5', '2-5', '2345'],
    ['bytes=6-', '6-9', '6789'],
    ['bytes=9-20', '9-9', '9'],
    ['bytes=-2', '8-9', '89'],
    ['bytes=-42', '0-9', '0123456789'],
  ]) {
    const res = await request(range);
    assert.equal(res.status, span ? 206 : 200);
    assert.equal(res.headers.get('content-range'), span && 'bytes ' + span + '/10');
    assert.equal(res.headers.get('content-length'), String(expected.length));
    assert.equal(await res.text(), expected);
  }
});

test('invalid or multipart clip ranges return 416 without a body', async (t) => {
  const { request } = await fixture(t);
  for (const range of [
    'bytes=-',
    'bytes=-0',
    'bytes=10-',
    'bytes=8-5',
    'bytes=0-1,4-5',
    'ms=2-3',
  ]) {
    const res = await request(range);
    assert.equal(res.status, 416, range);
    assert.equal(res.headers.get('content-range'), 'bytes */10');
    assert.equal(res.body, null);
  }
});

test('clip playback rejects stale sources, including same-size replacements and aborted requests', async (t) => {
  const { file, source, request } = await fixture(t);
  await assert.rejects(request('bytes=0-', 'GET', AbortSignal.abort()), { name: 'AbortError' });
  await rename(file, file + '.old');
  await writeFile(file, 'abcdefghij');
  await assert.rejects(source.verify(), /source/);
  await assert.rejects(request('bytes=0-4'), /source/);
  await assert.rejects(request(undefined, 'HEAD'), /source/);
});

test('clip editor refuses relative paths, other types, directories and empty files', async (t) => {
  const { file } = await fixture(t);
  const other = file + '.txt',
    directory = file + '.mp4';
  await writeFile(other, 'not a video');
  await mkdir(directory);
  await writeFile(file, '');
  for (const candidate of ['relative.mp4', other, directory, file])
    await assert.rejects(savedClip(candidate, {}), /source/);
});

async function libraryFixture(t, ports = {}) {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), 'capri-library-actions-')));
  const editor = createClipEditor({ available: () => true, ...ports });
  t.after(async () => {
    try {
      await editor.settled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  const file = path.join(dir, 'CapriCore-Clip-1.mp4');
  await writeFile(file, 'original');
  const request = (action, data, tools) => editor.request({ action, ...data }, dir, tools);
  return { dir, file, editor, request };
}

test('library actions reject paths, picked files, stale IDs, changed folders and replaced files', async (t) => {
  const calls = [];
  const record = (p) => calls.push(p);
  const { dir, file, editor, request } = await libraryFixture(t, {
    shell: { trashItem: record, showItemInFolder: record },
    chooseVideo: (folder) => path.join(folder, 'outside.mp4'),
  });
  await writeFile(path.join(dir, 'outside.mp4'), 'private');
  await editor.remember(file);
  const picked = await request('pick');
  const reject = async (id, folder = dir) => {
    for (const action of ['trash', 'reveal', 'thumbnail']) {
      assert.equal((await editor.request({ action, id }, folder, record)).error, 'source');
    }
    assert.deepEqual(calls, []);
  };
  await reject(editor.id);
  const { clips } = await request('list');
  assert.equal(clips.length, 1);
  const [{ id, size, date }] = clips;
  assert.equal(size, 8);
  assert.ok(Number.isFinite(date) && date > 0);
  assert.equal(id, editor.id);
  await reject(file);
  await reject(picked.id);
  await reject(id, path.dirname(dir));
  assert.equal((await request('trash', { id, file })).error, 'invalid');
  await rename(file, file + '.old');
  await writeFile(file, 'new-file');
  await reject(id);
  const fresh = (await request('list')).clips[0];
  assert.notEqual(fresh.id, id);
  editor.leaveLibrary();
  await reject(fresh.id);
  assert.equal(await readFile(file, 'utf8'), 'new-file');
});

test('reveal and recycle use the original file, with no unlink fallback and no concurrent access', async (t) => {
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  let revealed,
    attempts = 0;
  const { file, editor, request } = await libraryFixture(t, {
    shell: {
      showItemInFolder(p) {
        revealed = p;
      },
      async trashItem(p) {
        if (++attempts === 1) throw Error('recycle bin unavailable');
        started.resolve(p);
        await gate.promise;
        await rename(p, p + '.recycled');
      },
    },
  });
  await editor.remember(file);
  const [{ id }] = (await request('list')).clips;
  assert.equal((await request('trash', { id })).error, 'source');
  assert.equal(await readFile(file, 'utf8'), 'original');
  assert.deepEqual(await request('reveal', { id }), { ok: true });
  assert.equal(revealed, file);
  const removing = request('trash', { id });
  try {
    assert.equal(await Promise.race([started.promise, removing]), file);
    for (const action of ['trash', 'reveal', 'thumbnail'])
      assert.equal((await request(action, { id })).error, 'busy');
    assert.equal((await request('info', { id, token: editor.id })).error, 'busy');
  } finally {
    gate.resolve();
  }
  const listing = request('list');
  assert.deepEqual(await removing, { ok: true });
  assert.deepEqual((await listing).clips, []);
  assert.equal(editor.id, undefined);
  assert.equal((await request('trash', { id })).error, 'source');
  assert.equal(attempts, 2);
});

test('library limits concurrent images, shares tool setup and discards requests after leaving', async (t) => {
  const { dir, editor, request } = await libraryFixture(t);
  for (const i of [2, 3]) await writeFile(path.join(dir, 'CapriCore-Clip-' + i + '.mp4'), 'video');
  const { clips } = await request('list');
  const start = Promise.withResolvers();
  const gate = Promise.withResolvers();
  let lookups = 0;
  const read = ({ id }) =>
    request('thumbnail', { id }, (signal, options) => {
      lookups++;
      start.resolve({ signal, options });
      return gate.promise;
    });
  const first = read(clips[0]);
  const second = read(clips[1]);
  try {
    const { signal, options } = await Promise.race([start.promise, first, second]);
    assert.equal(options.allowPrepare, false);
    assert.equal((await read(clips[0])).error, 'busy');
    assert.equal((await read(clips[2])).error, 'busy');
    editor.leaveLibrary();
    assert.equal(signal.aborted, true);
  } finally {
    gate.resolve({});
  }
  assert.equal((await first).error, 'source');
  assert.equal((await second).error, 'source');
  assert.equal(lookups, 1);
});

test('library thumbnail is an in-memory JPEG and an open or exporting clip cannot be trashed', async (t) => {
  const tools = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' };
  if (
    !/\blibx264\b/.test(spawnSync('ffmpeg', ['-encoders'], processOptions()).stdout) ||
    spawnSync('ffprobe', ['-version'], processOptions()).status !== 0
  )
    return t.skip('Requires FFmpeg with libx264 and ffprobe');
  let removed = false;
  const { dir, file, request } = await libraryFixture(t, {
    shell: {
      trashItem() {
        removed = true;
      },
    },
  });
  await run(
    'ffmpeg',
    [
      '-nostdin',
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=320x180:r=30',
      '-t',
      '3',
      '-c:v',
      'libx264',
      '-g',
      '15',
      '-bf',
      '0',
      '-preset',
      'ultrafast',
      file,
    ],
    processOptions(),
  );
  const [{ id }] = (await request('list')).clips;
  const { bytes } = await request('thumbnail', { id }, () => tools);
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual([...bytes.slice(0, 2), ...bytes.slice(-2)], [255, 216, 255, 217]);
  assert.deepEqual(await readdir(dir), [path.basename(file)]);
  const token = id;
  assert.ok((await request('info', { id, token }, () => tools)).info);
  assert.equal((await request('trash', { id })).error, 'busy');
  const edits = { start: 0.12, end: 2, lossless: false };
  assert.equal((await request('save', { token, edits })).accepted, true);
  await request('release', { token });
  assert.equal((await request('trash', { id })).error, 'busy');
  assert.equal(removed, false);
});

test('timeline snaps starts backward, bounds both handles and resets keyboard stepping', () => {
  const clip = new Timeline({ duration: 3.5, keyframes: [0, 0.42, 1.8, 3.43] });
  assert.equal(clip.changed, false);
  clip.set('start', 1.79);
  assert.equal(clip.start, 0.42);
  clip.step('start', 1);
  clip.step('start', 1);
  assert.equal(clip.start, 1.8);
  clip.set('end', 2.45);
  assert.equal(clip.end, 2.45);
  clip.set('end', -1);
  assert.equal(clip.end, 1.8 + 0.1);
  clip.step('end', -1);
  clip.set('end', NaN);
  assert.equal(clip.end, 1.8 + 0.1);
  clip.set('end', 90);
  assert.equal(clip.end, 3.5);
  assert.equal(clip.changed, true);
  clip.reset();
  assert.equal(clip.changed, false);
  clip.step('start', 1);
  assert.equal(clip.start, 0.42);
});

test('a final keyframe exactly 100 ms before the end never pushes the cut beyond the file', () => {
  const clip = new Timeline({ duration: 0.3, keyframes: [0, 0.2] });
  clip.set('start', 0.2);
  assert.equal(clip.start, 0.2);
  clip.step('end', -1);
  assert.equal(clip.end, 0.3);
});

test('editor timecodes round to milliseconds and accept decimal commas and long recordings', () => {
  const clip = new Timeline({ duration: 3, keyframes: [0, 0.521333, 1.021333] });
  clip.set('start', parseStamp(stamp(1.021333)));
  assert.equal(clip.start, 1.021333);
  assert.equal(stamp(59.9999), '01:00.000');
  assert.equal(stamp(3601.123, false), '1:00:01');
  assert.equal(parseStamp(' 02:05,25 '), 125.25);
  assert.equal(parseStamp('78.5'), 78.5);
  for (const value of [0, 0.05, 620.345, 3600, 99001.002])
    assert.equal(parseStamp(stamp(value)), value);
  for (const text of ['', '1:60', '-1', '00:99:00', '1:2:3:4', '3px', '0.5.2', 'NaN'])
    assert.ok(Number.isNaN(parseStamp(text)), text);
});

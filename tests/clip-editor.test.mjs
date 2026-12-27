// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { savedClip, streamClip } from '../apps/desktop/main/clip-source.mjs';
import { Timeline, parseStamp, stamp } from '../apps/desktop/clip-editor/timeline.mjs';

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

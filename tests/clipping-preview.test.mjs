// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clipFrame } from '../integrations/clipping/preview.mjs';
import { processOptions } from '../integrations/clipping/toolchain.mjs';

const tools = { ffmpeg: 'ffmpeg' };
const options = { ...processOptions(), timeout: 10000, maxBuffer: 2 * 1024 * 1024 };

function ffmpeg(args, input) {
  const result = spawnSync(tools.ffmpeg, ['-v', 'error', ...args], { ...options, input });
  assert.equal(result.status, 0, String(result.stderr));
  return result.stdout;
}

function pixels(frame, width, height) {
  assert.ok(Buffer.isBuffer(frame));
  const rgb = ffmpeg(['-i', 'pipe:0', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'], frame);
  assert.equal(rgb.length, width * height * 3);
  return (x, y) => rgb.subarray((y * width + x) * 3, (y * width + x) * 3 + 3);
}

test('clip preview rejects invalid inputs and propagates cancellation before launching FFmpeg', async () => {
  const file = path.join(tmpdir(), 'video.mp4');
  for (const input of [
    { file: 'https://example.invalid/video.mp4', seconds: 0 },
    { file: 'relative.mp4', seconds: 1 },
    { file: file + '.m3u8', seconds: 0 },
    ...[-1, NaN, Infinity, '0'].map((seconds) => ({ file, seconds })),
  ])
    await assert.rejects(clipFrame({ tools, ...input }), { message: 'preview' });
  await assert.rejects(clipFrame({ file, tools, seconds: 0, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  });
});

test('FFmpeg previews preserve aspect, follow the playhead and leave no preview files', async (t) => {
  if (spawnSync(tools.ffmpeg, ['-version'], options).error?.code === 'ENOENT')
    return t.skip('FFmpeg is not installed');
  const dir = await mkdtemp(path.join(tmpdir(), 'capri-preview-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'Мой клип 01.mp4');
  const request = (seconds, large = false) => clipFrame({ file, tools, seconds, large });
  ffmpeg([
    '-f',
    'lavfi',
    '-i',
    "color=red:s=320x240:r=30:d=1,drawbox=color=blue:t=fill:enable='gte(t,0.5)'",
    '-c:v',
    'mpeg4',
    file,
  ]);
  const tile = pixels(await request(0), 160, 90);
  assert.ok(tile(10, 45).every((v) => v < 10));
  assert.ok(tile(30, 45)[0] > 230);
  const controller = new AbortController();
  const pending = clipFrame({ file, tools, seconds: 0.1, signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.ok(pixels(await request(0.7), 160, 90)(80, 45)[2] > 230);
  assert.ok(pixels(await request(1, true), 320, 240)(160, 120)[2] > 230);
  ffmpeg(['-y', '-f', 'lavfi', '-i', 'color=white:s=1280x720:d=0.1', '-c:v', 'mpeg4', file]);
  assert.ok(pixels(await request(0, true), 960, 540)(480, 270)[0] > 230);
  const short = await clipFrame({ file, tools, seconds: 0.5, fallbackToEnd: true });
  assert.ok(pixels(short, 160, 90)(80, 45)[0] > 230);
  await writeFile(file, 'damaged mp4');
  await assert.rejects(request(0), { message: 'preview' });
  assert.deepEqual(await readdir(dir), [path.basename(file)]);
});

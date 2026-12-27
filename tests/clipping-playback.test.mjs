// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempDisposableSync } from 'node:fs';
import { lstat, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { preparePlayback } from '../integrations/clipping/playback.mjs';
import { processOptions, run } from '../integrations/clipping/toolchain.mjs';
import { inspectClip } from '../integrations/clipping/trim.mjs';

const tools = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' };
const options = { ...processOptions(), timeout: 15000 };
const encoders = spawnSync(tools.ffmpeg, ['-hide_banner', '-encoders'], options).stdout;
const local = {
  skip:
    (!['libvpx', 'libopus', 'aac', 'libx264'].every((name) =>
      new RegExp('\\b' + name + '\\b').test(encoders),
    ) ||
      spawnSync(tools.ffprobe, ['-version'], options).status !== 0) &&
    'Requires FFmpeg with VP8, Opus, AAC, x264 and ffprobe',
};

test('playback accepts only local MP4s and the inspected streams', async () => {
  const file = path.join(tmpdir(), 'recording.mp4');
  const request = { file, tools, info: { duration: 1, tracks: 1 }, kind: 'audio-0' };
  for (const invalid of [
    { file: 'https://example.invalid/clip.mp4' },
    { file: 'relative.mp4' },
    { file: file + '.m3u8' },
    { kind: 'audio-1' },
    { kind: 'audio-0;[0:a]anullsink' },
    { kind: 'video', info: { duration: Infinity } },
  ])
    await assert.rejects(preparePlayback({ ...request, ...invalid }), { message: 'preview' });
  await assert.rejects(preparePlayback({ ...request, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  });
});

async function probe(file, codec, duration) {
  const { stdout } = await run(
    tools.ffprobe,
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height:format=duration',
      '-of',
      'json',
      file,
    ],
    options,
  );
  const { streams, format } = JSON.parse(stdout);
  assert.deepEqual(
    streams.map((s) => s.codec_name),
    [codec],
  );
  assert.ok(Math.abs(Number(format.duration) - duration) < 0.05, format.duration);
  return streams[0];
}

test(
  'seekable video and separate Opus previews retain timing and matching waveforms',
  local,
  async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-play-test-'));
    const file = path.join(dir.path, 'Мой клип 01.mp4');
    await run(
      tools.ffmpeg,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=s=1280x720:r=60:d=1',
        '-f',
        'lavfi',
        '-i',
        'sine=f=500:r=48000:d=0.5,apad=whole_dur=1',
        '-f',
        'lavfi',
        '-i',
        'sine=f=800:r=48000:d=0.5,adelay=500',
        '-map',
        '0:v',
        '-map',
        '1:a',
        '-map',
        '2:a',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-threads',
        '2',
        '-c:a',
        'aac',
        file,
      ],
      options,
    );
    const info = await inspectClip({ file, tools });
    assert.equal(info.tracks, 2);
    for (const kind of ['video', 'audio-0', 'audio-1']) {
      const preview = await preparePlayback({ file, tools, info, kind });
      const folder = path.dirname(preview.file);
      try {
        const ram = await preparePlayback({ file, tools, info, kind, memory: true });
        assert.equal(ram.file, undefined);
        assert.equal(ram.bytes.readUInt32BE(), 0x1a45dfa3); // WebM
        assert.deepEqual(ram.peaks, preview.peaks);
        await ram.dispose();
        assert.equal(path.extname(preview.file), '.webm');
        if (kind === 'video') {
          const { width, height } = await probe(preview.file, 'vp8', info.duration);
          assert.deepEqual([width, height], [960, 540]);
        } else {
          await probe(preview.file, 'opus', info.duration);
          const { peaks } = preview;
          assert.equal(peaks.length, 200);
          assert.ok(peaks.every((peak) => peak >= 0 && peak <= 1));
          const { stdout } = await run(
            tools.ffmpeg,
            ['-v', 'error', '-i', preview.file, '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:1'],
            { ...options, encoding: 'buffer' },
          );
          for (const i of [0, 1]) {
            const audible = kind === 'audio-' + i;
            const levels = peaks.slice(100 * i + 10, 100 * i + 90);
            assert.ok(levels.every((level) => (audible ? level > 0.04 : level < 0.001)));
            const offset = (1000 + 4000 * i) * 2;
            let peak = 0;
            for (let j = offset; j < offset + 4000; j += 2)
              peak = Math.max(peak, Math.abs(stdout.readInt16LE(j)));
            assert.ok(audible ? peak > 1000 : peak < 40);
          }
        }
      } finally {
        await Promise.all([preview.dispose(), preview.dispose()]);
      }
      await preview.dispose();
      await assert.rejects(lstat(folder), { code: 'ENOENT' });
    }
    const controller = new AbortController();
    const pending = preparePlayback({
      file,
      tools,
      info,
      kind: 'video',
      signal: controller.signal,
    });
    const timer = setTimeout(() => controller.abort(), 20);
    try {
      await assert.rejects(pending, { name: 'AbortError' });
    } finally {
      clearTimeout(timer);
    }
    await writeFile(file, 'invalid');
    await assert.rejects(preparePlayback({ file, tools, info, kind: 'video' }), {
      message: 'preview',
    });
    assert.deepEqual(await readdir(dir.path), [path.basename(file)]);
  },
);

// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempDisposableSync } from 'node:fs';
import { copyFile, lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createClipEditor } from '../apps/desktop/main/clip-editor.mjs';
import { publishVideo } from '../integrations/clipping/ffmpeg.mjs';
import { inspectClip, trimClip } from '../integrations/clipping/trim.mjs';
import { processOptions, run } from '../integrations/clipping/toolchain.mjs';

const tools = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' };
const encoders = spawnSync(tools.ffmpeg, ['-hide_banner', '-encoders'], processOptions());
const local = {
  skip:
    (!/\blibx264\b/.test(encoders.stdout) ||
      !/\baac\b/.test(encoders.stdout) ||
      spawnSync(tools.ffprobe, ['-version'], processOptions()).status !== 0) &&
    'These fixtures require FFmpeg with libx264 and AAC, and ffprobe on PATH',
};

async function sample(dir, { audio = false, fragmented = false } = {}) {
  const file = path.join(dir, 'Мой клип (1) #1.mp4');
  await run(
    tools.ffmpeg,
    [
      '-v',
      'error',
      '-nostdin',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=160x90:r=30',
      ...(audio
        ? [
            '-f',
            'lavfi',
            '-i',
            'sine=f=440:r=48000',
            '-f',
            'lavfi',
            '-i',
            'sine=f=880:r=48000',
            '-map',
            '0:v',
            '-map',
            '1:a',
            '-map',
            '2:a',
            '-c:a',
            'aac',
            '-metadata:s:a:0',
            'handler_name=System',
            '-metadata:s:a:1',
            'handler_name=Microphone',
          ]
        : []),
      '-t',
      '3.2',
      '-c:v',
      'libx264',
      '-bf',
      '0',
      '-g',
      '15',
      '-video_track_timescale',
      '90000',
      '-movflags',
      fragmented ? '+empty_moov+frag_keyframe+default_base_moof+skip_trailer' : '+faststart',
      file,
    ],
    processOptions(),
  );
  return file;
}

async function packets(file) {
  const { stdout } = await run(
    tools.ffprobe,
    [
      '-v',
      'error',
      '-show_entries',
      'packet=stream_index,pts_time,flags,data_hash:stream_tags=handler_name',
      '-show_data_hash',
      'sha256',
      '-of',
      'json',
      file,
    ],
    processOptions(),
  );
  return JSON.parse(stdout);
}

test(
  'only successfully published clips and recordings can open, by session ID and never by path',
  local,
  async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-clip-publish-'));
    const editor = createClipEditor({ available: () => true });
    const file = await sample(dir.path);
    const cfg = { codec: 'h264', w: 160, h: 90, fps: 30, tracks: 0 };
    const saved = [];
    const publish = async (recording, duration) => {
      const partial = path.join(dir.path, 'pending.mp4');
      await copyFile(file, partial);
      return publishVideo(
        partial,
        cfg,
        {
          tools,
          folder: dir.path,
          async onSaved(target, binaries) {
            assert.equal(binaries, tools);
            assert.equal((await lstat(target)).isFile(), true);
            await editor.remember(target, binaries);
            saved.push(editor.id);
          },
        },
        new AbortController().signal,
        { duration, recording },
      );
    };
    await assert.rejects(publish(false, 10), /save/);
    assert.equal(editor.id, undefined);
    for (const recording of [false, true]) {
      const result = await publish(recording, 3.2);
      assert.deepEqual(Object.keys(result).sort(), ['bytes', 'seconds']);
      assert.match(editor.id, /^[0-9a-f-]{36}$/);
      assert.equal(await editor.open(file), false);
    }
    assert.equal(saved.length, 2);
    assert.notEqual(saved[0], saved[1]);
    assert.equal(await editor.open(saved[0]), false);
    await editor.settled();
    assert.equal(await editor.open(saved[1]), false);
  },
);

test(
  'lossless trim copies the selected video packets and preserves every labelled AAC track',
  local,
  async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-trim-'));
    const file = await sample(dir.path, { audio: true, fragmented: true });
    const before = await readFile(file);
    const original = await packets(file);
    const info = await inspectClip({ file, tools });
    assert.equal(info.codec, 'h264');
    assert.equal(info.width, 160);
    assert.equal(info.height, 90);
    assert.equal(info.tracks, 2);
    assert.equal(info.keyframes.length, 7);
    const start = info.keyframes[2];
    const result = await trimClip({ file, tools, info, start, end: start + 1.16 });
    assert.equal(path.dirname(result.file), dir.path);
    assert.notEqual(result.file, file);
    assert.equal(result.bytes, (await lstat(result.file)).size);
    assert.ok(Math.abs(result.seconds - 1.16) < 0.04);
    const edited = await packets(result.file);
    const video = edited.packets.find((p) => p.stream_index === 0);
    assert.equal(Number(video.pts_time), 0);
    assert.ok(video.flags.includes('K'));
    assert.equal(
      video.data_hash,
      original.packets.find((p) => p.stream_index === 0 && Number(p.pts_time) === start).data_hash,
    );
    assert.deepEqual(
      edited.streams.slice(1).map((s) => s.tags.handler_name),
      ['System', 'Microphone'],
    );
    for (const index of [0, 1, 2]) {
      const hashes = new Set(
        original.packets.filter((p) => p.stream_index === index).map((p) => p.data_hash),
      );
      const selected = edited.packets.filter((p) => p.stream_index === index);
      assert.ok(selected.length > 10);
      for (const packet of selected) assert.ok(hashes.has(packet.data_hash));
    }
    assert.deepEqual(await readFile(file), before);
    assert.equal((await readdir(dir.path)).length, 2);
  },
);

test(
  'silent replay supports both endpoints and repeated cuts never overwrite earlier copies',
  local,
  async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-trim-'));
    const file = await sample(dir.path);
    const info = await inspectClip({ file, tools });
    assert.equal(info.tracks, 0);
    assert.deepEqual(info.keyframes, [0, 0.5, 1, 1.5, 2, 2.5, 3]);
    const first = await trimClip({ file, tools, info, start: 0, end: 1.5 });
    const last = await trimClip({ file, tools, info, start: 1.5, end: info.duration });
    assert.equal(first.seconds, 1.5);
    assert.equal(last.seconds, 1.7);
    assert.equal((await readdir(dir.path)).length, 3);
  },
);

test('invalid ranges and unsupported sources cannot start an export', async () => {
  const info = { duration: 12, keyframes: [0, 0.5, 1] };
  for (const [start, end] of [
    [-1, 1],
    [1, 1],
    [1, 0],
    [0.2, 1],
    [1, 13],
    [NaN, 1],
    [0, Infinity],
    [0, '5'],
  ]) {
    await assert.rejects(trimClip({ info, start, end }), /^Error: range$/);
  }
  await assert.rejects(inspectClip({ file: 'relative.mp4' }), /^Error: source$/);
  const signal = AbortSignal.abort();
  await assert.rejects(inspectClip({ signal }), { name: 'AbortError' });
  await assert.rejects(trimClip({ signal }), { name: 'AbortError' });
});

test('failed remux or validation leaves only the original file', local, async () => {
  using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-trim-'));
  const file = await sample(dir.path);
  const info = await inspectClip({ file, tools });
  const cut = { file, tools, info, start: 0, end: 1 };
  await assert.rejects(trimClip({ ...cut, info: { ...info, width: 999 } }), /^Error: save$/);
  await writeFile(file, 'invalid');
  await assert.rejects(inspectClip({ file, tools }), /^Error: source$/);
  await assert.rejects(trimClip(cut), /^Error: save$/);
  assert.deepEqual(await readdir(dir.path), [path.basename(file)]);
});

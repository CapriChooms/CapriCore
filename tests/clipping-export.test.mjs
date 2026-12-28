// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempDisposableSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { exportClip, inspectClip, planClipExport } from '../integrations/clipping/trim.mjs';
import { processOptions, run } from '../integrations/clipping/toolchain.mjs';
import { maxClipVolume, maxEditorVolume } from '../packages/skills/src/clipping/settings.mjs';
import { preparePlayback } from '../integrations/clipping/playback.mjs';
import { AudioTrack } from '../apps/desktop/clip-editor/timeline.mjs';

const tools = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' };
const encoders = spawnSync(tools.ffmpeg, ['-hide_banner', '-encoders'], processOptions());
const local = {
  skip:
    (!/\blibx264\b/.test(encoders.stdout) ||
      !/\baac\b/.test(encoders.stdout) ||
      spawnSync(tools.ffprobe, ['-version'], processOptions()).status !== 0) &&
    'Local FFmpeg with libx264 and AAC, and ffprobe required',
};

async function fixture(dir, { fragmented = false } = {}) {
  const file = path.join(dir.path, 'Тест монтажа.mp4');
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
      '-metadata:s:a:0',
      'handler_name=System',
      '-metadata:s:a:1',
      'handler_name=Microphone',
      '-c:a',
      'aac',
      '-c:v',
      'libx264',
      '-g',
      '15',
      '-bf',
      '0',
      '-t',
      '3',
      ...(fragmented
        ? [
            '-video_track_timescale',
            '90000',
            '-movflags',
            '+empty_moov+frag_keyframe+default_base_moof+skip_trailer',
          ]
        : []),
      file,
    ],
    processOptions(),
  );
  return { file, tools, info: await inspectClip({ file, tools }) };
}

async function videoBytes(file) {
  const { stdout } = await run(
    tools.ffmpeg,
    ['-v', 'error', '-nostdin', '-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'h264', 'pipe:1'],
    { ...processOptions(), encoding: 'buffer' },
  );
  return stdout;
}

async function levels(file) {
  const { stdout } = await run(
    tools.ffmpeg,
    [
      '-v',
      'error',
      '-nostdin',
      '-i',
      file,
      '-map',
      '0:a:0',
      '-ac',
      '1',
      '-ar',
      '48000',
      '-f',
      'f32le',
      'pipe:1',
    ],
    { ...processOptions(), encoding: 'buffer' },
  );
  // RMS over a 50 ms window, away from AAC block boundaries at each cut.
  return (time) => {
    let energy = 0;
    for (let i = -1200; i < 1200; ++i)
      energy += stdout.readFloatLE((Math.round(time * 48000) + i) * 4) ** 2;
    return Math.sqrt(energy / 2400);
  };
}

test('a quiet track can reach 0 dBFS before the final AAC encode', local, async () => {
  using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-peak-'));
  const input = await fixture(dir);
  const preview = await preparePlayback({ ...input, memory: true, kind: 'audio-0' });
  try {
    const track = new AudioTrack(input.info);
    const { sourcePeak } = track.waveform(preview.peaks);
    assert.ok(sourcePeak > 0 && sourcePeak < 0.3);
    track.setPeakDb(0, sourcePeak);
    assert.ok(track.volume > maxClipVolume);
    assert.ok(Math.abs(track.gain(1) * sourcePeak - 1) < 1e-8);
    const mix = await exportClip({
      ...input,
      start: 0,
      end: 3,
      tracks: [track.export(), { muted: true }],
    });
    const result = await preparePlayback({
      file: mix.file,
      info: await inspectClip({ file: mix.file, tools }),
      tools,
      memory: true,
      kind: 'audio-0',
    });
    try {
      // AAC is lossy and can introduce small overshoots.
      const peakDb = 20 * Math.log10(Math.max(...result.peaks));
      assert.ok(Math.abs(peakDb) < 1, 'decoded peak ' + peakDb + ' dBFS');
    } finally {
      await result.dispose();
    }
  } finally {
    await preview.dispose();
  }
});

test('editor validates timings, gains, fades and source track count before spawning a process', () => {
  const selection = { info: { duration: 3, tracks: 1, keyframes: [0, 1] }, start: 1, end: 3 };
  for (const track of [
    null,
    'track',
    { volume: '0' },
    { volume: -1 },
    { volume: maxEditorVolume + 0.00001 },
    { volume: NaN },
    { muted: 1 },
    { fadeIn: -1 },
    { start: 2, fadeOut: 1.01 },
    { end: 4 },
    { start: 1, end: 1 },
    { start: -0.5 },
    { end: Infinity },
  ])
    assert.throws(() => planClipExport({ ...selection, tracks: [track] }), /range/);
  for (const args of [
    { lossless: 'yes' },
    { start: 0.1 },
    { tracks: [] },
    { tracks: [{}, {}] },
    { tracks: null },
  ])
    assert.throws(() => planClipExport({ ...selection, ...args }), /range/);
  assert.equal(planClipExport(selection).mode, 'copy');
  assert.equal(planClipExport({ ...selection, tracks: [{ volume: 100 }] }).mode, 'copy');
  assert.equal(planClipExport({ ...selection, start: 0.1, lossless: false }).renderVideo, true);
});

test(
  'audio edits copy the video and apply independent volume, region and fades on the source timeline',
  local,
  async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-edit-'));
    const input = await fixture(dir);
    const original = await readFile(input.file);
    assert.deepEqual(input.info.trackNames, ['System', 'Microphone']);
    const selection = { ...input, start: 0.5, end: 2.8 };
    const clean = await exportClip({ ...selection, tracks: [{}, {}] });
    assert.equal(clean.mode, 'copy');
    assert.deepEqual(
      (await inspectClip({ file: clean.file, tools })).trackNames,
      input.info.trackNames,
    );
    const progress = [];
    const mix = await exportClip({
      ...selection,
      tracks: [
        { start: 0, end: 1.4, volume: 50, fadeIn: 1, fadeOut: 0.4 },
        { start: 1.7, end: 2.5, volume: maxClipVolume },
      ],
      onProgress: (ratio) => progress.push(ratio),
    });
    assert.equal(mix.mode, 'render');
    assert.equal(progress[0], 0);
    assert.ok(progress.some((p) => p > 0 && p < 1));
    assert.equal(progress.at(-1), 1);
    assert.deepEqual(
      progress,
      [...progress].sort((a, b) => a - b),
    );
    assert.deepEqual((await inspectClip({ file: mix.file, tools })).trackNames, ['Mix']);
    assert.deepEqual(await videoBytes(clean.file), await videoBytes(mix.file));
    const rms = await levels(mix.file);
    const source = (await levels(input.file))(1);
    const near = (time, volume) =>
      assert.ok(
        Math.abs(rms(time) / source - volume) < 0.06,
        `${time}s: ${rms(time) / source} vs ${volume}`,
      );
    near(0.1, 0.3);
    near(0.48, 0.49);
    near(0.7, 0.25);
    near(1.05, 0);
    near(1.5, 10 ** (5 / 20));
    near(2.15, 0);
    assert.deepEqual(await readFile(input.file), original);
  },
);

test(
  'exact cuts retain unedited AAC streams, support muted mixes and allow another edit',
  local,
  async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-edit-'));
    const input = await fixture(dir);
    const selection = { ...input, start: 1.3, end: 2.4, lossless: false };
    const precise = await exportClip(selection);
    assert.equal(precise.mode, 'render');
    assert.ok(Math.abs(precise.seconds - 1.1) < 0.04);
    const saved = await inspectClip({ file: precise.file, tools });
    assert.deepEqual(saved.trackNames, input.info.trackNames);
    const edited = await exportClip({ ...selection, tracks: [{ muted: true }, { volume: 0 }] });
    assert.ok((await levels(edited.file))(0.6) < 0.001);
    const info = await inspectClip({ file: edited.file, tools });
    assert.equal(info.tracks, 1);
    const third = await exportClip({
      file: edited.file,
      tools,
      info,
      start: 0,
      end: 0.7,
      tracks: [{ volume: 125 }],
    });
    assert.equal(third.mode, 'render');
    assert.equal((await readdir(dir.path)).length, 4);
  },
);

test(
  'a short cut between frames opens at zero and survives a closed progress view',
  local,
  async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-edit-'));
    const input = await fixture(dir, { fragmented: true });
    const { file } = await exportClip({
      ...input,
      start: 0.13,
      end: 0.23,
      lossless: false,
      onProgress() {
        throw Error('view closed');
      },
    });
    assert.ok((await inspectClip({ file, tools })).duration >= 0.1);
    const { stdout } = await run(
      tools.ffprobe,
      ['-v', 'error', '-show_entries', 'packet=stream_index,pts_time', '-of', 'json', file],
      processOptions(),
    );
    const { packets } = JSON.parse(stdout);
    assert.equal(Number(packets.find((p) => p.stream_index === 0).pts_time), 0);
    assert.ok(packets.every((p) => Number(p.pts_time) >= 0));
  },
);

test('cancellation during export never publishes a partial file', local, async () => {
  using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-edit-'));
  const input = await fixture(dir);
  const controller = new AbortController();
  await assert.rejects(
    exportClip({
      ...input,
      start: 0,
      end: 3,
      tracks: [{ muted: true }, {}],
      signal: controller.signal,
      onProgress: (ratio) => {
        if (ratio > 0) controller.abort();
      },
    }),
    { name: 'AbortError' },
  );
  assert.deepEqual(await readdir(dir.path), [path.basename(input.file)]);
});

test('linked audio stays lossless and a video fade requires a validated render', () => {
  const cut = {
    info: { duration: 5, tracks: 1, keyframes: [0, 1] },
    start: 1,
    end: 4,
    tracks: [{ start: 1, end: 4 }],
  };
  assert.equal(planClipExport(cut).mode, 'copy');
  for (const invalid of [
    { replace: 'false' },
    { fadeOut: NaN },
    { fadeIn: -1 },
    { fadeOut: 4 },
    { fadeIn: 1, lossless: true },
  ])
    assert.throws(() => planClipExport({ ...cut, lossless: false, ...invalid }), /range/);
  const plan = planClipExport({ ...cut, fadeOut: 1, lossless: false });
  assert.equal(plan.renderVideo, true);
  assert.equal(plan.mixAudio, false);
});

test(
  'replacement fades video to black, keeps two unedited audio streams and publishes only after verification',
  local,
  async () => {
    using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-replace-'));
    const input = await fixture(dir);
    const before = await readFile(input.file);
    const cut = {
      ...input,
      start: 0.5,
      end: 2.5,
      fadeIn: 0.5,
      fadeOut: 0.5,
      lossless: false,
      replace: true,
    };
    await assert.rejects(
      exportClip({
        ...cut,
        verifySource: async () => {
          throw Error('source');
        },
      }),
      /source/,
    );
    assert.deepEqual(await readFile(input.file), before);
    const ac = new AbortController();
    await assert.rejects(
      exportClip({ ...cut, signal: ac.signal, verifySource: async () => ac.abort() }),
      { name: 'AbortError' },
    );
    assert.deepEqual(await readFile(input.file), before);
    const saved = await exportClip(cut);
    assert.equal(saved.file, input.file);
    assert.deepEqual(await readdir(dir.path), [path.basename(input.file)]);
    const result = await inspectClip(input);
    assert.equal(result.tracks, 2);
    assert.ok(Math.abs(result.duration - 2) < 0.1);
    const { stdout } = await run(
      tools.ffmpeg,
      [
        '-v',
        'error',
        '-i',
        input.file,
        '-vf',
        'scale=1:1,format=gray',
        '-an',
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      { ...processOptions(), encoding: 'buffer' },
    );
    assert.ok(stdout.length >= 59);
    assert.ok(stdout[0] < 10 && stdout[30] > 50 && stdout.at(-1) < 20);
  },
);

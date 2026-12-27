// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioTrack, Timeline } from '../apps/desktop/clip-editor/timeline.mjs';
import { editorSilenceDb } from '../packages/skills/src/clipping/settings.mjs';

const info = { duration: 5, keyframes: [0, 1, 2, 3, 4] };

test('switching from exact to lossless re-snaps in points but keeps the selected end', () => {
  const cut = new Timeline(info, false);
  cut.set('start', 1.53);
  cut.set('end', 2.67);
  assert.equal(cut.start, 1.53);
  cut.snap = true;
  cut.set('start', cut.start);
  assert.equal(cut.start, 1);
  assert.equal(cut.end, 2.67);
  cut.step('start', 1);
  assert.equal(cut.start, 2);
});

test('per-track trims preserve the source clock and apply gain independently', () => {
  const mic = new AudioTrack(info);
  const system = new AudioTrack(info);
  assert.equal(mic.changed, false);
  mic.set('start', 1.25);
  mic.set('end', 4.5);
  mic.volume = 150;
  mic.fadeIn = 1;
  mic.fadeOut = 2;
  assert.deepEqual(
    [0, 1.25, 1.75, 2.25, 3.5, 4.5].map((time) => mic.gain(time)),
    [0, 0, 0.75, 1.5, 0.75, 0],
  );
  assert.equal(mic.changed, true);
  mic.muted = true;
  assert.equal(mic.gain(2.25), 0);
  assert.equal(system.gain(2.25), 1);
  assert.equal(system.changed, false);
  assert.deepEqual(mic.export(), {
    volume: 150,
    muted: true,
    start: 1.25,
    end: 4.5,
    fadeIn: 1,
    fadeOut: 2,
  });
  mic.reset();
  assert.deepEqual(mic.export(), system.export());
});

test('shortening a track clamps its fades and overlapping fades multiply', () => {
  const track = new AudioTrack(info);
  track.fadeIn = track.fadeOut = 3;
  track.set('end', 2);
  assert.equal(track.fadeIn, 2);
  assert.equal(track.fadeOut, 2);
  assert.equal(track.gain(1), 0.25);
  track.step('start', 1);
  assert.equal(track.start, 0.1);
});

test('track faders target sample peaks independently up to full scale', () => {
  const track = new AudioTrack(info);
  for (const amplitude of [0.002, 0.02, 10 ** (-13.7 / 20), 0.5, 1, 1.05]) {
    const peaks = [0, amplitude / 2, amplitude];
    track.reset();
    assert.equal(track.waveform(peaks).sourcePeak, amplitude);
    assert.equal(track.changed, false);
    track.setPeakDb(0, amplitude);
    assert.equal(track.waveform(peaks).db, 0);
    assert.ok(Math.abs(track.gain(1) * amplitude - 1) < 1e-10);
    assert.ok(Math.abs(track.waveform(peaks).bars[0].height - 0.5) < 1e-10);
    track.setPeakDb(-8.7, amplitude);
    assert.equal(track.waveform(peaks).db, -8.7);
    track.muted = true;
    assert.equal(track.waveform(peaks).peak, 0);
    track.muted = false;
    track.setPeakDb(editorSilenceDb, amplitude);
    assert.equal(track.gain(1), 0);
    track.setPeakDb(5, amplitude);
    assert.ok(track.waveform(peaks).peak <= 1 + Number.EPSILON);
  }
  track.reset();
  track.setPeakDb(0, 0);
  assert.equal(track.changed, false);
  assert.equal(track.waveform([0]).peak, 0);
});

test('waveforms reflect audio and video trims, overlapping ramps and reset on the source clock', () => {
  const track = new AudioTrack(info);
  const peaks = [1, 1, 1, 1, 1];
  track.set('start', 1);
  track.follow({ start: 0, end: 4 });
  track.setFade('fadeIn', 2);
  track.setFade('fadeOut', 2);
  assert.deepEqual(track.waveform(peaks).bars, [
    { time: 1.5, height: 0.25 },
    { time: 2.5, height: 0.5625 },
    { time: 3.5, height: 0.25 },
  ]);
  track.reset();
  assert.equal(track.waveform(peaks).bars.length, 5);
  track.follow({ start: 2, end: 2.25 });
  assert.deepEqual(track.waveform(peaks).bars, [{ time: 2.125, height: 1 }]);
});

test('audio follows video edges, preserves independent cuts and can rejoin the video', () => {
  const video = new Timeline(info);
  const audio = new AudioTrack(info);
  video.set('start', 1.8);
  video.set('end', 4);
  audio.follow(video);
  assert.deepEqual([audio.start, audio.end, audio.changed], [1, 4, false]);
  audio.set('start', 2);
  audio.set('end', 3);
  assert.deepEqual([video.start, video.end], [1, 4]);
  video.set('start', 3);
  audio.follow(video);
  assert.equal(audio.export().muted, true);
  video.set('start', 0);
  audio.follow(video);
  assert.deepEqual([audio.start, audio.end], [2, 3]);
  audio.set('end', 5);
  assert.equal(audio.end, 4);
  video.set('end', 5);
  audio.follow(video);
  assert.deepEqual([audio.start, audio.end], [2, 5]);
});

test('video fades follow the selection and reset with the cut', () => {
  const video = new Timeline(info);
  video.setFade('fadeIn', 2);
  video.setFade('fadeOut', 1);
  assert.equal(video.changed, true);
  assert.deepEqual(
    [0, 1, 2, 4, 4.5, 5].map((t) => video.envelope(t)),
    [0, 0.5, 1, 1, 0.5, 0],
  );
  video.set('start', 4);
  assert.equal(video.fadeIn, 1);
  video.reset();
  assert.equal(video.fading, false);
});

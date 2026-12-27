// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioTrack, Timeline } from '../apps/desktop/clip-editor/timeline.mjs';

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

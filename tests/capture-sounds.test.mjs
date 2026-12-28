// SPDX-License-Identifier: GPL-3.0-only
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CaptureSounds,
  captureLevels,
  readCaptureSounds,
  saveCaptureSounds,
} from '../apps/desktop/renderer/capture-sounds.mjs';

function fixture(t) {
  let saved = null;
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => saved,
      setItem: (_, value) => {
        saved = value;
      },
    },
  });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
  });
  const played = [],
    opened = [],
    reads = [];
  const context = {
    sampleRate: 24000,
    state: 'running',
    destination: {},
    createBuffer: () => ({ fallback: true, copyToChannel() {} }),
    decodeAudioData: async (bytes) => new Uint8Array(bytes)[0],
    createGain: () => ({
      gain: {},
      connect(target) {
        assert.equal(target, context.destination);
      },
      disconnect() {
        this.stopped = true;
      },
    }),
    createBufferSource: () => ({
      connect(gain) {
        this.output = gain;
      },
      disconnect() {},
      start() {
        played.push(this);
      },
    }),
  };
  const api = {
    screenshotSound: async () => {
      reads.push('screenshot');
      return [1];
    },
    videoClipSound: async () => {
      reads.push('video');
      return [2];
    },
  };
  const create = () =>
    new CaptureSounds(api, async () => {
      opened.push(context);
      return context;
    });
  return { create, played, opened, reads, api };
}

test('capture sounds keep separate levels across reloads, previews and discard', async (t) => {
  const { create, played, opened, reads } = fixture(t);
  assert.deepEqual(captureLevels(readCaptureSounds()), { video: 100, screenshot: 100 });
  saveCaptureSounds({
    video: { enabled: false, volume: 39 },
    screenshot: { enabled: true, volume: 74 },
  });
  const sounds = create();
  await sounds.play('video');
  assert.equal(opened.length, 0);
  await sounds.play('screenshot');
  assert.equal(played[0].buffer, 1);
  assert.equal(played[0].output.gain.value, 0.74);
  const next = readCaptureSounds();
  next.video.enabled = true;
  next.screenshot.volume = 0;
  sounds.setPreview(captureLevels(next));
  assert.equal(played[0].output.stopped, true);
  await sounds.play('screenshot');
  await sounds.play('video');
  assert.equal(played[1].buffer, 2);
  assert.equal(played[1].output.gain.value, 0.39);
  sounds.setPreview(null);
  await sounds.play('video');
  assert.equal(played.length, 2);
  assert.deepEqual(reads, ['screenshot', 'video']);
  saveCaptureSounds(next);
  const reloaded = create();
  assert.deepEqual(reloaded.levels, { video: 39, screenshot: 0 });
});

test('muting while a sample loads cancels it, and fallback playback respects the same level', async (t) => {
  const { create, api, played } = fixture(t);
  const pending = Promise.withResolvers();
  api.videoClipSound = () => pending.promise;
  api.screenshotSound = async () => null;
  const sounds = create();
  const loading = sounds.play('video');
  await Promise.resolve();
  sounds.setPreview({ video: 0, screenshot: 25 });
  pending.resolve([2]);
  await loading;
  assert.equal(played.length, 0);
  await sounds.play('screenshot');
  assert.equal(played[0].buffer.fallback, true);
  assert.equal(played[0].output.gain.value, 0.25);
  sounds.setPreview({ video: 80, screenshot: 11 });
  assert.equal(played[0].output.gain.value, 0.11);
  played[0].onended();
  assert.equal(sounds.playing.size, 0);
});

// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import {
  CameraPreview,
  cameraBackgroundDraftFor,
  cameraBackgroundPng,
} from '../apps/desktop/renderer/call-camera-preview.mjs';

test('camera edits distinguish image selection, a solid color and restored revision zero', () => {
  const color = '#123456';
  const picture = { color, image: Uint8Array.of(42) };
  assert.equal(cameraBackgroundDraftFor({ color, imageRevision: null }, picture), picture);
  assert.deepEqual(cameraBackgroundDraftFor({ color, imageRevision: 0 }, { color }), { color });
  assert.equal(cameraBackgroundDraftFor({ color }, { color }), undefined);
  assert.equal(cameraBackgroundDraftFor({ color, imageRevision: 0 }, picture), picture);
});

test('reject unsupported or oversized call camera files before decoding', async () => {
  for (const file of [
    { type: 'text/plain', size: 12 },
    { type: 'image/png', size: 13 * 1024 ** 2 },
  ]) {
    await assert.rejects(cameraBackgroundPng(file), /PNG or JPEG/);
  }
});

test('late camera images never replace the local draft or repaint hidden settings', async (t) => {
  const original = globalThis.createImageBitmap;
  const closed = [],
    pictures = [],
    requests = [],
    visibility = [];
  globalThis.createImageBitmap = async (blob) => {
    const id = (await blob.bytes())[0];
    return { id, close: () => closed.push(id) };
  };
  t.after(() => {
    if (original) globalThis.createImageBitmap = original;
    else delete globalThis.createImageBitmap;
  });
  const canvas = {
    getContext: () => ({
      drawImage: (img) => pictures.push(img.id),
      fillRect: () => pictures.push('color'),
      clearRect: () => pictures.push('clear'),
    }),
  };
  const saved = Promise.withResolvers();
  const api = {
    async setCameraPreview(value) {
      visibility.push(value);
      return value;
    },
    async callCameraBackgroundImage(revision) {
      requests.push(revision);
      return saved.promise;
    },
  };
  const preview = new CameraPreview(canvas, api);
  preview.update(true, { imageRevision: 0 });
  await preview.frame(Uint8Array.of(1));
  assert.deepEqual(requests, [0]);
  const draft = { color: '#117733', image: Uint8Array.of(2) };
  preview.update(true, draft);
  saved.resolve(Uint8Array.of(3));
  await setImmediate();
  assert.deepEqual(pictures.slice(-3), ['color', 2, 1]);
  assert.deepEqual(closed, [3]);
  await preview.frame(Uint8Array.of(4));
  assert.deepEqual(pictures.slice(-3), ['color', 2, 4]);
  const late = preview.frame(Uint8Array.of(5));
  preview.update(false);
  await late;
  await preview.frame(Uint8Array.of(6));
  assert.equal(pictures.at(-1), 'clear');
  assert.deepEqual(closed.sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual(requests, [0]);
  assert.deepEqual(visibility, [true, false]);
  assert.equal(preview.source, null);
});

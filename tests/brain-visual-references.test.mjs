// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { mkdtempDisposableSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { BrainKnowledge } from '../apps/desktop/brain-knowledge.mjs';
import { screenObserverModel } from '../apps/desktop/screen-observer-model.mjs';

const colors = [
  [248, 180, 15],
  [25, 82, 231],
  [221, 42, 116],
  [26, 210, 135],
];

function subject(x, y, variant) {
  const quadrant = Number(x >= 0.5) + Number(y >= 0.5) * 2;
  return colors[(quadrant + variant) % colors.length];
}

function example(variant) {
  const rgba = Buffer.alloc(12 ** 2 * 4);
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 12; x++) {
      const offset = (y * 12 + x) * 4;
      rgba.set([...subject((x + 0.5) / 12, (y + 0.5) / 12, variant), 255], offset);
    }
  }
  return { ratio: 1, pixels: rgba.toString('base64') };
}

function screenBitmap(variant) {
  const width = 294;
  const height = 166;
  const bitmap = Buffer.alloc(width * height * 4, 38);
  const side = 48;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const offset = ((y + 38) * width + x + 169) * 4;
      const [r, g, b] = subject(x / side, y / side, variant);
      bitmap.set([b, g, r, 255], offset);
    }
  }
  return {
    isEmpty: () => false,
    getSize: () => ({ width, height }),
    resize: () => ({ toBitmap: () => bitmap }),
  };
}

test('screen observations gain names from saved examples only on a matching frame', async () => {
  using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-brain-images-'));
  const state = path.join(dir.path, 'profile');
  mkdirSync(state);
  const brain = new BrainKnowledge({
    data: dir.path,
    state,
    decodeImage: (png) => screenBitmap(png[0]),
  });
  let prompt;
  const infer = screenObserverModel({
    url: 'http://127.0.0.1:8123',
    visualReferences: (png) => brain.visualContext(png),
    fetchImpl: async (url, request) => {
      prompt = JSON.parse(request.body);
      return Response.json({ done: true, message: { content: '{"summary":"four colors"}' } });
    },
  });
  try {
    const png = Buffer.from([1]);
    await infer({ png, question: 'What is this?' });
    assert.doesNotMatch(prompt.messages[1].content, /Local Brain/u);
    brain.visual.save({
      name: 'Sable-17',
      description: 'A navigation badge.',
      frames: [example(0)],
    });
    const [{ id }] = brain.snapshot().visualReferences;
    assert.match(await brain.visualContext(Buffer.from([0])), /Sable-17/u);
    assert.equal(await brain.visualContext(png), '');
    brain.visual.save({
      id,
      name: 'Sable-17',
      description: 'A navigation badge.',
      frames: [example(1)],
    });
    for (const question of ['What is this?', undefined]) {
      await infer({ png, question });
      assert.match(prompt.messages[1].content, /Sable-17.*navigation badge/u);
      assert.deepEqual(prompt.messages[1].images, [png.toString('base64')]);
      assert.doesNotMatch(prompt.messages[0].content, /Sable-17/u);
    }
    assert.equal(await brain.visualContext(Buffer.from([2])), '');
    assert.equal(await brain.visualContext(png, { remote: true }), '');
    brain.configure({ enabled: true, shareWithApi: true });
    assert.match(await brain.visualContext(png, { remote: true }), /Sable-17/u);
    brain.visual.save({
      name: 'Another badge',
      description: 'A different name.',
      frames: [example(1)],
    });
    assert.equal(await brain.visualContext(png), '');
    const restored = new BrainKnowledge({
      data: dir.path,
      state,
      decodeImage: () => screenBitmap(1),
    });
    try {
      assert.equal(restored.snapshot().visualReferences[0].frames, 2);
      restored.visual.remove(restored.snapshot().visualReferences[1].id);
      assert.match(await restored.visualContext(png), /Sable-17/u);
      restored.configure({ enabled: false, shareWithApi: true });
      assert.equal(await restored.visualContext(png), '');
    } finally {
      restored.close();
    }
  } finally {
    brain.close();
  }
});

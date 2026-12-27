// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { computerVision } from '../apps/desktop/computer-vision.mjs';

const target = { label: 'Save', x: 16, y: 8, role: 'button' };
const frame = {
  png: Buffer.from('fixture'),
  width: 64,
  height: 32,
  goal: 'Press Save',
  live: true,
};
const scene = { summary: 'Save is visible', targets: [target] };

function inspect(metadata, message = {}, button = false) {
  const infer = computerVision({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    local: true,
    fetchImpl: async () =>
      Response.json({
        done: true,
        ...metadata,
        message: { content: JSON.stringify(button ? target : scene), ...message },
      }),
  });
  return infer({
    ...frame,
    ...(button && {
      locateButton: 'Save',
      readText: async () => [[{ text: 'Save', x: 4, y: 2, width: 24, height: 12 }]],
    }),
  });
}

test('screen interpretation accepts complete tool-free replies, including legacy local responses', async () => {
  assert.deepEqual(await inspect({}), scene);
  assert.deepEqual(
    await inspect({ done_reason: 'stop' }, { tool_calls: [], function_call: null }),
    scene,
  );
  assert.deepEqual((await inspect({ finish_reason: 'stop' }, {}, true)).targets, [target]);
});

test('a spoken field keeps its interior point instead of moving onto the adjacent OCR label', async () => {
  for (const local of [false, true]) {
    const field = { ...target, label: 'Subject', role: 'field' };
    let response = { summary: '', targets: [field] };
    const infer = computerVision({
      url: 'http://127.0.0.1:8805',
      local,
      model: 'test',
      fetchImpl: async () =>
        Response.json({ done: true, message: { content: JSON.stringify(response) } }),
    });
    const lookup = (options) =>
      infer({
        ...frame,
        locateControl: { label: 'Subject', ...options },
        readText: async () => [[{ text: 'Subject', x: 4, y: 4, width: 8, height: 8 }]],
      });
    assert.deepEqual((await lookup({ field: true })).targets, [field]);
    assert.deepEqual((await lookup({ buttonOnly: true })).targets, []);
    response = { summary: '', targets: [{ ...field, role: 'button' }] };
    assert.deepEqual((await lookup({ field: true })).targets, []);
  }
});

test('a direct named button can use an exact screenshot match without OCR, never a conflicting one', async () => {
  const infer = computerVision({
    url: 'http://127.0.0.1:8805',
    local: true,
    model: 'test',
    fetchImpl: async () =>
      Response.json({ done: true, message: { content: JSON.stringify(scene) } }),
  });
  const lookup = (label, lines) =>
    infer({
      ...frame,
      locateControl: { label, buttonOnly: true },
      readText: async () => lines,
    });
  assert.deepEqual((await lookup('Save', [])).targets, [target]);
  assert.deepEqual((await lookup('Preview', [])).targets, []);
  const other = [{ text: 'Start', x: 4, y: 2, width: 24, height: 12 }];
  assert.deepEqual((await lookup('Save', [other])).targets, []);
});

test('a visual ordinal uses only a complete, validated peer set on local and remote models', async () => {
  for (const local of [false, true]) {
    let response = {
      summary: '',
      completeGroup: true,
      targets: [target, { ...target, label: 'Edit', x: 40 }],
    };
    const infer = computerVision({
      url: 'http://127.0.0.1:8805',
      local,
      model: 'test',
      fetchImpl: async (_, { body }) => {
        const request = JSON.parse(body);
        assert.ok(request.format.required.includes('completeGroup'));
        assert.match(request.messages[1].content, /second option/);
        return Response.json({ done: true, message: { content: JSON.stringify(response) } });
      },
    });
    const lookup = () =>
      infer({
        ...frame,
        locateControl: { label: 'second option', position: { index: 2, subject: 'option' } },
      });
    assert.equal((await lookup()).visualPeerCount, 2);
    response.completeGroup = false;
    assert.deepEqual((await lookup()).targets, []);
    response.completeGroup = true;
    response.targets[1].x = -1;
    assert.deepEqual((await lookup()).targets, []);
  }
});

test('parseable targets cannot override an unsuccessful completion or a tool request', async () => {
  for (const metadata of [
    { done: false },
    { done_reason: 'length' },
    { done_reason: 'content_filter' },
    { done_reason: 'error' },
    { done_reason: null },
    { finish_reason: 'function_call' },
    { done_reason: 'stop', finish_reason: 'tool_calls' },
    { error: 'failed' },
  ]) {
    await assert.rejects(inspect(metadata), /Incomplete computer screen analysis/);
  }
  for (const message of [
    { function_call: { name: 'click' } },
    { tool_calls: [{}] },
    { tool_calls: {} },
  ]) {
    await assert.rejects(
      inspect({ done_reason: 'stop' }, message, true),
      /Incomplete computer screen analysis/,
    );
  }
});

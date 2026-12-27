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
  const elsewhere = [{ text: 'Start', x: 36, y: 22, width: 23, height: 8 }];
  assert.deepEqual((await lookup('Save', [elsewhere])).targets, [target]);
  assert.deepEqual((await lookup('Save', [[{ ...elsewhere[0], text: 'Save' }]])).targets, []);
});

test('a visual icon without a caption can be verified by function, but never by a guessed substring', async () => {
  const icon = { label: 'Search', role: 'button', x: 807, y: 26 };
  const infer = computerVision({
    url: 'http://127.0.0.1:8805',
    local: true,
    model: 'test',
    fetchImpl: async () =>
      Response.json({
        done: true,
        message: { content: JSON.stringify({ targets: [icon] }) },
      }),
  });
  const request = {
    ...frame,
    width: 850,
    height: 520,
    locateControl: { label: 'Search download history' },
    readText: async () => [[{ text: 'Download history', x: 20, y: 20, width: 160, height: 20 }]],
  };
  assert.deepEqual((await infer(request)).targets, []);
  assert.deepEqual((await infer({ ...request, selectCaption: async () => 0 })).targets, []);
  const match = await infer({
    ...request,
    selectCaption: async ({ subject, items, translation }) => {
      assert.equal(subject, request.locateControl.label);
      assert.equal(translation, false);
      assert.deepEqual(
        items.map((i) => i.labels),
        [['Search']],
      );
      return 1;
    },
  });
  assert.deepEqual(match.targets, [icon]);
  assert.equal(match.uniqueMatch, true);
});

test('a translated local label needs agreement at the predicted position, never a new model point', async () => {
  const echoed = { label: 'Общее', role: 'button', x: 68, y: 165 };
  const infer = computerVision({
    url: 'http://127.0.0.1:8805',
    local: true,
    model: 'test',
    fetchImpl: async () =>
      Response.json({
        done: true,
        message: { content: JSON.stringify({ targets: [echoed] }) },
      }),
  });
  const general = [{ text: 'General', x: 20, y: 152, width: 44, height: 12 }];
  const other = [{ ...general[0], text: 'Characters', y: 184 }];
  let choice = 1;
  const controller = new AbortController();
  const lookup = (lines) =>
    infer({
      ...frame,
      width: 680,
      height: 660,
      signal: controller.signal,
      locateControl: { label: echoed.label },
      readText: async () => lines,
      selectCaption: async ({ translation, subject, items }) => {
        assert.equal(translation, true);
        assert.equal(subject, echoed.label);
        assert.equal(items[0].labels[0], 'General');
        if (choice === 'cancel') controller.abort();
        return choice;
      },
    });
  for (const y of [165, 132]) {
    echoed.y = y;
    assert.deepEqual((await lookup([general, other])).targets, [
      { ...echoed, label: 'General', x: 42, y: 158 },
    ]);
  }
  assert.deepEqual((await lookup([general, [{ ...general[0], y: 250 }]])).targets, []);
  for (choice of [0, 3, { x: 12, y: 4 }])
    assert.deepEqual((await lookup([general, other])).targets, []);
  choice = 'cancel';
  await assert.rejects(lookup([general, other]), { name: 'AbortError' });
});

test('only an unambiguous single-target lookup can bypass text-only selection', async () => {
  const field = { ...target, role: 'field', label: 'Filtrer les résultats' };
  const lookup = { ...frame, locateControl: { label: 'search box' } };
  let answer = { targets: [field] };
  const infer = computerVision({
    url: 'http://127.0.0.1:8805',
    model: 'test',
    fetchImpl: async (_, { body }) => {
      const request = JSON.parse(body);
      if (!request.format.required.includes('summary')) {
        assert.deepEqual(request.format.required, ['targets']);
        assert.equal(request.format.properties.targets.maxItems, 1);
        assert.match(request.messages[0].content, /exactly one/);
      }
      return Response.json({ done: true, message: { content: JSON.stringify(answer) } });
    },
  });
  assert.equal((await infer(lookup)).uniqueMatch, true);
  answer.summary = '';
  assert.equal((await infer(frame)).uniqueMatch, undefined);
  answer.targets.push({ ...field, x: 41 });
  assert.deepEqual((await infer(lookup)).targets, []);
  answer = { summary: '', uniqueMatch: false, targets: [field] };
  assert.deepEqual((await infer(lookup)).targets, []);
});

test('transient visual transport failures get one bounded read-only retry; denials do not', async () => {
  for (const [status, count] of [
    [502, 2],
    [503, 2],
    [504, 2],
    [403, 1],
    [429, 1],
  ]) {
    let attempts = 0;
    const trace = [];
    const infer = computerVision({
      url: 'http://127.0.0.1:8805',
      model: 'test',
      fetchImpl: async () => {
        attempts++;
        return new Response('private response', {
          status,
          headers: { 'x-capri-api-stage': 'upstream' },
        });
      },
    });
    await assert.rejects(
      infer({ ...frame, locateControl: { label: 'Photo' }, trace: (stage) => trace.push(stage) }),
      { httpStatus: status },
    );
    assert.equal(attempts, count);
    assert.deepEqual(
      trace,
      count === 2 ? ['api_upstream', 'visionRetry', 'api_upstream'] : ['api_upstream'],
    );
  }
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
        assert.match(request.messages[1].content, /Label hint.*Option/);
        return Response.json({ done: true, message: { content: JSON.stringify(response) } });
      },
    });
    const lookup = () =>
      infer({
        ...frame,
        locateControl: {
          label: 'Option',
          description: 'second option',
          position: { index: 2, subject: 'option' },
        },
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

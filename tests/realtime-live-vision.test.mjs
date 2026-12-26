// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { captionPoint, liveVision } from '../apps/desktop/realtime/live-vision.mjs';
import { computerVision } from '../apps/desktop/computer-vision.mjs';
import { textPage } from '../apps/desktop/realtime/reading.mjs';
import { appQueries } from '../apps/desktop/realtime/model-actions.mjs';

const frame = () => ({
  png: Buffer.from([1, 2]),
  windowKey: ['10', '20', '30'],
  width: 680,
  height: 660,
  goal: 'Pause',
  signal: new AbortController().signal,
});
test('reuse a visual description only in one task on identical pixels, goal and foreground identity', async () => {
  const stages = [];
  let calls = 0;
  const describe = liveVision(
    async (input) => {
      assert.equal(input.live, true);
      return { summary: 'view ' + ++calls, targets: [] };
    },
    (code) => stages.push(code),
  );
  const f = frame();
  (await describe(f)).targets.push({ label: 'polluted' });
  assert.deepEqual((await describe(frame())).targets, []);
  assert.equal(calls, 1);
  assert.deepEqual(stages, ['visionStart', 'visionReady', 'visionUnchanged']);
  f.windowKey[2] = '31';
  await describe(f);
  f.goal = 'Play';
  await describe(f);
  f.png[0] = 4;
  await describe(f);
  await describe(frame());
  assert.equal(calls, 5);
  await assert.rejects(describe({ ...frame(), signal: AbortSignal.abort() }), {
    name: 'AbortError',
  });
});
test('failed or cancelled inference cannot populate a reusable result', async () => {
  let calls = 0;
  const abort = new AbortController();
  const describe = liveVision(async () => {
    calls++;
    if (calls === 1) throw Error('offline');
    if (calls === 2) abort.abort();
    return { summary: 'ready', targets: [] };
  });
  await assert.rejects(describe(frame()), /offline/);
  await assert.rejects(describe({ ...frame(), signal: abort.signal }), { name: 'AbortError' });
  await describe(frame());
  assert.equal(calls, 3);
});
const line = (text, x = 100, y = 100) => [{ text, x, y, width: 60, height: 16 }];
test('OCR requires one full visible caption, matching bounds and no competing line', () => {
  const locate = (rows) => captionPoint(rows, 'Pause', 680, 660);
  assert.deepEqual(locate([line('Pause'), line('PAUSE', 101)]), { x: 131, y: 108 });
  assert.equal(locate([line('Pause'), line('Pause', 250)]), null);
  assert.equal(locate([line('Pause here')]), null);
  assert.equal(locate([line('Pause (other account)')]), null);
  assert.equal(locate([line('Pause', 650)]), null);
  assert.deepEqual(locate([line('Pause (Ctrl+P)')]), { x: 130, y: 108 });
});
test('a visual button needs model and OCR agreement before use, no guessed point or alternate button', async () => {
  let label = 'Stop',
    rows = [line('Stop (Esc)')],
    x = 230;
  const infer = computerVision({
    url: 'http://127.0.0.1:1234',
    local: true,
    model: 'qwen3.5:4b',
    fetchImpl: async (_url, { body }) => {
      const input = JSON.parse(body);
      assert.equal(input.options.num_predict, 96);
      assert.equal(input.think, false);
      return Response.json({
        done: true,
        message: { content: JSON.stringify({ label, x, y: 170 }) },
      });
    },
  });
  const run = async () =>
    (
      await infer({
        ...frame(),
        live: true,
        goal: 'Stop',
        locateButton: 'Stop',
        readText: async () => rows,
      })
    ).targets;
  assert.deepEqual(await run(), [{ label: 'Stop', role: 'button', x: 130, y: 108 }]);
  label = 'Send';
  rows = [line('Send')];
  assert.deepEqual(await run(), []);
  label = 'Stop';
  assert.deepEqual(await run(), []);
  rows = [line('Stop'), line('Stop', 300)];
  assert.deepEqual(await run(), []);
  rows = [line('Stop')];
  x = 900;
  assert.deepEqual(await run(), []);
});
test('text-first reading stays on document text and preserves visual or mixed requests', () => {
  const view = {
    controls: [{ webContent: true, role: 'Text', label: 'This is an entire visible paragraph.' }],
  };
  assert.ok(textPage(view, 'Summarize this document'));
  assert.ok(textPage(view, 'Прочитай текст страницы'));
  assert.ok(!textPage(view, 'Describe the picture on this page'));
  assert.ok(!textPage(view, 'Что на экране?'));
  assert.ok(!textPage({ ...view, truncated: true }, 'Read the page'));
  assert.ok(!textPage({ ...view, sensitive: true }, 'Read the page'));
});
test('catalog name fallback rejoins speech fragments only across one available full name', () => {
  const catalog = (...names) => ({
    availableApps: () => names.map((name) => ({ name, launch: true })),
  });
  assert.deepEqual(appQueries('Photo Editor', catalog('PhotoEditor')), [
    'Photo Editor',
    'PhotoEditor',
  ]);
  assert.deepEqual(appQueries('Photo Editor', catalog('PhotoEditor', 'P hotoEditor')), [
    'Photo Editor',
  ]);
  assert.deepEqual(appQueries('Photo Editor', catalog('PhotoEditor Pro')), ['Photo Editor']);
});

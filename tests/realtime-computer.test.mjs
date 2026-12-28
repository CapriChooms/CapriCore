// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { instantCommand, sessionCommand } from '../apps/desktop/realtime/commands.mjs';
import { RealtimeComputer } from '../apps/desktop/realtime/session.mjs';
import { WindowObserver, changedTiles } from '../apps/desktop/realtime/observer.mjs';
import { realtimeAdvisor } from '../apps/desktop/realtime/advisor.mjs';
import { sameWindow, InstantControl } from '../apps/desktop/realtime/instant.mjs';
import { verifiedPattern } from '../apps/desktop/realtime/targets.mjs';
import { WindowsReader } from '../apps/desktop/realtime/windows-reader.mjs';
import { computerSkill } from '../packages/skills/src/computer.mjs';

const bounds = { x: 0, y: 0, width: 960, height: 540 };
const button = { ...bounds, id: '1', label: 'Save', role: 'Button', actions: ['invoke'] };
const sample = () => ({
  ...bounds,
  windowId: '1234',
  processId: '56',
  startedAtTicks: '3456',
  executable: 'chrome.exe',
  foreground: true,
  underPointer: true,
  pointerX: 5,
  pointerY: 9,
  stamp: 'a'.repeat(64),
  untrustedTitle: 'Test',
  controls: [{ ...button }],
  at: Date.now(),
  observationId: 'one',
});
const pixels = () => ({ bounds, width: 120, height: 80, bgra: Buffer.alloc(120 * 80 * 4) });
const signal = () => new AbortController().signal;

test('a button becoming disabled confirms just that press on the same visible surface', () => {
  const view = { ...sample(), documentId: '4.9', documentKey: 'b'.repeat(64) };
  const result = { ok: true, undisturbed: true, windowId: view.windowId };
  const after = { ...view, controls: [], disabledButtonId: button.id };
  const verified = (change = {}, native = {}) =>
    verifiedPattern(
      { operation: 'invoke' },
      button,
      { ...after, ...change },
      { ...result, ...native },
      view,
    );
  assert.equal(verified(), true);
  for (const change of [
    { disabledButtonId: undefined },
    { disabledButtonId: '2' },
    { controls: [button] },
    { processId: '19' },
    { startedAtTicks: '6' },
    { foreground: false },
    { loading: true },
    { sensitive: true },
    { stamp: 'c'.repeat(64) },
    { documentId: '4.10' },
    { documentKey: 'd'.repeat(64) },
  ])
    assert.equal(verified(change), false, JSON.stringify(change));
  assert.equal(verified({}, { ok: false }), false);
  assert.equal(verified({}, { undisturbed: false }), false);
});

test('the Windows read-only button check accepts only runtime IDs in a full snapshot', async () => {
  const read = WindowsReader.prototype.read.bind({ request: (message) => message });
  assert.equal(await read('snapshot', '42.-7.9'), 'button:42.-7.9');
  assert.equal(await read('metadata', '42.-7.9'), 'metadata');
  assert.equal(await read('snapshot'), 'snapshot');
  for (const id of ['', 'bad', '1\nsnapshot', '1.'.repeat(33) + '1', '9'.repeat(181), null]) {
    await assert.rejects(read('snapshot', id), { code: 'COMPUTER_TARGET_STALE' });
  }
});

test('native observations do not pay for a preview or a redundant metadata read', async (t) => {
  const reads = [];
  const frames = [];
  const view = sample();
  const ob = new WindowObserver({
    binding: view,
    signal: signal(),
    preview: () => false,
    reader: {
      read: async (detail) => {
        reads.push(detail);
        return structuredClone(view);
      },
      close() {},
    },
    capture: async (_v, _s, options) => {
      frames.push(options?.format);
      return { png: Buffer.from('detail') };
    },
  });
  t.after(() => ob.close());
  await ob.read();
  const basis = await ob.read({ force: true });
  assert.deepEqual(frames, []);
  assert.deepEqual(reads, ['snapshot', 'snapshot']);
  const detailed = await ob.forQuestion(signal(), true, basis);
  assert.equal(detailed.frame.png.toString(), 'detail');
  assert.deepEqual(frames, ['png']);
  assert.deepEqual(reads, ['snapshot', 'snapshot', 'snapshot']);
  assert.equal(ob.current.frame, null);
});

test('replacing a command detaches a stalled read and discards its late result', async (t) => {
  const cancel = new AbortController();
  const pending = Promise.withResolvers();
  let published = 0;
  const ob = new WindowObserver({
    binding: sample(),
    signal: signal(),
    turnSignal: () => cancel.signal,
    reader: { read: () => pending.promise, close() {} },
    onChange: () => published++,
  });
  t.after(() => ob.close());
  const read = ob.read();
  cancel.abort();
  setImmediate(() => pending.resolve(sample()));
  await assert.rejects(read, { name: 'AbortError' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(published, 0);
  assert.equal(ob.current, undefined);
});

test('targeted proof never replaces the full tree or becomes a concurrent poll', async () => {
  const field = { ...button, probe: true };
  const view = { ...sample(), controls: [field, { ...button, id: '2' }] };
  let resolve;
  const ob = new WindowObserver({
    binding: view,
    signal: signal(),
    reader: {
      read: async () => structuredClone(view),
      target: () =>
        new Promise((done) => {
          resolve = done;
        }),
      close() {},
    },
  });
  try {
    const full = await ob.read();
    const proof = ob.readTarget(field);
    const poll = ob.read({ poll: true });
    const partial = { ...view, targeted: true, controls: [field] };
    resolve(partial);
    assert.equal((await proof).controls.length, 1);
    assert.equal((await poll).controls.length, 2);
    assert.equal(ob.current.controls.length, 2);
    assert.equal(ob.current.revision, full.revision);
    for (const change of [
      { sensitive: true },
      { startedAtTicks: '567' },
      { controls: [] },
      { foreground: false },
      { stamp: 'b'.repeat(64) },
      { controls: [{ ...field, id: '3' }] },
    ]) {
      const stale = ob.readTarget(field);
      resolve({ ...partial, ...change });
      await assert.rejects(stale, { code: 'COMPUTER_TARGET_STALE' });
    }
    assert.equal(ob.counts.targeted, 1);
  } finally {
    ob.close();
  }
});

test('instant commands require a complete utterance and explicit repeat context', () => {
  for (const [command, kind] of [
    ['Прокрути вниз', 'scroll'],
    ['Next tab', 'nextTab'],
    ['Открой поиск', 'find'],
    ['обнови страницу', 'reload'],
    ['Вернись назад', 'back'],
    ['новая вкладка', 'newTab'],
    ['Siguiente pestaña', 'nextTab'],
    ['Onglet suivant', 'nextTab'],
    ['向下滚动', 'scroll'],
    ['Nächster Tab', 'nextTab'],
  ])
    assert.equal(instantCommand(command)?.kind, kind, command);
  for (const text of [
    'Do not scroll down',
    'не прокрути вниз',
    'Next tab?',
    'новая вкладка и открой поиск',
    'Ещё немного',
    'Scroll down\nSend',
  ])
    assert.equal(instantCommand(text), null, text);
  assert.equal(instantCommand('Ещё немного', { recent: true }).amount, 1);
  assert.equal(sessionCommand('Запиши окно на три секунды').seconds, 3);
  assert.equal(sessionCommand('Record the window for 31 seconds').kind, 'duration');
  assert.equal(sessionCommand('Stop scrolling').kind, 'haltScroll');
  assert.equal(sessionCommand('стоп').kind, 'stop');
});
test('only Settings may use opaque session tickets', () => {
  const api = computerSkill.manifest.commands.realtime;
  assert.deepEqual(api.sources, ['settings']);
  const start = {
    op: 'start',
    mode: 'live',
    windowId: 'abc12345-0000-0000-0000-000000000000',
    voice: false,
    useModel: false,
  };
  assert.ok(api.input(start));
  for (const extra of [
    { windowId: '123' },
    { mode: 'other' },
    { processId: 12 },
    { action: 'click' },
    { voice: 1 },
  ])
    assert.equal(api.input({ ...start, ...extra }), false);
});
test('repeat cannot cross process restarts or time out into an unrelated wheel event', async () => {
  const before = sample();
  before.controls = [{ ...button, scroll: 40, actions: ['scroll'] }];
  const after = { ...before, controls: [{ ...before.controls[0], scroll: 60 }] };
  let calls = 0,
    time = 0;
  const instant = new InstantControl({
    now: () => time,
    wait: async () => {},
    control: {
      execute: async () => {
        calls++;
        return { ok: true };
      },
    },
  });
  const options = { signal: signal(), view: before, read: async () => after };
  assert.equal((await instant.run(instant.parse('Scroll down'), options)).verified, true);
  assert.equal(instant.parse('A little more').kind, 'repeatScroll');
  time = 12000;
  assert.equal(instant.parse('Ещё немного'), null);
  time = 1;
  const other = { ...after, startedAtTicks: '3457' };
  assert.equal(sameWindow(other, after), false);
  assert.equal(
    (await instant.run(instant.parse('Ещё немного'), { ...options, view: other })).ok,
    false,
  );
  assert.equal(calls, 1);
});
test('idle polling preserves the document identity and a real page change invalidates a screenshot', async () => {
  const view = sample();
  const original = 'a'.repeat(64);
  let documentKey = original;
  const ob = new WindowObserver({
    binding: view,
    signal: signal(),
    reader: {
      read: async (detail) =>
        detail === 'metadata'
          ? { ...view, controls: [] }
          : { ...view, documentKey, documentId: 'root', truncated: true },
      close() {},
    },
    capture: async (_v, _s, options) => {
      if (options?.format === 'png') {
        documentKey = 'b'.repeat(64);
        return { png: Buffer.from('stale') };
      }
      return null;
    },
  });
  try {
    const first = await ob.read();
    const idle = await ob.read({ poll: true });
    assert.equal(idle.documentKey, original);
    assert.equal(idle.documentId, 'root');
    assert.equal(idle.revision, first.revision);
    assert.equal(idle.truncated, true);
    await assert.rejects(ob.forQuestion(signal(), true), { code: 'COMPUTER_TARGET_STALE' });
    assert.equal(ob.previous, null);
    assert.ok(ob.current.revision > first.revision);
  } finally {
    ob.close();
  }
});
test('observer skips idle frames and forgets prior pixels on entering a protected field', async () => {
  const a = pixels(),
    b = pixels();
  for (let i = 0; i < 10; i += 2) b.bgra[i * 4] = 180;
  assert.deepEqual(changedTiles(a, b), [0]);
  const v = sample();
  let detail = 0;
  const ob = new WindowObserver({
    binding: v,
    signal: signal(),
    reader: { read: async () => ({ ...v }), close() {} },
    capture: async (_v, _s, opt) => {
      if (opt?.format === 'png') {
        detail++;
        return { png: Buffer.from('detail') };
      }
      return a;
    },
  });
  try {
    await ob.read();
    await ob.read({ poll: true });
    assert.equal(ob.counts.skipped, 1);
    assert.equal(detail, 0);
    assert.ok((await ob.forQuestion(signal(), true)).frame.png);
    assert.equal(detail, 1);
    assert.equal(ob.current.frame, a);
    v.sensitive = true;
    const last = await ob.read({ force: true });
    assert.deepEqual(last.controls, []);
    assert.equal(last.frame, null);
    assert.equal(ob.previous, null);
  } finally {
    ob.close();
  }
  assert.equal(ob.current, null);
});
async function open(t, mode, extra = {}) {
  const window = sample(),
    sent = [];
  const control = {
    bridge: async () => ({ ok: true, windows: [window] }),
    beginRealtime: async (realtime) => {
      control.session = { controller: new AbortController(), realtime, steps: 0, maxSteps: 80 };
    },
    requireSession: () => control.session,
    stop: async () => {
      control.session = null;
    },
    execute: async (op) => {
      sent.push(op);
      return { ok: true, windowId: window.windowId, undisturbed: true };
    },
  };
  const rt = new RealtimeComputer({
    allowed: () => true,
    control,
    reader: () => ({ read: async () => structuredClone(window), close() {} }),
    wait: async () => {},
    ...extra,
  });
  t.after(() => rt.stop());
  const choices = await rt.windows();
  const result = await rt.start({
    windowId: choices.windows[0].id,
    mode,
    useModel: !!extra.advise,
  });
  assert.equal(result.ready, true);
  const invoke = (op, fields = {}) => rt.invoke({ op, sessionId: result.sessionId, ...fields });
  return { rt, window, sent, invoke, say: (text) => invoke('command', { text }) };
}
test('guide never dispatches input, including a direct request or a proposed click', async (t) => {
  const { say, sent } = await open(t, 'guide', {
    model: () => ({ key: 'a' }),
    advise: async () => ({ text: 'Try Save', target: button, proposal: 'invoke' }),
  });
  for (const text of ['Click Save', 'Прокрути вниз', 'how do I do this', 'Take a screenshot'])
    assert.ok(!(await say(text)).confirmation);
  assert.equal(sent.length, 0);
});
test('one-use approvals expire on target change, cancellation, pause or stop', async (t) => {
  const { say, window, invoke, sent } = await open(t, 'live');
  const first = (await say('Click Save')).confirmation;
  assert.ok(first);
  window.controls[0].x++;
  const changed = await invoke('confirm', { id: first.id });
  assert.equal(changed.phase, 'changed');
  const next = (await say('Click Save')).confirmation;
  await invoke('cancel', { id: next.id });
  await invoke('confirm', { id: next.id });
  await say('Пауза');
  assert.equal((await say('Click Save')).paused, true);
  assert.equal((await say('Resume')).paused, false);
  assert.equal((await say('стоп')).active, false);
  assert.equal(sent.length, 0);
});
test('background refuses focus-taking actions and ambiguous targets', async (t) => {
  const { rt, say, window, sent } = await open(t, 'background');
  assert.equal((await say('Click Save')).phase, 'background');
  window.controls.push({ ...button, id: '2' });
  await rt.session.observer.read({ force: true });
  assert.equal((await say('Click Save')).phase, 'ambiguous');
  assert.equal(sent.length, 0);
});
test('a different foreground application prevents keyboard input and gives an actionable hint', async (t) => {
  const { rt, window, say, sent } = await open(t, 'live');
  window.foreground = false;
  await rt.session.observer.read({ force: true });
  rt.control.bridge = async () => {
    throw new Error('The application action failed');
  };
  assert.equal((await say('Следующая вкладка')).phase, 'focus');
  assert.equal(sent.length, 0);
});
test('a late model answer cannot revive a stopped session', async (t) => {
  const begin = Promise.withResolvers(),
    reply = Promise.withResolvers();
  const { say, sent, rt } = await open(t, 'live', {
    model: () => ({ key: 'local' }),
    advise: async ({ signal }) => {
      begin.resolve(signal);
      return reply.promise;
    },
  });
  const answer = say('Help with this document');
  const request = await begin.promise;
  await say('Stop');
  assert.equal(request.aborted, true);
  reply.resolve({ text: 'Click Save', target: button, proposal: 'invoke' });
  await answer;
  assert.equal(rt.active, false);
  assert.equal(sent.length, 0);
});
test('advisor requires the local inference boundary and never trusts a synthetic click location', async () => {
  assert.throws(() => realtimeAdvisor({ url: 'https://example.com' }));
  const advise = realtimeAdvisor({
    url: 'http://127.0.0.1:1234',
    model: 'local',
    vision: false,
    fetchImpl: async (_url, opts) => {
      assert.ok(!opts.body.includes('secret_value'));
      return Response.json({
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                hint: 'Click',
                action: 'invoke',
                control: 'unknown',
                x: 10,
                y: 12,
              }),
            },
          },
        ],
      });
    },
  });
  const view = sample();
  view.controls[0].value = 'secret_value';
  const result = await advise({
    goal: 'Help',
    view,
    allowProposal: true,
    language: 'en',
    signal: signal(),
  });
  assert.ok(!result.proposal && !result.target);
});

// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { ComputerControl } from '../apps/desktop/computer-control.mjs';
import { computerFrames, focusWindowFrame } from '../apps/desktop/computer-frames.mjs';
import { desktopTask } from '../apps/desktop/realtime/task.mjs';

async function observe(
  t,
  {
    live = true,
    native = false,
    voice = false,
    invalidImage = false,
    channel = false,
    entry,
    description,
  } = {},
) {
  const bounds = { x: -768, y: -40, width: 768, height: 384 };
  const frame = { width: 384, height: 192, bounds };
  const pixels = Buffer.alloc(frame.width * frame.height * 4, live ? 0 : 24);
  const next = { ...frame, bgra: Buffer.from(pixels) };
  const state = { next, captures: [], actions: [], requests: 0, decodes: 0, allowed: true };
  state.paint = (left, top, w, h) => {
    for (let i = top; i < top + h; i++) {
      const start = (i * frame.width + left) * 4;
      next.bgra.fill(255, start, start + 4 * w);
    }
  };
  const control = new ComputerControl({
    allowed: () => state.allowed,
    canStart: () => true,
    liveObservation: live,
    visionAvailable: () => !state.noVision,
    registerEscape: () => true,
    unregisterEscape: () => {},
    showBorder: async () => {},
    hideBorder: () => {},
    pinObservation: async () => async () => {
      if (state.switched)
        throw Object.assign(Error('Changed'), { code: 'COMPUTER_FOREGROUND_CHANGED' });
    },
    bridge: async (command) => {
      if (command.action === 'computer_state')
        return {
          ok: true,
          windowId: '123',
          processId: '456',
          startedAtTicks: '789',
          ...bounds,
          displayBounds: bounds,
          untrustedTitle: channel
            ? (state.actions.some((a) => a.action === 'computer_click')
                ? '#development'
                : '#general') + ' | Server - Discord'
            : 'Fixture',
          ...(channel && { applicationKind: 'discord' }),
          untrustedControls:
            state.controls ??
            (channel
              ? [
                  {
                    id: 'channel',
                    untrustedName: 'development (text channel)',
                    type: 'ControlType.Hyperlink',
                    untrustedAncestors: ['Channels'],
                    clickKind: 'control',
                    x: -607,
                    y: 121,
                  },
                ]
              : native
                ? [
                    {
                      id: 'button',
                      untrustedName: 'Apply',
                      type: 'ControlType.Button',
                      clickKind: 'control',
                      x: -607,
                      y: 121,
                    },
                  ]
                : []),
        };
      state.actions.push(command);
      if (command.action === 'computer_type') return { ok: true, typed: true, submitted: false };
      return { ok: true };
    },
    ...computerFrames(
      {
        frame: async (options) => {
          state.captures.push(options);
          if (options.format === 'png') return { ...frame, png: Buffer.from('fixture') };
          await state.onCapture?.();
          return next;
        },
      },
      {
        createFromBuffer: () => {
          state.decodes++;
          if (invalidImage) throw Error('invalid image');
          return { toBitmap: () => pixels };
        },
      },
      () => null,
    ),
    describe: async (request) => {
      state.requests++;
      if (state.describe) return state.describe(request);
      if (entry) {
        state.lookup = request.locateControl;
        return { summary: '', targets: [{ label: 'Search', role: 'field', x: 80, y: 80 }] };
      }
      return {
        summary: 'Dialog',
        targets: native
          ? []
          : [
              { label: 'Apply', role: 'button', x: 80, y: 80 },
              { label: 'Cancel', role: 'button', x: 280, y: 80 },
            ],
      };
    },
  });
  t.after(() => control.stop());
  if (voice) {
    const cap = { desktop: true, mode: 'live', valid: () => true, waitForSpeech: async () => {} };
    const signal = new AbortController().signal;
    await control.beginRealtime(cap, signal);
    state.run = () =>
      desktopTask(
        control,
        cap,
        'Click Apply',
        signal,
        {
          applications: { operation: (_id, _args, run) => run() },
          plan: Object.assign(async () => assert.fail('unexpected plan'), {
            selectVisible: async () => {
              state.selections = (state.selections ?? 0) + 1;
              return 0;
            },
          }),
        },
        null,
        {
          visible: {
            binding: { windowId: '123', processId: '456', startedAtTicks: '789' },
            label: entry
              ? 'Search'
              : channel
                ? 'Go to the development channel'
                : description || 'Apply',
            ...(description && { description }),
            ...(entry && { description: 'Search', entry }),
            channel,
            spoken: true,
          },
        },
      );
    return state;
  }
  await control.begin('Click Apply');
  const view = await control.execute({ action: 'observe', vision: true });
  const [first, second] = view.targets;
  assert.ok(first);
  state.run = (action = 'click') =>
    control.execute({
      action,
      observationId: view.observationId,
      targetId: first.targetId,
      ...(action === 'drag' && { toTargetId: second.targetId }),
    });
  return state;
}

const stale = { code: 'COMPUTER_TARGET_STALE', inputPerformed: false };
test('a visual lookup uses the active client at capture resolution and projects once to the guard grid', () => {
  const input = {
    png: Buffer.from('scaled'),
    width: 1280,
    height: 720,
    ocrPng: Buffer.from('original'),
    ocrWidth: 3840,
    ocrHeight: 2160,
    bounds: { x: -2560, y: -200, width: 2560, height: 1440 },
    native: { x: -1920, y: 120, width: 800, height: 400 },
  };
  const image = (width, height) => ({
    getSize: () => ({ width, height }),
    toPNG: () => Buffer.from(width + 'x' + height),
    crop: (box) => image(box.width, box.height),
    resize: (size) => image(size.width, size.height),
  });
  const api = {
    createFromBuffer: (png) => {
      assert.equal(png, input.ocrPng);
      return image(3840, 2160);
    },
  };
  let focused = focusWindowFrame(input, api);
  assert.deepEqual(focused.frame.bounds, input.native);
  assert.equal(focused.frame.png.toString(), '1200x600');
  const point = (x, y) => focused.project({ targets: [{ x, y }] }).targets[0];
  assert.deepEqual(point(600, 300), { x: 520, y: 260 });
  assert.throws(() => point(1200, 600));
  input.native = { x: -3000, y: -320, width: 1720, height: 840 };
  focused = focusWindowFrame(input, api);
  assert.equal(focused.frame.ocrPng.toString(), '1920x1080');
  assert.equal(focused.frame.png.toString(), '1280x720');
  assert.deepEqual(point(640, 360), { x: 320, y: 180 });
  assert.equal(focusWindowFrame({ ...input, native: input.bounds }, api), undefined);
});
test('a visual match for the requested function survives a different caption without a second model', async (t) => {
  for (const [description, label, role] of [
    ['search bar', 'Найти по названию', 'field'],
    ['фотографию', 'Landscape thumbnail', 'image'],
    ['layout options', 'Affichage', 'menuitem'],
  ]) {
    const state = await observe(t, { voice: true, description });
    state.describe = async ({ locateControl }) => {
      assert.equal(locateControl.label, description);
      return { summary: '', uniqueMatch: true, targets: [{ label, role, x: 80, y: 80 }] };
    };
    const result = await state.run();
    assert.ok(result.verified, JSON.stringify(result));
    assert.equal(state.selections ?? 0, 0);
    const inputs = () =>
      state.actions.filter((x) => x.action !== 'computer_release').map((x) => x.action);
    assert.deepEqual(inputs(), ['computer_click']);
    state.paint(73, 73, 14, 14);
    assert.equal((await state.run()).ok, false);
    assert.deepEqual(inputs(), ['computer_click']);
  }
});

test('a visual lookup error is distinct from an absent control', async (t) => {
  const state = await observe(t, { voice: true, description: 'profile picture' });
  state.describe = async () => {
    throw Object.assign(Error('upstream'), { httpStatus: 502 });
  };
  assert.equal((await state.run()).reason, 'visionFailed');
  state.describe = async () => ({ summary: '', targets: [] });
  assert.equal((await state.run()).reason, 'missingButton');
  assert.deepEqual(state.actions, []);
});
test('a decorative text node cannot absorb the visual hit on the actual control', async (t) => {
  const state = await observe(t, { voice: true, description: 'Apply' });
  const text = {
    id: 'text',
    type: 'ControlType.Text',
    clickKind: 'text',
    untrustedName: 'Apply',
    x: -607,
    y: 121,
    bounds: { x: -645, y: 100, width: 90, height: 40 },
  };
  state.controls = [text];
  assert.equal((await state.run()).ok, true);
  const clicks = state.actions.filter((a) => a.action === 'computer_click');
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0].controlId, undefined);
  assert.ok(state.captures.some((c) => c.format !== 'png'));
  state.paint(60, 60, 40, 40);
  assert.equal((await state.run()).ok, false);
  assert.equal(state.actions.filter((a) => a.action === 'computer_click').length, 1);
});
test('dictation binds the spoken label to a pictured native field without sending its value to vision', async (t) => {
  const state = await observe(t, { voice: true, entry: 'hello world' });
  const edit = {
    id: 'editor',
    type: 'ControlType.Edit',
    editable: true,
    untrustedName: '',
    clickKind: 'control',
    x: -607,
    y: 121,
    bounds: { x: -650, y: 105, width: 110, height: 35 },
  };
  state.controls = [{ ...edit, untrustedValue: 'existing text' }];
  assert.equal((await state.run()).ok, false);
  assert.deepEqual(state.actions, []);
  state.controls = [edit];
  const result = await state.run();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(state.lookup, { label: 'Search', field: true });
  const writes = state.actions.filter((a) => a.action === 'computer_type');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].controlId, 'editor');
  assert.equal(writes[0].text, 'hello world');
});

test(
  'Windows resolves a missing edit by a stable visual point, never by blind keystrokes',
  {
    skip: process.platform !== 'win32',
  },
  async (t) => {
    const state = await observe(t, { voice: true, entry: 'привет' });
    state.paint(73, 73, 14, 14);
    assert.equal((await state.run()).ok, false);
    assert.deepEqual(state.actions, []);
    state.next.bgra.fill(0);
    const result = await state.run();
    assert.equal(result.ok, true, JSON.stringify(result));
    const [write] = state.actions;
    assert.equal(write.action, 'computer_type');
    assert.equal(write.locateFilter, true);
    assert.ok(write.observedWindowBounds);
    assert.match(write.expectedValueSha256, /^[0-9a-f]{64}$/u);
    assert.equal(write.text, 'привет');
  },
);

test('a spoken visible-button request discards a stale target and the next request still works', async (t) => {
  const state = await observe(t, { voice: true });
  state.paint(73, 73, 14, 14);
  const blocked = await state.run();
  assert.equal(blocked.reason, 'changed', JSON.stringify(blocked));
  assert.deepEqual(state.actions, []);
  state.next.bgra.fill(0);
  const retry = await state.run();
  assert.equal(retry.ok, true, JSON.stringify(retry));
  assert.equal(state.actions.filter((item) => item.action === 'computer_click').length, 1);
  assert.equal(state.requests, 2);
});

test('a failed source decode cannot bypass the check', async (t) => {
  const state = await observe(t, { invalidImage: true });
  await assert.rejects(state.run('move_pointer'), stale);
  assert.deepEqual(state.actions, []);
});

test('revoking live access during the last capture prevents input', async (t) => {
  const state = await observe(t);
  state.onCapture = () => {
    state.allowed = false;
  };
  await assert.rejects(state.run(), /stopped/);
  assert.deepEqual(state.actions, []);
});

test('live input catches a replaced button in the same window on a scaled left-hand monitor', async (t) => {
  const state = await observe(t);
  state.paint(73, 73, 14, 14);
  await assert.rejects(state.run(), stale);
  assert.deepEqual(state.actions, []);
  assert.equal(state.requests, 1);
});

test('unrelated animation and minor noise allow a click without another inference call', async (t) => {
  const state = await observe(t);
  state.paint(255, 60, 55, 40);
  state.paint(80, 80, 2, 2);
  const result = await state.run();
  assert.equal(result.ok, true);
  assert.equal(state.actions[0].action, 'computer_click');
  assert.equal(state.actions[0].x, -607);
  assert.equal(state.actions[0].y, 121);
  assert.equal(state.captures.length, 2);
  assert.equal(state.captures[1].displayWindow, '123');
  assert.equal(state.captures[1].format, 'bgra');
  assert.deepEqual(state.captures[1].limit, state.captures[0].limit);
  assert.equal(state.requests, 1);
});

test('both endpoints of a drag must still match in a single fresh frame', async (t) => {
  const state = await observe(t);
  state.paint(272, 72, 16, 16);
  await assert.rejects(state.run('drag'), stale);
  assert.deepEqual(state.actions, []);
  assert.equal(state.captures.length, 2);
});

test('failure to verify a live visual target never sends input', async (t) => {
  for (const [name, mutate] of Object.entries({
    shifted: (s) => {
      s.next.bounds = { ...s.next.bounds, x: 0 };
    },
    truncated: (s) => {
      s.next.bgra = Buffer.alloc(10);
    },
    unavailable: (s) => {
      s.onCapture = () => {
        throw Error('capture failed');
      };
    },
  }))
    await t.test(name, async (t) => {
      const state = await observe(t);
      mutate(state);
      await assert.rejects(state.run(), stale);
      assert.deepEqual(state.actions, []);
    });
});

test('a foreground switch during recheck cancels the click even with identical pixels', async (t) => {
  const state = await observe(t);
  state.onCapture = () => {
    state.switched = true;
  };
  await assert.rejects(state.run(), { code: 'COMPUTER_FOREGROUND_CHANGED' });
  assert.deepEqual(state.actions, []);
});

test('native targets and legacy control do not need a visual recheck', async (t) => {
  for (const options of [{ native: true }, { live: false }]) {
    const state = await observe(t, options);
    await state.run();
    assert.equal(state.captures.length, 1);
    // Classic control samples the initial client once to detect black frames.
    assert.equal(state.decodes, options.live === false ? 1 : 0);
    assert.equal(state.actions[0].action, 'computer_click');
  }
});

test('voice channel navigation uses the native desktop task with no frame or model call', async (t) => {
  const state = await observe(t, { voice: true, channel: true });
  const result = await state.run();
  assert.equal(result.verified, true, JSON.stringify(result));
  assert.equal(state.actions.filter((item) => item.action === 'computer_click').length, 1);
  assert.equal(state.requests, 0);
  assert.equal(state.captures.length, 0);
});

test('a spoken exact native button still works with a text-only model', async (t) => {
  const state = await observe(t, { voice: true, native: true });
  state.noVision = true;
  const result = await state.run();
  assert.equal(result.verified, true, JSON.stringify(result));
  assert.equal(state.actions.filter((item) => item.action === 'computer_click').length, 1);
  assert.equal(state.captures.length, 0);
});

// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { ComputerControl } from '../apps/desktop/computer-control.mjs';
import { computerVision } from '../apps/desktop/computer-vision.mjs';
import { cyberpunkLauncherTarget } from '../apps/desktop/steam-game-launch.mjs';

function fixture() {
  const state = { allowed: true, turn: 'owner-1', visible: false, registered: false, calls: [] };
  state.bridge = async (command) => {
    state.calls.push(command);
    if (command.action === 'computer_state')
      return {
        ok: true,
        windowId: '123',
        processId: '456',
        startedAtTicks: '789',
        untrustedTitle: 'Owned fixture',
        untrustedControls: [{ id: 'field', untrustedName: 'Draft', x: 12, y: 34, editable: true }],
      };
    return { ok: true, confirmation: 'Fixture action completed.' };
  };
  const control = new ComputerControl({
    allowed: () => state.allowed,
    canStart: () => true,
    currentTurn: () => state.turn,
    bridge: (...args) => state.bridge(...args),
    capture: async () => ({
      png: Buffer.from('private transient fixture image'),
      width: 100,
      height: 100,
      bounds: { x: 1000, y: 200, width: 200, height: 100 },
    }),
    describe: async () => ({
      summary: 'Fixture screen.',
      targets: [{ label: 'Button', x: 70, y: 50 }],
    }),
    registerEscape: (stop) => {
      state.escape = stop;
      state.registered = true;
      return true;
    },
    unregisterEscape: () => {
      state.registered = false;
    },
    showBorder: async () => {
      state.visible = true;
    },
    hideBorder: () => {
      state.visible = false;
    },
    showIdleLightning: (move) => state.lightning?.(move),
  });
  return { state, control };
}

function loadingClient(t, colors) {
  const { control, state } = fixture();
  t.after(() => control.stop());
  const reads = [],
    descriptions = [];
  control.capture = async (options) => {
    reads.push(options);
    const color = colors.shift();
    const bounds = { x: -200, y: 0, width: 200, height: 100 };
    const pixels = Buffer.alloc(200 * 100 * 4, color);
    // Visible desktop next to the window does not prove that the window painted.
    for (let y = 0; y < 100; y++) pixels.fill(255, y * 800, y * 800 + 400);
    return { bounds, width: 200, height: 100, [options.verifyVisual ? 'bgra' : 'png']: pixels };
  };
  const bridge = state.bridge;
  state.bridge = async (command) => ({
    ...(await bridge(command)),
    x: -100,
    y: 0,
    width: 100,
    height: 100,
  });
  control.decodeFrame = (png) => png;
  control.describe = async ({ png }) => {
    descriptions.push(png.at(-1));
    return { summary: 'Loading', targets: [] };
  };
  return { control, reads, descriptions };
}

test('a black client gets one fresh read before vision and a permanently blank one never reaches the model', async (t) => {
  for (const ready of [true, false]) {
    const { control, reads, descriptions } = loadingClient(t, ready ? [0, 18, 18] : [0, 0]);
    await control.begin('Read the active window');
    const view = await control.execute({ action: 'observe', vision: true });
    assert.equal(view.frameIssue, ready ? 'black_retry' : 'black_unavailable');
    assert.equal(view.screenAvailable, ready);
    assert.equal(reads[1].suspendOverlay, true);
    assert.equal(reads[0].displayWindow, reads[1].displayWindow);
    assert.deepEqual(descriptions, ready ? [18] : []);
    assert.equal(reads.length, ready ? 3 : 2);
  }
});

test('a loading surface that repaints during a slow description invalidates the observation', async (t) => {
  const { control, reads } = loadingClient(t, [12, 180]);
  await control.begin('Read the active window');
  await assert.rejects(control.execute({ action: 'observe', vision: true }), {
    code: 'COMPUTER_OBSERVATION_CHANGED',
    frameIssue: 'repainted',
  });
  assert.equal(reads[1].verifyVisual, true);
  assert.equal(control.requireSession().target, null);
});

test('bound Calculator input is owner-derived, foreground-bound and attempted only once', async () => {
  const { state, control } = fixture();
  control.visionAvailable = () => false;
  state.bridge = async (command, options) => {
    state.calls.push(command);
    if (command.action === 'computer_state') {
      return {
        ok: true,
        windowId: '123',
        processId: '456',
        startedAtTicks: '789',
        untrustedControls: [{ id: 'out', automationId: 'CalculatorResults' }],
      };
    }
    assert.equal(options.stillAllowed(), true);
    return {
      ok: true,
      verified: true,
      windowId: '123',
      untrustedExpressionLabel: '12 × 7 =',
      untrustedResultLabel: 'Display is 84',
    };
  };
  try {
    await control.begin(
      'Use my PC to open Calculator and calculate 12 × 7. Leave the final result on the display.',
    );
    const observed = await control.execute({ action: 'observe', vision: false });
    const action = { action: 'calculate_in_window', observationId: observed.observationId };
    await assert.rejects(control.execute(action), {
      code: 'COMPUTER_CALCULATOR_UNAVAILABLE',
      inputPerformed: false,
    });
    control.calculateInWindowAllowed = () => true;
    await assert.rejects(control.execute({ ...action, observationId: 'old' }), {
      code: 'COMPUTER_OBSERVATION_CHANGED',
      inputPerformed: false,
    });
    const receipt = await control.execute({ ...action, expression: '8+9' });
    assert.equal(receipt.verified, true);
    assert.equal(receipt.result, '84');
    const next = await control.execute({ action: 'observe', vision: false });
    await assert.rejects(control.execute({ ...action, observationId: next.observationId }), {
      code: 'COMPUTER_CALCULATOR_UNAVAILABLE',
      inputPerformed: false,
    });
    assert.deepEqual(
      state.calls.filter(({ action }) => action === 'computer_calculate'),
      [
        {
          action: 'computer_calculate',
          windowId: '123',
          processId: '456',
          startedAtTicks: '789',
          buttons: '1 2 multiply 7',
          expected: '84',
        },
      ],
    );
  } finally {
    await control.stop();
  }
});

for (const live of [true, false]) {
  const mode = live ? 'live' : 'classic';
  test(
    mode +
      ' native-first observation skips vision for verified page controls, never for chrome alone',
    async () => {
      const { state, control } = fixture();
      const native = state.bridge;
      let pageContent = true,
        captures = 0,
        closed = 0,
        pins = 0;
      const take = control.capture;
      control.capture = async (...args) => {
        captures++;
        return take(...args);
      };
      control.liveObservation = live;
      state.bridge = async (command) => {
        const out = await native(command);
        if (command.action === 'computer_state')
          Object.assign(out, {
            executable: 'chrome.exe',
            liveChecked: true,
            untrustedControls: [
              {
                id: '12',
                type: 'ControlType.Button',
                clickKind: 'control',
                untrustedName: 'Preview',
                pageContent,
                x: 120,
                y: 120,
              },
            ],
          });
        return out;
      };
      control.createTaskObserver = ({ valid }) => ({
        pin: async () => {
          pins++;
          return () => assert.ok(valid());
        },
        readState: state.bridge,
        close: () => {
          closed++;
        },
      });
      await control.begin('Read the active document');
      try {
        if (!live) control.enableTaskObservation();
        const observe = () =>
          control.execute({ action: 'observe' }, undefined, { preferNative: true });
        assert.equal((await observe()).visionStatus, 'native');
        assert.equal(captures, 0);
        pageContent = false;
        await observe();
        assert.equal(captures, 1);
        pageContent = true;
        await control.execute({ action: 'observe' });
        assert.equal(captures, 2);
      } finally {
        await control.stop();
      }
      assert.equal(pins, live ? 0 : 3);
      assert.equal(closed, live ? 0 : 1);
    },
  );
}

test('visual cards stay inside the native document, excluding browser chrome and ambiguous frames', async (t) => {
  const { control, state } = fixture();
  t.after(() => control.stop());
  const native = state.bridge;
  const documents = [
    {
      id: 'page',
      type: 'ControlType.Document',
      browserDocumentAddress: true,
      bounds: { x: 1000, y: 230, width: 200, height: 70 },
    },
  ];
  state.bridge = async (command) => ({
    ...(await native(command)),
    executable: 'chrome.exe',
    untrustedControls: documents,
    x: 1000,
    y: 200,
    width: 200,
    height: 100,
  });
  control.describe = async () => ({
    summary: '',
    visualPeerCount: 2,
    targets: [
      { label: 'Chrome', role: 'item', x: 40, y: 8 },
      { label: 'Card', role: 'item', x: 40, y: 60 },
    ],
  });
  await control.begin('Locate the cards');
  const read = () => control.execute({ action: 'observe' });
  const view = await read();
  assert.equal(view.visualPeerCount, 2);
  assert.deepEqual(
    view.targets.filter((t) => t.source === 'vision').map((t) => t.pageContent),
    [false, true],
  );
  documents.push({ ...documents[0], id: 'other' });
  assert.ok((await read()).targets.every((t) => !t.pageContent));
});

test('a visual canvas drag requires both endpoints on the same unchanged frame', async (t) => {
  const { control, state } = fixture();
  t.after(() => control.stop());
  const bridge = state.bridge;
  state.bridge = async (command) => ({
    ...(await bridge(command)),
    x: 1000,
    y: 200,
    width: 200,
    height: 100,
    untrustedControls: [],
  });
  const pixels = Buffer.alloc(100 * 100 * 4);
  const capture = control.capture;
  control.capture = async () => ({ ...(await capture()), bgra: pixels });
  control.decodeFrame = () => pixels;
  control.liveObservation = true;
  control.describe = async () => ({
    summary: 'Tool active',
    targets: [
      { role: 'dragPoint', label: 'Start', x: 10, y: 15 },
      { role: 'dragPoint', label: 'End', x: 70, y: 75 },
    ],
  });
  await control.begin('Drag inside the drawing surface');
  const read = () => control.execute({ action: 'observe' });
  const drag = ([from, to]) =>
    control.execute({ action: 'drag', targetId: from.targetId, toTargetId: to.targetId });
  const { targets } = await read();
  await assert.rejects(control.execute({ action: 'click', targetId: targets[0].targetId }));
  await assert.rejects(drag(targets.toReversed()));
  pixels.fill(255);
  await assert.rejects(drag(targets), { code: 'COMPUTER_TARGET_STALE', inputPerformed: false });
  await drag((await read()).targets);
  assert.deepEqual(
    state.calls.filter((c) => c.action === 'computer_drag').map((c) => [c.x, c.y, c.toX, c.toY]),
    [[1021, 215, 1141, 275]],
  );
});

test('a scoped workflow omits taskbar probes on both sides of capture without changing later desktop work', async () => {
  const { state, control } = fixture();
  control.liveObservation = true;
  await control.begin('Observe a window');
  try {
    await control.execute({ action: 'observe' }, undefined, {
      preferNative: true,
      windowOnly: true,
    });
    await control.execute({ action: 'observe' }, undefined, { preferNative: true });
    assert.deepEqual(
      state.calls
        .filter((c) => c.action === 'computer_state')
        .map((c) => [c.liveObservation, !!c.windowOnly, !!c.deferVisualTree]),
      [
        ['controls', true, true],
        ['controls', true, false],
        ['controls', false, true],
        ['controls', false, false],
      ],
    );
  } finally {
    await control.stop();
  }
});

test('live launcher clicks the verified caption once using only local OCR and drops a changed foreground', async () => {
  const { desktopTask } = await import('../apps/desktop/realtime/task.mjs');
  const { control, state } = fixture();
  const native = state.bridge;
  let vision = 0,
    moved = false;
  state.bridge = async (command) => {
    const result = await native(command);
    if (command.action !== 'computer_state') return result;
    return {
      ...result,
      windowId: moved ? '987' : '123',
      executable: 'C:\\Programs\\CD Projekt Red\\REDlauncher\\REDlauncher.exe',
      x: 1000,
      y: 200,
      width: 200,
      height: 100,
      untrustedControls: [
        {
          id: 'heading',
          untrustedName: 'Cyberpunk 2077',
          type: 'ControlType.Text',
          clickKind: 'text',
        },
        {
          id: 'caption',
          untrustedName: 'Играть',
          type: 'ControlType.Text',
          clickKind: 'candidate',
          x: 1040,
          y: 239,
          captionBounds: { x: 1030, y: 230, width: 34, height: 20 },
        },
      ],
    };
  };
  control.readSteamText = async () => [[{ text: 'Играть', x: 17, y: 34, width: 6, height: 10 }]];
  control.describe = async () => {
    vision++;
    throw Error('Must not contact provider');
  };
  const cap = {
    id: 'live',
    desktop: true,
    mode: 'live',
    valid: () => true,
    waitForSpeech: async () => {},
  };
  const signal = new AbortController().signal;
  await control.beginRealtime(cap, signal);
  try {
    const run = () =>
      desktopTask(
        control,
        cap,
        'Press Play',
        signal,
        {
          applications: { operation: (_id, _args, run) => run() },
        },
        null,
        {
          visible: {
            binding: { windowId: '123', processId: '456', startedAtTicks: '789' },
            label: 'Play',
            launcher: true,
          },
        },
      );
    const first = await run();
    assert.equal(first.ok, true, JSON.stringify(first));
    moved = true;
    const second = await run();
    assert.equal(second.ok, false);
    // Same visible launcher and identical PID, but another app briefly had
    // focus while the caption was being resolved.
    moved = false;
    let epoch = 0,
      reads = 0;
    cap.observation = {
      readState: async (command, options) => {
        reads++;
        options.signal.throwIfAborted();
        return state.bridge(command);
      },
      pin: async () => {
        const pinned = epoch;
        return async () => {
          if (pinned !== epoch)
            throw Object.assign(Error('Changed'), { code: 'COMPUTER_FOREGROUND_CHANGED' });
        };
      },
    };
    cap.phase = (phase) => {
      if (phase === 'acting') epoch += 2;
    };
    const stale = await run();
    assert.ok(reads > 0);
    assert.equal(stale.reason, 'changed');
    assert.equal(vision, 0);
    const clicks = state.calls.filter((action) => action.action === 'computer_click');
    assert.equal(clicks.length, 1);
    assert.equal(clicks[0].exactLabel, 'Играть');
    assert.equal(control.session.realtime, cap);
  } finally {
    await control.stop();
  }
});

test('a visual button needs explicit approval, a unique grounded caption and the same foreground identity', async () => {
  const { visibleButton } = await import('../apps/desktop/realtime/visible-control.mjs');
  const binding = { windowId: '123', processId: '456', startedAtTicks: '789' };
  const button = {
    targetId: 'a',
    source: 'vision',
    actionRole: 'button',
    untrustedLabel: 'Rechercher',
  };
  const view = { window: binding, screenAvailable: true, targets: [button] };
  const request = { binding, label: 'Найти' };
  assert.equal(visibleButton(view, binding, request), undefined);
  const voice = { ...request, spoken: true };
  assert.equal(visibleButton(view, binding, voice)?.targetId, 'a');
  const risky = { ...button, untrustedLabel: 'Delete' };
  assert.equal(
    visibleButton({ ...view, targets: [risky] }, binding, { ...voice, label: 'Delete' }),
    undefined,
  );
  request.approved = true;
  assert.equal(visibleButton(view, binding, request)?.targetId, 'a');
  for (const identity of [
    { ...binding, modal: true },
    { ...binding, sensitive: true },
    { ...binding, processId: '88' },
  ])
    assert.equal(visibleButton(view, identity, request), undefined);
  view.targets.push({ ...button, targetId: 'b' });
  assert.equal(visibleButton(view, binding, request), undefined);
  assert.equal(visibleButton(view, binding, voice), undefined);
});

test('an aborted live task can leave a provider that ignores cancellation without a late click', async () => {
  const { desktopTask } = await import('../apps/desktop/realtime/task.mjs');
  const { control, state } = fixture();
  const cap = { id: 'live', desktop: true, mode: 'live', valid: () => true };
  const ac = new AbortController(),
    started = Promise.withResolvers(),
    delayed = Promise.withResolvers();
  await control.beginRealtime(cap, new AbortController().signal);
  try {
    const run = desktopTask(control, cap, 'Arrange these documents', ac.signal, {
      applications: {},
      plan: async () => {
        started.resolve();
        return delayed.promise;
      },
    });
    await Promise.race([
      started.promise,
      run.then((result) => assert.fail(JSON.stringify(result))),
    ]);
    ac.abort();
    await assert.rejects(run, { name: 'AbortError' });
    delayed.resolve({ action: 'click', targetId: 'field' });
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(!state.calls.some((c) => c.action === 'computer_click'));
    assert.equal(control.session.realtime, cap);
  } finally {
    await control.stop();
  }
});

test('idle cursor requires permission and animates only the confirmed native move', async () => {
  const { state, control } = fixture();
  const cancelled = { moved: false, code: 'CAPRI_IDLE_CURSOR_CANCELLED' };
  state.allowed = false;
  assert.deepEqual(await control.runIdleCursor(() => true), cancelled);
  state.allowed = true;
  assert.deepEqual(await control.runIdleCursor(() => false), cancelled);
  let idle = true;
  const from = { x: -150, y: 30 },
    to = { x: -98, y: 10 };
  const played = [];
  state.lightning = (move) => {
    assert.equal(state.registered && state.visible, true);
    played.push(move);
  };
  state.bridge = async (command, { stillAllowed }) => {
    assert.equal(state.registered && state.visible && stillAllowed(), true);
    state.calls.push(command);
    // Windows can count the cursor move as activity before returning the receipt.
    idle = false;
    assert.equal(stillAllowed(), true);
    return { moved: true, from, to };
  };
  assert.deepEqual(
    await control.runIdleCursor(
      () => idle,
      undefined,
      () => true,
    ),
    { moved: true },
  );
  assert.deepEqual(state.calls, [{ action: 'idle_cursor_nudge' }]);
  assert.deepEqual(played, [{ from, to }]);
  assert.equal(state.registered || state.visible || control.snapshot().active, false);
});

test('idle cursor reports rejected movement without drawing a fake lightning trail', async () => {
  const { state, control } = fixture();
  state.lightning = () => assert.fail('No move was confirmed');
  state.bridge = async () => ({ moved: false, code: 'CAPRI_IDLE_CURSOR_INPUT_IN_USE' });
  assert.deepEqual(await control.runIdleCursor(() => true), {
    moved: false,
    code: 'CAPRI_IDLE_CURSOR_INPUT_IN_USE',
  });
  assert.equal(state.visible || state.registered, false);
});

test('cursor preview reads the real origin and moves once after the desktop indicator opens', async () => {
  const { state, control } = fixture();
  const from = { x: 180, y: 200 };
  const to = { x: 400, y: 250 };
  const token = '123456:180:200';
  state.bridge = async (command, { stillAllowed }) => {
    assert.equal(stillAllowed(), true);
    state.calls.push(command);
    if (command.action === 'idle_cursor_preview_origin') {
      assert.equal(state.visible, false);
      return { previewToken: token };
    }
    assert.equal(state.visible && state.registered, true);
    return { moved: true, from, to };
  };
  const lightning = [];
  state.lightning = (move) => lightning.push(move);
  assert.deepEqual(
    await control.runIdleCursor(() => true, undefined, undefined, { preview: true }),
    { moved: true },
  );
  assert.deepEqual(state.calls, [
    { action: 'idle_cursor_preview_origin' },
    { action: 'idle_cursor_nudge', previewToken: token },
  ]);
  assert.deepEqual(lightning, [{ from, to }]);
  assert.equal(state.visible || state.registered, false);
});

test('cursor preview cancelled during origin capture never starts desktop input', async () => {
  const { state, control } = fixture();
  let allowed = true;
  state.bridge = async (command) => {
    state.calls.push(command);
    allowed = false;
    return { previewToken: '123456:180:200' };
  };
  assert.deepEqual(
    await control.runIdleCursor(() => allowed, undefined, undefined, { preview: true }),
    { moved: false, code: 'CAPRI_IDLE_CURSOR_CANCELLED' },
  );
  assert.deepEqual(state.calls, [{ action: 'idle_cursor_preview_origin' }]);
  assert.equal(state.visible || state.registered, false);
});

test('Escape is armed throughout the preview countdown and cancels before native cursor input', async () => {
  const { state, control } = fixture();
  const countdown = Promise.withResolvers();
  const pending = control.runIdleCursor(() => true, undefined, undefined, {
    preview: true,
    preparePreview: (signal) => {
      assert.equal(state.registered, true);
      assert.deepEqual(state.calls, []);
      countdown.resolve();
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
      );
    },
  });
  const cancelled = assert.rejects(pending, /stopped/i);
  await countdown.promise;
  state.escape();
  await cancelled;
  assert.deepEqual(state.calls, []);
  assert.equal(state.registered || state.visible || control.snapshot().active, false);
});

test('idle cursor cannot be used by a chat tool and Escape interrupts it before input', async () => {
  const { state, control } = fixture();
  const shown = Promise.withResolvers();
  control.showBorder = async () => shown.resolve();
  const pending = control.runIdleCursor(() => true);
  const cancelled = assert.rejects(pending, /cancelled|aborted/i);
  await shown.promise;
  await assert.rejects(control.execute({ action: 'observe' }), /owner-requested session/i);
  state.escape();
  await cancelled;
  assert.deepEqual(state.calls, []);
  await control.begin('Open the fixture');
  assert.equal(control.snapshot().active, true);
  await control.stop();
});

test('returning to the desktop after the indicator opens cancels a scheduled cursor prank', async () => {
  const { state, control } = fixture();
  const shown = Promise.withResolvers();
  let idle = true;
  control.showBorder = async () => shown.resolve();
  const pending = control.runIdleCursor(() => idle);
  const outcome = assert.rejects(pending, /cancelled|aborted/i);
  await shown.promise;
  idle = false;
  assert.equal(control.supervise({ indicatorVisible: true }), false);
  await outcome;
  assert.deepEqual(state.calls, []);
  assert.equal(control.snapshot().active, false);
});

test('a native input failure consumes the observation and an in-flight action excludes overlapping input', async () => {
  const { state, control } = fixture();
  const bridge = state.bridge;
  const dispatched = Promise.withResolvers();
  const response = Promise.withResolvers();
  state.bridge = async (command) => {
    if (command.action === 'computer_click') {
      dispatched.resolve();
      return response.promise;
    }
    return bridge(command);
  };
  try {
    await control.begin('Click the fixture');
    const view = await control.execute({ action: 'observe', vision: false });
    const click = {
      action: 'click',
      observationId: view.observationId,
      targetId: view.targets[0].targetId,
    };
    const action = control.execute(click);
    const rejection = assert.rejects(action, /native receipt unavailable/);
    await dispatched.promise;
    await assert.rejects(control.execute(click), /current computer action/);
    await assert.rejects(control.execute({ action: 'observe' }), /current computer action/);
    response.reject(Error('native receipt unavailable'));
    await rejection;
    await assert.rejects(control.execute(click), /Observe the current target/);
    const next = await control.execute({ action: 'observe', vision: false });
    await assert.rejects(
      control.execute({ ...click, targetId: next.targets[0].targetId }),
      /latest observe result/,
    );
  } finally {
    await control.stop();
  }
});

test('bound vision captures the whole display and rejects a reused handle', async () => {
  const { state, control } = fixture();
  const bridge = state.bridge;
  state.bridge = async (command) => {
    const result = await bridge(command);
    return command.action === 'computer_state'
      ? { ...result, x: -400, y: 50, width: 800, height: 600 }
      : result;
  };
  const captures = [];
  const capture = control.capture;
  control.capture = async (options) => {
    captures.push(options.displayWindow);
    assert.equal(options.windowBounds, undefined);
    return { ...(await capture(options)), bounds: { x: -600, y: 0, width: 2000, height: 1000 } };
  };
  control.describe = async () => ({
    summary: 'An app and the Windows taskbar.',
    targets: [
      { label: 'Behind the active window', x: 70, y: 50 },
      { label: 'Inside the active window', x: 30, y: 40 },
      { label: 'Taskbar button', x: 20, y: 97 },
    ],
  });
  const stateWithGeometry = state.bridge;
  state.bridge = async (command) => {
    const result = await stateWithGeometry(command);
    if (command.action === 'computer_state')
      result.desktopSurfaces = [
        {
          kind: 'taskbar',
          windowId: '10',
          processId: '11',
          startedAtTicks: '12',
          x: -600,
          y: 950,
          width: 2000,
          height: 50,
        },
      ];
    return result;
  };
  try {
    await control.begin('Observe the bound fixture');
    const visualWindow = { windowId: '123', processId: 456, startedAtTicks: '789' };
    const bound = await control.execute({ action: 'observe', vision: true, visualWindow });
    assert.equal(bound.screenAvailable, true);
    const stale = await control.execute({
      action: 'observe',
      vision: true,
      visualWindow: { ...visualWindow, startedAtTicks: '888' },
    });
    assert.equal(stale.screenAvailable, false);
    assert.equal(
      bound.targets.some((target) => target.untrustedLabel === 'Behind the active window'),
      false,
    );
    const taskbar = bound.targets.find((target) => target.untrustedLabel === 'Taskbar button');
    assert.equal(taskbar.surface, 'taskbar');
    assert.deepEqual(taskbar.position, { x: 21, y: 98 });
    assert.equal(
      bound.targets.some((target) => target.untrustedLabel === 'Inside the active window'),
      true,
    );
    assert.deepEqual(captures, ['123']);
  } finally {
    await control.stop();
  }
});

test('the last allowed action can be verified without permitting another input', async () => {
  const { state, control } = fixture();
  try {
    await control.begin('Click the fixture once', { maxSteps: 1 });
    const before = await control.execute({ action: 'observe', vision: false });
    await control.execute({ action: 'click', targetId: before.targets[0].targetId });
    const after = await control.execute({ action: 'observe', vision: false });
    assert.notEqual(after.observationId, before.observationId);
    await assert.rejects(
      control.execute({ action: 'click', targetId: after.targets[0].targetId }),
      /computer action limit/,
    );
    assert.equal(state.calls.filter(({ action }) => action === 'computer_click').length, 1);
  } finally {
    await control.stop();
  }
});

test('a screenshot with mismatched monitor bounds cannot override current Windows targets', async () => {
  const { control, state } = fixture();
  const bridge = state.bridge;
  state.bridge = async (command) => {
    const result = await bridge(command);
    if (command.action === 'computer_state')
      result.displayBounds = { x: 0, y: 0, width: 1920, height: 1080 };
    return result;
  };
  control.capture = async () => ({
    bounds: { x: 0, y: 0, width: 1919, height: 1080 },
    width: 1280,
    height: 720,
  });
  control.describe = async () => ({
    summary: 'A screenshot with a misplaced button.',
    targets: [{ label: 'Old button', x: 200, y: 200 }],
  });
  await control.begin('Check current controls');
  try {
    const view = await control.execute({ action: 'observe', vision: true });
    assert.equal(view.screenAvailable, false);
    assert.equal(view.visionStatus, 'unavailable');
    assert.deepEqual(
      view.targets.map(({ untrustedLabel }) => untrustedLabel),
      ['Draft'],
    );
  } finally {
    await control.stop();
  }
});

test('a browser document URL is visible as navigation evidence and cannot receive input', async () => {
  const { control, state } = fixture();
  const execute = state.bridge;
  state.bridge = async (command) => {
    const result = await execute(command);
    if (command.action === 'computer_state')
      result.untrustedControls.push({
        id: 'doc',
        type: 'ControlType.Document',
        untrustedName: 'Article',
        untrustedValue: 'https://example.com/article',
        browserAddress: true,
        browserDocumentAddress: true,
        x: 25,
        y: 50,
        editable: false,
      });
    return result;
  };
  try {
    await control.begin('Verify an article');
    const view = await control.execute({ action: 'observe', vision: false });
    const document = view.targets.find((target) => target.browserDocumentAddress);
    assert.equal(document?.untrustedValue, 'https://example.com/article');
    await assert.rejects(
      control.execute({ action: 'click', targetId: document.targetId }),
      /actual targetId/,
    );
    await assert.rejects(
      control.execute({
        action: 'drag',
        targetId: document.targetId,
        toTargetId: view.targets[0].targetId,
      }),
      /two current targets/,
    );
    assert.ok(
      !state.calls.some((command) => ['computer_click', 'computer_drag'].includes(command.action)),
    );
  } finally {
    await control.stop();
  }
});

test('workflow ownership survives startup supervision without a chat, while revocation and lost Escape still stop it', async () => {
  for (const reason of ['permission', 'turn', 'escape']) {
    const { control, state } = fixture();
    let workflowTurn = 'reviewed-workflow';
    control.currentTurn = () => workflowTurn;
    control.canStart = () => Boolean(workflowTurn);
    let started, finish;
    const showing = new Promise((resolve) => {
      started = resolve;
    });
    control.showBorder = () =>
      new Promise((resolve) => {
        finish = () => {
          state.visible = true;
          resolve();
        };
        started();
      });
    const beginning = control.begin('Saved workflow without a chat turn');
    await showing;
    for (let tick = 0; tick < 4; tick++)
      assert.equal(control.supervise({ indicatorVisible: true, escapeAvailable: false }), true);
    finish();
    await beginning;
    assert.equal(control.supervise({ indicatorVisible: true, escapeAvailable: true }), true);
    await control.execute({ action: 'observe', vision: false });
    if (reason === 'permission') state.allowed = false;
    if (reason === 'turn') workflowTurn = null;
    assert.equal(
      control.supervise({ indicatorVisible: true, escapeAvailable: reason !== 'escape' }),
      false,
    );
    await control.stopping;
    assert.equal(state.visible, false);
    assert.equal(control.session, null);
  }
});

test('owner cancellation during indicator startup is immediate and is not reported as a visibility timeout', async () => {
  const { control, state } = fixture(),
    owner = new AbortController();
  let started;
  const showing = new Promise((resolve) => {
    started = resolve;
  });
  control.showBorder = () => {
    started();
    return new Promise(() => {});
  };
  const beginning = control.begin('Cancel a workflow during startup', { signal: owner.signal });
  await showing;
  owner.abort();
  await assert.rejects(beginning, /cancelled/);
  assert.equal(state.visible, false);
  assert.equal(control.session, null);
  state.visible = true;
  assert.equal(control.supervise({ indicatorVisible: true }), false);
  await control.stopping;
  assert.equal(state.visible, false);
});

test('task cleanup permits another session in the same turn, but Escape still blocks it', async () => {
  const { control, state } = fixture();
  await control.begin('First task');
  await control.stop({ blockTurn: false });
  assert.equal(state.visible, false);
  await control.begin('Second task');
  state.escape();
  await assert.rejects(control.begin('Retry after Escape'), /stopped for this turn/);
  state.turn = 'owner-2';
  await control.begin('New request');
  await control.stop();
});

test('stop clears an orphan indicator even without a session or when unregistering Escape fails', async () => {
  const { control, state } = fixture();
  state.visible = true;
  control.unregisterEscape = () => {
    throw new Error('Synthetic unregister failure');
  };
  assert.equal((await control.stop()).active, false);
  assert.equal(state.visible, false);
  state.visible = true;
  assert.equal((await control.stop()).active, false);
  assert.equal(state.visible, false);
});

test('direct live keys wait for speech, then recheck the age and authorization of the view', async (t) => {
  const { SpeechGate } = await import('../apps/desktop/realtime/turns.mjs');
  for (const result of ['resume', 'old', 'cancel', 'revoked']) {
    const { control, state } = fixture();
    const gate = new SpeechGate();
    const turn = new AbortController();
    const capability = {
      id: 'test',
      desktop: true,
      mode: 'live',
      voice: true,
      valid: () => state.allowed,
      matches: () => true,
      waitForSpeech: (signal) => gate.wait(signal),
    };
    let now = 100;
    control.now = () => now;
    t.after(() => control.stop());
    await control.beginRealtime(capability, new AbortController().signal);
    const view = {
      at: now,
      stamp: 'a'.repeat(64),
      observationId: 'live',
      foreground: true,
      windowId: '123',
      processId: '456',
      startedAtTicks: '789',
      controls: [],
    };
    gate.start(17);
    const operation = control
      .execute(
        { action: 'press_keys', observationId: 'live', keys: ['CTRL', 'TAB'] },
        turn.signal,
        { capability, realtimeView: view },
      )
      .then(
        () => null,
        (error) => error,
      );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(state.calls.length, 0, 'No key down or release during speech');
    if (result === 'old') now += 2500;
    if (result === 'cancel') turn.abort();
    if (result === 'revoked') state.allowed = false;
    gate.finish(17);
    const error = await operation;
    assert.equal(!error, result === 'resume', result + ': ' + error?.message);
    assert.equal(
      state.calls.filter((c) => c.action === 'computer_keys').length,
      result === 'resume' ? 1 : 0,
    );
    assert.equal(control.session?.inputs.size ?? 0, 0);
    await control.stop();
  }
});

test('only an explicit successful release of all keys avoids a redundant helper', async (t) => {
  const { control, state } = fixture();
  t.after(() => control.stop());
  const native = state.bridge;
  await control.begin('Switch tabs in the owned fixture');
  for (const result of [
    { ok: true },
    { ok: true, keysReleased: false },
    { ok: true, keysReleased: 'true' },
    { ok: false, keysReleased: true },
    { ok: true, keysReleased: true },
  ]) {
    const view = await control.execute({ action: 'observe', vision: false });
    state.bridge = (command, options) =>
      command.action === 'computer_keys' ? Promise.resolve(result) : native(command, options);
    state.calls.length = 0;
    await control.execute({
      action: 'press_keys',
      observationId: view.observationId,
      keys: ['CTRL', 'TAB'],
    });
    const releases = state.calls.filter((c) => c.action === 'computer_release');
    assert.equal(releases.length, result.ok && result.keysReleased === true ? 0 : 1);
    assert.equal(control.requireSession().inputs.size, 0);
  }
});

test('Escape releases held input immediately and stop stays bounded if the native helper ignores abort', async () => {
  const f = fixture();
  f.control.cleanupTimeoutMs = 15;
  await f.control.begin('Hold a key in the owned fixture');
  const view = await f.control.execute({ action: 'observe', vision: false });
  let entered, finishNative, finishHide;
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const base = f.state.bridge;
  f.state.bridge = (command, options) => {
    if (command.action !== 'computer_keys') return base(command, options);
    f.state.calls.push(command);
    entered();
    return new Promise((resolve) => {
      finishNative = resolve;
    });
  };
  const pending = f.control.execute({
    action: 'press_keys',
    observationId: view.observationId,
    keys: ['W'],
    holdMs: 2000,
  });
  await started;
  let hides = 0;
  f.control.hideBorder = () => {
    f.state.visible = false;
    if (++hides === 1)
      return new Promise((resolve) => {
        finishHide = resolve;
      });
  };
  const stopping = f.control.stop();
  assert.equal(f.state.visible, false);
  assert.equal(f.state.registered, true, 'Escape stays armed until the hide attempt completes');
  assert.ok(
    f.state.calls.some(
      (command) => command.action === 'computer_release' && command.keys.includes('W'),
    ),
  );
  finishHide();
  const result = await Promise.race([
    stopping,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Stop hung on a native promise')), 300),
    ),
  ]);
  assert.equal(result.active, false);
  assert.equal(f.state.registered, false);
  assert.ok(f.state.calls.filter((command) => command.action === 'computer_release').length >= 2);
  finishNative({ ok: true });
  await assert.rejects(pending, /stopped/);
});

test('callback failures cannot bypass held-input cleanup and native text entry has its own release record', async () => {
  const f = fixture();
  await f.control.begin('Enter text in the owned field');
  const view = await f.control.execute({ action: 'observe', vision: false });
  const base = f.state.bridge;
  f.state.bridge = (command, options) => {
    if (command.action !== 'computer_type') return base(command, options);
    throw new Error('Synthetic native type failure');
  };
  await assert.rejects(
    f.control.execute({
      action: 'enter_text',
      targetId: view.targets[0].targetId,
      text: 'fixture',
    }),
    /Synthetic native type failure/,
  );
  assert.ok(
    f.state.calls.some(
      (command) =>
        command.action === 'computer_release' &&
        command.button === 'left' &&
        command.keys.includes('CTRL'),
    ),
  );
  const releases = f.state.calls.filter((command) => command.action === 'computer_release');
  for (const key of ['CTRL', 'SHIFT', 'L', 'HOME', 'END'])
    assert.ok(releases.some((command) => command.keys.includes(key)));
  assert.ok(releases.every((command) => command.keys.length <= 4));
  f.control.hideBorder = () => {
    f.state.visible = false;
    throw new Error('Synthetic hide failure');
  };
  f.control.unregisterEscape = () => {
    f.state.registered = false;
    throw new Error('Synthetic unregister failure');
  };
  await f.control.stop();
  assert.equal(f.state.visible, false);
  assert.equal(f.state.registered, false);
});

test('failed Escape registration cannot leave a session or an old indicator alive', async () => {
  for (const register of [
    () => false,
    () => {
      throw new Error('Synthetic registration failure');
    },
    async () => false,
  ]) {
    const f = fixture();
    f.state.visible = true;
    f.control.registerEscape = register;
    await assert.rejects(
      f.control.begin('Do not start without emergency stop'),
      /Escape emergency stop is unavailable/,
    );
    assert.equal(f.control.snapshot().active, false);
    assert.equal(f.state.visible, false);
  }
});

test('arming registration and a loading indicator cannot expose observation or concurrent ready sessions', async () => {
  for (const phase of ['registration', 'indicator']) {
    const f = fixture();
    let release, entered;
    const waiting = new Promise((resolve) => {
      entered = resolve;
    });
    if (phase === 'registration')
      f.control.registerEscape = () =>
        new Promise((resolve) => {
          release = () => resolve(true);
          entered();
        });
    else
      f.control.showBorder = () =>
        new Promise((resolve) => {
          release = () => {
            f.state.visible = true;
            resolve();
          };
          entered();
        });
    const beginning = f.control.begin('Arm safely before observing');
    await waiting;
    assert.equal(f.control.snapshot().active, false);
    await assert.rejects(f.control.execute({ action: 'observe' }), /not ready/);
    await assert.rejects(f.control.begin('Concurrent request'), /current operation/);
    assert.equal(f.state.calls.length, 0);
    release();
    assert.equal((await beginning).active, true);
    await f.control.stop();
  }
});

test('an old failed registration cannot stop a newer session', async () => {
  const f = fixture();
  let finishOld;
  f.control.registerEscape = () =>
    new Promise((resolve) => {
      finishOld = resolve;
    });
  const old = f.control.begin('Old pending task');
  await f.control.stop({ blockTurn: false });
  f.state.turn = 'owner-2';
  f.control.registerEscape = () => true;
  await f.control.begin('New owner task');
  finishOld(false);
  await assert.rejects(old, /Escape emergency stop/);
  assert.equal(f.control.snapshot().active, true);
  assert.equal(f.state.visible, true);
  await f.control.stop();
});

test('an ended or aborted owner turn cannot reuse a session or keep native input authorized', async () => {
  for (const change of ['ended', 'aborted']) {
    const f = fixture();
    let cancelled = false;
    f.control.canStart = () => !cancelled;
    await f.control.begin('Owned fixture task');
    const view = await f.control.execute({ action: 'observe', vision: false });
    let allowedDuringInput;
    const base = f.state.bridge;
    f.state.bridge = (command, options) => {
      if (command.action === 'computer_keys') allowedDuringInput = options.stillAllowed;
      return base(command, options);
    };
    await f.control.execute({
      action: 'press_keys',
      observationId: view.observationId,
      keys: ['TAB'],
    });
    assert.equal(allowedDuringInput(), true);
    if (change === 'ended') f.state.turn = 'owner-2';
    else cancelled = true;
    assert.equal(allowedDuringInput(), false);
    await assert.rejects(f.control.execute({ action: 'observe', vision: false }), /stopped/);
    await f.control.stop();
    assert.equal(f.control.snapshot().active, false);
    assert.equal(f.state.visible, false);
  }
});

test('stop during indicator startup prevents queued or late indicator activation', async () => {
  const f = fixture();
  let shown = 0;
  f.control.showBorder = async () => {
    shown++;
    f.state.visible = true;
  };
  const beginning = f.control.begin('Cancel before the indicator opens');
  await f.control.stop({ blockTurn: false });
  await assert.rejects(beginning, /indicator|cancelled/);
  assert.equal(shown, 0);
  assert.equal(f.state.visible, false);

  const late = fixture();
  late.control.cleanupTimeoutMs = 15;
  let entered, finish;
  const starting = new Promise((resolve) => {
    entered = resolve;
  });
  late.control.showBorder = () =>
    new Promise((resolve) => {
      entered();
      finish = () => {
        late.state.visible = true;
        resolve();
      };
    });
  const pending = late.control.begin('Cancel a loading indicator');
  await starting;
  await late.control.stop();
  finish();
  await assert.rejects(pending, /indicator|cancelled/);
  assert.equal(late.state.visible, false);
});

test('drag uses two fresh app targets, rejects taskbar destinations and releases the mouse when cancelled', async () => {
  const f = fixture(),
    base = f.state.bridge;
  f.state.bridge = async (...args) => {
    const value = await base(...args);
    if (value.untrustedControls)
      value.untrustedControls.push({
        id: 'destination',
        untrustedName: 'Timeline',
        x: 80,
        y: 90,
        editable: false,
      });
    return value;
  };
  f.control.pointerDuration = () => 640;
  await f.control.begin('Drag the test clip');
  const view = await f.control.execute({ action: 'observe', vision: false });
  await assert.rejects(
    f.control.execute({ action: 'drag', targetId: view.targets[0].targetId, toTargetId: 'old' }),
    /two current/,
  );
  let entered;
  const started = new Promise((resolve) => (entered = resolve)),
    normal = f.state.bridge;
  f.state.bridge = (command, options = {}) => {
    if (command.action !== 'computer_drag') return normal(command, options);
    f.state.calls.push(command);
    entered();
    return new Promise((resolve, reject) =>
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }),
    );
  };
  const pending = f.control.execute({
    action: 'drag',
    targetId: view.targets[0].targetId,
    toTargetId: view.targets[1].targetId,
  });
  await started;
  assert.equal(f.state.calls.at(-1).toControlId, 'destination');
  assert.equal(f.state.calls.at(-1).durationMs, 640);
  f.state.escape();
  await assert.rejects(pending, /stopped/);
  assert(f.state.calls.some((c) => c.action === 'computer_release' && c.button === 'left'));
});

test('observed taskbar targets retain their shell identity and origin window, without allowing keyboard input to the shell', async () => {
  const f = fixture(),
    original = f.state.bridge;
  f.state.bridge = async (args) => {
    const result = await original(args);
    if (args.action === 'computer_state') {
      result.desktopSurfaces = [
        {
          kind: 'taskbar',
          windowId: '900',
          processId: '901',
          startedAtTicks: '902',
          x: 0,
          y: 1000,
          width: 1920,
          height: 80,
        },
      ];
      result.untrustedControls.push({
        id: 'discord',
        untrustedName: 'Discord',
        x: 500,
        y: 1040,
        editable: false,
        surface: 'taskbar',
        surfaceWindowId: '900',
        surfaceProcessId: '901',
        surfaceStartedAtTicks: '902',
      });
    }
    return result;
  };
  f.control.bridge = (...args) => f.state.bridge(...args);
  await f.control.begin('Open Discord from the taskbar.');
  const view = await f.control.execute({ action: 'observe', vision: false });
  const discord = view.targets.find((t) => t.untrustedLabel === 'Discord');
  assert.equal(discord.surface, 'taskbar');
  assert.equal(view.desktop.taskbarAvailable, true);
  await f.control.execute({ action: 'click', targetId: discord.targetId });
  const clicked = f.state.calls.find((c) => c.action === 'computer_click');
  assert.equal(clicked.windowId, '900');
  assert.equal(clicked.originWindowId, '123');
  assert.equal(clicked.originProcessId, '456');
  assert.equal(clicked.surface, 'taskbar');
  const fresh = await f.control.execute({ action: 'observe', vision: false });
  await f.control.execute({
    action: 'press_keys',
    observationId: fresh.observationId,
    keys: ['TAB'],
  });
  const keys = f.state.calls.find((c) => c.action === 'computer_keys');
  assert.equal(keys.windowId, '123');
  assert.equal(keys.surface, undefined);
  await f.control.stop();
});

test('computer sessions require full access, visible emergency stop and a fresh observation before input', async () => {
  const f = fixture();
  f.state.allowed = false;
  await assert.rejects(f.control.begin('Test the owned fixture'), /Full computer access/);
  f.state.allowed = true;
  await f.control.begin('Test the owned fixture');
  assert.equal(f.state.visible, true);
  assert.equal(f.state.registered, true);
  await assert.rejects(f.control.execute({ action: 'press_keys', keys: ['A'] }), /Observe/);
  const view = await f.control.execute({ action: 'observe' });
  assert.equal(view.screenAvailable, true);
  assert.equal(JSON.stringify(view).includes('private transient'), false);
  const button = view.targets.find((entry) => entry.untrustedLabel === 'Button');
  await f.control.execute({ action: 'click', targetId: button.targetId });
  assert.deepEqual(
    f.state.calls.find((c) => c.action === 'computer_click'),
    {
      action: 'computer_click',
      windowId: '123',
      processId: '456',
      startedAtTicks: '789',
      x: 1141,
      y: 250,
      button: 'left',
      clickCount: 1,
      durationMs: 220,
    },
  );
  await assert.rejects(
    f.control.execute({ action: 'click', targetId: button.targetId }),
    /Observe/,
  );
  await f.control.stop();
  assert.equal(f.state.visible, false);
  assert.equal(f.state.registered, false);
});

test('mouse hovering passes the observed native element so its current position can be resolved again', async () => {
  const f = fixture();
  await f.control.begin('Hover the draft field');
  const view = await f.control.execute({ action: 'observe', vision: false });
  await f.control.execute({ action: 'move_pointer', targetId: view.targets[0].targetId });
  assert.equal(f.state.calls.at(-1).action, 'computer_pointer');
  assert.equal(f.state.calls.at(-1).controlId, 'field');
  assert.equal(
    f.state.calls.some((call) => call.action === 'computer_click'),
    false,
  );
  await f.control.stop();
});

test('Escape aborts held input, releases injected keys and cannot be undone by the same model turn', async () => {
  const f = fixture();
  await f.control.begin('Hold W in the owned fixture');
  const view = await f.control.execute({ action: 'observe' });
  let started;
  const beginning = new Promise((resolve) => {
    started = resolve;
  });
  const base = f.state.bridge;
  f.state.bridge = (command, { signal } = {}) => {
    if (command.action !== 'computer_keys') return base(command);
    f.state.calls.push(command);
    started();
    return new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
    );
  };
  const pending = f.control.execute({
    action: 'press_keys',
    observationId: view.observationId,
    keys: ['W'],
    holdMs: 2000,
  });
  await beginning;
  f.state.escape();
  await assert.rejects(pending, /stopped/);
  assert.ok(f.state.calls.some((c) => c.action === 'computer_release' && c.keys[0] === 'W'));
  assert.equal(f.state.visible, false);
  await assert.rejects(f.control.begin('Resume without a new owner message'), /new owner request/);
  f.state.turn = 'owner-2';
  await f.control.begin('A new explicit owner request');
  await f.control.stop();
});

test('stale targets, unsupported keys and revoked permission cannot inject input', async () => {
  const f = fixture();
  let now = 0;
  f.control.now = () => now;
  await f.control.begin('Test fixture');
  const old = await f.control.execute({ action: 'observe' });
  let fresh = await f.control.execute({ action: 'observe' });
  await assert.rejects(
    f.control.execute({ action: 'click', targetId: old.targets[0].targetId }),
    /actual targetId/,
  );
  now += 31000;
  await assert.rejects(
    f.control.execute({ action: 'click', targetId: fresh.targets[0].targetId }),
    { code: 'COMPUTER_OBSERVATION_CHANGED', inputPerformed: false },
  );
  fresh = await f.control.execute({ action: 'observe' });
  for (const keys of [['ESCAPE'], ['A', 'A'], ['COMMAND'], ['CTRL', 'SHIFT', 'ALT', 'WIN', 'A']])
    await assert.rejects(
      f.control.execute({ action: 'press_keys', observationId: fresh.observationId, keys }),
      /supported keys/,
    );
  f.state.allowed = false;
  await assert.rejects(
    f.control.execute({ action: 'scroll', observationId: fresh.observationId, amount: 1 }),
    /stopped/,
  );
  assert.equal(
    f.state.calls.filter((c) => /computer_(?:keys|click|scroll)/.test(c.action)).length,
    0,
  );
  assert.equal(f.state.visible, false);
});

test('computer vision rejects generated actions and drops bad points without losing the scene', async () => {
  let packet = {
    done: true,
    message: {
      content: JSON.stringify({
        summary: 'Owned fixture.',
        targets: [{ label: 'OK', x: 5, y: 5, role: 'button' }],
      }),
    },
  };
  const infer = computerVision({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_url, request) => {
      const body = JSON.parse(request.body);
      assert.deepEqual(body.tools, []);
      assert.equal(body.messages.at(-1).images.length, 1);
      assert.match(body.messages[0].content, /neon-green angular face, large blue cybernetic eyes/);
      return new Response(JSON.stringify(packet));
    },
  });
  const args = { png: Buffer.from('fixture pixels'), width: 10, height: 10, goal: 'Test fixture' };
  assert.equal((await infer(args)).targets.length, 1);
  packet.message.tool_calls = [{ function: { name: 'click' } }];
  await assert.rejects(infer(args), /Incomplete/);
  delete packet.message.tool_calls;
  packet.message.content = JSON.stringify({
    summary: 'Fixture.',
    targets: [
      { label: 'outside', x: 10, y: 1, role: 'button' },
      { label: 'A heading', x: 5, y: 1, role: 'heading' },
      { label: 'A field', x: 5, y: 5, role: 'field' },
    ],
  });
  assert.deepEqual(await infer(args), {
    summary: 'Fixture.',
    targets: [{ label: 'A field', x: 5, y: 5, role: 'field' }],
  });
  packet.message.content = JSON.stringify({
    summary: 'Fixture.',
    targets: null,
  });
  await assert.rejects(infer(args), /Invalid screen targets/);
});

test('Steam screenshot analysis keeps main-pane evidence separate from the requested Library row', async () => {
  const steamLibrary = { page: 'game', gameTitle: 'Alchemy Factory', launchState: 'ready' };
  const targets = [
    { label: 'Cyberpunk 2077', x: 5, y: 5, role: 'item', steamRole: 'game_row' },
    { label: 'Play', x: 7, y: 2, role: 'link', steamRole: 'play' },
  ];
  const infer = computerVision({
    url: 'http://127.0.0.1:1234',
    model: 'fixture',
    fetchImpl: async (_url, request) => {
      const body = JSON.parse(request.body);
      assert(body.format.required.includes('steamLibrary'));
      assert.match(body.messages[0].content, /large main Library details pane/);
      assert.deepEqual(body.tools, []);
      return new Response(
        JSON.stringify({
          done: true,
          message: { content: JSON.stringify({ summary: 'Steam Library', targets, steamLibrary }) },
        }),
      );
    },
  });
  const observed = await infer({
    png: Buffer.from('full monitor fixture'),
    width: 10,
    height: 10,
    goal: 'Open Steam and find Cyberpunk 2077',
    steamGame: 'Cyberpunk 2077',
  });
  assert.deepEqual(observed.steamLibrary, steamLibrary);
  assert.equal(observed.targets[0].steamRole, 'game_row');
  assert.equal(observed.targets[1].steamRole, undefined);
});

test('Steam pointer grounding uses the recognized row instead of the model’s inaccurate point', async () => {
  const { control, state } = fixture();
  const bridge = state.bridge;
  state.bridge = async (command) => {
    const result = await bridge(command);
    return command.action === 'computer_state'
      ? {
          ...result,
          executable: 'C:\\Steam\\steamwebhelper.exe',
          x: 1000,
          y: 200,
          width: 200,
          height: 100,
        }
      : result;
  };
  const fullSize = Buffer.from('full-size screen');
  const capture = control.capture;
  control.capture = async (options) => ({
    ...(await capture(options)),
    ocrPng: fullSize,
    ocrWidth: 200,
    ocrHeight: 100,
  });
  const row = (number, y) => [
    { text: 'cybermmk', x: 12, y, width: 10, height: 4 },
    { text: number, x: 24, y, width: 8, height: 4 },
  ];
  let lines = [row('2088', 28), row('2077', 38)];
  control.readSteamText = async (png) => {
    assert.equal(png, fullSize);
    return lines;
  };
  control.describe = async ({ steamGame }) => {
    assert.equal(steamGame, 'Cyberpunk 2077');
    return {
      summary: 'The game is in the list.',
      steamLibrary: { page: 'library', gameTitle: '', launchState: 'unavailable' },
      targets: [{ label: steamGame, x: 8, y: 60, role: 'item', steamRole: 'game_row' }],
    };
  };
  await control.begin('Найди сайберпанк 2077 в Steam');
  control.session.steamGame = { name: 'Cyberpunk 2077', play: false };
  try {
    const view = await control.execute({ action: 'observe' });
    const target = view.targets.find(({ steamRole }) => steamRole === 'game_row');
    assert.equal(view.window.applicationKind, 'steam');
    await control.execute({
      action: 'click',
      targetId: target.targetId,
      observationId: view.observationId,
    });
    const actual = state.calls.find(({ action }) => action === 'computer_click');
    assert.deepEqual([actual.x, actual.y], [1018, 240]);

    lines.push(row('2077', 51));
    const ambiguous = await control.execute({ action: 'observe' });
    assert(!ambiguous.targets.some(({ steamRole }) => steamRole === 'game_row'));
  } finally {
    await control.stop();
  }
});

test('a verified Steam game keeps its visible Play target when the model omits its coordinates', async () => {
  const { control, state } = fixture();
  const bridge = state.bridge;
  state.bridge = async (command) => {
    const result = await bridge(command);
    return command.action === 'computer_state'
      ? {
          ...result,
          executable: 'C:\\Steam\\steamwebhelper.exe',
          x: 1000,
          y: 200,
          width: 200,
          height: 100,
        }
      : result;
  };
  let gameTitle = 'Cyberpunk 2077';
  control.describe = async () => ({
    summary: 'The game page is open.',
    steamLibrary: { page: 'game', gameTitle, launchState: 'ready' },
    targets: [],
  });
  control.readSteamText = async () => [[{ text: 'Играть', x: 45, y: 40, width: 6, height: 10 }]];
  await control.begin('Open Cyberpunk from Steam, then launch the game');
  try {
    const verified = await control.execute({ action: 'observe' });
    assert(verified.targets.some((target) => target.steamRole === 'play'));
    gameTitle = 'Alchemy Factory';
    const other = await control.execute({ action: 'observe' });
    assert(!other.targets.some((target) => target.steamRole === 'play'));
  } finally {
    await control.stop();
  }
});

test('the REDlauncher Play caption becomes actionable when OCR matches its Windows bounds', async () => {
  const { control, state } = fixture();
  const bridge = state.bridge;
  const executable = 'C:\\Programs\\CD Projekt Red\\REDlauncher\\REDlauncher.exe';
  state.bridge = async (command) => {
    const result = await bridge(command);
    if (command.action !== 'computer_state') return result;
    return {
      ...result,
      executable,
      x: 1000,
      y: 200,
      width: 200,
      height: 100,
      untrustedControls: [
        {
          id: 'heading',
          untrustedName: 'Cyberpunk 2077',
          type: 'ControlType.Text',
          clickKind: 'text',
        },
        {
          id: 'caption',
          untrustedName: 'Играть',
          type: 'ControlType.Text',
          clickKind: 'candidate',
          x: 1040,
          y: 239,
          captionBounds: { x: 1030, y: 230, width: 34, height: 20 },
        },
      ],
    };
  };
  let x = 17;
  control.readSteamText = async () => [[{ text: 'Играть', x, y: 34, width: 6, height: 10 }]];
  control.describe = async () => {
    throw Error('Vision backend timed out');
  };
  await control.begin('Open Cyberpunk from Steam, then launch the game');
  try {
    const view = await control.execute({ action: 'observe' });
    const button = cyberpunkLauncherTarget(view, { executable });
    assert.equal(view.screenAvailable, true);
    assert.equal(button.clickKind, 'visual-caption');
    assert.equal(button.visualConfirmed, true);

    x = 65;
    const unmatched = await control.execute({ action: 'observe' });
    assert.equal(unmatched.screenAvailable, false);
    assert.equal(
      unmatched.targets.find((item) => item.untrustedLabel === 'Играть').clickKind,
      'candidate',
    );
  } finally {
    await control.stop();
  }
});

test('a text-only provider falls back to Windows controls without capturing the display', async () => {
  const { control } = fixture();
  control.visionAvailable = () => false;
  control.capture = async () => assert.fail('The text-only model must not receive an image');
  await control.begin('Test native observation');
  try {
    const view = await control.execute({ action: 'observe', vision: true });
    assert.equal(view.visionStatus, 'unavailable');
    assert.equal(view.targets[0].untrustedLabel, 'Draft');
  } finally {
    await control.stop();
  }
});

test('a visually confirmed button keeps its native identity for the final hit test', async () => {
  const { control, state } = fixture();
  const bridge = state.bridge;
  state.bridge = async (command) => {
    const result = await bridge(command);
    if (command.action === 'computer_state')
      result.untrustedControls.push({
        id: 'native-button',
        untrustedName: 'Button',
        type: 'ControlType.Button',
        clickKind: 'control',
        x: 1140,
        y: 251,
        bounds: { x: 1120, y: 234, width: 44, height: 32 },
      });
    return result;
  };
  await control.begin('Click the visible button');
  try {
    const view = await control.execute({ action: 'observe', vision: true });
    const buttons = view.targets.filter((target) => target.untrustedLabel === 'Button');
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].visualConfirmed, true);
    await control.execute({ action: 'click', targetId: buttons[0].targetId });
    assert.equal(
      state.calls.find(({ action }) => action === 'computer_click').controlId,
      'native-button',
    );
  } finally {
    await control.stop();
  }
});

test('visual search targets near a named edit or inside a translated edit use its Windows identity', async () => {
  const { control, state } = fixture();
  const bridge = state.bridge;
  const windowBounds = { x: 1000, y: 200, width: 200, height: 100 };
  state.bridge = async (command) => {
    const result = await bridge(command);
    if (command.action !== 'computer_state') return result;
    return {
      ...result,
      ...windowBounds,
      untrustedControls: [
        {
          id: 'store-search',
          untrustedName: 'Поиск по магазину',
          type: 'ControlType.Edit',
          x: 1100,
          y: 240,
          editable: true,
          bounds: { x: 1040, y: 232, width: 120, height: 16 },
        },
        {
          id: 'address',
          untrustedName: 'Адрес',
          type: 'ControlType.Edit',
          browserAddress: true,
          x: 1100,
          y: 214,
          editable: true,
          bounds: { x: 1040, y: 206, width: 120, height: 16 },
        },
        {
          id: 'search-button',
          untrustedName: 'Поиск',
          type: 'ControlType.Button',
          clickKind: 'control',
          x: 1172,
          y: 240,
          bounds: { x: 1160, y: 232, width: 24, height: 16 },
        },
      ],
    };
  };
  await control.begin('Use the fixture store search');
  try {
    for (const point of [
      { label: 'Поиск по магазину', x: 83, y: 40 },
      { label: 'Store search', x: 40, y: 40 },
    ]) {
      control.describe = async () => ({ summary: 'Store', targets: [{ ...point, role: 'field' }] });
      const view = await control.execute({ action: 'observe' });
      assert.equal(view.targets.filter((target) => target.source === 'vision').length, 0);
      const field = view.targets.find((target) => target.visualConfirmed);
      assert.equal(field.untrustedLabel, 'Поиск по магазину');
      await control.execute({ action: 'click', targetId: field.targetId });
      assert.equal(
        state.calls.findLast(({ action }) => action === 'computer_click').controlId,
        'store-search',
      );
    }
    control.describe = async () => ({
      summary: 'Store',
      targets: [{ label: 'Store search', x: 40, y: 14, role: 'field' }],
    });
    const view = await control.execute({ action: 'observe' });
    const field = view.targets.find((target) => target.source === 'vision');
    assert.ok(field);
    await control.execute({ action: 'click', targetId: field.targetId });
    const visualClick = state.calls.findLast(({ action }) => action === 'computer_click');
    assert.equal(visualClick.controlId, undefined);
    assert.deepEqual(visualClick.observedWindowBounds, windowBounds);
    assert.equal(visualClick.visualField, true);
  } finally {
    await control.stop();
  }
});

test('visual button evidence can promote the matching native caption but does not make other text clickable', async () => {
  const { state, control } = fixture();
  const bridge = state.bridge;
  state.bridge = async (command) => {
    const result = await bridge(command);
    if (command.action === 'computer_state')
      result.untrustedControls = [
        {
          id: 'heading',
          untrustedName: 'Export',
          type: 'ControlType.Text',
          clickKind: 'text',
          x: 1060,
          y: 210,
        },
        {
          id: 'caption',
          untrustedName: 'Export',
          type: 'ControlType.Text',
          clickKind: 'candidate',
          x: 1141,
          y: 250,
          captionBounds: { x: 1120, y: 234, width: 44, height: 32 },
        },
        {
          id: 'other-caption',
          untrustedName: 'Print',
          type: 'ControlType.Text',
          clickKind: 'candidate',
          x: 1150,
          y: 280,
          captionBounds: { x: 1125, y: 266, width: 60, height: 30 },
        },
      ];
    return result;
  };
  control.describe = async () => ({
    summary: 'Export controls.',
    targets: [
      { label: 'EXPORT', role: 'button', x: 70, y: 50 },
      { label: 'Print', role: 'button', x: 20, y: 50 },
    ],
  });
  await control.begin('Open the export screen and export the selected document');
  try {
    let view = await control.execute({ action: 'observe', vision: false });
    const click = (target) => control.execute({ action: 'click', targetId: target.targetId });
    await assert.rejects(click(view.targets[0]), {
      code: 'COMPUTER_TARGET_NOT_CLICKABLE',
      inputPerformed: false,
    });
    await assert.rejects(click(view.targets[1]), {
      code: 'COMPUTER_TARGET_NOT_CLICKABLE',
      inputPerformed: false,
    });
    assert.equal(
      state.calls.some(({ action }) => action === 'computer_click'),
      false,
    );
    view = await control.execute({ action: 'observe', vision: true });
    const [heading, caption, printCaption] = view.targets;
    assert.equal(heading.clickKind, 'text');
    assert.equal(printCaption.clickKind, 'candidate');
    assert.equal(caption.clickKind, 'visual-caption');
    assert.equal(caption.actionRole, 'button');
    assert.equal(
      view.targets.filter((target) => target.untrustedLabel.toLowerCase() === 'export').length,
      2,
    );
    await click(caption);
    const receipt = state.calls.find(({ action }) => action === 'computer_click');
    assert.equal(receipt.controlId, 'caption');
    assert.equal(receipt.exactLabel, 'Export');
  } finally {
    await control.stop();
  }
});

test('key input carries the observed native focus identity so a changed field cannot receive Enter', async () => {
  const f = fixture();
  const base = f.state.bridge;
  f.state.bridge = async (...args) => {
    const result = await base(...args);
    if (result.untrustedControls)
      Object.assign(result.untrustedControls[0], { focused: true, browserAddress: true });
    return result;
  };
  await f.control.begin('Submit a search in the owned fixture');
  try {
    const view = await f.control.execute({ action: 'observe', vision: false });
    assert.equal(view.targets[0].focused, true);
    assert.equal(view.targets[0].browserAddress, true);
    await f.control.execute({
      action: 'press_keys',
      keys: ['ENTER'],
      observationId: view.observationId,
    });
    assert.equal(f.state.calls.find((c) => c.action === 'computer_keys').focusedControlId, 'field');
  } finally {
    await f.control.stop();
  }
});

test('live foreground changes invalidate both pending vision and previously planned input', async () => {
  const { state, control } = fixture();
  let epoch = 0;
  control.liveObservation = true;
  control.pinObservation = async () => {
    const pinned = epoch;
    return async () => {
      if (epoch !== pinned)
        throw Object.assign(Error('Changed'), {
          code: 'COMPUTER_FOREGROUND_CHANGED',
          inputPerformed: false,
        });
    };
  };
  await control.begin('Scroll the active document');
  try {
    const stale = { code: 'COMPUTER_FOREGROUND_CHANGED', inputPerformed: false };
    const capture = control.capture;
    control.capture = async (...args) => {
      epoch += 2;
      return capture(...args);
    };
    await assert.rejects(control.execute({ action: 'observe', vision: true }), stale);
    const read = () => control.execute({ action: 'observe', vision: false });
    const scroll = ({ observationId }) =>
      control.execute({ action: 'scroll', observationId, amount: 1 });
    const view = await read();
    epoch += 2;
    await assert.rejects(scroll(view), stale);
    assert.equal(state.calls.filter((c) => c.action === 'computer_scroll').length, 0);
    await scroll(await read());
    assert.equal(state.calls.filter((c) => c.action === 'computer_scroll').length, 1);
  } finally {
    await control.stop();
  }
});

test('only verified live native samples avoid duplicate UI traversal, visual passes always recheck', async () => {
  const { state, control } = fixture();
  const original = state.bridge;
  control.liveObservation = true;
  let checked = true;
  state.bridge = async (cmd) => {
    const out = await original(cmd);
    if (cmd.action === 'computer_state') out.liveChecked = checked;
    return out;
  };
  const observations = () =>
    state.calls
      .splice(0)
      .filter((c) => c.action === 'computer_state')
      .map((c) => c.liveObservation);
  await control.begin('Read the active document');
  try {
    await control.execute({ action: 'observe', vision: false });
    assert.deepEqual(observations(), ['controls']);
    checked = false;
    await control.execute({ action: 'observe', vision: false });
    assert.deepEqual(observations(), ['controls', 'controls']);
    checked = true;
    await control.execute({ action: 'observe', vision: true });
    assert.deepEqual(observations(), ['identity', 'controls']);
    state.bridge = async (cmd) => {
      const out = await original(cmd);
      if (cmd.liveObservation === 'controls') out.windowId = '999';
      return out;
    };
    await assert.rejects(control.execute({ action: 'observe', vision: true }), {
      code: 'COMPUTER_OBSERVATION_CHANGED',
    });
  } finally {
    await control.stop();
  }
});

test('live observation never sends a protected, retargeted or ambiguous frame to vision', async () => {
  for (const change of ['before', 'after', 'window', 'duplicate']) {
    const { state, control } = fixture();
    const bridge = state.bridge;
    let sent = 0,
      captured = 0;
    const take = control.capture;
    control.capture = async (...args) => {
      captured++;
      return take(...args);
    };
    control.describe = async () => {
      sent++;
    };
    control.liveObservation = true;
    state.bridge = async (cmd) => {
      const result = await bridge(cmd);
      if (cmd.liveObservation === 'identity' && change === 'before') result.sensitive = true;
      if (cmd.liveObservation === 'controls') {
        if (change === 'after') result.sensitive = true;
        if (change === 'window') result.windowId = '999';
        if (change === 'duplicate')
          result.untrustedControls.push({ ...result.untrustedControls[0] });
      }
      return result;
    };
    await control.begin('Read the active document');
    try {
      await assert.rejects(control.execute({ action: 'observe', vision: true }), {
        code: ['before', 'after'].includes(change)
          ? 'COMPUTER_PROTECTED_INPUT'
          : 'COMPUTER_OBSERVATION_CHANGED',
      });
      assert.equal(sent, 0);
      assert.equal(captured, change === 'before' ? 0 : 1);
      assert.equal(control.session.target, null);
    } finally {
      await control.stop();
    }
  }
});

test('native model grids map once to the real portrait or landscape frame, other models keep pixels', async () => {
  for (const [model, grid] of [
    ['Qwen/Qwen3-VL-4B-Instruct', true],
    ['qwen3.5:4b', true],
    ['gemini-2.5-flash', true],
    ['holo3.1', true],
    ['qwen2.5vl', false],
    ['custom', false],
  ]) {
    const infer = computerVision({
      url: 'http://127.0.0.1:1234',
      model,
      fetchImpl: async (_url, req) => {
        assert.equal(JSON.parse(req.body).messages[0].content.includes('0–1000'), grid);
        return Response.json({
          done: true,
          message: {
            content: JSON.stringify({
              summary: 'Screen',
              targets: [
                { label: 'A', x: 500, y: 250 },
                { label: 'B', x: 1000, y: 1000 },
                { label: 'bad', x: 1100, y: 50 },
              ],
            }),
          },
        });
      },
    });
    for (const [width, height] of [
      [640, 1152],
      [1280, 720],
    ]) {
      const result = await infer({
        png: Buffer.from('fixture'),
        width,
        height,
        goal: 'Read the screen',
        signal: new AbortController().signal,
      });
      const [a, b] = result.targets;
      assert.deepEqual([a.x, a.y], grid ? [width / 2, height / 4] : [500, 250]);
      if (grid) {
        assert.deepEqual([b.x, b.y], [width - 1, height - 1]);
        assert.equal(result.targets.length, 2);
      }
    }
  }
});

test('ordinary tasks refresh the foreground after slow vision inference', async () => {
  const { state, control } = fixture();
  const original = state.bridge;
  let changed = false;
  control.describe = async () => {
    changed = true;
    return { summary: 'Old window.', targets: [] };
  };
  state.bridge = async (cmd) => {
    const view = await original(cmd);
    if (cmd.action === 'computer_state' && changed) view.windowId = '888';
    return view;
  };
  await control.begin('Read the active document');
  try {
    await assert.rejects(control.execute({ action: 'observe', vision: true }), {
      code: 'COMPUTER_OBSERVATION_CHANGED',
    });
    assert.equal(control.session.target, null);
  } finally {
    await control.stop();
  }
});

test('classic observation reuses only identical frames within one task and still renews targets', async () => {
  const { state, control } = fixture();
  const native = state.bridge,
    original = control.capture;
  let processId = '456',
    pixels = 'one',
    calls = 0,
    grabs = 0;
  state.bridge = async (command) => ({ ...(await native(command)), processId });
  control.describe = async () => ({ summary: 'Scene ' + ++calls, targets: [] });
  control.capture = async () => {
    grabs++;
    return { ...(await original()), png: Buffer.from(pixels) };
  };
  const observe = () => control.execute({ action: 'observe', vision: true });
  await control.begin('Inspect document');
  control.enableTaskObservation();
  try {
    const first = await observe(),
      second = await observe();
    assert.notEqual(first.observationId, second.observationId);
    assert.equal(first.scene, 'Scene 1');
    assert.equal(second.scene, first.scene);
    pixels = 'two';
    assert.equal((await observe()).scene, 'Scene 2');
    processId = '777';
    assert.equal((await observe()).scene, 'Scene 3');
    assert.equal(grabs, 4);
  } finally {
    await control.stop({ blockTurn: false });
  }
  await control.begin('Inspect document');
  control.enableTaskObservation();
  try {
    assert.equal((await observe()).scene, 'Scene 4');
  } finally {
    await control.stop();
  }
});

test('classic control refreshes native targets even if the visual model fails', async () => {
  const { control, state } = fixture();
  let label = 'Before',
    reads = 0;
  control.createTaskObserver = () => ({
    pin: async () => () => {},
    readState: async (command) => ({
      ...(await state.bridge(command)),
      liveChecked: true,
      untrustedControls: [{ id: String(++reads), untrustedName: label, editable: true }],
    }),
    close() {},
  });
  control.describe = async () => {
    label = 'After';
    throw Error('Vision offline');
  };
  await control.begin('Inspect document again');
  try {
    control.enableTaskObservation();
    const view = await control.execute({ action: 'observe' });
    assert.equal(view.visionStatus, 'unavailable');
    assert.equal(view.targets[0].untrustedLabel, 'After');
    assert.equal(reads, 3);
  } finally {
    await control.stop();
  }
});

test('Steam wheel uses a current list anchor and exact OCR can reveal an omitted row', async () => {
  const { control, state } = fixture();
  const bridge = state.bridge;
  const bounds = { x: 1000, y: 200, width: 200, height: 100 };
  state.bridge = async (command) => {
    const result = await bridge(command);
    return command.action === 'computer_state'
      ? { ...result, executable: 'C:\\Steam\\steamwebhelper.exe', ...bounds }
      : result;
  };
  const capture = control.capture;
  control.capture = async (options) => ({
    ...(await capture(options)),
    ocrWidth: 200,
    ocrHeight: 100,
  });
  let title = 'Other';
  control.readSteamText = async () =>
    ['Earlier', title, 'Later'].map((text, i) => [
      { text, x: 12, y: 30 + 10 * i, width: 10, height: 4 },
    ]);
  control.describe = async () => ({
    summary: 'Library',
    steamLibrary: { page: 'library', gameTitle: '', launchState: 'unavailable' },
    targets: [],
  });
  await control.begin('Launch Portal via Steam');
  control.session.steamGame = { name: 'Portal', play: true };
  try {
    const first = await control.execute({ action: 'observe' });
    assert.ok(first.steamListKey);
    const scroll = { action: 'scroll', observationId: first.observationId, amount: -3 };
    await assert.rejects(control.execute({ ...scroll, listKey: 'stale' }), {
      code: 'COMPUTER_TARGET_STALE',
    });
    await control.execute({ ...scroll, listKey: first.steamListKey });
    const calls = state.calls.filter((c) => c.action === 'computer_scroll');
    assert.equal(calls.length, 1);
    assert.deepEqual([calls[0].x, calls[0].y], [1017, 242]);
    assert.deepEqual(calls[0].observedWindowBounds, bounds);
    title = 'Portal';
    const second = await control.execute({ action: 'observe' });
    assert.notEqual(first.steamListKey, second.steamListKey);
    assert.ok(
      second.targets.some((t) => t.steamRole === 'game_row' && t.untrustedLabel === 'Portal'),
    );
  } finally {
    await control.stop();
  }
});

test('anchored filter pairs a localized Steam placeholder with the unnamed native edit and enters in one observation', async () => {
  const { control, state } = fixture();
  let frames = 0;
  const capture = control.capture;
  control.capture = async (opts) => {
    frames++;
    return capture(opts);
  };
  const bridge = state.bridge;
  state.bridge = async (cmd) => {
    const value = await bridge(cmd);
    if (cmd.action !== 'computer_state') return value;
    return {
      ...value,
      executable: 'C:\\Steam\\steamwebhelper.exe',
      x: 1000,
      y: 200,
      width: 200,
      height: 100,
      untrustedControls: [
        {
          id: 'filter',
          untrustedName: '',
          type: 'ControlType.Edit',
          x: 1025,
          y: 221,
          bounds: { x: 1006, y: 217, width: 38, height: 8 },
          editable: true,
        },
      ],
    };
  };
  control.readSteamText = async () => [];
  control.describe = async () => ({
    summary: 'Library',
    steamLibrary: { page: 'library', gameTitle: '', launchState: 'unavailable' },
    targets: [{ label: 'Suche', role: 'field', steamRole: 'library_search', x: 12, y: 21 }],
  });
  await control.begin('Launch Portal 2 via Steam');
  control.session.steamGame = { name: 'Portal 2', play: true };
  try {
    const view = await control.execute({ action: 'observe' });
    const filter = view.targets.find((t) => t.steamRole === 'library_search');
    assert.equal(filter.editable, true);
    await control.execute({
      action: 'enter_text',
      targetId: filter.targetId,
      observationId: view.observationId,
      text: 'Portal 2',
    });
    assert.equal(frames, 1);
    assert.deepEqual(
      state.calls
        .filter((c) => ['computer_click', 'computer_type'].includes(c.action))
        .map((c) => [c.action, c.controlId, c.text]),
      [['computer_type', 'filter', 'Portal 2']],
    );
  } finally {
    await control.stop();
  }
});
test(
  'pointer path accepts only current controls and one frame for the whole gesture',
  { skip: process.platform !== 'win32' },
  async () => {
    const { control, state } = fixture();
    const bridge = state.bridge;
    state.bridge = async (cmd) => {
      const value = await bridge(cmd);
      if (cmd.action !== 'computer_state') return value;
      return { ...value, x: 1000, y: 200, width: 200, height: 100, untrustedControls: [] };
    };
    let frames = 0;
    control.describe = async () => {
      frames++;
      return {
        summary: 'Shapes',
        targets: ['A', 'B', 'C'].map((label, i) => ({
          label,
          role: 'button',
          x: i * 15 + 10,
          y: 15 + i * 12,
        })),
      };
    };
    await control.begin('Draw and select on the canvas');
    try {
      for (const action of ['click', 'move_pointer', 'drag']) {
        const { observationId, targets } = await control.execute({ action: 'observe' });
        const [a, b, c] = targets.map((t) => t.targetId);
        const step = {
          action,
          observationId,
          targetId: a,
          pathTargetIds: action === 'drag' ? [b] : [b, c],
          ...(action === 'drag' && { button: 'right', toTargetId: c }),
        };
        await assert.rejects(
          control.execute({ ...step, pathTargetIds: ['old'] }),
          /current targets/,
        );
        await assert.rejects(control.execute({ ...step, observationId: 'stale' }), {
          code: 'COMPUTER_OBSERVATION_CHANGED',
        });
        await assert.rejects(
          control.execute({ ...step, pathTargetIds: Array(9).fill(b) }),
          /Invalid pointer path/,
        );
        if (action === 'click') {
          await assert.rejects(control.execute({ ...step, pathTargetIds: [a] }), /distinct/);
          await assert.rejects(
            control.execute({ ...step, button: 'right' }),
            /Invalid pointer path/,
          );
        }
        await control.execute(step);
      }
      const sent = state.calls.filter((c) => c.pointerPath);
      assert.equal(frames, 3);
      assert.equal(sent.length, 3);
      assert.deepEqual(
        sent[0].pointerPath.map((p) => p.label),
        ['A', 'B', 'C'],
      );
      assert.equal(sent[2].button, 'right');
      assert.equal(sent[2].pointerPath.length, 3);
      assert.equal(control.session.steps, 5);
      assert.ok(state.calls.some((c) => c.action === 'computer_release' && c.button === 'right'));
    } finally {
      await control.stop();
    }
  },
);

test('fullscreen observation propagates pointer confinement and guarded keyboard navigation', async () => {
  const { control, state } = fixture();
  const base = state.bridge;
  state.bridge = async (cmd) => ({
    ...(await base(cmd)),
    fullscreen: true,
    pointerConfined: true,
    keysReleased: true,
  });
  await control.begin('Navigate the menu.');
  try {
    const view = await control.execute({ action: 'observe' });
    assert.equal(view.window.pointerConfined, true);
    await control.execute({
      action: 'press_keys',
      keys: ['DOWN'],
      observationId: view.observationId,
      keyboardNavigation: true,
    });
    assert.equal(state.calls.find((c) => c.action === 'computer_keys').keyboardNavigation, true);
  } finally {
    await control.stop();
  }
});

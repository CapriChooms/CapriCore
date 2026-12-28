import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { registerScreenIpc } from '../apps/desktop/main/screen-ipc.mjs';
import { ScreenCapturePolicy } from '../apps/desktop/screen-capture-policy.mjs';
import { ScreenWatch } from '../apps/desktop/renderer/screen-watch.mjs';
import { diagnosticState } from '../apps/desktop/diagnostics/state.mjs';
import { createIpcHandler } from '../apps/desktop/main/ipc.mjs';
import { mkdtempDisposableSync, mkdirSync, copyFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { root } from '../packages/runtime/src/host/paths.mjs';

test('a transient capture failure can retry once with the same grant and deadline, never a denial', async (t) => {
  const handlers = new Map();
  const frame = { url: 'capri://desktop/index.html' };
  let now = 100;
  const capturePolicy = new ScreenCapturePolicy({
    now: () => now,
    ownerFrame: () => frame,
    sources: async () => [{ id: 'screen:7:0', display_id: '7', name: 'private monitor' }],
  });
  registerScreenIpc((name, fn) => handlers.set(name, fn), {
    capturePolicy,
    screenPreviews: new Map(),
  });
  const [source] = await capturePolicy.discover();
  const prepare = handlers.get('capri:screen-watch-prepare');
  const options = { sourceId: source.id, durationMs: 30000 };
  const calls = [];
  const request = {
    frame,
    securityOrigin: 'capri://desktop',
    userGesture: true,
    videoRequested: true,
    audioRequested: false,
  };
  const previous = globalThis.document;
  globalThis.document = { createElement: () => ({}) };
  t.after(() => {
    globalThis.document = previous;
    delete navigator.mediaDevices;
    capturePolicy.stop();
  });
  let failure = 'NotReadableError';
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      async getDisplayMedia(constraints) {
        calls.push(constraints);
        let selected;
        await capturePolicy.consume(request, (result) => {
          selected = result.video?.id;
        });
        assert.equal(selected, 'screen:7:0');
        if (failure) {
          now += 80;
          const name = failure;
          failure = null;
          throw new DOMException('private device information', name);
        }
        return { getAudioTracks: () => [], getVideoTracks: () => [{}], getTracks: () => [] };
      },
    },
  });
  const watch = new ScreenWatch({
    api: {
      prepareScreenWatch: prepare,
      stopScreenWatch: async (id, failure) =>
        handlers.get('capri:screen-watch-stop')({ id, failure }),
    },
    video: { pause() {}, play() {}, videoWidth: 100, videoHeight: 100 },
    onChange() {},
    onError() {},
  });
  watch.tick = () => {};
  assert.equal(await watch.start(options), true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], { audio: false, video: true });
  assert.equal(capturePolicy.capture.expiresAt, 30100);
  assert.equal(
    capturePolicy.diagnostics().lastWatchFailure.code,
    'CAPRI_SCREEN_WATCH_CAPTURE_NOT_READABLE',
  );
  const retry = { ...options, retryId: watch.run.id };
  assert.throws(() => prepare(retry));
  watch.stop();
  assert.throws(() => prepare(retry));
  const nextDeadline = now + options.durationMs;
  failure = 'AbortError';
  assert.equal(await watch.start(options), true);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.at(-1), { audio: false, video: true });
  assert.equal(capturePolicy.capture.expiresAt, nextDeadline);
  assert.equal(
    capturePolicy.diagnostics().lastWatchFailure.code,
    'CAPRI_SCREEN_WATCH_CAPTURE_ABORTED',
  );
  watch.stop();
  failure = 'NotAllowedError';
  assert.equal(await watch.start(options), false);
  assert.equal(calls.length, 5);
  assert.equal(capturePolicy.capture, null);
});

test('screen diagnostics retain the most recent failure even after a new observation starts', async () => {
  let now = 500;
  const handlers = new Map();
  const capturePolicy = new ScreenCapturePolicy({
    now: () => now,
    sources: async () => [{ id: 'window:7:0', name: 'private window title' }],
  });
  registerScreenIpc((name, fn) => handlers.set(name, fn), {
    capturePolicy,
    screenPreviews: new Map(),
  });
  const start = handlers.get('capri:screen-watch-prepare');
  assert.throws(() => start({ sourceId: 'private stale token' }), /available screen source/);
  assert.deepEqual(diagnosticState(capturePolicy.diagnostics()).lastWatchStart, {
    code: 'CAPRI_SCREEN_WATCH_SELECTION_UNAVAILABLE',
    timestampMs: 500,
  });
  const [source] = await capturePolicy.discover();
  now = 600;
  const { id } = start({ sourceId: source.id });
  const diagnostics = diagnosticState(capturePolicy.diagnostics());
  assert.deepEqual(diagnostics.lastWatchStart, {
    code: 'CAPRI_SCREEN_WATCH_ARMED',
    timestampMs: 600,
  });
  assert.deepEqual(diagnostics.lastWatchFailure, {
    code: 'CAPRI_SCREEN_WATCH_SELECTION_UNAVAILABLE',
    captureStep: 'prepare',
    captureType: 'unknown',
    timestampMs: 500,
  });
  assert.doesNotMatch(JSON.stringify(diagnostics), /private|window:7:0/u);

  const stop = handlers.get('capri:screen-watch-stop');
  const failure = { stage: 'capture', name: 'NotReadableError', detail: 'private device detail' };
  stop({ id: randomUUID(), failure });
  assert.equal(capturePolicy.diagnostics().lastWatchStart.code, 'CAPRI_SCREEN_WATCH_ARMED');
  assert.equal(capturePolicy.capture.id, id);
  now = 601;
  stop({ id, failure });
  const failed = diagnosticState(capturePolicy.diagnostics());
  assert.equal(capturePolicy.capture, null);
  assert.equal(failed.lastStop.reason, 'failed');
  assert.deepEqual(failed.lastWatchStart, {
    code: 'CAPRI_SCREEN_WATCH_CAPTURE_NOT_READABLE',
    timestampMs: 601,
  });
  assert.deepEqual(failed.lastWatchFailure, {
    ...failed.lastWatchStart,
    captureStep: 'capture',
    captureType: 'window',
  });
  assert.doesNotMatch(JSON.stringify(failed), /private|window:7:0/u);

  now = 700;
  const replacement = start({ sourceId: source.id });
  now = 701;
  stop({ id: replacement.id, failure: { stage: 'sample', name: 'private sample error' } });
  const sampling = diagnosticState(capturePolicy.diagnostics());
  assert.equal(sampling.lastWatchStart.code, 'CAPRI_SCREEN_WATCH_ARMED');
  assert.deepEqual(sampling.lastWatchFailure, {
    code: 'CAPRI_SCREEN_WATCH_UPDATE_FAILED',
    captureStep: 'sample',
    captureType: 'window',
    timestampMs: 701,
  });
  assert.doesNotMatch(JSON.stringify(sampling), /private|window:7:0/u);
});

test('a delayed observation stop remains bound to its own capture ID', () => {
  const handlers = new Map(),
    released = [];
  registerScreenIpc((name, fn) => handlers.set(name, fn), {
    capturePolicy: { capture: { mode: 'watch', id: 'new' }, release: (id) => released.push(id) },
  });
  handlers.get('capri:screen-watch-stop')('old');
  assert.deepEqual(released, ['old']);
});

test('only completing the active one-shot capture triggers its observation cue', () => {
  const handlers = new Map();
  const screenPreviews = new Map();
  let cues = 0;
  const capturePolicy = {
    capture: {
      id: 'lease',
      mode: 'watch',
      phase: 'capturing',
      expiresAt: Date.now() + 60000,
      nativeId: 'window:1',
      label: 'Fixture',
    },
    release() {
      this.capture = null;
    },
  };
  registerScreenIpc((name, fn) => handlers.set(name, fn), {
    capturePolicy,
    screenPreviews,
    onCapture: () => cues++,
  });
  const finish = handlers.get('capri:screen-finish');
  assert.throws(() => finish('lease'), /No active selected-source capture/);
  capturePolicy.capture.mode = 'one-shot';
  assert.throws(() => finish('other-lease'), /No active selected-source capture/);
  capturePolicy.capture.expiresAt = Date.now() - 1;
  assert.throws(() => finish('lease'), /No active selected-source capture/);
  capturePolicy.capture.expiresAt = Date.now() + 60000;
  assert.equal(cues, 0);
  const preview = finish('lease');
  assert.equal(screenPreviews.get(preview.id), preview);
  assert.equal(cues, 1);
  assert.throws(() => finish('lease'), /No active selected-source capture/);
  assert.equal(cues, 1);
});

test('all-monitor frames are available only to the exact companion main frame', () => {
  const handlers = new Map();
  const mainFrame = { url: 'capri://desktop/index.html' };
  const settingsFrame = { url: 'capri://desktop/settings.html' };
  const owner = { isDestroyed: () => false, webContents: { mainFrame } };
  const settings = { isDestroyed: () => false, webContents: { mainFrame: settingsFrame } };
  const handle = createIpcHandler(
    { handle: (name, fn) => handlers.set(name, fn) },
    {
      getWindow: () => owner,
      url: mainFrame.url,
      getSettingsWindow: () => settings,
      settingsUrl: settingsFrame.url,
    },
  );
  const requests = [];
  registerScreenIpc(handle, {
    capturePolicy: { monitorFrames: (id, frame) => requests.push({ id, frame }) },
  });
  const read = handlers.get('capri:screen-monitor-frames');
  assert.throws(
    () => read({ sender: owner.webContents, senderFrame: { ...mainFrame } }, 'lease'),
    /Untrusted IPC sender/,
  );
  assert.throws(
    () => read({ sender: settings.webContents, senderFrame: settingsFrame }, 'lease'),
    /unavailable to settings/,
  );
  read({ sender: owner.webContents, senderFrame: mainFrame }, 'lease');
  assert.deepEqual(requests, [{ id: 'lease', frame: mainFrame }]);
});

test('a clean installation supplies the bundled screenshot cue without a private data/sounds folder', () => {
  using temporary = mkdtempDisposableSync(path.join(tmpdir(), 'capri-screen-sound-'));
  const folder = temporary.path;
  mkdirSync(path.join(folder, 'assets/default'), { recursive: true });
  const bundled = path.join(folder, 'assets/default/screenshot-capture.mp3');
  copyFileSync(path.join(root, 'assets/default/screenshot-capture.mp3'), bundled);
  const handlers = new Map();
  registerScreenIpc((name, handler) => handlers.set(name, handler), { root: folder });
  assert.deepEqual(Buffer.from(handlers.get('capri:clip-sound')()), readFileSync(bundled));
  const clip = path.join(folder, 'assets/default/clip-saved.mp3');
  copyFileSync(path.join(root, 'assets/default/clip-saved.mp3'), clip);
  assert.deepEqual(Buffer.from(handlers.get('capri:clip-sound')('video')), readFileSync(clip));
  assert.notDeepEqual(readFileSync(clip), readFileSync(bundled));
});

test('screen IPC checks the current capture lease and conversation availability on every request', () => {
  const handlers = new Map();
  let available = true;
  const capturePolicy = {
    capture: {
      id: 'lease',
      mode: 'watch',
      phase: 'capturing',
      expiresAt: Date.now() + 60000,
      nativeId: 'window:1',
      label: 'Fixture',
    },
  };
  const previews = new Map();
  registerScreenIpc((name, fn) => handlers.set(name, fn), {
    capturePolicy,
    screenPreviews: previews,
    canSubmit: () => available,
    submitSnapshot: (value) => value,
  });
  const ask = handlers.get('capri:screen-watch-ask');
  const input = { captureId: 'lease', id: randomUUID(), text: 'Describe this.' };
  const accepted = ask(input);
  assert.equal(previews.get(accepted.previewId).source.kind, 'window');
  Object.assign(capturePolicy.capture, {
    allMonitors: true,
    nativeId: 'screen:0:0',
    label: 'All monitors',
  });
  const mosaic = ask({ ...input, id: randomUUID() });
  assert.equal(previews.get(mosaic.previewId).source.kind, 'monitors');
  assert.equal(previews.get(mosaic.previewId).source.label, 'All monitors');
  available = false;
  assert.throws(() => ask(input), /conversation is busy/);
  available = true;
  capturePolicy.capture.expiresAt = Date.now() - 1;
  assert.throws(() => ask(input), /Screen access is off/);
  capturePolicy.capture = null;
  assert.throws(() => ask(input), /Screen access is off/);
  assert.equal(previews.size, 2);
});

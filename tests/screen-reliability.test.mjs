// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { ScreenWatch, waitForScreenFrame } from '../apps/desktop/renderer/screen-watch.mjs';
import { screenFrameCanvas, screenPng } from '../apps/desktop/renderer/screen-mosaic.mjs';
import { registerScreenIpc } from '../apps/desktop/main/screen-ipc.mjs';
import { CompanionActions } from '../apps/desktop/companion-actions.mjs';
import {
  ScreenPanel,
  screenImageWarning,
  screenObservationText,
} from '../apps/desktop/renderer/screen-panel.mjs';
import { screenFormState } from '../apps/desktop/main/screen-form-state.mjs';
import { ScreenCapturePolicy } from '../apps/desktop/screen-capture-policy.mjs';
import { diagnosticState } from '../apps/desktop/diagnostics/state.mjs';

test('detailed screen frames keep 1080p and oversized PNGs fall back to the background size', async (t) => {
  const previous = globalThis.document;
  const encoded = [];
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({ drawImage() {} }),
      toBlob(resolve) {
        encoded.push([this.width, this.height]);
        resolve({ size: this.width > 1280 ? 4 * 1024 * 1024 : 123 });
      },
    }),
  };
  t.after(() => (globalThis.document = previous));
  const detailed = screenFrameCanvas({}, 2560, 1440, true);
  assert.deepEqual([detailed.width, detailed.height], [1920, 1080]);
  assert.equal((await screenPng(detailed)).size, 123);
  assert.deepEqual(encoded, [
    [1920, 1080],
    [1280, 720],
  ]);
  const portrait = screenFrameCanvas({}, 1080, 1920, false);
  assert.deepEqual([portrait.width, portrait.height], [405, 720]);
});

test('an unsupported-image warning survives settings IPC and is announced once without a capture error', (t) => {
  const warning = 'The active model cannot read images or video frames.';
  const element = { textContent: '', dataset: {} },
    announcements = [];
  const previousDocument = globalThis.document;
  globalThis.document = { getElementById: () => element };
  t.after(() => (globalThis.document = previousDocument));
  const panel = {
    ui: { text: (text) => text },
    onError: (message) => announcements.push(message),
    onFormChange() {},
    observationStatus: ScreenPanel.prototype.observationStatus,
  };
  const state = { active: true, analysing: false, error: null, warning, changed: true };
  ScreenPanel.prototype.observation.call(panel, state);
  ScreenPanel.prototype.observation.call(panel, { ...state });
  assert.deepEqual(announcements, [warning]);
  assert.equal(element.textContent, warning);
  assert.equal(element.dataset.severity, 'warning');
  const form = screenFormState({
    sources: [],
    sourceId: '',
    status: panel.observationStatus(),
    active: true,
    ready: true,
    busy: false,
    canAsk: false,
    interval: 15,
    duration: 10,
    warning,
  });
  assert.equal(form.error, null);
  assert.equal(form.warning, warning);
  assert.equal(screenObservationText(panel.ui, form.status), warning);
  assert.throws(() => screenFormState({ ...form, warning: 'Raw private provider detail' }));
});

test('only safe image-capability messages become warnings across the renderer boundary', () => {
  const message = 'The active model cannot read images or video frames.';
  assert.equal(
    screenImageWarning(
      new Error("Error invoking remote method 'capri:screen-ask': Error: " + message),
    ),
    message,
  );
  for (const other of [
    'API provider returned HTTP 403.',
    'Connection timed out.',
    message + ' private detail',
  ])
    assert.equal(screenImageWarning(other), null);
});

function watching(t, api = {}) {
  const errors = [],
    calls = [];
  const watch = new ScreenWatch({
    api: {
      screenWatchSample: async () => ({ active: true, analyse: true }),
      screenWatchFrame: async (value) => calls.push(value),
      stopScreenWatch: async (id, failure) => calls.push({ stop: id, ...(failure && { failure }) }),
      ...api,
    },
    video: { pause() {}, srcObject: {}, hidden: false },
    onChange() {},
    onError: (message) => errors.push(message),
  });
  let tracksStopped = 0;
  const run = (watch.run = {
    id: 'lease',
    ready: true,
    sequence: 0,
    canvas: {
      getContext: () => ({
        drawImage() {},
        getImageData: () => ({ data: new Uint8Array(64 * 36 * 4) }),
      }),
    },
    stream: { getTracks: () => [{ stop: () => tracksStopped++ }] },
  });
  watch.image = async () => new Uint8Array([1]);
  const tick = async () => {
    clearTimeout(run.timer);
    await watch.tick(run);
    clearTimeout(run.timer);
  };
  t.after(() => watch.stop(false));
  return { watch, run, errors, calls, tick, stopped: () => tracksStopped };
}

test('starting observation requests frames without a hard frame-rate ceiling', async (t) => {
  const video = { pause() {}, async play() {}, videoWidth: 640, videoHeight: 480 };
  const track = { stop() {}, addEventListener() {} };
  const stream = {
    getAudioTracks: () => [],
    getVideoTracks: () => [track],
    getTracks: () => [track],
  };
  const priorDocument = globalThis.document;
  const priorDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  let unreadable = true;
  const requests = [];
  globalThis.document = { createElement: () => ({}) };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      async getDisplayMedia({ audio, video: constraints }) {
        assert.equal(audio, false);
        requests.push(constraints);
        if (typeof constraints.frameRate === 'object' && 'max' in constraints.frameRate)
          throw new DOMException('Capture device could not start', 'NotReadableError');
        if (constraints !== true) assert.equal(constraints.frameRate, 5);
        if (unreadable) throw new DOMException('Private capture device detail', 'NotReadableError');
        return stream;
      },
    },
  });
  t.after(() => {
    globalThis.document = priorDocument;
    if (priorDevices) Object.defineProperty(navigator, 'mediaDevices', priorDevices);
    else delete navigator.mediaDevices;
  });
  const errors = [];
  const stopped = [];
  const watch = new ScreenWatch({
    api: {
      prepareScreenWatch: async () => ({ id: 'selected-window' }),
      stopScreenWatch: async (id, failure) => stopped.push({ id, failure }),
      releaseScreen: async () => {},
    },
    video,
    onChange() {},
    onError: (message) => errors.push(message),
  });
  watch.tick = async () => {};
  t.after(() => watch.stop());
  await watch.start({ sourceId: 'source' });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].frameRate, 5);
  assert.equal(requests[1], true);
  assert.equal(watch.run, null);
  assert.deepEqual(stopped, [
    { id: 'selected-window', failure: { stage: 'capture', name: 'NotReadableError' } },
  ]);
  assert.deepEqual(errors.splice(0), [
    'The selected source could not be observed. Choose it again.',
  ]);

  unreadable = false;
  await watch.start({ sourceId: 'source' });
  assert.equal(requests.length, 3);
  assert.equal(requests[2].frameRate, 5);
  assert.deepEqual(errors, []);
  assert.equal(watch.run?.id, 'selected-window');
  assert.equal(watch.run?.ready, true);
  assert.equal(video.srcObject, stream);

  watch.stop(false);
  video.play = async () => {
    track.readyState = 'ended';
  };
  assert.equal(await watch.start({ sourceId: 'source' }), false);
  assert.equal(watch.run, null);
  assert.equal(stopped.at(-1).failure.stage, 'stream');
});

test('a transient screen frame or IPC failure retries the same grant without stopping observation', async (t) => {
  const f = watching(t);
  f.watch.image = async () => {
    throw new Error('One dropped frame');
  };
  await f.tick();
  assert.equal(f.watch.run, f.run);
  assert.equal(f.stopped(), 0);
  assert.equal(f.run.failures, 1);
  assert.deepEqual(f.errors, ['A screen update was skipped. Retrying later.']);
  f.watch.image = async () => new Uint8Array([2]);
  await f.tick();
  assert.equal(f.run.failures, 0);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].captureId, 'lease');
  assert.equal(f.calls[0].sequence, 0);
  f.watch.api.screenWatchSample = async () => {
    throw new Error('Temporary IPC failure');
  };
  await f.tick();
  assert.equal(f.watch.run, f.run);
  assert.equal(f.run.failures, 1);
});

test('three consecutive screen failures stop the stream instead of retrying forever', async (t) => {
  const f = watching(t, {
    screenWatchFrame: async () => {
      throw new Error('Persistent failure');
    },
  });
  await f.tick();
  await f.tick();
  await f.tick();
  assert.equal(f.watch.run, null);
  assert.equal(f.stopped(), 1);
  assert.deepEqual(f.calls, [{ stop: 'lease', failure: { stage: 'sample' } }]);
  assert.equal(f.errors.at(-1), 'Screen observation stopped. Select the source again.');
});

test('revoked capture and a late sample never transmit pixels or revive observation', async (t) => {
  const f = watching(t, { screenWatchSample: async () => ({ active: false, analyse: true }) });
  await f.tick();
  assert.equal(f.watch.run, null);
  assert.equal(f.stopped(), 1);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.errors, []);
  let finish;
  const g = watching(t, {
    screenWatchSample: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  const pending = g.tick();
  g.watch.stop();
  finish({ active: true, analyse: true });
  await pending;
  assert.equal(g.watch.run, null);
  assert.deepEqual(g.calls, [{ stop: 'lease' }]);
  assert.deepEqual(g.errors, []);
});

test('screen sample IPC distinguishes a revoked grant from an unchanged active scene', async () => {
  const handlers = new Map();
  let active = true,
    samples = 0;
  registerScreenIpc((name, handler) => handlers.set(name, handler), {
    capturePolicy: { checkActive: async () => active },
    screenObservation: {
      sample: () => {
        samples++;
        return { analyse: false };
      },
    },
  });
  const sample = handlers.get('capri:screen-watch-sample');
  assert.deepEqual(await sample({ captureId: 'lease' }), { active: true, analyse: false });
  active = false;
  assert.deepEqual(await sample({ captureId: 'lease' }), { active: false, analyse: false });
  assert.equal(samples, 1);
});

test('repeated requests to enable active observation cannot open a picker or interrupt its source', async () => {
  let active = true,
    proposed = 0;
  const host = {
    settings: () => ({ screenObservation: active }),
    requestSetting: async () => {
      proposed++;
      return { ok: false, needsApproval: true };
    },
  };
  const request = () =>
    CompanionActions.prototype.execute.call(host, 'settings_control', 'request', {
      action: 'request',
      setting: 'screenObservation',
      value: true,
    });
  for (let i = 0; i < 3; i++) {
    const result = await request();
    assert.equal(result.ok, true);
    assert.equal(result.alreadyEnabled, true);
    assert.equal(result.needsApproval, false);
    assert.equal(result.captureStarted, false);
  }
  assert.equal(proposed, 0);
  active = false;
  const result = await request();
  assert.equal(proposed, 1);
  assert.equal(result.needsApproval, true);
  assert.equal(result.effect, 'open_screen_picker');
  assert.equal(result.captureStarted, false);
});

test('fresh-frame waiting releases callbacks on success and timeout', async () => {
  let callback,
    cancelled = 0;
  const video = {
    requestVideoFrameCallback(fn) {
      callback = fn;
      return 1;
    },
    cancelVideoFrameCallback(id) {
      assert.equal(id, 1);
      cancelled++;
    },
  };
  const pending = waitForScreenFrame(video, 100);
  callback();
  await pending;
  await assert.rejects(waitForScreenFrame(video, 1), /fresh screen frame/);
  assert.equal(cancelled, 2);
});

test('transient grabFrame failure waits for a fresh frame and cannot revive a revoked stream', async (t) => {
  const previousDocument = globalThis.document,
    previousCapture = globalThis.ImageCapture;
  t.after(() => {
    globalThis.document = previousDocument;
    globalThis.ImageCapture = previousCapture;
  });
  let nextFrame,
    drawn = 0;
  globalThis.ImageCapture = class {
    grabFrame() {
      return Promise.reject(new DOMException('temporary', 'UnknownError'));
    }
  };
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        drawImage() {
          drawn++;
        },
      }),
      toBlob(fn) {
        fn(new Blob([new Uint8Array([1, 2, 3])]));
      },
    }),
  };
  const video = {
    videoWidth: 800,
    videoHeight: 600,
    requestVideoFrameCallback(fn) {
      nextFrame = fn;
      return 1;
    },
    cancelVideoFrameCallback() {},
    pause() {},
  };
  const watch = new ScreenWatch({ api: {}, video, onChange() {}, onError() {} });
  const run = (watch.run = {
    ready: true,
    stream: { getVideoTracks: () => [{}], getTracks: () => [] },
  });
  const frame = watch.image(run);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(drawn, 0);
  nextFrame();
  assert.deepEqual(await frame, new Uint8Array([1, 2, 3]));
  const revoked = watch.image(run);
  await new Promise((resolve) => setImmediate(resolve));
  watch.stop(false);
  nextFrame();
  await assert.rejects(revoked, /off/);
  assert.equal(drawn, 1);
});

test('one Wayland option reaches Settings, and only explicit selection and Start arm observation', async (t) => {
  const old = globalThis.document;
  t.after(() => (globalThis.document = old));
  const controls = {
    'screen-source': {
      value: '',
      options: [],
      replaceChildren() {
        this.options = [];
        this.value = '';
      },
      append(option) {
        this.options.push(option);
      },
    },
  };
  globalThis.document = {
    getElementById: (id) => (controls[id] ??= { value: '30', reportValidity: () => true }),
    createElement: () => ({ dataset: {} }),
  };
  const handlers = new Map();
  const capturePolicy = new ScreenCapturePolicy({
    wayland: true,
    sources: async () => [{ id: 'window:531:0', name: 'Private title' }],
  });
  t.after(() => capturePolicy.clear());
  registerScreenIpc((key, fn) => handlers.set(key, fn), {
    capturePolicy,
    screenPreviews: new Map(),
  });
  const panel = Object.assign(Object.create(ScreenPanel.prototype), {
    ui: { text: (key) => key },
    api: { screenSources: handlers.get('capri:screen-sources'), setScreenSettings: async () => {} },
    panel: { hidden: true },
    ready: true,
    busy: false,
    generation: 1,
    clear() {},
    onFormChange() {},
    watch: { stop() {}, start: handlers.get('capri:screen-watch-prepare') },
  });
  const form = screenFormState(await panel.formCommand({ action: 'state' }));
  const options = form.sources.filter((s) => s.id);
  assert.equal(options.length, 1);
  assert.equal(form.sourceId, '');
  assert.equal(capturePolicy.recordSourcesShown(form.discoveryRevision, options.length), true);
  await panel.formCommand({ action: 'start' });
  assert.equal(capturePolicy.capture, null);
  await panel.formCommand({ action: 'select', sourceId: options[0].id });
  assert.equal(capturePolicy.capture, null);
  await panel.formCommand({ action: 'start', sourceId: options[0].id });
  assert.equal(capturePolicy.capture.phase, 'armed');
  const report = diagnosticState(capturePolicy.diagnostics());
  assert.equal(report.lastDiscovery.discoveryStep, 'settings');
  assert.equal(report.lastDiscovery.shownCount, 1);
  assert.equal(report.lastDiscovery.captureType, 'window');
  assert.doesNotMatch(JSON.stringify(report), /531:0|Private title|discoveryRevision/);
});

test('Settings refresh selects only an explicitly chosen portal session and does not restore the old ID', async (t) => {
  const old = globalThis.document;
  const select = {
    value: '',
    replaceChildren() {
      this.options = [];
      this.value = '';
    },
    append(option) {
      this.options.push(option);
    },
  };
  globalThis.document = {
    getElementById: (id) => (id === 'screen-source' ? select : {}),
    createElement: () => ({ dataset: {} }),
  };
  t.after(() => (globalThis.document = old));
  const option = { id: 'opaque', label: 'PipeWire', type: 'window' };
  const panel = Object.assign(Object.create(ScreenPanel.prototype), {
    ui: { text: (key) => key },
    api: { screenSources: async () => ({ sources: [option] }) },
    panel: { hidden: true },
    watch: { stop() {} },
    generation: 1,
    clear() {},
    watchControls() {},
    formState() {
      return select.value;
    },
  });
  const refresh = (sourceId) => panel.formCommand({ action: 'refresh', sourceId });
  assert.equal(await refresh(''), '', 'an ordinary single entry still needs selection');
  option.portal = true;
  assert.equal(await refresh(''), 'opaque');
  option.id = 'replacement';
  assert.equal(await refresh('opaque'), 'replacement');
  option.portal = false;
  option.id = 'different';
  assert.equal(await refresh('replacement'), '');
});

test('local text-only models block observation before picking a source and keep screenshots available', async (t) => {
  const controls = {};
  const old = globalThis.document;
  globalThis.document = {
    getElementById: (id) => (controls[id] ??= { value: 'monitor', dataset: {} }),
  };
  t.after(() => (globalThis.document = old));
  const panel = Object.assign(Object.create(ScreenPanel.prototype), {
    ui: { text: (key) => key },
    ready: true,
    watch: {},
    onFormChange() {},
  });
  const warnings = [];
  panel.onError = (text) => warnings.push(text);
  panel.setVision({ attachmentVision: false, inference: { remote: false } });
  await panel.toggleWatch();
  assert.equal(warnings.at(-1), 'The active model cannot read images or video frames.');
  assert.equal(controls['screen-watch-start'].disabled, true);
  assert.equal(controls['screen-capture'].disabled, false);
  assert.match(controls['screen-watch-status'].textContent, /cannot read images/);
  assert.doesNotMatch(controls['screen-watch-status'].textContent, /API connections/);
  panel.setVision({ attachmentVision: false, inference: { remote: true } });
  assert.match(controls['screen-watch-status'].textContent, /API connections/);
  await panel.toggleWatch();
  assert.equal(warnings.at(-1), 'Enable vision for a compatible API model before sharing images.');
  assert.match(controls['screen-watch-status'].textContent, /Enable vision/);
  panel.setVision({ attachmentVision: true, inference: { remote: false } });
  assert.equal(controls['screen-watch-start'].disabled, false);
  assert.equal(controls['screen-watch-status'].dataset.severity, '');
});

test('screen preparation distinguishes a model rejection from a broken source', async (t) => {
  const old = globalThis.document;
  globalThis.document = { createElement: () => ({}) };
  t.after(() => (globalThis.document = old));
  const warning = 'The active model cannot read images or video frames.';
  const handlers = new Map(),
    codes = [];
  registerScreenIpc((name, fn) => handlers.set(name, fn), {
    screenVisionAvailable: false,
    visionRequired: warning,
    capturePolicy: { recordWatchStart: (code) => codes.push(code) },
  });
  for (const reason of [warning, 'private provider detail']) {
    const { watch, errors } = watching(t, {
      prepareScreenWatch: async (options) => {
        if (reason !== warning) throw new Error(reason);
        try {
          return handlers.get('capri:screen-watch-prepare')(options);
        } catch (error) {
          throw new Error(
            "Error invoking remote method 'capri:screen-watch-prepare': Error: " + error.message,
          );
        }
      },
    });
    watch.stop(false);
    assert.equal(await watch.start({ sourceId: 'monitor' }), false);
    assert.deepEqual(errors, [
      reason === warning ? warning : 'The selected source could not be observed. Choose it again.',
    ]);
  }
  assert.deepEqual(codes, ['CAPRI_SCREEN_WATCH_VISION_UNAVAILABLE']);
});

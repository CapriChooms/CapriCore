import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { SentenceBuffer, VoiceService, spokenText } from '../apps/desktop/voice-service.mjs';
import { VoicePlayer } from '../apps/desktop/renderer/voice-player.mjs';
import { VOICE_STARTUP_TIMEOUT_MS } from '../integrations/voice_runtime/readiness.mjs';
import { voicePreviewMessage } from '../apps/desktop/renderer/voice-effects-panel.mjs';

test('voice preview explains disabled and busy states without exposing worker details', () => {
  assert.match(
    voicePreviewMessage(new Error('IPC: Error: Enable Capri’s voice first.')),
    /^Enable Spoken replies/,
  );
  const busy = 'Wait for the current reply or preview to finish.';
  assert.equal(voicePreviewMessage(new Error(busy)), busy);
  assert.match(voicePreviewMessage(new Error('private path')), /^Voice preview could not start/);
});
import { VOICE_EFFECT_PRESETS } from '../apps/desktop/renderer/voice-effects-settings.mjs';
import { speechLanguageMismatch } from '../apps/desktop/renderer/speech-text.mjs';
import { randomUUID } from 'node:crypto';
import { ChatService } from '../apps/desktop/chat-service.mjs';
import {
  configureResponseTimings,
  withResponseTiming,
} from '../packages/runtime/src/response-timing.mjs';

test('cold voice timings retain correlation after text completes and never contain reply or credentials', async () => {
  const records = [],
    id = randomUUID();
  configureResponseTimings({ write: (record) => records.push(record) });
  const { voice, events, requests } = service(async () => {
    const response = pcm();
    response.headers.set('x-voice-device', 'cuda:1');
    response.headers.set('x-voice-gpu-allocated-mib', '4103.7');
    response.headers.set('x-voice-gpu-reserved-mib', 'invalid worker output');
    response.headers.set('x-voice-gpu-peak-reserved-mib', '5108.0');
    return response;
  });
  try {
    voice.setReady(false);
    withResponseTiming(id, () => turn(voice, id, 'Private speech fixture.'));
    assert.equal(requests.length, 0);
    assert.equal(records.find((r) => r.stage === 'voice_queued').cold, 1);
    // Readiness arrives outside the chat callback's AsyncLocalStorage context.
    voice.setReady(true);
    await until(() => events.some((event) => event.type === 'voice.audio'));
    const stages = records.filter((r) => r.stage.startsWith('voice_'));
    assert.deepEqual(
      stages.map((r) => r.stage),
      ['voice_text', 'voice_queued', 'voice_synthesis', 'voice_audio'],
    );
    assert(stages.every((r) => r.traceId === id && r.source === 'desktop'));
    assert.equal(stages[2].speechCharacters, 23);
    assert.equal(stages[3].voiceDevice, 'cuda:1');
    assert.equal(stages[3].voiceGpuAllocatedMiB, 4103.7);
    assert.equal(stages[3].voiceGpuReservedMiB, undefined);
    assert.equal(stages[3].voiceGpuPeakReservedMiB, 5108);
    assert(!JSON.stringify(stages).includes('Private speech'));
    assert(!JSON.stringify(stages).includes('invalid worker output'));
    assert(!JSON.stringify(stages).includes('authorization'));
    assert(!JSON.stringify(stages).includes('pcm'));
    // Later phrases must not overwrite the first-audio measurement.
    voice.onChat({ type: 'turn.delta', turnId: id, text: 'Second sentence. ' });
    voice.onChat({ type: 'turn.completed', turnId: id });
    await until(() => events.filter((event) => event.type === 'voice.audio').length === 2);
    assert.equal(records.filter((r) => r.stage === 'voice_audio').length, 1);
  } finally {
    voice.close();
    configureResponseTimings(undefined);
  }
});

test('turn cancellation while voice is loading never starts stale queued speech', async () => {
  const { voice, events, requests } = service();
  voice.setReady(false);
  turn(voice, 'stale', 'This turn was cancelled.');
  voice.cancel();
  voice.setReady(true);
  await delay(10);
  assert.equal(requests.length, 0);
  assert(!events.some((event) => event.type === 'voice.audio'));
});

test('a pending local startup keeps the first reply past 30 seconds and plays it once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { voice, events, requests } = service();
  t.after(() => voice.close());
  voice.setReady(false);
  const startup = Promise.withResolvers();
  voice.ensureReady = () => startup.promise.then(() => voice.setReady(true));
  turn(voice, 'first', 'A cold reply.');
  await Promise.resolve();
  t.mock.timers.tick(47000);
  assert.equal(voice.diagnostics().queuedSentences, 1);
  assert.equal(requests.length, 0);
  assert.ok(!events.some(({ type }) => type === 'voice.warning' || type === 'voice.cancelled'));
  startup.resolve();
  await until(() => events.some(({ type }) => type === 'voice.generated'));
  t.mock.timers.tick(600000);
  assert.deepEqual(
    requests.map(({ text }) => text),
    ['A cold reply.'],
  );
  assert.equal(events.filter(({ type }) => type === 'voice.audio').length, 1);
  assert.equal(voice.diagnostics().lastStartupWait.code, 'CAPRI_VOICE_WAIT_READY');
});

test('only the current unmuted reply may survive a long local startup', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { voice, events, requests } = service();
  t.after(() => voice.close());
  voice.setReady(false);
  const startup = Promise.withResolvers();
  voice.ensureReady = () => startup.promise;
  turn(voice, 'old', 'Do not play.');
  await Promise.resolve();
  t.mock.timers.tick(31000);
  turn(voice, 'new', 'Muted before playback.');
  assert.equal(voice.diagnostics().lastStartupWait.code, 'CAPRI_VOICE_WAIT_REPLACED');
  await Promise.resolve();
  t.mock.timers.tick(31000);
  voice.setEnabled(false);
  assert.equal(voice.diagnostics().lastStartupWait.code, 'CAPRI_VOICE_WAIT_MUTED');
  voice.setReady(true);
  startup.resolve();
  await Promise.resolve();
  assert.equal(requests.length, 0);
  assert.ok(!events.some(({ type }) => type === 'voice.warning'));
});

test('a stalled local startup expires once and cannot speak the old reply on recovery', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { voice, events, requests } = service();
  t.after(() => voice.close());
  voice.setReady(false);
  const startup = Promise.withResolvers();
  voice.ensureReady = () => startup.promise;
  turn(voice, 'stalled', 'A stalled reply.');
  await Promise.resolve();
  t.mock.timers.tick(VOICE_STARTUP_TIMEOUT_MS);
  assert.equal(voice.diagnostics().lastStartupWait.code, 'CAPRI_VOICE_WAIT_EXPIRED');
  assert.equal(voice.diagnostics().queuedSentences, 0);
  voice.setReady(true);
  startup.resolve();
  await Promise.resolve();
  assert.equal(requests.length, 0);
  assert.deepEqual(
    events.filter(({ type }) => type === 'voice.warning').map(({ message }) => message),
    ['Capri’s voice could not start. Text replies are still available.'],
  );
});

test('a local startup failure immediately releases the queued reply without a later warning', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { voice, events, requests } = service();
  t.after(() => voice.close());
  voice.setReady(false);
  const startup = Promise.withResolvers();
  voice.ensureReady = () => startup.promise;
  turn(voice, 'failed', 'A failed reply.');
  await Promise.resolve();
  t.mock.timers.tick(47000);
  voice.fail('Startup failed.');
  startup.resolve();
  await Promise.resolve();
  assert.equal(voice.diagnostics().lastStartupWait.code, 'CAPRI_VOICE_WAIT_FAILED');
  assert.equal(voice.diagnostics().queuedSentences, 0);
  t.mock.timers.tick(VOICE_STARTUP_TIMEOUT_MS);
  assert.equal(requests.length, 0);
  assert.equal(events.filter(({ type }) => type === 'voice.error').length, 1);
  assert.ok(!events.some(({ type }) => type === 'voice.warning'));
});

test('without a startup handler the queued reply expires but the next reply can play', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { voice, events, requests } = service();
  voice.setReady(false);
  const records = [];
  const id = randomUUID();
  configureResponseTimings({ write: (record) => records.push(record) });
  t.after(() => {
    voice.close();
    configureResponseTimings(undefined);
  });
  withResponseTiming(id, () => turn(voice, id, 'A cold reply.'));
  t.mock.timers.tick(29999);
  assert.equal(voice.diagnostics().queuedSentences, 1);
  t.mock.timers.tick(1);
  assert.equal(voice.diagnostics().queuedSentences, 0);
  assert.equal(voice.diagnostics().lastStartupWait.code, 'CAPRI_VOICE_WAIT_EXPIRED');
  assert.ok(events.some((event) => event.type === 'voice.warning' && event.turnId === id));
  assert.equal(records.filter(({ stage }) => stage === 'voice_wait_expired').length, 1);

  voice.setReady(true);
  assert.equal(requests.length, 0);
  const finished = new Promise((resolve) => {
    const emit = voice.emit;
    voice.emit = (event) => {
      emit(event);
      if (event.type === 'voice.generated' && event.turnId === 'warm') resolve();
    };
  });
  turn(voice, 'warm', 'Now the voice is ready.');
  await finished;
  assert.deepEqual(
    requests.map(({ text }) => text),
    ['Now the voice is ready.'],
  );
});

test('a replaced or muted cold reply records only the last wait outcome, without text', () => {
  const { voice } = service();
  voice.setReady(false);
  turn(voice, 'private-id', 'Private first sentence.');
  turn(voice, 'private-id2', 'Private second sentence.');
  assert.equal(voice.diagnostics().lastStartupWait.code, 'CAPRI_VOICE_WAIT_REPLACED');
  voice.setEnabled(false);
  const wait = voice.diagnostics().lastStartupWait;
  assert.equal(wait.code, 'CAPRI_VOICE_WAIT_MUTED');
  assert.ok(Number.isInteger(wait.elapsedMs));
  assert.doesNotMatch(JSON.stringify(wait), /private|sentence|REPLACED/i);
});

test('a cold enabled voice starts on the first reply and drains it after text completion', async () => {
  const { voice, events, requests } = service();
  voice.setReady(false, { idle: true });
  assert.equal(voice.snapshot().idle, true);
  assert.equal(voice.snapshot().enabled, true);
  let starts = 0,
    release;
  const ready = new Promise((resolve) => {
    release = resolve;
  });
  voice.ensureReady = async () => {
    starts++;
    await ready;
    voice.setReady(true);
  };
  turn(voice, 'first', "Hi! I'm here.");
  await until(() => starts === 1);
  assert.equal(voice.turn.final, true);
  assert.equal(requests.length, 0);
  release();
  await until(() => events.some((event) => event.type === 'voice.generated'));
  assert.equal(voice.diagnostics().lastStartupWait.code, 'CAPRI_VOICE_WAIT_READY');
  assert.equal(voice.snapshot().idle, undefined);
  assert.equal(requests.map(({ text }) => text).join(' '), "Hi! I'm here.");
  assert.ok(events.some((event) => event.type === 'voice.audio' && event.turnId === 'first'));
  turn(voice, 'warm', 'Ready.');
  await until(() =>
    events.some((event) => event.type === 'voice.generated' && event.turnId === 'warm'),
  );
  assert.equal(starts, 1);
});

test('muted and cancelled turns skip deferred startup and an unavailable voice clears its queue', async () => {
  const { voice, events, requests } = service();
  voice.setReady(false);
  let starts = 0;
  voice.ensureReady = async () => {
    starts++;
  };
  voice.setEnabled(false);
  turn(voice, 'muted', 'Keep this silent.');
  voice.setEnabled(true);
  turn(voice, 'cancelled', 'Cancel this one.');
  voice.cancel();
  await Promise.resolve();
  assert.equal(starts, 0);
  turn(voice, 'unavailable', 'Keep the text available.');
  await until(() => events.some((event) => event.type === 'voice.error'));
  assert.equal(starts, 1);
  assert.equal(voice.diagnostics().queuedSentences, 0);
  assert.equal(requests.length, 0);
  assert.ok(
    events.some((event) => event.type === 'voice.cancelled' && event.turnId === 'unavailable'),
  );
  voice.ensureReady = async () => voice.setReady(true);
  turn(voice, 'retry', 'Ready again.');
  await until(() =>
    events.some((event) => event.type === 'voice.audio' && event.turnId === 'retry'),
  );
});

test('call voice volume ramps existing output without restarting audio or changing the local output', () => {
  const player = new VoicePlayer({ onState() {}, onError() {} });
  assert.equal(player.callVoiceVolume, 50);
  const ramps = [],
    holds = [];
  const gain = {
    cancelAndHoldAtTime: (time) => holds.push(time),
    linearRampToValueAtTime: (value, time) => ramps.push([value, time]),
  };
  player.callOutput = { context: { state: 'running', currentTime: 3 }, voiceGain: { gain } };
  for (const value of [25, 0, 100]) player.setCallVoiceVolume(value);
  assert.deepEqual(holds, [3, 3, 3]);
  assert.deepEqual(ramps, [
    [0.25, 3.02],
    [0, 3.02],
    [1, 3.02],
  ]);
  assert.deepEqual(player.speakers, {});
  for (const value of [-1, 101, '50', null, NaN])
    assert.throws(() => player.setCallVoiceVolume(value), /Invalid/);
  assert.equal(player.callVoiceVolume, 100);
});

test('speaker volume ramps to silence independently of the call mix', () => {
  const player = new VoicePlayer({ onState() {}, onError: assert.fail });
  const ramps = [];
  player.speakers.context = { state: 'running', currentTime: 3 };
  player.speakers.voiceGain = {
    gain: {
      cancelAndHoldAtTime: (time) => assert.equal(time, 3),
      linearRampToValueAtTime: (value, time) => ramps.push([value, time]),
    },
  };
  player.callOutput = {
    context: player.speakers.context,
    voiceGain: { gain: { cancelAndHoldAtTime: () => assert.fail('Call gain changed') } },
  };
  for (const value of [42, 42, 0]) player.setSpeakerVolume(value);
  assert.deepEqual(ramps, [
    [0.42, 3.02],
    [0, 3.02],
  ]);
  assert.equal(player.callVoiceVolume, 50);
  for (const value of [-1, 101, '50', null, NaN])
    assert.throws(() => player.setSpeakerVolume(value), /Invalid voice volume/);
});

test('English-only TTS reports unsupported text before synthesis without failing the text reply', async () => {
  assert.equal(speechLanguageMismatch('Привет, как дела?', 'en'), true);
  assert.equal(speechLanguageMismatch('Привет, как дела?', 'ru'), false);
  assert.equal(speechLanguageMismatch('Hey choom. Café at midnight?', 'en'), false);
  const { voice, events, requests } = service();
  turn(voice, 'mismatch', 'Привет, как дела?');
  await until(() => events.some((event) => event.type === 'voice.generated'));
  assert.equal(requests.length, 0);
  const warning = events.find((event) => event.type === 'voice.warning');
  assert.match(warning.message, /English voice/);
  assert.doesNotMatch(warning.message, /Choose|Settings/);
  assert.equal(warning.turnId, 'mismatch');
  assert.ok(
    !events.some(({ type }) => ['voice.audio', 'voice.error', 'voice.cancelled'].includes(type)),
  );
  assert.equal(voice.diagnostics().lastFailure.code, 'CAPRI_VOICE_LANGUAGE_MISMATCH');
  assert.equal(voice.snapshot().ready, true);
});

test('mixed replies keep the English sentences in order and show a single warning per turn', async () => {
  const { voice, events, requests } = service();
  turn(voice, 'mixed', 'I am doing fine. Привет, как дела? До встречи. Happy to see you.');
  await until(() => events.some((event) => event.type === 'voice.generated'));
  assert.deepEqual(
    requests.map(({ text }) => text),
    ['I am doing fine.', 'Happy to see you.'],
  );
  assert.deepEqual(
    events.filter(({ type }) => type === 'voice.audio').map(({ sequence }) => sequence),
    [0, 1],
  );
  assert.equal(events.filter(({ type }) => type === 'voice.warning').length, 1);
  assert.ok(!events.some(({ type }) => ['voice.error', 'voice.cancelled'].includes(type)));
});

const pcm = () =>
  new Response(Buffer.from(new Float32Array([0.1, -0.2, 0.1]).buffer), {
    headers: { 'content-type': 'application/octet-stream', 'x-sample-rate': '24000' },
  });

test('split voice packets retain their exact PCM bytes with or without a content length', async () => {
  for (const length of [12, undefined, 16]) {
    const expected = new Uint8Array(new Float32Array([0.125, -0.25, 0.5]).buffer);
    const { voice, events } = service(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(expected.subarray(0, 5));
              controller.enqueue(expected.subarray(5));
              controller.close();
            },
          }),
          {
            headers: {
              'content-type': 'application/octet-stream',
              'x-sample-rate': '24000',
              ...(length !== undefined && { 'content-length': String(length) }),
            },
          },
        ),
    );
    try {
      turn(voice, 'binary', 'Audio fixture.');
      await until(() => events.some(({ type }) => ['voice.audio', 'voice.error'].includes(type)));
      const audio = events.find(({ type }) => type === 'voice.audio');
      assert.deepEqual(audio?.pcm, length === 16 ? undefined : expected);
    } finally {
      voice.close();
    }
  }
});

test('missing multilingual weights retain a specific repair message and diagnostic failure', async () => {
  const events = [];
  const voice = new VoiceService({
    url: 'http://127.0.0.1:8101',
    headers: () => ({}),
    emit: (event) => events.push(event),
    language: 'ru',
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: 'model_missing', component: 'tts' }), { status: 503 }),
  });
  await voice.prepareLanguage();
  assert.equal(voice.ready, false);
  assert.match(voice.snapshot().error, /missing or damaged/);
  assert.match(events.find((event) => event.type === 'voice.error').message, /Open Languages/);
  assert.equal(voice.diagnostics().lastFailure.phase, 'prepare');
});

test('voice settings report the prepared worker device rather than the saved preference', async () => {
  const events = [];
  const voice = new VoiceService({
    url: 'http://127.0.0.1:8101',
    headers: () => ({}),
    emit: (event) => events.push(event),
    language: 'ru',
    fetchImpl: async () => Response.json({ ready: true, computeDevice: 'cpu' }),
  });
  await voice.prepareLanguage();
  assert.equal(voice.snapshot().computeDevice, 'cpu');
  assert.equal(events.at(-1).computeDevice, 'cpu');
  voice.setReady(false);
  assert.equal(voice.snapshot().computeDevice, undefined);
});

async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await delay(5);
  }
  throw new Error('Timed out');
}

test('voice HTTP failures retain a safe backend code while excluding response text', async () => {
  const { voice, events } = service(
    () =>
      new Response(
        JSON.stringify({
          code: 'CAPRI_VOICE_SPEECH_LIMIT',
          text: 'private transcript fixture',
          token: 'private token fixture',
        }),
        { status: 503, headers: { 'content-type': 'application/json' } },
      ),
  );
  turn(voice, 'failure-code', 'A complete sentence.');
  await until(() => events.some((e) => e.type === 'voice.warning'));
  const value = voice.diagnostics();
  assert.equal(value.lastFailure.code, 'CAPRI_VOICE_SPEECH_LIMIT');
  assert.equal(value.lastFailure.httpStatus, 503);
  assert.match(events.find((e) => e.type === 'voice.warning').message, /Voice is still ready/);
  assert.equal(voice.ready, true);
  assert(!JSON.stringify(value).includes('private transcript fixture'));
  assert(!JSON.stringify(value).includes('private token fixture'));
});

test('a generation limit affects one reply, and a subsequent turn speaks without restarting voice', async () => {
  let fail = true;
  const { voice, events } = service(() =>
    fail
      ? new Response(JSON.stringify({ code: 'CAPRI_VOICE_SPEECH_LIMIT' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        })
      : pcm(),
  );
  turn(voice, 'limited', 'A complete sentence.');
  await until(() => events.some((e) => e.type === 'voice.warning'));
  fail = false;
  turn(voice, 'next', 'Hello again.');
  await until(() => events.some((e) => e.type === 'voice.audio' && e.turnId === 'next'));
  assert.equal(voice.ready, true);
  voice.cancel();
});

test('an exhausted local speech limit retries a long unpunctuated phrase in bounded pieces', async () => {
  const phrase = 'A long text about the city and the rain as people walk along the river '
    .repeat(11)
    .trim();
  const sent = [];
  const { voice, events } = service((options) => {
    const request = JSON.parse(options.body);
    if (request.text) sent.push(request);
    return request.text?.length > 480
      ? new Response(JSON.stringify({ code: 'CAPRI_VOICE_SPEECH_LIMIT' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        })
      : pcm();
  });
  turn(voice, 'split-limit', phrase);
  await until(() => events.some(({ type }) => ['voice.generated', 'voice.error'].includes(type)));
  const audio = events.filter(({ type }) => type === 'voice.audio');
  assert.equal(sent[0].text, phrase);
  assert.equal(audio.map(({ text }) => text).join(' '), phrase);
  assert.ok(audio.every(({ text, sequence }, i) => text.length <= 480 && sequence === i));
  assert.equal(new Set(sent.map(({ requestId }) => requestId)).size, sent.length);
  assert.ok(!events.some(({ type }) => ['voice.error', 'voice.cancelled'].includes(type)));
});

test('a local sentence above the worker input cap is sent as complete shorter phrases', async () => {
  const phrase = 'Walking past the quiet gardens by the old city '.repeat(35).trim();
  const { voice, events, requests } = service();
  turn(voice, 'overlong-phrase', phrase);
  await until(() => events.some(({ type }) => ['voice.generated', 'voice.error'].includes(type)));
  assert.equal(requests.map(({ text }) => text).join(' '), phrase);
  assert.ok(requests.every(({ text }) => text.length <= 480));
  assert.ok(!events.some(({ type }) => ['voice.error', 'voice.cancelled'].includes(type)));
});

test('local speech recovery does not repeatedly split a chunk that still hits the limit', async () => {
  const phrase = 'Walking past the quiet gardens by the old city '.repeat(14).trim();
  const { voice, events, requests } = service(
    () =>
      new Response(JSON.stringify({ code: 'CAPRI_VOICE_SPEECH_LIMIT' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      }),
  );
  turn(voice, 'repeat-limit', phrase);
  await until(() => events.some(({ type }) => type === 'voice.generated'));
  const sent = requests.filter(({ text }) => text).map(({ text }) => text);
  assert.equal(sent.length, 3);
  assert.equal(sent[0], phrase);
  assert.ok(sent.slice(1).every((chunk) => chunk.length < phrase.length));
  assert.equal(events.filter(({ type }) => type === 'voice.warning').length, 1);
  assert.equal(voice.diagnostics().lastFailure.code, 'CAPRI_VOICE_SPEECH_LIMIT');
  assert.equal(voice.ready, true);
});

test('a local synthesis timeout keeps the installed voice ready for the next reply', async () => {
  let fail = true;
  const { voice, events } = service(() => {
    if (fail) throw new DOMException('Timed out', 'TimeoutError');
    return pcm();
  });
  turn(voice, 'timed-out', 'A complete sentence.');
  await until(() => events.some((e) => e.type === 'voice.warning'));
  assert.match(events.find((e) => e.type === 'voice.warning').message, /Voice is still ready/);
  assert.equal(voice.diagnostics().lastFailure.name, 'TimeoutError');
  assert.equal(voice.ready, true);
  fail = false;
  turn(voice, 'after-timeout', 'Hello again.');
  await until(() => events.some((e) => e.type === 'voice.audio' && e.turnId === 'after-timeout'));
  voice.cancel();
});

test('a failed local sentence preserves earlier audio and lets the next sentence finish', async () => {
  for (const timeout of [false, true]) {
    const { voice, events } = service((options) => {
      const { text } = JSON.parse(options.body);
      if (text !== 'The middle sentence.') return pcm();
      if (timeout) throw new DOMException('Timed out', 'TimeoutError');
      return Response.json({ code: 'CAPRI_VOICE_SPEECH_LIMIT' }, { status: 503 });
    });
    turn(voice, 'partial', 'The first sentence. The middle sentence. The last sentence.');
    await until(() => events.some(({ type }) => ['voice.generated', 'voice.error'].includes(type)));
    assert.deepEqual(
      events.filter(({ type }) => type === 'voice.audio').map(({ text }) => text),
      ['The first sentence.', 'The last sentence.'],
    );
    assert.equal(events.filter(({ type }) => type === 'voice.warning').length, 1);
    assert.ok(!events.some(({ type }) => ['voice.cancelled', 'voice.error'].includes(type)));
    assert.ok(events.some(({ type }) => type === 'voice.generated'));
  }
});

test('oversized backend error bodies cannot enter voice diagnostics', async () => {
  const { voice, events } = service(
    () =>
      new Response(JSON.stringify({ code: 'untrusted-code', text: 'x'.repeat(10000) }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      }),
  );
  turn(voice, 'oversized-error', 'A complete sentence.');
  await until(() => events.some((e) => e.type === 'voice.error'));
  const failure = voice.diagnostics().lastFailure;
  assert.equal(failure.httpStatus, 503);
  assert.equal(failure.code, undefined);
  assert(JSON.stringify(failure).length < 2000);
});
function service(fetchImpl, options = {}) {
  const events = [],
    requests = [];
  const voice = new VoiceService({
    url: 'http://127.0.0.1:8101',
    headers: () => ({ authorization: 'private' }),
    emit: (event) => events.push(event),
    fetchImpl: async (url, options) => {
      requests.push({ url, text: JSON.parse(options.body).text });
      return fetchImpl ? fetchImpl(options) : pcm();
    },
    ...options,
  });
  voice.setReady(true);
  return { voice, events, requests };
}
function turn(voice, id, text) {
  voice.onChat({ type: 'turn.started', turnId: id });
  voice.onChat({ type: 'turn.delta', turnId: id, text });
  voice.onChat({ type: 'turn.completed', turnId: id });
}

test('buffered native voice synthesizes a short multi-sentence reply as one utterance after chat completion', async () => {
  const spoken = [];
  const adapter = {
    synthesize({ text }) {
      spoken.push(text);
      return pcm();
    },
  };
  const { voice, events } = service(undefined, {
    native: () => adapter,
    deliveryMode: () => 'buffered',
  });
  try {
    voice.onChat({ type: 'turn.started', turnId: 'batch' });
    voice.onChat({ type: 'turn.preface', turnId: 'batch', text: 'I will check this.' });
    voice.onChat({ type: 'turn.delta', turnId: 'batch', text: 'The **first** answer is ready. ' });
    voice.onChat({ type: 'turn.delta', turnId: 'batch', text: 'Here is the second point!' });
    assert.deepEqual(spoken, []);
    assert.ok(!events.some(({ type }) => type === 'voice.audio'));
    voice.onChat({ type: 'turn.completed', turnId: 'batch', replyId: 'complete' });
    await until(() => events.some(({ type }) => type === 'voice.generated'));
    assert.deepEqual(spoken, ['The first answer is ready. Here is the second point!']);
    assert.deepEqual(
      events.filter(({ type }) => type === 'voice.audio').map(({ text }) => text),
      spoken,
    );
    assert.equal(voice.hasCachedReply('complete'), true);
  } finally {
    voice.close();
  }
});

test('synchronized voice holds all chunks until the final one is ready, with reply caching disabled', async () => {
  const second = Promise.withResolvers();
  const spoken = [];
  let mode = 'synchronized';
  const adapter = {
    async synthesize({ text }) {
      spoken.push(text);
      if (spoken.length === 2) await second.promise;
      return pcm();
    },
  };
  const { voice, events } = service(undefined, {
    native: () => adapter,
    deliveryMode: () => mode,
    replyCacheSize: 0,
  });
  const firstText = 'This is the first part of the longer explanation from Capri. '
    .repeat(5)
    .trim();
  const secondText = 'This is the next part of the longer explanation from Capri. '
    .repeat(5)
    .trim();
  try {
    voice.onChat({ type: 'turn.started', turnId: 'sync' });
    assert.equal(voice.turn.deliveryMode, 'synchronized');
    mode = 'stream';
    voice.onChat({ type: 'turn.delta', turnId: 'sync', text: firstText + ' ' + secondText });
    voice.onChat({ type: 'turn.completed', turnId: 'sync', replyId: 'complete' });
    await until(() => spoken.length === 2);
    assert.equal(voice.generating, true);
    assert.ok(!events.some(({ type }) => type === 'voice.audio' || type === 'voice.generated'));
    second.resolve();
    await until(() => events.some(({ type }) => type === 'voice.generated'));
    assert.equal(spoken.join(' '), firstText + ' ' + secondText);
    assert.ok(spoken.every((text) => text.length <= 400));
    assert.deepEqual(
      events
        .filter(({ type }) => type === 'voice.audio')
        .map(({ sequence, text }) => [sequence, text]),
      spoken.map((text, index) => [index, text]),
    );
    assert.equal(voice.hasCachedReply('complete'), false);
  } finally {
    voice.close();
    second.resolve();
  }
});

test('cancelling a buffered turn discards its existing PCM, and the next reply and previews still speak', async () => {
  const second = Promise.withResolvers();
  let calls = 0;
  const adapter = {
    async synthesize() {
      if (++calls === 2) await second.promise;
      return pcm();
    },
  };
  const { voice, events } = service(undefined, {
    native: () => adapter,
    deliveryMode: () => 'buffered',
  });
  try {
    turn(
      voice,
      'cancelled',
      'This synthetic sentence exercises the bounded reply buffer. '.repeat(12),
    );
    await until(() => calls === 2);
    voice.onChat({ type: 'turn.cancelled', turnId: 'cancelled' });
    voice.preview('preview', 'First line. Second line.');
    second.resolve();
    await until(() =>
      events.some(({ type, turnId }) => type === 'voice.generated' && turnId === 'preview'),
    );
    assert.deepEqual(
      events.filter(({ type }) => type === 'voice.audio').map(({ turnId, text }) => [turnId, text]),
      [
        ['preview', 'First line.'],
        ['preview', 'Second line.'],
      ],
    );
    assert.ok(
      events.some(({ type, turnId }) => type === 'voice.cancelled' && turnId === 'cancelled'),
    );
    turn(voice, 'following', 'This reply can speak immediately after preparation.');
    await until(() =>
      events.some(({ type, turnId }) => type === 'voice.audio' && turnId === 'following'),
    );
  } finally {
    voice.close();
    second.resolve();
  }
});

test('completed reply PCM replays in order even when the voice model is unloaded', async () => {
  const { voice, events, requests } = service();
  const turnId = 'original';
  voice.onChat({ type: 'turn.started', turnId });
  voice.onChat({ type: 'turn.preface', turnId, text: 'Preparing the answer.' });
  voice.onChat({ type: 'turn.delta', turnId, text: 'First sentence. Second sentence.' });
  voice.onChat({
    type: 'turn.completed',
    turnId,
    replyId: 'reply-1',
  });
  await until(() => events.some((event) => event.type === 'voice.generated'));
  const original = events.filter((event) => event.type === 'voice.audio').slice(1);
  assert.equal(original.length, 2);
  voice.setReady(false, { idle: true });
  assert.equal(voice.hasCachedReply('reply-1'), true);
  assert.equal(voice.replayCachedReply('replay', 'reply-1'), true);
  assert.equal(voice.turn.replyId, 'reply-1');
  const replay = events.filter(
    (event) => event.turnId === 'replay' && event.type === 'voice.audio',
  );
  assert.deepEqual(
    replay,
    original.map((item, sequence) => ({
      ...item,
      turnId: 'replay',
      sequence,
    })),
  );
  assert.equal(requests.length, 3);
  assert.equal(voice.generating, false);
  voice.cancel();
  assert.deepEqual(events.at(-1), { type: 'voice.cancelled', turnId: 'replay' });
});

test('switching a replay aborts uncached synthesis and caches only the replacement', async () => {
  let firstSignal;
  const { voice, events } = service(({ body, signal }) => {
    const { text } = JSON.parse(body);
    if (!text) return new Response(null, { status: 204 });
    if (text !== 'Cancel this reply.') return pcm();
    firstSignal = signal;
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  voice.preview('initial', 'Cancel this reply.', 'reply-a');
  await until(() => firstSignal);
  assert.equal(voice.turn.replyId, 'reply-a');
  voice.cancel();
  voice.preview('replacement', 'Read this reply.', 'reply-b');
  await until(() =>
    events.some((event) => event.turnId === 'replacement' && event.type === 'voice.generated'),
  );

  assert.equal(firstSignal.aborted, true);
  assert.deepEqual(
    events
      .filter(({ type }) => ['voice.cancelled', 'voice.audio', 'voice.generated'].includes(type))
      .map(({ type, turnId }) => [type, turnId]),
    [
      ['voice.cancelled', 'initial'],
      ['voice.audio', 'replacement'],
      ['voice.generated', 'replacement'],
    ],
  );
  assert.equal(voice.hasCachedReply('reply-a'), false);
  assert.equal(voice.hasCachedReply('reply-b'), true);
});

test('replay count and recent reply window evict old audio; language changes invalidate it', async () => {
  const { voice, events, requests } = service();
  const recent = ['first', 'second'];
  voice.recentReplyIds = (count) => (count ? recent.slice(-count) : []);
  voice.setReplyCacheSize(2);
  const read = async (id, messageId) => {
    voice.preview(id, 'Full answer to replay.', messageId);
    await until(() =>
      events.some((event) => event.turnId === id && event.type === 'voice.generated'),
    );
  };
  await read('preview-1', 'first');
  await read('preview-2', 'second');
  assert.equal(voice.hasCachedReply('first'), true);
  voice.setReplyCacheSize(1);
  assert.equal(voice.hasCachedReply('first'), false);
  await read('preview-3', 'first');
  assert.equal(voice.hasCachedReply('first'), false);
  assert.equal(requests.length, 3);
  assert.equal(voice.hasCachedReply('second'), true);
  recent.push('third');
  assert.equal(voice.hasCachedReply('second'), false);
  await read('preview-4', 'third');
  voice.setLanguage('fr');
  assert.equal(voice.hasCachedReply('third'), false);
  voice.setReplyCacheSize(0);
  await read('preview-5', 'third');
  assert.equal(voice.hasCachedReply('third'), false);
  assert.throws(() => voice.setReplyCacheSize(200), /Invalid number/u);
});

test('a classified social reply completes both streamed text and the entire speech queue', async () => {
  const { voice, events, requests } = service(),
    records = new Map(),
    chatEvents = [];
  const chat = new ChatService({
    gatewayUrl: 'http://127.0.0.1:18789',
    agentId: 'capri',
    token: () => 'fixture',
    persona: () => 'You are Capri.',
    store: { snapshot: () => [...records.values()], put: (value) => records.set(value.id, value) },
    interfaceState: () => ({ fullComputerAccess: true, languages: { conversation: 'en' } }),
    requestRouter: { classify: async () => ({ mode: 'fast', reason: 'simple-dialogue' }) },
    computerTask: () => assert.fail('Smalltalk cannot start a computer task'),
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers['x-capri-tools-once'], 'dialogue');
      const parts = ['No worries. ', 'We can just hang out. ', 'How was your evening?'];
      return new Response(
        parts
          .map(
            (content) => 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n',
          )
          .join('') + 'data: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  try {
    await chat.send({ id: randomUUID(), text: 'Not much, just chilling.' }, (event) => {
      chatEvents.push(event);
      voice.onChat(event);
    });
    await until(() => events.some((event) => event.type === 'voice.generated'));
    assert.equal(chatEvents.at(-1).type, 'turn.completed');
    assert.equal(
      requests.map((request) => request.text).join(' '),
      'No worries. We can just hang out. How was your evening?',
    );
    assert(!events.some((event) => ['voice.cancelled', 'voice.error'].includes(event.type)));
    assert.equal(voice.generating, false);
  } finally {
    voice.close();
  }
});

test('speech preserves asterisk-wrapped words and hides code across arbitrary stream boundaries', () => {
  const input =
    '*looks up. smiles* Hello there. I can stay here for a while. ```js\n' +
    'private(); '.repeat(100) +
    '``` Just say the word and I will be right here.';
  for (const step of [1, 3, 40, 2000]) {
    const buffer = new SentenceBuffer(),
      parts = [];
    for (let index = 0; index < input.length; index += step)
      parts.push(...buffer.push(input.slice(index, index + step)));
    parts.push(...buffer.push('', true));
    assert.equal(
      parts.join(' ').replace(/\s+/g, ' '),
      'looks up. smiles Hello there. I can stay here for a while. Just say the word and I will be right here.',
    );
  }
  assert.equal(
    spokenText('**Hello** [voice:warm] [guide](https://example.com) *smiles*'),
    'Hello guide smiles',
  );
  assert.equal(
    spokenText('That *really* matters. Please **do not** skip it.'),
    'That really matters. Please do not skip it.',
  );
  assert.equal(
    spokenText('Even an *unfinished emphasis must remain audible.'),
    'Even an unfinished emphasis must remain audible.',
  );
  assert.equal(
    spokenText('Created `welcome.txt` in your folder.'),
    'Created welcome.txt in your folder.',
  );
});

test('voice completes independently of text and queues a reply during startup', async () => {
  const { voice, events, requests } = service();
  voice.setReady(false);
  turn(voice, 'one', 'Hey. There you are. I have been waiting for you.');
  assert.equal(requests.length, 0);
  voice.setReady(true);
  await until(() => events.some((e) => e.type === 'voice.generated'));
  assert.ok(events.filter((e) => e.type === 'voice.audio').length >= 1);
  assert.equal(
    requests.map((r) => r.text).join(' '),
    'Hey. There you are. I have been waiting for you.',
  );
  assert.ok(!JSON.stringify(events).includes('private'));
});

test('speech waits for a complete sentence instead of cutting at commas or character limits', () => {
  const buffer = new SentenceBuffer();
  assert.deepEqual(buffer.push('How about we brew some coffee, and then think'), []);
  assert.deepEqual(buffer.push(' about the rest? '), [
    'How about we brew some coffee, and then think about the rest?',
  ]);
  const long =
    'We can talk about the city, its lights and its people while the rain taps softly against the window and the music plays in the background, giving us enough time to finish one thought naturally before moving on to another without breaking that thought into tiny pieces just because a character counter reached its limit.';
  assert.ok(long.length > 280);
  assert.deepEqual(buffer.push(long.slice(0, 200)), []);
  assert.deepEqual(buffer.push(long.slice(200)), []);
  assert.deepEqual(buffer.push(' '), [long]);
  assert.deepEqual(buffer.push('One unfinished closing thought'), []);
  assert.deepEqual(buffer.push('', true), ['One unfinished closing thought']);
});

test('sentence punctuation, abbreviations, decimals and quotes survive arbitrary streamed boundaries', () => {
  const input = 'Dr. Smith paid 3.14 dollars. "Really?!" Wait… Go; Now!';
  for (const step of [1, 7, 1000]) {
    const buffer = new SentenceBuffer(),
      parts = [];
    for (let i = 0; i < input.length; i += step)
      parts.push(...buffer.push(input.slice(i, i + step)));
    parts.push(...buffer.push('', true));
    assert.deepEqual(parts, ['Dr. Smith paid 3.14 dollars.', '"Really?!"', 'Wait…', 'Go;', 'Now!']);
  }
  const abbreviations = new SentenceBuffer();
  const parts = [
    ...abbreviations.push('Dr. Smith lives on St. George Street. He enjoys quiet evenings. '),
    ...abbreviations.push('', true),
  ];
  assert.ok(!parts.includes('Dr.') && !parts.includes('Smith lives on St.'));
});

test('new turn and mute discard stale generation, including a server ignoring abort', async () => {
  let resolve;
  let first = true;
  const { voice, events } = service(() => {
    if (first) {
      first = false;
      return new Promise((done) => {
        resolve = done;
      });
    }
    return pcm();
  });
  turn(voice, 'old', 'An earlier reply that must never be played after it is interrupted.');
  await until(() => resolve);
  turn(voice, 'new', 'A new response.');
  resolve(pcm());
  await until(() => events.some((e) => e.type === 'voice.audio' && e.turnId === 'new'));
  assert.ok(!events.some((e) => e.type === 'voice.audio' && e.turnId === 'old'));
  voice.setEnabled(false);
  turn(voice, 'muted', 'Stay silent.');
  await delay(15);
  assert.ok(!events.some((e) => e.type === 'voice.audio' && e.turnId === 'muted'));
});

test('bad audio fails visibly without leaking service details', async () => {
  const { voice, events } = service(() => new Response('private diagnostic', { status: 503 }));
  turn(voice, 'bad', 'Hello there.');
  await until(() => events.some((e) => e.type === 'voice.error'));
  assert.ok(!JSON.stringify(events).includes('private diagnostic'));
  assert.equal(voice.turn, null);
});

test('explicit preview works while muted without enabling automatic speech', async () => {
  const { voice, events, requests } = service();
  voice.setEnabled(false);
  voice.preview('preview', 'Hear this sample.');
  await until(() => events.some((e) => e.type === 'voice.generated' && e.turnId === 'preview'));
  assert.ok(events.some((e) => e.type === 'voice.audio' && e.turnId === 'preview'));
  assert.equal(voice.enabled, false);
  const count = requests.length;
  turn(voice, 'muted-reply', 'This reply stays silent.');
  await delay(10);
  assert.equal(requests.length, count);
});

test('PCM playback preserves order, stops immediately, and ignores old packets', async () => {
  const sources = [],
    states = [],
    playback = [];
  const context = {
    state: 'running',
    destination: {},
    createBuffer: () => ({ copyToChannel() {} }),
    createBufferSource: () => {
      const source = {
        start() {
          this.started = true;
        },
        stop() {
          this.stopped = true;
        },
        connect() {},
        disconnect() {},
      };
      sources.push(source);
      return source;
    },
  };
  const player = new VoicePlayer({
    onState: (value) => states.push(value),
    onPlayback: (value) => playback.push(value),
    onError: () => assert.fail('Unexpected playback error'),
    contextFactory: () => context,
  });
  const packet = (id, sequence) => ({
    turnId: id,
    sequence,
    text: 'Hello.',
    sampleRate: 24000,
    pcm: new Uint8Array(new Float32Array([0.2, -0.1]).buffer),
  });
  player.begin('one');
  player.accept(packet('one', 0));
  player.accept(packet('one', 1));
  await delay(0);
  assert.equal(sources.length, 1);
  assert.deepEqual(
    playback.filter((event) => event.type === 'started').map((event) => event.sequence),
    [0],
  );
  assert.equal(playback[0].durationMs, (2 / 24000) * 1000);
  sources[0].onended();
  await delay(0);
  assert.equal(sources.length, 2);
  assert.deepEqual(
    playback.filter((event) => event.type === 'started').map((event) => event.sequence),
    [0, 1],
  );
  player.finish('one');
  player.begin('two');
  assert.equal(sources[1].stopped, true);
  assert.equal(
    states.some(({ completedTurnId }) => completedTurnId === 'one'),
    false,
  );
  player.accept(packet('one', 2));
  await delay(0);
  assert.equal(sources.length, 2);
  player.accept(packet('two', 0));
  await delay(0);
  player.finish('two');
  assert.equal(
    states.some(({ completedTurnId }) => completedTurnId === 'two'),
    false,
  );
  sources[2].onended();
  assert.deepEqual(states.at(-1), { busy: false, completedTurnId: 'two' });
  player.begin('silent');
  player.finish('silent');
  assert.deepEqual(states.at(-1), { busy: false });
});

test('voice preview effects are scoped to one speaker turn and restore the latest baseline', () => {
  const player = new VoicePlayer({ onState() {}, onError: assert.fail });
  const configurations = [];
  const effects = (output) => ({
    configure: ({ pitch }) => configurations.push([output, pitch]),
    reset() {},
    speaking() {},
  });
  player.speakers.effects = effects('speakers');
  player.callOutput = { available: true, effects: effects('call') };
  const preview = { ...VOICE_EFFECT_PRESETS.holographic, preset: 'custom', pitch: 4 };
  const saved = { ...VOICE_EFFECT_PRESETS.radio, preset: 'custom', pitch: -3 };
  player.begin('draft', { effects: preview });
  player.setEffects(saved);
  assert.deepEqual(configurations, [
    ['speakers', 4],
    ['call', -3],
  ]);
  player.finish('different-turn');
  assert.deepEqual(player.turnEffects, preview);
  player.finish('draft');
  assert.equal(player.turnEffects, null);
  assert.deepEqual(configurations.at(-1), ['speakers', -3]);
  player.begin('cancelled', { effects: { ...preview, pitch: 2 } });
  player.stop();
  assert.deepEqual(configurations.slice(-2), [
    ['speakers', 2],
    ['speakers', -3],
  ]);
  player.begin('call', { call: true, effects: preview });
  assert.equal(player.turnEffects, null);
  assert.deepEqual(configurations.at(-1), ['speakers', -3]);
});

test('local voice keeps the newest exact sink and drops an unplugged sink without default playback', async () => {
  const mediaDevices = new EventTarget();
  let devices;
  mediaDevices.enumerateDevices = async () => devices;
  const switches = [],
    sources = [],
    errors = [],
    contexts = [];
  const socket = {};
  const player = new VoicePlayer({
    mediaDevices,
    contextFactory: (sinkId) => {
      const context = Object.assign(new EventTarget(), {
        state: 'running',
        currentTime: 0,
        sinkId,
        destination: socket,
        createGain() {
          return {
            gain: {},
            connect(node) {
              this.destination = node;
            },
            disconnect() {
              this.destination = null;
            },
          };
        },
        createBuffer: () => ({ copyToChannel() {} }),
        createBufferSource: () => ({
          connect() {},
          disconnect() {},
          start() {
            sources.push(this);
          },
          stop() {
            this.stopped = true;
          },
        }),
        setSinkId(deviceId) {
          const { resolve, promise } = Promise.withResolvers();
          switches.push({ deviceId, complete: resolve });
          return promise.then(() => (this.sinkId = deviceId));
        },
        async close() {
          this.state = 'closed';
        },
      });
      contexts.push(context);
      return context;
    },
    onState() {},
    onError: (error) => errors.push(error),
  });
  await player.setSpeakerDevice('headset');
  assert.deepEqual(contexts, []);
  player.begin('preview');
  player.accept({
    turnId: 'preview',
    sequence: 0,
    text: 'fixture',
    sampleRate: 24000,
    pcm: new Uint8Array(new Float32Array([0.2, 0.1]).buffer),
  });
  await until(() => sources.length === 1);
  assert.equal(player.context.sinkId, 'headset');
  assert.equal(player.speakers.voiceGain.destination, socket);
  const headphones = player.setSpeakerDevice('headphones');
  await until(() => switches.length === 1);
  assert.equal(player.speakers.voiceGain.destination, null);
  const cable = player.setSpeakerDevice('monitor-bus');
  switches[0].complete();
  await headphones;
  await until(() => switches.length === 2);
  assert.equal(player.speakers.voiceGain.destination, null);
  assert.equal(switches[1].deviceId, 'monitor-bus');
  switches[1].complete();
  await cable;
  assert.equal(player.speakers.voiceGain.destination, socket);
  assert.equal(sources[0].stopped, undefined);
  assert.equal(player.context.sinkId, 'monitor-bus');
  devices = [{ kind: 'audiooutput', deviceId: 'default' }];
  mediaDevices.dispatchEvent(new Event('devicechange'));
  await until(() => errors.length > 0);
  assert.equal(errors[0].code, 'CAPRI_SPEAKER_OUTPUT');
  assert.equal(sources[0].stopped, true);
  assert.equal(player.speakerDevice, 'monitor-bus');
  assert.equal(player.context, null);
  assert.equal(contexts.length, 1);
});

test('a saved unavailable local output cannot play voice through a default fallback', async () => {
  const errors = [];
  const player = new VoicePlayer({
    contextFactory: () => ({
      state: 'running',
      sinkId: '',
      async setSinkId() {
        throw new Error('Device lost');
      },
      async close() {
        this.state = 'closed';
      },
      createBufferSource: () => assert.fail('Unsafe fallback playback'),
    }),
    onState() {},
    onError: (error) => errors.push(error),
  });
  await player.setSpeakerDevice('unplugged');
  player.begin('safe');
  player.accept({
    turnId: 'safe',
    sequence: 0,
    text: 'fixture',
    sampleRate: 24000,
    pcm: new Uint8Array(new Float32Array([0.2, 0.1]).buffer),
  });
  await until(() => errors.length > 0);
  assert.equal(errors[0].message, 'Selected audio output is unavailable.');
  assert.equal(player.context, null);
  assert.equal(player.turnId, null);
});

test('a disconnected speaker returned in the context constructor cannot start a silent turn', async () => {
  const errors = [];
  const context = {
    state: 'running',
    sinkId: 'stale-HDMI-ID',
    async close() {
      this.state = 'closed';
    },
    createBuffer() {
      assert.fail('A stale sink must be rejected before PCM playback');
    },
  };
  const player = new VoicePlayer({
    contextFactory: () => context,
    enumerateSpeakerOutputs: async () => [{ kind: 'audiooutput', deviceId: 'current-HDMI-ID' }],
    onState() {},
    onError: (error) => errors.push(error),
  });
  await player.setSpeakerDevice(context.sinkId);
  player.begin('stale');
  player.accept({
    turnId: 'stale',
    sequence: 0,
    text: 'fixture',
    sampleRate: 24000,
    pcm: new Uint8Array(new Float32Array([0.2, 0.1]).buffer),
  });
  await until(() => errors.length > 0);
  assert.equal(errors[0].code, 'CAPRI_SPEAKER_OUTPUT');
  assert.equal(context.state, 'closed');
  assert.equal(player.speakerDevice, 'stale-HDMI-ID');
  assert.equal(player.context, null);
});

test('a native render failure closes a matching selected output instead of leaving it silently active', async () => {
  const errors = [];
  const context = Object.assign(new EventTarget(), {
    state: 'running',
    sinkId: 'HDMI',
    async close() {
      this.state = 'closed';
    },
  });
  const player = new VoicePlayer({
    contextFactory: () => context,
    onState() {},
    onError: (error) => errors.push(error),
  });
  await player.setSpeakerDevice(context.sinkId);
  await player.unlock();
  player.begin('route-error');
  context.dispatchEvent(new Event('error'));
  assert.equal(player.turnId, null);
  assert.equal(player.context, null);
  assert.deepEqual(
    errors.map(({ code }) => code),
    ['CAPRI_SPEAKER_OUTPUT'],
  );
});

test('a matching interrupted speaker must resume before its playback is accepted', async () => {
  let resumes = 0;
  const context = {
    state: 'interrupted',
    sinkId: 'HDMI',
    async resume() {
      resumes++;
    },
    async close() {
      this.state = 'closed';
    },
  };
  const player = new VoicePlayer({ contextFactory: () => context });
  await player.setSpeakerDevice(context.sinkId);
  await assert.rejects(player.unlock(), { code: 'CAPRI_SPEAKER_OUTPUT' });
  assert.equal(resumes, 1);
  assert.equal(player.context, null);
});

test('a microphone unplugged while listing call outputs is not misreported as a feedback loop', async () => {
  const track = {
    label: 'Physical microphone',
    readyState: 'live',
    getSettings: () => ({ groupId: 'cable-group' }),
  };
  const player = new VoicePlayer({
    onState() {},
    onError: assert.fail,
    enumerateCallOutputs: async () => {
      track.readyState = 'ended';
      return [{ deviceId: 'call-cable', label: 'CABLE Input', groupId: 'cable-group' }];
    },
    callContextFactory: () =>
      assert.fail('A disconnected microphone must be rejected before opening the mixer.'),
  });
  await assert.rejects(
    player.enableCallOutput('call-cable', { getAudioTracks: () => [track] }),
    /selected microphone is unavailable/,
  );
  assert.equal(player.callOutputState().active, false);
  assert.equal(player.callOutputState().mixingMic, false);
});

function sharedGroupCallFixture(enumerate) {
  const groupId = 'shared-device-group';
  const devices = [
    {
      kind: 'audioinput',
      deviceId: 'physical-mic',
      label: 'Microphone (Physical audio)',
      groupId,
    },
    { kind: 'audioinput', deviceId: 'cable-recording', label: 'CABLE Output', groupId },
    { kind: 'audiooutput', deviceId: 'cable-playback', label: 'CABLE Input', groupId },
  ];
  const track = Object.assign(new EventTarget(), {
    label: devices[0].label,
    readyState: 'live',
    getSettings: () => ({ deviceId: 'physical-mic', groupId }),
  });
  const microphone = { getAudioTracks: () => [track] };
  let contexts = 0,
    mixed = 0;
  const player = new VoicePlayer({
    onState() {},
    onError: assert.fail,
    mediaDevices: Object.assign(new EventTarget(), {
      enumerateDevices: () => (enumerate ? enumerate(devices, track) : Promise.resolve(devices)),
    }),
    enumerateCallOutputs: async () => [devices[2]],
    callContextFactory: (sinkId) => {
      contexts++;
      return Object.assign(new EventTarget(), {
        sinkId,
        state: 'running',
        destination: {},
        async setSinkId(value) {
          this.sinkId = value;
        },
        createDynamicsCompressor: () => ({
          threshold: {},
          knee: {},
          ratio: {},
          attack: {},
          release: {},
          connect() {},
          disconnect() {},
        }),
        createMediaStreamSource: (stream) => {
          assert.equal(stream, microphone);
          mixed++;
          return { connect() {}, disconnect() {} };
        },
        createGain: () => ({ gain: {}, connect() {}, disconnect() {} }),
        async close() {
          this.state = 'closed';
        },
      });
    },
  });
  return { player, microphone, track, contexts: () => contexts, mixed: () => mixed };
}

test('a freshly verified distinct cable route accepts shared group metadata without opening a second mic', async () => {
  const fixture = sharedGroupCallFixture();
  const state = await fixture.player.enableCallOutput('cable-playback', fixture.microphone);
  assert.equal(state.available, true);
  assert.equal(state.mixingMic, true);
  assert.equal(fixture.contexts(), 1);
  assert.equal(fixture.mixed(), 1);
  fixture.player.disableCallOutput();
});

test('lost input or failed fresh enumeration cannot open a same-group call sink', async () => {
  for (const mode of ['unplug', 'unavailable', 'retarget']) {
    const fixture = sharedGroupCallFixture(async (devices, track) => {
      if (mode === 'unavailable') throw new Error('Enumeration unavailable');
      if (mode === 'unplug') track.readyState = 'ended';
      if (mode === 'retarget')
        track.getSettings = () => ({ deviceId: 'different-mic', groupId: 'shared-device-group' });
      return devices;
    });
    await assert.rejects(
      fixture.player.enableCallOutput('cable-playback', fixture.microphone),
      mode === 'unplug' ? /selected microphone is unavailable/ : /separate from your microphone/,
    );
    assert.equal(fixture.contexts(), 0);
    assert.equal(fixture.mixed(), 0);
    assert.equal(fixture.player.callOutputState().active, false);
  }
});

test('cancelling while proving a shared-group route does not recreate the call output', async () => {
  let resolveDevices;
  const fixture = sharedGroupCallFixture(
    (devices) =>
      new Promise((resolve) => {
        resolveDevices = () => resolve(devices);
      }),
  );
  const pending = fixture.player.enableCallOutput('cable-playback', fixture.microphone);
  await delay(0);
  assert.equal(typeof resolveDevices, 'function');
  fixture.player.disableCallOutput();
  resolveDevices();
  const state = await pending;
  assert.equal(state.active, false);
  assert.equal(fixture.contexts(), 0);
  assert.equal(fixture.mixed(), 0);
});

test('an approved call mirrors Capri to both outputs and keeps only the selected microphone in the call mixer', async () => {
  const deviceId = 'virtual-mic-playback';
  const mediaDevices = new EventTarget();
  let devices = [{ deviceId, label: 'Test cable' }];
  const errors = [],
    routes = [],
    micRoutes = [];
  const track = Object.assign(new EventTarget(), { readyState: 'live' });
  const microphone = { getAudioTracks: () => [track] };
  const context = (sinkId) =>
    Object.assign(new EventTarget(), {
      sinkId,
      state: 'running',
      currentTime: 0,
      destination: { sinkId },
      createGain() {
        return {
          gain: {
            setTargetAtTime(value) {
              this.value = value;
            },
          },
          get sinkId() {
            return this.destination?.sinkId;
          },
          connect(destination) {
            this.destination = destination;
          },
          disconnect() {
            this.disconnected = true;
          },
        };
      },
      createDynamicsCompressor() {
        return {
          threshold: {},
          knee: {},
          ratio: {},
          attack: {},
          release: {},
          connect(destination) {
            this.sinkId = destination.sinkId;
          },
          disconnect() {},
        };
      },
      createMediaStreamSource(stream) {
        assert.equal(stream, microphone);
        const source = {
          connect(destination) {
            this.destination = destination;
          },
          disconnect() {
            this.disconnected = true;
          },
        };
        micRoutes.push(source);
        return source;
      },
      createBuffer: () => ({ copyToChannel() {} }),
      createBufferSource() {
        return {
          connect(destination) {
            this.destination = destination;
          },
          disconnect() {},
          start() {
            routes.push(this);
          },
          stop() {
            this.stopped = true;
          },
        };
      },
      async setSinkId(id) {
        this.sinkId = id;
        this.destination.sinkId = id;
      },
      async close() {
        this.state = 'closed';
      },
    });
  const speaker = context('speakers');
  let call;
  const player = new VoicePlayer({
    contextFactory: () => speaker,
    callContextFactory: () => (call = context(null)),
    mediaDevices,
    enumerateCallOutputs: async () => devices,
    onState: () => {},
    onError: (error) => errors.push(error.message),
  });
  await player.setSpeakerDevice('speakers');
  const play = async (id, options, reply = false) => {
    if (reply) player.beginReply(id);
    else player.begin(id, options);
    player.accept({
      turnId: id,
      sequence: 0,
      text: 'Test audio',
      sampleRate: 24000,
      pcm: new Uint8Array(new Float32Array([0.2, -0.1]).buffer),
    });
    await delay(0);
  };
  await assert.rejects(player.enableCallOutput('default'), /specific call output/);
  for (const label of ['Stereo Mix (Test Audio)', 'Microphone (Steam Streaming Microphone)']) {
    track.label = label;
    await assert.rejects(
      player.enableCallOutput(deviceId, microphone),
      /Select a physical microphone/,
    );
  }
  track.label = 'Test microphone';
  devices[0].groupId = 'cable';
  track.getSettings = () => ({ groupId: 'cable' });
  await assert.rejects(
    player.enableCallOutput(deviceId, microphone),
    /separate from your microphone/,
  );
  track.getSettings = () => ({ groupId: 'mic' });
  await play('disabled', { call: true });
  assert.equal(routes.length, 0);
  assert.match(errors.pop(), /Call audio output is unavailable/);
  player.setMicrophoneGain(800);
  assert.equal((await player.enableCallOutput(deviceId, microphone)).mixingMic, true);
  assert.equal(player.callOutputState().shareReplies, true);
  const micGain = micRoutes[0].destination;
  assert.equal(micGain.sinkId, deviceId);
  assert.equal(micGain.gain.value, 8);
  await play('ordinary');
  await play('explicit', { call: true });
  player.setMicrophoneGain(0);
  assert.equal(micGain.gain.value, 0);
  assert.equal(player.callOutput.voiceGain.gain.value, 0.5);
  assert.deepEqual(
    routes.map(({ destination }) => destination.sinkId),
    ['speakers', 'speakers', deviceId],
  );
  assert.equal(player.context, speaker);
  devices = [];
  mediaDevices.dispatchEvent(new Event('devicechange'));
  await delay(0);
  assert.equal(routes[1].stopped, true);
  assert.equal(routes[2].stopped, true);
  assert.equal(micRoutes[0].disconnected, true);
  assert.equal(micGain.disconnected, true);
  assert.equal(call.state, 'closed');
  assert.deepEqual(player.callOutputState(), {
    deviceId,
    active: true,
    available: false,
    mixingMic: false,
    shareReplies: false,
  });
  await play('disconnected', { call: true });
  assert.equal(routes.length, 3);
  assert.match(errors.pop(), /Call audio output is unavailable/);
  player.disableCallOutput();
  assert.equal(player.callOutputState().active, false);
  await play('ordinary-after-loss');
  assert.equal(routes[3].destination.sinkId, 'speakers');
  assert.deepEqual(errors, []);

  devices = [{ deviceId, label: 'Test cable' }];
  await player.enableCallOutput(deviceId, microphone);
  routes.length = 0;
  await play('shared-conversation', undefined, true);
  assert.deepEqual(
    routes.map(({ destination }) => destination.sinkId),
    ['speakers', deviceId],
  );
  player.setCallReplySharing(false);
  assert.equal(player.turnId, null, 'Turning sharing off immediately stops the shared reply.');
  assert.equal(
    routes.every((source) => source.stopped),
    true,
  );
  routes.length = 0;
  await play('private-conversation', undefined, true);
  assert.deepEqual(
    routes.map(({ destination }) => destination.sinkId),
    ['speakers'],
  );
  player.setCallReplySharing(true);
  routes.length = 0;
  await play('local-voice-preview');
  assert.deepEqual(
    routes.map(({ destination }) => destination.sinkId),
    ['speakers'],
  );
  player.disableCallOutput();
  routes.length = 0;
  await play('conversation-after-disconnect', undefined, true);
  assert.deepEqual(
    routes.map(({ destination }) => destination.sinkId),
    ['speakers'],
  );
  assert.equal(player.callOutputState().shareReplies, false);
  assert.throws(() => player.setCallReplySharing(true), /unavailable/);
  assert.deepEqual(errors, []);
});

test('disabling a pending call output cannot activate it after device enumeration', async () => {
  let resolveDevices,
    sinkChanges = 0,
    closes = 0;
  const player = new VoicePlayer({
    callContextFactory: () => ({
      setSinkId: () => sinkChanges++,
      close: async () => closes++,
    }),
    enumerateCallOutputs: () =>
      new Promise((resolve) => {
        resolveDevices = resolve;
      }),
  });
  const enabling = player.enableCallOutput('test-device');
  player.disableCallOutput();
  resolveDevices([{ deviceId: 'test-device', label: 'Test cable' }]);
  assert.deepEqual(await enabling, {
    deviceId: '',
    active: false,
    available: false,
    mixingMic: false,
    shareReplies: false,
  });
  assert.equal(sinkChanges, 0);
  assert.equal(closes, 0, 'Cancelled enumeration must not create an audio context.');
});

test('a ready VAC receives 24 kHz speech even when the local speaker cannot unlock', async () => {
  const deviceId = 'approved-call-cable';
  const played = [],
    errors = [];
  let selected;
  const context = {
    state: 'suspended',
    sampleRate: 48000,
    sinkId: deviceId,
    currentTime: 0,
    destination: {},
    setSinkId() {
      assert.fail('The requested sink was bound at construction.');
    },
    async resume() {
      this.state = 'running';
    },
    async close() {
      this.state = 'closed';
    },
    createBuffer(channels, length, sampleRate) {
      assert.equal(channels, 1);
      assert.equal(sampleRate, 24000, 'PCM keeps its true source rate for native resampling.');
      return { duration: length / sampleRate, copyToChannel() {} };
    },
    createBufferSource() {
      return {
        connect() {},
        disconnect() {},
        stop() {},
        start() {
          played.push(this.buffer.duration);
        },
      };
    },
  };
  const player = new VoicePlayer({
    callContextFactory: (id) => {
      selected = id;
      return context;
    },
    contextFactory: () => {
      throw new Error('Speaker unavailable');
    },
    enumerateCallOutputs: async () => [{ deviceId }],
    onState() {},
    onError: (error) => errors.push(error.message),
  });
  await player.enableCallOutput(deviceId);
  assert.equal(selected, deviceId);
  assert.equal(context.state, 'running', 'A speech-only VAC also resumes during setup.');
  player.begin('call', { call: true });
  player.accept({
    turnId: 'call',
    sequence: 0,
    text: 'Test.',
    sampleRate: 24000,
    pcm: new Uint8Array(new Float32Array(24000).buffer),
  });
  await delay(0);
  assert.deepEqual(played, [1]);
  assert.deepEqual(errors, []);
  player.disableCallOutput();
});

test('Steam transport cannot be enabled through a stale device ID or reported as a call cable', async () => {
  let contexts = 0;
  const player = new VoicePlayer({
    enumerateCallOutputs: async () => [
      { deviceId: 'steam', label: 'Microphone (Steam Streaming Microphone)' },
      { deviceId: 'vb-cable', label: 'CABLE Input (VB-Audio Virtual Cable)' },
    ],
    contextFactory: () => {
      contexts++;
      assert.fail('Rejected transport must not open a local monitor.');
    },
    callContextFactory: () => {
      contexts++;
      assert.fail('Rejected transport must not open the call mixer.');
    },
    onState() {},
    onError: assert.fail,
  });
  assert.equal(await player.hasCallOutput('steam'), false);
  assert.equal(await player.hasCallOutput('vb-cable'), true);
  await assert.rejects(player.enableCallOutput('steam'), /Install VB-CABLE/);
  assert.equal(contexts, 0);
  assert.equal(player.callOutputState().active, false);
  assert.equal(player.callOutputState().available, false);
  assert.equal(player.callOutputState().shareReplies, false);
});

test('the native VAC context uses its selected sink clock and stays within a mono endpoint limit', async () => {
  const previous = globalThis.AudioContext;
  try {
    for (const nativeRate of [44100, 48000]) {
      let options, context;
      globalThis.AudioContext = class {
        constructor(value) {
          options = value;
          context = this;
          this.sinkId = value.sinkId;
          this.sampleRate = value.sampleRate ?? nativeRate;
          this.state = 'running';
          let channels = 2;
          this.destination = {
            maxChannelCount: 1,
            channelCountMode: 'max',
            get channelCount() {
              return channels;
            },
            set channelCount(value) {
              assert.equal(value, 1, 'The mono cable cannot accept an extra channel.');
              channels = value;
            },
          };
        }
        setSinkId() {
          assert.fail('No silent sink should be retargeted.');
        }
        async close() {
          this.state = 'closed';
        }
      };
      const player = new VoicePlayer({
        enumerateCallOutputs: async () => [{ deviceId: 'test-cable' }],
        contextFactory: () => {
          throw new Error('No local monitor needed');
        },
        onState() {},
        onError: assert.fail,
      });
      try {
        await player.enableCallOutput('test-cable');
        assert.deepEqual(options, { latencyHint: 'interactive', sinkId: 'test-cable' });
        assert.equal(context.sampleRate, nativeRate);
        assert.equal(context.destination.channelCount, 1);
        assert.equal(context.destination.channelCountMode, 'explicit');
        assert.equal(player.callOutputState().available, true);
      } finally {
        player.disableCallOutput();
      }
    }
  } finally {
    if (previous === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = previous;
  }
});

test('length-prefixed streaming synthesis emits progressive continuation chunks and falls back cleanly on 404', async () => {
  const events = [];
  const requestedPaths = [];
  let failStreamWith404 = false;
  const frame = (samples) => {
    const payload = new Uint8Array(new Float32Array(samples).buffer);
    const out = new Uint8Array(4 + payload.byteLength);
    new DataView(out.buffer).setUint32(0, payload.byteLength, true);
    out.set(payload, 4);
    return out;
  };
  const eof = new Uint8Array(4);
  const voice = new VoiceService({
    url: 'http://127.0.0.1:8101',
    headers: () => ({ authorization: 'private' }),
    emit: (event) => events.push(event),
    fetchImpl: async (url) => {
      const pathname = new URL(url).pathname;
      requestedPaths.push(pathname);
      if (pathname === '/prepare') {
        return new Response(JSON.stringify({ ready: true, tokenStreaming: true }), {
          headers: { 'content-type': 'application/json' },
        });
      }
      if (pathname === '/synthesize-stream') {
        if (failStreamWith404) return new Response(null, { status: 404 });
        const chunk0 = frame([0.1, -0.2, 0.3]);
        const chunk1 = frame([0.4, -0.5, 0.6]);
        return new Response(
          new ReadableStream({
            start(controller) {
              // Deliberately split across frame header boundary.
              controller.enqueue(chunk0.subarray(0, 3));
              controller.enqueue(chunk0.subarray(3));
              controller.enqueue(chunk1);
              controller.enqueue(eof);
              controller.close();
            },
          }),
          {
            headers: {
              'content-type': 'application/octet-stream',
              'x-sample-rate': '24000',
              'x-stream-framing': 'length-prefixed-f32le',
              'x-t3-ms': '180',
              'x-decoder-ms': '140',
            },
          },
        );
      }
      return pcm();
    },
  });
  await voice.prepareLanguage();
  assert.equal(voice.tokenStreaming, true);
  turn(voice, 'stream-turn', 'First complete sentence.');
  await until(() => events.some((e) => e.type === 'voice.generated' && e.turnId === 'stream-turn'));
  const audio = events.filter((e) => e.type === 'voice.audio');
  assert.equal(audio.length, 2);
  assert.equal(audio[0].sequence, 0);
  assert.equal(audio[0].streamContinuation, undefined);
  assert.equal(audio[1].sequence, 1);
  assert.equal(audio[1].streamContinuation, true);
  assert.equal(audio[0].streamGroup, audio[1].streamGroup);
  assert.deepEqual(new Float32Array(audio[0].pcm.buffer), new Float32Array([0.1, -0.2, 0.3]));
  assert.deepEqual(new Float32Array(audio[1].pcm.buffer), new Float32Array([0.4, -0.5, 0.6]));

  // Verify automatic fallback to /synthesize if /synthesize-stream returns 404.
  failStreamWith404 = true;
  turn(voice, 'fallback-turn', 'Second sentence.');
  await until(() =>
    events.some((e) => e.type === 'voice.generated' && e.turnId === 'fallback-turn'),
  );
  assert.equal(voice.tokenStreaming, false);
  assert.deepEqual(requestedPaths, [
    '/prepare',
    '/synthesize-stream',
    '/synthesize-stream',
    '/synthesize',
  ]);
  voice.close();
});

test('VoicePlayer schedules streamed continuation chunks sample-accurately without duplicate subtitle starts and stops all on cancel', async () => {
  const scheduled = [];
  const playback = [];
  let fakeTime = 1.0;
  const context = {
    state: 'running',
    get currentTime() {
      return fakeTime;
    },
    destination: {},
    createBuffer: (_ch, length, sr) => ({
      length,
      sampleRate: sr,
      duration: length / sr,
      copyToChannel() {},
    }),
    createBufferSource: () => {
      const source = {
        connect() {},
        disconnect() {},
        start(when) {
          this.startedAt = when;
          scheduled.push(this);
        },
        stop() {
          this.stopped = true;
        },
      };
      return source;
    },
  };
  const player = new VoicePlayer({
    onState() {},
    onPlayback: (ev) => playback.push(ev),
    onError: assert.fail,
    contextFactory: () => context,
  });
  const halfSec = new Uint8Array(new Float32Array(12000).buffer);
  player.begin('gapless');
  player.accept({
    turnId: 'gapless',
    sequence: 0,
    text: 'A sentence streamed in two chunks.',
    sampleRate: 24000,
    pcm: halfSec,
    streamGroup: 'g0',
  });
  await delay(0);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].startedAt, 1.0);
  assert.equal(playback.filter((e) => e.type === 'started').length, 1);

  // Continuation arrives while chunk 0 is still playing (fakeTime = 1.2 < 1.5).
  fakeTime = 1.2;
  player.accept({
    turnId: 'gapless',
    sequence: 1,
    text: 'A sentence streamed in two chunks.',
    sampleRate: 24000,
    pcm: halfSec,
    streamGroup: 'g0',
    streamContinuation: true,
  });
  // Must be pre-scheduled synchronously at the exact sample boundary 1.5s.
  assert.equal(scheduled.length, 2);
  assert.equal(scheduled[1].startedAt, 1.5);
  assert.equal(playback.filter((e) => e.type === 'started').length, 1);

  // Chunk 0 ends while chunk 1 is still active -> sentence must not emit 'ended' yet.
  scheduled[0].onended();
  assert.equal(playback.filter((e) => e.type === 'ended').length, 0);
  assert.ok(player.source);

  // Calling stop() cancels remaining scheduled sources cleanly.
  player.stop();
  assert.equal(scheduled[1].stopped, true);
  assert.equal(player.source, null);
});

test('VoicePlayer balances playback events when a continuation arrives after a gap', async () => {
  const scheduled = [];
  const playback = [];
  let fakeTime = 1.0;
  const context = {
    state: 'running',
    get currentTime() {
      return fakeTime;
    },
    destination: {},
    createBuffer: (_ch, length, sr) => ({
      length,
      sampleRate: sr,
      duration: length / sr,
      copyToChannel() {},
    }),
    createBufferSource: () => {
      const source = {
        connect() {},
        disconnect() {},
        start(when) {
          this.startedAt = when;
          scheduled.push(this);
        },
        stop() {
          this.stopped = true;
        },
      };
      return source;
    },
  };
  const player = new VoicePlayer({
    onState() {},
    onPlayback: (ev) => playback.push(ev),
    onError: assert.fail,
    contextFactory: () => context,
  });
  const halfSec = new Uint8Array(new Float32Array(12000).buffer);
  player.begin('gapless');
  player.accept({
    turnId: 'gapless',
    sequence: 0,
    text: 'A sentence streamed in two chunks.',
    sampleRate: 24000,
    pcm: halfSec,
    streamGroup: 'g0',
  });
  await delay(0);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].startedAt, 1.0);
  assert.equal(playback.filter((e) => e.type === 'started').length, 1);

  scheduled[0].onended();
  fakeTime = 2;
  player.accept({
    turnId: 'gapless',
    sequence: 1,
    text: 'Late continuation',
    sampleRate: 24000,
    pcm: halfSec,
    streamGroup: 'g0',
    streamContinuation: true,
  });
  await delay(0);
  scheduled[1].onended();
  assert.deepEqual(
    playback.map((event) => event.type),
    ['started', 'ended', 'started', 'ended'],
  );
  player.stop();
});

test('a truncated voice stream is never replayed or cached as a complete reply', async () => {
  const events = [];
  const requests = [];
  const voice = new VoiceService({
    url: 'http://127.0.0.1:8101',
    headers: () => ({}),
    emit: (event) => events.push(event),
    tokenStreaming: true,
    fetchImpl: async (url) => {
      requests.push(new URL(url).pathname);
      if (url.endsWith('/cancel')) return new Response(null, { status: 204 });
      // A valid 4-byte sample followed by a truncated frame, with no end marker.
      return new Response(Uint8Array.of(4, 0, 0, 0, 0, 0, 0, 0, 8, 0, 0, 0, 1), {
        headers: {
          'content-type': 'application/octet-stream',
          'x-sample-rate': '24000',
          'x-stream-framing': 'length-prefixed-f32le',
        },
      });
    },
  });
  voice.setReady(true);
  turn(voice, 'truncated', 'An incomplete sentence.');
  await until(() => events.some((event) => event.type === 'voice.error'));
  assert.deepEqual(requests, ['/synthesize-stream', '/cancel']);
  assert.equal(events.filter((event) => event.type === 'voice.audio').length, 1);
  assert.equal(
    events.some((event) => event.type === 'voice.generated'),
    false,
  );
  assert.equal(voice.replyCache.replies.size, 0);
});

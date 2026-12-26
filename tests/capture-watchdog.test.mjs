import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CaptureWatchdog,
  MAX_RESTARTS,
  STALL_MS,
} from '../apps/desktop/renderer/capture-watchdog.mjs';
import { MicrophoneClient } from '../apps/desktop/renderer/microphone.mjs';

const clocked = (options = {}) => {
  const clock = { time: 1000 };
  return { clock, dog: new CaptureWatchdog({ ...options, now: () => clock.time }) };
};

test('nothing is reported before capture starts or after it is stopped on purpose', () => {
  const { clock, dog } = clocked();
  clock.time += STALL_MS * 10;
  assert.equal(dog.check(), 'ok');
  dog.packet(); // a late packet from a stopped capture does not arm it
  clock.time += STALL_MS * 10;
  assert.equal(dog.check(), 'ok');
  dog.arm();
  dog.disarm();
  clock.time += STALL_MS * 10;
  assert.equal(dog.check(), 'ok');
});

test('steady packets keep capture healthy, a long gap asks for a restart', () => {
  const { clock, dog } = clocked();
  dog.arm();
  for (let i = 0; i < 100; i++) {
    clock.time += 100;
    dog.packet();
    assert.equal(dog.check(), 'ok');
  }
  clock.time += STALL_MS - 1;
  assert.equal(dog.check(), 'ok');
  clock.time += 1;
  assert.equal(dog.check(), 'restart');
  // Until the restarted capture arms it again there is nothing to judge.
  clock.time += STALL_MS * 3;
  assert.equal(dog.check(), 'ok');
});

test('capture that never delivers a packet after starting is also restarted', () => {
  const { clock, dog } = clocked();
  dog.arm();
  clock.time += STALL_MS;
  assert.equal(dog.check(), 'restart');
});

test('it gives up when capture keeps stalling, and forgives old stalls', () => {
  const { clock, dog } = clocked({ windowMs: 60000 });
  for (let i = 0; i < MAX_RESTARTS; i++) {
    dog.arm();
    clock.time += STALL_MS;
    assert.equal(dog.check(), 'restart', 'stall ' + i);
  }
  dog.arm();
  clock.time += STALL_MS;
  assert.equal(dog.check(), 'give-up');
  assert.equal(dog.check(), 'ok'); // disarmed after giving up
  clock.time += 60000; // the earlier stalls are now outside the window
  dog.arm();
  clock.time += STALL_MS;
  assert.equal(dog.check(), 'restart');
});

test('invalid limits are refused', () => {
  assert.throws(() => new CaptureWatchdog({ stallMs: 0 }), TypeError);
  assert.throws(() => new CaptureWatchdog({ maxRestarts: -1 }), TypeError);
  assert.throws(() => new CaptureWatchdog({ maxRestarts: 1.5 }), TypeError);
  assert.throws(() => new CaptureWatchdog({ windowMs: 0 }), TypeError);
});

function listeningClient() {
  const calls = [];
  const errors = [];
  const client = new MicrophoneClient({
    api: {
      stopMicrophone: async (id, keepModelWarm) => {
        calls.push(['stop', id, keepModelWarm]);
      },
      microphoneAudio: async () => ({ accepted: true }),
    },
    onState: () => {},
    onText: () => {},
    onInterrupt: () => {},
    onError: (message) => errors.push(message),
    onLevel: () => {},
  });
  const clock = { time: 0 };
  client.watchdog = new CaptureWatchdog({ now: () => clock.time });
  client.start = async () => {
    calls.push(['start']);
  };
  const begin = () => {
    const run = { id: 'session-' + calls.length, queue: [], sequence: 0, pumping: false };
    client.run = run;
    client.state = { ...client.state, status: 'listening', available: true, modelLoaded: true };
    client.watchdog.arm();
    return run;
  };
  return { client, calls, errors, clock, begin };
}

test('a stalled microphone is stopped, keeps its model and starts again', () => {
  const { client, calls, errors, clock, begin } = listeningClient();
  const run = begin();
  clock.time += 1000;
  client.capturePacket(run, { pcm: new ArrayBuffer(8), rms: 0 });
  client.watchCapture(run);
  assert.deepEqual(calls, []);
  clock.time += STALL_MS;
  client.watchCapture(run);
  assert.deepEqual(calls, [['stop', run.id, true], ['start']]);
  assert.equal(client.run, null);
  assert.equal(client.state.modelLoaded, true);
  assert.deepEqual(errors, []);
});

test('a microphone that keeps stalling is turned off with an explanation', () => {
  const { client, calls, errors, clock, begin } = listeningClient();
  let run;
  for (let i = 0; i <= MAX_RESTARTS; i++) {
    run = begin();
    clock.time += STALL_MS;
    client.watchCapture(run);
  }
  assert.deepEqual(calls.at(-1), ['stop', run.id, false]);
  assert.equal(calls.filter(([name]) => name === 'start').length, MAX_RESTARTS);
  assert.match(errors[0], /stopped delivering sound/);
  assert.equal(client.state.status, 'off');
});

test('the check ignores a capture that was replaced or is not listening', () => {
  const { client, calls, clock, begin } = listeningClient();
  const old = begin();
  const current = begin();
  clock.time += STALL_MS;
  client.watchCapture(old);
  assert.deepEqual(calls, []);
  client.state = { ...client.state, status: 'starting' };
  client.watchCapture(current);
  assert.deepEqual(calls, []);
});

test('every file the microphone code imports is one the window is allowed to load', () => {
  // The window only receives files named in main/resources.mjs. A missing
  // name stops every script in the window from loading.
  const source = readFileSync(
    new URL('../apps/desktop/renderer/microphone.mjs', import.meta.url),
    'utf8',
  );
  const allowed = readFileSync(
    new URL('../apps/desktop/main/resources.mjs', import.meta.url),
    'utf8',
  );
  const imports = [...source.matchAll(/from '\.\/([^']+)'/g)].map((match) => match[1]);
  assert.ok(imports.includes('capture-watchdog.mjs'));
  for (const name of imports)
    assert.ok(allowed.includes("'" + name + "'"), name + ' is not listed');
});

test('by default it measures time with performance.now', () => {
  const dog = new CaptureWatchdog();
  dog.arm();
  assert.equal(dog.check(), 'ok');
  dog.packet();
  assert.equal(dog.check(), 'ok');
  dog.disarm();
  assert.equal(dog.check(), 'ok');
});

async function withStartedMicrophone(deviceId, check) {
  const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const realAudioContext = globalThis.AudioContext;
  const realWorkletNode = globalThis.AudioWorkletNode;
  const node = () => {
    const audioNode = { disconnect: () => {}, gain: { value: 1 } };
    audioNode.connect = () => audioNode;
    return audioNode;
  };
  globalThis.AudioContext = class {
    constructor() {
      this.currentTime = 0;
      this.destination = {};
      this.audioWorklet = { addModule: async () => {} };
    }
    async resume() {}
    createMediaStreamSource() {
      return node();
    }
    createGain() {
      return node();
    }
    async close() {}
  };
  globalThis.AudioWorkletNode = class {
    constructor() {
      this.port = {};
      Object.assign(this, node());
    }
  };
  const tracks = [];
  const constraints = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async (options) => {
          constraints.push(options);
          const track = Object.assign(new EventTarget(), { label: 'Test mic', stop() {} });
          tracks.push(track);
          return { getTracks: () => [track], getAudioTracks: () => [track] };
        },
      },
    },
  });
  const calls = [];
  let sessionNumber = 0;
  const client = new MicrophoneClient({
    api: {
      startMicrophone: async () => ({ sessionId: `session-${++sessionNumber}`, deviceId }),
      microphoneReady: async () => {},
      microphonePlayback: async () => {},
      stopMicrophone: async (id, keepModelWarm) => calls.push(['stop', id, keepModelWarm]),
    },
    onState: () => {},
    onText: () => {},
    onInterrupt: () => {},
    onError: (message) => calls.push(['error', message]),
    onLevel: () => {},
  });
  client.state = { ...client.state, available: true };
  try {
    await client.start();
    await check({ client, calls, tracks, constraints });
  } finally {
    client.stop(false);
    if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator);
    else delete globalThis.navigator;
    globalThis.AudioContext = realAudioContext;
    globalThis.AudioWorkletNode = realWorkletNode;
  }
}

test('a microphone that starts listening arms the watchdog and checks it every second', async () => {
  await withStartedMicrophone('device-1', ({ client, calls }) => {
    assert.deepEqual(calls, []);
    assert.equal(client.state.status, 'listening');
    assert.equal(client.run.id, 'session-1');
    assert.ok(client.run.watch, 'a watch interval is running');
    client.stop(false);
    assert.equal(client.run, null);
  });
});

test('an ended default microphone capture reopens the system default with a bounded retry', async () => {
  await withStartedMicrophone('', async ({ client, calls, tracks, constraints }) => {
    for (let i = 0; i < MAX_RESTARTS; i++) {
      tracks[i].dispatchEvent(new Event('ended'));
      await new Promise(setImmediate);
      assert.equal(client.state.status, 'listening');
      assert.equal(client.run.id, `session-${i + 2}`);
      assert.deepEqual(calls[i], ['stop', `session-${i + 1}`, true]);
    }
    assert.ok(constraints.every(({ audio }) => !Object.hasOwn(audio, 'deviceId')));
    tracks[0].dispatchEvent(new Event('ended')); // delayed event from the old capture
    assert.equal(calls.length, MAX_RESTARTS);
    tracks[MAX_RESTARTS].dispatchEvent(new Event('ended'));
    await new Promise(setImmediate);
    assert.equal(client.state.status, 'off');
    assert.equal(tracks.length, MAX_RESTARTS + 1);
    assert.match(calls.at(-1)[1], /microphone disconnected/);
  });
});

test('an ended explicitly chosen microphone capture stays off without changing devices', async () => {
  await withStartedMicrophone('device-1', async ({ client, calls, tracks, constraints }) => {
    tracks[0].dispatchEvent(new Event('ended'));
    await new Promise(setImmediate);
    assert.equal(client.state.status, 'off');
    assert.deepEqual(
      constraints.map(({ audio }) => audio.deviceId),
      [{ exact: 'device-1' }],
    );
    assert.deepEqual(calls[0], ['stop', 'session-1', false]);
    assert.match(calls[1][1], /microphone disconnected/);
  });
});

test('an ended event after the user stopped the microphone does not reopen capture', async () => {
  await withStartedMicrophone('', async ({ client, calls, tracks }) => {
    client.stop();
    tracks[0].dispatchEvent(new Event('ended'));
    await new Promise(setImmediate);
    assert.equal(client.state.status, 'off');
    assert.equal(tracks.length, 1);
    assert.deepEqual(calls, [['stop', 'session-1', false]]);
  });
});

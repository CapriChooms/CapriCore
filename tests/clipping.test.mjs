// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, readdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clipIntent } from '../apps/desktop/clip-command.mjs';
import { characterWakeAddress } from '../apps/desktop/wake-phrase.mjs';
import { CapriCore } from '../packages/core/src/index.mjs';
import { clippingSkill } from '../packages/skills/src/clipping/index.mjs';
import { skillPreferences } from '../packages/skills/src/settings-catalog.mjs';
import {
  rates,
  sizes,
  bitrates,
  bufferBytes,
  clipDefaults,
  clipVolumeDb,
  clipVolumePercent,
  clipVolumeText,
  maxClipVolume,
  silentDb,
  validClipSettings,
  resolveClip,
} from '../packages/skills/src/clipping/settings.mjs';
import {
  boxes,
  fragments,
  ReplayBuffer,
  reclaimBuffers,
} from '../integrations/clipping/buffer.mjs';
import { connectAudio, stereoBlock, stereoClock } from '../integrations/clipping/audio.mjs';
import { captureArgs } from '../integrations/clipping/ffmpeg.mjs';

const cfg = { ...clipDefaults, display: 'main' };
const devices = {
  displays: [{ id: 'main', width: 1920, height: 1080, hz: 144, adapter: 1, output: 2 }],
  audio: [
    { id: 'out', kind: 'output' },
    { id: 'mic', kind: 'input' },
  ],
  encoders: { h264: 'h264_nvenc' },
};
test('video and PNG intents stay distinct and require an explicit local command', () => {
  for (const text of [
    'Hey Capri, clip that!',
    'Capri clip it',
    'clip this',
    'Капри, сохрани клип',
    'сделай клип',
    'Клипни это!',
  ])
    assert.equal(clipIntent(text), 'video', text);
  assert.equal(clipIntent('Джонни, сохрани клип', characterWakeAddress('johnny')), 'video');
  for (const text of ['take a screenshot', 'save a screen shot', 'Сделай снимок экрана'])
    assert.equal(clipIntent(text), 'screenshot');
  for (const text of [
    'Не сохраняй клип',
    'What does clip that mean?',
    'выключи запись',
    '"clip that"',
    'don’t clip this',
    'save clip and upload',
  ])
    assert.equal(clipIntent(text), false);
});
test('duration has exactly 40 valid ticks, including both endpoints', () => {
  assert.equal(skillPreferences()['capri.clipping'].enabled, false);
  const values = Array.from({ length: 620 }, (_, seconds) => seconds).filter((seconds) =>
    validClipSettings({ ...cfg, seconds }),
  );
  assert.deepEqual(
    values,
    Array.from({ length: 40 }, (_, i) => (i + 1) * 15),
  );
  for (const field of [
    { seconds: NaN },
    { display: 3 },
    { args: [] },
    { codec: 'h264 -i file' },
    { disk: 1 },
    { fps: Infinity },
    { split: 1 },
    { mbps: '10' },
  ])
    assert.ok(!validClipSettings({ ...cfg, ...field }));
});
test('current refresh is the final option, native image retains aspect without upscaling', () => {
  assert.deepEqual(rates(144), [30, 60, 90, 120, 144]);
  assert.deepEqual(rates(165), [30, 60, 90, 120, 150, 165]);
  assert.deepEqual(rates(59.94), [30, 59.94]);
  assert.deepEqual(rates(24), [24]);
  assert.deepEqual(rates(120), [30, 60, 90, 120]);
  assert.deepEqual(
    sizes({ width: 1080, height: 1920 }).map(({ w, h }) => [w, h]),
    [
      [360, 640],
      [720, 1280],
      [1080, 1920],
    ],
  );
  assert.deepEqual(sizes({ width: 3440, height: 1440 }).at(-1), {
    height: 1440,
    w: 3440,
    h: 1440,
    native: true,
  });
  assert.deepEqual(
    sizes({ width: 1366, height: 768 }).map((s) => s.height),
    [360, 720, 768],
  );
});
test('rate budget depends on codec, pixel count, frame rate and output track count', () => {
  const size = { w: 1920, h: 1080 };
  assert.deepEqual(
    ['h264', 'hevc', 'av1'].map((id) => bitrates(id, size, 60).target),
    [12, 9, 8],
  );
  assert.ok(bitrates('av1', size, 120).target > bitrates('av1', size, 60).target);
  assert.ok(bitrates('av1', size, 60).target > bitrates('av1', { w: 1280, h: 720 }, 60).target);
  const both = { ...cfg, system: 'out', microphone: 'mic' };
  assert.ok(bufferBytes(both, 8) < bufferBytes({ ...both, split: true }, 8));
});
test('validate host capabilities again on start and never substitute missing audio or video', () => {
  for (const update of [
    { display: 'stale' },
    { height: 1440 },
    { fps: 145 },
    { fps: 65 },
    { codec: 'av1' },
    { mbps: 200 },
    { system: 'mic' },
    { microphone: 'out' },
  ])
    assert.throws(() => resolveClip({ ...cfg, ...update }, devices));
  const args = captureArgs(
    resolveClip({ ...cfg, system: 'out', microphone: 'mic', split: true }, devices),
    'win32',
  );
  assert.ok(args.includes('d3d11va=capri:1'));
  assert.ok(args.includes('h264_nvenc'));
  assert.ok(!args.includes('-thread_queue_size'));
  assert.match(args.join(' '), /ddagrab=output_idx=2/);
  assert.doesNotMatch(args.join(' '), /hwdownload|libx264|amix/);
  assert.equal(args.filter((x) => x === '-map').length, 3);
  assert.match(
    captureArgs(resolveClip({ ...cfg, system: 'out', microphone: 'mic' }, devices), 'win32').join(
      ' ',
    ),
    /amix/,
  );
});
test('capture never schedules video in the graph waiting for audio packets', () => {
  const screen = { ...devices.displays[0], width: 2560, height: 1440, hz: 180 };
  for (const recording of [false, true]) {
    for (const fps of [30, 60, 180]) {
      for (const sound of [
        {},
        { system: 'out' },
        { microphone: 'mic' },
        { system: 'out', microphone: 'mic' },
        { system: 'out', microphone: 'mic', split: true },
      ]) {
        const settings = { ...cfg, fps, height: 1440, ...sound };
        const resolved = resolveClip(settings, { ...devices, displays: [screen] });
        const args = captureArgs(resolved, 'win32', { recording });
        const graphs = args.flatMap((arg, i) => (arg === '-filter_complex' ? [args[i + 1]] : []));
        assert.equal(graphs.length, resolved.tracks ? 2 : 1);
        if (fps === 180) assert.match(graphs[0], /:framerate=360:dup_frames=1,fps=180,scale_d3d11/);
        else assert.ok(graphs[0].includes(':framerate=' + fps + ':dup_frames=1,scale_d3d11'));
        assert.match(graphs[0], /^ddagrab=[^;]+scale_d3d11=2560:1440[^;]+\[v\]$/);
        assert.equal(args[args.indexOf('-r') + 1], String(fps));
        assert.equal(args.filter((arg) => arg === '-map').length, 1 + resolved.tracks);
        if (resolved.tracks) {
          assert.ok(
            !args.includes('-shortest'),
            'live PCM cannot wait for the other stream to end',
          );
          const leads = [...graphs[1].matchAll(/asettb=1\/48000,asetpts=PTS\+(\d+)/g)];
          assert.equal(leads.length, resolved.tracks);
          for (const [, samples] of leads)
            assert.equal(args[args.indexOf('-bsf:a') + 1], 'setts=ts=TS-' + samples);
          assert.match(graphs[1], /^\[0:a\]atrim=start_sample=4800,asetpts=PTS-STARTPTS/);
          assert.doesNotMatch(graphs[1], /ddagrab|\[v\]/);
        }
      }
    }
  }
});
test('capture audio volume is bounded and older saved settings use unity gain', () => {
  const legacy = { ...cfg, system: 'out', microphone: 'mic' };
  delete legacy.systemVolume;
  delete legacy.microphoneVolume;
  assert.ok(validClipSettings(legacy));
  const resolved = resolveClip(legacy, devices);
  assert.equal(resolved.systemVolume, 100);
  assert.equal(resolved.microphoneVolume, 100);
  assert.doesNotMatch(captureArgs(resolved, 'win32').join(' '), /volume=/);
  for (const field of ['systemVolume', 'microphoneVolume']) {
    for (const value of [-1, maxClipVolume + 0.0001, '50', null, NaN, Infinity])
      assert.throws(() => resolveClip({ ...legacy, [field]: value }, devices), {
        message: 'options',
      });
  }
});
test('capture gain sliders keep unity, silence, old preferences and the +5 dB ceiling', () => {
  for (let level = 0; level <= 100; level++)
    assert.equal(clipVolumePercent(clipVolumeDb(level), level), level);
  for (let tenth = -401; tenth <= 50; tenth++)
    assert.equal(clipVolumeDb(clipVolumePercent(tenth / 10)), tenth / 10);
  assert.equal(clipVolumePercent(0), 100);
  assert.equal(clipVolumePercent(silentDb), 0);
  assert.equal(clipVolumeText(clipVolumeDb(maxClipVolume), 'дБ'), '+5 дБ');
  assert.equal(clipVolumeText(silentDb, 'dB'), '−∞ dB');
});
test('Clipping applies each source level before mapping separate tracks or mixing', () => {
  const twoSources = {
    ...cfg,
    system: 'out',
    systemVolume: 25,
    microphone: 'mic',
    microphoneVolume: 60,
  };
  function graph(settings, platform, recording) {
    const args = captureArgs(resolveClip(settings, devices), platform, { recording });
    return args[args.lastIndexOf('-filter_complex') + 1];
  }
  for (const platform of ['win32', 'darwin', 'linux']) {
    const mixed = graph(twoSources, platform, false);
    const boosted = graph(
      { ...twoSources, split: true, microphoneVolume: maxClipVolume },
      platform,
      true,
    );
    assert.match(
      boosted,
      /volume=1\.778279[0-9]+,alimiter=limit=0\.98:level=0:latency=1\[track1\]/,
    );
    assert.match(mixed, /volume=0\.25\[track0\]/);
    assert.match(mixed, /volume=0\.6\[track1\];\[track0\]\[track1\]amix/);
    const separate = graph({ ...twoSources, split: true }, platform, true);
    assert.match(separate, /volume=0\.25\[track0\]/);
    assert.match(separate, /volume=0\.6\[track1\]/);
    assert.doesNotMatch(separate, /amix/);
    const micOnly = graph({ ...twoSources, system: '', microphoneVolume: 0 }, platform, false);
    assert.match(micOnly, /volume=0\[track0\]/);
    assert.doesNotMatch(micOnly, /volume=0\.25/);
    const silent = graph({ ...twoSources, system: '', microphone: '' }, platform, false);
    assert.doesNotMatch(silent, /track0|volume=/);
  }
});
function fixture(open) {
  const skillId = 'capri.clipping';
  const core = new CapriCore();
  core.register(clippingSkill, { open, inspect: () => devices, remember: () => {} });
  return (command, input, source = 'settings', signal) =>
    core.call({ skillId, command, input }, { source, signal });
}
test('only local settings and host may arm or save, and saving never implicitly arms', async () => {
  let count = 0;
  const call = fixture(() => {
    count++;
  });
  for (const source of ['telegram', 'mobile', 'companion', 'tool', 'chat']) {
    assert.throws(() => call('start', cfg, source), { code: 'skill_access_denied' });
    assert.throws(() => call('start-recording', cfg, source), { code: 'skill_access_denied' });
    assert.throws(() => call('stop-recording', undefined, source), { code: 'skill_access_denied' });
    assert.throws(() => call('save', undefined, source), { code: 'skill_access_denied' });
  }
  assert.equal((await call('save')).problem, 'inactive');
  assert.equal(count, 0);
});
test('revocation interrupts startup, stale callbacks cannot affect the next session', async () => {
  const first = Promise.withResolvers(),
    runs = [];
  const call = fixture((_, session) => {
    runs.push(session);
    return runs.length === 1 ? first.promise : {};
  });
  const controller = new AbortController();
  const pending = call('start', cfg, 'settings', controller.signal);
  controller.abort();
  assert.ok(runs[0].signal.aborted);
  await call('start', cfg);
  first.resolve({});
  await assert.rejects(pending, { name: 'AbortError' });
  runs[0].failed(Error('audio'));
  runs[0].progress(45);
  assert.equal((await call('snapshot')).phase, 'recording');
  assert.equal((await call('snapshot')).seconds, 0);
  await call('stop');
  assert.ok(runs[1].signal.aborted);
});
test('clip saves may specify an independent duration without altering the buffer settings', async () => {
  const durations = [];
  const call = fixture((options, session) => {
    assert.equal(options.seconds, 60);
    assert.equal(session.mode, 'replay');
    return {
      save(_signal, seconds) {
        durations.push(seconds);
        return { seconds: seconds ?? 60, bytes: 42 };
      },
    };
  });
  await call('start', cfg, 'host');
  for (const durationSeconds of [37, 300, 600]) {
    assert.equal((await call('save', { durationSeconds }, 'host')).last.seconds, durationSeconds);
  }
  assert.equal((await call('save')).last.seconds, 60);
  assert.deepEqual(durations, [37, 300, 600, undefined]);
  for (const durationSeconds of [0, 3.5, 601, '30'])
    assert.throws(() => call('save', { durationSeconds }, 'host'));
  await call('stop');
});
test('manual recording can outlast the replay limit and finalizes once on stop', async () => {
  let run,
    stops = 0;
  const done = Promise.withResolvers();
  const call = fixture((_, session) => {
    run = session;
    return {
      finish() {
        stops++;
        return done.promise;
      },
    };
  });
  assert.equal((await call('start-recording', cfg, 'host')).mode, 'manual');
  run.progress(3601);
  assert.equal((await call('snapshot')).seconds, 3601);
  assert.equal((await call('start', cfg)).problem, 'busy');
  assert.equal((await call('save')).problem, 'busy');
  const stopping = call('stop-recording');
  const duplicate = call('stop-recording');
  assert.equal((await call('snapshot')).phase, 'saving');
  done.resolve({ seconds: 3602, bytes: 42 });
  const expected = { phase: 'off', last: { mode: 'manual', seconds: 3602, bytes: 42 } };
  for (const result of await Promise.all([stopping, duplicate])) {
    assert.equal(result.phase, expected.phase);
    assert.deepEqual(result.last, expected.last);
  }
  assert.equal(stops, 1);
});
test('manual stop while starting cancels capture, and revocation aborts finalization', async () => {
  const ready = Promise.withResolvers();
  const done = Promise.withResolvers();
  let session, finishSignal;
  const handle = {
    finish(signal) {
      finishSignal = signal;
      return done.promise;
    },
  };
  const call = fixture((_, run) => {
    session = run;
    return ready.promise;
  });
  const first = call('start-recording', cfg);
  assert.equal((await call('stop-recording')).phase, 'off');
  assert.equal(session.signal.aborted, true);
  ready.resolve(handle);
  assert.equal((await first).phase, 'off');
  await call('start-recording', cfg);
  const saving = call('stop-recording');
  await Promise.resolve();
  await call('stop');
  assert.equal(finishSignal.aborted, true);
  done.resolve({ seconds: 1, bytes: 42 });
  assert.equal((await saving).last, undefined);
});
test('work is bounded to one save, a stop during export discards its late receipt', async () => {
  const deferred = Promise.withResolvers();
  let signal;
  const call = fixture(() => ({
    save(s) {
      signal = s;
      return deferred.promise;
    },
  }));
  await call('start', cfg);
  const saving = call('save');
  assert.equal((await call('save')).problem, 'busy');
  await call('stop');
  assert.equal(signal.aborted, true);
  deferred.resolve({ seconds: 3, bytes: 5 });
  const result = await saving;
  assert.equal(result.phase, 'off');
  assert.equal(result.last, undefined);
});
test('timestamped PCM lines up stereo frames, pads late input with silence and trims overlaps', () => {
  const queue = [
    { time: 950, data: Buffer.alloc(38400, 1) },
    { time: 1050, data: Buffer.alloc(38400, 2) },
  ];
  assert.deepEqual(
    stereoBlock(queue, 1000),
    Buffer.concat([Buffer.alloc(19200, 1), Buffer.alloc(19200, 2)]),
  );
  assert.deepEqual(
    stereoBlock(queue, 1100),
    Buffer.concat([Buffer.alloc(19200, 2), Buffer.alloc(19200)]),
  );
});
test(
  'WASAPI jitter cannot insert holes or cut samples in a mixed or split capture',
  { timeout: 5000 },
  async (t) => {
    const controller = new AbortController();
    t.after(() => controller.abort());
    const push = [];
    const native = {
      async capture(route, { onPacket }) {
        push[route] = onPacket;
      },
    };
    const done = Promise.withResolvers();
    const feed = await connectAudio([{ route: 0 }, { route: 1 }], native, {
      signal: controller.signal,
      failed: done.reject,
    });
    const start = Date.now() - 800;
    for (const [i, jitter] of [0, 1, -2, 3, 0, -1, 1, 0].entries()) {
      for (const device of [0, 1]) {
        const data = new Float32Array(9600);
        for (let j = 0; j < data.length; j++)
          data[j] = (1 + device * 100000 + i * 9600 + j) / 262144;
        push[device](
          Buffer.from(data.buffer),
          start + (i + 1) * 100 + (device ? -jitter : jitter) / 48,
        );
      }
    }
    const blocks = [];
    feed(
      {
        writableLength: 0,
        write(block) {
          blocks.push(block);
          if (blocks.length === 6) done.resolve();
        },
      },
      start,
    );
    await done.promise;
    controller.abort();
    const expected = new Float32Array(6 * 4800 * 4);
    for (let i = 0; i < expected.length; i++) {
      const channel = i % 4;
      expected[i] =
        (1 + (channel >= 2 ? 100000 : 0) + Math.floor(i / 4) * 2 + (channel % 2)) / 262144;
    }
    assert.ok(Buffer.concat(blocks.slice(0, 6)).equals(Buffer.from(expected.buffer)));
  },
);

test('opposing hardware clock drifts stay synchronized without abrupt sample splices', () => {
  const start = 1798220000000.375;
  const tone = new Float32Array(9600);
  for (let i = 0; i < 4800; i++) {
    tone[2 * i] = 0.6 + 0.3 * Math.cos((2 * Math.PI * i) / 120);
    tone[2 * i + 1] = -tone[2 * i];
  }
  const data = Buffer.from(tone.buffer);
  for (const ppm of [-200, 200]) {
    const stamp = stereoClock();
    const queue = [];
    let last = tone.at(-2);
    for (let n = 1; n <= 1201; n++) {
      // Start on the video boundary, then let the two clocks diverge.
      const time = start + n * 100 + ((n - 1) * 100 * ppm) / 1e6;
      const entry = stamp(data, time);
      queue.push(entry);
      assert.ok(Math.abs(entry.time - time) < 3);
      if (n === 1) continue;
      const block = stereoBlock(queue, start + (n - 1) * 100);
      const samples = new Float32Array(block.buffer, block.byteOffset, 9600);
      for (let i = 0; i < samples.length; i += 2) {
        if (Math.abs(last - samples[i]) > 0.016 || samples[i] !== -samples[i + 1])
          assert.fail('discontinuity or channel skew at packet ' + n);
        last = samples[i];
      }
    }
  }
});

test('a missing WASAPI packet stays silent and does not shift later audio', () => {
  const stamp = stereoClock();
  const data = Buffer.alloc(38400, 1);
  const queue = [stamp(data, 100), stamp(data, 300)];
  assert.deepEqual(stereoBlock(queue, 100), data);
  assert.deepEqual(stereoBlock(queue, 200), Buffer.alloc(38400));
  assert.deepEqual(stereoBlock(queue, 300), data);
});

test('fragment parser bounds allocations and rejects out-of-order or incomplete MP4 input', async () => {
  const box = Buffer.from('000000096674797000', 'hex');
  assert.deepEqual(await Array.fromAsync(boxes([box.subarray(0, 2), box.subarray(2)])), [
    { name: 'ftyp', data: box },
  ]);
  for (const data of [
    'ffffffff6d646174',
    '000000096d646174',
    '000000086d646174',
    '000000036d6f6f76',
  ])
    await assert.rejects(Array.fromAsync(fragments([Buffer.from(data, 'hex')])));
});
test('reclaim only encrypted cache from a dead process, preserving unknown files and live buffers', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'capri-clipping-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const child = spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
  assert.equal(child.status, 0);
  const expired = await mkdtemp(path.join(dir, 'buffer-' + child.pid + '-'));
  const other = await mkdtemp(path.join(dir, 'buffer-' + child.pid + '-'));
  const active = await mkdtemp(path.join(dir, 'buffer-' + process.pid + '-'));
  for (const folder of [expired, other, active])
    await writeFile(path.join(folder, '1.gcm'), 'data');
  await writeFile(path.join(other, 'keep.txt'), 'keep');
  await reclaimBuffers(dir);
  assert.deepEqual(
    (await readdir(dir)).sort(),
    [path.basename(active), path.basename(other)].sort(),
  );
  assert.equal((await readdir(other)).length, 2);
});
for (const disk of [false, true])
  test(
    'bounded replay isolates pinned frames, clears ' + (disk ? 'encrypted cache' : 'RAM'),
    async (t) => {
      const dir = await mkdtemp(path.join(tmpdir(), 'capri-clipping-test-'));
      t.after(() => rm(dir, { recursive: true, force: true }));
      const buf = new ReplayBuffer(3, 4);
      if (disk) await buf.useDisk(dir);
      const append = (i) =>
        buf.push({ start: i, end: i + 1, data: Buffer.of(i), init: Buffer.of(42) });
      for (let i = 0; i < 5; i++) await append(i);
      if (disk) {
        // A one-byte ciphertext can coincidentally match its plaintext. Check
        // authenticated decryption and tamper rejection deterministically below.
        assert.equal((await readFile(buf.entries[0].file)).length, 1);
        buf.entries[1].tag[0] ^= 1;
        const invalid = buf.snapshot();
        await assert.rejects(Array.fromAsync(invalid.chunks(new AbortController().signal)));
        await invalid.release();
        buf.entries[1].tag[0] ^= 1;
      }
      assert.equal(buf.bytes, 4);
      const old = buf.snapshot(4.5);
      for (let i = 5; i < 10; i++) await append(i);
      const signal = new AbortController().signal;
      assert.deepEqual(
        Buffer.concat(await Array.fromAsync(old.chunks(signal))),
        Buffer.of(42, 2, 3, 4),
      );
      await old.release();
      const short = buf.snapshot(undefined, 1);
      assert.equal(short.seconds, 1);
      assert.equal(short.bytes, 2);
      assert.deepEqual(
        Buffer.concat(await Array.fromAsync(short.chunks(signal))),
        Buffer.of(42, 9),
      );
      await short.release();
      const latest = buf.snapshot();
      assert.deepEqual(
        Buffer.concat(await Array.fromAsync(latest.chunks(signal))),
        Buffer.of(42, 7, 8, 9),
      );
      await latest.release();
      await buf.close();
      assert.deepEqual(await readdir(dir), []);
    },
  );

test('audio warmup drops obsolete pre-roll but still detects a stalled live feed', async (t) => {
  const controller = new AbortController();
  t.after(() => controller.abort());
  const failures = [];
  let push;
  const native = {
    async capture(_, { onPacket }) {
      push = onPacket;
    },
  };
  const feed = await connectAudio([{ route: 'test' }], native, {
    signal: controller.signal,
    failed: (error) => failures.push(error.code),
  });
  const start = Date.now();
  const data = Buffer.alloc(38400);
  for (let i = -40; i <= 0; i++) push(data, start + i * 100);
  assert.deepEqual(failures, []);
  feed({ writableLength: 0, write() {} }, start);
  for (let i = 1; i <= 26; i++) push(data, start + i * 100);
  assert.deepEqual(failures, ['CAPRI_CLIP_AUDIO_QUEUE']);
});

for (const tracks of [1, 2]) {
  test(
    'a brief PCM stall resumes sample-accurately with ' + tracks + ' stereo source(s)',
    async (t) => {
      const start = 1_798_123_456_000;
      t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: start });
      t.mock.method(performance, 'now', () => Date.now() - start);
      const controller = new AbortController();
      t.after(() => controller.abort());
      const errors = [],
        pushes = [],
        received = [];
      const feed = await connectAudio(
        Array.from({ length: tracks }, (_, route) => ({ route })),
        {
          async capture(i, { onPacket }) {
            pushes[i] = onPacket;
          },
        },
        { signal: controller.signal, failed: (error) => errors.push(error.code) },
      );
      const pcm = {
        writableLength: 0,
        writableNeedDrain: false,
        write(data) {
          assert.equal(data.length, 38400 * tracks);
          assert.equal(this.writableNeedDrain, false);
          const firstFrame = Array.from({ length: 2 * tracks }, (_, c) => data.readFloatLE(c * 4));
          received.push(firstFrame);
          if (received.length === 1) {
            this.writableLength = data.length;
            this.writableNeedDrain = true;
            return false;
          }
          return true;
        },
      };
      feed(pcm, start);
      for (let block = 1; block <= 14; block++) {
        for (let i = 0; i < tracks; i++) {
          const data = Buffer.alloc(38400);
          data.writeFloatLE(block + 100 * i, 0);
          data.writeFloatLE(-block - 100 * i, 4);
          pushes[i](data, start + block * 100);
        }
        t.mock.timers.tick(100);
      }
      assert.deepEqual(errors, []);
      assert.equal(received.length, 1);
      pcm.writableNeedDrain = false;
      pcm.writableLength = 0;
      t.mock.timers.tick(25);
      for (let i = 1; i <= 13; i++) {
        const expected = tracks === 1 ? [i, -i] : [i, -i, 100 + i, -100 - i];
        assert.deepEqual(received[i - 1], expected);
      }
      assert.equal(received.length, 13);
      // A real stall still trips the finite backlog guard exactly once.
      pcm.writableNeedDrain = true;
      pcm.writableLength = 38400 * tracks;
      t.mock.timers.tick(2200);
      t.mock.timers.tick(500);
      assert.deepEqual(errors, ['CAPRI_CLIP_AUDIO_PIPE']);
      assert.equal(received.length, 13);
    },
  );
}

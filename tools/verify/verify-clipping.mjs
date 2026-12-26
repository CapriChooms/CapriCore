// SPDX-License-Identifier: GPL-3.0-only
// Windows encoder acceptance. Generate both the screen and audio, never open real inputs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempDisposableSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import {
  clipDefaults,
  resolveClip,
  rates,
  sizes,
} from '../../packages/skills/src/clipping/settings.mjs';
import { captureArgs, exportClip } from '../../integrations/clipping/ffmpeg.mjs';
import { deviceProvider, run } from '../../integrations/clipping/devices.mjs';
import { ReplayBuffer, fragments } from '../../integrations/clipping/buffer.mjs';

if (process.platform !== 'win32') {
  console.log('Windows encoder matrix requires Windows.');
  process.exit(0);
}
const long = process.argv.includes('--long');
const devices = await deviceProvider({
  root: process.cwd(),
  listDisplays: () => [],
  windowsDisplays: async () => [
    { id: 'generated', width: 1920, height: 1080, hz: 144, adapter: 0, output: 0 },
  ],
  windowsAudio: {
    list: async () => [
      { id: 'sine440', kind: 'output' },
      { id: 'sine660', kind: 'input' },
    ],
  },
})();
const { tools } = devices;

async function* tones(seconds, tracks, paced) {
  const block = Buffer.alloc(38400 * tracks);
  for (let i = 0; i < 4800; i++)
    for (let j = 0; j < tracks; j++) {
      const value = 0.4 * Math.sin((2 * Math.PI * i * (440 + 220 * j)) / 48000);
      block.writeFloatLE(value, 8 * (i * tracks + j));
      block.writeFloatLE(value, 8 * (i * tracks + j) + 4);
    }
  const start = performance.now();
  for (let i = 0; i < seconds * 10 + 2; i++) {
    if (paced && i) await delay(Math.max(0, start + 115 + i * 100 - performance.now()));
    yield block;
  }
}
async function check(codec, height, fps, mode, seconds = 2, disk = false) {
  const cfg = resolveClip(
    {
      ...clipDefaults,
      codec,
      height,
      fps,
      display: devices.displays[0].id,
      seconds: seconds >= 600 ? 600 : 15,
      system: mode === 0 || mode === 2 ? '' : devices.audio[0].id,
      microphone: mode >= 2 ? devices.audio[1].id : '',
      split: mode === 4,
    },
    devices,
  );
  const args = captureArgs(cfg);
  // Exercise live 100 ms PCM delivery with single and interleaved inputs.
  // Count wall-clock slots before the CFR encoder can conceal stalls with repeats.
  const paced = mode === 1 || (mode === 3 && fps === 30);
  const clock = paced ? ",realtime,setpts='PTS+0*print(time(0),16)'" : '';
  args.splice(args.indexOf('-init_hw_device'), 4);
  const filter = args.indexOf('-filter_complex') + 1;
  args[filter] = args[filter].replace(
    /^ddagrab=[^;]*?\[v\]/,
    'testsrc2=size=' + cfg.w + 'x' + cfg.h + ':rate=' + fps + ',format=nv12' + clock + '[v]',
  );
  assert.doesNotMatch(args.join(' '), /ddagrab|gdigrab|gfxcapture/);
  args.splice(-1, 0, '-t', String(seconds));
  const child = spawn(tools.ffmpeg, args, {
    windowsHide: true,
    timeout: paced ? (seconds + 10) * 1000 : 180000,
    stdio: ['pipe', 'pipe', paced ? 'pipe' : 'inherit'],
  });
  let timing = '';
  child.stderr?.on('data', (data) => {
    timing = (timing + data).slice(-32768);
  });
  const exit = new Promise((resolve, reject) => {
    child.once('close', (code) =>
      code === 0 ? resolve() : reject(Error('Encoder failed for ' + codec)),
    );
    child.once('error', reject);
  });
  const dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-clipping-'));
  const replay = new ReplayBuffer(cfg.seconds, 256 * 1024 ** 2);
  try {
    if (disk) await replay.useDisk(dir.path);
    const feed = cfg.audio.length
      ? pipeline(tones(seconds, cfg.audio.length, paced), child.stdin).catch((e) => {
          if (!['EOF', 'EPIPE', 'ERR_STREAM_PREMATURE_CLOSE'].includes(e.code)) throw e;
        })
      : child.stdin.end();
    await Promise.all([
      exit,
      feed,
      (async () => {
        for await (const part of fragments(child.stdout)) await replay.push(part);
      })(),
    ]);
    if (paced) {
      const times = Array.from(timing.matchAll(/\[Eval @ [^\]]+\]\s+(\d{10}\.\d{6})/g), (m) =>
        Number(m[1]),
      );
      const slots = new Set(times.map((time) => Math.floor(((time - times[0]) * fps) / 2)));
      assert.ok(
        slots.size >= seconds * fps * 0.4,
        'Video stalled while waiting for PCM: ' + slots.size + ' active two-frame intervals',
      );
    }
    const result = await exportClip(
      replay,
      cfg,
      { tools, folder: dir.path },
      new AbortController().signal,
      seconds - 0.31,
    );
    assert.ok(result.bytes > 500);
    assert.ok(Math.abs(result.seconds - Math.min(cfg.seconds, seconds - 0.31)) < 0.6);
    await replay.close();
    const files = readdirSync(dir.path);
    assert.equal(files.length, 1);
    assert.match(files[0], /\.mp4$/);
    const media = path.join(dir.path, files[0]);
    const opts = { windowsHide: true, timeout: 120000 };
    await run(
      tools.ffmpeg,
      ['-nostdin', '-v', 'error', '-xerror', '-i', media, '-map', '0', '-f', 'null', '-'],
      opts,
    );
    for (let i = 0; i < cfg.tracks; i++) {
      const { stdout } = await run(
        tools.ffmpeg,
        [
          '-nostdin',
          '-v',
          'error',
          '-i',
          media,
          '-map',
          '0:a:' + i,
          '-t',
          '1',
          '-ac',
          '1',
          '-ar',
          '48000',
          '-f',
          'f32le',
          'pipe:1',
        ],
        { ...opts, encoding: 'buffer' },
      );
      const power = (freq) => {
        let re = 0,
          im = 0;
        for (let n = 0; n < stdout.length / 4; n++) {
          const phase = (2 * Math.PI * freq * n) / 48000;
          re += stdout.readFloatLE(n * 4) * Math.cos(phase);
          im += stdout.readFloatLE(n * 4) * Math.sin(phase);
        }
        return (Math.hypot(re, im) * 4) / stdout.length;
      };
      assert.ok(power(i === 0 ? 440 : 660) > 0.03, 'tone missing');
      if (mode === 3) assert.ok(power(660) > 0.03, 'mix missing second tone');
      if (mode === 4) assert.ok(power(i === 0 ? 660 : 440) < 0.005, 'audio tracks leaked');
    }
    console.log(codec, height, fps, mode, result.seconds, result.bytes);
  } finally {
    if (child.exitCode === null) child.kill();
    await exit.catch(() => {});
    await replay.close();
    dir.remove();
  }
}
for (const codec of Object.keys(devices.encoders)) {
  for (const size of sizes(devices.displays[0]))
    for (const fps of rates(144)) await check(codec, size.height, fps, 0);
  for (const mode of [1, 2, 3, 4]) await check(codec, 720, 60, mode, 4, mode === 4);
  await check(codec, 1080, 30, 3, 4, true);
}
if (long) await check('h264', 360, 30, 4, 603, true);

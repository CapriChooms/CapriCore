// SPDX-License-Identifier: GPL-3.0-only
// Short, silent recordings supplied by a single-window frame provider. There
// is deliberately no screen index, audio input, filename or FFmpeg flag in
// the request. An unavailable source never falls back to the desktop.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, rmdir } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { room } from './buffer.mjs';
import { publishVideo } from './ffmpeg.mjs';
import { processOptions } from './toolchain.mjs';

export const validWindowSeconds = (value) =>
  Number.isSafeInteger(value) && value >= 1 && value <= 30;

export async function recordWindow({
  seconds,
  frame,
  validate,
  tools,
  folder,
  signal,
  onSaved,
  capture,
}) {
  if (!validWindowSeconds(seconds)) throw Error('duration');
  const stop = AbortSignal.any([signal, AbortSignal.timeout((seconds + 15) * 1000)]);
  stop.throwIfAborted();
  await validate(stop);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await room(folder, seconds * 1_000_000);
  stop.throwIfAborted();
  const first = await frame(stop);
  const { width: w, height: h } = first;
  if (
    !Number.isSafeInteger(w) ||
    w < 32 ||
    w > 1280 ||
    !Number.isSafeInteger(h) ||
    h < 32 ||
    h > 720
  )
    throw Error('dimensions');
  const fps = 12;
  const cfg = { fps, codec: 'h264', tracks: 0, w: w - (w % 2), h: h - (h % 2) };
  async function* frames() {
    const t0 = performance.now();
    let value = first;
    for (let n = 0; n < fps * seconds; n++) {
      const expected = t0 + (1000 * n) / fps;
      if (expected > performance.now())
        await delay(expected - performance.now(), undefined, { signal: stop });
      stop.throwIfAborted();
      if (n) {
        // A slow frame provider may miss individual ticks. Keep the real
        // duration without accumulating a delayed video or an unbounded queue.
        if (performance.now() - expected < 100) value = await frame(stop);
        if (performance.now() - expected > 600) throw Error('capture');
      }
      stop.throwIfAborted();
      if (
        value.width !== w ||
        value.height !== h ||
        !Buffer.isBuffer(value.bgra) ||
        value.bgra.length !== w * h * 4
      )
        throw Error('source');
      yield value.bgra;
    }
  }
  const staging = await mkdtemp(path.join(folder, '.capri-window-'));
  const partial = path.join(staging, 'window.mp4.partial');
  let child, exited;
  try {
    stop.throwIfAborted();
    child = spawn(
      tools.ffmpeg,
      [
        '-hide_banner',
        '-nostdin',
        '-v',
        'error',
        '-n',
        '-f',
        'rawvideo',
        '-pixel_format',
        'bgra',
        '-video_size',
        w + 'x' + h,
        '-framerate',
        String(fps),
        '-i',
        'pipe:0',
        '-an',
        '-vf',
        'crop=' + cfg.w + ':' + cfg.h,
        '-c:v',
        'libx264',
        '-g',
        String(fps / 2),
        '-preset',
        'veryfast',
        '-crf',
        '20',
        '-threads',
        '3',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
        partial,
      ],
      { ...processOptions(stop), stdio: ['pipe', 'ignore', 'ignore'] },
    );
    let failure;
    child.on('error', (error) => {
      failure = error;
    });
    exited = new Promise((resolve) => child.once('close', resolve));
    await pipeline(frames(), child.stdin, { signal: stop });
    if ((await exited) !== 0 || failure) throw Error('encoder');
    stop.throwIfAborted();
    await validate(stop);
    return await publishVideo(partial, cfg, { tools, folder, onSaved, capture }, stop, {
      duration: seconds,
      recording: true,
      window: true,
    });
  } finally {
    if (child && child.exitCode === null && !child.killed) child.kill();
    await exited;
    await rm(partial, { force: true, maxRetries: 4 });
    await rmdir(staging);
  }
}

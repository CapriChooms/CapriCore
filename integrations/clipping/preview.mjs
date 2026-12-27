// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import { processOptions, run } from './toolchain.mjs';

const fit = ':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=fast_bilinear';
const thumbnail = 'scale=160:90' + fit + ',pad=160:90:(ow-iw)/2:(oh-ih)/2,setsar=1';
const preview = "scale='min(iw,960)':'min(ih,540)'" + fit + ',setsar=1';

// Each request returns one frame in memory. Fast input seeking avoids a linear
// scan of long recordings, and the explicit demuxer excludes playlist inputs.
export async function clipFrame({ file, tools, seconds, signal, large = false }) {
  signal?.throwIfAborted();
  if (
    typeof file !== 'string' ||
    !path.isAbsolute(file) ||
    path.extname(file).toLowerCase() !== '.mp4' ||
    /[\0\r\n]/u.test(file) ||
    !Number.isFinite(seconds) ||
    seconds < 0
  )
    throw Error('preview');
  const options = {
    ...processOptions(signal),
    timeout: 8000,
    maxBuffer: large ? 1024 * 1024 : 128 * 1024,
    encoding: 'buffer',
  };
  async function decode(tail) {
    const { stdout } = await run(
      tools.ffmpeg,
      [
        '-nostdin',
        '-v',
        'quiet',
        '-protocol_whitelist',
        'file',
        '-f',
        'mov',
        ...(tail ? ['-sseof', '-0.05'] : ['-ss', seconds.toFixed(6)]),
        '-threads',
        '2',
        '-i',
        file,
        '-map',
        '0:v:0',
        '-frames:v',
        '1',
        '-filter_threads',
        '1',
        '-vf',
        (large ? preview : thumbnail) + (tail ? ',trim=end_frame=64,reverse' : ''),
        '-c:v',
        'mjpeg',
        '-pix_fmt',
        'yuvj420p',
        '-threads',
        '1',
        '-q:v',
        large ? '3' : '5',
        '-f',
        'image2pipe',
        'pipe:1',
      ],
      options,
    );
    signal?.throwIfAborted();
    return stdout;
  }
  try {
    let frame = await decode(false);
    // At the exact out point there may be no later video sample. Only the
    // scrub preview needs this fallback, bounded to the last 50 ms after scaling.
    if (large && !frame.length) frame = await decode(true);
    if (
      frame.length >= 4 &&
      frame.readUInt16BE() === 0xffd8 &&
      frame.readUInt16BE(frame.length - 2) === 0xffd9
    )
      return frame;
  } catch {
    signal?.throwIfAborted();
    // execFile errors contain the full command, local path and captured bytes.
  }
  throw Error('preview');
}

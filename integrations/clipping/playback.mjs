// SPDX-License-Identifier: GPL-3.0-only
import { lstat, mkdtemp, rm, rmdir, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { processMedia } from './trim.mjs';

const video = [
  '-map',
  '0:v:0',
  '-an',
  '-vf',
  "fps=30:start_time=0,scale='min(iw,960)':'min(ih,540)':force_original_aspect_ratio=decrease:force_divisible_by=2:flags=fast_bilinear,setsar=1",
  '-c:v',
  'libvpx',
  '-pix_fmt',
  'yuv420p',
  '-deadline',
  'realtime',
  '-cpu-used',
  '8',
  '-lag-in-frames',
  '0',
  '-g',
  '30',
  '-b:v',
  '1000k',
  '-threads',
  '2',
];

// Keep each stem aligned to the original timeline, including leading silence.
// Measure peaks during the same decode, passing only dB values to Node. Cap the
// analysis block at one second so even hours of recording use bounded memory.
function audio(index, duration, memory) {
  const peaks = Array(200).fill(0);
  const samples = 48000 * duration;
  const block = Math.max(1, Math.min(48000, Math.round(samples / peaks.length)));
  const filter =
    '[0:a:' +
    index +
    ']aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,' +
    'apad=whole_dur=' +
    duration +
    ',atrim=duration=' +
    duration +
    ',asplit[play][wave];' +
    '[wave]asetnsamples=n=' +
    block +
    ':p=0,' +
    'astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=Peak_level,' +
    "ametadata=mode=print:key=lavfi.astats.Overall.Peak_level:file='pipe\\:" +
    (memory ? '2' : '1') +
    "':direct=1,anullsink";
  let tail = '',
    cursor = 0;
  return {
    peaks,
    args: [
      '-filter_complex',
      filter,
      '-map',
      '[play]',
      '-vn',
      '-c:a',
      'libopus',
      '-b:a',
      '96k',
      '-threads',
      '1',
    ],
    read(chunk) {
      const lines = (tail + chunk.toString('ascii')).split('\n');
      tail = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('lavfi.astats.Overall.Peak_level=')) continue;
        const db = Number(line.slice(line.indexOf('=') + 1));
        const i = Math.min(
          peaks.length - 1,
          Math.floor(((cursor + block / 2) * peaks.length) / samples),
        );
        cursor += block;
        // Floating-point AAC decodes can overshoot full scale. Keep that
        // headroom in the measurement so normalization can attenuate it.
        if (Number.isFinite(db)) peaks[i] = Math.max(peaks[i], 10 ** (db / 20));
      }
      return tail.length < 1024;
    },
  };
}

// Native MP4 playback is preferred. Prepare a small seekable VP8 proxy only
// when Chromium lacks the video decoder. Audio is independent of that choice.
export async function preparePlayback({
  file,
  tools,
  info,
  kind,
  memory = false,
  signal = new AbortController().signal,
}) {
  signal.throwIfAborted();
  const duration = info?.duration;
  const index = ['audio-0', 'audio-1'].indexOf(kind);
  if (
    typeof file !== 'string' ||
    !path.isAbsolute(file) ||
    path.extname(file).toLowerCase() !== '.mp4' ||
    /[\0\r\n]/u.test(file) ||
    !Number.isFinite(duration) ||
    duration < 0.1 ||
    (kind !== 'video' && !(index >= 0 && index < info.tracks))
  )
    throw Error('preview');

  // Closing a player and switching clips can race each other. On Windows the
  // final range reader may still be closing its file handle when we get here.
  let folder, output, cleanup;
  const dispose = () => (cleanup ??= removePreview());
  async function removePreview() {
    if (!folder) return;
    for (let attempt = 0; ; attempt++) {
      try {
        await rm(output, { force: true });
        await rmdir(folder);
        return;
      } catch (error) {
        if (error.code === 'ENOENT') return;
        if (attempt === 4 || !['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(error.code)) throw error;
        await delay(50 * (attempt + 1));
      }
    }
  }
  try {
    if (!(await lstat(file)).isFile()) throw Error('preview');
    const root = path.resolve(tmpdir());
    const space = await statfs(root);
    const free = space.bavail * space.bsize - 128 * 1024 ** 2;
    const rate = kind === 'video' ? 125000 : 12000;
    // On a full system drive keep short previews in RAM. Never spill private
    // audio to the capture folder, which can be shared or synchronized.
    const budget = Math.ceil(duration * rate * 2) + 2 * 1024 ** 2;
    memory ||= free < budget;
    const limit = memory ? Math.min(budget, (kind === 'video' ? 40 : 12) * 1024 ** 2) : budget;
    if (duration * rate >= limit) throw Error('preview');
    let length = 0;
    const chunks = [];
    function collect(chunk) {
      length += chunk.length;
      if (length >= limit) return false;
      chunks.push(chunk);
      return true;
    }
    if (!memory) {
      folder = await mkdtemp(path.join(root, 'capri-playback-'));
      output = path.join(folder, 'preview.webm');
    }
    const stream = kind === 'video' ? { args: video } : audio(index, duration, memory);
    const timeout = Math.min(12 * 3600000, Math.ceil(duration * 4000) + 60000);
    const active = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
    await processMedia(
      tools.ffmpeg,
      [
        '-v',
        memory ? 'quiet' : 'error',
        '-nostdin',
        '-n',
        '-xerror',
        '-filter_threads',
        '1',
        '-filter_complex_threads',
        '1',
        '-protocol_whitelist',
        'file',
        '-f',
        'mov',
        '-threads',
        '2',
        '-i',
        file,
        ...stream.args,
        '-map_metadata',
        '-1',
        '-map_chapters',
        '-1',
        '-t',
        duration.toFixed(6),
        '-fs',
        String(limit),
        '-f',
        'webm',
        memory ? 'pipe:1' : output,
      ],
      active,
      memory ? collect : stream.read,
      memory ? stream.read : undefined,
    );
    if (memory) {
      if (!length) throw Error('preview');
      return { bytes: Buffer.concat(chunks, length), dispose, peaks: stream.peaks };
    }
    const stat = await lstat(output);
    active.throwIfAborted();
    if (!stat.isFile() || !stat.size || stat.size >= limit) throw Error('preview');
    return { file: output, dispose, peaks: stream.peaks };
  } catch {
    await dispose();
    signal.throwIfAborted();
    throw Error('preview');
  }
}

// SPDX-License-Identifier: GPL-3.0-only
import { spawn } from 'node:child_process';
import { clipName } from '../../packages/skills/src/clipping/names.mjs';
import { maxEditorVolume } from '../../packages/skills/src/clipping/settings.mjs';
import { lstat, mkdtemp, rename, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { room } from './buffer.mjs';
import { commitVideo } from './ffmpeg.mjs';
import { processOptions, run } from './toolchain.mjs';

const input = ['-protocol_whitelist', 'file', '-f', 'mov', '-i'];
const maxKeyframes = 200_000; // Over 24 hours at the capture engine's 2 GOPs/s.

async function source(file) {
  if (
    typeof file !== 'string' ||
    !path.isAbsolute(file) ||
    path.extname(file).toLowerCase() !== '.mp4'
  )
    throw Error('source');
  const stat = await lstat(file).catch(() => null);
  if (!stat?.isFile() || !stat.size) throw Error('source');
  return stat;
}

async function metadata(ffprobe, file, signal) {
  const { stdout } = await run(
    ffprobe,
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,codec_name,width,height,duration:stream_tags=handler_name:format=duration',
      '-of',
      'json',
      ...input,
      file,
    ],
    { ...processOptions(signal), timeout: 120000, maxBuffer: 65536 },
  );
  const { streams, format } = JSON.parse(stdout);
  const [video, ...audio] = streams;
  const duration = Number(format.duration);
  if (
    video?.codec_type !== 'video' ||
    !['h264', 'hevc', 'av1'].includes(video.codec_name) ||
    !video.width ||
    !video.height ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !(Math.abs(Number(video.duration) - duration) < 0.2) ||
    audio.length > 2 ||
    audio.some(
      (track) => track.codec_name !== 'aac' || !(Math.abs(Number(track.duration) - duration) < 0.2),
    )
  )
    throw Error('source');
  return {
    duration,
    width: video.width,
    height: video.height,
    codec: video.codec_name,
    tracks: audio.length,
    // Expose only labels written by the capture engine, never arbitrary file metadata.
    trackNames: audio.map(({ tags }, index) => {
      const name = tags?.handler_name;
      if (['System', 'Microphone', 'Mix'].includes(name)) return name;
      return audio.length === 2 ? ['System', 'Microphone'][index] : 'Audio';
    }),
  };
}

// Wait for close even on cancellation. In particular, Windows cannot clean up
// a staging file while FFmpeg is still holding its handle.
export async function processMedia(binary, args, signal, read, readMetadata) {
  signal.throwIfAborted();
  const child = spawn(binary, args, {
    ...processOptions(signal),
    stdio: ['ignore', read ? 'pipe' : 'ignore', readMetadata ? 'pipe' : 'ignore'],
  });
  let failed = false;
  child.once('error', () => {
    failed = true;
  });
  for (const [stream, consume] of [
    [child.stdout, read],
    [child.stderr, readMetadata],
  ]) {
    if (!consume) continue;
    stream.on('data', (chunk) => {
      if (!failed && !consume(chunk)) {
        failed = true;
        child.kill();
      }
    });
  }
  const code = await new Promise((resolve) => child.once('close', resolve));
  signal.throwIfAborted();
  if (failed || code !== 0) throw Error('media');
}

export async function inspectClip({ file, tools, signal = new AbortController().signal }) {
  signal.throwIfAborted();
  await source(file);
  const active = AbortSignal.any([signal, AbortSignal.timeout(300000)]);
  try {
    const info = await metadata(tools.ffprobe, file, active);
    // Read packet flags instead of decoding frames. Keep only the seek points,
    // even for long, high-fps recordings where the packet list is many MiB.
    const keyframes = [];
    let tail = '';
    await processMedia(
      tools.ffprobe,
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'packet=pts_time,flags',
        '-of',
        'csv=p=0',
        ...input,
        file,
      ],
      active,
      (chunk) => {
        const rows = (tail + chunk.toString('ascii')).split('\n');
        tail = rows.pop();
        for (const row of rows) {
          const index = row.indexOf(',K');
          if (index < 1) continue;
          const pts = Number(row.slice(0, index));
          if (pts < 0 || pts >= info.duration || !(pts > (keyframes.at(-1) ?? -1))) continue;
          if (keyframes.length >= maxKeyframes) return false;
          keyframes.push(pts);
        }
        return tail.length < 1024;
      },
    );
    if (!keyframes.length || keyframes[0] > 0.2) throw Error('source');
    keyframes[0] = 0;
    return { ...info, keyframes };
  } catch {
    signal.throwIfAborted();
    throw Error('source');
  }
}

function audioEdit(track, duration) {
  if (!track || typeof track !== 'object' || Array.isArray(track)) throw Error('range');
  const { start = 0, end = duration, volume = 100, muted = false, fadeIn = 0, fadeOut = 0 } = track;
  if (
    ![start, end, volume, fadeIn, fadeOut].every(Number.isFinite) ||
    typeof muted !== 'boolean' ||
    start < 0 ||
    end <= start ||
    end > duration ||
    volume < 0 ||
    volume > maxEditorVolume ||
    Math.min(fadeIn, fadeOut) < 0 ||
    Math.max(fadeIn, fadeOut) > end - start + 1e-6
  )
    throw Error('range');
  return { start, end, volume, muted, fadeIn, fadeOut };
}

// Validate the full edit before queuing any work. No paths, filters or codec
// names come from the renderer. The probe result belongs to the main process.
export function planClipExport({
  info,
  start,
  end,
  tracks,
  lossless = true,
  fadeIn = 0,
  fadeOut = 0,
  replace = false,
}) {
  if (
    typeof lossless !== 'boolean' ||
    typeof replace !== 'boolean' ||
    ![fadeIn, fadeOut].every((v) => Number.isFinite(v) && v >= 0 && v <= end - start) ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    Math.round((end - start) * 1_000_000) < 100_000 ||
    !Number.isFinite(info?.duration) ||
    !(end <= info?.duration) ||
    !Array.isArray(info.keyframes) ||
    ![0, 1, 2].includes(info.tracks) ||
    (tracks !== undefined && (!Array.isArray(tracks) || tracks.length !== info.tracks))
  )
    throw Error('range');
  const renderVideo = fadeIn > 0 || fadeOut > 0 || !info.keyframes.includes(start);
  if (renderVideo && lossless) throw Error('range');
  const edits = Array.from({ length: info.tracks }, (_, i) =>
    audioEdit(tracks === undefined ? {} : tracks[i], info.duration),
  );
  const mixAudio = edits.some(
    (t) => t.muted || t.volume !== 100 || t.start > start || t.end < end || t.fadeIn || t.fadeOut,
  );
  return {
    mode: mixAudio || renderVideo ? 'render' : 'copy',
    renderVideo,
    mixAudio,
    tracks: edits,
  };
}

const samples = (seconds) => Math.round(seconds * 48000);

function audioMix(tracks, start, length) {
  // Keep the input timeline for envelopes, even if the global in point is
  // already partway through a fade. A hard edge is a one-sample transition.
  // Silence outside each region keeps the other track and video in sync.
  const total = samples(length);
  const filters = tracks.map((track, i) => {
    const first = samples(track.start);
    const last = samples(track.end);
    const fadeIn = samples(track.fadeIn);
    const fadeOut = Math.max(1, samples(track.fadeOut));
    const gain = track.muted ? 0 : track.volume / 100;
    return (
      `[0:a:${i}]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad=whole_len=${total},` +
      `atrim=end_sample=${total},asettb=1/48000,asetpts=N+${samples(start)},` +
      (fadeIn || first ? `afade=t=in:ss=${fadeIn ? first : first - 1}:ns=${fadeIn || 1},` : '') +
      `afade=t=out:ss=${Math.max(0, last - fadeOut)}:ns=${fadeOut},` +
      `volume=${gain.toFixed(6)},asetpts=N[a${i}]`
    );
  });
  const mix = tracks.length === 2 ? '[a0][a1]amix=inputs=2:normalize=0,' : '[a0]';
  filters.push(mix + 'alimiter=limit=1:level=0:latency=1[mix]');
  return filters.join(';');
}

function progressReader(length, notify) {
  let tail = '',
    last = 0;
  return (chunk) => {
    const lines = (tail + chunk.toString('ascii')).split('\n');
    tail = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('out_time_us=')) continue;
      const ratio = Math.min(0.99, Number(line.slice(12)) / (length * 1e6));
      if (ratio > last) {
        last = ratio;
        notify(ratio);
      }
    }
    return tail.length < 4096;
  };
}

export async function exportClip({
  file,
  tools,
  signal = new AbortController().signal,
  info,
  start,
  end,
  tracks,
  lossless,
  fadeIn = 0,
  fadeOut = 0,
  replace = false,
  verifySource,
  withReplacement = (commit) => commit(),
  onProgress,
}) {
  signal.throwIfAborted();
  const plan = planClipExport({ info, start, end, tracks, lossless, fadeIn, fadeOut, replace });
  const { mode, renderVideo, mixAudio } = plan;
  const original = await source(file);
  const length = end - start;
  const folder = path.dirname(file);
  await room(folder, ((original.size * length) / info.duration) * 1.1);
  const timeout = mode === 'copy' ? 600000 : Math.min(86400000, 600000 + length * 10000);
  const active = AbortSignal.any([signal, AbortSignal.timeout(Math.ceil(timeout))]);
  let target = file;
  const notify = (value) => {
    // A disconnected listener must never interrupt FFmpeg or turn a completed
    // export into a failed one. Cancellation is controlled only by the signal.
    try {
      onProgress?.(value);
    } catch {}
  };
  const staging = await mkdtemp(path.join(folder, '.capri-trim-'));
  const partial = path.join(staging, 'trim.mp4.partial');
  try {
    notify(0);
    await processMedia(
      tools.ffmpeg,
      [
        '-v',
        'error',
        '-nostdin',
        '-n',
        '-xerror',
        ...(onProgress ? ['-progress', 'pipe:1', '-nostats'] : []),
        ...(renderVideo ? ['-threads:v', '2'] : []),
        '-ss',
        start.toFixed(6),
        ...input,
        file,
        // Drop pre-roll packets from copied AAC on a non-keyframe cut.
        ...(renderVideo && !mixAudio && info.tracks ? ['-ss', '0'] : []),
        '-t',
        length.toFixed(6),
        '-map',
        '0:v:0',
        ...(renderVideo
          ? [
              // Start with a visible frame even for a 100 ms selection that
              // falls between frames. Hold the final frame if audio runs longer.
              '-vf',
              [
                'setpts=PTS-STARTPTS',
                'tpad=stop_mode=clone:stop_duration=0.2',
                ...(fadeIn ? ['fade=t=in:st=0:d=' + fadeIn.toFixed(6)] : []),
                ...(fadeOut
                  ? ['fade=t=out:st=' + (length - fadeOut).toFixed(6) + ':d=' + fadeOut.toFixed(6)]
                  : []),
              ].join(','),
              '-c:v',
              'libx264',
              '-threads:v',
              '2',
              '-preset',
              'veryfast',
              '-crf',
              '18',
              '-pix_fmt',
              'yuv420p',
              '-bf',
              '0',
              '-force_key_frames',
              'expr:gte(t,n_forced*0.5)',
            ]
          : ['-c:v', 'copy']),
        ...(mixAudio
          ? [
              '-filter_complex_threads',
              '1',
              '-filter_complex',
              audioMix(plan.tracks, start, length),
              '-map',
              '[mix]',
              '-c:a',
              'aac',
              '-b:a',
              '192k',
              '-metadata:s:a:0',
              'handler_name=' + (info.tracks === 1 ? (info.trackNames?.[0] ?? 'Audio') : 'Mix'),
            ]
          : ['-map', '0:a?', '-c:a', 'copy']),
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
        partial,
      ],
      active,
      onProgress ? progressReader(length, notify) : undefined,
    );
    const output = await metadata(tools.ffprobe, partial, active);
    if (
      Math.abs(output.duration - length) > 0.2 ||
      output.width !== info.width ||
      output.height !== info.height ||
      output.codec !== (renderVideo ? 'h264' : info.codec) ||
      output.tracks !== (mixAudio ? 1 : info.tracks)
    )
      throw Error('save');
    const { size: bytes } = await lstat(partial);
    const verify = async () => {
      const current = await source(file);
      if (['ino', 'size', 'mtimeMs', 'dev'].some((key) => original[key] !== current[key]))
        throw Error('source');
    };
    if (replace) {
      // Both files live on the same volume. Never unlink the original, including
      // on cancellation or when the OS refuses to replace an open file.
      await withReplacement(async () => {
        // Thumbnailers and scanners can briefly hold the file even after the
        // preview closes. Retry only the atomic swap, never a stale source.
        for (const wait of [0, 60, 160, 320, 640]) {
          if (wait) await delay(wait, undefined, { signal: active });
          await verify();
          await verifySource?.();
          active.throwIfAborted();
          try {
            return await rename(partial, file);
          } catch (error) {
            if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code))
              throw error;
          }
        }
        throw Error('locked');
      });
    } else {
      await verify();
      const name = clipName(mode === 'copy' ? 'Trim' : 'Edit', {
        original: path.basename(file),
        date: original.mtime,
      });
      target = await commitVideo(partial, path.join(folder, name), active);
    }
    notify(1);
    return { file: target, seconds: output.duration, bytes, mode };
  } catch (error) {
    signal.throwIfAborted();
    throw Error(['source', 'locked'].includes(error.message) ? error.message : 'save');
  } finally {
    await rm(partial, { force: true, maxRetries: 4 });
    await rmdir(staging);
  }
}

export async function trimClip({ file, tools, signal, info, start, end }) {
  const result = await exportClip({ file, tools, signal, info, start, end });
  return { file: result.file, seconds: result.seconds, bytes: result.bytes };
}

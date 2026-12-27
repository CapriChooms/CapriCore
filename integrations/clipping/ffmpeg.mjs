// SPDX-License-Identifier: GPL-3.0-only
import { spawn } from 'node:child_process';
import { constants, copyFile, link, mkdir, mkdtemp, open, rm, rmdir, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { bufferLimit, memoryLimit } from '../../packages/skills/src/clipping/settings.mjs';
import { clipName } from '../../packages/skills/src/clipping/names.mjs';
import { fragments, ReplayBuffer, room } from './buffer.mjs';
import { processOptions, run, videoOptions } from './devices.mjs';
import { connectAudio } from './audio.mjs';

const common = ['-hide_banner', '-nostdin', '-v', 'error'];
// WASAPI delivers 100 ms blocks with a 115 ms jitter allowance. Include the
// demuxer's packet boundary, AAC lookahead and one more block of headroom.
const pcmLeadSamples = 4 * 4800;
function audioTags(cfg) {
  const names =
    cfg.tracks === 2
      ? ['System', 'Microphone']
      : cfg.tracks === 1
        ? [cfg.audio.length === 2 ? 'Mix' : cfg.system ? 'System' : 'Microphone']
        : [];
  return names.flatMap((name, i) => [
    '-metadata:s:a:' + i,
    'handler_name=' + name,
    '-disposition:a:' + i,
    i === 0 ? 'default' : '0',
  ]);
}

export function captureArgs(cfg, platform = process.platform, { recording = false } = {}) {
  const { screen: s, w, h, fps, encoder, mbps, audio } = cfg;
  const args = [...common],
    audioFilters = [],
    channels = [];
  let videoFilter;
  const rate = String(fps);
  // Align the replay cut with the first real screen frame, after device startup.
  // WASAPI uses this same origin for both audio inputs.
  const origin = "setpts='PTS-STARTPTS+if(eq(N,0),0*print(time(0),16),0)'";
  if (platform === 'win32') {
    args.push('-init_hw_device', 'd3d11va=capri:' + s.adapter, '-filter_hw_device', 'capri');
    // At sub-16 ms intervals a single late wake-up can skip a refresh. Give
    // desktop duplication two chances per tick, then select by timestamp on
    // GPU surfaces before scaling. The encoder still sees only the chosen FPS.
    const highRate = fps > 60;
    videoFilter =
      'ddagrab=output_idx=' +
      s.output +
      ':framerate=' +
      (highRate ? fps * 2 : fps) +
      ':dup_frames=1,' +
      (highRate ? 'fps=' + rate + ',' : '') +
      'scale_d3d11=' +
      w +
      ':' +
      h +
      ':format=nv12,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709,' +
      origin +
      '[v]';
    if (audio.length) {
      // FFmpeg 9 treats thread_queue_size as a muxer option. The WASAPI
      // adapter already bounds incoming PCM and handles backpressure.
      args.push(
        '-probesize',
        '32',
        '-analyzeduration',
        '0',
        '-f',
        'f32le',
        '-ar',
        '48000',
        '-ac',
        String(audio.length * 2),
        '-i',
        'pipe:0',
      );
      audioFilters.push('[0:a]atrim=start_sample=4800,asetpts=PTS-STARTPTS[pcm]');
      if (audio.length === 1) channels.push('[pcm]');
      else {
        audioFilters.push(
          '[pcm]asplit=2[a][b]',
          '[a]pan=stereo|c0=c0|c1=c1[sys]',
          '[b]pan=stereo|c0=c2|c1=c3[mic]',
        );
        channels.push('[sys]', '[mic]');
      }
    }
  } else {
    const mac = platform === 'darwin',
      va = encoder.endsWith('_vaapi');
    if (va) args.push('-vaapi_device', '/dev/dri/renderD128');
    if (mac)
      args.push(
        '-f',
        'avfoundation',
        '-framerate',
        rate,
        '-capture_cursor',
        '1',
        '-i',
        'Capture screen ' + s.index + ':none',
      );
    else
      args.push(
        '-f',
        'x11grab',
        '-framerate',
        rate,
        '-video_size',
        s.width + 'x' + s.height,
        '-i',
        process.env.DISPLAY + '+' + s.left + ',' + s.top,
      );
    videoFilter =
      '[0:v]' +
      origin +
      ',scale=' +
      w +
      ':' +
      h +
      ':flags=fast_bilinear,format=nv12' +
      (va ? ',hwupload' : '') +
      '[v]';
    for (const { route } of audio) {
      if (mac) args.push('-f', 'avfoundation', '-i', 'none:' + route);
      else args.push('-f', 'pulse', '-i', route);
      channels.push('[' + (channels.length + 1) + ':a]');
    }
  }
  const mix = channels.length === 2 && !cfg.split;
  for (const [i, source] of channels.entries()) {
    const level = audio[i].kind === 'output' ? cfg.systemVolume : cfg.microphoneVolume;
    audioFilters.push(
      source +
        'aresample=48000:async=1000:first_pts=0,aformat=channel_layouts=stereo' +
        (level === 100 ? '' : ',volume=' + level / 100) +
        (level > 100 && !mix ? ',alimiter=limit=0.98:level=0:latency=1' : '') +
        '[track' +
        i +
        ']',
    );
  }
  if (mix)
    audioFilters.push(
      '[track0][track1]amix=inputs=2:duration=shortest:normalize=1,alimiter=limit=0.95:latency=1[mix]',
    );
  const livePCM = platform === 'win32' && channels.length > 0;
  const outputs = mix ? ['mix'] : channels.map((_, i) => 'track' + i);
  // The scheduler throttles the video source when it gets ahead of a blocked
  // PCM read. Give audio a scheduling lead only inside FFmpeg. Undo it on the
  // encoded packets before muxing, so both tracks retain the first-frame origin.
  if (livePCM)
    for (const name of outputs)
      audioFilters.push(`[${name}]asettb=1/48000,asetpts=PTS+${pcmLeadSamples}[${name}Live]`);
  // FFmpeg schedules a filter graph as a unit. Waiting for the next PCM block
  // in the capture graph stalls ddagrab, and CFR hides the gap with duplicates.
  // Keep the clocks independent until muxing, with the same first-frame origin.
  args.push('-filter_complex', videoFilter);
  if (audioFilters.length) args.push('-filter_complex', audioFilters.join(';'));
  args.push('-map', '[v]');
  for (const name of outputs) args.push('-map', '[' + name + (livePCM ? 'Live]' : ']'));
  return [
    ...args,
    '-r',
    rate,
    '-fps_mode',
    'cfr',
    '-c:v',
    encoder,
    ...videoOptions(encoder),
    '-bf',
    '0',
    '-g',
    String(Math.max(1, Math.round(fps / 2))),
    '-b:v',
    mbps + 'M',
    '-maxrate',
    Math.ceil(mbps * 1.25) + 'M',
    '-bufsize',
    mbps * 2 + 'M',
    ...(channels.length ? ['-c:a', 'aac', '-b:a', '160k', '-ar', '48000'] : []),
    // On Windows both live sources run until we stop at a complete fragment.
    // FFmpeg's -shortest sync queue can block PCM reads before that first fragment.
    ...(livePCM
      ? ['-bsf:a', 'setts=ts=TS-' + pcmLeadSamples]
      : channels.length
        ? ['-shortest']
        : []),
    ...(recording ? audioTags(cfg) : []),
    '-video_track_timescale',
    '90000',
    '-movflags',
    '+empty_moov+frag_keyframe+default_base_moof+skip_trailer',
    '-flush_packets',
    '1',
    '-f',
    'mp4',
    'pipe:1',
  ];
}

export async function publishVideo(
  partial,
  cfg,
  { tools, folder, onSaved, capture },
  signal,
  { duration, recording, window = false },
) {
  const type = recording ? 'Recording' : 'Clip';
  const { stdout } = await run(
    tools.ffprobe,
    [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,codec_name,width,height,duration,avg_frame_rate:format=duration',
      '-of',
      'json',
      partial,
    ],
    { ...processOptions(signal), timeout: recording ? 120000 : 10000 },
  );
  const { streams, format } = JSON.parse(stdout);
  const [video, ...audio] = streams ?? [];
  const seconds = Number(format?.duration);
  const [n, d] = (video?.avg_frame_rate ?? '').split('/').map(Number);
  if (
    video?.codec_type !== 'video' ||
    video.codec_name !== cfg.codec ||
    video.width !== cfg.w ||
    video.height !== cfg.h ||
    !Number.isFinite(n / d) ||
    Math.abs(n / d - cfg.fps) > Math.max(1, cfg.fps * 0.06) ||
    audio.length !== cfg.tracks ||
    audio.some(
      (a) =>
        a.codec_name !== 'aac' || !(Math.abs(Number(a.duration) - Number(video.duration)) < 0.2),
    ) ||
    !(seconds > 0 && Math.abs(seconds - duration) < 0.2)
  )
    throw Error('save');
  const { size: bytes } = await stat(partial);
  const name = clipName(type, await capture);
  const target = await commitVideo(partial, path.join(folder, name), signal);
  await onSaved?.(target, tools);
  return {
    seconds: Math.round(seconds * 10) / 10,
    bytes,
    ...(window && { name: path.basename(target) }),
  };
}

export async function commitVideo(partial, preferred, signal) {
  // Claim the name exclusively, including concurrent same-second saves.
  // On FAT, a check followed by rename could overwrite somebody else's file.
  let hardLinks = true;
  for (let i = 1; i <= 10000; i++) {
    const target = i === 1 ? preferred : preferred.slice(0, -4) + ' (' + i + ').mp4';
    signal.throwIfAborted();
    try {
      if (hardLinks) await link(partial, target);
      else await copyFile(partial, target, constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      if (!hardLinks || !['EPERM', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(error.code))
        throw error;
      hardLinks = false;
      i--;
      continue;
    }
    if (signal.aborted) {
      await rm(target, { force: true });
      signal.throwIfAborted();
    }
    return target;
  }
  throw Error('save');
}

export async function exportClip(
  buffer,
  cfg,
  { tools, folder, onSaved, capture },
  signal,
  cut,
  seconds,
) {
  const pinned = buffer.snapshot(cut, seconds);
  let staging;
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(120000)]);
  try {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await room(folder, pinned.bytes * 1.1);
    staging = await mkdtemp(path.join(folder, '.capri-export-'));
    const partial = path.join(staging, 'clip.mp4.partial');
    timeout.throwIfAborted();
    const proc = spawn(
      tools.ffmpeg,
      [
        ...common,
        '-n',
        '-protocol_whitelist',
        'pipe',
        '-f',
        'mp4',
        '-i',
        'pipe:0',
        '-map',
        '0',
        '-c',
        'copy',
        '-t',
        pinned.seconds.toFixed(6),
        ...audioTags(cfg),
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
        partial,
      ],
      { ...processOptions(timeout), stdio: ['pipe', 'ignore', 'ignore'] },
    );
    const exited = new Promise((resolve, reject) => {
      proc.once('error', reject);
      proc.once('close', (code) => (code === 0 ? resolve() : reject(Error('save'))));
    });
    try {
      // -t can finish mid-fragment. FFmpeg then closes stdin before the last
      // write completes. Still require a zero exit and verify the actual MP4.
      const feed = pipeline(pinned.chunks(timeout), proc.stdin, { signal: timeout }).catch(
        (error) => {
          if (!['EOF', 'EPIPE', 'ERR_STREAM_PREMATURE_CLOSE'].includes(error.code)) throw error;
        },
      );
      await Promise.all([exited, feed]);
    } finally {
      if (proc.exitCode === null) proc.kill();
      await exited.catch(() => {});
    }
    return await publishVideo(partial, cfg, { tools, folder, onSaved, capture }, timeout, {
      duration: pinned.seconds,
    });
  } finally {
    try {
      if (staging) {
        await rm(path.join(staging, 'clip.mp4.partial'), { force: true });
        await rmdir(staging);
      }
    } finally {
      await pinned.release();
    }
  }
}

export async function openRecording(cfg, { tools, folder, onSaved, capture }, signal) {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await room(folder, 0);
  signal.throwIfAborted();
  const staging = await mkdtemp(path.join(folder, '.capri-recording-'));
  const partial = path.join(staging, 'recording.mp4.partial');
  let file,
    duration = 0,
    reservedBytes = 0;
  async function close() {
    try {
      await file?.close();
      file = undefined;
    } finally {
      await rm(partial, { force: true, maxRetries: 4 });
      await rmdir(staging);
    }
  }
  try {
    file = await open(partial, 'wx', 0o600);
  } catch (error) {
    await close();
    throw error;
  }
  return {
    async append(packet) {
      signal.throwIfAborted();
      const bytes = packet.data.length + (duration ? 0 : packet.init.length);
      if (reservedBytes < bytes) {
        reservedBytes = Math.max(bytes, 64 * 1024 ** 2);
        await room(folder, reservedBytes);
      }
      if (!duration) await file.writeFile(packet.init);
      await file.writeFile(packet.data);
      duration = packet.end;
      reservedBytes -= bytes;
      return duration;
    },
    async finish(active) {
      active.throwIfAborted();
      if (!duration) throw Error('warming');
      await file.sync();
      await file.close();
      file = undefined;
      return publishVideo(partial, cfg, { tools, folder, onSaved, capture }, active, {
        duration,
        recording: true,
      });
    },
    close,
  };
}

export async function record(
  cfg,
  {
    tools,
    folder,
    cache,
    windowsAudio,
    mode = 'replay',
    signal,
    failed,
    progress,
    track,
    onSaved,
    captureApp,
  },
) {
  // Sample once per save/start, off the encoding path. Missing metadata must
  // never stop a recording or cause a new permission prompt.
  const context = async () => {
    const date = new Date();
    try {
      return { date, app: await captureApp?.(cfg.screen, signal) };
    } catch {
      return { date };
    }
  };
  const replay = mode !== 'manual';
  const retention = cfg.retentionSeconds ?? cfg.seconds;
  const limit = replay ? bufferLimit({ ...cfg, seconds: retention }, cfg.mbps) : 0;
  if (replay && !cfg.disk && limit > memoryLimit) throw Error('storage');
  const buffer = replay ? new ReplayBuffer(retention, limit) : undefined;
  const ready = Promise.withResolvers();
  let last = performance.now(),
    first,
    start,
    exporting,
    finishing;
  const lifetime = new AbortController();
  const stop = AbortSignal.any([signal, lifetime.signal]);
  const fail = (error) => {
    if (stop.aborted) return;
    lifetime.abort();
    ready.reject(error);
    if (finishing) finishing.reject(error);
    else failed(error);
  };
  const loop = async () => {
    let child, watchdog, writer, finishTimer;
    let graceExpired = false;
    let finishError;
    try {
      if (buffer) {
        if (cfg.disk) await buffer.useDisk(cache);
        await mkdir(folder, { recursive: true, mode: 0o700 });
        await room(folder, limit);
      } else {
        writer = await openRecording(cfg, { tools, folder, onSaved, capture: context() }, signal);
      }
      stop.throwIfAborted();
      const feed =
        cfg.audio.length && process.platform === 'win32'
          ? await connectAudio(cfg.audio, windowsAudio, { signal: stop, failed: fail })
          : null;
      stop.throwIfAborted();
      child = spawn(tools.ffmpeg, captureArgs(cfg, process.platform, { recording: !replay }), {
        ...processOptions(stop),
        stdio: [feed ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      });
      let reason = 'capture';
      let boot = '',
        epoch,
        waiting;
      child.stderr.on('data', (data) => {
        if (/encoder|nvenc|amf|qsv|videotoolbox|vaapi|device creation/i.test(data.toString()))
          reason = 'encoder';
        if (epoch !== undefined || stop.aborted) return;
        boot = (boot + data).slice(-4096);
        const stamp = boot.match(/\[Eval @ [^\]]+\]\s+(\d{10}\.\d{6})/);
        if (!stamp) return;
        const startTime = Number(stamp[1]) * 1000;
        epoch = performance.now() - (Date.now() - startTime);
        feed?.(child.stdin, startTime);
      });
      child.on('error', () => fail(Error(reason)));
      child.stdin?.on('error', () => fail(Error(reason)));
      // Prime the raw PCM demuxer. The filter discards exactly this silent block.
      if (feed) child.stdin.write(Buffer.alloc(38400 * cfg.audio.length));
      last = performance.now();
      watchdog = setInterval(() => {
        if (performance.now() - last > 8000) {
          const code =
            first !== undefined
              ? 'CAPRI_CLIP_STALLED'
              : epoch === undefined
                ? 'CAPRI_CLIP_FIRST_FRAME'
                : 'CAPRI_CLIP_FIRST_FRAGMENT';
          fail(Object.assign(Error('slow'), { code }));
        }
      }, 1000);
      function finish(active) {
        active.throwIfAborted();
        finishing = { ...Promise.withResolvers(), signal: active };
        // Normally the next keyframe completes the clip. If capture stalls, keep
        // the complete fragments written before the request.
        finishTimer = setTimeout(() => {
          graceExpired = true;
          lifetime.abort();
        }, 2000);
        return finishing.promise;
      }
      function save(saveSignal, durationSeconds = cfg.seconds) {
        if (performance.now() - last > 2000) throw Error('slow');
        const capture = context();
        const active = AbortSignal.any([saveSignal, stop]);
        exporting = (async () => {
          // The newest keyframe fragment is still being encoded. Close at the
          // request timestamp so the saved MP4 includes the triggering moment.
          const cut = epoch === undefined ? undefined : (performance.now() - epoch) / 1000;
          if (cut !== undefined && buffer.entries.at(-1)?.end < cut) {
            waiting = { ...Promise.withResolvers(), cut };
            const deadline = setTimeout(() => waiting.reject(Error('slow')), 3000);
            const cancel = () => waiting.reject(Error('capture'));
            active.addEventListener('abort', cancel, { once: true });
            try {
              await waiting.promise;
            } finally {
              clearTimeout(deadline);
              active.removeEventListener('abort', cancel);
              waiting = undefined;
            }
          }
          active.throwIfAborted();
          return exportClip(
            buffer,
            cfg,
            { tools, folder, onSaved, capture },
            active,
            cut,
            durationSeconds,
          );
        })();
        return exporting;
      }
      async function prepareRetention(seconds, active) {
        const nextLimit = bufferLimit({ ...cfg, seconds }, cfg.mbps);
        if (!cfg.disk && nextLimit > memoryLimit) throw Error('storage');
        if (nextLimit > buffer.limit) {
          await room(folder, nextLimit);
          if (buffer.dir) await room(buffer.dir, nextLimit * 2 - buffer.bytes);
        }
        active.throwIfAborted();
        stop.throwIfAborted();
        return () => {
          buffer.seconds = seconds;
          buffer.limit = nextLimit;
        };
      }
      const handle = buffer ? { save, prepareRetention } : { finish };
      for await (const packet of fragments(child.stdout)) {
        stop.throwIfAborted();
        const now = performance.now();
        if (first === undefined) {
          first = now;
          start = packet.end;
        }
        if ((now - first) / 1000 - (packet.end - start) > 2.5)
          throw Object.assign(Error('slow'), { code: 'CAPRI_CLIP_VIDEO_LAG' });
        const seconds = await (buffer ? buffer.push(packet) : writer.append(packet));
        last = now;
        if (waiting && packet.end >= waiting.cut) waiting.resolve();
        progress(seconds);
        ready.resolve(handle);
        if (finishing) break;
      }
      if (!finishing) fail(Error(reason));
    } catch (error) {
      const failure = error.code === 'ENOSPC' ? Error('space') : error;
      if (finishing && !graceExpired) finishError = failure;
      else if (!finishing) fail(failure);
    } finally {
      clearTimeout(finishTimer);
      clearInterval(watchdog);
      lifetime.abort();
      ready.reject(Error('capture'));
      if (child?.exitCode === null) child.kill();
      try {
        if (finishing) {
          if (finishError) throw finishError;
          finishing.resolve(await writer.finish(finishing.signal));
        }
        await exporting?.catch(() => {});
      } catch (error) {
        finishing.reject(error.code === 'ENOSPC' ? Error('space') : error);
      } finally {
        await writer?.close();
        await buffer?.close();
      }
    }
  };
  const job = loop().catch(() => fail(Error('storage')));
  track?.(job);
  return ready.promise;
}

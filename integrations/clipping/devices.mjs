// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import { findTools, processOptions, run } from './toolchain.mjs';
export { findTools, processOptions, run };
const digest = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);

export async function captureApplication(display, displayCount, signal, getHelper) {
  const options = { ...processOptions(signal), timeout: 1000, maxBuffer: 2048 };
  if (process.platform === 'win32') {
    const helper = await getHelper();
    const x = Math.floor(display.left + display.width / 2);
    const y = Math.floor(display.top + display.height / 2);
    const { stdout } = await run(
      helper,
      ['--app', String(x), String(y), String(process.pid)],
      options,
    );
    return stdout.trim();
  }
  // A frontmost process alone can't identify a different monitor.
  if (displayCount !== 1) return;
  if (process.platform === 'darwin') {
    const { stdout } = await run(
      '/usr/bin/osascript',
      [
        '-l',
        'JavaScript',
        '-e',
        "ObjC.import('AppKit'); $.NSWorkspace.sharedWorkspace.frontmostApplication.localizedName.js",
      ],
      options,
    );
    return stdout.trim();
  }
  if (process.platform === 'linux' && process.env.XDG_SESSION_TYPE !== 'wayland') {
    const active = await run('/usr/bin/xprop', ['-root', '_NET_ACTIVE_WINDOW'], options);
    const id = active.stdout.match(/0x[0-9a-f]+/i)?.[0];
    if (!id || id === '0x0') return;
    const { stdout } = await run('/usr/bin/xprop', ['-id', id, 'WM_CLASS'], options);
    return stdout.match(/"([^"]+)"\s*$/)?.[1];
  }
}

export function videoOptions(encoder) {
  if (encoder.endsWith('_nvenc'))
    return ['-preset', 'p4', '-rc', 'vbr', '-zerolatency', '1', '-forced-idr', '1'];
  if (encoder.endsWith('_videotoolbox')) return ['-allow_sw', '0', '-realtime', '1'];
  if (encoder.endsWith('_qsv')) return ['-look_ahead', '0'];
  return [];
}

async function probe({ ffmpeg }, signal) {
  const options = { ...processOptions(signal), timeout: 5000 };
  const query = (args) => run(ffmpeg, ['-hide_banner', ...args], options);
  let encoders;
  try {
    ({ stdout: encoders } = await query(['-encoders']));
  } catch {
    throw Error('tools');
  }
  const result = {};
  const candidates =
    process.platform === 'darwin'
      ? ['videotoolbox']
      : process.platform === 'win32'
        ? ['nvenc', 'amf', 'qsv']
        : ['nvenc', 'vaapi', 'qsv'];
  // Many binaries advertise encoders even when a GPU/driver cannot open them.
  for (const hw of candidates) {
    for (const codec of ['h264', 'hevc', 'av1']) {
      const encoder = codec + '_' + hw;
      if (result[codec] || !encoders.includes(encoder + ' ')) continue;
      signal?.throwIfAborted();
      try {
        await query([
          '-v',
          'error',
          '-nostdin',
          ...(hw === 'vaapi' ? ['-vaapi_device', '/dev/dri/renderD128'] : []),
          '-f',
          'lavfi',
          '-i',
          'color=size=640x360:rate=30,format=nv12',
          ...(hw === 'vaapi' ? ['-vf', 'hwupload'] : []),
          '-frames:v',
          '2',
          '-c:v',
          encoder,
          ...videoOptions(encoder),
          '-bf',
          '0',
          '-f',
          'null',
          '-',
        ]);
        result[codec] = encoder;
      } catch {}
    }
  }
  if (!Object.keys(result).length) throw Error('encoder');
  return result;
}

export function deviceProvider({
  root,
  listDisplays,
  windowsAudio,
  windowsDisplays,
  getTools = (signal) => findTools(root, { signal }),
}) {
  let cache;
  return async function devices(signal, refresh = false) {
    if (
      process.platform === 'linux' &&
      (process.env.XDG_SESSION_TYPE === 'wayland' ||
        !/^:\d+(?:\.\d+)?$/.test(process.env.DISPLAY ?? ''))
    )
      throw Error('unsupported');
    const tools = await getTools(signal);
    signal?.throwIfAborted();
    const screens = listDisplays();
    const options = { ...processOptions(signal), timeout: 5000 };
    let audio = [],
      displays = [];
    if (process.platform === 'win32') {
      displays = (await windowsDisplays(signal)).map((d) => {
        const match = screens.find(
          (s) =>
            Math.round(s.bounds.x * s.scaleFactor) === d.left &&
            Math.round(s.bounds.y * s.scaleFactor) === d.top,
        );
        const hz = match?.displayFrequency;
        return {
          ...d,
          label: d.id.replace(/^.*DISPLAY/, 'Display '),
          hz: hz > 1 && Math.abs(hz - d.hz) < 1.1 ? hz : d.hz,
        };
      });
      audio = await windowsAudio.list().catch(() => []);
    } else {
      const mac = process.platform === 'darwin';
      displays = screens.map((s, index) => ({
        id: String(s.id),
        index,
        label: s.label || 'Display ' + (index + 1),
        hz: s.displayFrequency || 60,
        width: Math.round(s.size.width * s.scaleFactor),
        height: Math.round(s.size.height * s.scaleFactor),
        left: Math.round(s.bounds.x * s.scaleFactor),
        top: Math.round(s.bounds.y * s.scaleFactor),
      }));
      if (mac) {
        const { stderr } = await run(
          tools.ffmpeg,
          ['-hide_banner', '-f', 'avfoundation', '-list_devices', 'true', '-i', ''],
          options,
        ).catch((e) => e);
        const [videos, inputs = ''] = (stderr ?? '').split('AVFoundation audio devices:');
        const choices = [...videos.matchAll(/\[\d+\] Capture screen (\d+)\s*$/gm)];
        // AVFoundation names screen captures independently of camera device indexes.
        displays = displays
          .filter((d) => choices.some((m) => Number(m[1]) === d.index))
          .map((d) => ({ ...d, label: 'Capture screen ' + d.index }));
        for (const m of inputs.matchAll(/\[(\d+)\] ([^\r\n]+)/g)) {
          const label = m[2].trim();
          audio.push({
            kind: /BlackHole|Loopback Audio|Soundflower/i.test(label) ? 'output' : 'input',
            id: label,
            label,
          });
        }
      } else {
        const { stdout } = await run(
          '/usr/bin/pactl',
          ['--format=json', 'list', 'sources'],
          options,
        ).catch(() => ({ stdout: '[]' }));
        for (const source of JSON.parse(stdout)) {
          if (!/^[a-zA-Z0-9._:-]+$/.test(source.name)) continue;
          audio.push({
            kind: source.name.endsWith('.monitor') ? 'output' : 'input',
            id: source.name,
            label: source.description || source.name,
          });
        }
      }
    }
    displays = displays
      .filter((d) => d.width > 0 && d.height > 0 && d.hz > 1)
      .map((d) => ({ ...d, id: digest(d) }));
    audio = audio.map((d) => ({ ...d, route: d.id, id: digest([d.id, d.kind]) }));
    if (!displays.length) throw Error('display');
    if (refresh || !cache || cache.path !== tools.ffmpeg)
      cache = { path: tools.ffmpeg, encoders: await probe(tools, signal) };
    return { tools, displays, audio, encoders: cache.encoders };
  };
}

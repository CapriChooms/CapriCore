// SPDX-License-Identifier: GPL-3.0-only
// Shared by the settings renderer and trusted host. No platform, capture or model imports.
// Stored levels are linear percentages. The lowest slider step is digital silence.
export const silentDb = -40.1;
export const maxClipDb = 5;
export const clipVolumeDb = (level) =>
  level > 0 ? Math.max(-40, Math.round(200 * Math.log10(level / 100)) / 10) : silentDb;
export function clipVolumePercent(db, original) {
  // Keep old integer percentages exact when editing another setting.
  if (original !== undefined && db === clipVolumeDb(original)) return original;
  return db <= silentDb ? 0 : 100 * 10 ** (db / 20);
}
export const maxClipVolume = clipVolumePercent(maxClipDb);
// Live capture controls input gain. An editor fader targets a measured sample
// peak instead. Bound amplification even for near-silent or malformed files.
export const editorSilenceDb = -96.1;
export const maxEditorVolume = 100 * 10 ** (96 / 20);
export const clipVolumeText = (db, unit) =>
  (db <= silentDb ? '−∞' : (db > 0 ? '+' : '') + db) + ' ' + unit;

export const clipDefaults = Object.freeze({
  display: '',
  seconds: 60,
  fps: 30,
  height: 1080,
  codec: 'h264',
  mbps: 0,
  system: '',
  systemVolume: 100,
  microphone: '',
  microphoneVolume: 100,
  split: false,
  disk: false,
});
export const codecs = Object.freeze({ h264: 'H.264', hevc: 'HEVC', av1: 'AV1' });
export const memoryLimit = 768 * 1024 ** 2;
export const bufferLimit = (cfg, rate) => Math.ceil(bufferBytes(cfg, rate) * 1.4 + 4 * 1024 ** 2);

export function rates(hz) {
  if (!Number.isFinite(hz) || hz <= 0 || hz > 2000) return [];
  const values = [];
  for (let n = 30; n < hz - 0.1; n += 30) values.push(n);
  return [...values, hz];
}

export function sizes({ width, height }) {
  if (![width, height].every((n) => Number.isInteger(n) && n >= 2 && n <= 32768)) return [];
  const short = Math.min(width, height);
  const even = (n) => Math.max(2, Math.floor(n / 2) * 2);
  return [...[360, 720, 1080, 1440, 2160, 2880, 4320].filter((n) => n < short), short].map((n) => ({
    height: n,
    w: even((width * n) / short),
    h: even((height * n) / short),
    native: n === short,
  }));
}

// Target video rate in decimal Mbps. 1080p60 baseline, sublinear FPS and resolution scaling.
export function bitrates(codec, { w, h }, fps) {
  const scale = ((w * h) / (1920 * 1080)) ** 0.85 * (fps / 60) ** 0.65;
  const target = Math.min(
    120,
    Math.max(1, Math.round({ h264: 12, hevc: 9, av1: 8 }[codec] * scale)),
  );
  return {
    target,
    min: Math.max(1, Math.floor(target / 3)),
    max: Math.min(200, Math.ceil(target * 2.5)),
  };
}
export function bufferBytes(cfg, mbps) {
  const tracks =
    cfg.system && cfg.microphone && cfg.split ? 2 : Number(Boolean(cfg.system || cfg.microphone));
  return Math.ceil((mbps + tracks * 0.16) * 125000 * cfg.seconds * 1.03);
}
const id = (value) =>
  typeof value === 'string' && value.length <= 512 && !/[\x00-\x1f\x7f]/u.test(value);
// Missing levels are valid for capture settings saved before the controls were added.
const validVolume = (value) =>
  value === undefined || (Number.isFinite(value) && value >= 0 && value <= maxClipVolume);
export const validClipLength = (seconds) =>
  Number.isInteger(seconds) && seconds >= 15 && seconds <= 600 && seconds % 15 === 0;
export function validClipSettings(v) {
  return (
    v &&
    Object.getPrototypeOf(v) === Object.prototype &&
    Object.keys(v).every((k) => Object.hasOwn(clipDefaults, k)) &&
    [v.display, v.system, v.microphone].every(id) &&
    [v.systemVolume, v.microphoneVolume].every(validVolume) &&
    validClipLength(v.seconds) &&
    Number.isFinite(v.fps) &&
    v.fps > 0 &&
    v.fps <= 2000 &&
    Number.isInteger(v.height) &&
    v.height >= 2 &&
    v.height <= 32768 &&
    typeof v.codec === 'string' &&
    Object.hasOwn(codecs, v.codec) &&
    Number.isInteger(v.mbps) &&
    v.mbps >= 0 &&
    v.mbps <= 200 &&
    typeof v.split === 'boolean' &&
    typeof v.disk === 'boolean'
  );
}

export function resolveClip(v, devices) {
  if (!validClipSettings(v)) throw Error('options');
  const screen = devices.displays.find((d) => d.id === v.display);
  if (!screen || !rates(screen.hz).includes(v.fps)) throw Error('display');
  const size = sizes(screen).find((s) => s.height === v.height);
  if (!size) throw Error('display');
  const { min, max, target } = bitrates(v.codec, size, v.fps);
  if (v.mbps && (v.mbps < min || v.mbps > max)) throw Error('options');
  const audio = [];
  for (const [key, kind] of [
    ['system', 'output'],
    ['microphone', 'input'],
  ]) {
    if (!v[key]) continue;
    const endpoint = devices.audio.find((a) => a.id === v[key] && a.kind === kind);
    if (!endpoint) throw Error('audio');
    audio.push(endpoint);
  }
  const encoder = devices.encoders[v.codec];
  if (!encoder) throw Error('encoder');
  return {
    ...v,
    ...size,
    screen,
    encoder,
    audio,
    systemVolume: v.systemVolume ?? clipDefaults.systemVolume,
    microphoneVolume: v.microphoneVolume ?? clipDefaults.microphoneVolume,
    mbps: v.mbps || target,
    tracks: v.split ? audio.length : Math.min(1, audio.length),
  };
}

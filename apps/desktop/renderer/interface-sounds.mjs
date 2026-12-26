// SPDX-License-Identifier: GPL-3.0-only
import { createAudioOutputContext } from './local-audio-output.mjs';

export const interfaceSounds = Object.freeze([
  'button-press',
  'menu-open-radial',
  'menu-open-side',
  'tab-switch',
]);

const volumeKey = 'capri.interfaceSoundsVolume.v1';
const defaultVolume = 50;
// Preserve the quiet mix's relative levels while giving the slider useful range.
const maximumGain = 2.5;
const volumePercent = (value) =>
  Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : defaultVolume;

export function readInterfaceSoundVolume() {
  try {
    const saved = localStorage.getItem(volumeKey);
    return saved === null ? defaultVolume : volumePercent(Number(saved));
  } catch {
    return defaultVolume;
  }
}

export function saveInterfaceSoundVolume(value) {
  try {
    localStorage.setItem(volumeKey, String(volumePercent(value)));
  } catch {}
}

export class InterfaceSounds {
  deviceId = '';
  volume = readInterfaceSoundVolume();
  samples = new Map();
  pending = new Map();
  playing = new Map();

  constructor() {
    window.addEventListener('storage', (event) => {
      if (event.key === volumeKey || event.key === null) this.setVolume(readInterfaceSoundVolume());
    });
    window.addEventListener('pagehide', () => this.close(), { once: true });
  }

  setVolume(value) {
    this.volume = volumePercent(value);
    if (this.output)
      this.output.gain.setTargetAtTime(
        (this.volume / 100) * maximumGain,
        this.context.currentTime,
        0.01,
      );
    if (!this.volume) this.stop();
  }

  setOutputDevice(deviceId) {
    if (deviceId === this.deviceId) return;
    this.close();
    this.deviceId = deviceId;
  }

  sample(context, sound) {
    if (!this.samples.has(sound)) {
      const sample = fetch('/ui-sounds/' + sound + '.wav')
        .then((response) => {
          if (!response.ok) throw Error('Interface sound unavailable');
          return response.arrayBuffer();
        })
        .then((bytes) => context.decodeAudioData(bytes))
        .catch(() => null);
      this.samples.set(sound, sample);
    }
    return this.samples.get(sound);
  }

  fade({ source, gain }) {
    const now = source.context.currentTime;
    gain.gain.setValueAtTime(1, now);
    gain.gain.linearRampToValueAtTime(0, now + 0.02);
    source.stop(now + 0.02);
  }

  async play(sound) {
    const ascending = sound === 'toggle-off';
    const toggle = ascending || sound === 'toggle-on';
    const sample = toggle ? 'button-press' : sound;
    if (!this.volume || !interfaceSounds.includes(sample)) return;
    const group = sample === 'button-press' ? 'button' : 'navigation';
    const request = Symbol();
    this.pending.set(group, request);
    try {
      if (!this.context) {
        const context = createAudioOutputContext(this.deviceId, { latencyHint: 'interactive' });
        this.context = context;
        this.output = context.createGain();
        this.output.gain.value = (this.volume / 100) * maximumGain;
        this.output.connect(context.destination);
      }
      const context = this.context;
      const [buffer] = await Promise.all([
        this.sample(context, sample),
        context.state === 'running' ? null : context.resume(),
      ]);
      if (!buffer || this.pending.get(group) !== request || context.state !== 'running') return;
      const previous = this.playing.get(group);
      if (previous) this.fade(previous);
      const source = context.createBufferSource();
      const gain = context.createGain();
      const playing = { source, gain };
      source.buffer = buffer;
      if (toggle) {
        const now = context.currentTime;
        source.playbackRate.setValueAtTime(ascending ? 0.83 : 1.19, now);
        source.playbackRate.linearRampToValueAtTime(
          ascending ? 1.19 : 0.83,
          now + buffer.duration * 0.9,
        );
      }
      source.connect(gain).connect(this.output);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        if (this.playing.get(group) === playing) this.playing.delete(group);
      };
      source.start();
      this.playing.set(group, playing);
    } catch {
      // An unavailable playback device must not interfere with the action.
    } finally {
      if (this.pending.get(group) === request) this.pending.delete(group);
    }
  }

  stop() {
    this.pending.clear();
    for (const playing of this.playing.values()) this.fade(playing);
    this.playing.clear();
  }

  close() {
    this.pending.clear();
    this.playing.clear();
    this.samples.clear();
    if (this.context && this.context.state !== 'closed') void this.context.close().catch(() => {});
    this.context = undefined;
    this.output = undefined;
  }
}

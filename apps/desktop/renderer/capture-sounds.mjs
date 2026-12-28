// SPDX-License-Identifier: GPL-3.0-only
import { screenshotShutterBuffer } from './wake-feedback.mjs';

const storageKey = 'capri.captureSounds.v1';
export const captureKinds = ['video', 'screenshot'];

// Keep the level when muted. Existing installations played both samples at unity.
export function readCaptureSounds() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(storageKey));
  } catch {
    // A missing or unreadable preference should not interrupt capture.
  }
  return Object.fromEntries(
    captureKinds.map((kind) => {
      const level = saved?.[kind]?.volume;
      return [
        kind,
        {
          enabled: saved?.[kind]?.enabled !== false,
          volume: Number.isInteger(level) && level >= 0 && level <= 100 ? level : 100,
        },
      ];
    }),
  );
}

export function saveCaptureSounds(settings) {
  localStorage.setItem(storageKey, JSON.stringify(settings));
}

export function captureLevels(settings) {
  return Object.fromEntries(
    captureKinds.map((kind) => [kind, settings[kind].enabled ? settings[kind].volume : 0]),
  );
}

// The output context also plays wake and teleport sounds. Only change the
// gain on this cue's own branch, never the device or the recording mix.
export class CaptureSounds {
  samples = new Map();
  playing = new Map();
  pending = new Map();
  levels = captureLevels(readCaptureSounds());

  constructor(api, output) {
    this.api = api;
    this.output = output;
    globalThis.addEventListener?.('storage', ({ key }) => {
      if (!this.preview && (key === storageKey || key === null)) this.setPreview(null);
    });
  }

  setPreview(levels) {
    this.preview = levels;
    this.levels = levels ?? captureLevels(readCaptureSounds());
    for (const kind of captureKinds) {
      const gain = this.playing.get(kind);
      if (gain) gain.gain.value = this.levels[kind] / 100;
      if (!this.levels[kind]) this.stop(kind);
    }
  }

  stop(kind) {
    this.pending.delete(kind);
    const gain = this.playing.get(kind);
    if (gain) {
      gain.disconnect();
      this.playing.delete(kind);
    }
  }

  async play(kind) {
    if (!this.levels[kind]) return;
    this.stop(kind);
    const ticket = Symbol();
    this.pending.set(kind, ticket);
    try {
      const context = await this.output();
      if (!context || this.pending.get(kind) !== ticket) return;
      if (context.state === 'suspended') await context.resume();
      if (!this.samples.has(kind)) {
        const sample = kind === 'video' ? this.api.videoClipSound() : this.api.screenshotSound();
        this.samples.set(
          kind,
          sample
            .then((bytes) =>
              bytes?.length ? context.decodeAudioData(Uint8Array.from(bytes).buffer) : null,
            )
            .catch(() => null),
        );
      }
      const buffer = await this.samples.get(kind);
      if (this.pending.get(kind) !== ticket || context.state === 'closed') return;
      const source = context.createBufferSource();
      source.buffer = buffer ?? screenshotShutterBuffer(context);
      const gain = context.createGain();
      gain.gain.value = this.levels[kind] / 100;
      source.connect(gain);
      gain.connect(context.destination);
      this.playing.set(kind, gain);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        if (this.playing.get(kind) === gain) this.playing.delete(kind);
      };
      source.start();
    } catch {
      // Saving succeeds even if the selected playback device is unavailable.
      if (this.pending.get(kind) === ticket) this.stop(kind);
    } finally {
      if (this.pending.get(kind) === ticket) this.pending.delete(kind);
    }
  }
}

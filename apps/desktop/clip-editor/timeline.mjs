// SPDX-License-Identifier: GPL-3.0-only
export const clamp = (n, low, high) => Math.max(low, Math.min(n, high));
const pad = (n) => String(n).padStart(2, '0');

export function stamp(seconds, precise = true) {
  const ms = Math.round(seconds * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor(ms / 60000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  return (
    (h ? h + ':' : '') +
    pad(m) +
    ':' +
    pad(s) +
    (precise ? '.' + String(ms % 1000).padStart(3, '0') : '')
  );
}

export function parseStamp(text) {
  const value = text.trim().replace(',', '.');
  if (!/^(?:\d+:){0,2}\d+(?:\.\d{1,6})?$/.test(value)) return NaN;
  const parts = value.split(':').map(Number);
  if (parts.slice(1).some((n) => n >= 60)) return NaN;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

export class Timeline {
  constructor({ duration, keyframes }, snap = true) {
    this.duration = duration;
    this.keys = keyframes;
    this.snap = snap;
    this.reset();
  }
  reset() {
    this.start = this.index = 0;
    this.end = this.duration;
    this.fadeIn = this.fadeOut = 0;
  }
  set(side, seconds) {
    if (!Number.isFinite(seconds)) return;
    this.trim(side, seconds);
    this.limitFades();
  }
  limitFades() {
    this.fadeIn = Math.min(this.fadeIn, this.end - this.start);
    this.fadeOut = Math.min(this.fadeOut, this.end - this.start);
  }
  setFade(property, seconds) {
    if (Number.isFinite(seconds)) this[property] = clamp(seconds, 0, this.end - this.start);
  }
  get fading() {
    return this.fadeIn > 0 || this.fadeOut > 0;
  }
  envelope(time) {
    const fadeIn = this.fadeIn ? clamp((time - this.start) / this.fadeIn, 0, 1) : 1;
    const fadeOut = this.fadeOut ? clamp((this.end - time) / this.fadeOut, 0, 1) : 1;
    return fadeIn * fadeOut;
  }
  trim(side, seconds) {
    if (side === 'end') {
      this.end = clamp(seconds, Math.min(this.duration, this.start + 0.1), this.duration);
      return;
    }
    if (!this.snap) {
      this.start = clamp(seconds, 0, this.end - 0.1);
      return;
    }
    // Let a time copied from the millisecond display find its original keyframe.
    const targetMs = Math.round(seconds * 1000);
    const lastStart = Math.round((this.end - 0.1) * 1_000_000);
    let first = 0,
      last = this.keys.length;
    while (first + 1 < last) {
      const mid = Math.floor((first + last) / 2);
      const key = this.keys[mid];
      if (Math.round(key * 1000) <= targetMs && Math.round(key * 1_000_000) <= lastStart)
        first = mid;
      else last = mid;
    }
    this.index = first;
    this.start = this.keys[first];
  }
  step(side, direction) {
    this.set(
      side,
      side === 'start' && this.snap
        ? this.keys[this.index + direction]
        : this[side] + direction * 0.1,
    );
  }
  get changed() {
    return this.fading || this.start > 0 || this.end < this.duration;
  }
}

export class AudioTrack extends Timeline {
  constructor(info) {
    super(info, false);
  }
  reset() {
    super.reset();
    this.volume = 100;
    this.muted = false;
    this.bounds = { start: 0, end: this.duration };
    this.region = { start: 0, end: this.duration };
  }
  // Retain user trims when the video temporarily masks part of the track.
  follow({ start, end }) {
    this.bounds = { start, end };
    this.start = clamp(this.region.start, start, end);
    this.end = clamp(this.region.end, start, end);
    this.limitFades();
  }
  trim(side, seconds) {
    const { start, end } = this.bounds;
    if (side === 'start') {
      const value = clamp(seconds, start, Math.max(start, this.end - 0.1));
      this.region.start = value === start ? 0 : value;
    } else {
      const value = clamp(seconds, Math.min(end, this.start + 0.1), end);
      this.region.end = value === end ? this.duration : value;
    }
    this.follow(this.bounds);
  }
  gain(time) {
    if (this.muted || time < this.start || time >= this.end) return 0;
    return (this.volume / 100) * this.envelope(time);
  }
  get changed() {
    return (
      this.start !== this.bounds.start ||
      this.end !== this.bounds.end ||
      this.volume !== 100 ||
      this.muted ||
      this.fading
    );
  }
  export() {
    if (this.start === this.end)
      return {
        volume: this.volume,
        muted: true,
        start: 0,
        end: this.duration,
        fadeIn: 0,
        fadeOut: 0,
      };
    const { volume, muted, start, end, fadeIn, fadeOut } = this;
    return { volume, muted, start, end, fadeIn, fadeOut };
  }
}

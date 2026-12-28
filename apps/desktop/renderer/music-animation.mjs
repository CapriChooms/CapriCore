// SPDX-License-Identifier: GPL-3.0-only
import { drawSantaHat, santaHat, SantaTexture } from './new-year/santa.mjs';
import { createRenderer, deformPoint, POSE_RIGS } from './idle-gesture-rig.mjs';
import { MusicBeatClock } from './music-beat-clock.mjs';
import { beatPoseChannels, musicRig } from './music-beat-motion.mjs';
import { gripArt } from './music-grip-art.mjs';
import { GripBeatLayer } from './music-grip-motion.mjs';
// Body drawings are held on twos. Particles advance at the display clock.
export const MUSIC_POSES = Object.freeze({
  'music-window': Object.freeze({
    anchor: [628, 771],
    emitters: [
      [533, 402],
      [764, 365],
    ],
  }),
  'music-floor': Object.freeze({
    anchor: [641, 1164],
    emitters: [
      [522, 642],
      [775, 591],
    ],
  }),
});
export const MUSIC_NOTE_ASSETS = Object.freeze(
  ['01-eighth-cyan', '02-beamed-lime', '03-quarter-pink', '04-sixteenth-violet'].map((name) =>
    Object.freeze({ url: `capri://desktop/music/${name}.png` }),
  ),
);
const extent = 1254;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const noise = (n, seed) => {
  const v = Math.sin((n + 1) * 12.9898 + seed * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
const cubic = (a, b, c, d, t) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};
const holdMs = 1000 / 12;

/** A bounded visual envelope. It never detects music or makes audio/network calls. */
export class MusicAnimation {
  constructor() {
    this.clock = new MusicBeatClock();
    this.reset();
  }
  get targetBpm() {
    return this.clock.targetBpm;
  }
  reset() {
    this.clock.reset();
    this.startedAt = null;
    this.lastAt = null;
    this.amount = 0;
    this.bodyStep = '';
    this.bodyAngle = 0;
    this.channels = null;
    this.nextBeat = 1;
    this.noteBirths = [];
    this.noteIndex = 0;
    this.reduced = false;
  }
  sample(
    now,
    {
      active = false,
      strength = 0.5,
      autoBpm = true,
      tempo,
      tempoConfidence = 1,
      beatAt = 0,
      wallTime = Date.now(),
      reduced = false,
      frameId = 'music-floor',
    } = {},
  ) {
    if (!Number.isFinite(now) || !musicRig(frameId))
      return { active: false, amount: 0, angle: 0, dy: 0, notes: [], frameId, frame: 0 };
    if (this.lastAt !== null && (now < this.lastAt || now - this.lastAt > 5000)) this.reset();
    if (this.reduced !== reduced) {
      this.reset();
      this.reduced = reduced;
    }
    const dt = this.lastAt === null ? 0 : now - this.lastAt;
    this.lastAt = now;
    if (active && this.startedAt === null) this.startedAt = now;
    const target = active ? 1 : 0;
    this.amount +=
      (target - this.amount) * (1 - Math.exp(-Math.min(250, dt) / (active ? 180 : 210)));
    if (this.amount < 0.003 && !active) {
      this.reset();
      return { active: false, amount: 0, angle: 0, dy: 0, notes: [], frameId, frame: 0 };
    }
    const strengthValue = Number.isFinite(strength) ? clamp(strength) : 0.5;
    const clock = this.clock;
    const beat = clock.sample(now, {
      active,
      autoBpm,
      tempo,
      tempoConfidence,
      beatAt,
      wallTime,
      reduced,
    });
    const { legacy, phase: beatPhase, beatLocked } = beat;
    const { position, previous, rhythmAmount } = clock;
    const age = Math.max(0, now - (this.startedAt ?? now));
    if (beat.beats !== null && previous && position > previous.beats) {
      while (this.nextBeat <= position) {
        const at = now - dt + clock.beatDelay(this.nextBeat, dt);
        this.noteBirths = this.noteBirths.filter((birth) => at - birth.at < 3150);
        if (now - at < 3150 && this.noteBirths.length < 7)
          this.noteBirths.push({ index: this.noteIndex++, at });
        this.nextBeat++;
      }
    } else if (beat.beats === null || !previous) this.nextBeat = Math.floor(position) + 1;
    this.noteBirths = this.noteBirths.filter((birth) => now - birth.at < 3150);
    if (reduced) this.noteBirths = [];
    const holdTime = !legacy && Number.isFinite(wallTime) ? wallTime : age;
    const held = Math.floor(holdTime / holdMs);
    const overshoot = holdTime - held * holdMs;
    const stepKey = `${frameId}:${held}:${reduced}`;
    if (stepKey !== this.bodyStep) {
      this.bodyStep = stepKey;
      const heldBeats = previous && overshoot <= dt ? clock.positionAt(dt - overshoot) : position;
      const phase = heldBeats * 2 * Math.PI;
      this.channels = reduced
        ? null
        : beatPoseChannels(
            frameId,
            heldBeats,
            this.amount * rhythmAmount * (0.55 + 0.45 * strengthValue),
          );
      const sway = legacy
        ? Math.sin(phase) * 0.85 + Math.sin(phase / 2) * 0.22
        : Math.sin(phase) * 0.85 + Math.sin(phase * 2) * 0.12;
      const calm = Math.sin((Math.max(0, age - overshoot) * 2 * Math.PI) / 8000) * 0.1;
      this.bodyAngle = reduced
        ? 0
        : this.amount *
          ((1 - rhythmAmount) * calm + rhythmAmount * sway * (0.5 + strengthValue * 0.5));
    }
    const angle = this.bodyAngle;
    const notes =
      reduced || this.startedAt === null
        ? []
        : musicNoteParticles(age / 1000, frameId, {
            amount: this.amount,
            strength: strengthValue,
            births: this.noteBirths.map(({ index, at }) => ({
              index,
              at: (at - this.startedAt) / 1000,
            })),
          });
    return {
      active: active || this.amount > 0.003,
      listening: active,
      amount: this.amount,
      frameId,
      frame: held,
      tempo: beat.tempo,
      beatLocked,
      beatPhase,
      angle,
      channels: this.channels,
      dy: 0,
      notes,
    };
  }
}

/** Deterministic particles in the shared 1254px character canvas. At most seven. */
export function musicNoteParticles(
  time,
  frameId,
  { amount = 1, strength = 0.5, birthsUntil = time, births } = {},
) {
  const poseId = musicRig(frameId);
  if (
    !poseId ||
    poseId === 'sleep' ||
    !Number.isFinite(time) ||
    time < 0 ||
    !Number.isFinite(amount) ||
    amount <= 0
  )
    return [];
  const [headX, headY] = POSE_RIGS[poseId].neck;
  const above = POSE_RIGS[poseId].inverted ? 1 : -1;
  const emitters = MUSIC_POSES[frameId]?.emitters ?? [
    [headX - 104, headY + above * 67],
    [headX + 108, headY + above * 101],
  ];
  const interval = 0.48,
    last = Math.floor(Math.min(time, birthsUntil) / interval),
    first = Math.max(0, Math.floor((time - 3.15) / interval));
  const output = [];
  const emissions =
    births ??
    Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => ({
      index: first + index,
      at: (first + index) * interval,
    }));
  for (const { index: n, at } of emissions) {
    const life = 2.5 + noise(n, 1) * 0.65,
      age = time - at,
      progress = age / life;
    if (progress <= 0 || progress >= 1) continue;
    const side = n % 2,
      direction = side ? 1 : -1,
      [x, y] = emitters[side];
    const dx = direction * (270 + 60 * noise(n, 2)),
      dy = -(185 + 65 * noise(n, 3));
    const rise = cubic(0, -14, dy * 0.52, dy, progress);
    output.push({
      index: n,
      spriteIndex: (Math.floor(n / 2) + side) % 4,
      side: side ? 'right' : 'left',
      x: cubic(x, x + direction * 74, x + dx * 0.85, x + dx, progress),
      y: y + rise,
      size:
        (92 + 28 * noise(n, 4)) *
        (0.62 + 0.38 * smooth(0, 0.22, progress)) *
        (0.88 + clamp(strength) * 0.12),
      alpha: smooth(0, 0.16, progress) * (1 - smooth(0.68, 1, progress)) * clamp(amount),
      rotation:
        (direction * ((noise(n, 5) - 0.5) * 8 + Math.sin(progress * Math.PI) * 14) * Math.PI) / 180,
      progress,
    });
  }
  return output;
}

export function drawMusicNotes(
  ctx,
  notes,
  images,
  { x = 0, y = 0, width = extent, height = width, alpha = 1 } = {},
) {
  if (!ctx || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(width / extent, height / extent);
  for (const note of notes) {
    const image = images[note.spriteIndex];
    if (!image || !image.complete || !image.naturalWidth) continue;
    ctx.save();
    ctx.globalAlpha *= clamp(note.alpha * alpha);
    ctx.translate(note.x, note.y);
    ctx.rotate(note.rotation);
    ctx.drawImage(image, -note.size / 2, -note.size / 2, note.size, note.size);
    ctx.restore();
  }
  ctx.restore();
}

/** Body-only texture at 12FPS. Notes must not force a 1254px GL upload at 60FPS. */
export class MusicPoseLayer {
  constructor(size = extent) {
    this.size = size;
  }
  gripFor(id) {
    if (this.grip?.id !== id) this.grip = new GripBeatLayer(id, this.size);
    return this.grip;
  }
  image(source, state) {
    if (!source || !state?.active || !(state.channels || state.angle)) return source;
    const pose = POSE_RIGS[musicRig(state.frameId)];
    if (!pose) return source;
    const identity = [
      source,
      source.currentSrc,
      source.avatarTextureRevision,
      santaHat(),
      state.frameId,
      state.frame,
      state.channels,
      state.angle,
      state.dy,
    ];
    if (this.source?.every((value, i) => value === identity[i])) return this.output;
    if (!state.mannequin && Object.hasOwn(gripArt, state.frameId)) {
      if (!state.channels) return source;
      const image = this.gripFor(state.frameId).image(source, state.channels);
      return image === source ? source : this.record(image, identity);
    }
    if (state.channels && this.mesh !== false) {
      if (!this.mesh) {
        this.meshCanvas = document.createElement('canvas');
        this.meshCanvas.width = this.meshCanvas.height = this.size;
        try {
          this.mesh = createRenderer(this.meshCanvas, {}, { grid: 56, preboundedStream: true });
        } catch {
          this.mesh = false;
        }
      }
      if (this.mesh && !this.meshCanvas.getContext('webgl').isContextLost()) {
        this.mesh.draw(source, state.channels);
        const body = this.record(this.meshCanvas, identity);
        if (!santaHat() || state.mannequin) return body;
        this.hat ??= new SantaTexture();
        this.output = this.hat.compose(body, state.frameId, (x, y) =>
          deformPoint(x, y, this.mesh.channels ?? state.channels),
        );
        return this.output;
      }
    }
    this.canvas ??= document.createElement('canvas');
    const canvas = this.canvas;
    if (canvas.width !== this.size) canvas.width = canvas.height = this.size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return source;
    ctx.resetTransform();
    ctx.clearRect(0, 0, this.size, this.size);
    ctx.save();
    if (this.size !== extent) ctx.scale(this.size / extent, this.size / extent);
    const [x, y] =
      state.mannequin && state.anchor
        ? [state.anchor.x, state.anchor.y]
        : (MUSIC_POSES[state.frameId]?.anchor ?? pose.anchor);
    ctx.translate(x, y + (state.dy ?? 0));
    if (state.channels) {
      // Software fallback anchors an entire floor/ceiling/wall contact line.
      const c = state.channels;
      const tilt = (((c.lean ?? 0) + (c.head ?? 0) * 0.45) * Math.PI) / 180;
      if (pose.grip === 'left' || pose.grip === 'right') {
        const direction = pose.grip === 'left' ? 1 : -1;
        ctx.transform(
          1 + (direction * c.bodyX) / 650,
          (direction * c.bodyY) / 650 + tilt,
          0,
          1,
          0,
          0,
        );
      } else {
        const delta = pose.neck[1] - y;
        const dy = (c.lift ?? 0) + (c.headY ?? 0) + (c.bodyY ?? 0) - (c.breath ?? 0) * 2;
        ctx.transform(1, 0, -tilt + (c.bodyX ?? 0) / delta, 1 + dy / delta, 0, 0);
      }
    } else ctx.rotate((state.angle * Math.PI) / 180);
    ctx.translate(-x, -y);
    ctx.drawImage(source, 0, 0, extent, extent);
    if (!state.mannequin) drawSantaHat(ctx, state.frameId, extent);
    ctx.restore();
    return this.record(canvas, identity);
  }
  record(canvas, identity) {
    canvas.avatarTextureRevision = (canvas.avatarTextureRevision ?? 0) + 1;
    this.source = identity;
    this.output = canvas;
    return canvas;
  }
  clear() {
    if (this.mesh) this.mesh.dispose();
    this.meshCanvas = this.mesh = this.output = null;
    this.source = null;
    this.grip = this.hat = null;
    this.canvas = null;
  }
}

/** Small, clipped display-paced notes canvas, reusable in framed and desktop modes. */
export class MusicNotesLayer {
  constructor(host, notes) {
    this.host = host;
    this.images = notes.map(({ url }) => {
      const image = new Image();
      image.src = url;
      return image;
    });
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.hidden = true;
    this.canvas.style.cssText = 'position:absolute;pointer-events:none;z-index:14;';
    host.append(this.canvas);
  }
  update(state, { rect, clip = rect, origin = this.host.getBoundingClientRect() } = {}) {
    if (!state?.notes?.length || !rect || !clip || !origin) {
      this.clear();
      return;
    }
    const x = Math.max(rect.x, clip.x),
      y = Math.max(rect.y, clip.y),
      width = Math.min(rect.x + rect.width, clip.x + clip.width) - x,
      height = Math.min(rect.y + rect.height, clip.y + clip.height) - y;
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
      this.clear();
      return;
    }
    const ratio = Math.min(
      globalThis.devicePixelRatio || 1,
      2,
      Math.sqrt(1_048_576 / (width * height)),
    );
    const canvas = this.canvas,
      pixelsX = Math.max(1, Math.ceil(width * ratio)),
      pixelsY = Math.max(1, Math.ceil(height * ratio));
    if (canvas.width !== pixelsX) canvas.width = pixelsX;
    if (canvas.height !== pixelsY) canvas.height = pixelsY;
    Object.assign(canvas.style, {
      left: `${x - origin.x}px`,
      top: `${y - origin.y}px`,
      width: `${width}px`,
      height: `${height}px`,
    });
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(ratio, 0, 0, ratio, -x * ratio, -y * ratio);
    drawMusicNotes(ctx, state.notes, this.images, rect);
    if (canvas.hidden) canvas.hidden = false;
  }
  clear() {
    if (!this.canvas.hidden) this.canvas.hidden = true;
  }
  destroy() {
    this.canvas.remove();
    this.images.length = 0;
  }
}

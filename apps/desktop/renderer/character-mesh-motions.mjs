// SPDX-License-Identifier: GPL-3.0-only
import { MusicBeatClock } from './music-beat-clock.mjs';

const loops = ['idle', 'listen', 'think', 'talk', 'guitar'];
export const johnnyPoses = Object.freeze({
  idle: 'Standing',
  listen: 'Listening',
  think: 'Thinking',
  'sit-floor': 'Sitting on the floor',
  'sit-edge': 'Lying on a window edge',
});
export const johnnyGestures = Object.freeze({
  shrug: 'Shrug',
  point: 'Point at me',
  fingerSnap: 'Snap your fingers',
  bow: 'Take a bow',
  middleFinger: 'Show the middle finger',
  guitarWide: 'Play guitar with broad strokes',
});

export const floorGuitarClips = Object.freeze({
  guitar: 'guitarFloor',
  guitarWide: 'guitarFloorWide',
});
export const isFloorGuitar = (name) =>
  name === floorGuitarClips.guitar || name === floorGuitarClips.guitarWide;
export const isGuitar = (name) => name === 'guitar' || name === 'guitarWide' || isFloorGuitar(name);
export const seatedMeshClips = Object.freeze(['sit-floor', 'sit-edge']);
const groundedPose = (name) => seatedMeshClips.includes(name) || isFloorGuitar(name);

// Base clips shipped before the eight-stroke overlays use this cadence.
// A replacement clip specifies its own number of strokes.
export const guitarStrokes = Object.freeze({
  guitar: 8,
  guitarWide: 2,
  guitarFloor: 2,
  guitarFloorWide: 2,
});

function motionElapsed(track, now, beats, clips) {
  const clip = clips?.[track.name];
  if (Number.isFinite(beats) && isGuitar(track.name) && clip?.repeat) {
    track.beatSampleAt = now;
    track.beatElapsed = (beats * clip.duration) / (clip.strokes ?? guitarStrokes[track.name]);
    return track.beatElapsed;
  }
  return track.beatSampleAt === undefined
    ? Math.max(0, now - track.start)
    : track.beatElapsed + Math.max(0, now - track.beatSampleAt);
}

export function requestedMeshMotion(scene, options, clips, reduced) {
  const { preview, seated, mode, music } = scene;
  const playing = options.guitar || (!reduced && music);
  const musicMood = !reduced && music?.musicMood;
  const style =
    musicMood === 'active' ? 'guitarWide' : musicMood === 'calm' ? 'guitar' : options.guitarStyle;
  let name = preview?.mode ?? seated ?? mode;
  if (!preview && playing) {
    if (seated === 'sit-floor') {
      const preferred = floorGuitarClips[style];
      if (Object.hasOwn(clips, preferred)) name = preferred;
      else if (Object.hasOwn(clips, floorGuitarClips.guitar)) name = floorGuitarClips.guitar;
    } else if (!seated) {
      name = Object.hasOwn(clips, style) ? style : 'guitar';
    }
  }
  return Object.hasOwn(clips, name) ? name : 'idle';
}

// Frame data is packed in this fixed order, independently of JSON property order.
export function meshClips(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid 3D clips');
  const clips = Object.create(null);
  let frames = 0;
  for (const name of [...loops, ...Object.keys(johnnyGestures)]) {
    const gesture = Object.hasOwn(johnnyGestures, name);
    if (gesture && !Object.hasOwn(raw, name)) continue;
    const clip = raw[name];
    if (
      !Number.isInteger(clip?.frames) ||
      clip.frames < 2 ||
      clip.frames > 512 ||
      !Number.isFinite(clip.rate) ||
      clip.rate <= 0 ||
      clip.rate > 30
    )
      throw Error('Invalid 3D clip');
    clips[name] = {
      frames: clip.frames,
      rate: clip.rate,
      offset: frames,
      oneShot: gesture && !isGuitar(name),
      repeat: isGuitar(name) && clip.playback === 'repeat',
      duration: (1000 * (clip.frames - 1)) / clip.rate,
    };
    frames += clip.frames;
  }
  if (Object.keys(raw).length !== Object.keys(clips).length || frames > 2560)
    throw Error('Unsupported 3D clips');
  return { clips, frames };
}

export function meshFrameSample(clip, elapsed) {
  const end = clip.frames - 1;
  if (!end) return 0;
  const frame = (Math.max(0, elapsed) * clip.rate) / 1000;
  if (clip.oneShot) return Math.min(frame, end);
  if (clip.repeat) return frame % end;
  const phase = frame % (2 * end);
  return Math.min(phase, 2 * end - phase);
}

// Duplicate the endpoint on a stop or reversal to give that key zero tangent.
// Authored repeats share their first and last key and take their tangent from
// the keys on either side of the seam.
export function meshFrameWindow(clip, elapsed) {
  const end = clip.frames - 1;
  if (!end) return { before: 0, lower: 0, upper: 0, after: 0, fraction: 0 };
  const sample = meshFrameSample(clip, elapsed);
  const lower = Math.min(end - 1, Math.floor(sample));
  const upper = lower + 1;
  const before = lower > 0 ? lower - 1 : clip.repeat ? end - 1 : 0;
  const after = upper < end ? upper + 1 : clip.repeat ? 1 : end;
  return { before, lower, upper, after, fraction: sample - lower };
}

function transitionDuration(from, to) {
  if (isGuitar(from) || isGuitar(to)) return 420;
  if (from === 'think' || to === 'think') return 360;
  return 260;
}

function blendProgress(progress) {
  return progress ** 3 * (10 + progress * (-15 + progress * 6));
}

export function meshGuitarOpacity(current, previous, blend) {
  const handOverlap = 0.28;
  const active = isGuitar(current);
  const outgoing = isGuitar(previous);
  if (active === outgoing) return Number(active);
  // Fade the prop only while most of the pose is still aligned with the strings.
  const aligned = active ? blend : 1 - blend;
  const progress = Math.max(0, Math.min(1, (aligned - 1 + handOverlap) / handOverlap));
  return blendProgress(progress);
}

export function meshIdleAccent(elapsed, strength) {
  const seconds = elapsed / 1000;
  const duration = 11;
  const phase = ((seconds % duration) - 3.8) / 3.2;
  const envelope = phase > 0 && phase < 1 ? Math.sin(Math.PI * phase) ** 2 : 0;
  const glance = [0.18, -0.15, 0.09, -0.19][Math.floor(seconds / duration) % 4];
  return [
    strength * (0.012 * Math.sin(seconds * 0.57) + 0.006 * Math.sin(seconds * 0.31)),
    strength * glance * envelope,
    strength * (glance < 0 ? 0.035 : -0.076) * envelope,
  ];
}

/** Drive the current and outgoing clips from the same clock through a blend. */
export class MeshMotionPlayback {
  reset() {
    this.current = this.from = null;
    this.beatClock = null;
  }

  shift(duration) {
    for (const track of [this.current, this.from]) {
      if (!track) continue;
      track.start += duration;
      if (track.beatSampleAt !== undefined) track.beatSampleAt += duration;
    }
  }

  sample(
    name,
    now,
    { restart = false, snap = false, sampleAt, beats, music, wallTime, clips } = {},
  ) {
    if (music && typeof music === 'object' && sampleAt === undefined) {
      const { tempo, tempoConfidence, beatAt } = music;
      const autoBpm = (music.settings?.autoBpm ?? music.autoBpm) !== false;
      this.beatClock ??= new MusicBeatClock();
      ({ beats } = this.beatClock.sample(now, {
        active: true,
        tempo,
        tempoConfidence,
        beatAt,
        autoBpm,
        wallTime,
      }));
    } else this.beatClock = null;
    let entered = false;
    // The first free-standing frame may already be visible during teleport.
    // The old dock pose is drawn at the departure, so it must not blend here.
    snap ||= groundedPose(this.current?.name) && !groundedPose(name);
    if (this.from && now - this.current.start >= this.duration) this.from = null;
    const changed = !this.current || this.current.name !== name || restart;
    // Let an active blend finish at its exact pose. A new request can then
    // start from that moving pose without jumping to either endpoint.
    if (changed && (!this.from || snap)) {
      this.from = snap ? null : this.current;
      this.current = { name, start: now };
      if (this.from) this.duration = transitionDuration(this.from.name, name);
      entered = true;
    } else if (snap) {
      this.from = null;
    }
    const elapsed = sampleAt ?? motionElapsed(this.current, now, beats, clips);
    const previous = this.from ?? this.current;
    return {
      entered,
      current: this.current.name,
      previous: previous.name,
      elapsed,
      oldElapsed: this.from ? motionElapsed(this.from, now, beats, clips) : elapsed,
      blend: this.from ? blendProgress(Math.max(0, (now - this.current.start) / this.duration)) : 1,
      beatSynced:
        sampleAt === undefined &&
        Number.isFinite(beats) &&
        isGuitar(this.current.name) &&
        Boolean(clips?.[this.current.name]?.repeat),
    };
  }
}

// Match explicit commands only so discussion about a gesture remains a normal conversation.
const commands = [
  ['shrug', /^(?:shrug(?: your shoulders)?|(?:пожми|пожать) плечами)$/u],
  [
    'point',
    /^(?:point (?:at|to) me|(?:укажи|покажи|указать|показать) (?:на меня(?: пальцем)?|пальцем на меня))$/u,
  ],
  ['fingerSnap', /^(?:snap your fingers|щ[её]лк(?:ни|нуть) пальцами)$/u],
  ['bow', /^(?:take a bow|bow(?: for me)?|поклонись|поклониться|отвесь поклон)$/u],
  [
    'middleFinger',
    /^(?:flip (?:the bird|me off)|(?:give|show) me the (?:middle )?finger|show (?:your|the) middle finger|(?:покажи|показать) (?:мне )?средний палец)$/u,
  ],
  [
    'guitarWide',
    /^(?:play (?:the )?guitar (?:with broad strokes|with wide strokes|with big strums|with a wider strum|more energetically)|strum (?:the )?guitar (?:widely|harder)|(?:сыграй|играй|сыграть|играть) (?:на гитаре (?:размашисто|энергичнее)|(?:размашисто|энергичнее) на гитаре))$/u,
  ],
];
export function requestedJohnnyGesture(text) {
  if (typeof text !== 'string' || text.length > 180) return null;
  const phrase = text
    .toLowerCase()
    .trim()
    .replace(/[.!?,…]+$/u, '')
    .trim()
    .replace(/^(?:hey[, ]+)?(?:johnny|джонни)[, ]+/u, '')
    .replace(/^(?:can you|could you|would you|можешь)\s+/u, '')
    .replace(/^please[, ]+/u, '')
    .replace(/[, ]+(?:please|пожалуйста)$/u, '')
    .trim();
  return commands.find(([, pattern]) => pattern.test(phrase))?.[0] ?? null;
}

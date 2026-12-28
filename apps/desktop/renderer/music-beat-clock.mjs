// SPDX-License-Identifier: GPL-3.0-only
const tempoSmoothingMs = 600;
const turn = (beats) => ((beats % 1) + 1) % 1;

function advanceTempo(bpm, target, milliseconds) {
  const decay = Math.exp(-milliseconds / tempoSmoothingMs);
  return {
    bpm: target + (bpm - target) * decay,
    beats: (target * milliseconds + (bpm - target) * tempoSmoothingMs * (1 - decay)) / 60000,
  };
}

// Integrate a bounded correction, including the transition from a constant
// correction speed to exponential convergence near the beat.
function correctPhase(error, milliseconds, confidence) {
  const seconds = milliseconds / 1000;
  const speed = 0.18 * confidence;
  if (!speed || !seconds || !error) return 0;
  const tau = 0.9;
  const threshold = speed * tau;
  const magnitude = Math.abs(error);
  const linear = Math.max(0, (magnitude - threshold) / speed);
  const remaining =
    seconds <= linear
      ? magnitude - speed * seconds
      : Math.min(magnitude, threshold) * Math.exp(-(seconds - linear) / tau);
  return Math.sign(error) * (magnitude - remaining);
}

/** Integrate playback tempo and gently align to wall-time beat anchors. */
export class MusicBeatClock {
  constructor() {
    this.reset();
  }
  reset() {
    this.lastAt = null;
    this.reduced = false;
    this.started = false;
    this.position = 0;
    this.bpm = 0;
    this.targetBpm = 0;
    this.correction = 0;
    this.anchorConfidence = 0;
    this.anchorKey = '';
    this.rhythmAmount = 0;
    this.previous = null;
  }
  sample(
    now,
    {
      active = false,
      autoBpm = true,
      tempo,
      tempoConfidence = 1,
      beatAt = 0,
      wallTime = Date.now(),
      reduced = false,
    } = {},
  ) {
    if (!Number.isFinite(now)) return { beats: null, phase: null, beatLocked: false, tempo: 0 };
    if (this.lastAt !== null && (now < this.lastAt || now - this.lastAt > 5000)) this.reset();
    if (this.reduced !== reduced) {
      this.reset();
      this.reduced = reduced;
    }
    const dt = this.lastAt === null ? 0 : now - this.lastAt;
    this.lastAt = now;
    const legacy = autoBpm === false || tempo === undefined;
    const confidence = Number.isFinite(tempoConfidence)
      ? Math.max(0, Math.min(1, tempoConfidence))
      : 0;
    const measured =
      !legacy && Number.isFinite(tempo) && tempo >= 40 && tempo <= 240 && confidence > 0;
    const rhythmic = !reduced && active && (legacy || measured);
    const bpm = legacy ? 110 : measured ? tempo : 0;
    const freshAnchor =
      measured &&
      Number.isFinite(wallTime) &&
      Number.isFinite(beatAt) &&
      beatAt > 0 &&
      wallTime - beatAt >= -100 &&
      wallTime - beatAt <= 5000;
    const anchorPhase = freshAnchor ? turn(((wallTime - beatAt) * bpm) / 60000) : 0;
    const rhythmTarget = rhythmic ? (legacy ? 1 : confidence) : 0;
    this.rhythmAmount += (rhythmTarget - this.rhythmAmount) * (1 - Math.exp(-dt / 260));

    this.previous = this.started
      ? {
          beats: this.position,
          bpm: this.bpm,
          target: this.targetBpm,
          correction: this.correction,
          confidence: this.anchorConfidence,
        }
      : null;
    if (!reduced && this.started) {
      const step = advanceTempo(this.bpm, this.targetBpm, dt);
      const correction = correctPhase(this.correction, dt, this.anchorConfidence);
      this.position += step.beats + correction;
      this.bpm = step.bpm;
      this.correction -= correction;
    }
    if (rhythmic) {
      if (!this.started) {
        this.started = true;
        this.position = freshAnchor ? anchorPhase : 0;
        this.bpm = bpm;
      }
      this.targetBpm = bpm;
      const anchorKey = freshAnchor ? `${beatAt}:${bpm}` : '';
      if (anchorKey && anchorKey !== this.anchorKey) {
        this.correction = turn(anchorPhase - this.position + 0.5) - 0.5;
      }
      if (freshAnchor) this.anchorConfidence = confidence;
      this.anchorKey = anchorKey;
    } else if (this.rhythmAmount < 0.003) {
      this.started = false;
      this.correction = 0;
      this.anchorKey = '';
    }
    if (!freshAnchor) this.correction = 0;
    return {
      beats: rhythmic ? this.position : null,
      phase: rhythmic ? turn(this.position) : null,
      beatLocked: Boolean(rhythmic && freshAnchor),
      tempo: bpm,
      legacy,
    };
  }
  // Sample inside the last interval for held poses and exactly timed notes.
  positionAt(milliseconds) {
    const clock = this.previous;
    if (!clock) return this.position;
    return (
      clock.beats +
      advanceTempo(clock.bpm, clock.target, milliseconds).beats +
      correctPhase(clock.correction, milliseconds, clock.confidence)
    );
  }
  beatDelay(beat, milliseconds) {
    let low = 0;
    let high = milliseconds;
    for (let iteration = 0; iteration < 20; iteration++) {
      const middle = (low + high) / 2;
      if (this.positionAt(middle) < beat) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  }
}

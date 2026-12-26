// SPDX-License-Identifier: GPL-3.0-only

export const INTERFACE_FRAME_LIMITS = [30, 60, 90, 120, 144, 165, 240];

export function validDisplayFrequency(value) {
  return Number.isFinite(value) && value >= 10 && value <= 1000 ? value : null;
}

export function interfaceFrameLimit(sync, fps, frequency) {
  const display = validDisplayFrequency(frequency);
  return sync ? display : Math.min(display ?? fps, fps);
}

/** Skip excess compositor frames without changing animation duration or polling faster than paint. */
export class FrameCadence {
  constructor() {
    this.frequency = null;
    this.next = null;
  }

  sample(now, frequency) {
    if (frequency !== this.frequency) {
      this.frequency = frequency;
      this.next = null;
    }
    if (!frequency) return true;
    const interval = 1000 / frequency;
    if (this.next === null || Math.abs(now - this.next) > 250) this.next = now;
    // Avoid halving the rate on rounding jitter at an otherwise matching cadence.
    const early = Math.min(1, interval * 0.1);
    if (now + early < this.next) return false;
    this.next += interval * (1 + Math.max(0, Math.floor((now + early - this.next) / interval)));
    return true;
  }
}

const cadence = new FrameCadence();
const pending = new Map();
let sequence = 0;
let nativeFrame = null;
let limit = null;
let monitorSync = true;

export function configureInterfaceAnimation(
  { interfaceAnimationSync = true, interfaceAnimationFps = 60 },
  display,
) {
  monitorSync = interfaceAnimationSync;
  limit = interfaceFrameLimit(interfaceAnimationSync, interfaceAnimationFps, display);
  return limit;
}

function flush(now) {
  nativeFrame = null;
  if (cadence.sample(now, limit)) {
    const batch = [...pending.keys()];
    for (const id of batch) {
      const callback = pending.get(id);
      pending.delete(id);
      try {
        callback?.(now);
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }
  if (pending.size && nativeFrame === null) nativeFrame = requestAnimationFrame(flush);
}

export function requestInterfaceFrame(callback) {
  const id = ++sequence;
  pending.set(id, callback);
  nativeFrame ??= requestAnimationFrame(flush);
  return id;
}

export function cancelInterfaceFrame(id) {
  pending.delete(id);
  if (!pending.size && nativeFrame !== null) {
    cancelAnimationFrame(nativeFrame);
    nativeFrame = null;
  }
}

/** Leave display-synced native animations on the compositor. Sample them explicitly in manual mode. */
export function animateInterface(element, keyframes, timing) {
  const animation = element.animate(keyframes, timing);
  if (monitorSync) return animation;
  const duration = animation.effect.getComputedTiming().endTime;
  if (!(duration > 0) || !Number.isFinite(duration)) return animation;
  animation.pause();
  animation.currentTime = 0;
  const started = performance.now();
  let frame;
  const tick = (now) => {
    if (animation.playState === 'idle' || animation.playState === 'finished') return;
    const elapsed = Math.max(0, now - started);
    if (elapsed >= duration) animation.finish();
    else {
      animation.currentTime = elapsed;
      frame = requestInterfaceFrame(tick);
    }
  };
  frame = requestInterfaceFrame(tick);
  for (const event of ['cancel', 'finish'])
    animation.addEventListener(event, () => cancelInterfaceFrame(frame), { once: true });
  return animation;
}

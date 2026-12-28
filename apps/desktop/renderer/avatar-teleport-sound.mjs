// SPDX-License-Identifier: GPL-3.0-only

export const TELEPORT_SOUND_PRESETS = Object.freeze(['spark', 'thunder', 'pulse', 'johnny']);

function playJohnnyArrival(context, start, onEnd) {
  const envelope = context.createGain();
  // Guard the first sample if the source starts before the gain automation.
  envelope.gain.value = 0.0001;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 2.1;
  filter.frequency.setValueAtTime(510, start);
  filter.frequency.exponentialRampToValueAtTime(2280, start + 0.18);
  filter.frequency.exponentialRampToValueAtTime(780, start + 0.29);
  filter.connect(envelope).connect(context.destination);
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(0.115, start + 0.13);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.32);

  const carrier = context.createOscillator();
  carrier.type = 'sawtooth';
  carrier.frequency.setValueAtTime(62, start);
  carrier.frequency.exponentialRampToValueAtTime(212, start + 0.23);
  carrier.frequency.exponentialRampToValueAtTime(89, start + 0.31);
  const grain = context.createBufferSource();
  grain.buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.32), context.sampleRate);
  const samples = grain.buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const phase = (i / context.sampleRate) * 47;
    samples[i] = phase % 1 < 0.36 ? (Math.random() * 2 - 1) * 0.54 : 0;
  }
  carrier.connect(filter);
  grain.connect(filter);
  grain.start(start);
  carrier.start(start);
  carrier.stop(start + 0.32);
  carrier.onended = () => {
    carrier.disconnect();
    grain.disconnect();
    filter.disconnect();
    envelope.disconnect();
    onEnd?.();
  };
}

export function playTeleportSound(context, preset, delay = 0, onEnd) {
  if (
    !context ||
    context.state === 'closed' ||
    !TELEPORT_SOUND_PRESETS.includes(preset)
  )
    return;
  if (context.state === 'suspended') void context.resume().catch(() => {});
  const start = context.currentTime + 0.007 + delay;
  if (preset === 'johnny') return playJohnnyArrival(context, start, onEnd);
  const duration = { spark: 0.16, thunder: 0.37, pulse: 0.26 }[preset];
  const envelope = context.createGain();
  // Guard the first sample if the source starts before the gain automation.
  envelope.gain.value = 0.0001;
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(preset === 'thunder' ? 0.14 : 0.085, start + 0.025);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  envelope.connect(context.destination);
  const sweep = context.createOscillator();
  sweep.type = preset === 'spark' ? 'triangle' : 'sine';
  sweep.frequency.setValueAtTime({ spark: 1900, thunder: 132, pulse: 360 }[preset], start);
  sweep.frequency.exponentialRampToValueAtTime(
    { spark: 630, thunder: 45, pulse: 920 }[preset],
    start + duration * 0.7,
  );
  sweep.connect(envelope);
  let crackle, filter;
  if (preset !== 'pulse') {
    const noise = context.createBuffer(
      1,
      Math.floor(context.sampleRate * duration),
      context.sampleRate,
    );
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * 0.6;
    crackle = context.createBufferSource();
    crackle.buffer = noise;
    filter = context.createBiquadFilter();
    filter.type = preset === 'spark' ? 'highpass' : 'lowpass';
    filter.frequency.value = preset === 'spark' ? 1900 : 420;
    crackle.connect(filter).connect(envelope);
    crackle.start(start);
  }
  sweep.onended = () => {
    crackle?.disconnect();
    filter?.disconnect();
    sweep.disconnect();
    envelope.disconnect();
    onEnd?.();
  };
  sweep.start(start);
  sweep.stop(start + duration);
}

// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  playTeleportSound,
  TELEPORT_SOUND_PRESETS,
} from '../apps/desktop/renderer/avatar-teleport-sound.mjs';

for (const preset of TELEPORT_SOUND_PRESETS) {
  test('teleport ' + preset + ' starts quietly even one sample before the gain ramp', () => {
    // Web Audio starts a new gain at unity. A scheduled value alone cannot
    // protect a source that starts on the preceding sample.
    const gain = {
      value: 1,
      setValueAtTime(value, time) {
        assert.ok(this.value > 0 && this.value < 0.001);
        assert.equal(this.value, value);
        this.start = time;
      },
      exponentialRampToValueAtTime() {},
    };
    const frequency = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
    const starts = [];
    const node = () => ({
      connect: (target) => target,
      start: (time) => starts.push(time),
      stop() {},
      frequency,
      Q: {},
    });
    const context = {
      currentTime: 1,
      sampleRate: 48000,
      destination: {},
      createGain: () => ({ ...node(), gain }),
      createOscillator: node,
      createBufferSource: node,
      createBiquadFilter: node,
      createBuffer: (_, length) => ({ getChannelData: () => new Float32Array(length) }),
    };
    playTeleportSound(context, preset, 0.25);
    assert.ok(gain.start > context.currentTime);
    assert.ok(starts.length > 0 && starts.every((time) => time === gain.start));
  });
}

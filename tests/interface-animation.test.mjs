// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCompanionSettings } from '../apps/desktop/companion-settings.mjs';
import {
  FrameCadence,
  interfaceFrameLimit,
} from '../apps/desktop/renderer/interface-animation.mjs';

test('existing settings enable both toolbar readouts and link animation speed to the display', () => {
  const preferences = validateCompanionSettings({});
  assert.equal(preferences.showToolbarModel, true);
  assert.equal(preferences.showToolbarContext, true);
  assert.equal(preferences.interfaceAnimationSync, true);
  assert.equal(preferences.interfaceAnimationFps, 60);
  assert.throws(() => validateCompanionSettings({ interfaceAnimationFps: 0 }));
  assert.throws(() => validateCompanionSettings({ showToolbarModel: 'false' }));
});

test('active display limits manual pacing and retains fractional native rates', () => {
  assert.equal(interfaceFrameLimit(true, 60, 144), 144);
  assert.equal(interfaceFrameLimit(true, 60, 59.94), 59.94);
  assert.equal(interfaceFrameLimit(true, 60, 0), null);
  assert.equal(interfaceFrameLimit(false, 60, 144), 60);
  assert.equal(interfaceFrameLimit(false, 60, 50), 50);
  assert.equal(interfaceFrameLimit(false, 60, undefined), 60);
});

test('cadence handles high-refresh jitter, missed frames, and monitor changes', () => {
  const cadence = new FrameCadence();
  const timestamps = Array.from(
    { length: 144 },
    (_, index) => (index * 1000) / 144 + (index % 2 ? -0.02 : 0.02),
  );
  assert.equal(timestamps.filter((now) => cadence.sample(now, 144)).length, 144);
  const reduced = timestamps.filter((now) => cadence.sample(1000 + now, 30));
  assert.equal(reduced.length, 30);
  assert.ok(reduced.at(-1) > 950);
  assert.equal(cadence.sample(3000, 60), true);
  assert.equal(cadence.sample(3001, 60), false);
  assert.equal(cadence.sample(3002, 144), true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { featherForSurface } from '../apps/desktop/renderer/dimming-mask.mjs';
import {
  DIMMING_DEFAULTS,
  dimmingFeatherRatio,
} from '../apps/desktop/renderer/dimming-settings.mjs';

test('stored softness maps to tenths of a percent', () => {
  assert.equal(dimmingFeatherRatio(DIMMING_DEFAULTS.softness), 0.14);
  assert.equal(dimmingFeatherRatio(5), 0.005);
  assert.equal(dimmingFeatherRatio(320), 0.32);
});

test('the feather scales with the shorter side of each surface', () => {
  assert.equal(featherForSurface(0, { width: 28, height: 28 }), 0);
  assert.equal(featherForSurface(125, { width: 24, height: 40 }), 3);
  assert.equal(featherForSurface(125, { width: 480, height: 240 }), 30);
  assert.equal(featherForSurface(320, { width: 100, height: 100 }), 32);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOLIDAY_MODE_LABELS,
  holidayMusicPulse,
  holidaySnowCount,
  holidayWireKnots,
  nextHolidayLightMode,
} from '../apps/desktop/renderer/holiday-decor.mjs';

test('holiday light mode button cycles every effect and wraps to the first option', () => {
  let mode = Object.keys(HOLIDAY_MODE_LABELS)[0];
  const visited = [];
  for (let i = 0; i < 5; i++) {
    visited.push(mode);
    mode = nextHolidayLightMode(mode);
  }
  assert.deepEqual(visited, ['steady', 'twinkle', 'chase', 'aurora', 'music']);
  assert.equal(mode, 'steady');
});

test('snow particle count scales with area and intensity, and remains bounded', () => {
  assert.equal(holidaySnowCount(360, 250, 0), 0);
  assert.ok(holidaySnowCount(360, 250, 80) > holidaySnowCount(360, 250, 45));
  assert.ok(holidaySnowCount(720, 500, 45) > holidaySnowCount(360, 250, 45));
  assert.equal(holidaySnowCount(7680, 4320, 100), 160);
});

test('reactive lights use the tracked beat and work without a confident tempo', () => {
  const state = { enabled: true, hearingMusic: true, tempo: 120, beatAt: 1000, energy: 0.5 };
  const onBeat = holidayMusicPulse(state, 1500, true);
  assert.ok(onBeat > holidayMusicPulse(state, 1750, true));
  assert.equal(holidayMusicPulse(state, 9000, true), 0.3);
  assert.equal(holidayMusicPulse(state, 1500, false), 0.3);
  assert.equal(holidayMusicPulse({ ...state, hearingMusic: false }, 1500, true), null);
});

test('garland bends stay anchored and deterministic, and curl where the frame has room', () => {
  const points = holidayWireKnots(380, 10, 15);
  assert.deepEqual(points, holidayWireKnots(380, 10, 15));
  assert.notDeepEqual(points, holidayWireKnots(380, 10, 23));
  assert.deepEqual(points[0], [0, 0]);
  assert.deepEqual(points.at(-1), [380, 0]);
  assert.ok(points.every(([, bend]) => bend >= 0 && bend <= 10));
  assert.ok(points.some(([distance], index) => index > 0 && distance < points[index - 1][0]));
  const narrow = holidayWireKnots(380, 3.5, 15);
  assert.ok(
    narrow.every(
      ([distance, bend], index) =>
        bend >= 0 && bend <= 3.5 && (index === 0 || distance > narrow[index - 1][0]),
    ),
  );
});

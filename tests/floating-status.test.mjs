// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FloatingStatus,
  crtBeam,
  floatingLabel,
  floatingSignal,
} from '../apps/desktop/renderer/floating-status.mjs';
import { validateCompanionSettings } from '../apps/desktop/companion-settings.mjs';

const online = { state: 'online', text: 'ONLINE', enabled: true };

test('only the sleep pose pins sleep; connection and activity signals take priority', () => {
  const asleep = {
    state: 'asleep',
    text: 'SLEEPING',
    sleepLabel: 'Сплю',
    unloadedLabel: 'Модели выгружены',
  };
  assert.equal(floatingLabel(asleep, false), 'Модели выгружены');
  assert.equal(floatingLabel(asleep, true), 'Сплю');
  assert.deepEqual(floatingSignal('asleep', 'neutral'), { resting: false, pinned: false });
  assert.deepEqual(floatingSignal('online', 'pose-sleep'), { resting: true, pinned: true });
  assert.equal(floatingSignal('asleep', 'pose-sleep').pinned, true);
  assert.equal(floatingSignal('starting', 'pose-sleep').pinned, false);
  assert.equal(floatingSignal('thinking', 'pose-sleep').pinned, false);
  assert.deepEqual(floatingSignal('offline', 'pose-sleep'), { resting: false, pinned: true });
});

test('the floating status expands for 280 ms, holds for five seconds and reverses', () => {
  const pulse = new FloatingStatus();
  pulse.update(online, 0);
  assert.equal(pulse.level(0), 0);
  assert.equal(pulse.level(280), 1);
  assert.equal(pulse.level(5280), 1);
  for (let ms = 0; ms <= 280; ms += 5)
    assert.ok(Math.abs(pulse.level(ms) - pulse.level(5560 - ms)) < 1e-10);
  assert.equal(crtBeam(0).glow, 0);
  assert.equal(crtBeam(0.15).horizontal, 0);
  assert.equal(crtBeam(0.56).horizontal, 1);
  assert.equal(crtBeam(0.56).vertical, 0);
  assert.equal(crtBeam(1).vertical, 1);
  assert.equal(crtBeam(1).glow, 0);
});

test('motion updates and switching monitors cannot renew an expired status', () => {
  const pulse = new FloatingStatus();
  pulse.update(online, 0);
  pulse.update({ ...online, motion: 'idle' }, 4900);
  assert.equal(pulse.level(5560), 0);
  const nextMonitor = new FloatingStatus();
  nextMonitor.update({ ...online, elapsed: 8100 }, 25);
  assert.equal(nextMonitor.level(25), 0);
  nextMonitor.update({ ...online, text: 'В СЕТИ' }, 30);
  assert.equal(nextMonitor.level(310), 1);
});

test('a new signal reverses collapse without flashing or briefly going blank', () => {
  const pulse = new FloatingStatus();
  pulse.update(online, 0);
  pulse.update({ ...online, state: 'thinking' }, 5420);
  assert.equal(pulse.level(5420), 0.5);
  assert.equal(pulse.level(5560), 1);
  assert.equal(pulse.level(10560), 1);
  assert.equal(pulse.level(10840), 0);
});

test('pinned status can be disabled or replaced with a timed status, including reduced motion', () => {
  const pulse = new FloatingStatus();
  const day = 86400000;
  pulse.update({ ...online, pinned: true }, 0);
  assert.equal(pulse.level(day), 1);
  pulse.update({ ...online, pinned: true, enabled: false }, day);
  assert.equal(pulse.level(day), 0);
  pulse.update({ ...online, reduced: true }, day + 1);
  assert.equal(pulse.level(day + 1), 1);
  assert.equal(pulse.level(day + 5001), 0);
});

test('old profiles default to a visible status and the owner can disable it', () => {
  assert.equal(validateCompanionSettings({}).floatingStatus, true);
  assert.equal(validateCompanionSettings({ floatingStatus: false }).floatingStatus, false);
  assert.throws(() => validateCompanionSettings({ floatingStatus: 'no' }));
});

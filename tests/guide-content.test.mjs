// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { guideContent } from '../apps/desktop/renderer/guide-content.mjs';

const text = (source, values = {}) =>
  source.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? `{${key}}`);

test('the tour teaches the wake phrase where voice input can be installed', () => {
  const tour = guideContent(text, 'Capri', 'Capri');
  const voice = tour.steps.find((step) => step.id === 'voice');
  assert.match(voice.description, /“Hey, Capri”/);
});

test('the tour leaves out voice input where no recognizer can be installed', () => {
  const tour = guideContent(text, 'Capri', 'Capri', { voiceInput: false });
  assert.equal(
    tour.steps.some((step) => step.id === 'voice'),
    false,
  );
  assert.equal(
    tour.steps.some((step) => /Hey, Capri/.test(step.description)),
    false,
  );
  assert.equal(tour.steps.length, guideContent(text).steps.length - 1);
});

test('the tour does not assume a Windows PC', () => {
  for (const voiceInput of [true, false]) {
    for (const step of guideContent(text, 'Capri', 'Capri', { voiceInput }).steps) {
      assert.doesNotMatch(`${step.title} ${step.description}`, /\bWindows\b|\bPC\b/, step.id);
    }
  }
  const local = guideContent(text).steps.find((step) => step.id === 'local');
  assert.equal(local.title, 'Run a model on this computer');
});

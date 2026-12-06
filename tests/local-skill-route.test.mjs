// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { localSkillRequest } from '../apps/desktop/local-skill-route.mjs';

const all = new Set([
  'capri.timers',
  'capri.calculator',
  'capri.applications',
  'capri.files',
  'capri.youtube-music',
]);

test('requests addressed to an enabled local skill are recognized', () => {
  for (const [text, id] of [
    ['What time is it?', 'capri.timers'],
    ["What's the date today?", 'capri.timers'],
    ['Remind me to stretch in 10 minutes.', 'capri.timers'],
    ['Который час?', 'capri.timers'],
    ['What is 17 times 23 plus 5?', 'capri.calculator'],
    ['sqrt(5352) - ln(5)', 'capri.calculator'],
    ['Open the Calculator application.', 'capri.applications'],
    ['Открой блокнот', 'capri.applications'],
    ['List the files in my sandbox folder.', 'capri.files'],
    ['Read notes.md and tell me the code word.', 'capri.files'],
    ['Play lofi beats on YouTube Music.', 'capri.youtube-music'],
  ])
    assert.equal(localSkillRequest(text, all), id, text);
});

test('open questions, explicit web requests and disabled skills are not claimed', () => {
  for (const text of [
    'Who won the 2026 world cup?',
    'Search the web for the current time in Tokyo.',
    'Look it up online: weather in Paris.',
    'Google the timer settings for my oven.',
  ])
    assert.equal(localSkillRequest(text, all), null, text);
  assert.equal(localSkillRequest('What time is it?', new Set(['capri.calculator'])), null);
  assert.equal(localSkillRequest('2 + 2', new Set(['capri.timers'])), null);
  assert.equal(localSkillRequest(null, all), null);
  assert.equal(localSkillRequest('What time is it?', ['capri.timers']), null);
});

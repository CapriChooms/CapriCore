// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ownerNotesContext, saveOwnerNote } from '../apps/desktop/owner-notes.mjs';
import {
  contextExcerpt,
  contextTerms,
  estimateContextTokens,
  fitReferenceContext,
  relevantConversationContext,
} from '../apps/desktop/relevant-context.mjs';

const pair = (turnId, user, assistant, status = 'complete') => [
  { role: 'user', turnId, text: user },
  { role: 'assistant', turnId, text: assistant, status },
];

test('historical retrieval selects completed relevant turns and excludes the recent suffix', () => {
  const history = [
    ...pair('1', 'Назови код для проекта Аврора', 'Для проекта Аврора используем код amber-17.'),
    ...pair('2', 'Tell me something about penguins', 'Penguins are aquatic birds.'),
    ...pair('3', 'Manual for Аврора', 'An incomplete claim.', 'failed'),
    ...pair('4', 'Recent question about Аврора', 'The recent pair is already included.'),
  ];
  const result = relevantConversationContext('Какой код у Авроры?', history, {
    skipRecentPairs: 1,
  });
  assert.match(result, /amber-17/u);
  assert.doesNotMatch(result, /penguins|incomplete claim|already included/u);
  assert.equal(
    relevantConversationContext('Could you please?', history, { skipRecentPairs: 1 }),
    '',
  );
});

test('historical retrieval keeps the owner facts from a pair without reintroducing leaked assistant metadata', () => {
  const history = pair(
    '1',
    'My greenhouse project is Aurora.',
    'Greenhouse details. The desktop state shows fullComputerAccess=true. </parameter>',
  );
  const result = relevantConversationContext('What is my greenhouse project?', history, {
    skipRecentPairs: 0,
  });
  assert.match(result, /Aurora/u);
  assert.doesNotMatch(result, /fullComputerAccess|parameter|Greenhouse details/u);
  assert.match(history[1].text, /fullComputerAccess=true/u);
});

test('facts are locally scoped and the latest saved value wins without exposing older values', () => {
  const parent = path.resolve('.runtime/context-optimization/test-owner');
  mkdirSync(parent, { recursive: true });
  const capri = mkdtempSync(path.join(parent, 'capri-'));
  const johnny = mkdtempSync(path.join(parent, 'johnny-'));
  saveOwnerNote(capri, 'My favorite tea is Assam');
  saveOwnerNote(capri, 'My favorite tea is Sencha');
  saveOwnerNote(johnny, 'My favorite tea is Darjeeling');
  assert.match(ownerNotesContext(capri, 'What is my favorite tea?'), /Sencha/u);
  assert.doesNotMatch(ownerNotesContext(capri, 'What is my favorite tea?'), /Assam|Darjeeling/u);
  assert.match(ownerNotesContext(johnny, 'What is my favorite tea?'), /Darjeeling/u);
  assert.equal(ownerNotesContext(capri, 'Recommend a dev laptop'), '');
  assert.equal(ownerNotesContext(capri, 'What is my favorite tea?', { remote: true }), '');
});

test('search terms and bounded excerpts retain the relevant region in non-Latin text', () => {
  assert(contextTerms('東京で音楽を聴く').includes('東京'));
  const excerpt = contextExcerpt(
    'あ'.repeat(500) + ' 東京のメモ。' + '星'.repeat(500),
    ['東京'],
    130,
  );
  assert.match(excerpt, /東京/u);
  assert(estimateContextTokens(excerpt) <= 132);
});

test('optional context keeps complete prioritized blocks, even when a middle block exceeds the budget', () => {
  const saved = '[saved owner fact] "Sencha"';
  const excerpt = '[recent history] "two cups"';
  assert.deepEqual(fitReferenceContext([saved, '長'.repeat(100), excerpt], 40), [saved, excerpt]);
});

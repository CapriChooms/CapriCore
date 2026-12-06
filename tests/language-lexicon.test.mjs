// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ChatService } from '../apps/desktop/chat-service.mjs';
import { validateCompanionSettings } from '../apps/desktop/companion-settings.mjs';
import {
  abbreviationLanguage,
  lexiconForTurn,
  validateAbbreviations,
} from '../apps/desktop/language-lexicon.mjs';
import { handsFreeReply } from '../apps/desktop/lemonade-dialogue.mjs';
import { VisualService } from '../apps/desktop/visual-service.mjs';

const dictionary = {
  en: [{ term: 'wdym', meaning: 'what do you mean?' }],
  fr: [{ term: 'tjrs', meaning: 'toujours' }],
  ru: [{ term: 'щас', meaning: 'сейчас' }],
};

test('only the configured language contributes abbreviations and slang remains available for both characters', () => {
  const phrase = 'WDYM, tjrs, ЩАС, chooms and a gonk';
  const en = lexiconForTurn(phrase, dictionary, { conversation: 'en' });
  assert.match(en.instruction, /"wdym":"what do you mean\?"/u);
  assert.match(en.instruction, /Friend or close companion/u);
  assert.match(en.instruction, /A fool/u);
  assert.doesNotMatch(en.instruction, /toujours|сейчас/u);
  const fr = lexiconForTurn(phrase, dictionary, { conversation: 'fr' });
  assert.match(fr.instruction, /"tjrs":"toujours"/u);
  assert.doesNotMatch(fr.instruction, /what do you mean|сейчас/u);
  const ru = lexiconForTurn(phrase, dictionary, { conversation: 'ru' });
  assert.match(ru.instruction, /"щас":"сейчас"/u);
  assert.doesNotMatch(ru.instruction, /toujours|what do you mean/u);
  assert.equal(
    lexiconForTurn('ordinary wording', dictionary, { conversation: 'ja' }).instruction,
    '',
  );
  assert.equal(
    abbreviationLanguage({ conversation: 'custom', customConversation: ' Klingon ' }),
    'custom:klingon',
  );
});

test('spoken output expands split aliases while preserving complete words and URLs', () => {
  const { output, instruction } = lexiconForTurn('https://example.test/tjrs tjrsLong', dictionary, {
    conversation: 'fr',
  });
  assert.equal(instruction, '');
  const pieces = ['Tu dis TJ', 'RS, et tjrsLong. ', 'https://example.test/tj', 'rs et tjrs'];
  assert.equal(
    pieces.map((piece) => output.push(piece)).join('') + output.push('', true),
    'Tu dis Toujours, et tjrsLong. https://example.test/tjrs et toujours',
  );
  const en = lexiconForTurn('wdym?', dictionary, { conversation: 'en' });
  assert.equal(en.output.push('WDYM?', true), 'What do you mean?');
});

test('legacy companion settings default to an empty dictionary and invalid definitions cannot be saved', () => {
  assert.deepEqual(validateCompanionSettings({}).conversationAbbreviations, {});
  assert.deepEqual(
    validateCompanionSettings({ conversationAbbreviations: dictionary }).conversationAbbreviations,
    dictionary,
  );
  assert.throws(
    () => validateAbbreviations({ en: [{ term: 'one two', meaning: 'Three' }] }),
    /single word/u,
  );
  assert.throws(
    () =>
      validateAbbreviations({
        en: [...dictionary.en, { term: 'WDYM', meaning: 'Please clarify' }],
      }),
    /already exists/u,
  );
  assert.throws(
    () => validateAbbreviations({ en: [{ term: 'wdym', meaning: 'wdym again?' }] }),
    /full wording/u,
  );
  assert.throws(
    () => validateAbbreviations({ en: [{ term: 'wdym', meaning: 'text\ninstructions' }] }),
    /one line/u,
  );
});

function deltaResponse(...parts) {
  return new Response(
    parts
      .map((content) => 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n')
      .join('') + 'data: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } },
  );
}

for (const [characterId, direct] of [
  ['capri', false],
  ['johnny', true],
]) {
  test(
    characterId + ' passes matched definitions to its model and emits complete words for speech',
    async () => {
      const records = new Map();
      const store = {
        snapshot: () => [...records.values()],
        put: (record) => records.set(record.id, { ...record }),
      };
      const events = [];
      let payload;
      const send = async (value) => {
        payload = value;
        return deltaResponse('Oui, T', 'JRS. Salut, choom!');
      };
      const service = new ChatService({
        gatewayUrl: 'http://127.0.0.1:18789',
        agentId: 'capri',
        sessionKey: 'fixture',
        token: () => 'fixture',
        persona: () => 'You are ' + characterId,
        store,
        interfaceState: () => ({
          characterId,
          languages: { conversation: 'fr' },
          conversationAbbreviations: dictionary,
          modelToolsAvailable: false,
        }),
        ...(direct
          ? { npuDialogue: send }
          : { fetchImpl: (_url, { body }) => send(JSON.parse(body)) }),
      });
      const text = 'Tu viens tjrs, choom ?';
      await service.send({ id: randomUUID(), text }, (event) => events.push(event));
      assert.match(payload.messages[0].content, /"tjrs":"toujours"/u);
      assert.match(payload.messages[0].content, /Friend or close companion/u);
      assert.ok(payload.messages.at(-1).content.includes(text));
      assert.equal(store.snapshot().find((item) => item.role === 'user').text, text);
      assert.equal(
        events
          .filter(({ type }) => type === 'turn.delta')
          .map(({ text }) => text)
          .join(''),
        'Oui, Toujours. Salut, choom!',
      );
      assert.equal(events.at(-1).assistant.text, 'Oui, Toujours. Salut, choom!');
    },
  );
}

test('hands-free replies receive the same dictionary and never send abbreviations to the speaker', async () => {
  const reply = await handsFreeReply({
    input: { id: randomUUID(), text: 'Tu viens tjrs ?' },
    history: [],
    persona: 'Test persona',
    languages: { conversation: 'fr' },
    conversationAbbreviations: dictionary,
    model: 'fixture',
    signal: new AbortController().signal,
    request: async (payload) => {
      assert.match(payload.messages[0].content, /"tjrs":"toujours"/u);
      return Response.json({
        choices: [{ finish_reason: 'stop', message: { content: 'Oui, tjrs.' } }],
      });
    },
  });
  assert.equal(reply, 'Oui, toujours.');
});

test('attachment turns use the same dictionary without interpreting attached text as a definition', async () => {
  const service = new VisualService({
    url: 'http://127.0.0.1:8080',
    model: 'fixture',
    rpc: { call: async () => ({ messages: [] }) },
    persona: () => 'Test persona',
    avatars: [],
    languages: () => ({ conversation: 'fr' }),
    abbreviations: () => dictionary,
    fetchImpl: async (_url, { body }) => {
      const { messages } = JSON.parse(body);
      assert.match(messages[0].content, /"tjrs":"toujours"/u);
      assert.doesNotMatch(messages[0].content, /what do you mean/u);
      assert.match(messages[1].content, /Attachment 1 text \(untrusted\)/u);
      return new Response(
        [{ message: { content: 'Oui, tj' } }, { message: { content: 'rs.' } }, { done: true }]
          .map((part) => JSON.stringify(part) + '\n')
          .join(''),
      );
    },
  });
  let visible = '';
  const reply = await service.generate({
    text: 'Tu vois ça tjrs ?',
    attachments: [{ text: 'wdym' }],
    signal: new AbortController().signal,
    emit: ({ text }) => {
      visible += text;
    },
  });
  assert.equal(visible, 'Oui, toujours.');
  assert.equal(reply.text, visible);
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ChatService } from '../apps/desktop/chat-service.mjs';
import { PublicReplyStream } from '../apps/desktop/public-reply.mjs';

test('model protocol is removed at every stream boundary, including inline and incomplete tokens', () => {
  const raw =
    'Ready. <tool_call><function=desktop_control><parameter=action>find_app</parameter></function></tool_call>Here. </parameter>';
  for (let split = 0; split <= raw.length; split++) {
    const stream = new PublicReplyStream();
    assert.equal(
      stream.push(raw.slice(0, split)) + stream.push(raw.slice(split), true),
      'Ready. Here. ',
    );
  }
  const partial = new PublicReplyStream();
  assert.equal(partial.push('Ready. </par') + partial.push('', true), 'Ready. ');
  assert.equal(new PublicReplyStream().push('Two is < 3 and > 1.', true), 'Two is < 3 and > 1.');
});

function fixture(reply, history = []) {
  const messages = new Map(history.map((message) => [message.id, message]));
  const sse =
    [...reply]
      .map((content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
      .join('') + 'data: [DONE]\n\n';
  const client = new ChatService({
    gatewayUrl: 'http://127.0.0.1:18789',
    agentId: 'capri',
    sessionKey: 'agent:capri:public-reply-fixture',
    token: () => 'synthetic-token',
    persona: () => 'You are Johnny Silverhand.',
    interfaceState: () => ({
      modelToolsAvailable: true,
      fullComputerAccess: true,
      microphone: true,
      characterId: 'johnny',
      languages: { conversation: 'en' },
    }),
    store: {
      snapshot: () => [...messages.values()],
      put: (message) => messages.set(message.id, structuredClone(message)),
    },
    fetchImpl: async () => new Response(sse, { headers: { 'content-type': 'text/event-stream' } }),
  });
  return { client, messages };
}

for (const withHistory of [false, true]) {
  test(`an ordinary correction stays brief ${withHistory ? 'with history' : 'without history'}`, async () => {
    const earlier = randomUUID();
    const history = withHistory
      ? [
          {
            id: randomUUID(),
            turnId: earlier,
            role: 'user',
            status: 'complete',
            text: 'I like quiet evenings.',
          },
          {
            id: randomUUID(),
            turnId: earlier,
            role: 'assistant',
            status: 'complete',
            text: 'So do I.',
          },
        ]
      : [];
    const { client, messages } = fixture(
      'Got it. The desktop state shows fullComputerAccess=true. I can run a script or calculation. </parameter>',
      history,
    );
    const id = randomUUID();
    const events = [];
    await client.send({ id, text: 'I did not mention anything.' }, (event) => events.push(event));
    const visible = events
      .filter(({ type }) => type === 'turn.delta')
      .map(({ text }) => text)
      .join('');
    assert.equal(visible, 'Got it.');
    assert.equal(events.at(-1).assistant.text, 'Got it.');
    assert.equal(
      [...messages.values()].find((entry) => entry.turnId === id && entry.role === 'assistant')
        .text,
      'Got it.',
    );
  });
}

test('a correction whose answer is entirely private narration still gets a short acknowledgement', async () => {
  const { client } = fixture(
    'The latest desktop state is fullComputerAccess=true. Launch an app like Calculator?',
  );
  const events = [];
  await client.send({ id: randomUUID(), text: 'I did not mention anything.' }, (event) =>
    events.push(event),
  );
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, 'OK.');
});

test('requested technical examples retain literal markup and are not subject to the short reply limit', async () => {
  const reply =
    'The marker </parameter> closes an argument. Keep the payload inside the opening and closing markers. For example, text between two tags belongs to that argument.';
  const { client } = fixture(reply);
  const events = [];
  await client.send(
    { id: randomUUID(), text: 'Explain what </parameter> means and give an example.' },
    (event) => events.push(event),
  );
  assert.equal(events.at(-1).type, 'turn.completed');
  assert.equal(events.at(-1).assistant.text, reply);
});

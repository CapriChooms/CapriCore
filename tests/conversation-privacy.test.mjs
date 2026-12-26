// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ChatService } from '../apps/desktop/chat-service.mjs';

const state = {
  activeSkills: new Set([
    'capri.computer',
    'capri.microphone',
    'capri.applications',
    'capri.calculator',
  ]),
  fullComputerAccess: true,
  microphone: true,
  followUp: true,
  applications: { calculator: true, notepad: true },
};

function fixture({ local = false, history = [] } = {}) {
  const requests = [];
  const messages = new Map(history.map((message) => [message.id, message]));
  const reply = (request) => {
    requests.push(request);
    const answer = { choices: [{ delta: { content: 'Right, my mistake.' } }] };
    return new Response(`data: ${JSON.stringify(answer)}\n\ndata: [DONE]\n\n`, {
      headers: { 'content-type': 'text/event-stream' },
    });
  };
  const service = new ChatService({
    gatewayUrl: 'http://127.0.0.1:18789',
    agentId: 'capri',
    sessionKey: 'agent:capri:privacy-fixture',
    token: () => 'fixture-token',
    persona: () => 'You are Johnny Silverhand.',
    store: {
      snapshot: () => [...messages.values()],
      put: (message) => messages.set(message.id, structuredClone(message)),
    },
    interfaceState: () => state,
    computerTask: () => assert.fail('The owner has not requested a computer task.'),
    selectComputerTool: () => assert.fail('Conversation does not need computer intent.'),
    fetchImpl: (_url, { body, headers }) => reply({ body: JSON.parse(body), headers }),
    ...(local && { directLocalDialogue: (body) => reply({ body }), briefLocalReplies: true }),
  });
  return { service, requests };
}

const send = (service, text) => service.send({ id: randomUUID(), text }, () => {});

test('a fresh correction goes through ordinary dialogue without active device state or action manuals', async () => {
  const { service, requests } = fixture();
  await send(service, 'I did not mention anything.');
  const [{ body, headers }] = requests;
  assert.equal(headers['x-capri-tools-once'], 'dialogue');
  assert.equal(body.messages.at(-1).content, 'I did not mention anything.');
  assert.match(body.messages[0].content, /one natural sentence/i);
  assert.doesNotMatch(
    JSON.stringify(body),
    /fullComputerAccess|screenObservation|desktop_control|application_control|microphone=false/i,
  );
});

test('a local correction retains recent dialogue without feeding old leaked assistant content back into the model', async () => {
  const turn = (id, owner, assistant) => [
    { id: id + '-u', turnId: id, role: 'user', status: 'complete', text: owner },
    { id: id + '-a', turnId: id, role: 'assistant', status: 'complete', text: assistant },
  ];
  const { service, requests } = fixture({
    local: true,
    history: [
      ...turn('old', 'I was thinking about the rain.', 'fullComputerAccess=true. </parameter>'),
      ...turn('recent', 'What did you think I said?', 'I thought you mentioned the tour.'),
    ],
  });
  await send(service, 'No, I did not mention anything.');
  const [{ body, headers }] = requests;
  assert.equal(headers, undefined);
  assert.equal(body.messages.at(-2).content, 'I thought you mentioned the tour.');
  assert.equal(body.messages.at(-1).content, 'No, I did not mention anything.');
  assert.doesNotMatch(JSON.stringify(body), /fullComputerAccess|parameter|desktop_control/);
  assert.ok(service.store.snapshot().some(({ text }) => text.includes('fullComputerAccess')));
});

test('live flags enter only a relevant capability turn and the explicit status question stays factual', async () => {
  const { service, requests } = fixture();
  await send(service, 'The evening has been pretty quiet.');
  assert.doesNotMatch(
    JSON.stringify(requests[0].body),
    /fullComputerAccess|microphone=false|application_control|desktop_control/,
  );
  await send(service, 'Can you control my computer?');
  const { capriTurnContext } = requests[1].body;
  assert.match(capriTurnContext, /"fullComputerAccess":true/);
  assert.doesNotMatch(capriTurnContext, /"microphone"|"applications"/);
  await send(service, 'Do you have full computer access?');
  assert.equal(requests.length, 2);
  assert.equal(service.store.snapshot().at(-1).text, 'Full computer access is enabled.');
});

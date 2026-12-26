// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { VoiceReplyPresentation } from '../apps/desktop/main/voice-reply-presentation.mjs';

const delta = (text, turnId = 'turn-a') => ({ type: 'turn.delta', turnId, text });
const complete = (text, turnId = 'turn-a') => ({
  type: 'turn.completed',
  turnId,
  assistant: { id: 'reply', role: 'assistant', turnId, text, status: 'complete' },
});

function fixture(mode = 'synchronized') {
  const events = [];
  const emit = (event) => events.push(event);
  const presentation = new VoiceReplyPresentation(emit);
  presentation.begin('turn-a', mode);
  return {
    events,
    presentation,
    voice(event) {
      presentation.voice(event);
      emit(event);
    },
  };
}

test('synchronized delivery releases the complete reply immediately before the first audio packet', () => {
  const { events, presentation, voice } = fixture();
  const terminal = complete('One. Two.');
  assert.equal(presentation.hold(delta('One. ')), true);
  assert.equal(presentation.hold(delta('Two.')), true);
  assert.equal(presentation.hold(terminal), true);
  assert.deepEqual(events, []);
  const audio = { type: 'voice.audio', turnId: 'turn-a', sequence: 0 };
  voice(audio);
  assert.deepEqual(events, [delta('One. Two.'), terminal, audio]);
  assert.equal(presentation.turnId, null);
});

test('buffered audio alone and ordinary streaming leave text delivery immediate', () => {
  for (const mode of ['stream', 'buffered', undefined]) {
    const { presentation } = fixture('stream');
    presentation.begin('turn-b', mode);
    assert.equal(presentation.hold(delta('Visible now.', 'turn-b')), false);
    assert.equal(presentation.hold(complete('Visible now.', 'turn-b')), false);
  }
});

test('synchronous synthesis completion with no audio, errors and cancellation release text', () => {
  for (const type of ['voice.generated', 'voice.error', 'voice.cancelled']) {
    const { events, presentation, voice } = fixture();
    const terminal = complete('The saved reply.');
    assert.equal(presentation.hold(delta('The saved reply.')), true);
    assert.equal(presentation.hold(terminal), true);
    const voiceEvent = { type, turnId: 'turn-a' };
    voice(voiceEvent);
    assert.deepEqual(events, [delta('The saved reply.'), terminal, voiceEvent]);
    assert.equal(presentation.turnId, null);
  }
});

test('old voice events cannot release a new turn and voice cancellation restores text streaming', () => {
  const { events, presentation, voice } = fixture();
  assert.equal(presentation.hold(delta('Keep this. ')), true);
  const stale = { type: 'voice.cancelled', turnId: 'older' };
  voice(stale);
  assert.deepEqual(events, [stale]);
  assert.equal(presentation.turnId, 'turn-a');
  const current = { type: 'voice.cancelled', turnId: 'turn-a' };
  voice(current);
  assert.deepEqual(events, [stale, delta('Keep this. '), current]);
  assert.equal(presentation.hold(delta('The rest.')), false);
  assert.equal(presentation.hold(complete('Keep this. The rest.')), false);
});

test('an interrupted host turn and a superseding reply release the previous presentation', () => {
  const { events, presentation } = fixture();
  assert.equal(presentation.hold(delta('Partial')), true);
  assert.equal(presentation.hold({ type: 'turn.failed', turnId: 'turn-a' }), false);
  assert.deepEqual(events, [delta('Partial')]);
  presentation.begin('turn-b', 'synchronized');
  const terminal = complete('Old completion', 'turn-b');
  assert.equal(presentation.hold(terminal), true);
  presentation.begin('turn-c', 'stream');
  assert.deepEqual(events, [delta('Partial'), terminal]);
  assert.equal(presentation.turnId, null);
});

test('bootstrap masks only the pending assistant and preserves the authoritative history', () => {
  const { presentation } = fixture();
  const messages = [
    { role: 'assistant', turnId: 'older', text: 'Previous reply.' },
    { role: 'user', turnId: 'turn-a', text: 'My prompt.' },
    complete('Pending', 'turn-a').assistant,
  ];
  assert.deepEqual(presentation.messages(messages), [
    messages[0],
    messages[1],
    { ...messages[2], text: '', status: 'streaming' },
  ]);
  assert.equal(messages[2].text, 'Pending');
  presentation.release();
  assert.equal(presentation.messages(messages), messages);
});

test('oversized UI deltas fall back to streaming without truncating the reply', () => {
  const { events, presentation } = fixture();
  const partial = delta('A'.repeat(65536));
  assert.equal(presentation.hold(partial), true);
  const overflow = delta('B');
  assert.equal(presentation.hold(overflow), false);
  assert.deepEqual(events, [partial]);
  assert.equal(presentation.turnId, null);
});

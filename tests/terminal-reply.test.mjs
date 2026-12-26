// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { terminalReply } from '../packages/runtime/src/terminal-reply.mjs';

test('terminal chat hides the avatar marker that opens a reply', () => {
  assert.equal(terminalReply('[avatar:flirty]\nHello there.'), 'Hello there.');
  assert.equal(terminalReply('  [avatar:happy;listen] What next?'), 'What next?');
  assert.equal(terminalReply('[аватар:smile]\nПривет.'), 'Привет.');
  assert.equal(terminalReply('[avatar:wink]\nSure.[/avatar]'), 'Sure.');
});

test('replies without a marker, and markers quoted mid-reply, are left as written', () => {
  assert.equal(terminalReply('Plain answer.'), 'Plain answer.');
  assert.equal(
    terminalReply('Type [avatar:x] to test markers.'),
    'Type [avatar:x] to test markers.',
  );
  assert.equal(terminalReply(undefined), '');
});

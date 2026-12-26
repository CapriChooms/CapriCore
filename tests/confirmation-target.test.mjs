// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { Confirmations } from '../apps/desktop/main/confirmations.mjs';

function fixture() {
  const events = [],
    shown = [];
  const confirmations = new Confirmations({
    emit: (event) => events.push(event),
    show: (target) => shown.push(target),
  });
  return { confirmations, events, shown };
}

test('a confirmation is shown in the window that requested it', async () => {
  const { confirmations, events, shown } = fixture();
  const choice = confirmations.choose({ title: 'Quit?', target: 'companion' });
  assert.deepEqual(shown, ['companion']);
  assert.equal(events[0].type, 'confirmation.request');
  assert.equal(events[0].target, 'companion');
  confirmations.respond({ id: events[0].id, choice: 'confirm' });
  assert.equal(await choice, 'confirm');
  const untargeted = confirmations.choose({ title: 'Sleep?' });
  assert.deepEqual(shown, ['companion', undefined]);
  confirmations.cancel();
  assert.equal(await untargeted, 'cancel');
});

test('closing the requesting window cancels its dialog so the next request can open', async () => {
  const { confirmations, events } = fixture();
  const first = confirmations.choose({ title: 'Quit?', target: 'settings' });
  confirmations.cancelTarget('companion');
  assert.ok(confirmations.pending, 'another window closing leaves the dialog open');
  confirmations.cancelTarget('settings');
  assert.equal(await first, 'cancel');
  assert.equal(events.at(-1).type, 'confirmation.closed');
  const second = confirmations.choose({ title: 'Quit?', target: 'companion' });
  assert.ok(confirmations.pending);
  confirmations.respond({ id: confirmations.pending.id, choice: 'cancel' });
  assert.equal(await second, 'cancel');
  confirmations.cancelTarget('settings');
});

// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import qr from 'qrcode';
import { openPairing } from '../apps/desktop/main/mobile/pairing.mjs';
import { pairingQrOptions } from '../apps/desktop/main/mobile/qr.mjs';
import { mobileJobs, mobileRequestGate } from '../apps/desktop/main/mobile/jobs.mjs';

test('Traffic quota renews without allowing old requests to replay', () => {
  let now = 0;
  const claim = mobileRequestGate(() => now);
  for (let i = 0; i < 1000; i++) assert.ok(claim(String(i)));
  assert.equal(claim('next'), false);
  now += 8 * 3600000;
  assert.equal(claim('0'), false);
  assert.ok(claim('next'));
  assert.equal(claim('next'), false);
});

const png = Uint8Array.of(137, 80, 78, 71);

test('synthetic invitations with false ZXing corners use a different mask at integral screen scales', async () => {
  // These specific masks failed on the Android reader even on clean PNGs.
  for (const [seed, rejected] of [
    [18, 2],
    [42, 2],
    [90, 2],
    [168, 6],
    [90321, 0],
  ]) {
    const make = (label) =>
      createHash('sha256')
        .update('simulation/' + seed + '/' + label)
        .digest('hex');
    const invitation = [
      'capri5',
      'capri-core.com',
      make('route'),
      make('pin'),
      make('nonce').slice(0, 32),
      1797295700000 + seed * 179,
    ].join('|');
    const options = pairingQrOptions(qr, invitation);
    assert.notEqual(options.maskPattern, rejected, String(seed));
    const encoded = await qr.toBuffer(invitation, options);
    assert.equal(encoded.readUInt32BE(16), 520);
    assert.equal(encoded.readUInt32BE(20), 520);
    const cells = qr.create(invitation, options).modules.size + 2 * options.margin;
    for (const width of [195, 260, 325, 390, 455, 520]) assert.equal(width % cells, 0);
  }
});

async function fixture(t) {
  const lifetime = new AbortController();
  const host = { invitation: 'private', route: 'online', paired: false, verifyRoute() {} };
  let callbacks;
  const changes = [];
  const panel = await openPairing(
    {
      signal: lifetime.signal,
      allowed: () => !lifetime.signal.aborted,
      qr: {
        create: qr.create,
        toBuffer: async (value, { type }) => {
          assert.equal(value, 'private');
          assert.equal(type, 'png');
          return png;
        },
      },
      onChange: () => changes.push(panel.view()),
      onClose: () => lifetime.abort(),
    },
    async (options) => {
      callbacks = options;
      host.close = () => {
        host.route = 'closed';
        options.onClose();
      };
      return host;
    },
  );
  t.after(panel.close);
  return { panel, host, callbacks, changes, lifetime };
}

test('Only the invitation has a deadline and a QR', async (t) => {
  const { host, panel, callbacks } = await fixture(t);
  host.invitationExpiresAt = 120000;
  assert.equal(panel.view().deadline, 120000);
  assert.ok(panel.view().qr);
  host.paired = true;
  callbacks.onPaired();
  assert.deepEqual(panel.view(), {});
  host.route = 'opening';
  assert.deepEqual(panel.view(), { reconnecting: true });
  panel.close();
  assert.deepEqual(panel.view(), {});
});

test('Settings shows the code below the QR, rejects stale approvals and clears both on success', async (t) => {
  const { panel, host, callbacks, changes } = await fixture(t);
  const { qr } = panel.view();
  assert.ok(qr.id);
  assert.deepEqual(qr.png, png);
  const first = callbacks.confirm('001234', new AbortController().signal);
  const old = panel.view().challenge;
  assert.ok(old);
  assert.deepEqual(changes.at(-1), { qr, code: '001234', challenge: old });
  panel.answer(old, false);
  assert.equal(await first, false);
  const next = callbacks.confirm('001234', new AbortController().signal);
  panel.answer(old, true);
  assert.notEqual(panel.view().challenge, old);
  assert.equal(panel.view().code, '001234');
  panel.answer(panel.view().challenge, true);
  assert.equal(await next, true);
  host.paired = true;
  callbacks.onPaired();
  assert.deepEqual(changes.at(-1), {});
  assert.equal(await callbacks.confirm('999999', new AbortController().signal), false);
});

test('phone disconnect, session revocation and closing Settings invalidate pending approvals', async (t) => {
  const { panel, callbacks, lifetime } = await fixture(t);
  const view = panel.view();
  const request = new AbortController();
  const abandoned = callbacks.confirm('000001', request.signal);
  request.abort();
  assert.equal(await abandoned, false);
  assert.deepEqual(panel.view(), view);
  const expired = callbacks.confirm('000002', lifetime.signal);
  const key = panel.view().challenge;
  lifetime.abort();
  panel.answer(key, true);
  assert.equal(await expired, false);
  assert.deepEqual(panel.view(), {});
  const other = await fixture(t);
  const waiting = other.callbacks.confirm('000003', new AbortController().signal);
  other.panel.close();
  assert.equal(await waiting, false);
  assert.deepEqual(other.panel.view(), {});
});

test('phone receives only allowlisted failure codes and duplicate checks never rerun a turn', async () => {
  for (const reason of ['busy', 'unavailable', 'sensitive details']) {
    let runs = 0;
    const jobs = mobileJobs({
      lifetime: new AbortController().signal,
      execute() {
        runs++;
        throw Object.assign(Error('private'), { reason });
      },
    });
    jobs.submit('id', 'test');
    await setImmediate();
    const receipt = jobs.read('id');
    assert.deepEqual(receipt, {
      id: 'id',
      status: 'failed',
      reason: reason === 'sensitive details' ? 'failed' : reason,
    });
    assert.deepEqual(jobs.submit('id', 'test'), receipt);
    assert.equal(runs, 1);
  }
});

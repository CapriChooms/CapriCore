// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mobileActions, MobileActionDeclined } from '../apps/desktop/main/mobile/actions.mjs';
import defaults from '../config/discord-presence.json' with { type: 'json' };
import {
  DiscordPresence,
  discordFrame,
  discordSettings,
} from '../apps/desktop/discord-presence.mjs';

function fixture(initial = {}) {
  let value = { enabled: true, applicationId: '123456789012345678', assetKey: 'capri', ...initial };
  const sockets = [],
    paths = [];
  const preferences = {
    snapshot: () => ({ ...value }),
    set: (next) => {
      value = discordSettings(next);
    },
  };
  const presence = new DiscordPresence({
    preferences,
    platform: 'win32',
    connect: ({ path }) => {
      paths.push(path);
      const socket = new EventEmitter();
      socket.writes = [];
      socket.write = (frame) => socket.writes.push(Buffer.from(frame));
      socket.setTimeout = () => {};
      socket.destroy = () => {
        socket.destroyed = true;
      };
      socket.end = () => {
        socket.destroyed = true;
        socket.emit('close');
      };
      sockets.push(socket);
      return socket;
    },
  });
  return { presence, sockets, paths };
}
const body = (frame) => JSON.parse(frame.subarray(8).toString('utf8'));

test('phone activity expires without a heartbeat and cannot outlive one 15-minute approval', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { presence, sockets } = fixture();
  let now = 0;
  presence.now = () => now;
  assert.throws(() => presence.showPhone());
  presence.start();
  sockets[0].emit('data', discordFrame(1, { evt: 'READY' }));
  const before = presence.snapshot();
  const read = () => body(sockets[0].writes.at(-1)).args.activity;
  const initial = read();
  const first = presence.showPhone();
  assert.deepEqual(read(), { ...initial, details: 'Hanging out with Capri on mobile' });
  assert.throws(() => presence.showPhone());
  t.mock.timers.tick(44_000);
  first.keep();
  t.mock.timers.tick(44_000);
  assert.equal(first.active(), true);
  t.mock.timers.tick(1_000);
  assert.deepEqual(read(), initial);
  assert.equal(first.active(), false);
  const second = presence.showPhone();
  first.stop();
  assert.equal(second.active(), true);
  now += 900_000;
  second.keep();
  assert.equal(second.active(), false);
  assert.deepEqual(read(), initial);
  assert.deepEqual(presence.snapshot(), before);
  const last = presence.showPhone();
  presence.close();
  assert.equal(last.active(), false);
  assert.equal(read(), null);
});

test('Discord phone action needs a live approved session, accepts no text and can only clear its own status', async () => {
  const { presence, sockets } = fixture();
  let enabled = false,
    response = 0,
    approved = 0;
  const create = () =>
    mobileActions({
      current: () => true,
      enabled: (id) => enabled && id === 'capri.discord-presence',
      presence: { available: () => presence.canShowPhone(), start: () => presence.showPhone() },
      dialog: {
        async showMessageBox(opts) {
          assert.match(opts.message, /15 minutes/);
          assert.equal(opts.defaultId, 0);
          approved++;
          return { response };
        },
      },
    });
  const actions = create();
  const request = { id: 'phone', signal: new AbortController().signal, action: 'discordShow' };
  assert.deepEqual(actions.available(), []);
  presence.start();
  sockets[0].emit('data', discordFrame(1, { evt: 'READY' }));
  await assert.rejects(actions.run(request));
  enabled = true;
  assert.deepEqual(actions.available(), ['discordShow']);
  await assert.rejects(actions.run({ ...request, title: 'secret' }));
  await assert.rejects(actions.run({ ...request, seconds: 123 }));
  assert.equal(approved, 0);
  await assert.rejects(actions.run(request), MobileActionDeclined);
  assert.equal(presence.canShowPhone(), true);
  response = 1;
  await actions.run(request);
  assert.deepEqual(actions.available(), ['discordHide']);
  const hide = { ...request, action: 'discordHide' };
  await assert.rejects(create().run(hide));
  actions.keepPresence();
  await actions.run(hide);
  assert.equal(approved, 2);
  assert.equal(presence.canShowPhone(), true);
  await actions.run(request);
  enabled = false;
  actions.keepPresence();
  assert.equal(presence.canShowPhone(), true);
  presence.close();
});

test('Discord activity is opt-in and an application ID is required before any IPC connection', () => {
  const f = fixture({ enabled: false });
  f.presence.start();
  assert.equal(f.presence.phase, 'off');
  assert.equal(f.paths.length, 0);
  f.presence.configure({ enabled: true, applicationId: '', assetKey: '' });
  assert.equal(f.presence.phase, 'setup-required');
  assert.equal(f.paths.length, 0);
  for (const value of ['token', '123', 'https://discord.com', '../private'])
    assert.throws(() => discordSettings({ enabled: true, applicationId: value, assetKey: '' }));
  f.presence.close();
});

test('the default setup publishes activity with only a public application ID', () => {
  const { presence, sockets } = fixture(defaults);
  presence.configure({ ...defaults, enabled: true, applicationId: '123456789012345678' });
  const socket = sockets[0];
  socket.emit('connect');
  socket.emit('data', discordFrame(1, { cmd: 'DISPATCH', evt: 'READY' }));
  const activity = body(socket.writes[1]).args.activity;
  assert.equal(activity.details, 'Hanging out with Capri');
  assert.equal(Object.hasOwn(activity, 'assets'), false);
  presence.close();
});

test('local RPC buffers fragmented frames, answers ping, publishes generic activity and clears on exit', () => {
  const f = fixture();
  f.presence.start();
  const socket = f.sockets[0];
  assert.equal(f.paths[0], '\\\\?\\pipe\\discord-ipc-0');
  socket.emit('connect');
  assert.deepEqual(body(socket.writes[0]), { v: 1, client_id: '123456789012345678' });
  const ready = discordFrame(1, { cmd: 'DISPATCH', evt: 'READY' });
  socket.emit('data', ready.subarray(0, 3));
  assert.equal(f.presence.phase, 'connecting');
  socket.emit('data', ready.subarray(3));
  assert.equal(f.presence.phase, 'connected');
  const activity = body(socket.writes[1]);
  assert.equal(activity.cmd, 'SET_ACTIVITY');
  assert.equal(activity.args.activity.details, 'Hanging out with Capri');
  assert.equal(activity.args.activity.buttons.length, 2);
  assert.deepEqual(Object.keys(activity.args.activity).sort(), [
    'assets',
    'buttons',
    'details',
    'instance',
    'timestamps',
  ]);
  socket.emit('data', discordFrame(3, { heartbeat: 42 }));
  assert.equal(socket.writes.at(-1).readUInt32LE(0), 4);
  assert.deepEqual(body(socket.writes.at(-1)), { heartbeat: 42 });
  f.presence.close();
  assert.equal(body(socket.writes.at(-1)).args.activity, null);
  assert.equal(f.presence.retry, null);
});

test('unavailable Discord tries bounded local pipe names and shutdown cancels reconnect', () => {
  const f = fixture();
  f.presence.start();
  for (let index = 0; index < 10; index++) f.sockets[index].emit('error', new Error('absent'));
  assert.equal(f.paths.length, 10);
  assert.equal(f.presence.phase, 'waiting');
  assert.ok(f.presence.retry);
  f.presence.close();
  assert.equal(f.presence.retry, null);
});

test('oversized or malformed RPC input cannot enter activity, logs or configuration', () => {
  const f = fixture();
  f.presence.start();
  f.sockets[0].emit('data', Buffer.alloc(65545));
  assert.equal(f.sockets[0].destroyed, true);
  assert.equal(f.paths.length, 2);
  const malformed = Buffer.alloc(8);
  malformed.writeUInt32LE(100000, 4);
  f.sockets[1].emit('data', malformed);
  assert.equal(f.sockets[1].destroyed, true);
  assert.equal(f.presence.snapshot().applicationId, '123456789012345678');
  f.presence.close();
});

test('lightweight renewals bind only to one approved phone activity and cannot create it', async () => {
  const { presence, sockets } = fixture();
  let time = 0;
  let active = true;
  const actions = mobileActions({
    current: () => active,
    enabled: (id) => id === 'capri.discord-presence',
    now: () => time,
    presence: { available: () => presence.canShowPhone(), start: () => presence.showPhone() },
    dialog: {
      async showMessageBox() {
        return { response: 1 };
      },
    },
  });
  const start = (id) =>
    actions.run({ id, signal: new AbortController().signal, action: 'discordShow' });
  presence.start();
  try {
    sockets[0].emit('data', discordFrame(1, { evt: 'READY' }));
    assert.equal(actions.presenceLease('a', true).remaining, 0);
    await start('a');
    time = 10000;
    assert.equal(actions.presenceLease('a', true).remaining, 890000);
    assert.equal(actions.presenceLease('b', false).remaining, 0);
    assert.equal(actions.presenceLease('a', true).remaining, 890000);
    assert.equal(actions.presenceLease('a', false).remaining, 0);
    assert.equal(actions.presenceLease('a', true).remaining, 0);
    await start('b');
    actions.presenceLease('a', false);
    assert.equal(actions.presenceLease('b', true).remaining, 900000);
    time += 900001;
    assert.equal(actions.presenceLease('b', true).remaining, 0);
    await start('c');
    active = false;
    assert.equal(actions.presenceLease('c', true).remaining, 0);
    assert.equal(presence.canShowPhone(), true);
  } finally {
    presence.close();
  }
});

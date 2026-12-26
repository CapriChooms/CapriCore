// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DesktopTeleportMenu,
  TELEPORT_HELPER,
  prepareDesktopTeleport,
} from '../apps/desktop/main/desktop-teleport-menu.mjs';

const root = path.resolve('.');
const helper = path.join(root, '.runtime/desktop-teleport', TELEPORT_HELPER);
const built = existsSync(helper);
const windows = {
  skip:
    process.platform !== 'win32'
      ? 'Windows only'
      : built
        ? false
        : 'the Rust helper is not built: run npm run build:desktop-teleport first',
  timeout: 20000,
};

const scratch = () => mkdtempSync(path.join(tmpdir(), 'capri-teleport-'));

test('the menu uses a runtime helper only after its protocol is confirmed', async () => {
  const fake = scratch();
  try {
    const folder = path.join(fake, '.runtime/desktop-teleport');
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, TELEPORT_HELPER), 'not run in this test');
    const candidate = path.join(folder, TELEPORT_HELPER);
    const probe = (file) => file === candidate;
    assert.equal(await prepareDesktopTeleport(fake, { probe }), candidate);
  } finally {
    rmSync(fake, { recursive: true, force: true });
  }
});

test(
  'an incompatible Rust build falls back to the versioned Windows helper without global input hooks',
  { skip: process.platform !== 'win32' },
  async () => {
    const empty = scratch();
    try {
      const directory = path.join(empty, 'packages/installer/windows');
      mkdirSync(directory, { recursive: true });
      copyFileSync(
        path.join(root, 'packages/installer/windows/desktop-teleport.cs'),
        path.join(directory, 'desktop-teleport.cs'),
      );
      const folder = path.join(empty, '.runtime/desktop-teleport');
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, TELEPORT_HELPER), 'incompatible');
      const fallback = await prepareDesktopTeleport(empty, { probe: () => false });
      const binary = readFileSync(fallback).toString('latin1');
      assert.ok(binary.includes('GetAsyncKeyState'));
      assert.ok(!binary.includes('SetWindowsHookEx'));
      assert.equal(
        execFileSync(fallback, ['--protocol-version'], { encoding: 'utf8' }).trim(),
        'capri-teleport/1',
      );
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  },
);

test('the built helper is the one the menu uses', windows, async () => {
  assert.equal(await prepareDesktopTeleport(root), helper);
});

test('the built helper installs no input hook', windows, () => {
  const text = readFileSync(helper).toString('latin1');
  assert.ok(!text.includes('SetWindowsHookEx'));
  assert.ok(text.includes('GetAsyncKeyState'));
});

const waitFor = async (check, ms = 4000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const value = check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('timed out');
};

test(
  'Capri registers the menu entry only once the Rust helper is ready, and stops it on hide',
  windows,
  async (t) => {
    const registry = [];
    const menu = new DesktopTeleportMenu(root, () => {}, {
      run: (args) => {
        registry.push(args);
        return { status: 0, stdout: '' };
      },
    });
    t.after(() => menu.hide());
    await menu.show('Teleport Capri here');
    await waitFor(() => menu.session?.ready);
    const command = registry.find((args) => args[1].endsWith('\\command'));
    assert.ok(command, 'command key written');
    assert.match(command.at(-2), new RegExp('capri-teleport\\.exe" --teleport [0-9a-f]{32}$'));
    assert.equal(menu.session.registeredLabel, 'Teleport Capri here');

    const child = menu.session.process;
    menu.hide();
    await waitFor(() => child.exitCode !== null, 3000);
    assert.equal(child.exitCode, 0, 'helper exits when Capri closes its input');
  },
);

test(
  "a followed window that does not exist is reported closed through Capri's parser",
  windows,
  async (t) => {
    const menu = new DesktopTeleportMenu(root, () => {}, {
      run: () => ({ status: 0, stdout: '' }),
    });
    t.after(() => menu.hide());
    await menu.show('Teleport Capri here');
    await waitFor(() => menu.session?.ready);
    const states = [];
    menu.watchWindow(
      { windowId: '999999', processId: '4', startedAtTicks: '638000000000000000' },
      (value) => states.push(value),
    );
    await waitFor(() => states.length);
    assert.deepEqual(states, [{ state: 'closed' }]);
    const child = menu.session.process;
    menu.hide();
    await waitFor(() => child.exitCode !== null, 3000);
  },
);

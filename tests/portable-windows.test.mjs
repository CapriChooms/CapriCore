// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  linuxApplicationDirs,
  macApplicationDirs,
  portableRequest,
  portableWindows,
} from '../apps/desktop/realtime/portable-windows.mjs';
import { RealtimeComputer } from '../apps/desktop/realtime/session.mjs';
import { RealtimePanel } from '../apps/desktop/renderer/realtime-panel.mjs';
import { computerSkill } from '../packages/skills/src/computer.mjs';

test('portable voice targets require an unambiguous app, never a command line', async () => {
  for (const goal of [
    'Close tab',
    'Open /tmp/foo',
    'Open foo; echo bar',
    'Закрой все окна',
    'Maximize it',
  ])
    assert.equal(portableRequest(goal), null);
  assert.deepEqual(portableRequest('Open Firefox.'), { name: 'Firefox', operation: 'launch' });
  assert.deepEqual(portableRequest('Разверни Стим.'), { name: 'Steam', operation: 'maximize' });
  assert.equal(
    portableRequest('Разверни его', { identity: '123', until: Date.now() + 10000 }).identity,
    '123',
  );
  const result = await portableWindows(
    portableRequest('Close Firefox'),
    {
      signal: new AbortController().signal,
      valid: () => false,
    },
    { platform: 'linux', run: assert.fail },
  );
  assert.equal(result.outcome, 'unsupported');
});

test('portable targets preserve the scope of the whole desktop command', () => {
  for (const goal of [
    'Close Settings',
    'Закрой настройки',
    'Close the sidebar',
    'Open a new tab',
    'Open the first tab',
    'Open the message from Sam',
    'Open the link',
    'Open the button Save',
    'Open the checkbox Example',
    'Open Firefox on this page',
    'Open Firefox if ready',
    'Открой Firefox и запусти Steam',
    'Open example.com',
    'Open Gmail',
  ])
    assert.equal(portableRequest(goal), null, goal);
  assert.deepEqual(portableRequest('Close the Settings window'), {
    operation: 'close',
    name: 'Settings',
  });
  assert.deepEqual(portableRequest('Open Firefox please'), {
    operation: 'launch',
    name: 'Firefox',
  });
  assert.deepEqual(portableRequest('Открой мне Стим'), { operation: 'launch', name: 'Steam' });
  assert.deepEqual(portableRequest('Please open the app Sample Notes'), {
    operation: 'launch',
    name: 'Sample Notes',
  });
});

async function fixture(t, portable, maxSteps = 80) {
  let voice;
  const control = {
    beginRealtime: async (realtime) => {
      control.session = { realtime, controller: new AbortController(), maxSteps, steps: 0 };
    },
    requireSession: () => control.session,
    stop: async () => {
      control.session = null;
    },
  };
  const inference = t.mock.fn();
  const rt = new RealtimeComputer({
    control,
    portable,
    allowed: () => true,
    fullAccess: () => true,
    bindDesktopVoice: async (callbacks) => {
      voice = callbacks;
      return () => {};
    },
    model: () => ({ key: 'stub', name: 'Stub', remote: true, vision: true }),
    interpret: inference,
    advise: inference,
  });
  t.after(() => rt.stop());
  const state = await rt.invoke({ op: 'desktop' });
  assert.equal(state.ready, true);
  assert.equal(state.useModel, false);
  assert.equal(state.model, null);
  return { rt, state, inference, say: (text) => voice.onText(text) };
}

test('unsupported portable voice turns never spend the action budget or reach a backend', async (t) => {
  const port = t.mock.fn(async () => 'unsupported');
  const { say, inference } = await fixture(t, port, 2);
  for (const goal of ['Next tab', 'What is on my screen?', 'Close Settings', 'Open a new tab']) {
    const state = await say(goal);
    assert.equal(state.active, true);
    assert.equal(state.result.reason, 'unsupported');
    assert.equal(state.result.steps, 0);
    assert.equal(state.steps, 0);
  }
  assert.equal(port.mock.callCount(), 0);
  assert.equal(inference.mock.callCount(), 0);
});

test('portable settings accept session controls and reject text at the IPC boundary', async (t) => {
  const port = t.mock.fn();
  const { rt, state, say } = await fixture(t, port);
  const { sessionId } = state;
  const api = computerSkill.manifest.commands.realtime;
  assert.deepEqual(api.sources, ['settings']);
  for (const op of ['pause', 'resume']) {
    assert.ok(api.input({ op, sessionId }));
    assert.ok(!api.input({ op }));
    assert.ok(!api.input({ op, sessionId, text: 'Open Firefox' }));
    assert.ok(!api.input({ op, sessionId, voice: true }));
  }
  assert.deepEqual(state.operations.toSorted(), ['desktop', 'pause', 'resume', 'status', 'stop']);
  for (const op of ['command', 'start', 'windows', 'confirm', 'cancel']) {
    const denied = await rt.invoke({ op, sessionId, text: 'pause' });
    assert.equal(denied.error, 'unavailable');
    assert.equal(denied.paused, false);
  }
  assert.equal((await rt.invoke({ op: 'pause', sessionId: 'stale' })).paused, false);
  assert.equal((await rt.invoke({ op: 'pause', sessionId })).paused, true);
  assert.equal((await say('Open Firefox')).paused, true);
  assert.equal((await rt.invoke({ op: 'resume', sessionId })).paused, false);
  assert.equal(port.mock.callCount(), 0);
});

test('portable panel buttons issue typed session operations without enabling text input', async (t) => {
  const { rt, state } = await fixture(t, t.mock.fn());
  const nodes = new Map();
  const card = {
    setAttribute() {},
    querySelectorAll: () => [],
    querySelector: (key) => {
      if (!nodes.has(key)) nodes.set(key, { value: '' });
      return nodes.get(key);
    },
  };
  const before = globalThis.document;
  globalThis.document = { createElement: () => card };
  t.after(() => {
    if (before === undefined) delete globalThis.document;
    else globalThis.document = before;
  });
  const calls = [];
  const panel = new RealtimePanel({
    container: { append() {} },
    api: {
      realtimeComputer: async (input) => {
        calls.push(input);
        assert.ok(state.operations.includes(input.op));
        assert.ok(computerSkill.manifest.commands.realtime.input(input));
        return rt.invoke(input);
      },
    },
    ui: { language: 'en', text: (text) => text },
    onError: assert.fail,
  });
  panel.update(state);
  assert.equal(card.querySelector('[data-part=text]').hidden, true);
  assert.equal(panel.get('examples-list').hidden, true);
  assert.equal(panel.get('command').disabled, true);
  assert.equal(panel.get('run').disabled, true);
  panel.get('command').value = 'Open Firefox';
  panel.submit();
  assert.deepEqual(calls, []);
  await panel.get('pause').onclick();
  assert.equal(panel.state.paused, true);
  await panel.get('pause').onclick();
  assert.equal(panel.state.paused, false);
  await panel.get('stop').onclick();
  assert.equal(panel.state.active, false);
  assert.deepEqual(
    calls,
    ['pause', 'resume', 'stop'].map((op) => ({ op, sessionId: state.sessionId })),
  );
});

// Supply the entire host explicitly. These tests never enumerate local apps,
// run a system command or require a graphical desktop.
const portFor = (host) => (request, options) => portableWindows(request, options, host);
const x11Row = '0x00110002  0  38  firefox.Firefox host title';

test('macOS bundle selection keeps punctuation that distinguishes application names', async (t) => {
  const writes = [];
  let apps = ['ProjectHub.app'];
  const host = {
    platform: 'darwin',
    wait: async () => {},
    readdir: async (dir) => (dir === '/Applications/' ? apps : []),
    run: async (file, args) => {
      writes.push([file, ...args.slice(-3)]);
      return { stdout: file.endsWith('/osascript') ? '41\n' : '' };
    },
  };
  const { say } = await fixture(t, portFor(host));
  assert.equal((await say('Open Project-Hub')).steps, 0);
  assert.deepEqual(writes, []);
  apps = ['ProjectHub.app', 'Project-Hub.app'];
  assert.equal((await say('Open Project-Hub')).result.verified, true);
  assert.deepEqual(writes[0], ['/usr/bin/open', '/Applications/Project-Hub.app']);
  assert.equal((await say('Open Project Hub')).result.verified, true);
  assert.deepEqual(writes[2], ['/usr/bin/open', '/Applications/ProjectHub.app']);
});

test('X11 does not close or launch a different app after punctuation loss', async (t) => {
  const writes = [];
  let row = '0x00110002  0  38  projecthub.ProjectHub host title';
  const host = {
    platform: 'linux',
    sessionType: 'x11',
    wait: async () => {},
    readdir: async () => ['projecthub.desktop'],
    readFile: async () => '[Desktop Entry]\nType=Application\nName=ProjectHub\n',
    run: async (file, args) => {
      if (args[0] === '-lpx') return { stdout: row };
      if (args[0] === '-ic') row = '';
      writes.push([file, ...args]);
      return { stdout: '' };
    },
  };
  const { say } = await fixture(t, portFor(host));
  assert.equal((await say('Close Project-Hub')).steps, 0);
  row = '';
  assert.equal((await say('Open Project-Hub')).steps, 0);
  assert.deepEqual(writes, []);
});

test('X11 accepts a technical window class only from a unique matching desktop entry', async (t) => {
  const writes = [];
  let row = '0x00110002  0  38  project-hub-ui.Project-hub-ui host title';
  const entries = {
    'one.desktop':
      '[Desktop Entry]\nType=Application\nName=Project Hub\nStartupWMClass=project-hub-ui\n',
    'two.desktop': '[Desktop Entry]\nType=Application\nName=Other\nStartupWMClass=project-hub-ui\n',
  };
  const host = {
    platform: 'linux',
    sessionType: 'x11',
    wait: async () => {},
    readdir: async () => Object.keys(entries),
    readFile: async (path) => entries[path.split('/').at(-1)],
    run: async (file, args) => {
      if (args[0] === '-lpx') return { stdout: row };
      if (args[0] === '-ic') row = '';
      writes.push([file, ...args]);
      return { stdout: '' };
    },
  };
  const { say } = await fixture(t, portFor(host));
  assert.equal((await say('Close Project Hub')).steps, 0);
  assert.deepEqual(writes, []);
  delete entries['two.desktop'];
  assert.equal((await say('Close Project Hub')).result.verified, true);
  assert.deepEqual(writes, [['/usr/bin/wmctrl', '-ic', '0x00110002']]);
});

test('X11 spends one step across launch, focus and verification and binds the verified window', async (t) => {
  const writes = [];
  let row = '';
  const host = {
    platform: 'linux',
    sessionType: 'x11',
    wait: async () => {},
    readdir: async () => ['firefox.desktop'],
    readFile: async () => '[Desktop Entry]\nType=Application\nName=Firefox\n',
    run: async (file, args) => {
      if (args[0] === '-lpx') return { stdout: row };
      if (args[0] === '-root')
        return { stdout: '_NET_ACTIVE_WINDOW(WINDOW): window id # 0x110002' };
      if (args[0] === '-id')
        return {
          stdout:
            '_NET_WM_STATE(ATOM) = _NET_WM_STATE_MAXIMIZED_VERT, _NET_WM_STATE_MAXIMIZED_HORZ',
        };
      if (file === '/usr/bin/gtk-launch') row = x11Row;
      writes.push(args);
      return { stdout: '' };
    },
  };
  const { say, inference } = await fixture(t, portFor(host), 2);
  const launched = await say('Open Firefox please');
  assert.equal(launched.result.verified, true);
  assert.equal(launched.steps, 1);
  assert.deepEqual(writes, [
    ['firefox.desktop'],
    ['-ia', '0x00110002'],
    ['-ir', '0x00110002', '-b', 'add,maximized_vert,maximized_horz'],
  ]);
  row = row.replace('38', '39');
  const changed = await say('Maximize it');
  assert.equal(changed.result.verified, false);
  assert.equal(changed.result.steps, 0);
  assert.equal(changed.steps, 1);
  assert.equal(writes.length, 3);
  const retry = await say('Maximize Firefox');
  assert.equal(retry.steps, 2);
  assert.equal(retry.result.verified, true);
  assert.equal((await say('Close Firefox')).active, false);
  assert.equal(writes.length, 5);
  assert.equal(inference.mock.callCount(), 0);
});

test('macOS resolves a unique bundle before dispatch and preserves the verified process ID', async (t) => {
  let ambiguous = true;
  const calls = [];
  const host = {
    platform: 'darwin',
    wait: async () => {},
    readdir: async (dir) => (ambiguous || dir === '/Applications/' ? ['Sample Notes.app'] : []),
    run: async (file, args) => {
      calls.push([file, ...args.slice(-3)]);
      return { stdout: file.endsWith('/osascript') ? '47\n' : '' };
    },
  };
  const { say } = await fixture(t, portFor(host));
  assert.equal((await say('Open Sample Notes')).steps, 0);
  assert.equal((await say('Close Settings')).steps, 0);
  assert.deepEqual(calls, []);
  ambiguous = false;
  assert.equal((await say('Open Sample Notes')).steps, 1);
  assert.equal((await say('Maximize it')).steps, 2);
  assert.deepEqual(calls, [
    ['/usr/bin/open', '/Applications/Sample Notes.app'],
    ['/usr/bin/osascript', 'Sample Notes', 'launch', ''],
    ['/usr/bin/osascript', 'Sample Notes', 'maximize', '47'],
  ]);
});

test('unavailable hosts cost zero while an unverified write costs one and is never replayed', async (t) => {
  const run = t.mock.fn(async () => {
    throw Error('unavailable');
  });
  const host = { platform: 'linux', sessionType: 'wayland', run };
  const { say } = await fixture(t, portFor(host));
  assert.equal((await say('Maximize Firefox')).steps, 0);
  assert.equal(run.mock.callCount(), 0);
  host.sessionType = 'x11';
  assert.equal((await say('Maximize Firefox')).steps, 0);
  assert.equal(run.mock.callCount(), 1);
  const sent = [];
  host.run = async (file, args) => {
    if (args[0] === '-lpx') return { stdout: x11Row };
    sent.push(args);
    throw Error('result unavailable after dispatch');
  };
  const changed = await say('Maximize Firefox');
  assert.equal(changed.result.reason, 'uncertain');
  assert.equal(changed.result.steps, 1);
  assert.equal(changed.steps, 1);
  assert.deepEqual(sent, [['-ia', '0x00110002']]);
});

test('pausing revokes a pending native read before it can dispatch a window action', async (t) => {
  const started = Promise.withResolvers();
  const response = Promise.withResolvers();
  const run = t.mock.fn(async (file, args, { signal }) => {
    started.resolve(signal);
    return response.promise;
  });
  const { rt, state, say } = await fixture(
    t,
    portFor({ platform: 'linux', sessionType: 'x11', run }),
  );
  const pending = say('Close Firefox');
  const signal = await started.promise;
  const paused = await rt.invoke({ op: 'pause', sessionId: state.sessionId });
  response.resolve({ stdout: x11Row });
  await pending;
  assert.equal(signal.aborted, true);
  assert.equal(paused.paused, true);
  assert.equal(rt.snapshot().paused, true);
  assert.equal(rt.snapshot().steps, 0);
  assert.equal(run.mock.callCount(), 1);
});

test('X11 refuses to resize after focus is lost or an XID is reused', async () => {
  for (const reused of [false, true]) {
    const writes = [];
    const host = {
      platform: 'linux',
      sessionType: 'x11',
      wait: async () => {},
      run: async (_, args) => {
        if (args[0] === '-lpx')
          return { stdout: writes.length && reused ? x11Row.replace('38', '39') : x11Row };
        if (args[0] === '-root') return { stdout: reused ? '0x110002' : '0x110003' };
        writes.push(args[0]);
        return { stdout: '' };
      },
    };
    const result = await portableWindows(
      portableRequest('Maximize Firefox'),
      {
        signal: new AbortController().signal,
        valid: () => true,
        onAction() {},
      },
      host,
    );
    assert.deepEqual(writes, ['-ia']);
    assert.equal(result.outcome, 'uncertain');
  }
});

test('macOS retries discovery only and stops on an uncertain input', async () => {
  const returns = ['pending', '', '42'];
  const host = {
    platform: 'darwin',
    wait: async () => {},
    readdir: async (folder) => (folder === '/Applications/' ? ['Firefox.app'] : []),
    run: async (file) => ({ stdout: file === '/usr/bin/open' ? '' : returns.shift() }),
  };
  const result = await portableWindows(
    portableRequest('Open Firefox'),
    {
      signal: new AbortController().signal,
      valid: () => true,
      onAction() {},
    },
    host,
  );
  assert.equal(result.outcome, 'uncertain');
  assert.deepEqual(returns, ['42']);
});

test('Linux app lookup follows the XDG search path in precedence order', () => {
  assert.deepEqual(
    linuxApplicationDirs({
      env: { XDG_DATA_DIRS: '/var/lib/flatpak/exports/share:/usr/share/:/var/lib/snapd/desktop' },
      home: '/home/user',
    }),
    [
      '/home/user/.local/share/applications/',
      '/var/lib/flatpak/exports/share/applications/',
      '/usr/share/applications/',
      '/var/lib/snapd/desktop/applications/',
    ],
  );
  // Unset variables fall back to the XDG defaults; relative entries are ignored.
  assert.deepEqual(linuxApplicationDirs({ env: {}, home: '/home/user' }), [
    '/home/user/.local/share/applications/',
    '/usr/local/share/applications/',
    '/usr/share/applications/',
  ]);
  assert.deepEqual(
    linuxApplicationDirs({ env: { XDG_DATA_HOME: '/data', XDG_DATA_DIRS: 'relative:/usr/share' } }),
    ['/data/applications/', '/usr/share/applications/'],
  );
  assert.deepEqual(linuxApplicationDirs(), [
    '/usr/local/share/applications/',
    '/usr/share/applications/',
  ]);
});

test('X11 launches a snap app whose desktop entry lives outside /usr/share', async (t) => {
  const writes = [];
  let row = '';
  const snap = '/var/lib/snapd/desktop/applications/';
  const host = {
    platform: 'linux',
    sessionType: 'x11',
    env: { XDG_DATA_DIRS: '/usr/share:/var/lib/snapd/desktop' },
    home: '/home/user',
    wait: async () => {},
    readdir: async (dir) => {
      if (dir === snap) return ['firefox_firefox.desktop'];
      if (dir === '/usr/share/applications/') return ['org.kde.dolphin.desktop'];
      throw Object.assign(new Error('missing'), { code: 'ENOENT' });
    },
    readFile: async (file) =>
      file === snap + 'firefox_firefox.desktop'
        ? '[Desktop Entry]\nType=Application\nName=Firefox Web Browser\nStartupWMClass=firefox\n'
        : '[Desktop Entry]\nType=Application\nName=Dolphin\n',
    run: async (file, args) => {
      if (args[0] === '-lpx') return { stdout: row };
      if (args[0] === '-root')
        return { stdout: '_NET_ACTIVE_WINDOW(WINDOW): window id # 0x110002' };
      if (args[0] === '-id')
        return {
          stdout:
            '_NET_WM_STATE(ATOM) = _NET_WM_STATE_MAXIMIZED_VERT, _NET_WM_STATE_MAXIMIZED_HORZ',
        };
      if (file === '/usr/bin/gtk-launch') row = x11Row;
      writes.push([file, ...args]);
      return { stdout: '' };
    },
  };
  const { say } = await fixture(t, portFor(host));
  assert.equal((await say('Open Firefox Web Browser')).result.verified, true);
  assert.deepEqual(writes[0], ['/usr/bin/gtk-launch', 'firefox_firefox.desktop']);
});

test('an earlier XDG folder overrides or hides the same desktop ID in a later one', async (t) => {
  const writes = [];
  let hidden = true;
  const host = {
    platform: 'linux',
    sessionType: 'x11',
    env: { XDG_DATA_DIRS: '/usr/share' },
    home: '/home/user',
    wait: async () => {},
    readdir: async () => ['notes.desktop'],
    readFile: async (file) =>
      file.startsWith('/home/user/')
        ? `[Desktop Entry]\nType=Application\nName=Notes\n${hidden ? 'Hidden=true\n' : ''}`
        : '[Desktop Entry]\nType=Application\nName=Notes\n',
    run: async (file, args) => {
      if (args[0] === '-lpx') return { stdout: '' };
      writes.push([file, ...args]);
      return { stdout: '' };
    },
  };
  const { say } = await fixture(t, portFor(host));
  // The user's Hidden=true copy masks the system entry, so nothing launches.
  assert.equal((await say('Open Notes')).steps, 0);
  assert.deepEqual(writes, []);
  // A visible user copy is one app, not an ambiguous pair.
  hidden = false;
  await say('Open Notes');
  assert.deepEqual(writes[0], ['/usr/bin/gtk-launch', 'notes.desktop']);
});

test('macOS launches apps installed in ~/Applications', async (t) => {
  assert.deepEqual(macApplicationDirs({ home: '/Users/user/' }), [
    '/Applications/',
    '/Users/user/Applications/',
    '/System/Applications/',
    '/System/Applications/Utilities/',
  ]);
  assert.deepEqual(macApplicationDirs({ home: 'relative' }), [
    '/Applications/',
    '/System/Applications/',
    '/System/Applications/Utilities/',
  ]);
  const writes = [];
  const host = {
    platform: 'darwin',
    home: '/Users/user',
    wait: async () => {},
    readdir: async (dir) => (dir === '/Users/user/Applications/' ? ['Sample Notes.app'] : []),
    run: async (file, args) => {
      writes.push([file, ...args.slice(-3)]);
      return { stdout: file.endsWith('/osascript') ? '52\n' : '' };
    },
  };
  const { say } = await fixture(t, portFor(host));
  assert.equal((await say('Open Sample Notes')).result.verified, true);
  assert.deepEqual(writes[0], ['/usr/bin/open', '/Users/user/Applications/Sample Notes.app']);
});

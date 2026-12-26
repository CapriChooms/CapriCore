// SPDX-License-Identifier: GPL-3.0-only
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { windowRequest } from './window-command.mjs';
import { commandBody } from './commands.mjs';
import {
  applicationNameKey,
  desktopTarget,
  namedDestination,
  spokenRequest,
  uncertainSite,
} from './desktop.mjs';
import { desktopCommand, guardedRequest, needsWholeTask } from './routing.mjs';

// The same allowlist drives the Settings controls and their IPC boundary.
// Only the native microphone can supply a desktop command on these hosts.
export const portableOperations = Object.freeze(['status', 'desktop', 'pause', 'resume', 'stop']);
const nativeHost = {
  platform: process.platform,
  sessionType: process.env.XDG_SESSION_TYPE,
  env: process.env,
  home: homedir(),
  run: promisify(execFile),
  readdir,
  readFile,
  wait,
};
const only = (rows) => (rows.length === 1 ? rows[0] : null);
export function portableRequest(goal, last, command = desktopCommand(goal), now = Date.now()) {
  const text = commandBody(spokenRequest(goal));
  if (guardedRequest(text) || needsWholeTask(text) || uncertainSite(text, command)) return null;
  // "Open" can denote an app or a UI control. Never reinterpret an already
  // scoped action, a tab, a panel or a web destination as a process name.
  if (command && (command.kind !== 'invoke' || command.role || command.review || command.semantic))
    return null;
  const win = command ? null : windowRequest(text);
  if (win?.panel) return null;
  // The portable inventory cannot attest foreground ownership for a
  // destructive pronoun. Keep requiring a name for these operations.
  if (win?.previous && ['close', 'minimize'].includes(win.operation)) return null;
  if (win?.previous)
    return last?.until > now && last.identity ? { ...last, operation: win.operation } : null;
  const target = win ? null : desktopTarget(text);
  if (!win && !target?.launch) return null;
  // The control parser also removes in-window qualifiers. Its label must
  // still be the entire operand or a name parsed by the app-launch grammar.
  if (
    command &&
    ![target.operand, target.name, target.label].some(
      (part) => part.normalize('NFKC') === command.label,
    )
  )
    return null;
  const name = win ? win.name : target.label;
  if (!name || !/^[\p{L}\d][\p{L}\d .+-]{0,69}$/u.test(name)) return null;
  const operation = win?.operation ?? 'launch';
  if (!['launch', 'maximize', 'close', 'restore'].includes(operation)) return null;
  const destination = namedDestination(name);
  if (!win && destination && !destination.queries) return null;
  return { operation, name: destination?.queries?.[0] ?? name };
}

/**
 * Desktop entry folders in XDG precedence order, the search path gtk-launch
 * uses. Snap and Flatpak apps (Firefox on Ubuntu) are found only through
 * XDG_DATA_DIRS, and per-user apps only through XDG_DATA_HOME.
 */
export function linuxApplicationDirs({ env = {}, home } = {}) {
  const absolute = (dir) => (dir?.startsWith('/') ? dir.replace(/\/+$/u, '') : null);
  const dataHome =
    absolute(env.XDG_DATA_HOME) ?? (absolute(home) ? absolute(home) + '/.local/share' : null);
  const dataDirs = (env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').map(absolute);
  return [...new Set([dataHome, ...dataDirs].filter(Boolean).map((dir) => dir + '/applications/'))];
}

function linuxDesktopEntry(id, body) {
  const entry = body.split(/^\[Desktop Entry\][ \t]*\r?$/mu)[1]?.split(/^\[/mu, 1)[0];
  if (!entry || !/^Type=Application$/mu.test(entry) || /^(Hidden|NoDisplay)=true$/mu.test(entry))
    return null;
  const label = /^Name=(.+)$/mu.exec(entry)?.[1];
  if (!label) return null;
  const stem = id.slice(0, -8);
  const windowClass = /^StartupWMClass=(\S+)$/mu.exec(entry)?.[1] ?? stem;
  return {
    id,
    names: [label, stem].map(applicationNameKey),
    windowClass: applicationNameKey(windowClass),
  };
}

// An X11 class can differ from the display name. Resolve that association
// through the main desktop entry, never by dropping punctuation from a name.
async function linuxApplication(name, { readdir, readFile, guard, env, home }) {
  const apps = [];
  const seen = new Set();
  for (const dir of linuxApplicationDirs({ env, home })) {
    for (const id of await readdir(dir).catch(() => [])) {
      guard();
      if (!/^[\w][\w.-]*\.desktop$/u.test(id)) continue;
      // An earlier folder overrides the same ID in a later one, as XDG
      // requires, even when the earlier entry hides the app.
      if (seen.has(id)) continue;
      seen.add(id);
      const app = linuxDesktopEntry(id, await readFile(dir + id, 'utf8').catch(() => ''));
      if (app) apps.push(app);
    }
  }
  const app = only(apps.filter((item) => item.names.includes(name)));
  if (!app) return;
  if (
    apps.some(
      (other) =>
        other !== app &&
        (other.windowClass === app.windowClass || other.names.includes(app.windowClass)),
    )
  )
    return;
  return app;
}

async function linux(request, host) {
  const { read, act, wait, sessionType } = host;
  const { name, operation } = request;
  if (sessionType === 'wayland') return;
  const requested = applicationNameKey(name);
  const classes = new Set([requested]);
  const wm = (...args) => act('/usr/bin/wmctrl', args);
  const list = async () =>
    (await read('/usr/bin/wmctrl', ['-lpx'])).split('\n').flatMap((line) => {
      const row = /^(0x[\da-f]+)\s+-?\d+\s+([1-9]\d*)\s+(\S+)/iu.exec(line);
      if (!row) return [];
      const pair = applicationNameKey(row[3]);
      if (
        ![...classes].some((c) => pair === c || pair.startsWith(c + '.') || pair.endsWith('.' + c))
      )
        return [];
      return [{ id: row[1], identity: row[1] + '-' + row[2] }];
    });
  let rows = await list();
  if (!rows.length) {
    const app = await linuxApplication(requested, host);
    if (!app) return;
    if (app.windowClass !== requested) {
      classes.add(app.windowClass);
      rows = await list();
    }
    if (!rows.length && operation === 'launch') {
      await act('/usr/bin/gtk-launch', [app.id]);
      for (let i = 0; i < 20 && !rows.length; i++) {
        await wait(150);
        rows = await list();
      }
    }
  }
  const target = only(rows);
  if (!target || (request.identity && request.identity !== target.identity)) return;
  const { id, identity } = target;
  if (only(await list())?.identity !== identity) return;
  if (operation === 'close') await wm('-ic', id);
  else {
    await wm('-ia', id);
    // Focus is asynchronous. Do not resize a reused XID or an app that
    // failed to take focus, even if it was present during discovery.
    let focused = false;
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt) await wait(60);
      const active = await read('/usr/bin/xprop', ['-root', '_NET_ACTIVE_WINDOW']);
      if (Number(active.match(/0x[\da-f]+/iu)?.[0]) !== Number(id)) continue;
      if (only(await list())?.identity !== identity) return;
      focused = true;
      break;
    }
    if (!focused) return;
    await wm(
      '-ir',
      id,
      '-b',
      (operation === 'restore' ? 'remove' : 'add') + ',maximized_vert,maximized_horz',
    );
  }
  for (let i = 0; i < 7; i++) {
    await wait(90);
    const exists = (await list()).some((w) => w.identity === identity);
    if (operation === 'close') {
      if (!exists) return identity;
      continue;
    }
    if (!exists) return;
    const active = await read('/usr/bin/xprop', ['-root', '_NET_ACTIVE_WINDOW']);
    const state = await read('/usr/bin/xprop', ['-id', id, '_NET_WM_STATE']);
    if (
      Number(active.match(/0x[\da-f]+/iu)?.[0]) === Number(id) &&
      ['VERT', 'HORZ'].every(
        (axis) => state.includes('_NET_WM_STATE_MAXIMIZED_' + axis) === (operation !== 'restore'),
      )
    )
      return identity;
  }
}

// Fixed script. App names and process identifiers are data, never script text.
const script = String.raw`
function run(args) {
  ObjC.import('AppKit');
  var se=Application('System Events'), name=args[0], op=args[1];
  function find(){return se.applicationProcesses.whose({name:name})(); }
  var p=find();
  if(op==='launch'&&!p.length)return 'pending';
  if(p.length!==1)return '';
  var app=p[0], id=String(app.unixId());
  if(args[2] && args[2]!==id)return '';
  if(op==='launch'&&!app.windows.length)return 'pending';
  if(app.windows.length!==1)return '';
  var w=app.windows[0];
  if(w.subrole()!=='AXStandardWindow'||w.attributes.byName('AXModal').value())return '';
  if(op==='close'){
    w.buttons.whose({subrole:'AXCloseButton'})()[0].click();
    delay(0.25);
    return !find().length || !app.windows.length ? id : '';
  }
  app.visible=true;
  w.attributes.byName('AXMinimized').value=false;
  app.frontmost=true;
  delay(0.15);
  if(!app.frontmost() || app.windows.length!==1 || String(app.unixId())!==id ||
     w.attributes.byName('AXModal').value() || w.attributes.byName('AXMinimized').value())return '';
  if(op!=='restore'){
    var f=$.NSScreen.mainScreen.visibleFrame;
    var top=$.NSScreen.screens.objectAtIndex(0).frame.size.height;
    w.position=[f.origin.x,top-f.origin.y-f.size.height];
    w.size=[f.size.width,f.size.height];
    delay(0.2);
    if(w.size()[0]<f.size.width-3||w.size()[1]<f.size.height-3)return '';
  }
  return app.frontmost() && !w.attributes.byName('AXMinimized').value() ? id : '';
}
`;
/** App bundle folders. The Capri installer and per-user installs use ~/Applications. */
export function macApplicationDirs({ home } = {}) {
  const user = home?.startsWith('/') ? home.replace(/\/+$/u, '') + '/Applications/' : null;
  return [
    '/Applications/',
    ...(user ? [user] : []),
    '/System/Applications/',
    '/System/Applications/Utilities/',
  ];
}

async function mac({ operation, name, identity }, { act, readdir, wait, guard, home }) {
  if (operation === 'launch') {
    const requested = applicationNameKey(name);
    const apps = [];
    for (const dir of macApplicationDirs({ home })) {
      guard();
      for (const file of await readdir(dir).catch(() => []))
        if (file.endsWith('.app') && applicationNameKey(file.slice(0, -4)) === requested)
          apps.push(dir + file);
    }
    if (!only(apps)) return;
    await act('/usr/bin/open', [apps[0]]);
    name = apps[0].split('/').pop().slice(0, -4);
  }
  for (let i = 0; i < (operation === 'launch' ? 5 : 1); i++) {
    const id = await act('/usr/bin/osascript', [
      '-l',
      'JavaScript',
      '-e',
      script,
      '--',
      name,
      operation,
      identity || '',
    ]);
    if (/^\d+$/u.test(id)) return id;
    // Poll only while launching. An unverified resize must never replay.
    if (id !== 'pending' || operation !== 'launch') return;
    await wait(200);
  }
}

export async function portableWindows(
  request,
  { signal, valid, onAction, onEvent },
  host = nativeHost,
) {
  const backend = host.platform === 'darwin' ? mac : host.platform === 'linux' ? linux : null;
  if (!backend || !request) return { outcome: 'unsupported' };
  let attempted = false;
  const guard = () => {
    signal.throwIfAborted();
    if (!valid()) throw Error('Control stopped');
  };
  // A launch, focus and resize together are a single user action. Count it
  // before the first possible write, even if later verification fails.
  const run = async (file, args, write = false) => {
    guard();
    if (write && !attempted) {
      onAction();
      attempted = true;
    }
    const result = await host.run(file, args, { signal, timeout: 4000, maxBuffer: 262144 });
    guard();
    return result.stdout.trim();
  };
  try {
    guard();
    const identity = await backend(request, {
      ...host,
      guard,
      read: run,
      act: (file, args) => run(file, args, true),
      wait: (ms) => host.wait(ms, undefined, { signal }),
    });
    guard();
    if (identity) return { outcome: 'success', identity };
  } catch {
    signal.throwIfAborted();
    onEvent?.('windowServiceUnavailable');
  }
  return { outcome: attempted ? 'uncertain' : 'unsupported' };
}

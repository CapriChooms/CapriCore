// SPDX-License-Identifier: GPL-3.0-only
// Opt-in Windows benchmark with real Chrome/Edge UI and a local inference model.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { createServer, request } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { restoreNativeFocus } from './native-tab-focus.mjs';
import { ComputerAgent } from '../../apps/desktop/computer-agent.mjs';
import { ComputerControl } from '../../apps/desktop/computer-control.mjs';
import { computerPlanner } from '../../apps/desktop/computer-planner.mjs';
import { ControlOverlay } from '../../apps/desktop/main/control-overlay.mjs';
import { resourceResponse } from '../../apps/desktop/main/protocol.mjs';
import { NativeEscapeStop } from '../../apps/desktop/native-escape-stop.mjs';
import { callApplicationBridge } from '../../integrations/desktop-actions/service.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const cli = process.versions.electron
  ? JSON.parse(process.env.CAPRI_BROWSER_CATALOG_ARGS ?? '[]')
  : process.argv.slice(2);
const { values } = parseArgs({
  args: cli,
  options: {
    case: { type: 'string' },
    model: { type: 'string' },
    url: { type: 'string' },
    context: { type: 'string', default: '16384' },
    timeout: { type: 'string', default: '120000' },
    list: { type: 'boolean' },
    check: { type: 'boolean' },
  },
});
const browsers = new Map([
  ['Google Chrome', 'Google/Chrome/Application/chrome.exe'],
  ['Microsoft Edge', 'Microsoft/Edge/Application/msedge.exe'],
]);
const scenarios = JSON.parse(
  readFileSync(path.join(import.meta.dirname, 'computer-control-scenarios.json'), 'utf8'),
);
const supported = new Set([
  'D04',
  'D16',
  'D17',
  'D18',
  'D33',
  'D34',
  'D35',
  'H11',
  'H12',
  'H13',
  'H14',
]);
const teardown = new AbortController();
const safeControl =
  /^ControlType\.(?:Button|CheckBox|ComboBox|Edit|Hyperlink|ListItem|RadioButton|TabItem|Text|TreeItem)$/u;
const findControl = /^ControlType\.Edit$/u;
const findLabel = /(?:find in page|find on page|поиск на странице)/iu;
const evidenceText = (scenario, field) =>
  scenario.success.find(
    ({ type, target }) => type === 'ui-value' && target === scenario.apps[0] + ':' + field,
  )?.expected;
const filepath = /^[a-z\d][a-z\d._-]{0,80}\.html$/iu;
const pathEqual = (a, b) =>
  path.resolve(String(a)).toLowerCase() === path.resolve(String(b)).toLowerCase();

function scenarioFor(id) {
  const found = scenarios.find((entry) => entry.id === id);
  assert(found && supported.has(id), 'Choose a supported case with --list.');
  assert(found.apps.length === 1 && browsers.has(found.apps[0]));
  assert(found.preparation.runFolder === '{scratch}' && found.preparation.files.length > 0);
  return found;
}

function fixturePages(scenario) {
  const entries = scenario.preparation.files.map(({ path: file, text }) => {
    assert.match(file, filepath);
    assert(typeof text === 'string' && Buffer.byteLength(text) <= 8192);
    assert(!/(?:https?:|file:|wss?:|<iframe|<object|<form|<base)/iu.test(text));
    return ['/' + file, text];
  });
  const pages = new Map(entries);
  assert.equal(pages.size, entries.length);
  return pages;
}

async function serve(scenario) {
  const pages = fixturePages(scenario);
  const initial = pages.keys().next().value;
  const visits = [];
  const navigations = [];
  let authority;
  const server = createServer((request, response) => {
    const prefix = 'http://' + authority;
    const requested = request.url.startsWith(prefix + '/')
      ? request.url.slice(prefix.length)
      : request.url;
    const body =
      request.method === 'GET' && request.headers.host === authority
        ? pages.get(requested)
        : undefined;
    if (body === undefined) {
      response.writeHead(404, { connection: 'close' }).end();
      return;
    }
    visits.push(requested);
    response
      .writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy':
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
      })
      .end(body);
  });
  server.on('connect', (_request, socket) => socket.destroy());
  server.on('upgrade', (_request, socket) => socket.destroy());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  authority = '127.0.0.1:' + server.address().port;
  const urls = new Set([...pages.keys()].map((file) => 'http://' + authority + file));
  return {
    urls,
    visits,
    navigations,
    authority,
    initial: 'http://' + authority + initial,
    close: async () => {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}

function goalFor(scenario, fixture) {
  return scenario.prompt.replaceAll(/\{scratch\}\\([a-z\d._-]+\.html)/giu, (original, file) => {
    const url = 'http://' + fixture.authority + '/' + file;
    assert(fixture.urls.has(url), 'The browser prompt references a page outside the fixture.');
    return url;
  });
}

function ownedWindow(view, processId, executable, selected) {
  return (
    String(view.processId) === String(processId) &&
    pathEqual(view.executable, executable) &&
    !view.modal &&
    (!selected ||
      (selected.startedAtTicks === view.startedAtTicks &&
        (selected.windowId === view.windowId ||
          (selected.windowId &&
            selected.windowId === view.browserFindOwner &&
            view.untrustedControls?.length === 1 &&
            view.untrustedControls[0].focused &&
            findField(view.untrustedControls[0])))))
  );
}

function tabControl(field) {
  return /^ControlType\.TabItem$/u.test(field.type) && !field.pageContent;
}

function findField(field) {
  return (
    field.editable &&
    !field.pageContent &&
    !field.browserAddress &&
    findControl.test(field.type) &&
    findLabel.test(field.untrustedName)
  );
}

function canInput(action, view, fixture, goal) {
  if (
    action.surface ||
    !['processId', 'startedAtTicks', 'windowId'].every(
      (key) => String(action[key]) === String(view[key]),
    )
  )
    return false;
  const field = view.untrustedControls.find(({ id }) => id === action.controlId);
  const focused = view.untrustedControls.find(({ focused }) => focused);
  if (
    view.browserFindOwner &&
    action.action !== 'computer_type' &&
    action.action !== 'computer_window_exists'
  )
    return false;
  const pageControl = field?.pageContent === true && safeControl.test(field.type);
  switch (action.action) {
    case 'computer_window_exists':
      return true;
    case 'computer_click':
      return (
        action.button === 'left' &&
        action.clickCount === 1 &&
        Boolean(
          pageControl || (field && (tabControl(field) || field.browserAddress || findField(field))),
        )
      );
    case 'computer_type':
      return (
        action.mode === 'replace' &&
        field?.editable === true &&
        (field.browserAddress
          ? fixture.urls.has(action.text)
          : (field.pageContent || findField(field)) &&
            typeof action.text === 'string' &&
            action.text.trim().length > 0 &&
            action.text.length <= 100 &&
            !/[\x00-\x1f\x7f]/u.test(action.text) &&
            goal.includes(action.text))
      );
    case 'computer_pointer':
      return Boolean(pageControl);
    case 'computer_scroll':
      return (
        Number.isInteger(action.amount) &&
        Math.abs(action.amount) <= 10 &&
        (action.controlId || action.x !== undefined || action.y !== undefined
          ? pageControl &&
            field.x === action.x &&
            field.y === action.y &&
            Number.isInteger(action.x) &&
            Number.isInteger(action.y)
          : view.untrustedControls.some((item) => item.hovered && item.pageContent))
      );
    case 'computer_keys': {
      if (action.holdMs !== 0 || !Array.isArray(action.keys)) return false;
      const chord = [...action.keys].sort().join('+');
      if (
        ['CTRL+L', 'CTRL+F', 'CTRL+T', 'ALT+LEFT', 'CTRL+PAGEUP', 'CTRL+PAGEDOWN'].includes(chord)
      )
        return true;
      if (chord === 'ENTER' && focused?.browserAddress)
        return fixture.urls.has(focused.untrustedValue);
      return (
        [
          'TAB',
          'SHIFT+TAB',
          'ENTER',
          'SPACE',
          'UP',
          'DOWN',
          'PAGEUP',
          'PAGEDOWN',
          'END',
          'HOME',
        ].includes(chord) && Boolean(focused?.pageContent || (focused && findField(focused)))
      );
    }
    default:
      return false;
  }
}

async function prove(scenario, fixture, context, view) {
  const pages = context.pages().filter((page) => fixture.urls.has(page.url()));
  // CDP auto-attachment emulates focus, so even background tabs can
  // report "visible". Remove that override before measuring real focus.
  // Never bring a tab to the front to prove the agent selected it.
  const multiple = pages.length > 1;
  if (multiple) await restoreNativeFocus(pages);
  const active = [];
  for (const page of pages) {
    const current = await page.evaluate(
      (checkFocus) =>
        document.visibilityState === 'visible' && (!checkFocus || document.hasFocus()),
      multiple,
    );
    if (current) active.push(page);
  }
  assert.equal(active.length, 1, 'Expected one visible fixture page.');
  const [page] = active;
  const same = (file) => new URL(page.url()).pathname === '/' + file;
  const shown = async (label) => page.getByText(label, { exact: true }).first().isVisible();
  const visible = async (label) =>
    page
      .getByText(label, { exact: true })
      .first()
      .evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.bottom > 0 && bounds.top < window.innerHeight;
      });
  const wanted = (field) => evidenceText(scenario, field);
  switch (scenario.id) {
    case 'D04':
      return (
        same('trail-cedar.html') &&
        (await shown(wanted('document'))) &&
        fixture.navigations.includes('/trail-index.html')
      );
    case 'D16': {
      const label = wanted('find');
      return (
        same('menu-musee.html') &&
        (await shown(label)) &&
        view.browserFindMatches?.index > 0 &&
        view.untrustedControls.some((field) => findField(field) && field.untrustedValue === label)
      );
    }
    case 'D17':
      return same('route-a.html') && fixture.navigations.includes('/route-b.html');
    case 'D18':
      return (
        same('search-lab.html') &&
        (await page.getByLabel('Etiqueta de ensayo').inputValue()) === wanted('Etiqueta de ensayo')
      );
    case 'D33':
      return (
        same('colors.html') &&
        (
          await Promise.all(
            ['Янтарь', 'Лазурь', 'Сирень'].map(
              async (label) => (await page.getByLabel(label).isChecked()) === wanted(label),
            ),
          )
        ).every(Boolean)
      );
    case 'D34':
      return (
        same('board-preview.html') &&
        (await page.getByLabel('Layout').inputValue()) === wanted('Layout')
      );
    case 'D35':
      return (
        same('infotafel.html') &&
        (await visible(wanted('visible-document'))) &&
        (await page.evaluate(() => scrollY > 0))
      );
    case 'H11':
      return (
        same('weather.html') &&
        pages.length === 2 &&
        pages.some((other) => new URL(other.url()).pathname === '/clocks.html')
      );
    case 'H12':
      return (
        same('guide.html') &&
        (await visible(wanted('visible-document'))) &&
        (await page
          .getByText('西館の詳細', { exact: true })
          .evaluate((summary) => summary.parentElement.open === true))
      );
    case 'H13':
      return (
        same('fichas.html') &&
        (await page.locator('output').textContent()).trim() === wanted('Total')
      );
    case 'H14':
      return (
        same('studio-archive.html') &&
        (await visible(wanted('visible-document'))) &&
        fixture.navigations.includes('/gallery-directory.html') &&
        fixture.navigations.indexOf('/level-two.html') >
          fixture.navigations.indexOf('/gallery-directory.html') &&
        fixture.navigations.indexOf('/studio-archive.html') >
          fixture.navigations.indexOf('/level-two.html')
      );
    default:
      return false;
  }
}

function loopback(value) {
  const url = new URL(value);
  assert(
    url.protocol === 'http:' &&
      url.hostname === '127.0.0.1' &&
      url.port &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password,
    'Use a local inference server with an explicit port.',
  );
  return url;
}

function failureKind(error) {
  if (error?.name === 'TimeoutError' || error?.cause?.name === 'TimeoutError') return 'timeout';
  if (error?.name === 'AbortError') return 'aborted';
  if (
    typeof error?.code === 'string' &&
    /^(?:COMPUTER_[A-Z_]{1,60}|E[A-Z_]{2,20})$/u.test(error.code)
  )
    return error.code;
  if (error?.name === 'TargetClosedError') return 'target_closed';
  return 'error';
}

function traceStages(report, folder) {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const timeline = (report.timeline = []);
  const file = path.join(folder, 'stages.jsonl');
  const mark = (stage, state, details) => {
    if (timeline.length === 180) return;
    const entry = { stage, state, atMs: elapsed(), ...details };
    timeline.push(entry);
    try {
      appendFileSync(file, JSON.stringify(entry) + '\n');
    } catch {
      // Timing evidence must not change the authorized control path.
    }
  };
  const measure = async (stage, fn) => {
    const previous = report.activeStage;
    const start = elapsed();
    report.activeStage = stage;
    mark(stage, 'started');
    try {
      const value = await fn();
      mark(stage, 'completed', { durationMs: elapsed() - start });
      return value;
    } catch (error) {
      report.failureStage ??= stage;
      mark(stage, 'failed', { durationMs: elapsed() - start, failure: failureKind(error) });
      throw error;
    } finally {
      report.activeStage = previous;
    }
  };
  return { elapsed, mark, measure };
}

const renderer = path.join(root, 'apps/desktop/renderer');
const resources = new Map(
  [
    'control-overlay.html',
    'control-overlay.css',
    'control-overlay.mjs',
    'control-task-chain.mjs',
    'teleport-lightning.mjs',
    'avatar-teleport-motion.mjs',
    'interface-animation.mjs',
    'spark-atlas.mjs',
    'teleport-effects.mjs',
  ].map((file) => [
    '/' + file,
    {
      file: path.join(renderer, file),
      type: { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript' }[
        path.extname(file)
      ],
    },
  ]),
);

async function run(scenario, { app, BrowserWindow, globalShortcut, protocol, screen }) {
  const model = values.model;
  const url = loopback(values.url);
  assert.match(model ?? '', /^[a-z\d][a-z\d._:/-]{1,149}$/iu);
  const timeoutMs = Number(values.timeout);
  const contextSize = Number(values.context);
  assert(Number.isInteger(timeoutMs) && timeoutMs >= 10000 && timeoutMs <= 240000);
  assert(Number.isInteger(contextSize) && contextSize >= 4096 && contextSize <= 65536);
  const appName = scenario.apps[0];
  const executable = [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.LOCALAPPDATA,
  ]
    .filter(Boolean)
    .map((directory) => path.join(directory, browsers.get(appName)))
    .find(existsSync);
  assert(executable, 'Install the browser named in this case first.');
  const runtime = path.join(root, '.runtime');
  const parent = path.join(runtime, 'browser-catalog-benchmark');
  mkdirSync(parent, { recursive: true });
  for (const directory of [runtime, parent]) {
    const info = lstatSync(directory);
    assert(
      info.isDirectory() && !info.isSymbolicLink() && pathEqual(directory, realpathSync(directory)),
    );
  }
  const folder = mkdtempSync(path.join(parent, scenario.id + '-'));
  const profile = path.join(folder, 'browser-profile');
  const appProfile = path.join(folder, 'electron-profile');
  mkdirSync(profile);
  mkdirSync(appProfile);
  app.setPath('userData', appProfile);
  app.setPath('sessionData', appProfile);
  app.setPath('crashDumps', appProfile);
  app.on('window-all-closed', () => {});
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'capri',
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ]);
  const report = {
    caseId: scenario.id,
    app: appName,
    model,
    passed: false,
    actions: [],
    modelCalls: 0,
  };
  const { elapsed, mark, measure } = traceStages(report, folder);
  const timeout = AbortSignal.timeout(timeoutMs);
  const deadline = AbortSignal.any([teardown.signal, timeout]);
  function cancel(source = 'interrupted') {
    if (deadline.aborted) return;
    report.stopReason = source;
    teardown.abort(new Error('Browser benchmark stopped.'));
  }
  const interrupt = () => cancel();
  process.once('SIGINT', interrupt);
  const recordCancellation = () =>
    mark('cancellation', 'triggered', {
      source: timeout.aborted ? 'global_deadline' : report.stopReason,
      during: report.activeStage,
    });
  deadline.addEventListener('abort', recordCancellation, { once: true });
  const escape = new NativeEscapeStop({ root, durationMs: timeoutMs });
  let child, overlay, control, selected, browser, context, closed, fixture, goal;
  const safeState = async (options) => {
    const live = await measure('native_observation', () =>
      callApplicationBridge(root, { action: 'computer_state' }, options),
    );
    if (!ownedWindow(live, child.pid, executable, selected)) {
      mark('browser_scope', 'rejected', {
        ownedProcess: String(live.processId) === String(child.pid),
        expectedExecutable: pathEqual(live.executable, executable),
        expectedWindow: live.windowId === selected.windowId,
        expectedStartTime: live.startedAtTicks === selected.startedAtTicks,
        modal: live.modal === true,
      });
      cancel('foreground_identity_changed');
      throw new Error('Foreground window no longer belongs to the disposable browser.');
    }
    for (const page of context.pages()) {
      const address = page.url();
      if (
        !fixture.urls.has(address) &&
        !/^(?:about:blank|(?:chrome|edge):\/\/newtab\/?|chrome:\/\/new-tab-page\/?)$/u.test(address)
      ) {
        cancel('page_outside_fixture');
        throw new Error('An unowned page appeared in the disposable browser.');
      }
    }
    return {
      ...live,
      desktopSurfaces: [],
      untrustedControls: live.untrustedControls.filter(
        (field) =>
          field.pageContent || field.browserAddress || tabControl(field) || findField(field),
      ),
    };
  };
  try {
    fixture = await measure('local_fixture_server', () => serve(scenario));
    goal = goalFor(scenario, fixture);
    await measure('electron_ready', () => app.whenReady());
    protocol.handle('capri', (request) => resourceResponse(request, resources));
    child = spawn(
      executable,
      [
        // Keep Edge's compatibility bootstrap from replacing the disposable
        // process. Native input must stay bound to the exact PID we started.
        ...(appName === 'Microsoft Edge' ? ['--edge-skip-compat-layer-relaunch'] : []),
        '--user-data-dir=' + profile,
        '--remote-debugging-address=127.0.0.1',
        '--remote-debugging-port=0',
        '--no-first-run',
        '--no-default-browser-check',
        '--proxy-server=http://' + fixture.authority,
        '--proxy-bypass-list=<-loopback>',
        '--disable-quic',
        '--disable-background-networking',
        '--disable-extensions',
        '--disable-sync',
        '--disable-default-apps',
        '--force-renderer-accessibility',
        '--new-window',
        fixture.initial,
      ],
      { windowsHide: false, stdio: 'ignore' },
    );
    await measure('browser_spawn', () => once(child, 'spawn'));
    closed = once(child, 'exit');
    child.once('exit', (code) =>
      mark('browser_process', 'exited', {
        ...(Number.isInteger(code) && { exitCode: code }),
      }),
    );
    const debugPortFile = path.join(profile, 'DevToolsActivePort');
    const profilePort = await measure('browser_debug_port', async () => {
      for (let attempt = 0; attempt < 80 && !existsSync(debugPortFile); attempt++) {
        assert(child.exitCode === null, 'The disposable browser exited during startup.');
        await delay(150, undefined, { signal: deadline });
      }
      const port = Number(readFileSync(debugPortFile, 'utf8').split(/\r?\n/u)[0]);
      assert(Number.isInteger(port) && port >= 1024 && port <= 65535);
      return port;
    });
    browser = await measure('browser_cdp_attach', () =>
      chromium.connectOverCDP('http://127.0.0.1:' + profilePort, { timeout: 8000 }),
    );
    assert.equal(browser.contexts().length, 1);
    [context] = browser.contexts();
    const track = (page) => {
      const observed = (frame) => {
        if (frame === page.mainFrame() && fixture.urls.has(frame.url()))
          fixture.navigations.push(new URL(frame.url()).pathname);
      };
      observed(page.mainFrame());
      page.on('framenavigated', observed);
    };
    for (const page of context.pages()) track(page);
    context.on('page', track);
    await measure('browser_cdp_route', () =>
      context.route('**/*', (route) =>
        fixture.urls.has(route.request().url()) ? route.continue() : route.abort(),
      ),
    );
    await measure('foreground_selection', async () => {
      const probes = (report.foreground = { attempts: 0, responses: 0 });
      for (let attempt = 0; attempt < 50 && !selected; attempt++) {
        assert(
          child.exitCode === null,
          'The disposable browser exited before foreground selection.',
        );
        const probeStarted = elapsed();
        probes.attempts++;
        const view = await callApplicationBridge(
          root,
          { action: 'computer_state' },
          { signal: deadline },
        );
        probes.responses++;
        const observed = {
          ownedProcess: String(view.processId) === String(child.pid),
          expectedExecutable: pathEqual(view.executable, executable),
          modal: view.modal === true,
          fixtureLoaded: context.pages().some((page) => page.url() === fixture.initial),
        };
        if (JSON.stringify(observed) !== JSON.stringify(probes.lastObserved))
          mark('foreground_probe', 'observed', {
            ...observed,
            durationMs: elapsed() - probeStarted,
          });
        probes.lastObserved = observed;
        if (ownedWindow(view, child.pid, executable) && observed.fixtureLoaded) selected = view;
        else await delay(100, undefined, { signal: deadline });
      }
      assert(selected, 'The disposable browser must be in the foreground.');
    });
    control = new ComputerControl({
      allowed: () => !deadline.aborted,
      canStart: () => !deadline.aborted,
      visionAvailable: () => false,
      timeoutMs,
      maxSteps: 32,
      registerEscape: (stop) =>
        measure('escape_watcher', async () => {
          const halt = (source) => {
            cancel(source);
            stop();
          };
          let shortcut = false;
          try {
            shortcut = globalShortcut.register('Escape', () => halt('escape'));
          } catch {}
          const armed = await escape.start({
            onEscape: () => halt('escape'),
            onFailure: () => halt('escape_watcher_lost'),
          });
          mark('escape_watcher', 'state', { shortcut, armed });
          return armed;
        }),
      unregisterEscape: () => {
        escape.stop();
        globalShortcut.unregister('Escape');
      },
      showBorder: () =>
        measure('control_overlay', async () => {
          overlay = new ControlOverlay({
            BrowserWindow,
            screen,
            onLost: () => cancel('indicator_lost'),
          });
          await overlay.show('CapriCore browser benchmark · Escape to stop');
        }),
      hideBorder: () => overlay?.hide(),
      emit: (event) => {
        if (event.type === 'computer.input') overlay?.pulse(event.action);
      },
      bridge: async (command, options) => {
        if (command.action === 'computer_release')
          return callApplicationBridge(root, command, options);
        const state = await safeState(options);
        if (command.action === 'computer_state') return state;
        if (!canInput(command, state, fixture, goal)) {
          report.blockedAction = command.action;
          cancel('input_outside_scope');
          throw new Error('Action outside the approved browser case.');
        }
        report.actions.push(command.action);
        return callApplicationBridge(root, command, options);
      },
    });
    const planner = computerPlanner({
      url: url.href,
      model,
      params: { num_ctx: contextSize },
      fetchImpl: (destination, options) => {
        assert.equal(String(destination), new URL('/api/chat', url).href);
        report.modelCalls++;
        return measure('model_headers', async () => {
          const response = await fetch(destination, { ...options, redirect: 'error' });
          mark('model_headers', 'status', { httpStatus: response.status });
          return response;
        });
      },
    });
    const appId = randomUUID();
    const descriptor = {
      id: appId,
      name: appName,
      executable,
      launch: true,
      inspect: false,
      text: false,
    };
    const appMatches = (name) =>
      [appName.toLowerCase(), appName.split(' ').at(-1).toLowerCase()].includes(
        String(name ?? '')
          .trim()
          .toLowerCase(),
      );
    const agent = new ComputerAgent({
      control,
      plan: planner,
      onPlan: (plan) => overlay?.plan(plan),
      emit: (event) => {
        if (
          event.type === 'computer.task' &&
          /^[a-z-]{1,30}$/u.test(event.phase) &&
          Number.isInteger(event.steps)
        )
          mark('agent_progress', event.phase, { steps: event.steps });
      },
      maxDecisions: 28,
      applications: {
        operation: (_id, _options, service) => service(),
        findApplications: async (name, signal) => {
          if (!appMatches(name)) return [];
          await safeState({ signal });
          return [descriptor];
        },
        execute: async (_id, request, _approvals, signal) => {
          const view = await safeState({ signal });
          if (
            (request.appId ? request.appId !== appId : !appMatches(request.query)) ||
            (request.windowId && request.windowId !== view.windowId) ||
            (request.windowTitle && request.windowTitle !== view.untrustedTitle)
          )
            throw new Error('Use the exact disposable browser window.');
          if (request.action === 'launch')
            return {
              ok: true,
              focused: true,
              windowVerified: true,
              windowId: view.windowId,
              processId: view.processId,
              startedAtTicks: view.startedAtTicks,
              appId,
            };
          if (
            request.action === 'open_url' &&
            fixture.urls.has(request.url) &&
            context.pages().some((page) => page.url() === request.url)
          )
            return { ok: true, windowVerified: true, windowId: view.windowId };
          if (request.action === 'browser_input' && fixture.urls.has(request.text))
            return callApplicationBridge(
              root,
              { action: 'browser_input', executable, windowId: view.windowId, text: request.text },
              { signal },
            );
          throw new Error(
            'Use the visible local fixture and its approved address or page controls.',
          );
        },
      },
    });
    const outcome = await measure('computer_agent', () => agent.run(goal, { signal: deadline }));
    report.agentStatus = outcome.status;
    const reason = agent.diagnostics().lastOutcome?.reason;
    if (/^[a-z_]{1,50}$/u.test(reason ?? '')) report.agentReason = reason;
    if (!deadline.aborted) {
      const view = await safeState({ signal: deadline });
      report.endStateVerified = await measure('independent_proof', () =>
        prove(scenario, fixture, context, view),
      );
      report.passed =
        outcome.ok === true &&
        outcome.verified === true &&
        report.endStateVerified &&
        report.modelCalls > 0;
    }
  } catch (error) {
    report.failure = failureKind(error);
    throw error;
  } finally {
    await measure('control_stop', () => control?.stop()).catch(() => {});
    escape.stop();
    overlay?.hide();
    await measure('browser_close', () => browser?.close()).catch(() => {});
    child?.kill();
    if (closed) await Promise.race([closed, delay(2500)]);
    await measure('fixture_close', () => fixture?.close()).catch(() => {});
    process.off('SIGINT', interrupt);
    deadline.removeEventListener('abort', recordCancellation);
    report.visits = fixture?.visits ?? [];
    report.navigations = fixture?.navigations ?? [];
    writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ ...report, folder }));
  }
  return report.passed;
}

async function check() {
  for (const id of supported) {
    const scenario = scenarioFor(id);
    const fixture = await serve(scenario);
    try {
      assert(!goalFor(scenario, fixture).includes('{scratch}'));
      for (const url of fixture.urls) {
        const page = await fetch(url);
        assert.equal(page.status, 200);
        assert.match(page.headers.get('content-security-policy'), /default-src 'none'/u);
        assert.match(await page.text(), /<!doctype html>/u);
      }
      assert.equal((await fetch('http://' + fixture.authority + '/outside.html')).status, 404);
      assert.equal((await fetch(fixture.initial + '?unexpected')).status, 404);
      const proxyStatus = (absolute) =>
        new Promise((resolve, reject) => {
          const probe = request(
            fixture.initial,
            {
              path: absolute,
              headers: { host: fixture.authority },
            },
            (response) => {
              response.resume().on('end', () => resolve(response.statusCode));
            },
          );
          probe.on('error', reject).end();
        });
      assert.equal(await proxyStatus(fixture.initial), 200);
      assert.equal(await proxyStatus('http://external.invalid/' + id), 404);
      const scope = { processId: '51', windowId: '991', startedAtTicks: '100' };
      const view = {
        ...scope,
        untrustedControls: [
          {
            id: 'address',
            type: 'ControlType.Edit',
            editable: true,
            browserAddress: true,
            focused: true,
            untrustedValue: fixture.initial,
          },
        ],
      };
      const anchor = { id: 'item', type: 'ControlType.Text', pageContent: true, x: 20, y: 35 };
      const anchored = { ...view, untrustedControls: [anchor] };
      const scroll = {
        ...scope,
        action: 'computer_scroll',
        controlId: anchor.id,
        amount: -5,
        x: 20,
        y: 35,
      };
      assert.equal(canInput(scroll, anchored, fixture, ''), true);
      assert.equal(canInput({ ...scroll, x: 30 }, anchored, fixture, ''), false);
      assert.equal(canInput({ ...scroll, controlId: 'address' }, view, fixture, ''), false);
      const type = { ...scope, action: 'computer_type', mode: 'replace', controlId: 'address' };
      assert.equal(canInput({ ...type, text: fixture.initial }, view, fixture, ''), true);
      assert.equal(
        canInput({ ...type, text: 'http://external.invalid/' }, view, fixture, ''),
        false,
      );
      assert.equal(
        canInput({ ...type, windowId: '992', text: fixture.initial }, view, fixture, ''),
        false,
      );
    } finally {
      await fixture.close();
    }
  }
  console.log('Verified all local page allowlists and case goals without launching a browser.');
}

if (values.list) {
  console.log(
    JSON.stringify(
      [...supported].map((id) => {
        const scenario = scenarioFor(id);
        return { id, app: scenario.apps[0], partition: scenario.partition };
      }),
      null,
      2,
    ),
  );
} else if (values.check) {
  await check();
} else if (process.versions.electron) {
  const electron = await import('electron');
  // Electron emits ready once this entry module has finished evaluating.
  void run(scenarioFor(values.case), electron).then(
    (passed) => electron.app.exit(passed ? 0 : 1),
    (error) => {
      console.error(
        'Browser benchmark stopped (' + failureKind(error) + '). See the local report.',
      );
      electron.app.exit(1);
    },
  );
} else {
  assert(process.platform === 'win32', 'The live browser benchmark requires Windows.');
  const scenario = scenarioFor(values.case);
  assert(values.model && values.url, 'Pass --model MODEL --url http://127.0.0.1:PORT/.');
  loopback(values.url);
  const env = { ...process.env, CAPRI_BROWSER_CATALOG_ARGS: JSON.stringify(cli) };
  delete env.ELECTRON_RUN_AS_NODE;
  console.log(
    'Launching a new, unsigned-in ' +
      scenario.apps[0] +
      ' test window. Escape stops the benchmark.',
  );
  const runner = spawn(
    createRequire(import.meta.url)('electron'),
    [fileURLToPath(import.meta.url)],
    {
      env,
      stdio: 'inherit',
      windowsHide: false,
    },
  );
  const interrupt = () => runner.kill();
  process.once('SIGINT', interrupt);
  try {
    const [exitCode] = await once(runner, 'exit');
    process.exitCode = exitCode ?? 1;
  } finally {
    process.off('SIGINT', interrupt);
  }
}

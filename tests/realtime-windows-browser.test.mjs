// SPDX-License-Identifier: GPL-3.0-only
// Opt in on an idle Windows desktop. Chrome gets a new profile and three
// loopback pages. Independently check the visible DOM after each voice turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempDisposableSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { RealtimeComputer } from '../apps/desktop/realtime/session.mjs';
import { ComputerControl } from '../apps/desktop/computer-control.mjs';
import { identity, sameWindow } from '../apps/desktop/realtime/surfaces.mjs';
import {
  WindowsObservation,
  WindowsReader,
  WindowsInput,
} from '../apps/desktop/realtime/windows-reader.mjs';
import {
  callApplicationBridge,
  applicationBridgeExecutable,
} from '../integrations/desktop-actions/service.mjs';

const names = ['Red', 'Blue', 'Green'];
const chrome = path.join(
  process.env.ProgramFiles || 'C:/Program Files',
  'Google/Chrome/Application/chrome.exe',
);
const enabled = process.platform === 'win32' && process.env.CAPRI_TEST_INTERACTIVE_BROWSER === '1';

function page(title) {
  return `<!doctype html><meta charset="utf-8"><title>${title}</title>
    <style>body{font:24px system-ui;height:360vh}input,button{font:inherit}</style>
    <h1>${title}</h1>
    <label for="city">City</label><input id="city" autocomplete="off">
    <label for="music">Music</label><input id="music" type="checkbox">
    <button id="submit" onclick="this.textContent='Accepted';this.disabled=true">Continue</button>
    <script>
      function report(){
        if (!document.hasFocus()) return;
        const qs=new URLSearchParams({
          city: document.getElementById('city').value === 'Oslo' ? 1 : 0,
          music: Number(document.getElementById('music').checked),
          accepted: Number(document.getElementById('submit').disabled),
          y: Math.round(scrollY),
        });
        fetch('?' + qs, {method:'POST'}).catch(()=>{});
      }
      for(const event of ['focus','change','input','scroll','visibilitychange']) addEventListener(event,report);
      setInterval(report,200);
      report();
    </script>`;
}

async function until(read, timeout = 3500) {
  const end = performance.now() + timeout;
  do {
    const value = await read();
    if (value) return value;
    await wait(60);
  } while (performance.now() < end);
  return null;
}

test(
  'Windows Chrome: verified tab navigation and form edits match the actual focused page',
  { skip: !enabled, timeout: 90000 },
  async (t) => {
    using stage = mkdtempDisposableSync(path.join(tmpdir(), 'capri-browser-'), {
      maxRetries: 10,
      retryDelay: 200,
    });
    const root = stage.path;
    const source = 'integrations/desktop-actions/native/DesktopActions.cs';
    mkdirSync(path.dirname(path.join(root, source)), { recursive: true });
    copyFileSync(source, path.join(root, source));
    applicationBridgeExecutable(root);
    const tag = 'Capri' + randomUUID().slice(0, 8);
    let pageState, rt, child, mic;
    const server = createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const index = names.findIndex((name) => url.pathname === '/' + tag + '/' + name);
      if (index < 0) {
        res.writeHead(404).end();
        return;
      }
      if (req.method === 'POST') {
        pageState = { index, ...Object.fromEntries(url.searchParams), at: performance.now() };
        res.writeHead(204).end();
      } else {
        res.writeHead(200, {
          'Content-Type': 'text/html;charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(page(tag + ' – ' + names[index]));
      }
    });
    const pipes = new Set();
    const track = (pipe) => {
      pipes.add(pipe);
      return pipe;
    };
    const signal = AbortSignal.timeout(80000);
    const call = (command, options = { signal }) =>
      callApplicationBridge(root, { ...command, ignoreProcessId: String(process.pid) }, options);
    const ownWindow = async () => {
      const { windows } = await call({ action: 'computer_realtime_list' });
      return windows.find(
        (w) => w.processId === String(child.pid) && w.untrustedTitle?.startsWith(tag + ' '),
      );
    };
    try {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const urls = names.map(
        (name) => 'http://127.0.0.1:' + server.address().port + '/' + tag + '/' + name,
      );
      child = spawn(
        chrome,
        [
          '--user-data-dir=' + path.join(root, 'profile'),
          '--window-size=1090,710',
          '--force-renderer-accessibility',
          '--new-window',
          '--no-default-browser-check',
          '--no-first-run',
          '--disable-sync',
          '--disable-extensions',
          '--disable-background-networking',
          '--disable-background-mode',
          '--disable-component-update',
          '--disable-default-apps',
          '--disable-backgrounding-occluded-windows',
          '--disable-features=CalculateNativeWinOcclusion',
          ...urls,
        ],
        { stdio: 'ignore' },
      );
      await once(child, 'spawn');
      await wait(1300);
      const owned = await until(ownWindow, 6000);
      assert.ok(owned, 'No window belonging to the temporary profile');
      const binding = identity(owned);
      if (!owned.foreground) {
        const { windows } = await call({ action: 'computer_realtime_list', scope: 'lifecycle' });
        const row = windows.find((w) => sameWindow(w, binding));
        assert.ok(row);
        const result = await call({
          action: 'computer_realtime_window',
          ...binding,
          foregroundId: row.foregroundId,
          realtimeStamp: row.stamp,
          operation: 'restore',
        });
        assert.ok(result.verified, 'Cannot focus test browser');
      }
      const check = (v) =>
        assert.ok(
          sameWindow(v, binding) && v.foreground && v.untrustedTitle?.startsWith(tag + ' '),
          'Test browser lost foreground',
        );
      const input = [];
      let simulateStaleRead = false;
      let recoveredReads = 0;
      const control = new ComputerControl({
        allowed: () => true,
        canStart: () => false,
        registerEscape: () => true,
        unregisterEscape() {},
        showBorder() {},
        hideBorder() {},
        bridge: async (command, options) => {
          if (command.action === 'computer_realtime_list') {
            assert.equal(command.scope, 'lifecycle');
            const result = await call(command, options);
            const windows = result.windows.filter((w) => sameWindow(w, binding));
            assert.equal(windows.length, 1);
            assert.ok(windows[0].foreground);
            recoveredReads++;
            return { ...result, windows };
          }
          if (command.action === 'computer_release') {
            assert.ok(command.keys.every((k) => ['CTRL', 'TAB', 'SHIFT'].includes(k)));
            return call(command, options);
          }
          assert.equal(command.action, 'computer_realtime_view');
          if (simulateStaleRead && command.detail === 'instant' && !command.windowId) {
            simulateStaleRead = false;
            throw Object.assign(new Error('Expired discovery'), { code: 'COMPUTER_TARGET_STALE' });
          }
          const result = await call({ ...command, ...binding }, options);
          check(result);
          return result;
        },
      });
      rt = new RealtimeComputer({
        control,
        allowed: () => true,
        fullAccess: () => true,
        bindDesktopVoice: async (opts) => {
          mic = opts;
          return () => {};
        },
        observation: (opts) => new WindowsObservation({ root, ...opts }),
        reader: (opts) => {
          assert.ok(sameWindow(opts.binding, binding));
          const reader = track(new WindowsReader({ root, ...opts }));
          const read = reader.read.bind(reader);
          reader.read = async (...args) => {
            const v = await read(...args);
            check(v);
            return v;
          };
          return reader;
        },
        input: (opts) => {
          assert.ok(sameWindow(opts.binding, binding));
          const writer = track(new WindowsInput({ root, ...opts }));
          const dispatch = writer.dispatch.bind(writer);
          writer.dispatch = async (command, options) => {
            assert.ok(sameWindow(binding, command));
            if (command.action === 'computer_keys')
              assert.ok(['CTRL TAB', 'CTRL SHIFT TAB'].includes(command.keys.join(' ')));
            else if (command.action === 'computer_scroll') {
              assert.ok(command.amount < 0);
              assert.ok(command.pointerX >= owned.x && command.pointerY >= owned.y);
            } else {
              assert.equal(command.action, 'computer_realtime_apply');
              assert.ok(
                ['select', 'scroll', 'set', 'invoke', 'toggle'].includes(command.operation),
              );
              if (command.operation === 'set') assert.equal(command.text, 'Oslo');
            }
            input.push({ at: performance.now(), op: command.operation || 'shortcut' });
            return dispatch(command, options);
          };
          return writer;
        },
      });
      await rt.invoke({ op: 'desktop' });
      assert.ok(mic);
      const startState = await until(() => pageState);
      assert.ok(startState, 'No focused test page');
      const cases = [
        ['Next tab', (startState.index + 1) % 3],
        ['Вернись на предыдущую вкладку', startState.index],
        ['Go to the last tab', 2],
        ['Select Red.', 0],
        ['Open the Blue tab.', 1],
        ['Go to the last tab', 2],
        ['Переключись на первую вкладку, затем на вторую', 1],
        ['Type «Oslo» into City', 1, { city: '1' }],
        ['Отметь флажок Music', 1, { music: '1' }],
        ['Uncheck Music', 1, { music: '0' }],
        ['Click Continue', 1, { accepted: '1' }],
        ['Scroll down', 1],
      ];
      for (const [text, index, expected = {}] of cases) {
        check(await ownWindow());
        const before = input.length;
        mic.onSpeech();
        await wait(350);
        mic.onDecode();
        await wait(70);
        // Expire only the discovery read. The lifecycle inventory, fresh
        // observation, input, and independent page confirmation stay native.
        if (text === 'Next tab' || text === 'Scroll down') {
          rt.session.channels?.close();
          simulateStaleRead = true;
        }
        const start = performance.now();
        const status = await mic.onText(text);
        const duration = Math.round(performance.now() - start);
        const writes = input.slice(before);
        const actual = await until(
          () =>
            pageState.at > start &&
            pageState.index === index &&
            (text !== 'Scroll down' || Number(pageState.y) > 0) &&
            Object.entries(expected).every(([k, v]) => pageState[k] === v),
        );
        t.diagnostic(
          JSON.stringify({
            text,
            duration,
            first: writes.length ? Math.round(writes[0].at - start) : null,
            ops: writes.map((w) => w.op),
            status: status.result?.reason ?? status.phase,
            actual: !!actual,
          }),
        );
        assert.ok(actual, 'Page did not reflect the requested action: ' + text);
        assert.equal(status.result?.verified, true, text);
      }
      assert.equal(simulateStaleRead, false);
      assert.ok(recoveredReads > 0);
    } finally {
      await rt?.stop();
      for (const pipe of pipes) pipe.close();
      await Promise.allSettled([...pipes].map((pipe) => pipe.exited));
      if (child?.pid && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'close');
        child.kill();
        await exited;
        await wait(800);
      }
      server.close();
      server.closeAllConnections();
    }
  },
);

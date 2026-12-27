// SPDX-License-Identifier: GPL-3.0-only
// Opt in on an idle Windows desktop. Only the disposable Chrome profile receives input.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import {
  applicationBridgeExecutable,
  callApplicationBridge,
} from '../integrations/desktop-actions/service.mjs';

test(
  'Windows Chrome: recover an ignored focus click but never type after a focus redirect',
  {
    skip: process.platform !== 'win32' || process.env.CAPRI_TEST_INTERACTIVE_BROWSER !== '1',
    timeout: 45000,
  },
  async (t) => {
    using stage = mkdtempDisposableSync(path.join(tmpdir(), 'capri-edit-'), {
      maxRetries: 10,
      retryDelay: 200,
    });
    const root = stage.path;
    const source = 'integrations/desktop-actions/native/DesktopActions.cs';
    mkdirSync(path.dirname(path.join(root, source)), { recursive: true });
    copyFileSync(source, path.join(root, source));
    applicationBridgeExecutable(root);
    const file = path.join(root, 'focus.html');
    writeFileSync(
      file,
      `<!DOCTYPE html><meta charset="utf-8"><title>Capri field focus</title>
      <style>input,button{display:block;font:25px system-ui;margin:30px}</style>
      <button autofocus>Original focus</button>
      <input id="query" aria-label="Search terms" onmousedown="event.preventDefault()">
      <input id="redirect" aria-label="Redirect field"
             onfocus="this.onfocus = null; document.getElementById('other').focus()">
      <input id="other" aria-label="Other field" value="protected">`,
    );
    const chrome = path.join(process.env.ProgramFiles, 'Google/Chrome/Application/chrome.exe');
    const child = spawn(
      chrome,
      [
        '--user-data-dir=' + path.join(root, 'profile'),
        '--window-size=1024,765',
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
        pathToFileURL(file).href,
      ],
      { stdio: 'ignore' },
    );
    await once(child, 'spawn');
    const call = (action) => callApplicationBridge(root, action, { signal: t.signal });
    try {
      const processId = String(child.pid);
      let row;
      for (let i = 0; i < 20 && !row; i++) {
        await wait(250);
        const { windows } = await call({ action: 'computer_realtime_list' });
        row = windows.find(
          (w) => w.processId === processId && w.untrustedTitle?.startsWith('Capri field focus'),
        );
      }
      assert.ok(row, 'The temporary browser did not open');
      const binding = { processId, windowId: row.windowId, startedAtTicks: row.startedAtTicks };
      if (!row.foreground) {
        const { windows } = await call({ action: 'computer_realtime_list', scope: 'lifecycle' });
        const target = windows.find(
          (w) => w.processId === processId && w.windowId === row.windowId,
        );
        assert.ok(target, 'The temporary browser window closed');
        const restored = await call({
          action: 'computer_realtime_window',
          ...binding,
          foregroundId: target.foregroundId,
          realtimeStamp: target.stamp,
          operation: 'restore',
        });
        assert.ok(restored.verified);
      }
      const read = async () => {
        const state = await call({ action: 'computer_state', scope: 'active' });
        assert.equal(state.processId, processId);
        assert.equal(state.windowId, row.windowId);
        const edits = state.untrustedControls.filter((c) => c.editable && c.pageContent);
        return Object.fromEntries(edits.map((c) => [c.automationId, c]));
      };
      const type = (field) =>
        call({
          ...binding,
          action: 'computer_type',
          mode: 'replace',
          controlId: field.id,
          text: 'hello',
        });
      let before;
      for (let i = 0; i < 5; i++) {
        before = await read();
        if (before.query && before.redirect && before.other) break;
        await wait(150);
      }
      assert.ok(
        before.query && before.redirect && before.other,
        'Chrome did not expose the three fields',
      );
      assert.equal(before.query.focused, false);
      assert.equal((await type(before.query)).typed, true);
      const after = await read();
      assert.equal(after.query.focused, true);
      assert.equal(after.query.untrustedValue, 'hello');
      await assert.rejects(type(after.redirect), {
        code: 'COMPUTER_FIELD_FOCUS_CHANGED',
        inputPerformed: false,
      });
      const final = await read();
      assert.equal(final.other.focused, true);
      assert.equal(final.other.untrustedValue, 'protected');
      assert.equal(final.redirect.untrustedValue, '');
      assert.equal(final.query.untrustedValue, 'hello');
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        const closed = once(child, 'close');
        child.kill();
        await closed;
      }
    }
  },
);

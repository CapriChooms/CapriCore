// SPDX-License-Identifier: GPL-3.0-only
// Send synthetic reply events to the real portrait window without starting a model.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { _electron as electron } from 'playwright-core';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { COMPANION_DEFAULTS } from '../../apps/desktop/companion-settings.mjs';

const parent = path.join(root, '.runtime', 'reply-window-stability');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'run-'));
const state = path.join(folder, 'desktop');
mkdirSync(state);
const save = (file, value) => writeFileSync(path.join(state, file), JSON.stringify(value));
save('window.json', { schemaVersion: 3, layoutSizes: { vertical: { width: 380, height: 540 } } });
save('companion.json', {
  schemaVersion: 1,
  settings: {
    ...COMPANION_DEFAULTS,
    replyAutoHide: false,
    replyAnimation: false,
    floatEnabled: false,
    glitchEnabled: false,
  },
});
save('first-start.json', { schemaVersion: 1, preloadModels: false });
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'application/json');
  response.end('{"data":[]}');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const env = {
  ...process.env,
  TEMP: folder,
  TMP: folder,
  CAPRI_DESKTOP_VERIFICATION_DIR: folder,
  CAPRI_DESKTOP_VERIFICATION_PORT: String(server.address().port),
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
  CAPRI_DESKTOP_VERIFICATION_ASR: '0',
  CAPRI_DESKTOP_VERIFICATION_VOICE: '0',
};
delete env.ELECTRON_RUN_AS_NODE;
const report = { passed: false, folder, samples: {}, errors: [] };
let application;
try {
  application = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [path.join(root, 'apps/desktop/main.mjs'), '--verification'],
    env,
    timeout: 30000,
  });
  const page = await application.firstWindow();
  page.on('pageerror', (error) => report.errors.push(error.message));
  await page.waitForFunction(() => document.body.dataset.phase === 'ready');
  await application.evaluate(({ BaseWindow }) => {
    const window = BaseWindow.getAllWindows().find((view) =>
      view.webContents?.getURL().endsWith('/index.html'),
    );
    window.center();
    window.showInactive();
    window.webContents.setBackgroundThrottling(false);
    window.webContents.send('capri:event', { type: 'startup-intro.skip' });
    globalThis.replyGeometryWindow = window;
  });
  const toggle = page.locator('#presence-toggle');
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click({ force: true });
  await page.waitForFunction(() => document.body.hasAttribute('data-vertical-portrait'));
  const send = (event) =>
    application.evaluate((_electron, event) => {
      globalThis.replyGeometryWindow.webContents.send('capri:event', event);
    }, event);
  const start = async (turnId, text) => {
    const createdAt = new Date().toISOString();
    const user = {
      id: turnId + '-user',
      turnId,
      role: 'user',
      text,
      createdAt,
      status: 'complete',
    };
    const assistant = {
      id: turnId + '-assistant',
      turnId,
      role: 'assistant',
      text: '',
      createdAt,
      status: 'streaming',
    };
    await send({ type: 'turn.started', turnId, user, assistant, silent: true });
    return assistant;
  };
  const complete = (assistant, text) =>
    send({
      type: 'turn.completed',
      turnId: assistant.turnId,
      assistant: { ...assistant, text, status: 'complete' },
    });
  const watch = async (phase) => {
    const samples = await application.evaluate(async () => {
      const window = globalThis.replyGeometryWindow;
      const readings = [window.getBounds()];
      const record = () => readings.push(window.getBounds());
      window.on('resize', record);
      window.on('move', record);
      try {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return readings;
      } finally {
        window.removeListener('resize', record);
        window.removeListener('move', record);
      }
    });
    report.samples[phase] = [...new Set(samples.map(({ y, height }) => y + '/' + height))];
    assert.equal(report.samples[phase].length, 1, JSON.stringify(report.samples));
    return samples[0];
  };
  const prior = await start('prior', 'What were we discussing?');
  await complete(
    prior,
    'The prior reply fills the normal reply area. We were checking a short portrait window near the layout breakpoint. '.repeat(
      4,
    ),
  );
  await page.waitForFunction(() => innerHeight === 540);
  const full = await watch('prior reply');

  const answer = await start('answer', 'Well');
  await page.locator('#subtitle-state').filter({ hasText: 'THINKING' }).waitFor();
  await wait(220);
  const pending = await watch('thinking before the first token');
  assert.ok(pending.height <= 480, 'The fixture must cross the short-window CSS breakpoint');
  assert.equal(pending.y + pending.height, full.y + full.height);

  await send({ type: 'turn.delta', turnId: answer.turnId, text: 'Sure.' });
  await page.locator('#subtitle-text').filter({ hasText: 'Sure.' }).waitFor();
  await page.waitForFunction(() => innerHeight === 540);
  await watch('streaming short reply');
  await complete(answer, 'Sure.');
  await page.waitForFunction(() => innerHeight < 540);
  await wait(220);
  const settled = await watch('completed short reply');
  assert.equal(settled.y + settled.height, full.y + full.height);
  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await application?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  console.log(JSON.stringify(report));
}

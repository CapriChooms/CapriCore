// SPDX-License-Identifier: GPL-3.0-only
// Hold one panel's data request while exercising other tabs in real Settings.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { _electron as electron } from './sandboxed-electron.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { settingsView } from './settings-view.mjs';

const parent = path.join(root, '.runtime', 'settings-navigation');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'run-'));
const entry = path.join(folder, 'entry.mjs');
writeFileSync(
  entry,
  `import { ipcMain } from 'electron';
const gate = Promise.withResolvers();
globalThis.modelsNavigation = { entered: 0, finished: 0, release: gate.resolve };
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (name, handler) =>
  handle(name, async (event, ...args) => {
    if (name !== 'capri:models-refresh' || !event.senderFrame.url.endsWith('/settings.html'))
      return handler(event, ...args);
    globalThis.modelsNavigation.entered++;
    await gate.promise;
    try {
      return await handler(event, ...args);
    } finally {
      globalThis.modelsNavigation.finished++;
    }
  });
await import(${JSON.stringify(pathToFileURL(path.join(root, 'apps/desktop/main.mjs')).href)});
`,
);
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
let application;
const report = { passed: false, folder, measurements: {}, errors: [] };
try {
  application = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [entry, '--verification'],
    env,
    timeout: 60000,
  });
  const home = await application.firstWindow();
  await home.waitForFunction(() => document.body.dataset.phase === 'ready');
  const page = await settingsView(application, 'general');
  page.on('pageerror', (error) => report.errors.push(error.message));
  const click = (section) =>
    page.evaluate((section) => {
      const start = performance.now();
      document.querySelector('button[data-section="' + section + '"]').click();
      const visible = [...document.querySelectorAll('#companion .preferences-panel')].filter(
        (panel) => !panel.hidden && panel.getClientRects().length > 0,
      );
      return {
        elapsed: performance.now() - start,
        active: document.querySelector('[aria-current="page"]').dataset.section,
        panels: visible.map(({ id }) => id),
        busy: document.querySelector('#companion').getAttribute('aria-busy'),
        inert: visible.some((panel) => panel.inert),
      };
    }, section);
  const models = await click('models');
  assert.equal(models.active, 'models');
  assert.deepEqual(models.panels, ['models-panel']);
  assert.equal(models.busy, 'true');
  assert.equal(models.inert, true);
  report.measurements.modelsClickToSelectionMs = models.elapsed;
  const shapes = await page.locator('#models-panel').evaluate(
    (panel) =>
      [...panel.querySelectorAll('input, select, button')].filter((control) => {
        const bounds = control.getBoundingClientRect();
        return (
          bounds.width > 0 &&
          bounds.height > 0 &&
          getComputedStyle(control).webkitTextFillColor === 'rgba(0, 0, 0, 0)'
        );
      }).length,
  );
  assert.ok(shapes >= 6, 'The waiting panel displays separate placeholders in the control layout');
  report.measurements.placeholders = shapes;
  await page.screenshot({ path: path.join(folder, 'models-loading.png') });

  await application.evaluate(async () => {
    for (let attempt = 0; attempt < 100 && !globalThis.modelsNavigation.entered; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.equal(await application.evaluate(() => globalThis.modelsNavigation.entered), 1);

  const general = await click('general');
  assert.equal(general.active, 'general');
  assert.deepEqual(general.panels, ['general-panel']);
  assert.equal(general.inert, false);
  assert.equal(general.busy, 'false');
  report.measurements.generalClickToSelectionMs = general.elapsed;
  assert.equal((await click('models')).busy, 'true');
  await page.waitForTimeout(150);
  assert.equal(await application.evaluate(() => globalThis.modelsNavigation.entered), 1);
  assert.equal((await click('general')).busy, 'false');
  const focus = page.locator('#general-portrait');
  await focus.focus();
  await application.evaluate(() => globalThis.modelsNavigation.release());
  await application.evaluate(async () => {
    for (let attempt = 0; attempt < 100 && !globalThis.modelsNavigation.finished; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.equal(await application.evaluate(() => globalThis.modelsNavigation.finished), 1);
  await page.waitForTimeout(150);
  assert.equal(await focus.evaluate((node) => node === document.activeElement), true);
  assert.equal(await page.locator('#models-panel').isVisible(), false);
  assert.equal(await page.locator('[data-section="general"]').getAttribute('aria-current'), 'page');

  const teleport = await click('teleport');
  assert.equal(teleport.active, 'teleport');
  assert.deepEqual(teleport.panels, ['companion-settings']);
  assert.equal(teleport.busy, 'false');
  const visibleGroups = () =>
    page
      .locator('#companion-settings [data-companion-group]:visible')
      .evaluateAll((groups) => groups.map((group) => group.dataset.companionGroup));
  assert.deepEqual(await visibleGroups(), [
    'Teleport effects',
    'Drag lightning',
    'Avatar attachment zones',
  ]);
  assert.equal((await click('avatar-skill')).active, 'avatar-skill');
  assert.deepEqual(await visibleGroups(), ['Avatar click reactions']);
  const search = page.locator('#settings-search');
  await search.fill('Teleport travel time');
  const result = page.locator(
    '[data-result-section="teleport"][data-setting-result="teleport-travel-time"]',
  );
  await result.click();
  assert.equal(
    await page.locator('[data-section="teleport"]').getAttribute('aria-current'),
    'page',
  );
  assert.equal(await page.locator('#teleport-travel-time').isVisible(), true);

  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await application?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  console.log(JSON.stringify(report));
}

// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { _electron } from './sandboxed-electron.mjs';
import { environment, initialize, root, runtime } from '../../packages/runtime/src/index.mjs';

const parent = path.join(root, '.runtime/desktop-verification');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'memory-monitor-'));
const report = { folder, checks: [], errors: [] };
const entry = path.join(folder, 'test-main.mjs');
const source = (file) => JSON.stringify(pathToFileURL(path.join(root, file)).href);
writeFileSync(
  entry,
  `
import { app, BrowserWindow, Menu } from 'electron';
import { MemorySampler, memoryUsage } from ${source('packages/runtime/src/hardware/memory.mjs')};
import { CpuSampler } from ${source('apps/desktop/system-resources.mjs')};
import { ProcessLoadSampler } from ${source('apps/desktop/process-load.mjs')};
const visible = new WeakSet();
app.on('browser-window-created', (_, window) => window.webContents.setBackgroundThrottling(false));
BrowserWindow.prototype.show = BrowserWindow.prototype.showInactive = function () { visible.add(this); };
BrowserWindow.prototype.hide = function () { visible.delete(this); };
BrowserWindow.prototype.isVisible = function () { return visible.has(this); };
const fixture = globalThis.monitorFixture = { at: 0, gpuFree: 4, lastFree: null, menu: null };
Menu.prototype.popup = function () { fixture.menu = this.items; };
MemorySampler.prototype.sample = async function () {
  const at = ++fixture.at;
  fixture.lastFree = fixture.gpuFree;
  return {
    sampledAt: at, gpuSampledAt: at,
    ram: memoryUsage(32e9, 1e9),
    gpus: [{ id: 'synthetic', name: 'Synthetic GPU', utilization: 60, temperatureCelsius: 45,
      ...memoryUsage(12e9, fixture.gpuFree * 12e7) }],
  };
};
CpuSampler.prototype.sample = async () => ({ utilization: 21, temperatureCelsius: 44, temperatureSampledAt: 1 });
ProcessLoadSampler.prototype.sample = async () => ({ cpuPercent: 1, ramBytes: 1e9, vramBytes: null });
await import(${source('apps/desktop/main.mjs')});
`,
);
const server = createServer((_request, response) => {
  response.setHeader('content-type', 'application/json');
  response.end('{"data":[]}');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const rt = runtime({
  stateDir: path.join(folder, 'openclaw'),
  workspace: path.join(folder, 'workspace'),
  gatewayPort: port,
});
initialize(rt);
const env = {
  ...environment(rt),
  CAPRI_DESKTOP_VERIFICATION_DIR: folder,
  CAPRI_DESKTOP_VERIFICATION_PORT: String(port),
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
};
delete env.ELECTRON_RUN_AS_NODE;
let application;
try {
  application = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [entry, '--verification'],
    env,
    timeout: 60000,
  });
  application.on('window', (page) => page.on('pageerror', (e) => report.errors.push(e.message)));
  const page = await application.firstWindow();
  await page.waitForFunction(() => document.body.dataset.phase === 'ready', null, {
    timeout: 60000,
  });
  await application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.showInactive();
    window.webContents.setBackgroundThrottling(false);
  });
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(
    () => document.querySelector('[data-memory="RAM"]').getAttribute('role') === 'meter',
  );

  const vramWarning = page.locator('[data-warning-device="VRAM"]');
  const ramWarning = page.locator('[data-warning-device="RAM"]');
  await vramWarning.waitFor();
  await ramWarning.waitFor();
  const warningList = page.locator('#resource-warnings');
  const actionLayout = (warning) =>
    warning.evaluate((row) => {
      const group = row.querySelector('.resource-warning-actions');
      const bounds = group.getBoundingClientRect();
      const boxes = [...group.querySelectorAll('button')].map((button) =>
        button.getBoundingClientRect(),
      );
      return {
        rows: new Set(boxes.map(({ top }) => top)).size,
        height: Math.max(...boxes.map(({ height }) => height)),
        fits: boxes.every(
          ({ left, right, bottom }) =>
            left >= bounds.left && right <= bounds.right + 1 && bottom <= bounds.bottom,
        ),
      };
    });
  for (const warning of [ramWarning, vramWarning]) {
    assert.equal(await warning.locator('.resource-warning-actions button').count(), 4);
    const layout = await actionLayout(warning);
    assert.equal(layout.rows, 1, 'Actions fit on one line at the default width');
    assert.ok(layout.height <= 24 && layout.fits, JSON.stringify(layout));
  }
  await page.screenshot({ path: path.join(folder, 'memory-warning-actions.png') });
  await warningList.evaluate((node) => (node.style.inlineSize = '240px'));
  for (const warning of [ramWarning, vramWarning]) {
    const layout = await actionLayout(warning);
    assert.ok(layout.rows > 1 && layout.fits, JSON.stringify(layout));
  }
  await page.screenshot({ path: path.join(folder, 'memory-warning-actions-narrow.png') });
  await warningList.evaluate((node) => node.style.removeProperty('inline-size'));
  for (const [warning, shortcut, section, selector] of [
    [ramWarning, 'resources', 'resources', '#resource-monitor-title'],
    [vramWarning, 'resources', 'resources', '#resource-monitor-title'],
    [vramWarning, 'local-model', 'models', '#models-choice'],
    [vramWarning, 'model-devices', 'models', '#model-device-language'],
    [vramWarning, 'api', 'api', '#inference-panel'],
  ]) {
    const opened = application.windows().find((view) => view.url().endsWith('/settings.html'));
    const opening = opened
      ? Promise.resolve(opened)
      : application.waitForEvent('window', { timeout: 15000 });
    const action = warning.locator('[data-resource-action="' + shortcut + '"]');
    if (shortcut === 'resources') assert.equal(await action.textContent(), 'Resource monitoring');
    await action.click();
    const settings = await opening;
    await settings.waitForURL('**/settings.html');
    await settings.locator('[data-section="' + section + '"][aria-current="page"]').waitFor();
    await settings.waitForFunction((selector) => {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      return rect && rect.y >= 0 && rect.y < innerHeight;
    }, selector);
    await settings.screenshot({ path: path.join(folder, shortcut + '-shortcut.png') });
    await settings.locator('#settings-window-close').click();
    assert.equal(await warning.isVisible(), true, 'Navigation does not dismiss the warning');
  }
  report.checks.push(
    'RAM and VRAM warnings both open Resource monitoring. The model, device and API links still open the intended controls.',
  );
  await vramWarning.locator('.resource-warning-dismiss').click();
  await vramWarning.waitFor({ state: 'detached' });
  assert.equal(await ramWarning.isVisible(), true);
  await ramWarning.locator('.resource-warning-dismiss').click();
  await ramWarning.waitFor({ state: 'detached' });
  report.checks.push(
    'RAM and VRAM retain independent dismiss controls. Compact buttons fit on one line by default and wrap within narrow warning cards.',
  );
  assert.deepEqual(report.errors, []);
} finally {
  await application?.close();
  await new Promise((resolve) => server.close(resolve));
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify(report));

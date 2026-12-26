// SPDX-License-Identifier: GPL-3.0-only
// Real Settings renderer with an isolated verification profile without external services or camera access.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { _electron } from './sandboxed-electron.mjs';
import { saveSettings, settingsView } from './settings-view.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';

const parent = path.join(root, '.runtime', 'desktop-verification');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'mobile-'));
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
  CAPRI_DESKTOP_VERIFICATION_ROUTER: '0',
};
delete env.ELECTRON_RUN_AS_NODE;
let application;
try {
  application = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [path.join(root, 'apps/desktop/main.mjs'), '--verification'],
    env,
    timeout: 60000,
  });
  const primary = await application.firstWindow();
  await primary.waitForFunction(() => document.body.dataset.phase === 'ready');
  await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((window) => window.webContents.getURL() === 'capri://desktop/index.html')
      .showInactive(),
  );
  const page = await settingsView(application, 'mobile');
  page.setDefaultTimeout(8000);
  const toggle = page.locator('[data-skill="capri.mobile"]');
  const pair = page.locator('#mobile-pair');
  const grants = page.locator('#mobile-grants input');
  const toolbar = primary.locator('[data-skill-button="capri.mobile"]');
  assert.equal(await page.locator('#mobile-panel').isVisible(), true);
  assert.equal(await page.locator('#general-panel #mobile-link').count(), 0);
  assert.equal(await toggle.isChecked(), false);
  assert.equal(await pair.isDisabled(), true);
  assert.equal(await toolbar.isVisible(), false);
  assert.equal(await grants.count(), 7);
  assert.equal(await page.locator('#mobile-grants input:checked').count(), 7);
  assert.equal(await page.locator('#mobile-minimal').isDisabled(), true);
  assert.equal(await page.locator('#mobile-grants input[value="clockAlerts"]').isChecked(), true);
  assert.equal(
    await page.evaluate(async () => {
      try {
        await window.capri.mobile('start', []);
        return false;
      } catch {
        return true;
      }
    }),
    true,
  );
  await toggle.check();
  await page.locator('#settings-apply').waitFor();
  assert.equal(await pair.isDisabled(), true);
  await saveSettings(page);
  await page.waitForSelector('#mobile-pair:enabled');
  assert.equal(await page.locator('[data-skill="capri.telegram"]').isChecked(), false);
  assert.equal(await page.locator('[data-skill="capri.voice-output"]').isChecked(), false);
  await page.locator('#skill-show-button').check();
  await toolbar.waitFor({ state: 'visible' });
  await saveSettings(page);
  assert.equal((await page.evaluate(() => window.capri.mobile('status'))).active, false);
  assert.equal(await page.locator('#mobile-network').count(), 0);
  assert.match(await page.locator('#mobile-state').textContent(), /capri-core\.com/);
  assert.doesNotMatch(
    await page.locator('#mobile-link').textContent(),
    /Tailscale|Wi-Fi|caprirelay/i,
  );
  assert.equal(await page.locator('#mobile-grants input:checked').count(), 7);
  await page.locator('#mobile-minimal').click();
  assert.equal(await page.locator('#mobile-grants input:checked').count(), 0);
  assert.equal(await page.locator('#mobile-minimal').getAttribute('aria-pressed'), 'true');
  await page.locator('#mobile-all').click();
  assert.equal(await page.locator('#mobile-grants input:checked').count(), 7);
  await grants.first().uncheck();
  assert.equal(await page.locator('#mobile-all').getAttribute('aria-pressed'), 'false');
  await page.locator('[data-section="general"]').click();
  await page.locator('#general-panel').waitFor();
  await page.locator('[data-section="mobile"]').click();
  await page.waitForSelector('#mobile-pair:enabled');
  assert.equal(await grants.first().isChecked(), false);
  assert.equal(await page.locator('#mobile-grants input:checked').count(), 6);
  await page.locator('#settings-guide-open').click();
  await page.locator('dialog.settings-guide[open]').waitFor();
  await page.keyboard.press('Escape');
  await toggle.uncheck();
  await saveSettings(page);
  await page.waitForSelector('#mobile-pair:disabled');
  assert.equal(await page.locator('#mobile-grants input:checked').count(), 7);
  await toggle.check();
  await saveSettings(page);
  await page.waitForSelector('#mobile-pair:enabled');
  assert.deepEqual(await page.evaluate(() => window.capri.mobile('status')), {
    active: false,
    opening: false,
    paired: false,
    grants: [],
  });
  console.log(
    'Mobile Settings: opt-in, IPC gate, toolbar, hosted relay, permissions, navigation, guide and reset passed.',
  );
} finally {
  await application?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

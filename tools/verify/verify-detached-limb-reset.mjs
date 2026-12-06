// SPDX-License-Identifier: GPL-3.0-only
// An isolated companion profile and real detached renderer with no models or physical input.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { _electron } from './sandboxed-electron.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { COMPANION_DEFAULTS } from '../../apps/desktop/companion-settings.mjs';
import { settingsView, saveSettings } from './settings-view.mjs';

const parent = path.join(root, '.runtime/detached-limb-reset');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'run-'));
console.log(folder);
const state = path.join(folder, 'desktop');
mkdirSync(state);
writeFileSync(
  path.join(state, 'companion.json'),
  JSON.stringify({
    schemaVersion: 1,
    settings: {
      ...COMPANION_DEFAULTS,
      floatEnabled: false,
      glitchEnabled: false,
      avatarColors: {
        enabled: true,
        greenBody: '#00f83e',
        redBody: '#ffe000',
        hair: '#fb0032',
      },
    },
  }),
);
writeFileSync(
  path.join(state, 'first-start.json'),
  JSON.stringify({
    schemaVersion: 1,
    preloadModels: false,
  }),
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
let app;
const report = { folder, passed: false, checks: [] };

async function legInks(screenshot) {
  const image = await loadImage(screenshot);
  const context = createCanvas(image.width, image.height).getContext('2d');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(
    0,
    Math.floor(image.height * 0.65),
    image.width,
    Math.floor(image.height * 0.3),
  );
  let red = 0;
  let yellow = 0;
  for (let index = 0; index < data.length; index += 4) {
    const r = data[index],
      g = data[index + 1],
      b = data[index + 2];
    if (data[index + 3] <= 220 || r <= 130) continue;
    if (g > r * 0.78 && b < 60) yellow++;
    if (g < r * 0.18 && b < r * 0.44) red++;
  }
  return { red, yellow };
}

try {
  app = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [path.join(root, 'apps/desktop/main.mjs'), '--verification'],
    env,
    timeout: 30000,
  });
  const main = await app.firstWindow();
  await main.waitForFunction(() => document.body.dataset.phase === 'ready');
  await app.evaluate(({ BrowserWindow }) => {
    const owner = BrowserWindow.getAllWindows().find(
      (w) => w.webContents.getURL() === 'capri://desktop/index.html',
    );
    owner.center();
    owner.showInactive();
    owner.webContents.send('capri:event', { type: 'startup-intro.skip' });
  });
  await main.emulateMedia({ reducedMotion: 'no-preference' });
  await main.evaluate(() => {
    const portrait = document.querySelector('#presence-toggle');
    if (portrait.getAttribute('aria-pressed') !== 'true') portrait.click();
  });
  await main.waitForFunction(() => document.body.dataset.presence === 'portrait');
  await main.waitForFunction(() => !document.querySelector('#avatar-detach').disabled);
  await main.evaluate(() =>
    window.capri.windowAction('leave-frame', window.capriAvatarDepartureGeometry()),
  );
  let detached;
  for (let attempt = 0; attempt < 100 && !detached; attempt++) {
    detached = app.windows().find((page) => page.url() === 'capri://desktop/avatar-detach.html');
    if (!detached) await main.waitForTimeout(100);
  }
  assert.ok(detached);
  await detached.emulateMedia({ reducedMotion: 'no-preference' });
  await detached.waitForFunction(
    () =>
      !document.querySelector('#parked-avatar').hidden &&
      document.querySelector('#teleport-effect').hidden,
  );
  const url = 'capri://desktop/sprites/pose-dock-right.png';
  await detached.evaluate((url) => {
    return window.capriAvatarDetach.setFrame({
      url,
      point: { x: 330, y: 320, scale: 360 },
      dock: 'right',
    });
  }, url);
  const tinted = url + '?c=00f83effe000fb0032';
  const visual = detached.locator('.avatar-pose-stage');
  const snapshot = () =>
    detached.evaluate(() => ({
      pose: document.querySelector('#parked-avatar').dataset.poseFrame,
      sprite: document.querySelector('#parked-avatar img').currentSrc,
      limbs: [...document.querySelectorAll('.avatar-pose-motion[data-active] image')].map((node) =>
        node.getAttribute('href'),
      ),
    }));
  await detached.waitForFunction((tinted) => {
    const image = document.querySelector('#parked-avatar img');
    return image.currentSrc === tinted && image.complete && image.naturalWidth > 0;
  }, tinted);
  const before = await snapshot();
  assert.equal(before.pose, 'pose-dock-right');
  assert.deepEqual(before.limbs, [tinted]);
  const customInk = await legInks(
    await visual.screenshot({ path: path.join(folder, 'custom.png'), omitBackground: true }),
  );
  assert.ok(customInk.yellow > 100, JSON.stringify(customInk));
  const settings = await settingsView(app, 'appearance');
  await settings.locator('#avatar-colors-reset').evaluate((button) => button.click());
  await detached.waitForFunction((url) => {
    const image = document.querySelector('#parked-avatar img');
    return image.currentSrc === url && image.complete && image.naturalWidth > 0;
  }, url);
  await detached.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const restoredInk = await legInks(
    await visual.screenshot({ path: path.join(folder, 'reset.png'), omitBackground: true }),
  );
  const after = await snapshot();
  report.checks.push({ before, after, customInk, restoredInk });
  assert.equal(after.pose, before.pose);
  assert.deepEqual(after.limbs, [url]);
  assert.ok(restoredInk.red > 100 && restoredInk.yellow === 0, JSON.stringify(restoredInk));
  await saveSettings(settings);
  assert.equal(
    (await main.evaluate(async () => (await window.capri.bootstrap()).companion.avatarColors))
      .enabled,
    false,
  );
  report.passed = true;
} finally {
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
  await app?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  console.log(JSON.stringify(report));
}

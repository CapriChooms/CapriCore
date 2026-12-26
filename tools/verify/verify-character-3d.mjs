// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron } from './sandboxed-electron.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { settingsView } from './settings-view.mjs';

const folder = path.join(root, '.runtime/character-3d-benchmark');
mkdirSync(folder, { recursive: true });
const run = mkdtempSync(path.join(folder, 'run-'));
const entry = JSON.parse(
  readFileSync(path.join(root, 'packages/characters/local-johnny.json'), 'utf8'),
);
const report = { cpu: cpus()[0].model, pack: entry.revisions[0].revision, scenes: {}, errors: [] };
const server = createServer(async (request, response) => {
  for await (const chunk of request) void chunk;
  if (!request.url.endsWith('/chat/completions')) {
    response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"data":[]}');
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  await delay(1200);
  for (const text of ['Testing a real dialogue turn. ', 'Johnny is responding on the desktop.']) {
    response.write('data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\n\n');
    await delay(1200);
  }
  response.end('data: [DONE]\n\n');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const env = {
  ...process.env,
  CAPRI_DESKTOP_VERIFICATION_DIR: run,
  CAPRI_DESKTOP_VERIFICATION_PORT: String(server.address().port),
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
  CAPRI_DESKTOP_VERIFICATION_CHARACTERS: '1',
  CAPRI_DESKTOP_VERIFICATION_ASR: '0',
  CAPRI_DESKTOP_VERIFICATION_VOICE: '0',
};
delete env.ELECTRON_RUN_AS_NODE;
const require = createRequire(import.meta.url);
let app;

async function capture(page, name) {
  // Read the composited GPU drawing buffer before Chromium presents and clears it.
  const png = await page.locator('canvas.character-mesh').evaluate((canvas) => {
    const gl = canvas.getContext('webgl2');
    return new Promise((resolve) => {
      const draw = gl.drawElements.bind(gl);
      gl.drawElements = (...args) => {
        draw(...args);
        queueMicrotask(() => {
          gl.drawElements = draw;
          resolve(canvas.toDataURL('image/png').split(',')[1]);
        });
      };
    });
  });
  writeFileSync(path.join(run, name + '.png'), Buffer.from(png, 'base64'));
}

async function measure(page, name, during) {
  const canvas = page.locator('canvas.character-mesh');
  const pids = await app.evaluate(({ app }) => app.getAppMetrics().map((process) => process.pid));
  const first = Number(await canvas.getAttribute('data-frames')),
    start = performance.now();
  const monitor = promisify(execFile)(
    'powershell.exe',
    [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(import.meta.dirname, 'measure-character-gpu.ps1'),
      pids.join(','),
    ],
    { windowsHide: true, timeout: 60000 },
  );
  const [{ stdout }] = await Promise.all([monitor, during?.()]);
  const samples = JSON.parse(stdout);
  const fps =
    ((Number(await canvas.getAttribute('data-frames')) - first) * 1000) /
    (performance.now() - start);
  const maxima = Object.fromEntries(
    Object.keys(samples[0]).map((key) => [key, Math.max(...samples.map((sample) => sample[key]))]),
  );
  report.scenes[name] = { fps, maxima, samples };
  console.log(name, { fps, ...maxima });
  assert.ok(
    maxima.cpuPercent <= 10 &&
      maxima.gpuPercent <= 10 &&
      maxima.ramMiB * 2 ** 20 <= 2e9 &&
      maxima.vramMiB * 2 ** 20 <= 1e9,
    'Resource budget exceeded',
  );
  assert.ok(fps >= 12, 'Effective frame rate below 12 FPS');
}

try {
  app = await _electron.launch({
    executablePath: require('electron'),
    args: [path.join(root, 'apps/desktop/main.mjs'), '--verification'],
    env,
  });
  app.on('window', (page) => page.on('pageerror', (error) => report.errors.push(error.message)));
  const home = await app.firstWindow();
  await home.waitForSelector('body[data-initialized="true"]');
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((w) => w.webContents.getURL().endsWith('/index.html'))
      .showInactive(),
  );
  const settings = await settingsView(app, 'characters');
  await settings
    .locator('.character-slide')
    .filter({ hasText: 'Johnny Silverhand · 3D' })
    .evaluate((button) => button.click());
  const action = settings.locator('[data-character-action="install"]');
  await action.click();
  await settings.locator('#confirmation-dialog[open] [data-choice="confirm"]').click();
  await home.waitForSelector('#sprite-region.mesh-ready', { timeout: 60000 });
  const option = (id) => settings.locator('[data-mesh-option="' + id + '"]');
  report.gpu = await home.locator('canvas.character-mesh').evaluate((canvas) => {
    const gl = canvas.getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
  const lighting = settings.locator('.character-lighting');
  await lighting.locator('summary').click();
  const lightPreview = lighting.locator('.character-light-preview');
  await lightPreview.scrollIntoViewIfNeeded();
  const geometry = {};
  for (const level of ['high', 'medium', 'low']) {
    await option('quality').selectOption(level);
    const loaded = `canvas.character-mesh[data-quality="${level}"]`;
    await Promise.all([home.waitForSelector(loaded), lightPreview.locator(loaded).waitFor()]);
    geometry[level] = await lightPreview.locator(loaded).evaluate((canvas) => ({
      triangles: Number(canvas.dataset.triangles),
      atlas: canvas.dataset.atlas,
    }));
  }
  report.geometry = geometry;
  for (const [level, ratio, size] of [
    ['high', 1, 2048],
    ['medium', 0.5, 1024],
    ['low', 0.25, 512],
  ]) {
    assert.ok(Math.abs(geometry[level].triangles / geometry.high.triangles - ratio) < 0.01);
    assert.equal(geometry[level].atlas, size + 'x' + size);
  }
  await option('preset').selectOption('neon');
  assert.equal(await option('lightCount').inputValue(), '2');
  await option('lightCount').selectOption('4');
  await option('selectedLight').selectOption({ label: '3' });
  for (const [id, value] of [
    ['color', '#00ff9a'],
    ['x', '2.5'],
    ['brightness', '1.35'],
  ]) {
    await option(id).evaluate((input, value) => {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
  }
  assert.equal(await option('preset').inputValue(), 'custom');
  const readScene = async () =>
    (await import('./character-mesh-options.mjs')).meshOptions().lighting;
  const custom = await settings.evaluate(readScene);
  assert.deepEqual(custom.lights[2], { x: 2.5, y: 2, z: -1, color: '#00ff9a', brightness: 1.35 });
  assert.deepEqual(await home.evaluate(readScene), custom);
  await option('preset').selectOption('moonlight');
  await lighting.screenshot({ path: path.join(run, 'lighting-editor.png') });
  await option('preset').selectOption('studio');
  assert.equal(await option('lightCount').inputValue(), '0');
  await lighting.locator('summary').click();
  await lightPreview.locator('canvas').waitFor({ state: 'detached' });
  await option('quality').selectOption('low');
  await option('fps').selectOption('12');
  await delay(600);
  const low = await home.locator('canvas.character-mesh').evaluate((c) => c.width);
  await option('quality').selectOption('high');
  await option('fps').selectOption('30');
  await home.waitForFunction(
    (low) => document.querySelector('canvas.character-mesh').width > low,
    low,
  );
  await capture(home, 'johnny-neutral');
  await option('glasses').check();
  await option('guitar').check();
  await home.waitForSelector('canvas[data-motion="guitar"]');
  await delay(600);
  await capture(home, 'johnny-guitar-aviators');
  await measure(home, 'guitarHigh30');
  await option('quality').selectOption('medium');
  await option('fps').selectOption('24');
  await option('glasses').uncheck();
  await option('guitar').uncheck();
  await settings.locator('#settings-window-close').evaluate((button) => button.click());
  await home.locator('#avatar-detach').click({ force: true });
  await home.waitForSelector('body[data-avatar-detach="detached"]');
  await home.waitForSelector('#sprite-region:not(.mesh-ready) canvas.character-mesh[hidden]', {
    state: 'attached',
  });
  const desktop = app.windows().find((page) => page.url().endsWith('/avatar-detach.html'));
  assert.ok(desktop);
  await desktop.waitForSelector('.mesh-ready', { timeout: 60000 });
  assert.deepEqual(await desktop.evaluate(readScene), { ambient: 1, lights: [] });
  await delay(700);
  await capture(desktop, 'johnny-desktop');
  await home.waitForSelector('body[data-phase="ready"]');
  await measure(desktop, 'dialogueMedium24', async () => {
    const reply = home.evaluate(() =>
      capri.send({ id: crypto.randomUUID(), text: 'Hello Johnny.' }),
    );
    await desktop.waitForSelector('canvas[data-motion="think"]');
    await desktop.waitForSelector('canvas[data-motion="talk"]');
    await reply;
    await desktop.waitForSelector('canvas[data-motion="idle"]');
  });
  await home.locator('#avatar-detach').click({ force: true });
  await home.waitForSelector('body[data-avatar-detach="attached"] #sprite-region.mesh-ready', {
    timeout: 60000,
  });
  assert.equal(await home.locator('canvas.character-mesh').getAttribute('data-quality'), 'medium');

  if (process.env.CAPRI_VERIFY_WEBGL_RECOVERY === '1') {
    const canvas = home.locator('#sprite-region canvas.character-mesh');
    const exposed = await canvas.evaluate((element) => {
      const extension = element.getContext('webgl2').getExtension('WEBGL_lose_context');
      if (!extension) return false;
      globalThis.restoreTestMeshContext = () => extension.restoreContext();
      extension.loseContext();
      return true;
    });
    assert.ok(exposed, 'This WebGL runtime must support explicit context loss for this check');
    await home.waitForSelector('#sprite-region:not(.mesh-ready) canvas.character-mesh[hidden]', {
      state: 'attached',
    });
    await home.evaluate(() => {
      globalThis.restoreTestMeshContext();
      delete globalThis.restoreTestMeshContext;
    });
    await home.waitForSelector(
      '#sprite-region.mesh-ready canvas.character-mesh[data-quality="medium"]',
      {
        timeout: 60000,
      },
    );
    report.webglRecovered = true;
  }
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.failure = error.message;
  const companion = app?.windows().find((page) => page.url().endsWith('/index.html'));
  if (companion) {
    report.renderer = await companion
      .evaluate(() => ({
        body: { ...document.body.dataset },
        mesh: { ...document.querySelector('canvas.character-mesh')?.dataset },
      }))
      .catch(() => null);
  }
  throw error;
} finally {
  writeFileSync(path.join(run, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(path.join(run, 'report.json'));
  if (app) await app.close();
  await new Promise((resolve) => server.close(resolve));
}

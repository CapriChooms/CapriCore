// SPDX-License-Identifier: GPL-3.0-only
// Send synthetic reply events to the real portrait window without starting a model.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { _electron as electron } from './sandboxed-electron.mjs';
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
const forcedScale = process.argv.includes('--dpi=150');
const report = { passed: false, folder, forcedScale, samples: {}, errors: [] };
let application;
try {
  application = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [
      ...(forcedScale ? ['--force-device-scale-factor=1.5'] : []),
      path.join(root, 'apps/desktop/main.mjs'),
      '--verification',
    ],
    env,
    timeout: 30000,
  });
  const page = await application.firstWindow();
  page.on('pageerror', (error) => report.errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') report.errors.push(message.text());
  });
  await page
    .waitForFunction(() => document.body.dataset.phase === 'ready')
    .catch(async (error) => {
      report.bootState = await page.evaluate(() => ({
        url: location.href,
        dataset: { ...document.body.dataset },
        status: document.getElementById('connection-status')?.textContent,
      }));
      throw error;
    });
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
  await page.emulateMedia({ reducedMotion: 'no-preference' });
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
  const watch = async (phase, action, toggle = null) => {
    await application.evaluate(() => {
      const window = globalThis.replyGeometryWindow;
      const readings = [window.getContentBounds()];
      const record = () => readings.push(window.getContentBounds());
      window.on('resize', record);
      window.on('move', record);
      globalThis.stopReplyBounds = () => {
        record();
        window.removeListener('resize', record);
        window.removeListener('move', record);
        return readings;
      };
    });
    if (action) await action();
    const frames = await page.evaluate(async (toggle) => {
      const byId = (id) => document.getElementById(id);
      const slot = byId('reply-slot');
      const stage = byId('subtitle-stage');
      const portrait = byId('portrait-panel');
      const composer = byId('input-dock');
      const readings = [];
      const read = () => {
        const { top, bottom } = portrait.getBoundingClientRect();
        return {
          viewport: innerHeight,
          portrait: [screenY + top, screenY + bottom].map((x) => Math.round(x)),
          composer: Math.round(screenY + composer.getBoundingClientRect().bottom),
          slot: Math.round(slot.getBoundingClientRect().height),
          toolbarGap: Math.round(
            stage.getBoundingClientRect().top -
              byId('quick-actions').getBoundingClientRect().bottom,
          ),
          opacity: slot.hidden ? 0 : Number(getComputedStyle(stage).opacity),
          hidden: slot.hidden,
          focus: document.activeElement.id,
        };
      };
      readings.push(read());
      if (toggle) byId(toggle === 'reveal' ? 'subtitle-reveal' : 'subtitle-collapse').click();
      const start = performance.now();
      await new Promise((resolve) => {
        function frame(time) {
          const sample = read();
          readings.push(sample);
          if (toggle === 'reverse' && sample.slot < readings[0].slot - 8) {
            toggle = null;
            byId('subtitle-reveal').click();
          }
          if (time - start < 600) requestAnimationFrame(frame);
          else resolve();
        }
        requestAnimationFrame(frame);
      });
      return readings;
    }, toggle);
    const bounds = await application.evaluate(() => globalThis.stopReplyBounds());
    const unique = (values) =>
      [...new Set(values.map((value) => JSON.stringify(value)))].map(JSON.parse);
    report.samples[phase] = {
      bounds: unique(bounds),
      viewport: unique(frames.map(({ viewport }) => viewport)),
      portrait: unique(frames.map(({ portrait }) => portrait)),
      composer: unique(frames.map(({ composer }) => composer)),
      slot: unique(frames.map(({ slot }) => slot)),
      opacitySteps: unique(frames.map(({ opacity }) => opacity)).length,
    };
    const sample = report.samples[phase];
    assert.deepEqual(sample.bounds, [bounds[0]], phase);
    assert.deepEqual(sample.viewport, [frames[0].viewport], phase);
    assert.deepEqual(sample.portrait, [frames[0].portrait], phase);
    assert.deepEqual(sample.composer, [frames[0].composer], phase);
    return frames;
  };
  const prior = await start('prior', 'What were we discussing?');
  await complete(
    prior,
    'The prior reply fills the normal reply area. We were checking a short portrait window near the layout breakpoint. '.repeat(
      4,
    ),
  );
  await page.waitForFunction(() => document.getElementById('reply-slot').offsetHeight === 148);
  // The host can still be applying its first resource-monitor sample after the
  // fixture has received a reply. Establish the baseline after startup settles.
  await wait(180);
  const [full] = await watch('prior reply');

  let answer;
  const thinking = await watch('thinking before the first token', async () => {
    answer = await start('answer', 'Well');
  });
  await page.locator('#subtitle-state').filter({ hasText: 'THINKING' }).waitFor();
  assert.equal(thinking.at(-1).slot, full.slot);
  assert.deepEqual(thinking.at(-1).portrait, full.portrait);

  const streaming = await watch('streaming short reply', () =>
    send({ type: 'turn.delta', turnId: answer.turnId, text: 'Sure.' }),
  );
  await page.locator('#subtitle-text').filter({ hasText: 'Sure.' }).waitFor();
  assert.equal(streaming.at(-1).slot, full.slot);
  const settled = await watch('completed short reply', () => complete(answer, 'Sure.'));
  assert.equal(settled.at(-1).slot, full.slot);
  assert.ok(full.toolbarGap >= 0 && full.toolbarGap <= 6, `toolbar gap ${full.toolbarGap}px`);
  assert.deepEqual(settled.at(-1).portrait, full.portrait);

  for (const animated of [false, true]) {
    if (animated) {
      await send({
        type: 'companion.settings',
        settings: {
          ...COMPANION_DEFAULTS,
          replyAutoHide: false,
          floatEnabled: false,
          glitchEnabled: false,
          replyAnimation: true,
        },
      });
      await wait(100);
    }
    for (const toggleReply of ['collapse', 'reveal', ...(animated ? ['reverse'] : [])]) {
      const phase = `${animated ? 'animated' : 'instant'} ${toggleReply}`;
      const frames = await watch(phase, null, toggleReply);
      const hidden = toggleReply === 'collapse';
      assert.equal(frames.at(-1).hidden, hidden, phase);
      assert.equal(frames.at(-1).focus, hidden ? 'subtitle-reveal' : 'subtitle-collapse', phase);
      assert.ok(report.samples[phase].slot.length >= (animated ? 4 : 2), phase);
      assert.equal(
        frames.some(({ opacity }) => opacity > 0.1 && opacity < 0.9),
        animated,
        phase,
      );
    }
  }
  const grip = await page.locator('#subtitle-resize').boundingBox();
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 34, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => document.getElementById('reply-slot').offsetHeight === 182);
  assert.equal(
    (await page.evaluate(() => window.capri.bootstrap())).companion.replyBubbleHeight,
    182,
  );
  const [resized] = await watch('resized with the mouse');
  assert.deepEqual(
    report.samples['resized with the mouse'].bounds,
    report.samples['prior reply'].bounds,
  );
  assert.equal(resized.toolbarGap, full.toolbarGap);

  const compact = await start('compact', 'Show a long reply in the smallest bubble');
  await complete(compact, 'The reply is long enough to make scrolling necessary. '.repeat(6));
  await page.evaluate(() => window.capri.setReplyBubbleHeight(88));
  await page.waitForFunction(() => document.getElementById('reply-slot').offsetHeight === 88);
  const scrollGeometry = await page.evaluate(() => {
    const frame = document.getElementById('subtitle-frame');
    const contour = frame.querySelector(':scope > .panel-frame');
    const scroll = document.getElementById('subtitle-scroll');
    const edges = (element) => {
      const { top, bottom } = element.getBoundingClientRect();
      return [top, bottom];
    };
    const before = edges(contour);
    scroll.scrollTop = scroll.scrollHeight;
    return { before, after: edges(contour), frame: edges(frame), scrolled: scroll.scrollTop };
  });
  assert.ok(scrollGeometry.scrolled > 0);
  assert.deepEqual(scrollGeometry.before, scrollGeometry.frame);
  assert.deepEqual(scrollGeometry.after, scrollGeometry.frame);
  report.compactScroll = scrollGeometry;
  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await application?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  console.log(JSON.stringify(report));
}

// SPDX-License-Identifier: GPL-3.0-only
/** Resource chart pointer/keyboard and layout checks in an isolated production Settings window. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { _electron } from './sandboxed-electron.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { settingsView } from './settings-view.mjs';

const parent = path.join(root, '.runtime', 'resource-monitor-layout');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'run-'));
const temporary = path.join(folder, 'tmp');
mkdirSync(temporary);
const GiB = 1024 ** 3;
const details = [
  {
    id: 'desktop',
    bytes: GiB,
    count: 12,
    processes: Array.from({ length: 12 }, (_, index) => ({
      pid: 1000 + index,
      name: 'Capri-renderer-process-' + index + '.exe',
      bytes: GiB / 12,
      resident: GiB / 10,
    })),
  },
  ...['gateway', 'llm', 'asr', 'tts'].map((id, index) => ({
    id,
    bytes: GiB * (index + 1),
    count: 1,
    processes: [{ pid: 2000 + index, name: id + '-worker.exe', bytes: GiB * (index + 1) }],
  })),
  ...['llama', 'speech-utils', 'chess', 'helpers'].map((id, index) => ({
    id,
    bytes: GiB / 4,
    count: 1,
    processes: [{ pid: 3000 + index, name: id + '-worker.exe', bytes: GiB / 4 }],
  })),
];
const chart = {
  id: 'fixture-ram',
  totalBytes: GiB * 32,
  usedBytes: GiB * 20,
  capriBytes: GiB * 12,
  coverage: 'measured',
  details,
  segments: [
    { id: 'system', bytes: GiB * 8 },
    ...details.map(({ id, bytes }) => ({ id, bytes })),
    { id: 'available', bytes: GiB * 12 },
  ],
};
const snapshot = {
  platform: 'win32',
  ram: chart,
  vram: [{ ...chart, id: 'fixture-gpu', name: 'Fixture graphics adapter' }],
};
const entry = path.join(folder, 'main.mjs');
writeFileSync(
  entry,
  `import { ResourceMonitor } from ${JSON.stringify(pathToFileURL(path.join(root, 'apps/desktop/resource-monitor.mjs')).href)};
globalThis.resourceLayoutReads = 0;
ResourceMonitor.prototype.read = async function () {
  globalThis.resourceLayoutReads++;
  return { ...${JSON.stringify(snapshot)}, sampledAt: Date.now() };
};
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
  TEMP: temporary,
  TMP: temporary,
  CAPRI_DESKTOP_VERIFICATION_DIR: folder,
  CAPRI_DESKTOP_VERIFICATION_PORT: String(server.address().port),
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
  CAPRI_DESKTOP_VERIFICATION_ASR: '0',
  CAPRI_DESKTOP_VERIFICATION_VOICE: '0',
};
delete env.ELECTRON_RUN_AS_NODE;
const report = { passed: false, checks: [], layouts: [], errors: [], folder };
let application;
try {
  application = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [entry, '--verification'],
    env,
    timeout: 60000,
  });
  const main = await application.firstWindow();
  await main.waitForFunction(() => document.body.dataset.phase === 'ready');
  const page = await settingsView(application, 'resources');
  page.on('pageerror', (error) => report.errors.push(error.message));
  await page.waitForSelector('[data-memory="RAM"] .resource-legend-row[data-segment="desktop"]');
  for (const pool of ['RAM', 'VRAM']) {
    const card = page.locator('[data-memory="' + pool + '"]');
    const order = await card
      .locator('.resource-legend-row')
      .evaluateAll((rows) => rows.slice(0, 3).map((row) => row.dataset.segment));
    assert.deepEqual(order, ['system', 'desktop', 'tts']);
    // All Capri processes, including TTS. The system slice is excluded.
    assert.match(await card.locator('[data-resource-total="capri"] strong').innerText(), /^12\D/);
    assert.match(
      await card
        .locator('.resource-legend-row[data-segment="tts"] .resource-legend-value')
        .innerText(),
      /^4\D/,
    );
  }
  const resize = (width) =>
    application.evaluate(({ BrowserWindow }, width) => {
      const window = BrowserWindow.getAllWindows().find((window) =>
        window.webContents.getURL().endsWith('/settings.html'),
      );
      window.setMinimumSize(0, 0);
      window.setContentSize(width, 980);
      window.show();
      window.focus();
    }, width);
  const language = async (locale) => {
    await main.evaluate(async (locale) => {
      const state = await window.capri.bootstrap();
      await window.capri.setLanguages({ ...state.languages, interface: locale });
    }, locale);
    await page.waitForFunction((locale) => document.documentElement.lang === locale, locale);
    const reads = await application.evaluate(() => globalThis.resourceLayoutReads);
    for (let attempt = 0; attempt < 50; attempt++) {
      if ((await application.evaluate(() => globalThis.resourceLayoutReads)) > reads) break;
      await page.waitForTimeout(100);
    }
    assert.ok((await application.evaluate(() => globalThis.resourceLayoutReads)) > reads);
  };
  const ram = page.locator('[data-memory="RAM"]');
  const panel = ram.locator('.resource-details');
  const legend = ram.locator('.resource-legend');
  const position = () =>
    ram.evaluate((card) => {
      const outer = card.getBoundingClientRect();
      const detail = card.querySelector('.resource-details');
      const legend = card.querySelector('.resource-legend').getBoundingClientRect();
      return {
        legendTop: legend.top - outer.top,
        legendWidth: legend.width,
        detailsHeight: detail.getBoundingClientRect().height,
        cardWidth: outer.width,
        detailsFits: detail.scrollWidth <= detail.clientWidth + 1,
        cardFits: card.scrollWidth <= card.clientWidth + 1,
      };
    });
  const stable = async (before) => {
    const after = await position();
    assert.ok(
      Math.abs(after.legendTop - before.legendTop) < 0.5,
      JSON.stringify({ before, after }),
    );
    assert.ok(Math.abs(after.detailsHeight - before.detailsHeight) < 0.5);
    assert.ok(after.detailsFits && after.cardFits, JSON.stringify(after));
    return after;
  };
  const pointerOutline = async (locator) => {
    const state = await locator.evaluate((node) => ({
      focused: node === document.activeElement,
      focusVisible: node.matches(':focus-visible'),
      outline: getComputedStyle(node).outlineStyle,
      boxShadow: getComputedStyle(node).boxShadow,
      feedbackAnimations: node
        .getAnimations()
        .filter((animation) => animation.id === 'capri-button-feedback').length,
    }));
    assert.equal(state.outline, 'none', JSON.stringify(state));
    assert.equal(state.boxShadow, 'none', JSON.stringify(state));
    assert.equal(state.feedbackAnimations, 0, JSON.stringify(state));
    return state;
  };
  const arcPoint = async (key) => {
    await ram.locator('.resource-ring').scrollIntoViewIfNeeded();
    return ram.locator(`circle[data-segment="${key}"]`).evaluate((arc) => {
      const length = Number(arc.getAttribute('stroke-dasharray').split(' ')[0]);
      const offset = Number(arc.getAttribute('stroke-dashoffset')) || 0;
      const angle = (2 * Math.PI * (length / 2 - offset)) / 100;
      const rect = arc.ownerSVGElement.getBoundingClientRect();
      const radius = Number(arc.getAttribute('r'));
      return {
        x: rect.left + (rect.width * (110 + radius * Math.sin(angle))) / 220,
        y: rect.top + (rect.height * (110 - radius * Math.cos(angle))) / 220,
      };
    });
  };
  await resize(1120);
  await language('en');
  const base = await position();
  for (const key of ['system', 'desktop', 'llm', 'asr', 'occupied']) {
    await page.mouse.move(15, 15);
    const point = await arcPoint(key);
    await page.mouse.move(point.x, point.y);
    const hit = await page.evaluate(({ x, y }) => {
      const node = document.elementFromPoint(x, y);
      return {
        tag: node?.tagName,
        segment: node?.dataset.segment,
        className: node?.getAttribute('class'),
      };
    }, point);
    assert.equal(hit.segment, key, JSON.stringify({ key, point, hit }));
    await page.waitForSelector(`[data-memory="RAM"] .resource-details[data-segment="${key}"]`, {
      timeout: 3000,
    });
    await stable(base);
    await page.mouse.click(point.x, point.y);
    assert.equal(await panel.getAttribute('data-pinned'), '');
    await pointerOutline(ram.locator(`circle[data-segment="${key}"]`));
    await stable(base);
  }
  report.checks.push(
    'Actual pointer hit testing and clicking SVG arcs has no square focus outline; legend position stays fixed.',
  );
  await page.mouse.move(15, 15);
  const gap = (previous, next, positions) =>
    ram.locator('.resource-ring svg').evaluate(
      (svg, { previous, next, positions }) => {
        const leading = svg.querySelector(`circle[data-segment="${previous}"]`);
        const trailing = svg.querySelector(`circle[data-segment="${next}"]`);
        const length = Number(leading.getAttribute('stroke-dasharray').split(' ')[0]);
        const gapStart = length - Number(leading.getAttribute('stroke-dashoffset'));
        const nextStart = -Number(trailing.getAttribute('stroke-dashoffset'));
        const gapEnd = nextStart < gapStart ? nextStart + 100 : nextStart;
        const selection = () =>
          svg.closest('.resource-card').querySelector('.resource-details').dataset.segment;
        svg.dispatchEvent(new PointerEvent('pointerleave'));
        const selected = positions.map((fraction) => {
          const angle = (2 * Math.PI * (gapStart + (gapEnd - gapStart) * fraction)) / 100;
          const point = new DOMPoint(
            110 + 83 * Math.sin(angle),
            110 - 83 * Math.cos(angle),
          ).matrixTransform(svg.getScreenCTM());
          svg.dispatchEvent(
            new PointerEvent('pointermove', { clientX: point.x, clientY: point.y }),
          );
          return selection();
        });
        svg.dispatchEvent(new PointerEvent('pointerleave'));
        return selected;
      },
      { previous, next, positions },
    );
  for (const [previous, next] of [
    ['desktop', 'tts'],
    ['tts', 'gateway'],
    ['available', 'system'],
  ]) {
    assert.deepEqual(await gap(previous, next, [0.25, 0.51, 0.49, 1.1]), [
      previous,
      previous,
      previous,
      next,
    ]);
    assert.deepEqual(await gap(previous, next, [0.75, 0.49, 0.51, -0.1]), [
      next,
      next,
      next,
      previous,
    ]);
  }
  await stable(base);
  report.checks.push(
    'Gaps pick the nearest sector and retain it around the midpoint, including across noon.',
  );
  for (const locator of [
    ram.locator('button[data-segment="desktop"]'),
    ram.locator('button[data-resource-total="available"]'),
  ]) {
    await locator.click();
    await pointerOutline(locator);
    await stable(base);
  }
  report.checks.push('Mouse-clicked totals and legend buttons have no focus ring.');
  const desktop = ram.locator('button[data-segment="desktop"]');
  await desktop.click();
  await page.mouse.move(15, 15);
  const firstRow = legend.locator('button').first();
  await firstRow.focus();
  await page.keyboard.press('Shift+Tab');
  // Inline help and the pinned recommendation follow the details in tab order.
  for (const selector of ['.settings-info-button', '.resource-recommendation-actions button']) {
    if (await ram.locator(selector + ':focus').count()) await page.keyboard.press('Shift+Tab');
  }
  assert.equal(await panel.evaluate((node) => node === document.activeElement), true);
  assert.equal(await panel.getAttribute('role'), 'region');
  assert.ok(await panel.getAttribute('aria-label'));
  const keyboardFocus = (locator) =>
    locator.evaluate((node) => ({
      visible: node.matches(':focus-visible'),
      width: getComputedStyle(node).outlineWidth,
      style: getComputedStyle(node).outlineStyle,
    }));
  assert.deepEqual(await keyboardFocus(panel), { visible: true, width: '2px', style: 'solid' });
  assert.equal(await panel.getAttribute('data-segment'), 'desktop');
  assert.equal(await panel.getAttribute('data-pinned'), '');
  await page.keyboard.press('End');
  await page.waitForFunction(() => {
    const node = document.querySelector('[data-memory="RAM"] .resource-details');
    return (
      node.scrollTop > 0 && Math.abs(node.scrollTop - (node.scrollHeight - node.clientHeight)) < 1
    );
  });
  const scrollBeforeSample = await panel.evaluate((node) => node.scrollTop);
  const reads = await application.evaluate(() => globalThis.resourceLayoutReads);
  await page.waitForFunction(
    () => document.querySelector('[data-memory="RAM"] .resource-details').scrollTop > 0,
  );
  for (let attempt = 0; attempt < 50; attempt++) {
    if ((await application.evaluate(() => globalThis.resourceLayoutReads)) > reads) break;
    await page.waitForTimeout(100);
  }
  assert.ok((await application.evaluate(() => globalThis.resourceLayoutReads)) > reads);
  assert.equal(await panel.evaluate((node) => node.scrollTop), scrollBeforeSample);
  await page.keyboard.press('Home');
  await page.waitForFunction(
    () => document.querySelector('[data-memory="RAM"] .resource-details').scrollTop === 0,
  );
  await page.keyboard.press('Tab');
  const appearanceAction = panel.getByRole('button', { name: 'Appearance and animations' });
  assert.equal(await appearanceAction.evaluate((node) => node === document.activeElement), true);
  const actionSample = await application.evaluate(() => globalThis.resourceLayoutReads);
  for (let attempt = 0; attempt < 50; attempt++) {
    if ((await application.evaluate(() => globalThis.resourceLayoutReads)) > actionSample) break;
    await page.waitForTimeout(100);
  }
  assert.ok((await application.evaluate(() => globalThis.resourceLayoutReads)) > actionSample);
  assert.equal(await appearanceAction.evaluate((node) => node === document.activeElement), true);
  await page.keyboard.press('Escape');
  assert.equal(await desktop.getAttribute('aria-pressed'), 'false');
  assert.equal(await desktop.evaluate((node) => node === document.activeElement), true);
  await firstRow.focus();
  assert.equal(await firstRow.evaluate((node) => node === document.activeElement), true);
  assert.deepEqual(await keyboardFocus(firstRow), { visible: true, width: '2px', style: 'solid' });
  await page.keyboard.press('Enter');
  assert.equal(await firstRow.getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  assert.equal(await firstRow.getAttribute('aria-pressed'), 'false');
  report.checks.push(
    'Keyboard focus and scroll position survive samples. Enter/Escape pins details and Tab reaches recommendations.',
  );
  for (const [locale, width] of [
    ['en', 1120],
    ['ru', 1120],
    ['ru', 620],
    ['de', 620],
  ]) {
    await language(locale);
    await resize(width);
    if ((await desktop.getAttribute('aria-pressed')) !== 'true') await desktop.click();
    else await desktop.focus();
    await page.mouse.move(15, 15);
    const before = await position();
    for (const key of ['system', 'llm', 'desktop', 'asr']) {
      await ram.locator(`button[data-segment="${key}"]`).hover();
      await page.waitForSelector(`[data-memory="RAM"] .resource-details[data-segment="${key}"]`);
      await stable(before);
    }
    const reading = await position();
    const overflow = await page
      .locator('#companion')
      .evaluate((node) => node.scrollWidth - node.clientWidth);
    assert.ok(overflow <= 1, `${locale}/${width}: horizontal overflow ${overflow}`);
    if ((await desktop.getAttribute('aria-pressed')) !== 'true') await desktop.click();
    await page.mouse.move(15, 15);
    await panel.evaluate((node) => {
      node.scrollTop = 0;
    });
    await ram.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const file = `resources-${locale}-${width}.png`;
    await page.screenshot({ path: path.join(folder, file) });
    report.layouts.push({ locale, width, ...reading, file });
  }
  await desktop.click();
  if ((await panel.getAttribute('data-pinned')) !== null) await desktop.click();
  await panel.hover();
  assert.equal(await panel.getAttribute('data-pinned'), null);
  assert.equal(await panel.evaluate((node) => getComputedStyle(node).overflowY), 'hidden');
  const outer = page.locator('#companion');
  const beforeWheel = await outer.evaluate((node) => node.scrollTop);
  await page.mouse.wheel(0, 85);
  await page.waitForFunction(
    (before) => document.querySelector('#companion').scrollTop > before,
    beforeWheel,
  );
  assert.equal(await panel.evaluate((node) => node.scrollTop), 0);
  await desktop.click();
  await panel.hover();
  assert.equal(await panel.getAttribute('data-pinned'), '');
  const indicator = await panel.evaluate((node) => ({
    overflow: getComputedStyle(node).overflowY,
    scrollbar: getComputedStyle(node).scrollbarWidth,
    scrollable: node.scrollHeight > node.clientHeight,
  }));
  assert.deepEqual(indicator, { overflow: 'auto', scrollbar: 'thin', scrollable: true });
  const pinnedOuter = await outer.evaluate((node) => node.scrollTop);
  await page.mouse.wheel(0, 85);
  await page.waitForFunction(
    () => document.querySelector('[data-memory="RAM"] .resource-details').scrollTop > 0,
  );
  assert.equal(await outer.evaluate((node) => node.scrollTop), pinnedOuter);
  await page.screenshot({ path: path.join(folder, 'resources-selected-scroll.png') });
  report.checks.push(
    'Hover/unpinned details pass the wheel to Settings; explicit selection enables its visible scrollbar and local scrolling.',
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await firstRow.hover();
  assert.equal(await panel.evaluate((node) => node.getAnimations().length), 0);
  await language('en');
  const pin = async (memory, category) => {
    const card = page.locator('[data-memory="' + memory + '"]');
    const row = card.locator('button[data-segment="' + category + '"]');
    if ((await row.getAttribute('aria-pressed')) !== 'true') await row.click();
    const details = card.locator('.resource-details[data-pinned][data-segment="' + category + '"]');
    await details.waitFor();
    assert.ok((await details.locator('.resource-recommendation p').textContent()).trim());
    return details;
  };
  for (const category of ['system', ...details.map(({ id }) => id)]) await pin('RAM', category);
  const voiceEnabled = await page.evaluate(
    async () => (await window.capri.voiceApiStatus()).enabled,
  );
  for (const [memory, category, label, section, target] of [
    ['RAM', 'llm', 'Language model', 'models', '#models-choice'],
    ['RAM', 'llm', 'Unload models when idle', 'models', '#models-idle-unload'],
    ['VRAM', 'llm', 'API connections', 'api', '#inference-panel'],
    ['VRAM', 'tts', 'Voice API', 'voice', '#external-tts-panel'],
    ['RAM', 'tts', 'Voice models', 'voice', '#voice-local-settings'],
    ['RAM', 'asr', 'Voice input', 'microphone', '#speech-panel'],
    ['RAM', 'chess', 'Chess', 'chess', '#chess-panel'],
  ]) {
    const selected = await pin(memory, category);
    await selected.getByRole('button', { name: label, exact: true }).click();
    await page.locator('button[data-section="' + section + '"][aria-current="page"]').waitFor();
    await page.locator(target).waitFor();
    if (target === '#models-idle-unload')
      await page.waitForFunction(
        (selector) => document.querySelector(selector) === document.activeElement,
        target,
      );
    if (section === 'voice')
      assert.equal(
        await page.evaluate(async () => (await window.capri.voiceApiStatus()).enabled),
        voiceEnabled,
      );
    await page.locator('button[data-section="resources"]').click();
    await page.locator('button[data-section="resources"][aria-current="page"]').waitFor();
  }
  report.checks.push(
    'RAM and VRAM recommendations open the model, idle unload, language API, local voice, Voice API, ASR and chess settings.',
  );
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.failure = error.stack ?? String(error);
  const page = application?.windows().find((page) => page.url().endsWith('/settings.html'));
  await page?.screenshot({ path: path.join(folder, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await application?.close().catch(() => application?.process().kill());
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  console.log(
    JSON.stringify({
      passed: report.passed,
      folder,
      checks: report.checks.length,
      layouts: report.layouts.length,
    }),
  );
}

/** Own isolated Electron window only; no physical input, screen capture or model calls. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { _electron as electron } from './sandboxed-electron.mjs';
import { root, runtime, initialize, environment } from '../../packages/runtime/src/index.mjs';
import { settingsView } from './settings-view.mjs';

const parent = path.join(root, '.runtime/dimming-verification');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'ui-')),
  errors = [];
const server = createServer((req, res) => {
  if (req.url === '/v1/models') {
    res.setHeader('content-type', 'application/json');
    res.end('{"data":[]}');
  } else {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const rt = runtime({
  stateDir: path.join(folder, 'openclaw'),
  workspace: path.join(folder, 'workspace'),
  gatewayPort: server.address().port,
});
initialize(rt);
const env = {
  ...environment(rt),
  CAPRI_DESKTOP_VERIFICATION_DIR: folder,
  CAPRI_DESKTOP_VERIFICATION_PORT: String(server.address().port),
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
  CAPRI_DESKTOP_VERIFICATION_ASR: '0',
  CAPRI_DESKTOP_VERIFICATION_VOICE: '0',
};
delete env.ELECTRON_RUN_AS_NODE;
const require = createRequire(import.meta.url),
  checks = [];
const report = {
  passed: false,
  folder,
  checks,
  physicalMicrophone: false,
  userScreenCapture: false,
  ownerHistoryChanged: false,
};
let application, page;
async function launch() {
  application = await electron.launch({
    executablePath: require('electron'),
    env,
    args: [path.join(root, 'apps/desktop/main.mjs'), '--verification'],
    timeout: 60000,
  });
  page = await application.firstWindow();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(
    () => document.body.dataset.phase === 'ready' && document.body.dataset.initialized === 'true',
    null,
    {
      timeout: 30000,
    },
  );
  await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].showInactive(),
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}
async function settings(value) {
  await page.evaluate((value) => window.capri.setDimming(value), value);
  await page.waitForFunction((value) => {
    const shade = document.getElementById('window-shade');
    return (
      Math.abs(Number(getComputedStyle(shade).opacity) - (value.enabled ? value.level / 100 : 0)) <
      0.001
    );
  }, value);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}
async function presence(mode) {
  if ((await page.evaluate(() => document.body.dataset.presence)) !== mode)
    await page.evaluate(() => document.getElementById('presence-toggle').click());
  await page.waitForFunction((mode) => document.body.dataset.presence === mode, mode);
  // Presence changes the layout immediately, but backdrop bounds are published
  // on the next animation frame (including ResizeObserver work). Read painted
  // geometry, not the preceding portrait bounds on a busy Windows runner.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}
async function layer() {
  return page.locator('#window-shade').evaluate((el) => {
    const box = el.getBoundingClientRect(),
      style = getComputedStyle(el);
    return {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      viewport: [innerWidth, innerHeight],
      opacity: Number(style.opacity),
      pointerEvents: style.pointerEvents,
    };
  });
}
async function resizePortraitTo({ width, height }) {
  // Commit through Capri's resize path so the reply layout adopts the new portrait size.
  // The Electron fixture supplies the cursor position without moving the desktop pointer.
  const initial = await application.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const bounds = win.getContentBounds();
    const cursor = { x: bounds.x + bounds.width - 1, y: bounds.y + bounds.height - 1 };
    const fixture = { cursor, previous: screen.getCursorScreenPoint };
    globalThis.dimmingResize = fixture;
    screen.getCursorScreenPoint = () => fixture.cursor;
    return bounds;
  });
  try {
    assert.equal(await page.evaluate(() => window.capri.startDrag('se')), true);
    await application.evaluate(
      (_electron, delta) => {
        const fixture = globalThis.dimmingResize;
        fixture.cursor = { x: fixture.cursor.x + delta.x, y: fixture.cursor.y + delta.y };
      },
      { x: width - initial.width, y: height - initial.height },
    );
    assert.equal(await page.evaluate(() => window.capri.dragFrame()), true);
    assert.equal(await page.evaluate(() => window.capri.endDrag(true)), true);
  } finally {
    await application.evaluate(({ screen }) => {
      screen.getCursorScreenPoint = globalThis.dimmingResize.previous;
      delete globalThis.dimmingResize;
    });
  }
  const bounds = await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getContentBounds(),
  );
  await page.waitForFunction(
    (size) => Math.abs(innerWidth - size.width) <= 1 && Math.abs(innerHeight - size.height) <= 1,
    bounds,
  );
  return bounds;
}
function assertGeometry(shade, compact) {
  const [width, height] = shade.viewport;
  if (!compact) {
    assert.deepEqual([shade.x, shade.y, shade.width, shade.height], [0, 0, width, height]);
    return;
  }
  assert.ok(
    shade.x >= 0 && shade.y > 0 && shade.width > 0 && shade.height > 0,
    JSON.stringify(shade),
  );
  assert.ok(shade.x + shade.width <= width + 1 && shade.y + shade.height <= height + 1);
  assert.ok(shade.height < height, 'Signal core must not shade the unused portrait area');
}

async function assertIndividualSurfaces(softness, groups) {
  const geometry = await page.evaluate((groups) => {
    const boxes = [...document.querySelectorAll('#window-shade > .dimming-plane')].map((plane) => {
      const surface = getComputedStyle(plane.firstElementChild);
      return {
        rect: plane.getBoundingClientRect().toJSON(),
        opacity: Number(getComputedStyle(plane).opacity),
        radius: surface.borderRadius,
        clipPath: surface.clipPath,
        blur: parseFloat(surface.getPropertyValue('--shade-blur')),
      };
    });
    return groups.map((selector) =>
      [...document.querySelectorAll(selector)].flatMap((node) => {
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const scroller = node.closest('.skills-toolbar, #process-graphs-hud, #memory-hud');
        const clip = scroller?.getBoundingClientRect();
        if (
          !node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
          rect.width < 1 ||
          rect.height < 1 ||
          (clip &&
            (rect.right <= clip.left ||
              rect.left >= clip.right ||
              rect.bottom <= clip.top ||
              rect.top >= clip.bottom))
        )
          return [];
        const matching = boxes.filter(({ rect: plane }) =>
          ['left', 'top', 'width', 'height'].every((key) => Math.abs(plane[key] - rect[key]) < 1),
        );
        return [
          {
            name: node.id || node.dataset.metric || node.className,
            rect: rect.toJSON(),
            opacity: Number(style.opacity),
            radius: style.borderRadius,
            clipPath: style.clipPath,
            matching,
          },
        ];
      }),
    );
  }, groups);
  for (const [index, targets] of geometry.entries()) {
    assert.ok(targets.length, `No visible targets for ${groups[index]}`);
    for (const { name, rect, opacity, radius, clipPath, matching } of targets) {
      assert.equal(matching.length, 1, `${name} must have a plane with its exact bounds`);
      const [plane] = matching;
      assert.equal(plane.opacity, opacity, `${name} opacity`);
      assert.equal(plane.radius, radius, `${name} corner radius`);
      assert.equal(plane.clipPath, clipPath, `${name} outline`);
      const feather = Math.min(rect.width, rect.height) * (softness / 1000);
      assert.ok(
        Math.abs(plane.blur - feather * 0.32) <= 0.03,
        `${name} feather: ${JSON.stringify({ rect, feather, blur: plane.blur })}`,
      );
    }
  }
}

async function shadePixels(preview) {
  const sample = await page.evaluate(() => {
    const layer = document.getElementById('window-shade');
    const clone = layer.cloneNode(true);
    const box = layer.getBoundingClientRect();
    const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
    const visibleBoxes = (selector) =>
      [...document.querySelectorAll(selector)]
        .filter((node) => getComputedStyle(node).visibility === 'visible')
        .map((node) => node.getBoundingClientRect())
        .filter(({ width, height }) => width > 0 && height > 0);
    const portrait = rect('#portrait-panel');
    const composer = rect('.composer');
    const reply = rect('#subtitle-frame');
    const header = rect('#handle');
    const support = rect('#support-author');
    const reportButton = rect('#report-bug');
    const identityRight = Math.max(
      ...visibleBoxes('#handle .identity > *').map((box) => box.right),
    );
    const monitor = rect('#monitor-display');
    const telemetry = rect('.dock-telemetry');
    const centerY = (r) => r.top + r.height / 2;
    const centerX = (r) => r.left + r.width / 2;
    const center = (r) => [centerX(r), centerY(r)];
    const findGap = (a, b) => {
      if (!a || !b) return null;
      const top = Math.max(a.top, b.top),
        bottom = Math.min(a.bottom, b.bottom);
      if (bottom > top && b.left - a.right > 1) return [(a.right + b.left) / 2, (top + bottom) / 2];
      const left = Math.max(a.left, b.left),
        right = Math.min(a.right, b.right);
      if (right > left && b.top - a.bottom > 1) return [(left + right) / 2, (a.bottom + b.top) / 2];
      return null;
    };
    const metrics = visibleBoxes('.process-graph, .memory-gauge');
    const metricsGap = findGap(...metrics);
    const quickButtons = visibleBoxes('#quick-actions button').sort((a, b) => a.left - b.left);
    const quickSettings = rect('#settings-open');
    const [firstQuick, secondQuick] = quickButtons;
    const quickGap = findGap(firstQuick, secondQuick);
    const emptyQuick =
      firstQuick?.left - rect('#quick-actions').left > 12
        ? [firstQuick.left - 5, centerY(firstQuick)]
        : null;
    const toolbarGap =
      firstQuick?.top - reportButton.bottom > 2
        ? [centerX(reportButton), (firstQuick.top + reportButton.bottom) / 2]
        : null;
    const metricsRight = Math.max(...metrics.map((r) => r.right));
    const metricsBottom = Math.max(...metrics.map((r) => r.bottom));
    const monitorGap =
      metrics.length && monitor.left - metricsRight > 2
        ? [(monitor.left + metricsRight) / 2, centerY(monitor)]
        : null;
    const monitorTail =
      monitor.height && metricsBottom - monitor.bottom > 3
        ? [centerX(monitor), (metricsBottom + monitor.bottom) / 2]
        : null;
    const telemetryTail =
      metrics.length && telemetry.bottom - metricsBottom > 4
        ? [centerX(metrics[0]), (telemetry.bottom + metricsBottom) / 2]
        : null;
    const emptyTelemetry =
      !metrics.length && monitor.left - telemetry.left > 12
        ? [(monitor.left + telemetry.left) / 2, centerY(monitor)]
        : null;
    const panelGap = document.body.hasAttribute('data-horizontal-portrait')
      ? [portrait.right + 5, centerY(portrait)]
      : [portrait.left + portrait.width / 2, (portrait.top + reply.bottom) / 2];
    const points = {
      center: center(portrait),
      edge: [portrait.left + 2, centerY(portrait)],
      corner: [1, 1],
      composer: center(composer),
      cut: [composer.left + 2, composer.top + 2],
      button: center(support),
      buttonGap: [(support.right + reportButton.left) / 2, centerY(support)],
      ...(Number.isFinite(identityRight) && support.left - identityRight > 12
        ? { headerGap: [(support.left + identityRight) / 2, centerY(support)] }
        : {}),
      ...(quickSettings.height ? { quickButton: center(quickSettings) } : {}),
      ...(quickGap ? { quickGap } : {}),
      ...(emptyQuick ? { emptyQuick } : {}),
      ...(toolbarGap ? { toolbarGap } : {}),
      ...(metrics.length ? { metric: center(metrics[0]) } : {}),
      ...(metricsGap ? { metricsGap } : {}),
      ...(monitor.height ? { monitor: center(visibleBoxes('#monitor-display > button')[0]) } : {}),
      ...(monitorGap ? { monitorGap } : {}),
      ...(monitorTail ? { monitorTail } : {}),
      ...(telemetryTail ? { telemetryTail } : {}),
      ...(emptyTelemetry ? { emptyTelemetry } : {}),
      ...Object.fromEntries(
        [
          ['history', '#history-panel'],
          ['reply', '#subtitle-frame'],
          ['microphone', '#microphone-preview'],
          ['connection', '#connection-status:has(#reconnect:not([hidden]))'],
        ].flatMap(([name, selector]) => visibleBoxes(selector).map((box) => [name, center(box)])),
      ),
      panelGap,
      ...(header.top > 24 && document.body.dataset.presence === 'core'
        ? { aboveDock: [centerX(header), header.top / 2] }
        : {}),
    };
    clone.dataset.fixture = '';
    Object.assign(clone.style, {
      position: 'fixed',
      left: box.x + 'px',
      top: box.y + 'px',
      width: box.width + 'px',
      height: box.height + 'px',
    });
    // Effects like the holiday lights are separate top-level layers.
    const surfaces = [...document.body.children].map(({ style }) => [
      style,
      style.getPropertyValue('opacity'),
      style.getPropertyPriority('opacity'),
    ]);
    for (const [style] of surfaces) style.setProperty('opacity', '0', 'important');
    document.body.append(clone);
    window.restoreDimmingPixelSample = () => {
      clone.remove();
      for (const [style, value, priority] of surfaces)
        style.setProperty('opacity', value, priority);
      delete window.restoreDimmingPixelSample;
    };
    return { points, width: innerWidth, height: innerHeight };
  });
  let bytes;
  try {
    bytes = await page.screenshot({
      omitBackground: true,
      path: preview ? path.join(folder, preview + '-mask.png') : undefined,
    });
  } finally {
    await page.evaluate(() => window.restoreDimmingPixelSample());
  }
  const pixels = await samplePixels(bytes, sample);
  return Object.fromEntries(Object.entries(pixels).map(([name, rgba]) => [name, rgba[3]]));
}

async function samplePixels(bytes, sample) {
  return application.evaluate(
    ({ nativeImage }, { base64, points, width, height }) => {
      const image = nativeImage.createFromBuffer(Buffer.from(base64, 'base64'));
      const size = image.getSize();
      const pixels = image.toBitmap();
      const rgba = ([x, y]) => {
        const index =
          (Math.floor((y * size.height) / height) * size.width +
            Math.floor((x * size.width) / width)) *
          4;
        const [blue, green, red, alpha] = pixels.subarray(index, index + 4);
        return [red, green, blue, alpha];
      };
      return Object.fromEntries(Object.entries(points).map(([name, point]) => [name, rgba(point)]));
    },
    { ...sample, base64: bytes.toString('base64') },
  );
}
function assertAlpha(pixels, expected, names) {
  for (const name of names)
    assert.ok(
      Math.abs(pixels[name] - expected) <= 3,
      `${name} expected alpha ${expected}: ${JSON.stringify(pixels)}`,
    );
}

function luminance(color) {
  const [red, green, blue] = color.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

async function previewOnLight(name, textSelectors) {
  await page.evaluate(() => (document.documentElement.style.background = '#fff'));
  try {
    await page.screenshot({ path: path.join(folder, name + '.png') });
    if (!textSelectors) return;
    const sample = await page.evaluate((selector) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      const colors = {};
      const rgb = (color) => {
        context.fillStyle = color;
        context.clearRect(0, 0, 1, 1);
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data];
      };
      for (const [index, node] of [...document.querySelectorAll(selector)].entries()) {
        if (!node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        const { left, top, width, height } = node.getBoundingClientRect();
        if (width < 1 || height < 1) continue;
        const name = `${node.textContent.trim()}/${index}`;
        const style = getComputedStyle(node);
        if (parseFloat(style.webkitTextStrokeWidth) < 1 || !style.paintOrder.startsWith('stroke')) {
          throw new Error(`${name} needs a contrasting edge behind the text`);
        }
        colors[name] = { text: rgb(style.color), outline: rgb(style.webkitTextStrokeColor) };
      }
      return { points: { white: [1, 1] }, colors, width: innerWidth, height: innerHeight };
    }, textSelectors);
    const pageColors = await samplePixels(await page.screenshot(), sample);
    assert.deepEqual(pageColors.white, [255, 255, 255, 255]);
    assert.ok(Object.keys(sample.colors).length >= 4, name);
    const ratios = Object.entries(sample.colors).map(([id, { text, outline }]) => {
      assert.equal(outline[3], 255);
      const light = luminance(text.slice(0, 3));
      const dark = luminance(outline.slice(0, 3));
      const ratio = (light + 0.05) / (dark + 0.05);
      assert.ok(ratio >= 4.5, `${id} contrast ${ratio.toFixed(2)} against its text outline`);
      return ratio;
    });
    report.contrastOnWhite ??= {};
    report.contrastOnWhite[name] = Math.round(Math.min(...ratios) * 100) / 100;
  } finally {
    await page.evaluate(() => document.documentElement.style.removeProperty('background'));
  }
}

async function companionSettings(changes) {
  await page.evaluate(async (changes) => {
    const { companion } = await window.capri.bootstrap();
    await window.capri.setCompanionSettings({ ...companion, ...changes });
  }, changes);
}

async function settleLayout() {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

async function visibleHudBacking(name, metric) {
  const sample = await page.evaluate((metric) => {
    document.documentElement.style.background = '#fff';
    const [first, second] = document.querySelectorAll(metric);
    const parts = {
      metric: first,
      monitor: document.querySelector('#monitor-display > [data-monitor-open]'),
      toolbar: document.getElementById('quit'),
    };
    // Retain the live surfaces and their dimensions while hiding foreground ink.
    const foreground = Object.values(parts).flatMap((element) => [...element.children]);
    globalThis.dimmingHudTestInk = foreground.map((element) => {
      const inline = element.style.getPropertyValue('visibility');
      const priority = element.style.getPropertyPriority('visibility');
      element.style.setProperty('visibility', 'hidden', 'important');
      return { element, inline, priority };
    });
    const left = first.getBoundingClientRect();
    const right = second.getBoundingClientRect();
    const points = Object.fromEntries(
      Object.entries(parts).map(([part, element]) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [part, [x + width / 2, y + height / 2]];
      }),
    );
    points.gap = [(left.right + right.left) / 2, left.top + left.height / 2];
    return { points, width: innerWidth, height: innerHeight };
  }, metric);
  try {
    return await samplePixels(
      await page.screenshot({ path: path.join(folder, name + '.png') }),
      sample,
    );
  } finally {
    await page.evaluate(() => {
      for (const { element, inline, priority } of globalThis.dimmingHudTestInk)
        element.style.setProperty('visibility', inline, priority);
      delete globalThis.dimmingHudTestInk;
      document.documentElement.style.removeProperty('background');
    });
  }
}

async function checkHudStrength(view, metric) {
  await settings({ enabled: true, level: 15, softness: 140 });
  const light = await visibleHudBacking(view + '-strength-15', metric);
  await settings({ enabled: true, level: 75, softness: 140 });
  const dark = await visibleHudBacking(view + '-strength-75', metric);
  report.hudStrength ??= {};
  report.hudStrength[view] = { light, dark };
  assert.deepEqual(light.gap, [255, 255, 255, 255]);
  assert.deepEqual(dark.gap, light.gap);
  for (const [subject, minimum] of [
    ['metric', 110],
    ['monitor', 50],
    ['toolbar', 40],
  ]) {
    assert.ok(
      light[subject][0] - dark[subject][0] >= minimum,
      `${subject} stayed too dark at low strength (${light[subject]}) or too light at high strength (${dark[subject]})`,
    );
  }
}

try {
  await launch();
  await presence('portrait');
  await companionSettings({ processGraphs: true, memoryMonitor: true });
  await page.locator('#process-graphs-hud').waitFor({ state: 'visible' });
  await checkHudStrength('graphs', '#process-graphs-hud .process-graph');
  await companionSettings({ interfaceTheme: { preset: 'amethyst' } });
  await page.waitForFunction(() => document.documentElement.dataset.interfaceTheme === 'amethyst');
  await checkHudStrength('graphs-amethyst', '#process-graphs-hud .process-graph');
  await companionSettings({ interfaceTheme: { preset: 'capri' } });
  await page.waitForFunction(() => document.documentElement.dataset.interfaceTheme === 'capri');
  await settings({ enabled: true, level: 65, softness: 140 });
  for (const mode of ['core', 'portrait', 'core']) {
    await presence(mode);
    const shade = await layer();
    assert.equal(shade.opacity, 0.65);
    assert.equal(shade.pointerEvents, 'none');
    assertGeometry(shade, mode === 'core');
  }
  checks.push('Backdrop stays visible in signal core and portrait without intercepting clicks');
  await settings({ enabled: true, level: 85, softness: 0 });
  const core = await shadePixels('signal-core');
  assertAlpha(core, 217, ['button', 'quickButton']);
  assertAlpha(core, 0, ['aboveDock', 'toolbarGap', 'buttonGap', 'quickGap']);
  checks.push('Signal core shades the visible controls and clears the space above the dock');
  const drift = await page.evaluate(() => {
    const companion = document.getElementById('companion');
    const mask = document.querySelector('#window-shade .dimming-plane');
    const composer = document.querySelector('.composer');
    const positions = () => [mask, composer].map((node) => node.getBoundingClientRect().y);
    const before = positions();
    companion.style.translate = '0 -7px';
    const after = positions();
    companion.style.removeProperty('translate');
    return after.map((value, index) => value - before[index]);
  });
  assert.deepEqual(drift, [-7, -7]);
  checks.push('The mask moves with the floating controls');
  assert.equal(
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length),
    1,
  );
  assert.equal(
    await application.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getParentWindow(),
    ),
    null,
  );
  const movements = await application.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows()[0],
      area = screen.getDisplayMatching(win.getBounds()).workArea;
    return [
      { x: area.x + 12, y: area.y + 12 },
      {
        x: area.x + Math.max(12, area.width - win.getBounds().width - 20),
        y: area.y + Math.max(12, area.height - win.getBounds().height - 20),
      },
    ];
  });
  for (const position of movements) {
    const bounds = await application.evaluate(({ BrowserWindow }, position) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.setPosition(position.x, position.y);
      return win.getBounds();
    }, position);
    assert.equal(bounds.x, position.x);
    assert.equal(bounds.y, position.y);
    const shade = await layer();
    assertGeometry(shade, true);
  }
  checks.push(
    'Moving to opposite corners retains one window and a compact backdrop inside its viewport',
  );
  const drag = await application.evaluate(
    async ({ BrowserWindow, screen }, modulePath) => {
      const load = process.getBuiltinModule('node:module').createRequire(process.execPath);
      const { PointerController } = load(modulePath);
      const win = BrowserWindow.getAllWindows()[0];
      const initial = win.getBounds();
      let cursor = { x: initial.x + 20, y: initial.y + 20 };
      const controller = new PointerController({
        window: win,
        screen: { getCursorScreenPoint: () => cursor },
        getRegions: () => null,
      });
      controller.beginWindow();
      for (let index = 0; index < 100; index++) {
        cursor = { x: initial.x + 20 + (index % 20), y: initial.y + 20 + (index % 10) };
        controller.tick();
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      const after = win.getBounds();
      win.setBounds(initial, false);
      return { initial, after, scale: screen.getDisplayMatching(after).scaleFactor };
    },
    path.join(root, 'apps/desktop/main/pointer-controller.mjs'),
  );
  assert.ok(
    Math.abs(drag.initial.width - drag.after.width) <= 1 &&
      Math.abs(drag.initial.height - drag.after.height) <= 1,
    'Repeated native dragging must not grow the companion',
  );
  checks.push('Repeated native pointer movement preserves window size');
  await presence('portrait');
  const originalBounds = await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].getContentBounds(),
  );
  await resizePortraitTo({
    width: originalBounds.width - 80,
    height: originalBounds.height - 80,
  });
  await settings({ enabled: true, level: 65, softness: 320 });
  const resized = await layer();
  assert.deepEqual([resized.width, resized.height], resized.viewport);
  assert.ok(resized.width < originalBounds.width && resized.height < originalBounds.height);
  const limited = await shadePixels();
  assert.ok(Math.abs(limited.composer - 166) <= 3 && limited.cut < 5, JSON.stringify(limited));
  await resizePortraitTo(originalBounds);
  await settings({ enabled: true, level: 65, softness: 140 });
  checks.push('Resizing and maximum feather width preserve the composer contour');
  await previewOnLight('vertical-light');
  const soft = await shadePixels();
  assert.ok(Math.abs(soft.center - 166) <= 3);
  assert.ok(soft.edge < 80 && soft.corner < 5, JSON.stringify(soft));
  assertAlpha(soft, 0, ['buttonGap', 'quickGap', 'metricsGap', 'panelGap']);
  await assertIndividualSurfaces(140, [
    '#handle .identity > *',
    '#handle .window-actions button',
    '#quick-actions button',
    '#process-graphs-hud .process-graph',
    '#monitor-display > button',
  ]);
  await settings({ enabled: true, level: 85, softness: 0 });
  const hard = await shadePixels('vertical');
  assertAlpha(hard, 217, [
    'center',
    'edge',
    'composer',
    'reply',
    'button',
    'quickButton',
    'metric',
    'monitor',
  ]);
  assertAlpha(hard, 0, [
    'corner',
    'cut',
    'panelGap',
    'buttonGap',
    'quickGap',
    'metricsGap',
    ...(Object.hasOwn(hard, 'emptyQuick') ? ['emptyQuick'] : []),
    'toolbarGap',
    'monitorGap',
    'monitorTail',
    'telemetryTail',
  ]);
  await settings({ enabled: false, level: 85, softness: 140 });
  const disabled = await shadePixels();
  assert.equal(disabled.center, 0);
  await previewOnLight('graphs-light-dimming-off', '#process-graphs-hud .process-graph-label > *');
  await settings({ enabled: true, level: 0, softness: 140 });
  assert.equal((await shadePixels()).center, 0);
  checks.push(
    'Toolbar controls, graph cards and monitor buttons have individual outlines and clear gaps, with equal relative feather widths',
  );

  await companionSettings({ windowLayout: 'horizontal' });
  await page.waitForFunction(() => document.body.hasAttribute('data-horizontal-portrait'));
  await settings({ enabled: true, level: 85, softness: 0 });
  const horizontal = await shadePixels('horizontal');
  assertAlpha(horizontal, 217, ['center', 'button', 'metric', 'monitor']);
  assertAlpha(horizontal, 0, ['buttonGap', 'metricsGap', 'headerGap', 'panelGap']);
  await previewOnLight('horizontal-light');
  await companionSettings({ windowLayout: 'vertical' });
  await page.waitForFunction(() => !document.body.hasAttribute('data-horizontal-portrait'));
  checks.push('Horizontal portrait keeps the space beside the portrait transparent');

  for (const memoryStyle of ['rings', 'bars']) {
    await companionSettings({ processGraphs: false, memoryMonitor: true, memoryStyle });
    await page
      .locator(`#memory-hud[data-style="${memoryStyle}"]:not([hidden])`)
      .waitFor({ state: 'visible' });
    await checkHudStrength(memoryStyle, '#memory-hud .memory-gauge');
    await settings({ enabled: true, level: 85, softness: 0 });
    const pixels = await shadePixels(memoryStyle);
    assertAlpha(pixels, 217, ['metric', 'monitor']);
    assertAlpha(pixels, 0, ['metricsGap']);
    await settings({ enabled: true, level: 65, softness: 320 });
    await assertIndividualSurfaces(320, ['#memory-hud .memory-gauge']);
    await settings({ enabled: false, level: 85, softness: 0 });
    await previewOnLight(
      `${memoryStyle}-light-dimming-off`,
      '#memory-hud .memory-label > :is(span, strong)',
    );
  }
  await settings({ enabled: true, level: 85, softness: 0 });
  await companionSettings({ processGraphs: false, memoryMonitor: false });
  await page.locator('#memory-hud').waitFor({ state: 'hidden' });
  await settleLayout();
  const monitorOnly = await shadePixels('monitor-only');
  assertAlpha(monitorOnly, 217, ['monitor']);
  assertAlpha(monitorOnly, 0, ['emptyTelemetry']);
  await page.evaluate(() => {
    document.getElementById('microphone-preview').hidden = false;
    // The real microphone callback requests a repaint even when the reserved row keeps its size.
    window.dispatchEvent(new Event('resize'));
  });
  await settleLayout();
  assertAlpha(await shadePixels(), 217, ['microphone']);
  await page.evaluate(() => (document.getElementById('microphone-preview').hidden = true));
  await companionSettings({ processGraphs: true, memoryMonitor: true });
  await page.locator('#process-graphs-hud').waitFor({ state: 'visible' });
  checks.push(
    'Ring and bar meters shade their own bounds, and resource values stay readable on white with dimming off',
  );
  checks.push(
    'Strength changes the visible graph, ring, bar and control backdrops without filling their gaps',
  );

  await page.evaluate(() => {
    document.getElementById('reconnect').hidden = false;
    document.getElementById('status').classList.remove('sr-only');
    window.dispatchEvent(new Event('resize'));
  });
  await settleLayout();
  assertAlpha(await shadePixels(), 217, ['connection']);
  await page.evaluate(() => {
    document.getElementById('reconnect').hidden = true;
    document.getElementById('status').classList.add('sr-only');
    window.dispatchEvent(new Event('resize'));
  });
  await settleLayout();
  assert.equal((await shadePixels()).connection, undefined);
  checks.push('The reconnect button and its explanation share one visible surface');

  await page.evaluate(() => document.getElementById('history-toggle').click());
  await page.locator('#history-panel:not([hidden])').waitFor({ state: 'visible' });
  await settleLayout();
  const history = await shadePixels();
  assertAlpha(history, 217, ['history']);
  await page.evaluate(() => document.getElementById('history-close').click());
  await page.locator('#history-panel').waitFor({ state: 'hidden' });
  await settleLayout();
  assert.equal((await shadePixels()).history, undefined);
  checks.push('Conversation history receives a panel mask while open');

  await settings({ enabled: true, level: 57, softness: 95 });
  const configuration = await settingsView(application, 'window');
  const softness = configuration.locator('#dimming-softness');
  assert.equal(await softness.getAttribute('aria-valuetext'), '9.5%');
  await configuration.locator('#dimming-level').fill('24');
  await softness.fill('320');
  await page.waitForFunction(
    () =>
      document.getElementById('dimming-softness').getAttribute('aria-valuetext') === '32%' &&
      getComputedStyle(document.getElementById('window-shade')).opacity === '0.24',
  );
  const preview = await shadePixels();
  assert.ok(preview.edge < 60 && preview.panelGap < 5, JSON.stringify(preview));
  await configuration.locator('#settings-window-close').click();
  await configuration.locator('#settings-discard').click();
  await page.waitForFunction(
    () =>
      document.getElementById('dimming-softness').getAttribute('aria-valuetext') === '9.5%' &&
      getComputedStyle(document.getElementById('window-shade')).opacity === '0.57',
  );
  // Discard completes the pending close. The renderer may already be gone.
  const deadline = Date.now() + 10000;
  while (
    await application.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some(
        (win) => win.webContents.getURL() === 'capri://desktop/settings.html' && win.isVisible(),
      ),
    )
  ) {
    assert.ok(Date.now() < deadline, 'Settings did not close after discarding changes');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  checks.push(
    'Window settings preview Strength and feather percentages live, then restore both on discard',
  );

  await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((win) => win.webContents.getURL() === 'capri://desktop/index.html')
      .hide(),
  );
  assert.equal(
    await application.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((win) => win.isVisible()),
    ),
    false,
  );
  await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((win) => win.webContents.getURL() === 'capri://desktop/index.html')
      .showInactive(),
  );
  assert.equal((await layer()).opacity, 0.57);
  await presence('core');
  await page.screenshot({ path: path.join(folder, 'signal-core.png'), omitBackground: true });
  await presence('portrait');
  await page.screenshot({ path: path.join(folder, 'portrait.png'), omitBackground: true });
  checks.push('Hide/show has no orphan shade window');
  await application.close();
  application = null;
  await launch();
  assert.deepEqual((await page.evaluate(() => window.capri.bootstrap())).dimming, {
    enabled: true,
    level: 57,
    softness: 95,
  });
  assert.equal((await layer()).opacity, 0.57);
  checks.push('Existing preferences persist on restart');
  assert.deepEqual(errors, []);
  report.passed = true;
} catch (error) {
  report.error = error.message;
  report.pageErrors = errors;
  report.renderer = await page
    ?.evaluate(() => ({
      phase: document.body.dataset.phase,
      initialized: document.body.dataset.initialized,
      presence: document.body.dataset.presence,
      visibility: document.visibilityState,
      shade: document.getElementById('window-shade')?.getBoundingClientRect().toJSON(),
    }))
    .catch(() => null);
  console.error('Dimming verification state:', JSON.stringify(report));
  throw error;
} finally {
  await application?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify(report));

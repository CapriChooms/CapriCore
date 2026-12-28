// SPDX-License-Identifier: GPL-3.0-only
// Drives the real companion's renderer and IPC without moving the owner's cursor.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempDisposableSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { _electron } from './sandboxed-electron.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { saveSettings, settingsView } from './settings-view.mjs';

if (process.platform !== 'win32') throw new Error('This verification requires Windows.');
const parent = path.join(root, '.runtime/desktop-verification');
mkdirSync(parent, { recursive: true });
using fixture = mkdtempDisposableSync(path.join(parent, 'resize-'));
const folder = fixture.path;
const server = createServer((_request, response) => response.end('{"data":[]}'));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const env = {
  ...process.env,
  CAPRI_DESKTOP_VERIFICATION_DIR: folder,
  CAPRI_DESKTOP_VERIFICATION_PORT: String(server.address().port),
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
};
delete env.ELECTRON_RUN_AS_NODE;
const args = [path.join(root, 'apps/desktop/main.mjs'), '--verification'];
const forcedScale = process.argv.includes('--dpi=150');
const zoomed = process.argv.includes('--zoom=125');
if (forcedScale) args.unshift('--force-device-scale-factor=1.5');
const launch = () =>
  _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args, env });
const testBounds = { x: 0, y: 0, width: 780, height: 540 };
const edges = zoomed ? ['w', 'nw', 'e', 'se'] : ['w', 'n', 'nw', 's', 'e', 'se', 'ne', 'sw'];
const detachedOnly = process.argv.includes('--detached-only');
let application;
const report = [];
// getOpacity() still returns 1 when a transparent HWND is stuck in constant
// alpha mode and Chromium can no longer update its per-pixel layer.
const layerAttributes = createRequire(import.meta.url)('koffi')
  .load('user32.dll')
  .func('int __stdcall GetLayeredWindowAttributes(intptr_t, void *, void *, void *)');
let handle;

function assertPerPixelLayer() {
  const flags = Buffer.alloc(4);
  if (layerAttributes(handle, null, null, flags))
    assert.equal(flags.readUInt32LE() & 2, 0, 'Window switched to constant alpha');
}

async function bounds() {
  return application.evaluate(() => {
    const { win } = globalThis.resizeFixture;
    return {
      host: win.getContentBounds(),
      view: win.contentView.children[0].getBounds(),
      opacity: win.getOpacity(),
      clipped: globalThis.resizeFixture.clipped,
    };
  });
}

async function position(point) {
  return application.evaluate((_unused, point) => {
    globalThis.resizeFixture.cursor = point;
  }, point);
}

function displayed({ host, view }) {
  return { ...view, x: host.x + view.x, y: host.y + view.y };
}

async function traceNativeBounds(active) {
  return application.evaluate((_unused, active) => {
    const state = globalThis.resizeFixture;
    clearInterval(state.timer);
    if (!active) {
      const trace = state.trace;
      state.trace = undefined;
      return trace;
    }
    state.trace = { records: [], writes: [], opacities: [], visibility: [], clips: [] };
    state.record();
    state.timer = setInterval(state.record, 8);
  }, active);
}

async function prepare() {
  const page = await application.firstWindow();
  page.setDefaultTimeout(7500);
  await page.waitForFunction(() => document.body.dataset.phase === 'ready');
  handle = await application.evaluate(({ BaseWindow, screen }) => {
    const win = BaseWindow.getAllWindows().find(
      (window) => window.webContents?.getURL() === 'capri://desktop/index.html',
    );
    const view = win.contentView.children[0];
    const state = {
      win,
      view,
      clipped: false,
      cursor: screen.getCursorScreenPoint(),
    };
    win.once('closed', () => clearInterval(state.timer));
    state.record = () => {
      if (state.trace && !state.clipped && win.getOpacity()) {
        const host = win.getContentBounds();
        const rect = view.getBounds();
        state.trace.records.push({ ...rect, x: host.x + rect.x, y: host.y + rect.y });
      }
    };
    const setShape = win.setShape.bind(win);
    win.setShape = (rects) => {
      setShape(rects);
      state.clipped = rects.length > 0;
      state.trace?.clips.push(state.clipped);
    };
    const setOpacity = win.setOpacity.bind(win);
    win.setOpacity = (value) => {
      state.trace?.opacities.push(value);
      return setOpacity(value);
    };
    const setVisible = view.setVisible.bind(view);
    view.setVisible = (value) => {
      state.trace?.visibility.push(value);
      return setVisible(value);
    };
    for (const method of ['setContentBounds', 'setBounds']) {
      const apply = win[method].bind(win);
      win[method] = (...args) => {
        state.trace?.writes.push({
          target: args[0],
          opacity: win.getOpacity(),
          visible: view.getVisible(),
        });
        return apply(...args);
      };
    }
    globalThis.resizeFixture = state;
    screen.getCursorScreenPoint = () => state.cursor;
    // Chromium receives simulated pointer gestures directly. A native
    // mouse move synthesized when the test window passes under the real
    // cursor has no pressed button and would cancel that simulated drag.
    win.setIgnoreMouseEvents(true);
    win.showInactive();
    return win.getNativeWindowHandle().readUInt32LE();
  });
  assertPerPixelLayer();
  return page;
}

try {
  application = await launch();
  const page = await prepare();
  if (!(await page.locator('body[data-presence="portrait"]').count()))
    await page.locator('#presence-toggle').click({ force: true });
  await page.locator('body[data-window-resizable]').waitFor();
  await page.evaluate(() => {
    window.resizeHidRenderer = false;
    window.resizeClickedControls = [];
    document.addEventListener(
      'click',
      (event) => {
        const control = event.target.closest('button,input,textarea,a,[role=button]');
        if (window.resizeRecording && control)
          window.resizeClickedControls.push(control.id || control.tagName);
      },
      true,
    );
    const root = document.documentElement;
    window.resizeOpacityObserver = new MutationObserver((changes) => {
      window.resizeHidRenderer ||=
        root.style.opacity === '0' ||
        changes.some(({ oldValue }) => /(?:^|;)\s*opacity:\s*0(?:;|$)/u.test(oldValue ?? ''));
    });
    window.resizeOpacityObserver.observe(root, {
      attributes: true,
      attributeFilter: ['style'],
      attributeOldValue: true,
    });
  });
  if (zoomed) {
    const original = await page.evaluate(() => devicePixelRatio);
    await application.evaluate(() => globalThis.resizeFixture.win.webContents.setZoomFactor(1.25));
    await page.waitForFunction(
      (original) => Math.abs(devicePixelRatio - original * 1.25) < 0.01,
      original,
    );
  }
  const scale = await page.evaluate(() => devicePixelRatio);
  const nativeScale = await application.evaluate(({ screen }) => {
    const bounds = globalThis.resizeFixture.win.getBounds();
    return screen.dipToScreenRect(null, bounds).width / bounds.width;
  });
  const pixelRatio = nativeScale / scale;
  const waitForViewport = (size) =>
    page.waitForFunction(
      ({ width, height }) =>
        Math.abs(innerWidth - width) <= 1 && Math.abs(innerHeight - height) <= 1,
      { width: size.width * pixelRatio, height: size.height * pixelRatio },
      { timeout: 5000 },
    );

  const checkResize = async (label, edge, size = testBounds, steps = [13, 25, 38]) => {
    console.log(`Checking ${label} ${edge}`);
    const initial = await application.evaluate(({ screen }, size) => {
      const win = globalThis.resizeFixture.win;
      const area = screen.getDisplayMatching(win.getBounds()).workArea;
      win.setBounds({ ...size, x: area.x + 100, y: area.y + 95 });
      // A frameless HWND can round its outer and client rectangles in
      // opposite directions at fractional DPI. Compare client to client.
      return win.getContentBounds();
    }, size);
    await waitForViewport(initial).catch(async (error) => {
      const viewport = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
      throw new Error(
        `Viewport setup did not settle: ${JSON.stringify({ viewport, ...(await bounds()), pixelRatio })}`,
        {
          cause: error,
        },
      );
    });
    const grip = page.locator(`[data-resize-edge="${edge}"]`);
    const box = await grip.boundingBox();
    assert.ok(box, `${label} ${edge} should have a visible resize grip`);
    const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    assert.equal(
      await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.dataset.resizeEdge, point),
      edge,
      `${label} ${edge} must receive native pointer events`,
    );
    const pressed = {
      x: initial.x + Math.round(point.x / pixelRatio),
      y: initial.y + Math.round(point.y / pixelRatio),
    };
    await position(pressed);
    if (!forcedScale) await page.mouse.move(point.x, point.y);
    const { opacity } = await bounds();
    await traceNativeBounds(true);
    await page.evaluate(() => {
      window.resizeRecording = true;
    });
    if (forcedScale) {
      // The Windows DPI stays unchanged when only Chromium's scale is forced.
      // Inject the IPC gesture at this scale to avoid CDP's physical mouse emulation.
      assert.equal(await page.evaluate((edge) => window.capri.startDrag(edge), edge), true);
    } else {
      await page.mouse.down();
      await page.locator(`[data-resize-edge="${edge}"][data-resize-active]`).waitFor();
    }
    assert.deepEqual(displayed(await bounds()), initial, `${label} ${edge} jumped on press`);
    let expected = initial;
    const anchored = edge.includes('w') || edge.includes('n');
    const targets = [];
    for (const step of steps) {
      const dragX = edge.includes('e') ? step : edge.includes('w') ? -step : 0;
      const dragY = edge.includes('s') ? step : edge.includes('n') ? -step : 0;
      await position({ x: pressed.x + dragX, y: pressed.y + dragY });
      if (forcedScale) assert.equal(await page.evaluate(() => window.capri.dragFrame()), true);
      else await page.mouse.move(point.x + steps.indexOf(step) + 1, point.y + 1);
      expected = {
        x: initial.x + (edge.includes('w') ? dragX : 0),
        y: initial.y + (edge.includes('n') ? dragY : 0),
        width: initial.width + (dragX ? step : 0),
        height: initial.height + (dragY ? step : 0),
      };
      targets.push(expected);
      await waitForViewport(expected);
      const current = await bounds();
      if (anchored) {
        assert.ok(
          current.host.x <= expected.x && current.host.y <= expected.y,
          'Host exceeds requested origin ' +
            JSON.stringify({ initial, edge, step, current, expected }),
        );
        assert.ok(current.host.x + current.host.width >= expected.x + expected.width);
        assert.ok(current.host.y + current.host.height >= expected.y + expected.height);
      }
      assert.deepEqual(displayed(current), expected, 'The live view must fill the resized window');
      assert.equal(current.opacity, opacity);
      assert.equal(current.clipped, false);
      assertPerPixelLayer();
      assert.equal(
        await application.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().some(
            (win) => win.getTitle() === 'CapriCore resize preview',
          ),
        ),
        false,
        'Resizing must not open a second window for an outline',
      );
    }
    const held = await traceNativeBounds(false);
    assert.deepEqual(held.visibility, []);
    assert.deepEqual(held.opacities, []);
    const expectedClips = anchored && steps.length ? [true, false] : [];
    assert.deepEqual(held.clips, expectedClips);
    if (anchored) {
      assert.ok(held.writes.length <= 1, 'The host must stay fixed between live frames');
    } else {
      assert.deepEqual(
        held.writes,
        targets.map((target) => ({ target, opacity, visible: true })),
      );
    }
    for (const rect of held.records) {
      assert.ok(
        [initial, ...targets].some((target) =>
          Object.keys(target).every((key) => target[key] === rect[key]),
        ),
        'Unexpected visible rectangle: ' + JSON.stringify(rect),
      );
    }
    await traceNativeBounds(true);
    if (forcedScale) await page.evaluate(() => window.capri.endDrag(true));
    else await page.mouse.up();
    await waitForViewport(expected);
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const current = await bounds();
      if (
        !current.clipped &&
        current.view.x === 0 &&
        current.view.y === 0 &&
        current.opacity === opacity
      )
        break;
      await page.waitForTimeout(15);
    }
    await page.waitForFunction(() => !document.body.hasAttribute('data-window-resizing'));
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    assert.deepEqual(displayed(await bounds()), expected, `${label} ${edge} jumped on release`);
    const released = await traceNativeBounds(false);
    const final = await bounds();
    assert.deepEqual(final.view, { x: 0, y: 0, width: expected.width, height: expected.height });
    assert.equal(final.opacity, opacity);
    assert.equal(final.clipped, false);
    assertPerPixelLayer();
    assert.deepEqual(
      released.writes.map(({ target }) => target),
      anchored && steps.length ? [expected] : [],
    );
    assert.deepEqual(released.visibility, []);
    assert.deepEqual(released.opacities, []);
    assert.deepEqual(released.clips, expectedClips);
    for (const rect of released.records) assert.deepEqual(rect, expected);
    assert.deepEqual(
      await page.evaluate(() => {
        window.resizeRecording = false;
        return window.resizeClickedControls.splice(0);
      }),
      [],
      'A resize must not click a neighboring control',
    );
    report.push(`${label} ${edge}`);
  };

  const checkEarlyEnd = async (commit) => {
    const initial = displayed(await bounds());
    const pressed = { x: initial.x + 2, y: initial.y + 2 };
    await position(pressed);
    assert.ok(await page.evaluate(() => window.capri.startDrag('nw')));
    await position({ x: pressed.x + 5, y: pressed.y + 7 });
    assert.ok(await page.evaluate(() => window.capri.dragFrame()));
    await position({ x: pressed.x + 9, y: pressed.y + 11 });
    await page.evaluate((commit) => window.capri.endDrag(commit), commit);
    const expected = commit
      ? {
          x: initial.x + 9,
          y: initial.y + 11,
          width: initial.width - 9,
          height: initial.height - 11,
        }
      : initial;
    await waitForViewport(expected);
    await page.waitForTimeout(100);
    const result = await bounds();
    assert.deepEqual(displayed(result), expected);
    assert.equal(result.view.x, 0);
    assert.equal(result.view.y, 0);
    assert.ok(result.opacity > 0);
    assert.equal(result.clipped, false);
    assertPerPixelLayer();
    report.push(commit ? 'early release' : 'cancel');
  };

  const setLayout = async (layout) => {
    if (!(await page.locator(`body[data-window-layout="${layout}"]`).count())) {
      const settings = await settingsView(application, 'window');
      await settings.locator('#companion-window-layout').selectOption(layout);
      await saveSettings(settings);
      await settings.locator('#settings-window-close').click();
    }
    await page.locator(`body[data-window-layout="${layout}"]`).waitFor();
  };
  if (!detachedOnly) {
    for (const layout of ['vertical', 'horizontal']) {
      await setLayout(layout);
      for (const edge of edges) await checkResize(`attached ${layout}`, edge);
    }
  }
  if (!forcedScale && !detachedOnly) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const grip = page.locator('[data-resize-edge="e"]');
    const waitForOpacity = (opacity) =>
      page.waitForFunction(
        (expected) =>
          Number(
            getComputedStyle(document.querySelector('[data-resize-edge="e"]'), '::before').opacity,
          ) === expected,
        opacity,
        { timeout: 3000 },
      );
    const animation = () =>
      grip.evaluate((el) => {
        const style = getComputedStyle(el, '::before');
        return { opacity: Number(style.opacity), duration: style.transitionDuration };
      });
    await page.mouse.move(2, 1);
    assert.equal((await animation()).opacity, 0);
    const box = await grip.boundingBox();
    const view = displayed(await bounds());
    const overEdge = {
      x: view.x + Math.round((box.x + box.width / 2) / pixelRatio),
      y: view.y + Math.round((box.y + box.height / 2) / pixelRatio),
    };
    await position(overEdge);
    await grip.hover();
    await page.waitForTimeout(50);
    assert.equal((await animation()).opacity, 0, 'A brief pass should not flash the grip');
    await page.mouse.move(2, 1);
    await page.waitForTimeout(220);
    assert.equal((await animation()).opacity, 0, 'Leaving cancels the pending highlight');

    // Simulate leaving through transparent desktop pixels with no Chromium pointerleave.
    await position({ x: view.x - 20, y: view.y - 20 });
    await grip.hover();
    await page.waitForTimeout(280);
    assert.equal((await animation()).opacity, 0, 'Stale DOM hover must not light the edge');
    await page.mouse.move(2, 1);
    await position(overEdge);
    await grip.hover();
    assert.notEqual((await animation()).duration, '0s');
    await waitForOpacity(1);
    // Invalidate a lit edge from the native side without a DOM pointerleave.
    await application.evaluate(() => {
      globalThis.resizeFixture.win.emit('move');
    });
    await waitForOpacity(0);
    assert.ok(await grip.evaluate((el) => el.matches(':hover')));
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 5);
    await waitForOpacity(1);
    await page.mouse.move(2, 1);
    await waitForOpacity(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal((await animation()).duration, '0s');
  }

  const avatar = page.locator('#avatar-detach');
  await avatar.evaluate((button) => button.click());
  await page.locator('body[data-avatar-detach="detached"]').waitFor({ timeout: 10000 });
  await page.locator('body[data-window-resizable]').waitFor({ timeout: 5000 });
  for (const layout of ['vertical', 'horizontal']) {
    await setLayout(layout);
    for (const edge of ['e', 'w', 'nw', 'se']) await checkResize(`detached ${layout}`, edge);
  }
  await setLayout('vertical');
  await checkResize(
    'detached responsive breakpoint',
    'e',
    { ...testBounds, width: Math.round(380 / pixelRatio) + 18 },
    [-8, -18, 20],
  );
  await avatar.evaluate((button) => button.click());
  await page.locator('body[data-avatar-detach="attached"]').waitFor({ timeout: 10000 });
  await page.waitForFunction(() => document.body.hasAttribute('data-vertical-portrait'));
  await checkResize('press without moving', 'e', undefined, []);
  await checkResize('reattached vertical', 'se');
  await checkEarlyEnd(false);
  await checkEarlyEnd(true);
  assert.equal(await page.evaluate(() => window.resizeHidRenderer), false);
  const beforeMove = (await bounds()).host;
  const title = await page.locator('#capri-header-version').boundingBox();
  assert.ok(title);
  const x = Math.round(title.x + title.width / 2);
  const y = Math.round(title.y + title.height / 2);
  const pressed = {
    x: beforeMove.x + Math.round(x / pixelRatio),
    y: beforeMove.y + Math.round(y / pixelRatio),
  };
  await position(pressed);
  if (forcedScale) assert.equal(await page.evaluate(() => window.capri.startDrag()), true);
  else {
    await page.mouse.move(x, y);
    await page.mouse.down();
  }
  await position({ x: pressed.x + 37, y: pressed.y - 21 });
  if (forcedScale) await page.evaluate(() => window.capri.endDrag(true));
  else {
    await page.mouse.move(x + 2, y + 2);
    await page.mouse.up();
  }
  await page.waitForTimeout(120);
  assert.deepEqual((await bounds()).host, {
    ...beforeMove,
    x: beforeMove.x + 37,
    y: beforeMove.y - 21,
  });
  const saved = JSON.parse(readFileSync(path.join(folder, 'desktop/window.json'), 'utf8'));
  await application.close();
  application = await launch();
  await prepare();
  const { host } = await bounds();
  assert.equal(host.x, saved.x);
  assert.equal(host.y, saved.y);
  console.log(
    JSON.stringify({ passed: true, gestures: report, move: true, restored: true, scale, folder }),
  );
} finally {
  await application?.close();
  server.close();
}

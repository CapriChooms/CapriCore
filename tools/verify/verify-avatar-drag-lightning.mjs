// SPDX-License-Identifier: GPL-3.0-only
// Real Electron overlays, installed artwork and synthetic input scoped to test windows.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from './sandboxed-electron.mjs';
import { loadCharacterAvatar, requireCapriAvatar } from '../../apps/desktop/avatar-catalog.mjs';
import { AvatarDetach } from '../../apps/desktop/main/avatar-detach.mjs';
import { resourceResponse } from '../../apps/desktop/main/protocol.mjs';
import { createDesktopResources } from '../../apps/desktop/main/resources.mjs';
import { openCharacterStore } from '../../packages/characters/src/store.mjs';
import { REALISTIC_FLIGHT_SPARK_CAP } from '../../apps/desktop/renderer/realistic-drag-lightning.mjs';

const entry = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(entry), '../..');
const display = { id: 1, workArea: { x: 0, y: 0, width: 900, height: 650 } };
const nextDisplay = { id: 2, workArea: { x: 900, y: 0, width: 850, height: 650 } };
const screen = {
  getDisplayMatching: () => display,
  getDisplayNearestPoint: (point) => (point.x >= nextDisplay.workArea.x ? nextDisplay : display),
  getAllDisplays: () => [display, nextDisplay],
};

function tetherSample() {
  const layer = document.querySelector('svg.avatar-drag-lightning');
  const group = layer.querySelector(':scope > g');
  const paths = [...group.querySelectorAll(':scope > path')].filter(
    (path) => path.getAttribute('d')?.length > 8,
  );
  const bodies = [...group.querySelectorAll('[data-lightning-body]')];
  const flight = group.querySelector('[data-lightning-flight]');
  const flightSlots = [...flight.querySelectorAll('use')];
  return {
    visible: getComputedStyle(layer).visibility === 'visible',
    style: layer.dataset.style,
    paths: paths.length,
    colors: [...new Set(paths.map((path) => path.getAttribute('stroke')))],
    clipped: group.hasAttribute('clip-path'),
    bodyWhite:
      bodies.length > 0 &&
      bodies.every((body) => {
        const style = getComputedStyle(body);
        return style.stroke === 'rgb(255, 255, 255)' && Number(style.opacity) === 1;
      }) &&
      Number(getComputedStyle(group).opacity) === 1,
    glintsEnabled:
      group.querySelector('[data-lightning-glints]').getAttribute('display') !== 'none',
    flightEnabled: flight.getAttribute('display') !== 'none',
    flightPainted: flightSlots.some((node) => Number(node.getAttribute('opacity')) > 0),
  };
}

async function until(read, accept, label) {
  for (let attempt = 0; attempt < 125; attempt++) {
    const value = await read();
    if (accept(value)) return value;
    await delay(32);
  }
  throw new Error('Timed out waiting for ' + label);
}

const sampleSource = '(' + tetherSample.toString() + ')()';
const readTether = (view) => view.webContents.executeJavaScript(sampleSource);
const tetherHidden = (sample) => !sample.visible && !sample.flightPainted;

async function sampleHeldMotion(view) {
  const source = `(() => {
    const layer = document.querySelector('svg.avatar-drag-lightning');
    const group = layer.querySelector(':scope > g');
    const body = (key) => group.querySelector('[data-lightning-body="' + key + '"]').getAttribute('d');
    const flightSlots = [...group.querySelectorAll('[data-lightning-flight] use')];
    const flightSparks = flightSlots.filter((node) => Number(node.getAttribute('opacity')) > 0).map((node) => {
      const shape = node.getAttribute('href');
      return {
        shape,
        transform: node.getAttribute('transform'),
        polygon: Boolean(shape && layer.querySelector(shape + ' polygon')),
      };
    });
    const haloes = [...group.querySelectorAll('[data-lightning-halo]')];
    return {
      channel: body('bolt'),
      braid: body('braid'),
      branches: body('filaments') + body('forks') + body('tips') + body('tendrils'),
      flightSparks,
      flightSlots: flightSlots.length,
      bloom: Object.fromEntries(haloes.map((halo) => [halo.dataset.lightningHalo, Number(halo.getAttribute('opacity'))])),
      bodyWhite: (${tetherSample.toString()})().bodyWhite,
      glints: [...group.querySelectorAll('[data-lightning-glints] use')].filter(
        (node) => Number(node.getAttribute('opacity')) > 0,
      ).length,
    };
  })()`;
  const samples = [];
  for (let frame = 0; frame < 58; frame++) {
    samples.push(await view.webContents.executeJavaScript(source));
    if (samples.length >= 20 && samples.some(({ glints }) => glints > 0)) break;
    await delay(45);
  }
  assert.ok(
    samples.every(({ bodyWhite }) => bodyWhite),
    'Lightning paths should stay pure white',
  );
  const variations = {};
  for (const key of ['channel', 'braid', 'branches']) {
    variations[key] = new Set(samples.map((sample) => sample[key]).filter(Boolean)).size;
    assert.ok(variations[key] >= 3, `${key} should keep changing while the cursor is still`);
  }
  const flightFrames = samples.filter(({ flightSparks }) => flightSparks.length);
  const sparks = flightFrames.flatMap(({ flightSparks }) => flightSparks);
  const positions = new Set(sparks.map(({ transform }) => transform));
  assert.ok(positions.size >= 3, 'Flying sparks should keep moving while the cursor is still');
  assert.ok(
    samples.every(({ flightSlots }) => flightSlots === REALISTIC_FLIGHT_SPARK_CAP),
    'Flying sparks should reuse a fixed set of slots',
  );
  assert.ok(
    sparks.every(({ polygon }) => polygon),
    'Flying sparks should use cached shards',
  );
  assert.ok(
    sparks.every(({ transform }) => Number(transform.match(/scale\(([^)]+)\)/)?.[1]) <= 0.2),
    'Flying sparks should stay small',
  );
  variations.flightSparks = positions.size;
  variations.peakVisibleSparks = Math.max(
    ...flightFrames.map(({ flightSparks }) => flightSparks.length),
  );
  const core = samples.map(({ bloom }) => bloom['core-0']);
  assert.ok(new Set(core).size >= 3, 'The core halo should fade during its life');
  const independentlyLit = samples.some(({ bloom }) =>
    Object.entries(bloom).some(
      ([name, opacity]) =>
        name.startsWith('braids-') && opacity > 0 && Math.abs(opacity - bloom['core-0']) > 0.04,
    ),
  );
  assert.ok(independentlyLit, 'Visible strands should have independent halo opacities');
  const activeGlintFrames = samples.filter(({ glints }) => glints > 0).length;
  assert.ok(activeGlintFrames > 0 && activeGlintFrames < samples.length, 'Glints should be brief');
  assert.ok(
    samples.every(({ glints }) => glints <= 2),
    'Glints should reuse the two SVG slots',
  );
  variations.coreHalo = new Set(core).size;
  variations.independentlyLit = independentlyLit;
  variations.glintFrames = activeGlintFrames;
  return variations;
}

async function verifyCharacter({ BrowserWindow, owner, folder, characterId, setResources }) {
  const johnny = characterId === 'johnny';
  const active = johnny
    ? openCharacterStore(root, { version: '1.4.0', experimental: true }).resolve({ characterId })
    : null;
  const character = johnny ? loadCharacterAvatar(active, root) : null;
  if (johnny) assert.equal(character.rigKind, 'mesh3d', 'Install Johnny or run with --capri-only.');
  const catalog = character?.catalog ?? requireCapriAvatar(root);
  const sprite = catalog.frames.find((frame) => frame.id === catalog.defaultId);
  setResources(
    createDesktopResources({
      root,
      directory: path.join(root, 'apps/desktop'),
      catalog,
      spriteFile: sprite.file,
      avatarRoot: character?.artRoot,
      characterRig: character?.rigKind,
    }),
  );
  const { canvas } = catalog;
  const mask = { alpha: new Uint8Array(canvas.width * canvas.height).fill(255), imageSize: canvas };
  const image = { x: 25, y: 25, width: 240, height: 240 };
  const portrait = { rect: image, clip: image };
  let style;
  let reducedFlash = false;
  let drops = 0;
  const controller = new AvatarDetach({
    BrowserWindow,
    screen,
    owner,
    verification: true,
    getEffects: () => ({
      avatarDragTether: true,
      avatarDragTetherStyle: style,
      avatarDragTetherIntensity: 70,
      avatarDragTetherDeadZone: 50,
      teleportReducedFlash: reducedFlash,
    }),
    onPhase() {},
    onDragDrop: () => drops++,
  });
  const result = { characterId, styles: {} };
  const isStyle = (sample) => sample?.visible && sample.style === style && sample.paths >= 2;
  try {
    for (style of ['classic', 'realistic']) {
      const bounds = owner.getContentBounds();
      const press = { point: { x: 150, y: 135 }, at: Date.now() };
      controller.trackAttachedTether(press, { x: 680, y: 450 }, bounds, Date.now(), bounds);
      const layer = await until(
        () => controller.tetherViews.get(display.id),
        (value) => value?.ready,
        'attached overlay',
      );
      const attached = await until(() => readTether(layer.overlay), isStyle, 'attached ' + style);
      assert.equal(attached.clipped, true);
      assert.equal(attached.glintsEnabled, style === 'realistic');
      assert.equal(attached.flightEnabled, style === 'realistic');
      if (style === 'classic') assert.equal(attached.flightPainted, false);
      if (style === 'realistic') assert.equal(attached.bodyWhite, true);
      const inside = { x: bounds.x + press.point.x, y: bounds.y + press.point.y };
      controller.trackAttachedTether(press, inside, bounds, Date.now(), bounds);
      await until(() => readTether(layer.overlay), tetherHidden, 'attached cancellation');
      controller.clearTether();
      assert.equal(layer.overlay.isDestroyed(), true);
      result.styles[style] = { attached };
    }

    assert.equal(await controller.leave(portrait, sprite, canvas, mask, { x: 620, y: 490 }), true);
    const view = controller.overlay;
    await view.webContents.executeJavaScript('capriAvatarDetach.whenSettled()');
    if (johnny) {
      await until(
        () =>
          view.webContents.executeJavaScript(
            '!!document.querySelector("#parked-avatar canvas.character-mesh:not([hidden])")',
          ),
        Boolean,
        'Johnny mesh',
      );
    }
    const rect = controller.spriteRect();
    const start = {
      x: Math.round(rect.x + rect.width * 0.5),
      y: Math.round(rect.y + rect.height * 0.4),
    };
    const end = { x: start.x - 230, y: start.y - 30 };
    const across = { x: nextDisplay.workArea.x + 150, y: start.y - 30 };
    const input = (type, point) =>
      view.webContents.emit(
        'before-mouse-event',
        {},
        {
          type,
          button: 'left',
          ...point,
        },
      );
    const drag = (target) => {
      input('mouseDown', start);
      input('mouseMove', target);
    };
    for (style of ['classic', 'realistic']) {
      drag(end);
      const sample = await until(() => readTether(view), isStyle, 'held drag on the same display');
      assert.equal(controller.phase, 'detached');
      assert.equal(sample.flightEnabled, style === 'realistic');
      if (style === 'classic') assert.equal(sample.flightPainted, false);
      if (style === 'realistic') result.styles[style].motion = await sampleHeldMotion(view);
      const capture = await view.capturePage();
      writeFileSync(path.join(folder, `${characterId}-held-${style}.png`), capture.toPNG());
      input('mouseMove', start);
      await until(() => readTether(view), tetherHidden, 'cancelled drag');
      const recordedDrops = drops;
      input('mouseUp', start);
      assert.equal(drops, recordedDrops);

      drag(end);
      await until(() => readTether(view), isStyle, 'second held drag in the same display');
      input('mouseUp', end);
      await until(() => readTether(view), tetherHidden, 'release in the same display');
      assert.equal(drops, recordedDrops + 1);

      drag(across);
      const neighbor = await until(
        () => controller.tetherViews.get(nextDisplay.id),
        (value) => value?.ready,
        'second display overlay',
      );
      const crossed = await until(
        () => readTether(neighbor.overlay),
        isStyle,
        'held drag on the second display',
      );
      input('mouseUp', across);
      await until(() => readTether(view), tetherHidden, 'release outside the first display');
      assert.equal(neighbor.overlay.isDestroyed(), true);
      assert.equal(drops, recordedDrops + 2);
      result.styles[style].detached = sample;
      result.styles[style].crossed = crossed;
    }
    assert.notDeepEqual(
      result.styles.classic.detached.colors,
      result.styles.realistic.detached.colors,
    );
    reducedFlash = true;
    drag(end);
    const quiet = await until(
      () => readTether(view),
      (sample) => isStyle(sample) && !sample.glintsEnabled,
      'reduced-flash drag',
    );
    assert.equal(quiet.bodyWhite, true);
    assert.equal(quiet.flightEnabled, false);
    assert.equal(quiet.flightPainted, false);
    input('mouseMove', start);
    input('mouseUp', start);
    await until(() => readTether(view), tetherHidden, 'reduced-flash cancellation');
    result.styles.realistic.quiet = quiet;
    return result;
  } finally {
    controller.reset();
  }
}

async function runRendererHarness({ app, BrowserWindow, protocol }) {
  const folder = process.env.CAPRI_DRAG_LIGHTNING_VERIFY_DIR;
  app.setPath('userData', path.join(folder, 'profile'));
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'capri',
      privileges: { standard: true, secure: true, supportFetchAPI: true },
    },
  ]);
  await app.whenReady();
  let resources;
  protocol.handle('capri', (request) => resourceResponse(request, resources));
  const owner = new BrowserWindow({ show: false, x: 35, y: 35, width: 410, height: 580 });
  await owner.loadURL('about:blank');
  globalThis.runDragLightning = (characterId) =>
    verifyCharacter({
      BrowserWindow,
      owner,
      folder,
      characterId,
      setResources: (value) => {
        resources = value;
      },
    });
}

async function runVerification() {
  const parent = path.join(root, '.runtime/avatar-drag-lightning');
  mkdirSync(parent, { recursive: true });
  const folder = mkdtempSync(path.join(parent, 'run-'));
  const env = {
    ...process.env,
    CAPRI_DRAG_LIGHTNING_VERIFY_DIR: folder,
    TEMP: parent,
    TMP: parent,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [entry],
    env,
    timeout: 30000,
  });
  try {
    await app.firstWindow();
    const characters = process.argv.includes('--capri-only') ? ['capri'] : ['capri', 'johnny'];
    const rows = [];
    for (const id of characters)
      rows.push(await app.evaluate(async (_, id) => runDragLightning(id), id));
    const report = { passed: true, folder, rows };
    writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally {
    await app.close();
  }
}

if (process.versions.electron) {
  const runtime = await import('electron');
  runRendererHarness(runtime).catch((error) => {
    console.error(error.stack);
    runtime.app.exit(1);
  });
} else {
  await runVerification();
}

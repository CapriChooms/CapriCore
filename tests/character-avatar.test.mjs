// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { temporaryFolders } from './temporary-folders.mjs';
import {
  loadCharacterAvatar,
  loadDesktopImage,
  requireCapriAvatar,
} from '../apps/desktop/avatar-catalog.mjs';
import { avatarBodyPartAt } from '../apps/desktop/avatar-body-regions.mjs';
import { avatarPoseSegments } from '../apps/desktop/avatar-pose-motion.mjs';
import {
  mannequinFaceLayout,
  DEFAULT_MANNEQUIN_GEOMETRY,
  validateMannequinGeometry,
} from '../apps/desktop/avatar-mannequin-geometry.mjs';
import { createDesktopResources } from '../apps/desktop/main/resources.mjs';
import { resourceResponse } from '../apps/desktop/main/protocol.mjs';
import { mannequinSurfacePose } from '../apps/desktop/renderer/avatar-surface-performance.mjs';
import { CharactersPanel, slidePosition } from '../apps/desktop/renderer/characters-panel.mjs';
import {
  mannequinFaceFeatures,
  mannequinFaceLandmarks,
} from '../apps/desktop/renderer/mannequin-face.mjs';
import { root } from '../packages/runtime/src/host/paths.mjs';
import { needsArtwork, SPRITE_SET } from './artwork.mjs';

const imageFolder = temporaryFolders('capri-avatar-path-');
test(
  'Windows decodes long artwork paths from bytes and still detects missing files',
  {
    skip: process.platform !== 'win32',
  },
  () => {
    const dir = path.join(imageFolder(), 'персонаж'.repeat(14), 'x'.repeat(100));
    const file = path.join(dir, 'frame.png');
    assert.ok(file.length >= 260);
    mkdirSync(dir, { recursive: true });
    const image = {
      createFromPath: () => 'native',
      createFromBuffer: (bytes) => bytes.toString(),
      createEmpty: () => 'empty',
    };
    assert.equal(loadDesktopImage(image, 'frame.png'), 'native');
    assert.equal(loadDesktopImage(image, file), 'empty');
    writeFileSync(file, 'frame bytes');
    assert.equal(loadDesktopImage(image, file), 'frame bytes');
  },
);

test('neutral mode and damaged pack fallback leave text mode available without loading another character', () => {
  assert.equal(loadCharacterAvatar(null, root).rigKind, 'neutral');
  const incomplete = loadCharacterAvatar(
    { root, characterId: 'capri', revision: '1.0.0', manifest: { rig: '../Rig/rig.json' } },
    root,
  );
  assert.equal(incomplete.characterId, null);
  assert.ok(incomplete.warning);
  assert.ok(!incomplete.catalog.animated);
});

test(
  'desktop resource routing is restricted to the active rig assets and fixed catalog previews',
  { skip: needsArtwork(SPRITE_SET) },
  async () => {
    const catalog = requireCapriAvatar(root, {
      spriteUrl: (id) => `capri://desktop/characters/capri/1.0.0/sprite-${id}.png`,
    });
    const spriteFile = catalog.portraitFrames.find(({ id }) => id === 'neutral').file;
    const resources = createDesktopResources({
      root,
      directory: path.join(root, 'apps/desktop'),
      catalog,
      spriteFile,
      avatarRoot: root,
      characterRig: 'capri',
      startupIntro: null,
    });
    const request = (route) => resourceResponse(new Request('capri://desktop' + route), resources);
    const sprite = await request('/characters/capri/1.0.0/sprite-neutral.png');
    assert.equal(sprite.status, 200);
    assert.equal(sprite.headers.get('content-type'), 'image/png');
    assert.equal((await request('/character-previews/capri.webp')).status, 200);
    assert.equal((await request('/character-previews/johnny.webp')).status, 200);
    assert.equal((await request('/character-previews/lucy.webp')).status, 404);
    assert.equal((await request('/mannequin-wave.webp')).status, 404);
    assert.equal((await request('/characters/capri/1.0.1/sprite-neutral.png')).status, 404);
    assert.equal((await request('/characters/johnny/1.0.0/sprite-neutral.png')).status, 404);
  },
);

test('mannequin eyelids, gaze and speech remain independent in transformed and locked poses', () => {
  const rest = mannequinFaceFeatures('pose-ceiling-upside-down', 'neutral');
  assert.equal(rest.layout[2], Math.PI);
  const blink = mannequinFaceFeatures('pose-ceiling-upside-down', 'neutral', 'blink', 578);
  assert.ok(blink.eyes.every((eye) => eye.lid > 0.9));
  const gaze = mannequinFaceFeatures(
    'pose-ceiling-upside-down',
    'idle-look_left',
    null,
    0,
    'round',
  );
  assert.ok(gaze.eyes.every(({ gazeX, lid }) => gazeX < 0 && lid === 0));
  assert.ok(gaze.opening > rest.opening);
  for (const pose of ['pose-sleep', 'music-window', 'music-floor']) {
    const quiet = mannequinFaceFeatures(pose, 'neutral');
    assert.deepEqual(mannequinFaceFeatures(pose, 'happy', 'wink', 749, 'wide'), quiet);
  }
});

test('rim performances retain distinct catch, peek and pull-up phases', () => {
  const catchPose = mannequinSurfacePose('edge-hang', 0.45);
  const peek = mannequinSurfacePose('ledge-peek-below', 0.45);
  const pullup = mannequinSurfacePose('hang-pullup', 0.45);
  assert.ok(catchPose.y > peek.y);
  assert.ok(peek.y > pullup.y);
  assert.notEqual(peek.expression, pullup.expression);
});

test('mannequin swing and alpha sampling follow its own rig geometry', () => {
  const [limb] = avatarPoseSegments('pose-ceiling', 'mannequin');
  assert.notDeepEqual(limb, avatarPoseSegments('pose-ceiling')[0]);
  const [x, y] = mannequinFaceLandmarks('pose-ceiling-upside-down').face.map(
    (value) => value / 1254,
  );
  const pose = {
    poseId: 'pose-ceiling-upside-down',
    characterRig: 'mannequin',
    reducedMotion: true,
  };
  assert.equal(
    avatarBodyPartAt(x, y, () => true, pose),
    'hair',
  );
  assert.equal(
    avatarBodyPartAt(x, y, () => false, pose),
    null,
  );
});

test('pack geometry can calibrate a new face and rejects off-canvas registrations', () => {
  const authored = structuredClone(DEFAULT_MANNEQUIN_GEOMETRY);
  authored.faceCenters.neutral = [705, 379, 0.05, false, 0.87];
  const calibrated = validateMannequinGeometry(authored);
  assert.deepEqual(mannequinFaceLayout('idle-look_left', calibrated), [
    705,
    379,
    0.05,
    false,
    0.87,
  ]);
  assert.equal(
    avatarBodyPartAt(705 / 1254, 379 / 1254, () => true, {
      poseId: 'neutral',
      characterRig: 'mannequin',
      characterGeometry: calibrated,
    }),
    'hair',
  );
  authored.faceCenters.neutral[0] = 1240;
  assert.throws(() => validateMannequinGeometry(authored), /Invalid mannequin frame registration/);
});

test('carousel centers the selection and reflects wrapped slides for RTL', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((i) => slidePosition(i, 0, 5, 'ltr')),
    [0, 1, 2, -2, -1],
  );
  assert.equal(slidePosition(4, 0, 5, 'rtl'), 1);
  assert.equal(slidePosition(0, 1, 2, 'ltr'), -1);
});

test('carousel keeps the accessible card selected when the prior character leaves the catalog', () => {
  const panel = Object.create(CharactersPanel.prototype);
  Object.assign(panel, { visible: false, render() {}, refresh() {} });
  panel.selectedId = 'retired';
  panel.show({ entries: [{ id: 'capri' }], active: { characterId: 'retired' } });
  assert.equal(panel.selectedId, 'capri');

  panel.setActive(true);
  panel.move(1);
  panel.select('retired');
  assert.equal(panel.selectedId, 'capri');

  panel.show({ entries: [{ id: 'johnny' }], active: { characterId: 'retired' } });
  assert.equal(panel.selectedId, 'johnny');
  panel.show({ entries: [] });
  assert.equal(panel.selectedId, undefined);
});

test('switch feedback appears immediately, keeps the specific failure, and confirms the active character', async () => {
  const panel = Object.create(CharactersPanel.prototype);
  const initial = {
    active: { characterId: 'capri' },
    entries: [
      { id: 'capri', name: 'Capri' },
      { id: 'johnny', name: 'Johnny Silverhand' },
    ],
  };
  const pending = Promise.withResolvers();
  let requests = 0;
  Object.assign(panel, {
    value: initial,
    visible: true,
    pending: true,
    ui: { text: (message) => message },
    switchNotice: { dataset: {}, isConnected: true, scrollIntoView() {} },
    switchTitle: {},
    switchDetail: {},
    render() {
      this.renderSwitchNotice();
    },
    command() {
      requests++;
      return pending.promise;
    },
  });
  const johnny = initial.entries[1];
  const attempt = panel.request('activate', johnny);
  assert.equal(panel.switchNotice.hidden, false);
  assert.equal(panel.switchNotice.dataset.phase, 'working');
  assert.match(panel.switchTitle.textContent, /Switching.*Johnny Silverhand/);
  await panel.request('activate', johnny);
  assert.equal(requests, 1);
  panel.show({
    ...initial,
    operation: {
      action: 'activate',
      characterId: 'johnny',
      phase: 'working',
      detail: 'Stopping voice preview',
    },
  });
  assert.equal(panel.switchDetail.textContent, 'Stopping voice preview');
  pending.reject(
    new Error(
      "Error invoking remote method 'capri:characters': Error: Save or discard your changes first.",
    ),
  );
  await attempt;
  panel.show(initial);
  assert.equal(panel.switchNotice.dataset.phase, 'error');
  assert.equal(panel.switchDetail.textContent, 'Save or discard your changes first.');
  panel.command = async () => ({ ...initial, active: { characterId: 'johnny' } });
  await panel.request('activate', johnny);
  assert.equal(panel.switchNotice.dataset.phase, 'complete');
  assert.match(panel.switchTitle.textContent, /Active.*Johnny Silverhand/);
  assert.equal(panel.switchDetail.hidden, true);
});

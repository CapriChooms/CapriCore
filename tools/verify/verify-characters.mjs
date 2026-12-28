// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron as electron } from './sandboxed-electron.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';
import { openCharacterStore } from '../../packages/characters/src/store.mjs';
import { saveSettings, settingsView } from './settings-view.mjs';

const switchRuns = Number(process.env.CAPRI_CHARACTER_SWITCH_RUNS ?? 0);
assert.ok(Number.isInteger(switchRuns) && switchRuns >= 0 && switchRuns <= 30);
const idleSeconds = Number(process.env.CAPRI_CHARACTER_IDLE_SECONDS ?? 0);
assert.ok(Number.isInteger(idleSeconds) && idleSeconds >= 0 && idleSeconds <= 3600);
const output = path.join(root, '.runtime/character-ui-verification');
mkdirSync(output, { recursive: true });
const folder = mkdtempSync(path.join(output, 'run-'));
mkdirSync(path.join(folder, 'data'));
writeFileSync(
  path.join(folder, 'data/characters.json'),
  JSON.stringify({
    schemaVersion: 1,
    initialized: true,
    active: null,
    installed: [],
  }),
);
const chatRequests = [];
const gateway = createServer(async (request, response) => {
  if (request.url === '/v1/chat/completions') {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    chatRequests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
    response.setHeader('Content-Type', 'text/event-stream');
    response.end('data: {"choices":[{"delta":{"content":"Fixture reply."}}]}\n\ndata: [DONE]\n\n');
    return;
  }
  request.resume();
  response.setHeader('Content-Type', 'application/json');
  response.end('{"data":[]}');
});
await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));

const env = {
  ...process.env,
  CAPRI_DESKTOP_VERIFICATION_DIR: folder,
  CAPRI_DESKTOP_VERIFICATION_PORT: String(gateway.address().port),
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
  CAPRI_DESKTOP_VERIFICATION_CHARACTERS: '1',
  CAPRI_DESKTOP_VERIFICATION_ASR: '0',
  CAPRI_DESKTOP_VERIFICATION_VOICE: '0',
};
delete env.ELECTRON_RUN_AS_NODE;
const require = createRequire(import.meta.url);
const report = { passed: false, folder, checks: [], errors: [], screenshots: [] };
const johnnyLabel = 'Johnny Silverhand · 3D';
const launch = () =>
  electron.launch({
    executablePath: process.env.CAPRI_VERIFICATION_ELECTRON ?? require('electron'),
    args: [path.join(root, 'apps/desktop/main.mjs'), '--verification'],
    env,
    timeout: 60000,
  });
let application;
const check = (name) => {
  report.checks.push(name);
  console.log('PASS ' + name);
};
try {
  application = await launch();
  application.on('window', (page) =>
    page.on('pageerror', (error) => report.errors.push(error.message)),
  );
  const companion = await application.firstWindow();
  companion.on('pageerror', (error) => report.errors.push(error.message));
  await companion.waitForSelector('body[data-initialized="true"]');
  const nativeWindow = await application.browserWindow(companion);
  const windowId = await nativeWindow.evaluate((value) => value.id);
  const pid = application.process().pid;
  const settings = await settingsView(application, 'characters');
  const panel = settings.locator('#characters-panel');
  const centered = panel.locator('.character-slide[data-position="center"] strong');
  const stage = panel.locator('[data-characters="stage"]');
  const getCharacters = () =>
    settings.evaluate(() => window.capri.characters({ action: 'snapshot' }));
  const personality = () => settings.evaluate(() => window.capri.getPersonality());
  const editPersonality = async (expected, text, style) => {
    await settings.locator('[data-section="personality"]').click();
    const editor = settings.locator('#personality-text');
    await settings.waitForFunction(
      (value) => document.getElementById('personality-text')?.value === value,
      expected,
    );
    await editor.fill(text);
    await settings.locator('#communication-style').selectOption(style);
    await saveSettings(settings);
    await settings.waitForFunction(
      async (value) => (await window.capri.getPersonality()).text === value,
      text,
    );
    assert.equal((await personality()).communicationStyle, style);
  };
  const facts = async () =>
    (await settings.evaluate(() => window.capri.readSavedMemory())).items.map(({ text }) => text);
  const saveFact = async (text) =>
    assert.equal(
      (await settings.evaluate((value) => window.capri.saveMemory(value), text)).saved,
      true,
    );
  const characterWorkspace = (id) =>
    id === 'capri'
      ? path.join(folder, 'workspace')
      : path.join(folder, 'data', 'characters', id, 'workspace');
  const assertGatewayWorkspace = (id) => {
    const config = JSON.parse(readFileSync(path.join(folder, 'openclaw/openclaw.json'), 'utf8'));
    assert.equal(config.agents.defaults.workspace, characterWorkspace(id));
    assert.equal(config.agents.entries.capri.workspace, characterWorkspace(id));
  };
  const teleportSound = async (preset) => {
    await settings.locator('[data-section="teleport"]').click();
    const select = settings.locator('#teleport-sound');
    await select.waitFor();
    assert.equal(await select.inputValue(), preset);
    assert.deepEqual(
      await select.locator('option').evaluateAll((options) => options.map(({ value }) => value)),
      ['off', 'spark', 'thunder', 'pulse', 'johnny'],
    );
    return select;
  };
  const saveFrame = async (name, locator) => {
    const file = path.join(folder, name + '.png');
    await locator.screenshot({ path: file, animations: 'disabled' });
    report.screenshots.push(file);
  };
  const poseTransition = async (host, change, nextPose, saveDeparture) => {
    await host.evaluate((node, capture) => {
      const start = performance.now();
      const phases = {};
      let frame;
      node.poseTransitionFixture = new Promise((resolve) => {
        function inspect(now) {
          const mesh = node.querySelector('canvas.character-mesh');
          const overlay = node.querySelector('canvas.character-pose-teleport');
          const stage = overlay?.dataset.stage;
          if (stage && !overlay.hidden) {
            phases[stage] ??= { since: now, opacity: getComputedStyle(mesh).opacity };
            if (capture && stage === 'depart' && !frame && now - phases.depart.since >= 100)
              frame = overlay.toDataURL('image/png').split(',')[1];
          }
          if ((!stage && phases.depart) || now - start > 4500) {
            resolve({
              phases,
              frame,
              pose: mesh.dataset.motion,
              opacity: getComputedStyle(mesh).opacity,
              elapsed: Math.round(now - start),
              visibility: document.visibilityState,
            });
            return;
          }
          requestAnimationFrame(inspect);
        }
        requestAnimationFrame(inspect);
      });
    }, Boolean(saveDeparture));
    await change();
    const observed = await host.evaluate((node) => node.poseTransitionFixture);
    const { frame, ...diagnostic } = observed;
    assert.deepEqual(
      Object.keys(observed.phases),
      ['depart', 'arrive'],
      JSON.stringify(diagnostic),
    );
    assert.equal(observed.phases.depart.opacity, '0');
    assert.equal(observed.phases.arrive.opacity, '0');
    assert.equal(observed.pose, nextPose);
    assert.equal(observed.opacity, '1');
    if (saveDeparture) {
      assert.ok(frame);
      const file = path.join(folder, saveDeparture + '.png');
      writeFileSync(file, Buffer.from(frame, 'base64'));
      report.screenshots.push(file);
    }
  };
  const ready = (id) =>
    id === 'johnny'
      ? companion.waitForSelector('#sprite-region.mesh-ready', { timeout: 90000 })
      : companion.waitForFunction(
          (character) => {
            const node = document.getElementById('sprite');
            return (
              document.body.dataset.initialized === 'true' &&
              node?.complete &&
              node.naturalWidth > 0 &&
              new URL(node.src).pathname.startsWith('/characters/' + character + '/')
            );
          },
          id,
          { timeout: 90000 },
        );
  const history = async () => (await companion.evaluate(() => window.capri.bootstrap())).messages;
  const confirmAction = async (locator, answer = 'confirm') => {
    await locator.click();
    const confirmation = settings.locator('#confirmation-dialog[open]');
    await confirmation.waitFor();
    await confirmation.locator('[data-choice="' + answer + '"]').click();
  };
  const verifyGallery = async (gallery, character) => {
    await gallery.locator('[data-gallery-category="animations"]').click();
    const ids = await gallery
      .locator('[data-gallery-item]')
      .evaluateAll((buttons) => buttons.map((button) => button.dataset.galleryItem));
    assert.equal(ids.length, 46);
    for (const id of ids) {
      await gallery
        .locator('[data-gallery-item="' + id + '"]')
        .evaluate((button) => button.click());
      try {
        await settings.waitForFunction(
          (clip) => {
            const art = document.querySelector('.avatar-gallery-art');
            const status = document.getElementById('avatar-gallery-status');
            if (!status.hidden) throw new Error(status.textContent);
            return (
              art.dataset.galleryPlaying === clip &&
              Boolean(
                art.querySelector(
                  '.avatar-gallery-canvas:not([hidden]), .avatar-wave:not([hidden]), ' +
                    '.avatar-surface-performance:not([hidden]), .avatar-headpat-hearts',
                ),
              )
            );
          },
          id,
          { timeout: 5000 },
        );
      } catch (error) {
        throw new Error(character + ' gallery did not render ' + id, { cause: error });
      }
    }
    check(character + ' rendered all ' + ids.length + ' gallery previews');
  };

  assert.equal((await getCharacters()).firstRun, true);
  assert.equal(await panel.locator('[data-characters="skip"]').count(), 0);
  await assert.rejects(
    settings.evaluate(() => capri.characters({ action: 'skip' })),
    /Invalid character request/,
  );
  const blockedWithoutCharacter = () =>
    companion.evaluate(() =>
      capri.send({ id: crypto.randomUUID(), text: 'Can I chat without selecting a character?' }),
    );
  assert.deepEqual(await blockedWithoutCharacter(), { ok: false, message: 'Choose a character' });
  check('an old explicitly skipped profile must select a character before chat can run');
  assert.deepEqual(
    (await getCharacters()).entries.map(({ id }) => id),
    ['capri', 'johnny'],
  );
  for (const id of ['Capri', 'Johnny', 'Lucy'])
    assert.equal(existsSync(path.join(folder, 'Characters', id)), false);
  await panel.locator('[data-characters="welcome"]').waitFor();
  await settings.waitForFunction(() => {
    const images = [...document.querySelectorAll('.character-slide img')];
    return images.length >= 2 && images.every((image) => image.complete && image.naturalWidth > 0);
  });
  assert.equal(await centered.textContent(), 'Capri');
  await settings.waitForFunction(
    () => {
      const right = document.querySelector('.character-slide[data-position="right"]');
      return right && getComputedStyle(right).filter === 'saturate(0)';
    },
    null,
    { timeout: 15000 },
  );
  await saveFrame('01-carousel-capri', panel);
  check('first-run catalog previews decode without installing either character');

  await panel.getByRole('button', { name: 'Next character' }).click();
  assert.equal(await centered.textContent(), johnnyLabel);
  assert.equal((await getCharacters()).active, null);
  await stage.focus();
  await stage.press('ArrowLeft');
  assert.equal(await centered.textContent(), 'Capri');
  await stage.press('ArrowRight');
  assert.equal(await centered.textContent(), johnnyLabel);
  await saveFrame('02-carousel-johnny', panel);
  check(
    'click and keyboard navigation preview both rendered cards without selecting the active character',
  );

  const install = panel.locator('[data-character-action="install"]');
  await confirmAction(install, 'cancel');
  assert.equal((await getCharacters()).active, null);
  assert.equal(existsSync(path.join(folder, 'Characters', 'Johnny')), false);
  await confirmAction(install);
  await ready('johnny');
  const johnnySound = await teleportSound('johnny');
  await settings.evaluate(() => {
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const oscillator = createOscillator.call(this);
      const start = oscillator.start.bind(oscillator);
      oscillator.start = (...args) => {
        globalThis.teleportPreviewOscillatorType = oscillator.type;
        return start(...args);
      };
      return oscillator;
    };
  });
  await settings.locator('#teleport-preview-play').click();
  await settings.waitForFunction(() => globalThis.teleportPreviewOscillatorType === 'sawtooth');
  await johnnySound.selectOption('pulse');
  await settings.locator('#teleport-preview-play').click();
  await settings.waitForFunction(() => globalThis.teleportPreviewOscillatorType === 'sine');
  await saveSettings(settings);
  assert.equal(
    (await companion.evaluate(() => window.capri.bootstrap())).companion.teleportSound,
    'pulse',
  );
  assert.equal((await getCharacters()).active?.characterId, 'johnny');
  assert.equal(
    (await companion.evaluate(() => window.capri.bootstrap())).microphone.wakeName,
    'Johnny',
  );
  assert.match(
    await companion.locator('#message').getAttribute('placeholder'),
    /Johnny Silverhand/,
  );
  assert.equal(await companion.locator('#sprite-region').getAttribute('title'), null);
  const rendererMarker = await companion.evaluate(() => {
    globalThis.verificationCharacterRenderer = crypto.randomUUID();
    return globalThis.verificationCharacterRenderer;
  });
  const verifyRenderer = async () => {
    if (process.env.CAPRI_DESKTOP_VERIFICATION_CHARACTER_RELOAD === '1') return;
    assert.equal(
      await companion.evaluate(() => globalThis.verificationCharacterRenderer),
      rendererMarker,
    );
  };
  await saveFrame('03-johnny-companion', companion.locator('#avatar-viewport'));
  check(
    'Johnny activation downloads nothing with a prepared local artifact and displays its own portrait',
  );
  await nativeWindow.evaluate((value) => {
    value.show();
    value.focus();
  });
  await companion.emulateMedia({ reducedMotion: 'no-preference' });
  const homePose = companion.locator('#sprite-region');
  await homePose.locator('canvas.character-mesh[data-motion="idle"]').waitFor();
  await poseTransition(
    homePose,
    () =>
      companion.evaluate(() => {
        const input = document.getElementById('message');
        input.value = 'Synthetic pose transition';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }),
    'listen',
    'johnny-companion-pose-split',
  );
  await companion.evaluate(() => {
    const input = document.getElementById('message');
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  check('Johnny replaces a real home pose change with digital departure and assembly');
  await homePose.locator('canvas.character-mesh[data-motion="idle"]').waitFor();
  const detachedOpened = application.waitForEvent('window', { timeout: 15000 });
  await companion.evaluate(() => document.getElementById('avatar-detach').click());
  const detached = await detachedOpened;
  await detached.waitForURL('capri://desktop/avatar-detach.html');
  await companion.waitForSelector('body[data-avatar-detach="detached"]');
  const parkedPose = detached.locator('#parked-avatar .avatar-portrait');
  const floorPose = parkedPose.locator('canvas.character-mesh[data-motion="sit-floor"]');
  await floorPose.waitFor();
  await detached.evaluate(() => window.capriAvatarDetach.whenSettled());
  await companion.evaluate(() =>
    window.capri.avatarStatus({
      text: 'Listening',
      color: '#8ef5ed',
      motion: 'listen',
    }),
  );
  await detached.waitForFunction(
    () => document.getElementById('avatar-status').textContent === 'Listening',
  );
  assert.equal(await floorPose.isVisible(), true);
  assert.equal(await parkedPose.locator('canvas.character-pose-teleport:not([hidden])').count(), 0);
  assert.equal(await detached.locator('#teleport-effect').isHidden(), true);
  await companion.evaluate(() => document.getElementById('avatar-detach').click());
  await companion.waitForSelector('body[data-avatar-detach="attached"]');
  check(
    'Detached Johnny remains seated on the floor when listening without restarting the travel overlay',
  );
  const marker = 'Johnny-only fixture conversation';
  await companion.waitForSelector('body[data-phase="ready"]');
  await companion.evaluate((text) => window.capri.send({ id: crypto.randomUUID(), text }), marker);
  await companion.waitForFunction(async (text) => {
    const { activeTurnId, messages } = await window.capri.bootstrap();
    return !activeTurnId && messages.some((item) => item.role === 'user' && item.text === text);
  }, marker);
  assertGatewayWorkspace('johnny');
  assert.match(
    await companion.locator('#input-dock').getAttribute('aria-label'),
    /Johnny Silverhand/,
  );
  assert.match(await companion.locator('#voice-volume-label').textContent(), /Johnny Silverhand/);
  const johnnyPersonality = await personality();
  assert.match(johnnyPersonality.text, /^# Johnny Silverhand\b/);
  assert.equal(johnnyPersonality.original, johnnyPersonality.text);
  const johnnyRequest = chatRequests.find(({ messages }) =>
    messages.some(({ role, content }) => role === 'user' && content.includes(marker)),
  );
  const johnnyPrompt = johnnyRequest?.messages.find(({ role }) => role === 'system')?.content;
  assert.ok(johnnyPrompt?.includes(johnnyPersonality.text));
  assert.doesNotMatch(
    johnnyPrompt,
    /in Capri's voice|You are Capri, a fictional personal companion/,
  );
  check('the desktop chat sends the active Johnny Silverhand profile to the model');
  const johnnyCustom = 'Johnny keeps a logbook and answers like a field engineer.';
  const johnnyFact = 'My Johnny-only verification fact is a silver satellite.';
  await editPersonality(johnnyPersonality.text, johnnyCustom, 'business');
  await saveFact(johnnyFact);
  assert.ok((await facts()).includes(johnnyFact));
  await settings.locator('[data-section="characters"]').click();
  await panel.waitFor();

  const gallery = settings.locator('#avatar-gallery-panel');
  const johnnyGallery = panel.locator('[data-character-action="gallery"]');
  await johnnyGallery.waitFor();
  await panel.locator('[data-mesh-option="quality"]').waitFor();
  const fps = panel.locator('[data-mesh-option="fps"]');
  assert.equal(await fps.inputValue(), '24');
  await fps.selectOption('60');
  assert.equal(
    await settings.evaluate(
      () => JSON.parse(localStorage.getItem('capri.character3d.johnny.v1')).fps,
    ),
    60,
  );
  await fps.selectOption('24');
  assert.equal(await panel.locator('.character-motion-editor').count(), 0);
  await johnnyGallery.click();
  await gallery.waitFor();
  const johnnyCanvas = gallery.locator('canvas.character-mesh');
  await johnnyCanvas.waitFor({ timeout: 60000 });
  assert.equal(await gallery.locator('.avatar-gallery-stage').getAttribute('title'), null);
  assert.equal(await gallery.locator('[data-gallery-category="expressions"]').isHidden(), true);
  assert.deepEqual(
    await gallery
      .locator('[data-gallery-item]')
      .evaluateAll((buttons) => buttons.map(({ dataset }) => dataset.galleryItem)),
    ['idle', 'listen', 'think', 'sit-floor', 'sit-edge'],
  );
  const galleryPose = gallery.locator('.avatar-gallery-art');
  await poseTransition(
    galleryPose,
    () => gallery.locator('[data-gallery-item="listen"]').click(),
    'listen',
    'johnny-gallery-pose-split',
  );
  await saveFrame('johnny-gallery-pose', gallery);
  await gallery.locator('[data-gallery-item="listen"]').click();
  assert.equal(await galleryPose.locator('canvas.character-pose-teleport[data-stage]').count(), 0);
  await settings.emulateMedia({ reducedMotion: 'reduce' });
  await gallery.locator('[data-gallery-item="think"]').click();
  await galleryPose.locator('canvas.character-mesh[data-motion="think"]').waitFor();
  assert.equal(await galleryPose.locator('canvas.character-pose-teleport[data-stage]').count(), 0);
  await settings.emulateMedia({ reducedMotion: 'no-preference' });
  check('Gallery pose changes reuse the digital effect and skip repeats and reduced motion');
  const orbitState = () =>
    settings.evaluate(() => localStorage.getItem('capricore.johnny.orbit.v1'));
  const savedOrbit = await orbitState();
  const art = await gallery.locator('.avatar-gallery-art').boundingBox();
  const centerX = art.x + art.width / 2;
  const centerY = art.y + art.height / 2;
  await settings.mouse.move(centerX, centerY);
  await settings.mouse.down({ button: 'right' });
  await settings.mouse.move(centerX + art.width * 0.32, centerY, { steps: 4 });
  await settings.mouse.up({ button: 'right' });
  assert.equal(await orbitState(), savedOrbit);
  await saveFrame('johnny-gallery-orbit', gallery);
  await gallery.locator('#avatar-gallery-reset').click();
  await gallery.locator('[data-gallery-category="animations"]').click();
  await gallery.locator('[data-gallery-item="talk"]').click();
  await gallery.locator('canvas.character-mesh[data-motion="talk"]').waitFor();
  assert.equal(await gallery.locator('#avatar-gallery-play').textContent(), 'Stop');
  await gallery.locator('#avatar-gallery-play').click();
  assert.equal(await gallery.locator('#avatar-gallery-play').textContent(), 'Play animation');
  await gallery.locator('[data-gallery-item="guitar"]').click();
  await gallery.locator('canvas.character-mesh[data-motion="guitar"]').waitFor();
  await saveFrame('johnny-gallery-guitar', gallery);
  if (process.env.CAPRI_CHARACTER_FULL_GALLERY === '1') {
    const expected = [
      'idle',
      'listen',
      'think',
      'sit-floor',
      'sit-edge',
      'talk',
      'guitar',
      'shrug',
      'point',
      'fingerSnap',
      'bow',
      'middleFinger',
      'guitarWide',
      'guitarFloor',
      'guitarFloorWide',
    ];
    assert.deepEqual(
      await gallery
        .locator('[data-gallery-item]')
        .evaluateAll((buttons) => buttons.map(({ dataset }) => dataset.galleryItem)),
      expected,
    );
    for (const id of expected) {
      await gallery
        .locator('[data-gallery-item="' + id + '"]')
        .evaluate((button) => button.click());
      await gallery.locator('canvas.character-mesh[data-motion="' + id + '"]').waitFor();
    }
    check('Johnny rendered all ' + expected.length + ' mesh animation previews');
  }
  check(
    'Johnny previews poses, lip sync, and guitar in Avatar gallery with an optional 60 FPS limit',
  );

  await settings.locator('[data-section="characters"]').click();
  await panel.waitFor();
  await johnnyCanvas.waitFor({ state: 'detached' });
  assert.equal(await centered.textContent(), johnnyLabel);
  await stage.focus();
  await stage.press('ArrowLeft');
  assert.equal(await centered.textContent(), 'Capri');
  await confirmAction(install);
  await ready('capri');
  const capriSound = await teleportSound('spark');
  await capriSound.selectOption('johnny');
  await saveSettings(settings);
  assert.equal(
    (await companion.evaluate(() => window.capri.bootstrap())).companion.teleportSound,
    'johnny',
  );
  assert.equal((await getCharacters()).active?.characterId, 'capri');
  assert.match(await companion.locator('#input-dock').getAttribute('aria-label'), /Capri/);
  assert.match(
    await companion.locator('#sprite-region').getAttribute('title'),
    /Drag Capri.*Scroll to zoom/,
  );
  assertGatewayWorkspace('capri');
  const capriPersonality = await personality();
  assert.notEqual(capriPersonality.original, johnnyPersonality.original);
  assert.equal(capriPersonality.text, capriPersonality.original);
  assert.equal(capriPersonality.communicationStyle, 'neutral');
  assert.ok(!(await facts()).includes(johnnyFact));
  await assert.rejects(
    settings.evaluate(
      ({ epoch }) => window.capri.savePersonality('Stale Johnny edit', epoch),
      johnnyPersonality,
    ),
    /active character changed/,
  );
  const capriCustom = 'Capri answers like a pilot and tells vivid stories.';
  const capriFact = 'My Capri-only verification fact is a red hovercraft.';
  await editPersonality(capriPersonality.text, capriCustom, 'wild');
  await saveFact(capriFact);
  assert.ok((await facts()).includes(capriFact));
  await settings.locator('[data-section="characters"]').click();
  await panel.waitFor();
  assert.equal(
    (await history()).some((item) => item.text === marker),
    false,
  );
  assert.equal(application.process().pid, pid);
  assert.equal(await nativeWindow.evaluate((value) => value.id), windowId);
  await verifyRenderer();
  await saveFrame('05-capri-companion', companion.locator('#avatar-viewport'));
  check(
    'switching from Johnny to Capri replaces the artwork in the same native window and Electron process',
  );
  if (process.env.CAPRI_CHARACTER_FULL_GALLERY === '1') {
    await settings.locator('[data-section="avatar-gallery"]').click();
    await verifyGallery(gallery, 'Capri');
    await settings.locator('[data-section="characters"]').click();
    await panel.waitFor();
  }

  await panel.getByRole('button', { name: 'Next character' }).click();
  assert.equal(await centered.textContent(), johnnyLabel);
  await panel.locator('[data-character-action="activate"]').click();
  await ready('johnny');
  await teleportSound('pulse');
  check(
    'both characters expose four teleport sounds and Off, preview the selected sound, and retain separate choices',
  );
  assertGatewayWorkspace('johnny');
  const returningJohnny = await personality();
  assert.equal(returningJohnny.text, johnnyCustom);
  assert.equal(returningJohnny.communicationStyle, 'business');
  assert.ok((await facts()).includes(johnnyFact));
  assert.ok(!(await facts()).includes(capriFact));
  await settings.locator('[data-section="personality"]').click();
  await settings.waitForFunction(
    (text) => document.getElementById('personality-text')?.value === text,
    johnnyCustom,
  );
  await confirmAction(settings.locator('#personality-reset'));
  await settings.waitForFunction(
    async (text) => (await window.capri.getPersonality()).text === text,
    johnnyPersonality.original,
  );
  assert.equal((await personality()).communicationStyle, 'business');
  assert.equal(
    readFileSync(path.join(characterWorkspace('capri'), 'PERSONALITY.md'), 'utf8').trim(),
    capriCustom,
  );
  await settings.locator('[data-section="characters"]').click();
  await panel.waitFor();
  check('personality defaults, edits, communication styles and long-term notes are independent');
  assert.equal(application.process().pid, pid);
  assert.equal(await nativeWindow.evaluate((value) => value.id), windowId);
  await verifyRenderer();
  assert.equal(
    (await history()).some((item) => item.text === marker),
    true,
  );
  check('returning to the installed Johnny revision switches without a transfer or restart');
  check('Capri and Johnny histories are isolated and the previous history is restored');

  for (const [from, to] of [
    ['johnny', 'capri'],
    ['capri', 'johnny'],
  ]) {
    await companion.waitForFunction(() => !document.getElementById('avatar-detach').disabled);
    const overlayOpened = application.waitForEvent('window', { timeout: 15000 });
    await companion.evaluate(() => document.getElementById('avatar-detach').click());
    const overlay = await overlayOpened;
    await overlay.waitForURL('capri://desktop/avatar-detach.html');
    await companion.waitForSelector('body[data-avatar-detach="detached"]');
    await overlay.locator('#parked-avatar:not([hidden])').waitFor();
    await overlay.evaluate(() => window.capriAvatarDetach.whenSettled());
    if (from === 'johnny') {
      await overlay
        .locator('#parked-avatar canvas.character-mesh[data-motion="sit-floor"]')
        .waitFor();
    } else {
      await overlay.waitForFunction(() => {
        const sprite = document.querySelector('#parked-avatar .avatar-portrait img');
        return (
          sprite?.naturalWidth > 0 && new URL(sprite.src).pathname.startsWith('/characters/capri/')
        );
      });
    }

    const overlayClosed = overlay.waitForEvent('close', { timeout: 15000 });
    const activated = await settings.evaluate(
      (characterId) => window.capri.characters({ action: 'activate', characterId }),
      to,
    );
    assert.equal(activated.active?.characterId, to);
    await overlayClosed;
    await companion.waitForSelector('body[data-avatar-detach="attached"]');
    await ready(to);
    assert.equal(application.process().pid, pid);
    assert.equal(await nativeWindow.evaluate((value) => value.id), windowId);
    await verifyRenderer();
  }
  check(
    'Switching characters in either direction retires the old desktop overlay and restores the attached portrait',
  );

  if (switchRuns) {
    const processMemory = () =>
      application.evaluate(({ app, BrowserWindow }) => {
        const renderers = new Map(
          BrowserWindow.getAllWindows().map(({ webContents }) => [
            webContents.getOSProcessId(),
            new URL(webContents.getURL() || 'about:blank').pathname,
          ]),
        );
        return app.getAppMetrics().map(({ pid, type, memory }) => ({
          pid,
          type,
          renderer: renderers.get(pid),
          memoryKiB: memory.privateBytes ?? memory.workingSetSize ?? 0,
        }));
      });
    const sum = (processes) => processes.reduce((total, { memoryKiB }) => total + memoryKiB, 0);
    const samples = [];
    const switchTo = async (characterId) => {
      const from = performance.now();
      const result = await settings.evaluate(
        (id) => window.capri.characters({ action: 'activate', characterId: id }),
        characterId,
      );
      assert.equal(result.active?.characterId, characterId);
      await ready(characterId);
      return performance.now() - from;
    };
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve, 12000));
      return processMemory();
    };
    const baseline = await settle();
    let midpoint;
    for (let index = 0; index < switchRuns; index++) {
      const characterId = index % 2 === 0 ? 'capri' : 'johnny';
      const ms = await switchTo(characterId);
      assert.equal(application.process().pid, pid);
      assert.equal(await nativeWindow.evaluate((value) => value.id), windowId);
      await verifyRenderer();
      samples.push({ characterId, ms: Math.round(ms), memoryKiB: sum(await processMemory()) });
      if (switchRuns >= 10 && index + 1 === Math.floor(switchRuns / 2)) midpoint = await settle();
    }
    if (switchRuns % 2) await switchTo('johnny');
    const immediate = await processMemory();
    const settled = await settle();
    report.switchSamples = {
      baselineKiB: sum(baseline),
      baseline,
      ...(midpoint && { midpoint, midpointKiB: sum(midpoint) }),
      immediateKiB: sum(immediate),
      immediate,
      settledKiB: sum(settled),
      settled,
      samples,
    };
    check(switchRuns + ' additional activations retained the native window and app process');
  }

  await settings.evaluate(() =>
    window.capri.characters({
      action: 'remove',
      characterId: 'capri',
      revision: '1.0.0',
      confirmed: true,
    }),
  );
  assert.equal((await getCharacters()).entries.find(({ id }) => id === 'capri').installed, false);
  assert.equal((await getCharacters()).active?.characterId, 'johnny');
  assert.equal(
    (await history()).some((item) => item.text === marker),
    true,
  );
  check('removing the inactive package preserves the active character and its conversation');

  await settings.evaluate(
    (revision) =>
      capri.characters({
        action: 'remove',
        characterId: 'johnny',
        revision,
        confirmed: true,
      }),
    (await getCharacters()).active.revision,
  );
  assert.equal((await getCharacters()).firstRun, true);
  await panel.locator('[data-characters="welcome"]').waitFor();
  assert.deepEqual(await blockedWithoutCharacter(), { ok: false, message: 'Choose a character' });
  await panel
    .locator('.character-slide')
    .filter({ hasText: johnnyLabel })
    .evaluate((b) => b.click());
  await confirmAction(panel.locator('[data-character-action="install"]'));
  await ready('johnny');
  await companion.waitForSelector('body[data-phase="ready"]');
  assert.ok((await history()).some((item) => item.text === marker));
  check('removing the final package reopens selection, and reinstalling restores its conversation');

  await application.close();
  application = null;
  const oldSelection = { characterId: 'lucy', revision: '1.0.0' };
  const store = openCharacterStore(folder);
  const registryFile = path.join(folder, 'data/characters.json');
  const registry = JSON.parse(readFileSync(registryFile, 'utf8'));
  registry.active = oldSelection;
  const retiredReceipt = {
    ...oldSelection,
    directory: 'Lucy',
    bytes: 1,
    inventorySha256: '0'.repeat(64),
  };
  registry.installed.push(retiredReceipt);
  writeFileSync(registryFile, JSON.stringify(registry));
  const oldWorkspace = characterWorkspace('lucy');
  const oldPersonality = path.join(oldWorkspace, 'PERSONALITY.md');
  const legacyText = 'Original mannequin profile. Keep these edits.';
  mkdirSync(oldWorkspace, { recursive: true });
  writeFileSync(oldPersonality, legacyText);

  application = await launch();
  application.on('window', (page) =>
    page.on('pageerror', (error) => report.errors.push(error.message)),
  );
  const restarted = await application.firstWindow();
  await restarted.waitForSelector('#sprite-region.mesh-ready', { timeout: 90000 });
  assert.equal(store.snapshot().active.characterId, 'johnny');
  assert.ok(
    JSON.parse(readFileSync(registryFile)).installed.some(
      ({ characterId }) => characterId === oldSelection.characterId,
    ),
  );
  assert.equal(readFileSync(oldPersonality, 'utf8'), legacyText);
  const updated = await settingsView(application, 'characters');
  const entries = await updated.evaluate(
    async () => (await capri.characters({ action: 'snapshot' })).entries,
  );
  assert.deepEqual(
    entries.map(({ id }) => id),
    ['capri', 'johnny'],
  );
  check(
    'a retired selection switches to the installed Johnny pack and preserves the previous profile',
  );

  if (idleSeconds) {
    await application.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.setAlwaysOnTop(false);
    });
    const activeHistory = await restarted.evaluate(
      async () => (await window.capri.bootstrap()).messages,
    );
    assert.ok(activeHistory.some(({ text }) => text === marker));
    const started = performance.now();
    const target = started + idleSeconds * 1000;
    const samples = [];
    report.idle = { requestedSeconds: idleSeconds, samples };
    while (true) {
      const now = performance.now();
      const processes = await application.evaluate(({ app }) =>
        app.getAppMetrics().map(({ type, memory }) => ({
          type,
          memoryKiB: memory.privateBytes ?? memory.workingSetSize ?? 0,
        })),
      );
      samples.push({ elapsedSeconds: Math.round((now - started) / 1000), processes });
      if (now >= target) break;
      await delay(Math.min(60000, target - now));
    }
    assert.equal(store.snapshot().active.characterId, 'johnny');
    assert.deepEqual(
      await restarted.evaluate(async () => (await window.capri.bootstrap()).messages),
      activeHistory,
    );
    check('the restarted window and conversation survive the configured idle period');
  }

  assert.deepEqual(report.errors, []);
  report.passed = true;
} finally {
  await application?.close().catch(() => {});
  await new Promise((resolve) => gateway.close(resolve));
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}

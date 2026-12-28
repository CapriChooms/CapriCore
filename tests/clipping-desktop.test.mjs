// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { registerClipping } from '../apps/desktop/main/clipping.mjs';
import {
  defaultClippingShortcuts,
  validateClippingShortcuts,
} from '../apps/desktop/main/clipping-shortcuts.mjs';
import { CapriCore } from '../packages/core/src/index.mjs';
import { clipDefaults } from '../packages/skills/src/clipping/settings.mjs';

test('Clipping shortcuts validate aliases, conflicts and arbitrary clip lengths', () => {
  const options = {
    ...defaultClippingShortcuts,
    toggleReplay: 'Ctrl + alt + f9',
    toggleRecording: 'F7',
    clips: [
      { seconds: 37, accelerator: 'Alt+Shift+F11' },
      { seconds: 600, accelerator: 'Alt+Shift+F12' },
    ],
  };
  assert.equal(validateClippingShortcuts(options, 'win32').toggleReplay, 'Control+Alt+F9');
  for (const change of [
    { saveClip: 'CommandOrControl+Alt+F9' },
    { toggleRecording: 'Control+Shift+Space' },
    { toggleReplay: 'A' },
    { toggleReplay: 'Ctrl+Control+F9' },
    { toggleReplay: 'Ctrl+' },
    { clips: [{ seconds: 601, accelerator: 'F2' }] },
    { clips: [{ seconds: 1.5, accelerator: 'F8' }] },
  ])
    assert.throws(() => validateClippingShortcuts({ ...options, ...change }, 'win32'));
  assert.doesNotThrow(() =>
    validateClippingShortcuts({ ...options, saveClip: 'Cmd+Alt+F9' }, 'darwin'),
  );
});

test('local shortcut and folder settings persist, drive both modes and release disabled keys', async () => {
  using dir = mkdtempDisposableSync(path.join(tmpdir(), 'capri-clipping-host-'));
  const registrations = new Map();
  const captures = [];
  const feedback = [];
  const outputs = [];
  const resized = [];
  let enabled = true;
  const defaultFolder = path.join(dir.path, 'Videos');
  const customFolder = path.join(dir.path, 'Видеозаписи');
  let selection = customFolder;
  let visible = true;
  let available = true;
  const actor = { role: 'settings' };
  const primary = { id: 'primary', width: 1280, height: 720, hz: 60 };
  let displays = [primary];
  function create() {
    const core = new CapriCore();
    return registerClipping({
      skills: {
        register(definition, ports) {
          core.register(definition, {
            ...ports,
            inspect: () => ({}),
            open(_options, session) {
              captures.push(session.mode);
              return {
                async prepareRetention(seconds) {
                  if (seconds === 600) throw Error('storage');
                  return () => resized.push(seconds);
                },
                async save(_signal, seconds) {
                  return { seconds, bytes: 42 };
                },
                async finish() {
                  return { seconds: 700, bytes: 42 };
                },
              };
            },
          });
        },
        subscribe: core.subscribe.bind(core),
        call: core.call.bind(core),
      },
      root: dir.path,
      state: dir.path,
      folder: () => defaultFolder,
      chooseDirectory: async () => selection,
      enabled: () => enabled,
      createDeviceProvider: () => async () => ({ displays, encoders: { h264: 'test' } }),
      visible: () => visible,
      available: () => available,
      clipEditor: {
        id: 'local-clip',
        open: (id) => id === 'local-clip',
        close() {},
      },
      changed() {},
      installation() {},
      feedback: (entry) => feedback.push(entry),
      shell: {
        openPath: async (target) => {
          outputs.push(target);
          return '';
        },
      },
      screen: {},
      globalShortcut: {
        register(key, callback) {
          if (key === 'F12') return false;
          assert.ok(!registrations.has(key));
          registrations.set(key, callback);
          return true;
        },
        unregister: (key) => registrations.delete(key),
      },
    });
  }
  const clipping = create();
  await assert.rejects(clipping.request({ action: 'chooseFolder' }, { role: 'companion' }));
  const chooseDraft = () => clipping.request({ action: 'selectFolder' }, actor);
  const commitFolder = (settings) => clipping.request({ action: 'setFolder', settings }, actor);
  const inspectFolder = async () =>
    (await clipping.request({ action: 'inspect' }, actor)).outputFolder;
  assert.deepEqual(await commitFolder(customFolder), { error: 'folder' });
  assert.equal((await chooseDraft()).outputFolder, customFolder);
  assert.equal(await inspectFolder(), defaultFolder);
  clipping.clearFolderPreview();
  assert.deepEqual(await commitFolder(customFolder), { error: 'folder' });
  assert.equal((await chooseDraft()).outputFolder, customFolder);
  assert.equal((await commitFolder(customFolder)).outputFolder, customFolder);
  assert.equal(await inspectFolder(), customFolder);
  assert.equal((await commitFolder('')).outputFolder, defaultFolder);
  assert.equal(
    (await clipping.request({ action: 'chooseFolder' }, actor)).outputFolder,
    customFolder,
  );
  selection = undefined;
  assert.equal(
    (await clipping.request({ action: 'chooseFolder' }, actor)).outputFolder,
    customFolder,
  );
  await clipping.request({ action: 'folder' }, actor);
  assert.deepEqual(outputs, [customFolder]);
  const companion = { role: 'companion' };
  const edit = (role, settings = 'local-clip') =>
    clipping.request({ action: 'edit', settings }, role);
  assert.equal(await edit(actor), true);
  assert.equal(await edit(companion), true);
  assert.equal(await edit({ role: 'guest' }), false);
  assert.equal(await edit(companion, '/other.mp4'), false);
  const startBuffer = () => clipping.toolbar({ action: 'start' }, companion);
  const stopBuffer = () => clipping.toolbar({ action: 'stop' }, companion);
  await assert.rejects(clipping.toolbar({ action: 'start' }, actor));
  assert.equal(
    (await clipping.toolbar({ action: 'start', seconds: 30 }, companion)).error,
    'options',
  );
  const changeDuration = (seconds) => clipping.toolbar({ action: 'duration', seconds }, companion);
  const saveFromMenu = () => clipping.toolbar({ action: 'save' }, companion);
  await assert.rejects(clipping.toolbar({ action: 'duration', seconds: 45 }, actor));
  assert.equal((await changeDuration(31)).error, 'options');
  assert.equal((await saveFromMenu()).error, 'inactive');
  assert.equal((await changeDuration(45)).clipLength, 45);
  assert.deepEqual(captures, []);
  displays = [primary, { ...primary, id: 'other' }];
  assert.equal((await startBuffer()).error, 'chooseDisplay');
  assert.deepEqual(captures, []);
  displays = [primary];
  const starting = startBuffer();
  assert.equal((await startBuffer()).error, 'busy');
  assert.equal((await starting).phase, 'recording');
  assert.equal(clipping.state.mode, 'replay');
  assert.equal((await saveFromMenu()).last.seconds, 45);
  assert.equal((await stopBuffer()).phase, 'off');
  assert.equal((await clipping.request({ action: 'stop' }, actor)).editId, 'local-clip');
  assert.equal((await clipping.request({ action: 'inspect' }, actor)).settings.height, 720);
  assert.deepEqual(captures.splice(0), ['replay']);
  const settings = { ...clipDefaults, display: 'primary', seconds: 30 };
  assert.deepEqual(await clipping.request({ action: 'configure', settings }, actor), { settings });
  const keys = {
    ...defaultClippingShortcuts,
    toggleReplay: 'Ctrl+Alt+F8',
    toggleRecording: 'Ctrl+Alt+F7',
    clips: [
      { seconds: 37, accelerator: 'F11' },
      { seconds: 500, accelerator: 'F12' },
    ],
  };
  const saved = await clipping.request({ action: 'shortcuts', settings: keys }, actor);
  assert.deepEqual(saved.unavailableShortcuts, ['F12']);
  visible = false;
  assert.equal(await edit(actor), false);
  const press = async (key) => {
    registrations.get(key)();
    await setImmediate();
  };
  available = false;
  assert.equal(await edit(companion), false);
  assert.equal((await startBuffer()).error, 'inactive');
  await press('Control+Alt+F8');
  assert.deepEqual(captures, []);
  available = true;
  await press('Control+Alt+F8');
  assert.equal(clipping.state.mode, 'replay');
  assert.equal(clipping.state.retentionSeconds, 500);
  assert.equal((await changeDuration(75)).clipLength, 75);
  assert.equal((await saveFromMenu()).last.seconds, 75);
  assert.equal((await changeDuration(600)).error, 'storage');
  assert.equal(clipping.state.clipLength, 75);
  assert.equal(clipping.state.retentionSeconds, 500);
  assert.equal((await changeDuration(555)).retentionSeconds, 555);
  assert.deepEqual(resized, [500, 555]);
  await press('F11');
  assert.equal(feedback.at(-1).last.seconds, 37);
  await press('Control+Alt+F8');
  await press('Control+Alt+F7');
  assert.equal(clipping.state.mode, 'manual');
  assert.equal((await stopBuffer()).error, 'busy');
  assert.equal((await startBuffer()).error, 'busy');
  assert.equal(clipping.state.mode, 'manual');
  await press('Control+Alt+F7');
  assert.equal(clipping.state.phase, 'off');
  assert.equal(feedback.at(-1).last.seconds, 700);
  assert.deepEqual(captures, ['replay', 'manual']);
  assert.equal((await startBuffer()).clipLength, 555);
  assert.equal((await stopBuffer()).phase, 'off');
  enabled = false;
  assert.equal(await edit(companion), false);
  clipping.disable();
  assert.equal((await startBuffer()).error, 'inactive');
  assert.equal(registrations.size, 0);

  const reopened = create();
  enabled = visible = true;
  const restored = await reopened.request({ action: 'inspect' }, actor);
  assert.equal(restored.outputFolder, customFolder);
  assert.deepEqual(restored.settings, { ...settings, seconds: 555 });
  assert.deepEqual(restored.shortcuts, saved.shortcuts);
  assert.equal(
    (await reopened.request({ action: 'resetFolder' }, actor)).outputFolder,
    defaultFolder,
  );
});

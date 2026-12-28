// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CapriCore } from '../packages/core/src/index.mjs';
import {
  SKILL_SETTINGS,
  showComposerSkill,
  showToolbarSkill,
  skillPreferences,
} from '../packages/skills/src/settings-catalog.mjs';
import { SkillSettings } from '../apps/desktop/main/skill-settings.mjs';
import { SETTINGS_GROUPS, settingsSection } from '../apps/desktop/renderer/settings-registry.mjs';

function fixture(t) {
  const parent = path.resolve('.runtime/skill-settings-tests');
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(path.join(parent, 'case-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return path.join(root, 'skills.json');
}

test('all user-facing skills have ordered settings pages and distinct icons', () => {
  const skills = SETTINGS_GROUPS.find(({ id }) => id === 'skills');
  assert.deepEqual(
    skills.sections.map(([section]) => section),
    SKILL_SETTINGS.map(({ section }) => section),
  );
  assert.equal(new Set(SKILL_SETTINGS.map(({ icon }) => icon)).size, SKILL_SETTINGS.length);
  assert.ok(SKILL_SETTINGS.every(({ name, description }) => name && description));
  assert.equal(settingsSection('voice-api'), 'voice');
  assert.deepEqual(
    Object.entries(skillPreferences())
      .filter(([, value]) => value.showButton)
      .map(([id]) => id),
    ['capri.microphone', 'capri.voice-output', 'capri.clipping'],
  );
});

test('Avatar interaction starts enabled and respects a saved opt-out', (t) => {
  const file = fixture(t);
  const id = 'capri.avatar-interaction';
  const settings = new SkillSettings(file);
  assert.equal(settings.enabled(id), true);
  assert.equal(settings.operationSignal({ skillId: id, command: 'react' }).aborted, false);
  settings.set({ id, enabled: false });
  assert.equal(new SkillSettings(file).enabled(id), false);
});

test('Attachments starts enabled in the composer and respects saved choices', (t) => {
  const file = fixture(t);
  const id = 'capri.attachment-viewer';
  const settings = new SkillSettings(file);
  assert.equal(settings.enabled(id), true);
  assert.equal(showComposerSkill(settings.snapshot(), id), true);
  settings.set({ id, showComposer: false });
  const restored = new SkillSettings(file);
  assert.equal(restored.enabled(id), true);
  assert.equal(showComposerSkill(restored.snapshot(), id), false);
  restored.set({ id, showComposer: true });
  restored.set({ id, enabled: false });
  assert.equal(showComposerSkill(new SkillSettings(file).snapshot(), id), false);
});

test('portable hosts gate Windows-only skills without erasing their saved preferences', (t) => {
  const file = fixture(t);
  const windowsOnly = [
    'capri.applications',
    'capri.chess',
    'capri.music',
    'capri.spotify',
    'capri.user-tools',
    'capri.voice-calls',
    'capri.workflows',
    'capri.youtube-music',
  ];
  const windows = new SkillSettings(file, { platform: 'win32' });
  for (const id of windowsOnly) windows.set({ id, enabled: true });
  for (const platform of ['darwin', 'linux']) {
    const portable = new SkillSettings(file, { platform });
    assert.equal(portable.supported('capri.computer'), true);
    for (const id of windowsOnly) {
      assert.equal(portable.enabled(id), false);
      assert.equal(portable.snapshot()[id].enabled, true);
      assert.equal(portable.publicSnapshot()[id].supported, false);
      assert.equal(portable.publicSnapshot()[id].enabled, false);
      assert.throws(() => portable.set({ id, enabled: true }), { code: 'skill_unsupported' });
    }
    assert.throws(
      () => portable.operationSignal({ skillId: 'capri.workflows', command: 'run' }),
      { code: 'skill_unsupported' },
    );
    portable.set({ id: 'capri.timers', enabled: true });
    assert.equal(portable.enabled('capri.timers'), true);
    assert.equal(portable.enabled('capri.attachment-viewer'), true);
  }
  const restored = new SkillSettings(file, { platform: 'win32' });
  assert.ok(windowsOnly.every((id) => restored.enabled(id)));
});

test('composer modes persist independently of skill activation and other settings', (t) => {
  const file = fixture(t);
  const reasoning = 'capri.reasoning';
  const search = 'capri.web-search';
  writeFileSync(
    file,
    JSON.stringify({
      schemaVersion: 1,
      settings: { [reasoning]: { enabled: true }, [search]: { enabled: true } },
    }),
  );
  const settings = new SkillSettings(file);
  assert.equal(settings.turnMode(reasoning), true);
  assert.equal(settings.turnMode(search), true);
  settings.setTurnMode(reasoning, false);
  settings.setTurnMode(search, false);
  settings.set({ id: reasoning, effort: 'high' });

  const restored = new SkillSettings(file);
  assert.equal(restored.enabled(reasoning), true);
  assert.equal(restored.turnMode(reasoning), false);
  assert.equal(restored.turnMode(search), false);
  restored.setTurnMode(search, true);
  restored.set({ id: search, enabled: false });
  assert.equal(restored.turnMode(search), false);
  assert.throws(() => restored.setTurnMode(search, true), /Enable this skill/);
  restored.set({ id: search, enabled: true });
  assert.equal(restored.turnMode(search), true);
  assert.equal(new SkillSettings(file).turnMode(search), true);
  assert.equal(new SkillSettings(file).turnMode(reasoning), false);
});

test('skill activation gates operations and aborts in-flight work without blocking configuration', async (t) => {
  const file = fixture(t);
  const settings = new SkillSettings(file);
  const id = 'capri.coding';
  const core = new CapriCore({ operationSignal: (request) => settings.operationSignal(request) });
  t.after(() => core.close());
  core.register({
    manifest: {
      id,
      version: '1.0.0',
      apiVersion: 1,
      commands: {
        save: { input: (value) => typeof value === 'string', output: (value) => value === true },
        run: { input: (value) => typeof value === 'string', output: (value) => value === true },
      },
    },
    create: () => ({
      invoke(command, _input, { signal }) {
        if (command === 'save') return true;
        return new Promise((resolve) =>
          signal.addEventListener('abort', () => resolve(true), { once: true }),
        );
      },
    }),
  });
  const call = (command) =>
    core.dispatch({ skillId: id, command, input: 'Project' }, { source: 'settings' });
  assert.deepEqual(await call('run'), { status: 'failed', code: 'skill_disabled' });
  assert.deepEqual(await call('save'), { status: 'ok', value: true });
  settings.set({ id, showButton: true });
  assert.deepEqual(settings.snapshot()[id], { enabled: false, showButton: true });
  settings.set({ id, enabled: true });
  const running = call('run');
  settings.set({ id, enabled: false });
  assert.deepEqual(await running, { status: 'cancelled' });
  assert.deepEqual(new SkillSettings(file).snapshot()[id], { enabled: false, showButton: true });
  assert.throws(
    () => settings.set({ id: 'capri.unknown', enabled: true }),
    /Invalid skill setting/,
  );
});

test('Apply saves a complete skill draft and rejects invalid fields atomically', (t) => {
  const file = fixture(t);
  const settings = new SkillSettings(file);
  const id = 'capri.coding';
  settings.set({ id, showButton: true, enabled: true });
  assert.deepEqual(new SkillSettings(file).snapshot()[id], { enabled: true, showButton: true });
  const before = settings.snapshot();
  for (const patch of [
    { id, enabled: false, showButton: 1 },
    { id, enabled: false, preferred: true },
    { id: 'capri.reasoning', effort: 'medium', enabled: 1 },
    { id: 'capri.web-search', search: {}, showButton: 'yes' },
  ]) {
    assert.throws(() => settings.set(patch), /Invalid skill setting/);
    assert.deepEqual(settings.snapshot(), before);
  }
});

test('turning on Web search for the first time does not turn on Internet mode', (t) => {
  const file = fixture(t);
  const search = 'capri.web-search';
  const fresh = new SkillSettings(file);
  fresh.set({ id: search, enabled: true });
  assert.equal(fresh.turnMode(search), false);
  assert.equal(new SkillSettings(file).turnMode(search), false);
  fresh.setTurnMode(search, true);
  assert.equal(new SkillSettings(file).turnMode(search), true, 'an explicit choice persists');
});

test('disabling a skill hides its pinned button without losing the preference', () => {
  for (const skill of SKILL_SETTINGS) {
    const pinned = { showButton: true, enabled: true };
    assert.equal(showToolbarSkill(skill, pinned), true);
    assert.equal(showToolbarSkill(skill, { ...pinned, enabled: false }), false);
    assert.equal(showToolbarSkill(skill, { ...pinned, supported: false }), false);
    assert.equal(showToolbarSkill(skill, { ...pinned, showButton: false }), false);
  }
});

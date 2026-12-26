// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  INTERFACE_LOCALES,
  interfaceLocale,
  uiText,
} from '../apps/desktop/interface-translations.mjs';
import { coreGuides } from '../apps/desktop/renderer/settings-guide-core.mjs';
import { advancedGuides } from '../apps/desktop/renderer/settings-guide-advanced.mjs';
import { skillGuides } from '../apps/desktop/renderer/settings-guide-skills.mjs';
import { settingsGuideSteps } from '../apps/desktop/renderer/settings-guide.mjs';
import { SETTINGS_SECTIONS } from '../apps/desktop/renderer/settings-registry.mjs';
import { clippingMessage } from '../apps/desktop/renderer/clipping-copy.mjs';
import { validateLocaleTranslation } from '../tools/localization/interface-locale-validation.mjs';

const guides = { ...coreGuides, ...skillGuides, ...advancedGuides };
const sections = SETTINGS_SECTIONS.map(([id]) => id);

test('every settings section has a guide, including skills that register their own panel', () => {
  assert.deepEqual(Object.keys(guides).sort(), [...sections].sort());
  for (const section of sections) assert.ok(guides[section].length, section);
});

test('settings guides resolve both lines in every language without English fallback', () => {
  const steps = sections.flatMap((id) => settingsGuideSteps(id, guides));
  for (const { id } of INTERFACE_LOCALES) {
    const { messages } = interfaceLocale(id);
    const local = ['ru', 'en'].includes(id)
      ? null
      : JSON.parse(
          readFileSync(new URL(`../apps/desktop/guide-locales/${id}.json`, import.meta.url)),
        );
    for (const [selector, english, russian, options] of steps) {
      for (const [index, source] of english.entries()) {
        const catalog = options?.interfaceCopy ? messages : local;
        const value = id === 'ru' ? russian[index] : id === 'en' ? source : catalog[source];
        const context = `${id} ${selector} ${source}`;
        assert.ok(value?.trim(), context);
        if (id === 'en') continue;
        if (source.length > 22) assert.notEqual(value, source, context);
        if (id !== 'ru') validateLocaleTranslation(source, value, id);
        for (const term of source.match(/@BotFather|\/(?:newbot|start|ping)\b/g) ?? [])
          assert.ok(value.includes(term), context);
      }
    }
  }
});

test('new panels localize their actions, technical names and capture messages', () => {
  for (const { id } of INTERFACE_LOCALES) {
    const ui = { language: id, text: (key) => uiText(key, id) };
    const { messages } = interfaceLocale(id);
    for (const key of [
      'Start task',
      'Realtime voice',
      'Save bot connection',
      'Show QR code',
      'Start buffering',
      'Save clip',
      'Screen references',
      'Log voice control commands and model decisions',
    ]) {
      assert.ok(messages[key]?.trim(), id + ' ' + key);
    }
    const voice = Object.keys(messages).find((key) => key.startsWith('Voice preview for opening,'));
    for (const name of ['X11', 'gtk-launch', 'wmctrl', 'xprop'])
      assert.ok(messages[voice]?.includes(name), id + ' ' + name);
    const saved = clippingMessage({ last: { mode: 'manual', seconds: 42 } }, ui);
    assert.ok(saved.startsWith(messages['Recording saved']), id);
    assert.equal(
      clippingMessage({ problem: 'inactive' }, ui),
      messages['Click Clipping to start buffering.'],
    );
  }
});

// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  COMPANION_DEFAULTS,
  validateCompanionSettings,
} from '../apps/desktop/companion-settings.mjs';
import { CharacterPreferences } from '../apps/desktop/main/character-preferences.mjs';
import {
  applyInterfaceTheme,
  validateInterfaceTheme,
} from '../apps/desktop/renderer/interface-theme.mjs';
import { createNamedPreset, namedPresetLimit } from '../apps/desktop/renderer/named-presets.mjs';

function palette(value) {
  const colors = {};
  applyInterfaceTheme(value, {
    dataset: {},
    style: { setProperty: (name, color) => (colors[name] = color) },
  });
  return colors;
}

test('old custom themes preserve the linked accent and surface hue on migration', () => {
  const old = { preset: 'custom', hue: 290, saturation: 71 };
  assert.deepEqual(validateInterfaceTheme(old), {
    ...old,
    backgroundHue: 290,
    backgroundSaturation: 40,
    backgroundBrightness: 8,
    panelHue: null,
    panelSaturation: null,
  });
  assert.equal(palette(old)['--theme-panel'], 'hsl(290 44% 13%)');
  assert.equal(palette({ ...old, preset: 'capri' })['--cyan'], '#8ef5ed');
});

test('custom panels can match the base or use an independent color', () => {
  const base = { preset: 'custom', backgroundHue: 354, backgroundSaturation: 80 };
  const linked = palette(base);
  const custom = { ...base, panelHue: 218, panelSaturation: 65 };
  const separate = palette(custom);
  assert.equal(linked['--theme-panel'], 'hsl(354 88% 13%)');
  assert.equal(separate['--theme-panel'], 'hsl(218 65% 13%)');
  assert.equal(separate['--theme-background'], linked['--theme-background']);
  assert.equal(
    palette({ ...custom, backgroundHue: 10 })['--theme-panel'],
    separate['--theme-panel'],
  );
  const brighter = palette({ ...custom, backgroundBrightness: 17 });
  assert.equal(brighter['--theme-background'], 'hsl(354 80% 17%)');
  assert.equal(brighter['--theme-panel'], separate['--theme-panel']);
  assert.equal(brighter['--cyan'], separate['--cyan']);
  for (const patch of [{ backgroundBrightness: 21 }, { panelHue: -1 }, { panelSaturation: 101 }])
    assert.throws(() => validateInterfaceTheme({ ...custom, ...patch }), /Invalid/);
});

test('Cyberpunk 2077 has a distinct red-on-dark menu palette', () => {
  const colors = palette({ preset: 'cyberpunk-2077' });
  assert.equal(colors['--cyan'], 'hsl(355 94% 76%)');
  assert.equal(colors['--theme-background'], 'hsl(230 24% 6%)');
  assert.equal(colors['--theme-panel'], 'hsl(351 53% 11%)');
});

test('custom accent and background change independently', () => {
  const value = validateInterfaceTheme({ preset: 'custom', hue: 205, backgroundHue: 40 });
  const initial = palette(value);
  const surface = palette({ ...value, backgroundHue: 308, backgroundSaturation: 60 });
  assert.equal(surface['--cyan'], initial['--cyan']);
  assert.equal(surface['--theme-border'], initial['--theme-border']);
  assert.notEqual(surface['--theme-panel'], initial['--theme-panel']);
  const accent = palette({ ...value, hue: 131 });
  assert.notEqual(accent['--cyan'], initial['--cyan']);
  assert.equal(accent['--theme-background'], initial['--theme-background']);
  assert.throws(() => validateInterfaceTheme({ ...value, backgroundHue: 360 }), /Invalid/);
});

test('named themes retain the saved palette when selected and leave it applied when deleted', () => {
  const custom = validateInterfaceTheme({
    preset: 'custom',
    hue: 237,
    panelHue: 107,
    panelSaturation: 54,
  });
  const saved = createNamedPreset([], 'Westbrook', custom);
  const [{ id }] = saved;
  const value = validateCompanionSettings({
    interfaceTheme: { preset: 'overdrive' },
    interfaceThemePresetId: id,
    interfaceThemePresets: [{ ...saved[0], value: { preset: 'custom', hue: 360 } }, ...saved],
  });
  assert.equal(value.interfaceThemePresetId, id);
  assert.deepEqual(value.interfaceThemePresets, saved);
  assert.deepEqual(palette(value.interfaceTheme), palette(custom));

  const deleted = validateCompanionSettings({ ...value, interfaceThemePresets: [] });
  assert.equal(deleted.interfaceThemePresetId, '');
  assert.deepEqual(deleted.interfaceTheme, custom);
});

test('a full library of named themes reloads and remains shared across characters', (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'capri-interface-theme-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const open = (characterId) =>
    new CharacterPreferences(folder, COMPANION_DEFAULTS, validateCompanionSettings, {
      characterId,
      state: path.join(folder, characterId),
    });
  let themes = [];
  for (let index = 0; index < namedPresetLimit; index++) {
    themes = createNamedPreset(
      themes,
      '雨'.repeat(44) + index,
      validateInterfaceTheme({ preset: 'custom', hue: index, backgroundHue: 120 + index }),
    );
  }
  const selected = themes.at(-1);
  open('capri').set({
    interfaceTheme: selected.value,
    interfaceThemePresetId: selected.id,
    interfaceThemePresets: themes,
  });
  assert.ok(statSync(path.join(folder, 'companion.json')).size > 16_384);
  const johnny = open('johnny');
  assert.equal(johnny.warning, null);
  assert.equal(johnny.value.interfaceThemePresetId, selected.id);
  assert.deepEqual(johnny.value.interfaceThemePresets, themes);
  assert.deepEqual(johnny.value.interfaceTheme, selected.value);
});

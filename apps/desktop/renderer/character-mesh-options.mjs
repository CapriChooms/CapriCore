// SPDX-License-Identifier: GPL-3.0-only
import {
  lightingPresets,
  normalizeLighting,
  normalizeLightingOptions,
} from './character-mesh-lighting.mjs';
import { characterLightMap } from './character-light-map.mjs';
import { createNamedPreset } from './named-presets.mjs';
import { namedPresetControls } from './named-preset-controls.mjs';

const key = 'capri.character3d.johnny.v1';
export { key as meshOptionsKey };
export const resolutions = { low: 384, medium: 640, high: 960 };
export const frameRates = [12, 18, 24, 30, 60];

export function meshOptions(storage = localStorage, { software = false } = {}) {
  let raw;
  try {
    raw = JSON.parse(storage.getItem(key));
  } catch {}
  return {
    quality: software ? 'low' : Object.hasOwn(resolutions, raw?.quality) ? raw.quality : 'high',
    fps: software ? 12 : frameRates.includes(raw?.fps) ? raw.fps : 24,
    glasses: raw?.glasses !== false,
    guitar: raw?.guitar === true,
    guitarStyle: raw?.guitarStyle === 'guitarWide' ? 'guitarWide' : 'guitar',
    edgeSmoothing: !software && raw?.edgeSmoothing !== false,
    ...normalizeLightingOptions(raw),
  };
}

function save(changes) {
  localStorage.setItem(key, JSON.stringify({ ...meshOptions(), ...changes }));
  window.dispatchEvent(new Event('character-mesh-options-changed'));
}

function select(id, choices, value, change) {
  const control = document.createElement('select');
  control.dataset.meshOption = id;
  for (const [value, label] of choices) control.add(new Option(label, value));
  control.value = String(value);
  control.onchange = () => change(control.value);
  return control;
}

function field(title, control) {
  const label = document.createElement('label');
  label.className = 'character-mesh-control';
  const text = document.createElement('span');
  text.textContent = title;
  label.append(text, control);
  return label;
}

function colorInput(id, change) {
  const input = document.createElement('input');
  input.type = 'color';
  input.dataset.meshOption = id;
  input.oninput = () => change(input.value);
  return input;
}

function slider(id, title, value, min, max, step, change) {
  const input = document.createElement('input');
  input.type = 'range';
  input.dataset.meshOption = id;
  Object.assign(input, { min, max, step, value });
  const label = field(title, input);
  label.classList.add('character-light-slider');
  const output = document.createElement('output');
  output.textContent = input.value;
  input.oninput = () => {
    output.textContent = input.value;
    change(input.valueAsNumber);
  };
  label.append(output);
  return label;
}

const presetNames = { studio: 'Studio', neon: 'Neon', sunset: 'Sunset', moonlight: 'Moonlight' };
const lampPositions = [
  [-1, 1, 2],
  [1, 1, 2],
  [0, 2, -1],
  [0, -1, 1],
];

function lightingEditor(ui, preview) {
  const t = (label) => ui.text(label);
  const editor = document.createElement('details');
  editor.className = 'character-lighting';
  const summary = document.createElement('summary');
  summary.textContent = t('Scene lighting');
  editor.append(summary);
  const options = meshOptions();
  let lighting = options.lighting;
  let customLighting = options.customLighting;
  let savedPresets = options.lightingPresets;
  let activePreset = options.lightingPreset;
  let selected = 0;
  const defaults = [...Object.entries(presetNames), ['custom', 'Custom']];
  const reservedNames = () => defaults.flatMap(([, title]) => [title, t(title)]);
  const preset = select('preset', [], activePreset, applyPreset);
  const presetControls = namedPresetControls(
    t,
    {
      save(name) {
        const next = createNamedPreset(
          savedPresets,
          name,
          normalizeLighting(lighting),
          reservedNames(),
        );
        if (next === savedPresets) return false;
        savedPresets = next;
        activePreset = next.at(-1).id;
        saveState();
        rebuildOptions();
        return true;
      },
      remove() {
        if (!savedPresets.some((item) => item.id === activePreset)) return;
        savedPresets = savedPresets.filter((item) => item.id !== activePreset);
        applyPreset('custom');
        rebuildOptions();
        preset.focus({ preventScroll: true });
      },
    },
    'lighting',
    reservedNames,
  );
  const count = select(
    'lightCount',
    [0, 1, 2, 3, 4].map((n) => [n, String(n)]),
    lighting.lights.length,
    (value) => {
      const n = Number(value);
      lighting.lights.length = Math.min(n, lighting.lights.length);
      while (lighting.lights.length < n) {
        const [x, y, z] = lampPositions[lighting.lights.length];
        lighting.lights.push({ x, y, z, brightness: 1, color: '#ffffff' });
      }
      selected = Math.max(0, Math.min(selected, n - 1));
      commit();
      render();
    },
  );
  const controls = document.createElement('div');
  controls.className = 'character-light-controls';
  const coordinates = document.createElement('div');
  coordinates.className = 'character-light-coordinates';
  const setup = document.createElement('div');
  setup.className = 'character-light-setup';
  const ambientControls = document.createElement('div');
  ambientControls.className = 'character-light-ambient';
  const ambientSwitch = document.createElement('label');
  ambientSwitch.className = 'general-toggle';
  const ambientEnabled = document.createElement('input');
  ambientEnabled.type = 'checkbox';
  ambientEnabled.dataset.meshOption = 'ambientEnabled';
  ambientEnabled.setAttribute('role', 'switch');
  ambientEnabled.oninput = () => {
    lighting.ambientEnabled = ambientEnabled.checked;
    showAmbientControls();
    commit();
  };
  const ambientTitle = document.createElement('span');
  ambientTitle.textContent = t('Ambient light');
  const switchTrack = document.createElement('span');
  switchTrack.className = 'general-switch-track';
  switchTrack.setAttribute('aria-hidden', 'true');
  ambientSwitch.append(ambientEnabled, ambientTitle, switchTrack);
  const ambient = slider('ambient', t('Brightness'), lighting.ambient, 0, 1, 0.01, (value) => {
    lighting.ambient = value;
    commit();
  });
  const ambientColor = colorInput('ambientColor', (value) => {
    lighting.ambientColor = value;
    commit();
  });
  ambientControls.append(ambientSwitch, field(t('Light color'), ambientColor), ambient);
  const presetField = field(t('Preset'), preset);
  presetField.classList.add('character-light-preset');
  setup.append(
    presetField,
    presetControls.element,
    ambientControls,
    field(t('Light sources'), count),
  );
  let pendingMapCommit;
  const map = characterLightMap(
    t,
    selectLight,
    (index, x, z) => {
      const lamp = lighting.lights[index];
      if (!lamp || (lamp.x === x && lamp.z === z)) return;
      Object.assign(lamp, { x, z });
      for (const id of ['x', 'z']) {
        const input = coordinates.querySelector('[data-mesh-option="' + id + '"]');
        if (!input) continue;
        input.value = String(lamp[id]);
        input.labels[0].querySelector('output').textContent = input.value;
      }
      map.render(lighting.lights, selected);
      pendingMapCommit ??= requestAnimationFrame(commit);
    },
    () => {
      if (pendingMapCommit !== undefined) commit();
    },
  );
  if (preview) {
    const stage = document.createElement('div');
    stage.className = 'character-light-stage';
    stage.append(preview, map.element);
    editor.append(stage, setup);
  } else {
    editor.append(setup, map.element);
  }
  editor.append(controls);

  function rebuildOptions() {
    const savedOptions = savedPresets.map(({ id, name }) => {
      const option = new Option(name, id);
      option.dataset.untranslated = '';
      return option;
    });
    preset.replaceChildren(
      ...defaults.map(([id, title]) => new Option(t(title), id)),
      ...savedOptions,
    );
    syncPreset();
  }
  function syncPreset() {
    preset.value = activePreset;
    presetControls.render(savedPresets, activePreset);
  }
  function applyPreset(id) {
    const snapshot = Object.hasOwn(lightingPresets, id)
      ? lightingPresets[id]
      : savedPresets.find((item) => item.id === id)?.value;
    if (!snapshot && id !== 'custom') return;
    activePreset = id;
    lighting = normalizeLighting(snapshot ?? customLighting);
    selected = 0;
    saveState();
    render();
  }
  function saveState() {
    if (pendingMapCommit !== undefined) cancelAnimationFrame(pendingMapCommit);
    pendingMapCommit = undefined;
    save({
      lighting: normalizeLighting(lighting),
      lightingPreset: activePreset,
      customLighting,
      lightingPresets: savedPresets,
    });
  }
  function commit() {
    activePreset = 'custom';
    customLighting = normalizeLighting(lighting);
    saveState();
    syncPreset();
    map.render(lighting.lights, selected);
  }
  function selectLight(index) {
    if (selected === index) return;
    selected = index;
    render();
  }
  function showAmbientControls() {
    ambientEnabled.checked = lighting.ambientEnabled;
    ambient.control.disabled = ambientColor.disabled = !lighting.ambientEnabled;
    ambient.control.value = String(lighting.ambient);
    ambient.querySelector('output').textContent = ambient.control.value;
    ambientColor.value = lighting.ambientColor;
  }
  function render() {
    syncPreset();
    map.render(lighting.lights, selected);
    count.value = String(lighting.lights.length);
    showAmbientControls();
    controls.replaceChildren();
    coordinates.replaceChildren();
    if (!lighting.lights.length) return;
    const light = lighting.lights[selected];
    const pick = select(
      'selectedLight',
      lighting.lights.map((_, i) => [i, String(i + 1)]),
      selected,
      (value) => {
        selectLight(Number(value));
        controls.querySelector('[data-mesh-option="selectedLight"]').focus({ preventScroll: true });
      },
    );
    const color = colorInput('color', (value) => {
      light.color = value;
      commit();
    });
    color.value = light.color;
    controls.append(field(t('Light source'), pick), field(t('Light color'), color));
    for (const [id, title, min, max, step] of [
      ['brightness', t('Brightness'), 0, 3, 0.01],
      ['x', 'X · ' + t('Horizontal'), -4, 4, 0.05],
      ['y', 'Y · ' + t('Vertical'), -4, 4, 0.05],
      ['z', 'Z · ' + t('Depth'), -4, 4, 0.05],
    ]) {
      const row = slider(id, title, light[id], min, max, step, (value) => {
        light[id] = value;
        commit();
      });
      (id === 'brightness' ? controls : coordinates).append(row);
    }
    controls.append(coordinates);
  }
  rebuildOptions();
  render();
  return editor;
}

export function meshControls(ui, preview) {
  const prefs = meshOptions();
  const form = document.createElement('fieldset');
  form.className = 'character-mesh-settings';
  const legend = document.createElement('legend');
  legend.textContent = ui.text('3D model');
  form.append(legend);
  const quality = select(
    'quality',
    [
      ['high', ui.text('Original quality') + ' · 100%'],
      ['medium', '50%'],
      ['low', '25%'],
    ],
    prefs.quality,
    (value) => save({ quality: value }),
  );
  form.append(field(ui.text('Model detail'), quality));
  const fps = select(
    'fps',
    frameRates.map((n) => [n, String(n)]),
    prefs.fps,
    (value) => save({ fps: Number(value) }),
  );
  form.append(field('FPS', fps));
  for (const [id, title] of [
    ['edgeSmoothing', 'Edge smoothing'],
    ['glasses', 'Aviator sunglasses'],
    ['guitar', 'Play guitar'],
  ]) {
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.dataset.meshOption = id;
    toggle.checked = prefs[id];
    toggle.onchange = () => save({ [id]: toggle.checked });
    form.append(field(ui.text(title), toggle));
  }
  form.append(
    field(
      ui.text('Guitar playing style'),
      select(
        'guitarStyle',
        [
          ['guitar', ui.text('Wrist-led')],
          ['guitarWide', ui.text('Broad strokes')],
        ],
        prefs.guitarStyle,
        (value) => save({ guitarStyle: value }),
      ),
    ),
  );
  form.append(lightingEditor(ui, preview));
  return form;
}

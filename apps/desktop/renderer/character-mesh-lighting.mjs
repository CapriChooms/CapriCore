// SPDX-License-Identifier: GPL-3.0-only
import { normalizeNamedPresets } from './named-presets.mjs';

// Coordinates are relative to the center of the character, in model units.
// Positive X is screen right, Y is up and Z is toward the viewer.
export const lightingPresets = {
  studio: { ambient: 1, lights: [] },
  neon: {
    ambient: 0.28,
    lights: [
      { x: -1.3, y: 0.7, z: 0.9, color: '#ff4297', brightness: 2.1 },
      { x: 1.4, y: 0.5, z: 0.75, color: '#39e7ff', brightness: 2.4 },
    ],
  },
  sunset: {
    ambient: 0.38,
    lights: [
      { x: -1.6, y: 1.4, z: 1.2, color: '#ffac6e', brightness: 2.3 },
      { x: 1.1, y: 0.3, z: 0.6, color: '#a2aaff', brightness: 0.85 },
    ],
  },
  moonlight: {
    ambient: 0.21,
    lights: [{ x: 0.9, y: 1.6, z: 1.2, color: '#98c4ff', brightness: 2.2 }],
  },
};

function bounded(value, fallback, min, max) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function normalizeColor(color) {
  return typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color)
    ? color.toLowerCase()
    : '#ffffff';
}

export function normalizeLighting(value) {
  const lights = Array.isArray(value?.lights) ? value.lights : lightingPresets.studio.lights;
  return {
    ambient: bounded(value?.ambient, lightingPresets.studio.ambient, 0, 1),
    ambientEnabled: value?.ambientEnabled !== false,
    ambientColor: normalizeColor(value?.ambientColor),
    lights: lights.slice(0, 4).map((light) => ({
      x: bounded(light?.x, 0, -4, 4),
      y: bounded(light?.y, 1, -4, 4),
      z: bounded(light?.z, 1, -4, 4),
      color: normalizeColor(light?.color),
      brightness: bounded(light?.brightness, 1, 0, 3),
    })),
  };
}

export function normalizeLightingOptions(raw) {
  const lighting = normalizeLighting(raw?.lighting);
  const customLighting = normalizeLighting(raw?.customLighting ?? lighting);
  const savedPresets = normalizeNamedPresets(raw?.lightingPresets, normalizeLighting);
  let lightingPreset = raw?.lightingPreset;
  if (typeof lightingPreset !== 'string') {
    const snapshot = JSON.stringify(lighting);
    lightingPreset =
      Object.keys(lightingPresets).find(
        (id) => JSON.stringify(normalizeLighting(lightingPresets[id])) === snapshot,
      ) ?? 'custom';
  }
  const builtIn = Object.hasOwn(lightingPresets, lightingPreset)
    ? lightingPresets[lightingPreset]
    : null;
  const saved = savedPresets.find((preset) => preset.id === lightingPreset);
  return {
    lighting: normalizeLighting(builtIn ?? saved?.value ?? customLighting),
    lightingPreset: builtIn || saved ? lightingPreset : 'custom',
    customLighting,
    lightingPresets: savedPresets,
  };
}

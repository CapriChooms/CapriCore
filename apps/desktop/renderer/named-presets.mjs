// SPDX-License-Identifier: GPL-3.0-only
export const namedPresetLimit = 32;
export const namedPresetNameLimit = 48;

export function namedPresetName(value) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFC')
    .trim()
    .replace(/\s+/gu, ' ')
    .slice(0, namedPresetNameLimit)
    .trimEnd();
}

export function namedPresetNameTaken(presets, name, reservedNames = []) {
  const key = namedPresetName(name).toLowerCase();
  return (
    presets.some((preset) => preset.name.toLowerCase() === key) ||
    reservedNames.some((label) => namedPresetName(label).toLowerCase() === key)
  );
}

export function canCreateNamedPreset(presets, name, reservedNames = []) {
  return (
    Boolean(namedPresetName(name)) &&
    presets.length < namedPresetLimit &&
    !namedPresetNameTaken(presets, name, reservedNames)
  );
}

export function normalizeNamedPresets(raw, normalizeValue) {
  const presets = [];
  const ids = new Set();
  const names = new Set();
  if (!Array.isArray(raw)) return presets;
  for (const entry of raw) {
    if (presets.length === namedPresetLimit) break;
    if (
      typeof entry?.id !== 'string' ||
      !/^saved:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(entry.id) ||
      !entry.value ||
      typeof entry.value !== 'object' ||
      Array.isArray(entry.value)
    )
      continue;
    const name = namedPresetName(entry.name);
    if (!name || ids.has(entry.id) || names.has(name.toLowerCase())) continue;
    let value;
    try {
      value = normalizeValue(entry.value);
    } catch {
      continue;
    }
    if (!value) continue;
    ids.add(entry.id);
    names.add(name.toLowerCase());
    presets.push({ id: entry.id, name, value });
  }
  return presets;
}

export function createNamedPreset(presets, name, value, reservedNames = []) {
  if (!canCreateNamedPreset(presets, name, reservedNames)) return presets;
  return [...presets, { id: 'saved:' + crypto.randomUUID(), name: namedPresetName(name), value }];
}

// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Preferences } from '../preferences.mjs';
import {
  defaultTeleportSound,
  DRAG_TETHER_DEFAULTS,
  TELEPORT_EFFECT_DEFAULTS,
} from '../renderer/teleport-effects.mjs';

const teleportKeys = [
  ...Object.keys(TELEPORT_EFFECT_DEFAULTS),
  ...Object.keys(DRAG_TETHER_DEFAULTS),
  'teleportSound',
];
const appearanceKeys = [
  'avatarColors',
  'avatarSizePercent',
  'johnnyDesktopSizePercent',
  ...teleportKeys,
];
const pick = (value, keys) =>
  Object.fromEntries(
    keys.filter((key) => Object.hasOwn(value, key)).map((key) => [key, value[key]]),
  );

/** Overlay a character's appearance and teleport effects on the installation settings. */
export class CharacterPreferences {
  constructor(state, defaults, validate, profile) {
    this.defaults = defaults;
    this.validate = validate;
    // Shared settings also hold the named palettes and language dictionaries.
    this.shared = new Preferences(
      path.join(state, 'companion.json'),
      defaults,
      validate,
      64 * 1024,
    );
    this.use(profile);
  }

  use(profile) {
    const keys = profile.characterId === 'capri' ? teleportKeys : appearanceKeys;
    const defaults = {
      ...pick(this.defaults, keys),
      ...pick(this.shared.value, teleportKeys),
    };
    if (profile.characterId !== 'capri' && Object.hasOwn(defaults, 'teleportSound'))
      defaults.teleportSound =
        profile.characterId === 'johnny' && this.shared.value.teleportSound === 'off'
          ? 'off'
          : defaultTeleportSound(profile.characterId);
    this.appearanceKeys = keys;
    this.appearance = new Preferences(
      path.join(profile.state, 'appearance.json'),
      defaults,
      (value) => pick(this.validate({ ...this.defaults, ...defaults, ...pick(value, keys) }), keys),
    );
  }

  get value() {
    return { ...this.shared.value, ...this.appearance.value };
  }

  get warning() {
    return this.appearance.warning ?? this.shared.warning;
  }

  snapshot() {
    return structuredClone(this.value);
  }

  set(value) {
    const next = this.validate(value);
    const appearance = pick(next, this.appearanceKeys);
    // Keep the old shared effect values as the migration baseline for other profiles.
    const shared = { ...next, ...pick(this.shared.value, this.appearanceKeys) };
    if (this.appearance.warning || !isDeepStrictEqual(appearance, this.appearance.value))
      this.appearance.set(appearance);
    if (this.shared.warning || !isDeepStrictEqual(shared, this.shared.value))
      this.shared.set(shared);
    return this.snapshot();
  }
}

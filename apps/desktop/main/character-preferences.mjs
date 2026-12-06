// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import { Preferences } from '../preferences.mjs';
import { defaultTeleportSound } from '../renderer/teleport-effects.mjs';

const appearanceKeys = ['avatarColors', 'avatarSizePercent', 'johnnyDesktopSizePercent', 'teleportSound'];
const appearance = (value) =>
  Object.fromEntries(
    appearanceKeys.filter((key) => Object.hasOwn(value, key)).map((key) => [key, value[key]]),
  );

/** Put profile-specific sprite controls over the installation's shared preferences. */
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
    const defaults = appearance(this.defaults);
    if (profile.characterId === 'johnny')
      defaults.teleportSound =
        this.shared.value.teleportSound === 'off' ? 'off' : defaultTeleportSound(profile.characterId);
    this.appearance =
      profile.characterId === 'capri'
        ? null
        : new Preferences(
            path.join(profile.state, 'appearance.json'),
            defaults,
            (value) =>
              appearance(this.validate({ ...this.defaults, ...defaults, ...appearance(value) })),
          );
  }

  get value() {
    if (!this.appearance) return this.shared.value;
    return { ...this.shared.value, ...this.appearance.value };
  }

  get warning() {
    return this.appearance?.warning ?? this.shared.warning;
  }

  snapshot() {
    return structuredClone(this.value);
  }

  set(value) {
    const next = this.validate(value);
    if (this.appearance) {
      this.appearance.set(appearance(next));
      this.shared.set({ ...next, ...appearance(this.shared.value) });
    } else {
      this.shared.set(next);
    }
    return this.snapshot();
  }
}

// SPDX-License-Identifier: GPL-3.0-only
// Seed only a fresh, isolated desktop profile. Selecting a verification
// runtime does not grant the corresponding skills to the application.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SKILL_SETTINGS } from '../../packages/skills/src/settings-catalog.mjs';

export function enableVerificationSkills(folder, ...ids) {
  const settings = {};
  for (const id of ids) {
    if (!SKILL_SETTINGS.some((skill) => skill.id === id))
      throw new Error('Unknown verification skill');
    settings[id] = { enabled: true, showButton: true };
  }
  mkdirSync(join(folder, 'desktop'), { recursive: true });
  writeFileSync(
    join(folder, 'desktop', 'skills.json'),
    JSON.stringify({ schemaVersion: 1, settings }),
    { flag: 'wx' },
  );
}

// SPDX-License-Identifier: GPL-3.0-only
import { existsSync } from 'node:fs';
import path from 'node:path';
import { root } from '../packages/runtime/src/host/paths.mjs';

export const SPRITE_SET = 'assets/capri/sprites/v1/runtime-sprite-set.json';

/**
 * The reviewed character artwork is not part of the public source archive or
 * the platform previews. Tests that inspect it skip, with the missing file as
 * the reason, instead of failing on every checkout without it.
 */
export function needsArtwork(...files) {
  const missing = files.find((file) => !existsSync(path.join(root, file)));
  return missing ? 'needs artwork that this checkout does not include: ' + missing : false;
}

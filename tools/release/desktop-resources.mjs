// SPDX-License-Identifier: GPL-3.0-only
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createDesktopResources } from '../../apps/desktop/main/resources.mjs';

export function desktopModuleReferences(pathname, source) {
  const pattern = pathname.endsWith('.html')
    ? /<script\b[^>]*\bsrc\s*=\s*['"]([^'"]+)['"]/giu
    : /\b(?:import\s*(?:\(\s*)?|export\s+)(?:[^'";]*?\bfrom\s*)?['"]((?:\.\.?\/|capri:\/\/desktop\/)[^'"]+)['"]/gu;
  return Array.from(
    source.matchAll(pattern),
    ([, target]) => new URL(target, 'capri://desktop' + pathname),
  );
}

// Check the same explicit routes that Electron serves. A file on disk alone
// cannot satisfy an import. npm supplies vendor scripts after source export.
export function desktopResourceErrors(root, files) {
  const resources = createDesktopResources({
    root,
    directory: path.join(root, 'apps/desktop'),
    catalog: { portraitFrames: [] },
    spriteFile: '',
    startupIntro: null,
  });
  const errors = [];
  const shipped = new Set(files);
  for (const [pathname, entry] of resources) {
    if (!/^text\/(?:javascript|html)\b/.test(entry.type)) continue;
    const name = path.relative(root, entry.file).split(path.sep).join('/');
    if (name.startsWith('node_modules/')) continue;
    if (!shipped.has(name)) {
      errors.push('Missing desktop resource: ' + name);
      continue;
    }
    for (const url of desktopModuleReferences(pathname, readFileSync(entry.file, 'utf8'))) {
      const target = resources.get(url.pathname);
      const type = url.pathname.endsWith('.json') ? 'application/json' : 'text/javascript';
      if (!target?.type.startsWith(type))
        errors.push(pathname + ' imports unserved renderer module ' + url.pathname);
    }
  }
  return errors;
}

// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
  new URL('../apps/desktop/renderer/cyberpunk.css', import.meta.url),
  'utf8',
);

const rule = (selector) => {
  const start = css.indexOf(`\n${selector} {`);
  assert.notEqual(start, -1, `${selector} is styled`);
  return css.slice(start, css.indexOf('}', start));
};

test('confirmation details keep their line breaks', () => {
  assert.match(rule('.confirmation-card p'), /white-space:\s*pre-line;/);
});

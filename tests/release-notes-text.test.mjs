// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseNotesText } from '../apps/desktop/renderer/release-notes-text.mjs';

test('release notes tables become one readable line per row', () => {
  const notes = [
    '| Platform | Package |',
    '| --- | :---: |',
    '| **Linux** x86-64 | `Capri-1.4.0-linux-x86_64.tar.gz` |',
  ].join('\r\n');
  assert.equal(
    releaseNotesText(notes),
    'Platform · Package\nLinux x86-64 · Capri-1.4.0-linux-x86_64.tar.gz',
  );
});

test('headings, emphasis, links, images and bullets lose their Markdown marks', () => {
  const notes = [
    "## What's new since 1.4.0E3 ##",
    '',
    '<!-- maintainer note -->',
    '- **Chat** can search the web. [Details](https://example.invalid/run)',
    '  * nested __item__ ![logo](logo.png)',
    '',
    '',
    '',
    '---',
    'Plain closing line.',
  ].join('\n');
  assert.equal(
    releaseNotesText(notes),
    [
      "What's new since 1.4.0E3",
      '',
      '• Chat can search the web. Details',
      '  • nested item logo',
      '',
      'Plain closing line.',
    ].join('\n'),
  );
});

test('missing notes give an empty string so the panel shows its fallback', () => {
  assert.equal(releaseNotesText(undefined), '');
  assert.equal(releaseNotesText(''), '');
  assert.equal(releaseNotesText('  \n\n  '), '');
});

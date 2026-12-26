// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createDesktopResources } from '../apps/desktop/main/resources.mjs';
import {
  isLetterPreviewShortcut,
  letterSeason,
} from '../apps/desktop/renderer/new-year/season.mjs';
import { dockBounds, recipientLabel } from '../apps/desktop/renderer/new-year/letter.mjs';
import { messages } from '../apps/desktop/renderer/new-year/messages.mjs';
import catalog from '../apps/shared/interface-locales.json' with { type: 'json' };
import { sourceFiles } from '../packages/installer/src/payload.mjs';

const root = path.resolve(import.meta.dirname, '..');
const base = 'apps/desktop/renderer/new-year';

test('letter follows local midnight and is not an annual promotion', () => {
  const opening = new Date(2026, 11, 24);
  const end = new Date(2027, 0, 9);
  assert.deepEqual(letterSeason(new Date(+opening - 1)), { active: false, next: opening });
  for (const date of [
    opening,
    new Date(2026, 11, 31, 23, 59),
    new Date(2027, 0, 1),
    new Date(+end - 1),
  ]) {
    assert.deepEqual(letterSeason(date), { active: true, next: end });
  }
  for (const date of [end, new Date(2027, 11, 24), new Date(2028, 0, 1)]) {
    assert.deepEqual(letterSeason(date), { active: false, next: null });
  }
});

test('E6 rehearsal is local to the physical shortcut and expires before Christmas Eve', () => {
  const key = { type: 'keyDown', key: 'Н', code: 'KeyY', control: true, shift: true };
  const tag = 'v1.5.0-experimental.6';
  const before = new Date(2026, 11, 23, 23, 59, 59);
  assert.equal(isLetterPreviewShortcut(tag, key, before), true);
  for (const other of ['v1.5.0-experimental.5', 'v1.5.0-experimental.7', 'v1.5.0']) {
    assert.equal(isLetterPreviewShortcut(other, key, before), false);
  }
  for (const delta of [
    { type: 'keyUp' },
    { code: 'KeyU' },
    { control: false },
    { shift: false },
    { alt: true },
    { meta: true },
    { isAutoRepeat: true },
    { isComposing: true },
  ]) {
    assert.equal(isLetterPreviewShortcut(tag, { ...key, ...delta }, before), false);
  }
  for (const date of [new Date(2026, 11, 24), new Date(2027, 0, 9)]) {
    assert.equal(isLetterPreviewShortcut(tag, key, date), false);
  }
});

test('the salutation keeps a local name but rejects paths, email and control characters', () => {
  const fallback = messages.ru.reader;
  for (const value of [
    null,
    undefined,
    '',
    '   ',
    'user@example.org',
    'DOMAIN\\name',
    'foo/bar',
    'x'.repeat(97),
  ]) {
    assert.equal(recipientLabel(value, fallback), fallback);
  }
  assert.equal(recipientLabel('  Аня\u202e \u0000Ли ', fallback), 'Аня Ли');
  assert.equal(recipientLabel('نور', fallback), 'نور');
});

test('envelope remains above the caption in the lower left of the avatar panel', () => {
  for (const [width, height] of [
    [152, 96],
    [206, 188],
    [436, 265],
    [620, 535],
    [900, 260],
  ]) {
    const rect = { left: 32, top: 58, width, height, bottom: 58 + height };
    const region = dockBounds(rect);
    assert.ok(region.x >= rect.left && region.x + region.width <= rect.left + width / 2);
    assert.ok(region.y >= rect.top && region.y + region.height <= rect.bottom - 20);
    assert.ok(region.y + region.height / 2 >= rect.top + height / 2);
  }
});

test('every desktop language has a complete letter and localized controls', () => {
  assert.deepEqual(Object.keys(messages).sort(), Object.keys(catalog.locales).sort());
  for (const [id, m] of Object.entries(messages)) {
    assert.equal(m.paragraphs.length, 6, id);
    for (const text of [
      m.title,
      m.from,
      m.to,
      m.reader,
      m.pull,
      m.hide,
      m.fold,
      m.role,
      ...m.paragraphs,
    ]) {
      assert.ok(text?.trim() && !/[<>\uFFFD]/.test(text), id);
    }
    const prose = m.paragraphs.join(' ');
    for (const word of ['CapriCore', 'Discord', '2027'])
      assert.ok(prose.includes(word), id + ' ' + word);
    if (id !== 'en') assert.notEqual(m.paragraphs.join(' '), messages.en.paragraphs.join(' '), id);
  }
});

test('production payload and desktop protocol include all letter modules and artwork', () => {
  const resources = createDesktopResources({
    root,
    directory: path.join(root, 'apps/desktop'),
    catalog: { portraitFrames: [] },
    spriteFile: '',
    startupIntro: null,
  });
  const payload = new Set(sourceFiles(root).map((f) => f.replaceAll('\\', '/')));
  const files = readdirSync(path.join(root, base));
  const css = readFileSync(path.join(root, base, 'letter.css'), 'utf8');
  for (const [, asset] of css.matchAll(/url\(["']?([^"')]+)["']?\)/g))
    assert.ok(files.includes(asset), asset);
  for (const file of files) {
    assert.ok(payload.has(base + '/' + file), file);
    assert.equal(resources.get('/new-year/' + file)?.file, path.join(root, base, file));
  }
});

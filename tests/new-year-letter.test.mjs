// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createDesktopResources } from '../apps/desktop/main/resources.mjs';
import {
  isLetterPreviewShortcut,
  letterSeason,
  scheduleLetter,
} from '../apps/desktop/renderer/new-year/season.mjs';
import { dockBounds, recipientLabel } from '../apps/desktop/renderer/new-year/letter.mjs';
import { hideForDay, messages } from '../apps/desktop/renderer/new-year/messages.mjs';
import catalog from '../apps/shared/interface-locales.json' with { type: 'json' };
import { sourceFiles } from '../packages/installer/src/payload.mjs';

const root = path.resolve(import.meta.dirname, '..');
const base = 'apps/desktop/renderer/new-year';

const day = 24 * 60 * 60 * 1000;

function letterFixture(t, now = new Date(2026, 11, 31, 23, 45)) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: +now });
  const saved = new Map();
  const nodes = new Map();
  const bounds = { x: 0, y: 0, left: 0, bottom: 200, width: 300, height: 200 };
  const node = (name) => nodes.get('ny-' + name);
  const element = () =>
    Object.assign(new EventTarget(), {
      dataset: {},
      style: { removeProperty() {} },
      append(child) {
        nodes.set(child.className, child);
      },
      remove() {
        nodes.delete(this.className);
      },
      replaceChildren() {},
      setPointerCapture() {},
      hasPointerCapture: () => false,
      setAttribute() {},
      removeAttribute() {},
      focus() {},
      getBoundingClientRect: () => bounds,
      showModal() {
        this.open = true;
      },
      close() {
        this.open = false;
      },
    });
  globalThis.document = Object.assign(new EventTarget(), {
    body: element(),
    createElement: element,
  });
  globalThis.window = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, String(value)),
    },
  });
  globalThis.matchMedia = () => ({ matches: true });
  let letter, hit;
  const layout = () => {
    hit = letter.layout(true, bounds);
  };
  const launch = async (preview = false) => {
    letter?.dispose();
    hit = undefined;
    letter = scheduleLetter({ onLayout: layout, portrait: element(), language: () => 'ru' });
    if (preview) letter.preview('Tester');
    await new Promise(setImmediate);
  };
  t.after(() => {
    letter?.dispose();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.matchMedia;
  });
  const click = (name) => node(name).dispatchEvent(new CustomEvent('click', { detail: 0 }));
  const swipe = (dx) => {
    for (const type of ['pointerdown', 'pointerup']) {
      node('mini').dispatchEvent(
        Object.assign(new Event(type), {
          button: 0,
          pointerId: 1,
          isPrimary: true,
          clientX: type === 'pointerdown' ? 0 : dx,
          clientY: 0,
        }),
      );
    }
  };
  return {
    launch,
    node,
    saved,
    click,
    swipe,
    visible: () => !!hit && node('dock')?.hidden === false,
  };
}

test('dismissing the envelope survives midnight and relaunch for 24 hours, folding keeps it visible', async (t) => {
  const { launch, node, click, visible } = letterFixture(t);
  await launch();
  assert.equal(node('dismiss').ariaLabel, 'Скрыть на 24 часа');
  click('mini');
  click('wax');
  t.mock.timers.tick(0);
  click('fold');
  assert.ok(visible());
  click('dismiss');
  assert.ok(!visible());
  t.mock.timers.tick(3600000);
  await launch();
  assert.ok(!visible());
  t.mock.timers.tick(day - 3600000 - 1);
  assert.ok(!visible());
  t.mock.timers.tick(1);
  assert.ok(visible());
  assert.equal(node('dock').dataset.opened, 'true');
  click('mini');
  assert.equal(node('dialog').dataset.phase, 'read');
});

test('wake checks elapsed time even if local storage is unavailable', async (t) => {
  const { launch, click, visible } = letterFixture(t);
  delete window.localStorage;
  await launch();
  click('dismiss');
  t.mock.timers.setTime(Date.now() + day - 1);
  document.dispatchEvent(new Event('visibilitychange'));
  assert.ok(!visible());
  t.mock.timers.setTime(Date.now() + 1);
  window.dispatchEvent(new Event('focus'));
  assert.ok(visible());
});

test('only a full swipe hides the unopened envelope and each dismissal starts a fresh day', async (t) => {
  const { launch, node, swipe, click, visible } = letterFixture(t);
  await launch();
  swipe(20);
  assert.ok(visible());
  swipe(-210);
  assert.ok(!visible());
  t.mock.timers.tick(day - 1);
  assert.ok(!visible());
  t.mock.timers.tick(1);
  assert.ok(visible());
  assert.equal(node('dock').dataset.opened, 'false');
  click('dismiss');
  await launch();
  assert.ok(!visible());
  t.mock.timers.tick(day);
  assert.ok(visible());
});

test('preview never saves a dismissal and the envelope cannot return after the season ends', async (t) => {
  const { launch, saved, click, visible } = letterFixture(t, new Date(2026, 11, 23));
  await launch(true);
  click('dismiss');
  assert.ok(!visible());
  assert.equal(saved.size, 0);
  t.mock.timers.setTime(+new Date(2027, 0, 8, 12));
  await launch();
  assert.ok(visible());
  click('dismiss');
  t.mock.timers.tick(day);
  assert.ok(!visible());
});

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
  assert.deepEqual(Object.keys(hideForDay).sort(), Object.keys(messages).sort());
  for (const [id, m] of Object.entries(messages)) {
    assert.equal(m.paragraphs.length, 6, id);
    for (const text of [
      m.title,
      m.from,
      m.to,
      m.reader,
      m.pull,
      m.hide,
      hideForDay[id],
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

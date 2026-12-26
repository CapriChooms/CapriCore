// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resourceResponse } from '../apps/desktop/main/protocol.mjs';

const renderer = path.resolve(import.meta.dirname, '../apps/desktop/renderer');
const IMPORT =
  /(?:^|[;\s])(?:import|export)\s+(?:[^'";]*?\sfrom\s*)?['"]([^'"]+)['"]\s*(with\s*\{\s*type:\s*['"]json['"]\s*\})?/gsu;

/** Source list of one CSP directive, from a policy string. */
export function directive(policy, name) {
  const part = policy
    .split(';')
    .map((p) => p.trim())
    .find((p) => p.startsWith(name + ' '));
  return part ? part.split(/\s+/u).slice(1) : [];
}

/** CSP source matching for the absolute URLs and folder prefixes Capri uses. */
export function allowedBy(sources, url) {
  return sources.some((source) =>
    source === "'self'"
      ? url.startsWith('capri://desktop/')
      : source.endsWith('/')
        ? url.startsWith(source)
        : url === source,
  );
}

/**
 * JSON modules reachable from a page's module scripts, as the URLs Chromium
 * fetches. Files and URLs are resolved side by side, because `../` cannot
 * climb above capri://desktop/ while the file it names can live elsewhere.
 */
export function jsonModules(htmlFile, base = renderer, { includeLazy = true } = {}) {
  const html = readFileSync(htmlFile, 'utf8');
  const pageUrl = 'capri://desktop/' + path.relative(base, htmlFile).split(path.sep).join('/');
  const queue = [...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/gu)].map(
    ([, src]) => ({
      file: path.resolve(path.dirname(htmlFile), src),
      url: new URL(src, pageUrl).href,
    }),
  );
  const seen = new Set();
  const json = new Set();
  while (queue.length) {
    const { file, url } = queue.shift();
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    const lazy = includeLazy ? source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/gu) : [];
    for (const [, spec, isJson] of [...source.matchAll(IMPORT), ...lazy]) {
      if (!spec.startsWith('.')) continue;
      const next = { file: path.resolve(path.dirname(file), spec), url: new URL(spec, url).href };
      if (isJson) json.add(next.url);
      else if (/\.m?js$/u.test(spec)) queue.push(next);
    }
  }
  return [...json].sort();
}

function metaPolicy(htmlFile) {
  const html = readFileSync(htmlFile, 'utf8');
  return /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/u.exec(html)?.[1] ?? null;
}

function headerPolicy(htmlFile) {
  const pathname = '/' + path.basename(htmlFile);
  const resources = new Map([[pathname, { file: htmlFile, type: 'text/html' }]]);
  const response = resourceResponse(
    { url: 'capri://desktop' + pathname, method: 'GET' },
    resources,
  );
  return response.headers.get('content-security-policy');
}

const pages = readdirSync(renderer)
  .filter((name) => name.endsWith('.html'))
  .map((name) => path.join(renderer, name));

test('every JSON module a window imports is allowed by its meta and header CSP', () => {
  let checked = 0;
  for (const page of pages) {
    const modules = jsonModules(page);
    if (!modules.length) continue;
    for (const [kind, policy] of [
      ['meta', metaPolicy(page)],
      ['header', headerPolicy(page)],
    ]) {
      if (policy === null) continue;
      const sources = directive(policy, 'connect-src');
      const blocked = modules.filter((url) => !allowedBy(sources, url));
      assert.deepEqual(
        blocked,
        [],
        `${path.basename(page)} ${kind} CSP blocks ${blocked.join(', ')}`,
      );
      checked++;
    }
  }
  // Settings and the companion both import the shared report catalog.
  assert.ok(checked >= 4, `only ${checked} policies were checked`);
});

test('both windows can load the report catalog without requiring it at startup', () => {
  const catalog = 'capri://desktop/shared/report-categories.json';
  for (const name of ['settings.html', 'index.html']) {
    const page = path.join(renderer, name);
    assert.ok(jsonModules(page).includes(catalog), name);
    assert.ok(!jsonModules(page, renderer, { includeLazy: false }).includes(catalog), name);
  }
});

test('CSP source matching covers exact URLs, folder prefixes and self', () => {
  const sources = ['capri://desktop/shared/languages.json', 'capri://desktop/locales/'];
  assert.equal(allowedBy(sources, 'capri://desktop/shared/languages.json'), true);
  assert.equal(allowedBy(sources, 'capri://desktop/locales/en.json'), true);
  assert.equal(allowedBy(sources, 'capri://desktop/shared/report-categories.json'), false);
  assert.equal(allowedBy(sources, 'capri://desktop/shared/languages.json.bak'), false);
  assert.equal(allowedBy(["'self'"], 'capri://desktop/x.json'), true);
  assert.equal(allowedBy([], 'capri://desktop/x.json'), false);
  assert.deepEqual(directive("default-src 'none'; connect-src a b", 'connect-src'), ['a', 'b']);
  assert.deepEqual(directive("default-src 'none'", 'connect-src'), []);
});

test('the module walk reports a JSON import that a policy would block', async () => {
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const root = mkdtempSync(path.join(tmpdir(), 'capri-csp-'));
  try {
    mkdirSync(path.join(root, 'renderer'));
    mkdirSync(path.join(root, 'shared'));
    writeFileSync(path.join(root, 'shared', 'data.json'), '{}');
    writeFileSync(
      path.join(root, 'renderer', 'page.html'),
      '<script type="module" src="a.mjs"></script>',
    );
    writeFileSync(
      path.join(root, 'renderer', 'a.mjs'),
      "import './b.mjs';\nimport x from './missing.mjs';\n",
    );
    writeFileSync(
      path.join(root, 'renderer', 'b.mjs'),
      "import data from '../../shared/data.json' with { type: 'json' };\nexport { data };\n",
    );
    const found = jsonModules(
      path.join(root, 'renderer', 'page.html'),
      path.join(root, 'renderer'),
    );
    assert.deepEqual(found, ['capri://desktop/shared/data.json']);
    assert.deepEqual(
      found.filter((url) => !allowedBy(['capri://desktop/locales/'], url)),
      found,
    );
    // A page with no module scripts has nothing to check.
    writeFileSync(path.join(root, 'renderer', 'plain.html'), '<p>no scripts</p>');
    assert.deepEqual(
      jsonModules(path.join(root, 'renderer', 'plain.html'), path.join(root, 'renderer')),
      [],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

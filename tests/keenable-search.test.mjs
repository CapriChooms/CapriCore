// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { WebSearch } from '../apps/desktop/web-search.mjs';
import { redactor } from '../apps/desktop/diagnostics/redact.mjs';
import { InternetMode } from '../apps/desktop/renderer/internet-mode.mjs';
import { environment, takeKeenableKey } from '../packages/runtime/src/host/environment.mjs';
import { prepareInternetSearch } from '../packages/skills/src/web-search/index.mjs';
import {
  WEB_SEARCH_NOTICES,
  webSearchSettings,
} from '../packages/skills/src/web-search/settings.mjs';

const keenableSettings = { engine: 'keenable' };
const key = 'keen_synthetic-private-key';
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('Keenable is opt-in and returns safe bounded snippets without opening result pages', async () => {
  const calls = [];
  const search = new WebSearch({
    readPages: true,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return json({
        results: [
          null,
          { title: 'Private link', url: 'https://localhost/a' },
          { title: 'URL credentials', url: 'https://example.org/a?access_token=secret' },
          { title: 'Off-site', url: 'https://elsewhere.org/a' },
          { title: 'Zeta', url: 'https://example.org/z', snippet: 'Relevant <b>facts</b>' },
          { title: 'Duplicate', url: 'https://example.org/z' },
          { title: 'Alpha &amp; beta', url: 'https://sub.example.org/a', snippet: 'x'.repeat(650) },
        ],
      });
    },
  });
  assert.equal(webSearchSettings().engine, 'duckduckgo');
  assert.equal(webSearchSettings({ engine: 'invalid' }).engine, 'duckduckgo');
  const input = '  Public\nquery ' + 'x'.repeat(520);
  const result = await search.search(input, {
    settings: { ...keenableSettings, domains: 'example.org', sort: 'title' },
    language: 'en-US',
    history: 'Private conversation',
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.query.length, 500);
  assert.ok(result.query.startsWith('Public query '));
  assert.deepEqual(result.sources, [
    { title: 'Alpha & beta', url: 'https://sub.example.org/a', snippet: 'x'.repeat(600) },
    { title: 'Zeta', url: 'https://example.org/z', snippet: 'Relevant facts' },
  ]);
  assert.equal(calls.length, 1);
  const [{ url, options }] = calls;
  assert.equal(url, 'https://api.keenable.ai/v1/search/public');
  assert.equal(options.method, 'POST');
  assert.equal(options.redirect, 'error');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.headers['X-Keenable-Title'], 'CapriCore');
  assert.equal(options.headers['X-API-Key'], undefined);
  assert.deepEqual(JSON.parse(options.body), {
    query: result.query,
    max_results: 20,
    snippet_max_length: 600,
  });
});

test('only the keyed Keenable request receives the optional credential', async () => {
  const urls = [];
  const search = new WebSearch({
    readPages: true,
    keenableKey: ` ${key} `,
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async (url, options) => {
      urls.push(url);
      if (url.startsWith('https://api.keenable.ai')) {
        assert.equal(options.headers['X-API-Key'], key);
        assert.ok(!options.body.includes(key));
        return json({
          results: [
            { title: 'Private link', url: `https://example.org/${key}` },
            {
              title: 'Encoded private link',
              url: `https://example.org/${key.replace('_', '%5F')}`,
            },
            { title: `Result for ${key}`, url: 'https://example.org/news', snippet: key },
          ],
        });
      }
      assert.equal(options.headers?.['X-API-Key'], undefined);
      return new Response(
        new URL(url).hostname === 'example.org'
          ? '<main><p>NASA Artemis is a series of lunar exploration missions led by NASA and its international partners.</p><p>Artemis started with an uncrewed mission around the Moon. The program aims to develop the capabilities required for crewed exploration.</p></main>'
          : '<a class="result__a" href="https://example.org/article">NASA Artemis</a><a class="result__snippet">A short snippet.</a>',
        { headers: { 'content-type': 'text/html' } },
      );
    },
  });
  const keyed = await search.search('NASA Artemis', { settings: keenableSettings });
  assert.equal(keyed.status, 'ok');
  assert.deepEqual(keyed.sources, [
    { title: 'Result for [SECRET]', url: 'https://example.org/news', snippet: '[SECRET]' },
  ]);
  const duckduckgo = await search.search('NASA Artemis');
  assert.equal(duckduckgo.status, 'ok');
  assert.equal(duckduckgo.sources[0].page, true);
  assert.match(duckduckgo.sources[0].snippet, /lunar exploration missions/u);
  assert.match(urls[0], /^https:\/\/api\.keenable\.ai\/v1\/search$/u);
  assert.match(urls[1], /^https:\/\/html\.duckduckgo\.com\/html\//u);
  assert.equal(urls[2], 'https://example.org/article');
});

test('Keenable failures remain unavailable and never forward raw provider details', async () => {
  for (const [status, reason] of [
    [401, 'keenable_key_rejected'],
    [402, 'keenable_credits_exhausted'],
    [403, 'keenable_key_rejected'],
    [429, 'keenable_rate_limited'],
  ]) {
    const search = new WebSearch({
      keenableKey: status === 429 ? undefined : key,
      fetchImpl: async () => json({ message: key }, status),
    });
    assert.equal(
      (await search.search('NASA Artemis', { settings: keenableSettings })).reason,
      reason,
    );
    const events = [];
    const result = await prepareInternetSearch({
      query: 'NASA Artemis',
      signal: new AbortController().signal,
      search: (query, options) => search.search(query, { ...options, settings: keenableSettings }),
      emit: (event) => events.push(event),
    });
    assert.equal(result.status, 'unavailable');
    assert.deepEqual(events, [
      { phase: 'searching' },
      { phase: 'unavailable', status: 'unavailable', message: WEB_SEARCH_NOTICES[reason] },
    ]);
  }
});

test('Keenable notices reach the renderer through its allowlist', () => {
  const mode = Object.assign(Object.create(InternetMode.prototype), {
    refresh() {},
    turnId: 'test-turn',
  });
  const event = { type: 'turn.web-search', turnId: 'test-turn', phase: 'unavailable' };
  assert.equal(mode.event({ ...event, message: WEB_SEARCH_NOTICES.keenable_rate_limited }), true);
  assert.equal(mode.message, WEB_SEARCH_NOTICES.keenable_rate_limited);
  assert.equal(mode.event({ ...event, message: key }), true);
  assert.equal(mode.message, '');
});

test('Keenable rejects malformed credentials and search queries with secrets before networking', async () => {
  const search = new WebSearch({
    keenableKey: 'keen_invalid\r\nAuthorization: injected',
    fetchImpl: () => assert.fail('private data reached fetch'),
  });
  const invalid = await search.search('NASA Artemis', { settings: keenableSettings });
  assert.equal(invalid.reason, 'keenable_key_rejected');
  const sensitive = await search.search('Find NASA Artemis ' + 'x'.repeat(510) + ' ' + key, {
    settings: keenableSettings,
  });
  assert.deepEqual(sensitive, {
    status: 'unavailable',
    query: '',
    sources: [],
    reason: 'sensitive_query',
  });
  assert.equal(redactor().text(`request failed for ${key}`), 'request failed for [SECRET]');
});

test('Keenable keys stay in the desktop and are stripped from service environments', (t) => {
  const previous = process.env.KEENABLE_API_KEY;
  process.env.KEENABLE_API_KEY = key;
  t.after(() => {
    if (previous === undefined) delete process.env.KEENABLE_API_KEY;
    else process.env.KEENABLE_API_KEY = previous;
  });
  const rt = {
    stateDir: 'state',
    configPath: 'config.json',
    workspace: 'workspace',
    gatewayPort: 18790,
  };
  using fixture = mkdtempDisposableSync(path.join(tmpdir(), 'capri-keenable-env-'));
  rt.tokenPath = path.join(fixture.path, 'gateway-token');
  writeFileSync(rt.tokenPath, 'fixture-token');
  assert.equal(
    Object.keys(environment(rt)).some((name) => name.toUpperCase() === 'KEENABLE_API_KEY'),
    false,
  );
  assert.equal(process.env.KEENABLE_API_KEY, key);
  const env = { KEENABLE_API_KEY: key, Keenable_Api_Key: 'inherited', CAPRI_OTHER: 'other' };
  assert.equal(takeKeenableKey(env), key);
  assert.deepEqual(env, { CAPRI_OTHER: 'other' });
});

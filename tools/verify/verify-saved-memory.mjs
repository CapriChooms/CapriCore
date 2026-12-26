// SPDX-License-Identifier: GPL-3.0-only
// All notes are synthetic and live in an isolated verification workspace.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { _electron as electron } from './sandboxed-electron.mjs';
import { root, runtime, initialize, environment } from '../../packages/runtime/src/index.mjs';
import { LANGUAGE_DEFAULTS } from '../../apps/desktop/renderer/language-settings.mjs';
import { settingsView } from './settings-view.mjs';

const parent = path.join(root, '.runtime/desktop-verification');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'saved-memory-'));
const entry = path.join(folder, 'main.mjs');
writeFileSync(
  entry,
  `await import(${JSON.stringify(pathToFileURL(path.join(root, 'apps/desktop/main.mjs')).href)});`,
);
let requests = 0;
let gatewayAvailable = true;
const server = createServer((request, response) => {
  if (request.method !== 'GET') requests++;
  if (!gatewayAvailable && request.url === '/v1/models') response.statusCode = 503;
  response.setHeader('Content-Type', 'application/json');
  response.end('{"data":[]}');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const rt = runtime({
  stateDir: path.join(folder, 'openclaw'),
  workspace: path.join(folder, 'workspace'),
  gatewayPort: port,
});
initialize(rt);
mkdirSync(path.join(folder, 'desktop'), { recursive: true });
writeFileSync(
  path.join(folder, 'desktop/languages.json'),
  JSON.stringify({ schemaVersion: 1, settings: { ...LANGUAGE_DEFAULTS, interface: 'ru' } }),
);
writeFileSync(
  path.join(folder, 'desktop/skills.json'),
  JSON.stringify({
    schemaVersion: 1,
    settings: { 'capri.owner-memory': { enabled: false, automatic: false } },
  }),
);
writeFileSync(
  path.join(rt.workspace, 'USER.md'),
  '# User\n\n- Preferred test language: Russian.\n',
);
writeFileSync(
  path.join(rt.workspace, 'MEMORY.md'),
  '# Memory\n\n- The sample project is a garden sensor.\n- Для тестового проекта важны короткие и понятные ответы.\n',
);
const notes = path.join(rt.workspace, 'memory/capri-owner-notes.md');
const markup = '<img src=x onerror="window.memoryExecuted=true"> is plain saved text.';
const original =
  '# Explicit owner notes\n\n- 2026-11-05 "My sample plant is a fern"\n- 2026-11-05 ' +
  JSON.stringify(markup) +
  '\n';
writeFileSync(notes, original);
const env = {
  ...environment(rt),
  CAPRI_DESKTOP_VERIFICATION_DIR: folder,
  CAPRI_DESKTOP_VERIFICATION_PORT: String(port),
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
  CAPRI_DESKTOP_VERIFICATION_ASR: '0',
  CAPRI_DESKTOP_VERIFICATION_VOICE: '0',
};
delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  app = await electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [entry, '--verification'],
    env,
    timeout: 30000,
  });
  const owner = await app.firstWindow();
  await owner.waitForFunction(() => document.body.dataset.phase === 'ready');
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((view) => view.webContents.getURL() === 'capri://desktop/index.html')
      .showInactive(),
  );
  const settings = await settingsView(app, 'dialogue');
  assert.equal(await settings.evaluate(() => document.documentElement.lang), 'ru');
  await settings.emulateMedia({ reducedMotion: 'reduce' });
  const errors = [];
  settings.on('pageerror', (error) => errors.push(error.message));
  assert.equal(await settings.locator('#saved-memory-view').isHidden(), true);
  await settings.locator('#memory-view').click();
  await settings.waitForFunction(
    () => document.querySelectorAll('#saved-memory-list > li').length === 2,
  );
  assert.match(await settings.locator('#saved-memory-status').innerText(), /2/);
  assert.equal(await settings.locator('#saved-memory-list img').count(), 0);
  assert.equal(await settings.evaluate(() => window.memoryExecuted), undefined);
  assert.ok((await settings.locator('#saved-memory-list').innerText()).includes(markup));
  assert.equal((await settings.locator('#saved-memory-list').innerText()).includes(folder), false);
  assert.equal(
    JSON.stringify(await owner.evaluate(() => window.capri.bootstrap())).includes(
      'My sample plant',
    ),
    false,
  );
  await settings
    .locator('#memory-view')
    .evaluate((node) => node.closest('[data-companion-group]').scrollIntoView({ block: 'start' }));
  await settings.screenshot({ path: path.join(folder, 'saved-memories-ru.png') });
  const search = settings.locator('#saved-memory-search');
  await search.fill('fern');
  assert.equal(await settings.locator('#saved-memory-list > li').count(), 1);
  await search.fill('несуществующая запись');
  assert.equal(await settings.locator('#saved-memory-list > li').count(), 0);
  assert.ok((await settings.locator('#saved-memory-status').innerText()).length > 10);
  await search.fill('');
  writeFileSync(notes, original + '- 2026-11-05 "My sample plant needs indirect light"\n');
  await settings.locator('#saved-memory-refresh').click();
  await settings.waitForFunction(
    () => document.querySelectorAll('#saved-memory-list > li').length === 3,
  );
  const memorySettings = () =>
    owner.evaluate(async () => {
      const { enabled, automatic } = (await window.capri.bootstrap()).skills['capri.owner-memory'];
      return { enabled, automatic };
    });
  const backendPhase = () =>
    owner.evaluate(async () => (await window.capri.bootstrap()).backend.phase);
  const send = async (text, replyText) => {
    const { sent, reply } = await owner.evaluate(async (text) => {
      const id = crypto.randomUUID();
      const sent = await window.capri.send({ id, text });
      const { messages } = await window.capri.bootstrap();
      return { sent, reply: messages.find((row) => row.turnId === id && row.role === 'assistant') };
    }, text);
    assert.equal(sent.ok, true);
    assert.equal(reply?.status, 'complete');
    assert.equal(reply.text, replyText, text);
  };
  const savedFact = (text) =>
    settings.locator('#saved-memory-list').getByText(text, { exact: true });
  const memoryDisabled = { enabled: false, automatic: false };
  assert.deepEqual(await memorySettings(), memoryDisabled);
  assert.equal(await settings.locator('#memory-automatic').isChecked(), false);
  await send('Save my name: Veridian', 'Memory saved and verified.');
  await savedFact('My name is Veridian').waitFor();
  await send('Remember my name Marigold', 'Memory saved and verified.');
  await savedFact('My name is Marigold').waitFor();
  await owner.waitForFunction(
    () => document.getElementById('subtitle-text').textContent === 'Memory saved and verified.',
  );
  await send('What is my name?', 'Marigold');
  const manual = 'My favorite test color is teal';
  await settings.locator('#saved-memory-new').fill(manual);
  await settings.locator('#saved-memory-add').click();
  await savedFact(manual).waitFor();
  const longFact = Array(7).fill('My project notes describe the fixture garden sensor').join('. ');
  await send('Remember that ' + longFact, 'Done.');
  await savedFact(longFact).waitFor();
  assert.equal(await settings.locator('#saved-memory-list > li').count(), 7);
  const stored = readFileSync(notes, 'utf8');
  for (const fact of ['My name is Veridian', 'My name is Marigold', manual, longFact])
    assert.ok(stored.includes(JSON.stringify(fact)));
  await send('What is my favorite test color?', 'teal');
  assert.deepEqual(await memorySettings(), memoryDisabled);
  assert.equal(await settings.locator('#memory-automatic').isChecked(), false);
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((view) => view.webContents.getURL() === 'capri://desktop/settings.html')
      .setSize(520, 680),
  );
  await settings
    .locator('#memory-view')
    .evaluate((node) => node.closest('[data-companion-group]').scrollIntoView({ block: 'start' }));
  await settings.screenshot({ path: path.join(folder, 'saved-memories-narrow.png') });
  const layout = await settings
    .locator('#saved-memory-view')
    .evaluate((node) => ({ width: node.clientWidth, scroll: node.scrollWidth }));
  assert.ok(
    layout.scroll <= layout.width + 1,
    'Memory viewer must not overflow in a narrow Settings window',
  );
  await settings.locator('[data-section="general"]').click();
  assert.equal(
    await settings.locator('#saved-memory-list > li').count(),
    0,
    'Leaving the tab releases private text',
  );
  await settings.locator('[data-section="dialogue"]').click();
  assert.equal(await settings.locator('#saved-memory-view').isHidden(), true);
  writeFileSync(path.join(rt.workspace, 'USER.md'), '');
  writeFileSync(path.join(rt.workspace, 'MEMORY.md'), '');
  writeFileSync(notes, '');
  await settings.locator('#memory-view').click();
  await settings.waitForFunction(
    () => document.getElementById('saved-memory-view').getAttribute('aria-busy') === 'false',
  );
  assert.equal(await settings.locator('#saved-memory-list > li').count(), 0);
  await settings
    .locator('#saved-memory-view')
    .evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await settings.screenshot({ path: path.join(folder, 'saved-memories-empty.png') });
  await assert.rejects(
    owner.evaluate(() => window.capri.readSavedMemory()),
    /Memory controls/,
  );
  gatewayAvailable = false;
  await assert.rejects(
    owner.evaluate(() => window.capri.reconnect()),
    /HTTP 503/,
  );
  assert.equal(await backendPhase(), 'offline');
  await send('What is my name?', 'No matching memories.');
  const prompt = owner.locator('#message');
  const sendButton = owner.locator('#send');
  await prompt.fill('How are you?');
  assert.equal(await sendButton.isDisabled(), true);
  await prompt.fill('Save my name: Aurelia');
  assert.equal(await sendButton.isEnabled(), true);
  await sendButton.evaluate((button) => button.click());
  await owner.waitForFunction(
    () => document.getElementById('subtitle-text').textContent === 'Memory saved and verified.',
    undefined,
    { polling: 50, timeout: 8000 },
  );
  await savedFact('My name is Aurelia').waitFor();
  await send('What is my name?', 'Aurelia');
  assert.equal(await backendPhase(), 'offline');
  assert.deepEqual(await memorySettings(), memoryDisabled);
  assert.equal(requests, 0, 'Local saved-memory operations must never call the model');
  assert.deepEqual(errors, []);
  console.log(
    'PASS real Settings: saved facts, literal markup, search, manual save, chat save and recall with memory disabled and gateway offline, empty state, narrow layout and tab cleanup.',
  );
  console.log('Screenshots: ' + folder);
} finally {
  await app?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}

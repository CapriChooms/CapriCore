// SPDX-License-Identifier: GPL-3.0-only
// Runs the chat composer against local timers with a deliberately offline gateway.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { _electron } from './sandboxed-electron.mjs';
import { environment, initialize, root, runtime } from '../../packages/runtime/src/index.mjs';
import { settingsView } from './settings-view.mjs';

const parent = path.join(root, '.runtime/desktop-timers-stability');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'run-'));
const state = path.join(folder, 'desktop');
mkdirSync(state);
writeFileSync(
  path.join(state, 'skills.json'),
  JSON.stringify({
    schemaVersion: 1,
    settings: { 'capri.timers': { enabled: true } },
  }),
);
let modelWrites = 0,
  gatewayAvailable = true;
const server = createServer((request, response) => {
  if (request.method !== 'GET') modelWrites++;
  response.setHeader('content-type', 'application/json');
  response.writeHead(gatewayAvailable && request.method === 'GET' ? 200 : 503).end('{"data":[]}');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const rt = runtime({
  stateDir: path.join(folder, 'openclaw'),
  workspace: path.join(folder, 'workspace'),
  gatewayPort: port,
});
initialize(rt);
const env = {
  ...environment(rt),
  CAPRI_DESKTOP_VERIFICATION_DIR: folder,
  CAPRI_DESKTOP_VERIFICATION_PORT: String(port),
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
  CAPRI_DESKTOP_VERIFICATION_ASR: '0',
  CAPRI_DESKTOP_VERIFICATION_VOICE: '0',
};
delete env.ELECTRON_RUN_AS_NODE;
const report = { folder, checks: [], errors: [] };
let application, main;
const launch = async () => {
  gatewayAvailable = true;
  application = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [path.join(root, 'apps/desktop/main.mjs'), '--verification'],
    env,
  });
  main = await application.firstWindow();
  await main.waitForFunction(() => document.body.dataset.phase === 'ready');
  main.on('pageerror', (error) => report.errors.push(error.message));
  gatewayAvailable = false;
  await assert.rejects(() => main.evaluate(() => window.capri.reconnect()), /HTTP 503/);
  await main.waitForFunction(() => document.body.dataset.phase === 'offline');
};
const send = (text) =>
  main.evaluate(async (text) => {
    const id = crypto.randomUUID();
    const result = await window.capri.send({ id, text });
    const { messages } = await window.capri.bootstrap();
    const reply = messages.find(({ turnId, role }) => turnId === id && role === 'assistant');
    return { result, reply };
  }, text);
const time = () => main.evaluate(() => window.capri.timeStatus());
const expectReply = async (text, replyText) => {
  const { result, reply } = await send(text);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(reply.status, 'complete');
  assert.match(reply.text, replyText);
};
try {
  await launch();
  await expectReply('Set a timer for 2 minutes', /Timer started/u);
  const set = (await time()).find(({ kind }) => kind === 'timer');
  assert.equal(set.state, 'running');
  assert.ok(set.remainingMs > 115000 && set.remainingMs <= 120000);
  await expectReply('Отмени мой таймер', /Cancelled/u);
  assert.equal((await time()).find(({ id }) => id === set.id).state, 'cancelled');
  report.checks.push('English timer and Russian cancellation run in the same offline session');

  const prompt = main.locator('#message');
  const submit = main.locator('#send');
  await prompt.fill('How are you?');
  assert.equal(await submit.isDisabled(), true);
  await prompt.fill('Set a timer for 2 minutes');
  assert.equal(
    await submit.isEnabled(),
    true,
    'An offline local timer must be sendable in the real composer',
  );
  await submit.evaluate((button) => button.click());
  await main.waitForFunction(async () =>
    (await window.capri.timeStatus()).some(
      ({ kind, state }) => kind === 'timer' && state === 'running',
    ),
  );
  for (const [text, expected] of [
    ['Сколько осталось времени по таймеру?', /^Time remaining: 00:0[12]:\d{2}/u],
    ['Покажи список активных таймеров', /^Active timers:\n- .+ · 00:0[12]:\d{2}/u],
    ['How much time is left on the timer?', /^Time remaining: 00:0[12]:\d{2}/u],
    ['Show me the list of active timers', /^Active timers:\n- .+ · 00:0[12]:\d{2}/u],
  ]) {
    await prompt.fill(text);
    await main.waitForFunction(() => !document.getElementById('send').disabled);
    await submit.evaluate((button) => button.click());
    await main.waitForFunction(async (text) => {
      const { messages } = await window.capri.bootstrap();
      const last = messages.at(-1);
      return (
        messages.at(-2)?.text === text && last?.role === 'assistant' && last.status === 'complete'
      );
    }, text);
    const reply = await main.evaluate(async () => (await window.capri.bootstrap()).messages.at(-1));
    assert.match(reply.text, expected, text);
  }
  report.checks.push(
    'Offline timer list and remaining-time questions use the real composer in both languages',
  );
  await expectReply('Cancel the timer', /Cancelled/u);
  report.checks.push(
    'Offline chat composer sends local timer commands and keeps model-dependent chat disabled',
  );

  await expectReply('Remind me to check the fixture water in 2 seconds', /Reminder set/u);
  await main.locator('#time-alert').waitFor({ state: 'visible', timeout: 8000 });
  assert.equal(await main.locator('#time-alert-text').textContent(), 'check the fixture water');
  const due = (await time()).find(({ title }) => title === 'check the fixture water');
  assert.equal(due.state, 'due');
  report.checks.push('Actual in-window reminder appears at the local deadline');

  await expectReply('Напомни через три минуты проверить тестовый чай', /Reminder set/u);
  const persisted = (await time()).find(({ title }) => title === 'проверить тестовый чай');
  assert.equal(persisted.state, 'running');
  await application.close();
  await launch();
  assert.equal((await time()).find(({ id }) => id === persisted.id).state, 'running');
  await expectReply('Cancel the reminder', /Timers and reminders/u);
  assert.equal((await time()).find(({ id }) => id === persisted.id).state, 'running');
  const settings = await settingsView(application, 'time');
  await settings.evaluate((id) => window.capri.timeAction({ action: 'cancel', id }), persisted.id);
  assert.equal((await time()).find(({ id }) => id === persisted.id).state, 'cancelled');
  report.checks.push(
    'A pending reminder persists across restart and ambiguous cancellation leaves both reminders untouched',
  );

  await main.locator('#message').fill('Start a stopwatch');
  assert.equal(await main.locator('#send').isEnabled(), true);
  await settings.evaluate(() => window.capri.setSkill({ id: 'capri.timers', enabled: false }));
  await main.waitForFunction(() => document.getElementById('send').disabled);
  await main.locator('#message').fill('List active timers');
  assert.equal(await main.locator('#send').isDisabled(), true);
  assert.equal((await send('List active timers')).result.ok, false);
  const blocked = await send('Start a stopwatch');
  assert.equal(blocked.result.ok, false);
  assert.equal(
    (await time()).some(({ kind }) => kind === 'stopwatch'),
    false,
  );
  report.checks.push(
    'Disabling the skill also updates the current draft and rejects the direct request',
  );
  assert.equal(modelWrites, 0);
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.errors.push(error.stack);
  process.exitCode = 1;
} finally {
  await application?.close();
  await new Promise((resolve) => server.close(resolve));
  report.modelWrites = modelWrites;
  const file = path.join(folder, 'report.json');
  writeFileSync(file, JSON.stringify(report, null, 2));
  console.log(file, JSON.stringify(report));
}

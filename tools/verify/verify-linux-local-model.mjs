// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { _electron as electron } from './sandboxed-electron.mjs';
import { settingsView } from './settings-view.mjs';
import {
  headers,
  request,
  runtime,
  settings,
  stopManaged,
} from '../../packages/runtime/src/index.mjs';

const root = path.resolve(import.meta.dirname, '../..');
assert.equal(process.platform, 'linux');
assert.ok(process.env.RUNNER_TEMP && root.startsWith(process.env.RUNNER_TEMP + path.sep));
assert.ok(process.env.CAPRI_LLAMA_PATH && existsSync(process.env.CAPRI_LLAMA_PATH));
const local = runtime();
assert.ok(!existsSync(local.configPath), 'Local inference needs a fresh gateway profile.');
mkdirSync(path.join(root, 'data/desktop'), { recursive: true });
writeFileSync(
  path.join(root, 'data/desktop/skills.json'),
  JSON.stringify({
    schemaVersion: 1,
    settings: Object.fromEntries(
      ['capri.calculator', 'capri.timers', 'capri.owner-memory'].map((id) => [
        id,
        { enabled: true },
      ]),
    ),
  }),
);
const app = await electron.launch({
  executablePath: createRequire(import.meta.url)('electron'),
  chromiumSandbox: true,
  args: ['--ozone-platform=x11', path.join(root, 'apps/desktop/main.mjs')],
  env: { ...process.env, LANG: 'en_US.UTF-8' },
  timeout: 90000,
});

try {
  const companion = await app.firstWindow();
  companion.setDefaultTimeout(75000);
  const characters = await settingsView(app, 'characters');
  if (await characters.locator('[data-characters="welcome"]').isVisible()) {
    await characters.evaluate(() =>
      window.capri.characters({
        action: 'install',
        characterId: 'capri',
        confirmed: true,
        activate: true,
      }),
    );
  }
  await characters.getByRole('button', { name: 'Close settings' }).click();
  console.log('Native production window and character ready; waiting for the real local gateway.');
  try {
    await companion.waitForFunction(() => document.body.dataset.phase === 'ready', null, {
      timeout: 300000,
    });
  } catch (error) {
    const state = await companion.evaluate(async () => {
      const { backend, startup } = await window.capri.bootstrap();
      return { backend, startup };
    });
    console.error(JSON.stringify(state));
    throw error;
  }
  console.log('Native production local gateway is ready.');
  const gateway = JSON.parse(readFileSync(local.configPath, 'utf8'));
  assert.equal(gateway.agents.defaults.model.primary, 'ollama/' + settings.model);
  assert.equal(gateway.models.providers.ollama.baseUrl, local.ollamaUrl);
  if (await companion.locator('#guide-close').isVisible())
    await companion.locator('#guide-close').click();
  await companion.locator('#history-toggle').click();
  const reply = companion.locator('.message[data-role="assistant"]');
  async function send(text, expected) {
    const count = await reply.count();
    await companion.locator('#message').fill(text);
    await companion.locator('#send').click();
    await companion.waitForFunction(
      (previous) => {
        const last = document.querySelectorAll('.message[data-role="assistant"]');
        return (
          last.length > previous &&
          ['complete', 'error'].includes(last[last.length - 1].dataset.status)
        );
      },
      count,
      { timeout: 180000 },
    );
    const last = reply.last();
    const notice = await companion.locator('#notice-message').textContent();
    assert.equal(
      await last.getAttribute('data-status'),
      'complete',
      JSON.stringify({ text, reply: await last.textContent(), notice }),
    );
    const value = await last.locator('.message-text').textContent();
    assert.match(value, expected);
    console.log(JSON.stringify({ text, reply: value.slice(0, 130) }));
  }
  const checks = [
    [
      'direct local inference',
      () => send('What color is a clear daytime sky? Answer in one word.', /\p{L}{2}/u),
    ],
    ['calculator', () => send('Calculate 6!', /\b720\b/)],
    [
      'timer',
      async () => {
        await send('Set a timer for ten minutes.', /timer/i);
        const clocks = await companion.evaluate(() => window.capri.timeStatus());
        assert.ok(
          clocks.some(
            ({ kind, state, remainingMs }) =>
              kind === 'timer' && state === 'running' && remainingMs > 0,
          ),
        );
      },
    ],
    [
      'owner memory',
      async () => {
        await send('Remember that my test color is teal.', /saved|done|remember/i);
        await send('What is my test color?', /teal/i);
        const memory = await settingsView(app, 'dialogue');
        try {
          const saved = await memory.evaluate(() => window.capri.readSavedMemory());
          assert.match(JSON.stringify(saved.items), /test color is teal/i);
        } finally {
          await memory.getByRole('button', { name: 'Close settings' }).click();
        }
      },
    ],
    ['ordinary conversation with skills enabled', () => send('How are you today?', /\p{L}{2}/u)],
    [
      'tool-free OpenClaw inference',
      async () => {
        const result = await request(local.gatewayUrl + '/v1/chat/completions', {
          method: 'POST',
          timeout: 120000,
          headers: {
            ...headers(local),
            'x-openclaw-session-key': `agent:${settings.agentId}:platform-qa-${randomUUID()}`,
            'x-capri-tools-once': 'dialogue',
            'x-capri-thinking-once': 'off',
          },
          body: JSON.stringify({
            model: `openclaw/${settings.agentId}`,
            stream: false,
            messages: [{ role: 'user', content: 'What is seven plus five? Answer in digits.' }],
          }),
        });
        assert.match(result?.choices?.[0]?.message?.content ?? '', /\b(?:12|twelve)\b/i);
      },
    ],
  ];
  const failures = [];
  for (const [label, check] of checks) {
    try {
      await check();
      console.log(`PASS ${label}`);
    } catch (error) {
      failures.push(error);
      console.error(`FAIL ${label}`, error);
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Linux inference or skill checks failed');
  console.log('PASS native Linux app, local Qwen, calculator, timer and owner memory');
} finally {
  await app.close();
  await Promise.all([local.logPrefix, 'llama'].map(stopManaged));
}

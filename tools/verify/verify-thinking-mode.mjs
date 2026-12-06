// SPDX-License-Identifier: GPL-3.0-only
// Actual desktop UI with a disposable profile and a synthetic loopback gateway.
// No models, microphone, provider credentials, desktop capture or owner files.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _electron } from './sandboxed-electron.mjs';
import { root } from '../../packages/runtime/src/host/paths.mjs';

const parent = path.join(root, '.runtime/thinking-ui-verification');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'run-'));
const desktop = path.join(folder, 'desktop');
mkdirSync(desktop);
writeFileSync(
  path.join(desktop, 'skills.json'),
  JSON.stringify({
    schemaVersion: 1,
    settings: { 'capri.reasoning': { enabled: true, turnMode: false } },
  }),
);
const requests = [];
const server = createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/v1/chat/completions') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ headers: req.headers, body: JSON.parse(Buffer.concat(chunks)), res });
  } else res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[]}');
});
async function waitForRequest(index) {
  const until = Date.now() + 10000;
  while (!requests[index]) {
    if (Date.now() > until) throw new Error('The desktop did not send the reasoning request.');
    await delay(20);
  }
  return requests[index];
}
const packet = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`;
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const env = {
  ...process.env,
  CAPRI_DESKTOP_VERIFICATION_DIR: folder,
  CAPRI_DESKTOP_VERIFICATION_PORT: String(server.address().port),
  CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
  CAPRI_DESKTOP_VERIFICATION_WAKE: '0',
};
delete env.ELECTRON_RUN_AS_NODE;
const report = { passed: false, checks: [], errors: [], ownerDataAccessed: false };
let application;
try {
  application = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [path.join(root, 'apps/desktop/main.mjs'), '--verification'],
    env,
    timeout: 60000,
  });
  application
    .process()
    .stderr.on('data', (chunk) => appendFileSync(path.join(folder, 'process.stderr.log'), chunk));
  application
    .process()
    .stdout.on('data', (chunk) => appendFileSync(path.join(folder, 'process.stdout.log'), chunk));
  const page = await application.firstWindow();
  page.on('pageerror', (error) => report.errors.push(error.message));
  await page.waitForFunction(() => document.body.dataset.phase === 'ready', null, {
    timeout: 60000,
  });
  assert.equal(await page.locator('#thinking-toggle').getAttribute('aria-pressed'), 'false');
  await page.evaluate(() => document.getElementById('thinking-toggle').click());
  await page.waitForFunction(
    () =>
      document.getElementById('thinking-toggle').getAttribute('aria-pressed') === 'true' &&
      document.getElementById('thinking-toggle').getAttribute('aria-busy') === 'false',
  );
  assert.equal(
    await page.evaluate(() => window.capri.bootstrap().then((value) => value.thinking.enabled)),
    true,
  );
  report.checks.push(
    'The default-off composer toggle updates the actual session host and exposes its pressed state.',
  );

  const layouts = [];
  for (const [width, height] of [
    [480, 660],
    [320, 360],
  ]) {
    await application.evaluate(
      ({ BrowserWindow }, size) =>
        BrowserWindow.getAllWindows()
          .find((view) => view.webContents.getURL().endsWith('/index.html'))
          .setContentSize(...size),
      [width, height],
    );
    await page.waitForFunction((width) => innerWidth === width, width);
    layouts.push(
      ...(await page.evaluate(() => {
        const cases = [];
        const box = (node) =>
          Object.fromEntries(
            ['x', 'y', 'width', 'height', 'left', 'right', 'top', 'bottom'].map((key) => [
              key,
              node.getBoundingClientRect()[key],
            ]),
          );
        const visible = (node) =>
          node.getClientRects().length && getComputedStyle(node).display !== 'none';
        for (const [mode, compact, clock, direction, history, busy] of [
          ['portrait', false, false, 'ltr', false],
          ['core', false, false, 'ltr'],
          ['core', false, true, 'ltr'],
          ['portrait', true, false, 'ltr'],
          ['core', false, false, 'rtl'],
          ['portrait', true, true, 'rtl'],
          ['portrait', false, false, 'ltr', true],
          ['core', false, true, 'rtl', true],
          ['portrait', false, false, 'ltr', false, true],
          ['core', false, false, 'ltr', false, true],
        ]) {
          document.body.dataset.presence = mode;
          document.body.dataset.avatarDock = compact ? 'compact' : '';
          document.documentElement.dir = direction;
          document.getElementById('history-panel').hidden = !history;
          document.getElementById('send').hidden = Boolean(busy);
          document.getElementById('stop').hidden = !busy;
          const stopwatch = document.getElementById('stopwatch-hud');
          stopwatch.hidden = !clock;
          stopwatch.textContent = '01:23:45';
          const bar = document.getElementById('quick-actions').getBoundingClientRect();
          const buttons = [...document.querySelectorAll('#quick-actions button')]
            .filter(
              (button) =>
                button.getClientRects().length && getComputedStyle(button).display !== 'none',
            )
            .map((button) => ({
              id: button.id || button.dataset.quick,
              ...Object.fromEntries(
                ['x', 'y', 'width', 'height', 'left', 'right', 'top', 'bottom'].map((key) => [
                  key,
                  button.getBoundingClientRect()[key],
                ]),
              ),
            }));
          const composer = document.querySelector('.composer');
          const thinking = document.getElementById('thinking-toggle');
          cases.push({
            mode,
            compact,
            clock,
            direction,
            history: Boolean(history),
            busy: Boolean(busy),
            viewport: { width: innerWidth, height: innerHeight },
            bar: { left: bar.left, right: bar.right },
            buttons,
            composer: box(composer),
            composerGap: parseFloat(getComputedStyle(composer).columnGap),
            composerButtons: [...composer.querySelectorAll(':scope > button')]
              .filter(visible)
              .map((node) => ({ id: node.id, ...box(node) })),
            message: box(document.getElementById('message')),
            thinkingInComposer: thinking.parentElement === composer,
          });
        }
        document.body.dataset.presence = 'portrait';
        document.body.dataset.avatarDock = '';
        document.documentElement.dir = 'ltr';
        document.getElementById('history-panel').hidden = true;
        document.getElementById('send').hidden = false;
        document.getElementById('stop').hidden = true;
        document.getElementById('stopwatch-hud').hidden = true;
        return cases;
      })),
    );
  }
  await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((view) => view.webContents.getURL().endsWith('/index.html'))
      .setContentSize(480, 660),
  );
  await page.waitForFunction(() => innerWidth === 480);
  writeFileSync(path.join(folder, 'layouts.json'), JSON.stringify(layouts, null, 2));
  for (const layout of layouts) {
    assert.ok(!layout.buttons.some((button) => button.id === 'thinking-toggle'));
    assert.equal(layout.thinkingInComposer, true);
    for (const button of layout.buttons) {
      assert.ok(
        button.left >= -0.5 && button.right <= layout.viewport.width + 0.5,
        `Toolbar overflow: ${JSON.stringify({ mode: layout.mode, clock: layout.clock, id: button.id })}`,
      );
      const readout = ['inference-label', 'context-hud'].includes(button.id);
      assert.ok(
        button.width >= 22 && button.height >= (readout ? 16 : 22),
        JSON.stringify({ layout, button }),
      );
    }
    const ordered = [...layout.buttons].sort((a, b) => a.left - b.left);
    for (let index = 1; index < ordered.length; index++) {
      assert.ok(ordered[index].left >= ordered[index - 1].right - 0.5);
    }
    const composerButtons = [...layout.composerButtons].sort((a, b) => a.left - b.left);
    assert.ok(composerButtons.some((button) => button.id === 'thinking-toggle'));
    for (const [index, button] of composerButtons.entries()) {
      assert.ok(button.width >= 20 && button.height >= 20, JSON.stringify({ layout, button }));
      if (button.id === 'thinking-toggle')
        assert.ok(
          button.width === 28 && button.height === 28,
          'Thinking keeps its standard 28-pixel composer control.',
        );
      assert.ok(
        button.left >= layout.composer.left &&
          button.right <= layout.composer.right + 0.5 &&
          button.top >= 0 &&
          button.bottom <= layout.viewport.height + 0.5,
        JSON.stringify(layout),
      );
      if (index)
        assert.ok(
          Math.abs(button.left - composerButtons[index - 1].right - layout.composerGap) < 0.5,
          'Composer buttons must keep the configured uniform gap.',
        );
    }
    assert.ok(layout.message.width >= 60, 'The input must retain usable typing space.');
  }
  report.checks.push(
    '480/320-pixel portrait, core, compact, history, stopwatch and RTL layouts keep Thinking in the composer without overlapping controls.',
  );
  await page.screenshot({ path: path.join(folder, 'full-controls.png') });

  async function sendThinking(text, index) {
    await page.locator('#message').fill(text);
    await page.waitForFunction(() => !document.getElementById('send').disabled);
    await page.evaluate(() => document.getElementById('send').click());
    const request = await waitForRequest(index);
    assert.equal(request.headers['x-capri-thinking-once'], 'medium');
    assert.equal(request.body.messages.at(-1).content, text);
    assert.match(request.body.messages[0].content, /Take time to solve this problem carefully/u);
    request.res.writeHead(200, { 'content-type': 'text/event-stream' });
    return request.res;
  }

  const first = await sendThinking(
    'Compare the travel time and transfers of two synthetic commuter routes.',
    0,
  );
  first.write(packet({ reasoning_content: 'PRIVATE_REASONING_FIELD' }));
  first.write(packet({ content: '<thi' }));
  first.end(
    packet({ content: 'nk>PRIVATE_REASONING_TAG</think>Synthetic final answer.' }) +
      'data: [DONE]\n\n',
  );
  await page.waitForFunction(() =>
    document.getElementById('subtitle-text').textContent.includes('Synthetic final answer.'),
  );
  assert.equal(await page.locator('#thinking-progress').isVisible(), false);
  assert.doesNotMatch(await page.locator('body').textContent(), /PRIVATE_REASONING_/u);
  const completed = await page.evaluate(() => window.capri.bootstrap());
  assert.doesNotMatch(JSON.stringify(completed.messages), /PRIVATE_REASONING_/u);
  assert.ok(
    completed.messages.some(
      (message) => message.status === 'complete' && message.text === 'Synthetic final answer.',
    ),
  );
  report.checks.push(
    'Thinking dispatches one reasoning-enabled request and displays only the final answer. Private reasoning is absent from the renderer and the transcript.',
  );
  const second = await sendThinking('Compare these two arguments and check the reasoning.', 1);
  const { activeTurnId } = await page.evaluate(() => window.capri.bootstrap());
  assert.ok(activeTurnId);
  second.write(packet({ content: '<think>PRIVATE_CANCELLED_REASONING' }));
  await page.waitForFunction(() => !document.getElementById('stop').hidden);
  await page.evaluate(() => document.getElementById('stop').click());
  await page.waitForFunction(async () => !(await window.capri.bootstrap()).activeTurnId);
  const cancelled = await page.evaluate(() => window.capri.bootstrap());
  assert.ok(
    cancelled.messages.some(
      (message) => message.turnId === activeTurnId && message.status === 'interrupted',
    ),
  );
  assert.equal(requests.length, 2);
  assert.doesNotMatch(JSON.stringify(cancelled.messages), /PRIVATE_CANCELLED_REASONING/u);
  report.checks.push('The composer stop button interrupts the same thinking turn without a retry.');
  assert.deepEqual(report.errors, []);
  report.passed = true;
  console.log(JSON.stringify({ ...report, folder }));
} finally {
  await application?.close().catch(() => {});
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
}

// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import path from 'node:path';
import { _electron } from './sandboxed-electron.mjs';
import { macSupportRoot, prepareMacRuntime } from '../release/macos-runtime.mjs';
import { settingsView } from './settings-view.mjs';
import {
  SETTINGS_SECTIONS,
  SKILL_BY_SECTION,
} from '../../apps/desktop/renderer/settings-registry.mjs';

const [target, mode] = process.argv.slice(2);
const mac = process.platform === 'darwin';
if (
  (!mac && (process.platform !== 'linux' || target)) ||
  (mac && (!target?.endsWith('.app') || (mode && !['--local', '--agent'].includes(mode))))
)
  throw new Error(
    'Provide the absolute path to CapriCore.app on macOS. Run without arguments on Linux.',
  );
const root = path.resolve(import.meta.dirname, '../..');
const app = mac ? realpathSync(target) : null;
const resources = mac ? path.join(app, 'Contents/Resources/capri') : root;
const reports = path.join(root, '.runtime/platform-verification');
mkdirSync(reports, { recursive: true });
const home = mkdtempSync(path.join(reports, 'home-'));
const support = mac ? macSupportRoot(home) : home;
if (mac) prepareMacRuntime(resources, support);
else mkdirSync(path.join(support, 'config'));
const fixture = mac ? path.join(support, '.runtime/fixture') : path.join(home, 'fixture');
mkdirSync(fixture);
const real = Boolean(mode);
const node = mac ? path.join(app, 'Contents/Helpers/node') : process.execPath;
const prompt = mode === '--local' ? 'How are you?' : 'What is seven plus five? Answer in digits.';
const token = 'CAPRI_PLATFORM_STREAM_OK';
const requests = [];
const gateway = createServer(async (req, res) => {
  if (req.url === '/v1/models') {
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[]}');
    return;
  }
  if (req.url !== '/v1/chat/completions' || req.method !== 'POST') {
    res.writeHead(404).end();
    return;
  }
  const body = [];
  for await (const chunk of req) body.push(chunk);
  requests.push(JSON.parse(Buffer.concat(body)));
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const delta = JSON.stringify({ choices: [{ delta: { content: token } }] });
  res.end('data: ' + delta + '\n\ndata: [DONE]\n\n');
});

// Exercise the packaged main entry, bundled Node and fresh settings. Only
// published model layers are taken from the source checkout for the real run.
if (real) {
  const pins = JSON.parse(readFileSync(path.join(resources, 'config/llama-models.json')));
  for (const name of ['bge-m3:latest', 'qwen3.5:0.8b']) {
    const [model, tag] = name.split(':');
    const blobs = path.join('data/models/blobs');
    mkdirSync(path.join(support, blobs), { recursive: true });
    for (const { digest } of pins[name].layers) {
      const file = path.join(blobs, digest.replace(':', '-'));
      copyFileSync(path.join(root, file), path.join(support, file), constants.COPYFILE_FICLONE);
    }
    const manifests = path.join(support, 'data/models/manifests/registry.ollama.ai/library', model);
    mkdirSync(manifests, { recursive: true });
    writeFileSync(path.join(manifests, tag), JSON.stringify(pins[name]));
  }
}
const listen = async (server) => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
};
const port = await listen(gateway);
const inference = createServer();
const ollamaPort = await listen(inference);
await new Promise((resolve) => inference.close(resolve));
if (real) await new Promise((resolve) => gateway.close(resolve));
const settingsFile = path.join(support, 'config/core.local.json');
const freshSettings = existsSync(settingsFile)
  ? JSON.parse(readFileSync(settingsFile, 'utf8'))
  : {};
writeFileSync(
  settingsFile,
  JSON.stringify({
    ...freshSettings,
    gatewayPort: port,
    ollamaPort,
    ...(real ? { model: 'capri-qwen3.5:0.8b', upstreamModel: 'qwen3.5:0.8b' } : {}),
    ...(mode === '--agent'
      ? { contextTokens: 16384, experimentalContext: true, generation: { temperature: 0 } }
      : {}),
  }),
);
let launched;
try {
  console.log('Isolated test profile:', home);
  const launchOptions = {
    executablePath: mac
      ? path.join(app, 'Contents/MacOS/Capri')
      : process.env.CAPRI_VERIFICATION_ELECTRON || createRequire(import.meta.url)('electron'),
    args: [
      ...(mac
        ? ['--use-mock-keychain']
        : ['--ozone-platform=x11', path.join(root, 'apps/desktop/main.mjs')]),
      ...(real ? [] : ['--verification']),
    ],
    env: {
      ...process.env,
      CAPRI_NODE_PATH: node,
      HOME: home,
      TMPDIR: process.env.TMPDIR || (mac ? '/private/tmp' : '/tmp'),
      LANG: 'en_US.UTF-8',
      ...(real
        ? {}
        : {
            CAPRI_DESKTOP_VERIFICATION_DIR: fixture,
            CAPRI_DESKTOP_VERIFICATION_PORT: String(port),
            CAPRI_DESKTOP_VERIFICATION_SKIP_START: '1',
            CAPRI_DESKTOP_VERIFICATION_CHARACTERS: '1',
          }),
    },
    timeout: 60000,
  };
  launched = await _electron.launch(launchOptions);
  launched.process().stderr.on('data', (data) => {
    const line = data.toString();
    if (/startup failed|Unable to load preload|Failed to load/i.test(line))
      console.error(line.trim());
  });
  const page = await launched.firstWindow();
  await page.waitForSelector('#message', { state: 'attached' });
  const profile = await launched.evaluate(({ app }) => ({
    packaged: app.isPackaged,
    data: app.getPath('userData'),
    architecture: process.arch,
  }));
  assert.equal(profile.packaged, mac);
  assert.ok(profile.data.startsWith(home + path.sep), profile.data);
  if (mac) {
    assert.equal(profile.architecture, process.arch);
    assert.equal(
      execFileSync(node, ['-p', 'process.arch'], { encoding: 'utf8' }).trim(),
      process.arch,
    );
    console.log('PASS native macOS ' + profile.architecture + ' desktop and bundled Node');
  }
  const characters = await settingsView(launched, 'characters');
  const welcome = characters.locator('[data-characters="welcome"]');
  const initialCharacters = await characters.evaluate(() =>
    window.capri.characters({ action: 'snapshot' }),
  );
  // A package can initialize its bundled character before Settings opens.
  // Only wait for onboarding when the character manager actually needs it.
  if (initialCharacters.firstRun) await welcome.waitFor();
  if (initialCharacters.active?.characterId !== 'capri') {
    await characters.evaluate(() =>
      window.capri.characters({
        action: 'install',
        characterId: 'capri',
        confirmed: true,
        activate: true,
      }),
    );
  }
  const activeCharacter = await characters.evaluate(
    async () => (await window.capri.characters({ action: 'snapshot' })).active?.characterId,
  );
  assert.equal(activeCharacter, 'capri');
  await welcome.waitFor({ state: 'hidden' });
  assert.ok(existsSync(path.join(real ? support : fixture, 'Characters/Capri')));
  assert.equal(existsSync(path.join(real ? support : fixture, 'Characters/Lucy')), false);
  console.log('PASS selected character installed independently from the platform archive');
  await characters.locator('#settings-window-close').click();
  await page.waitForFunction(() => document.body.dataset.phase === 'ready', null, {
    timeout: 180000,
  });
  await page.waitForFunction(() => {
    const img = document.querySelector('#sprite');
    return img?.complete && img.naturalWidth > 0;
  });
  console.log('PASS companion ready and avatar loaded');
  if (!mac && !real) {
    const languages = await settingsView(launched, 'languages');
    for (const id of ['language-interface', 'language-conversation']) {
      const language = languages.locator(`#${id}`);
      const open = languages.locator(`#${id}:open`);
      const initial = await language.inputValue();
      const next = initial === 'fr' ? 'en' : 'fr';
      const option = language.locator(`option[value="${next}"]`);
      const size = await language.boundingBox();
      const position = { x: 16, y: size.height / 2 };
      await language.click({ position });
      await open.waitFor();
      await option.hover();
      assert.equal(await language.inputValue(), initial, 'hover must not select a language');
      await languages.keyboard.press('Escape');
      await open.waitFor({ state: 'detached' });
      assert.equal(await language.inputValue(), initial, 'Escape must keep the original language');
      await language.click({ position });
      await option.click();
      await open.waitFor({ state: 'detached' });
      assert.equal(await language.inputValue(), next);
      await language.selectOption(initial);
    }
    await languages.locator('#settings-window-close').click();
    console.log('PASS Linux language pickers open on click, ignore hover and respect Escape');
  }
  if (await page.locator('#guide-close').isVisible()) await page.locator('#guide-close').click();
  await page.evaluate(() => {
    window.capri.onEvent((event) => {
      if (event.type === 'turn.failed') document.body.dataset.testTurnError = event.message;
    });
  });
  await page.locator('#message').fill(prompt);
  if (mac) {
    await page.locator('#message').press('Enter');
  } else {
    // The fixture has no physical keyboard focus. Exercise the visible Send
    // control and confirm the composer actually submitted the text.
    await page.locator('#send').click({ timeout: 15000 });
  }
  if (!(await page.locator('#history-panel').isVisible()))
    await page.locator('#history-toggle').click();
  const response = page
    .locator(
      '.message[data-role="assistant"][data-status="complete"], .message[data-role="assistant"][data-status="error"]',
    )
    .last();
  try {
    await response.waitFor({ timeout: real ? 240000 : 45000 });
  } catch (error) {
    console.error('Fixture received chat requests:', requests.length);
    console.error('Renderer notices:', await page.locator('[role="alert"]').allTextContents());
    throw error;
  }
  const status = await response.getAttribute('data-status');
  if (real && status !== 'complete') {
    // Print stage names and timings only, never prompts or platform profiles.
    for (const log of ['response-desktop', 'response-provider']) {
      const file = path.join(support, 'logs', log + '.jsonl');
      if (!existsSync(file)) continue;
      for (const line of readFileSync(file, 'utf8').trim().split('\n').slice(-20)) {
        try {
          const { stage, elapsedMs, durationMs, status } = JSON.parse(line);
          if (/^[a-z_]{1,60}$/.test(stage))
            console.error(log, stage, [elapsedMs, durationMs, status].filter(Number.isFinite));
        } catch {
          /* Last record may still be in flight. */
        }
      }
    }
  }
  assert.equal(
    status,
    'complete',
    (await page.locator('body').getAttribute('data-test-turn-error')) || 'Assistant turn failed',
  );
  const reply = response.locator('.message-text');
  assert.match(
    await reply.textContent(),
    mode === '--local' ? /\p{L}/u : real ? /\b(?:12|twelve)\b/i : new RegExp(token),
  );
  if (!real)
    assert.ok(
      requests.some(({ messages }) => messages.some((m) => String(m.content).includes(prompt))),
    );
  console.log(
    'PASS packaged avatar and',
    real ? 'local Qwen reply:' : 'fixture reply:',
    (await reply.textContent()).slice(0, 160),
  );
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
  if (mac) {
    for (const action of ['hide', 'focus-mode']) {
      await page.evaluate((action) => window.capri.windowAction(action, true), action);
      const visibility = await launched.evaluate(({ app, BrowserWindow }) => {
        const companion = BrowserWindow.getAllWindows().find((window) =>
          window.webContents.getURL().endsWith('/index.html'),
        );
        const before = companion.isVisible();
        // Another Capri surface can be visible while the companion itself is hidden.
        app.emit('activate', {}, true);
        return { before, after: companion.isVisible() };
      });
      assert.deepEqual(visibility, { before: false, after: true }, action);
    }
    console.log('PASS macOS activation restores the hidden companion and exits Focus mode');
  }
  if (mac && !real) {
    const johnnyCatalog = path.join(resources, 'packages/characters/local-johnny.json');
    if (existsSync(johnnyCatalog)) {
      const { revisions } = JSON.parse(readFileSync(johnnyCatalog, 'utf8'));
      const { artifact, revision } = revisions[0];
      const archive = path.join(path.dirname(app), artifact.file);
      if (existsSync(archive)) {
        const bytes = readFileSync(archive);
        assert.equal(bytes.length, artifact.bytes);
        assert.equal(createHash('sha256').update(bytes).digest('hex'), artifact.sha256);
        await page.evaluate(async () => {
          if (!document.getElementById('history-panel').hidden)
            document.getElementById('history-close').click();
          await window.capri.windowAction('portrait', true);
        });
        const library = await settingsView(launched, 'characters');
        const active = await library.evaluate(async (revision) => {
          await window.capri.characters({
            action: 'install',
            characterId: 'johnny',
            revision,
            confirmed: true,
            activate: true,
          });
          return (await window.capri.characters({ action: 'snapshot' })).active;
        }, revision);
        assert.equal(active.characterId, 'johnny');
        await library.locator('#settings-window-close').click();
        await page.waitForSelector('#sprite-region.mesh-ready', { timeout: 90000 });
        const { messages } = await page.evaluate(() => window.capri.bootstrap());
        assert.ok(!messages.some(({ text }) => text.includes(token)));
        const reopened = await settingsView(launched, 'characters');
        await reopened.evaluate(() =>
          window.capri.characters({
            action: 'activate',
            characterId: 'capri',
          }),
        );
        await reopened.locator('#settings-window-close').click();
        await page.waitForFunction(() =>
          document.getElementById('sprite')?.src.includes('/characters/capri/'),
        );
        console.log('PASS macOS sibling Johnny archive, rendered mesh and isolated history');
      }
    }
  }
  await page.screenshot({ path: path.join(home, 'companion.png'), omitBackground: true });
  const settings = await settingsView(launched, 'updates');
  await settings.locator('#updates-archive').waitFor({ state: mac ? 'visible' : 'hidden' });
  assert.equal(
    (await settings.evaluate(() => window.capri.updateStatus())).mode,
    mac ? 'archive' : 'linux',
  );
  assert.equal(await settings.locator('#updates-install').isVisible(), false);
  console.log('PASS native Settings, platform archive updates and isolated profile');

  // Computer control has offered voice window commands on macOS and Linux
  // since 1.5.0E5, so its Settings section is enabled there.
  const windowsOnly = new Set(
    [
      'applications',
      'chess',
      'music',
      'spotify',
      'user-tools',
      'voice-calls',
      'workflows',
      'youtube-music',
    ].map((id) => 'capri.' + id),
  );
  if (!real) {
    const navigation = settings.locator('#settings-navigation [data-section]');
    const expected = SETTINGS_SECTIONS.map(([section]) => section);
    assert.deepEqual(
      await navigation.evaluateAll((items) => items.map((item) => item.dataset.section)),
      expected,
    );
    let opened = 0;
    for (const section of expected) {
      const tab = `#settings-navigation [data-section="${section}"]`;
      const button = settings.locator(tab);
      const unavailable = windowsOnly.has(SKILL_BY_SECTION[section]?.id);
      assert.equal(await button.isDisabled(), unavailable, section);
      if (unavailable) continue;
      await button.click();
      await settings.locator(tab + '[aria-current="page"]').waitFor();
      await settings.locator('#companion[aria-busy="false"]').waitFor();
      opened++;
    }
    console.log(`PASS ${opened} supported Settings tabs opened; Windows-only tabs disabled`);
  }

  for (const id of windowsOnly) {
    const toggle = settings.locator(`input[data-skill="${id}"]`);
    assert.equal(await toggle.isDisabled(), true, id);
    assert.equal(await toggle.isChecked(), false, id);
  }
  assert.equal(await settings.locator('input[data-skill="capri.timers"]').isEnabled(), true);
  const calculator = await settingsView(launched, 'calculator');
  assert.equal(await calculator.locator('#calculator-show-window').isVisible(), false);
  const voice = await settingsView(launched, 'voice');
  if (mac) {
    await voice.locator('#voice-source-api[aria-pressed="true"]').waitFor();
    await voice.locator('#voice-source-local').click();
    assert.match(
      await voice.locator('#language-speech option').first().textContent(),
      /text only/i,
    );
  } else {
    await voice.locator('#voice-model-choice option[value="linux-system-voice"]').waitFor({
      state: 'attached',
    });
    assert.deepEqual(
      await voice
        .locator('#voice-model-choice option')
        .evaluateAll((options) => options.map(({ value }) => value)),
      ['linux-system-voice'],
    );
  }
  assert.equal(await voice.locator('#language-install-speech').isVisible(), false);
  console.log('PASS portable skill and spoken voice availability controls');
  if (mac && !real) {
    const alwaysOnTop = await settings.evaluate(async () => {
      const { windowSettings } = await window.capri.bootstrap();
      const selected = !windowSettings.alwaysOnTop;
      await window.capri.windowAction('always-on-top', selected);
      return selected;
    });
    await launched.close();
    launched = null;
    launched = await _electron.launch(launchOptions);
    const restarted = await launched.firstWindow();
    await restarted.waitForFunction(() => document.body.dataset.phase === 'ready');
    const snapshot = await restarted.evaluate(() => window.capri.bootstrap());
    assert.equal(snapshot.characters.active.characterId, 'capri');
    assert.equal(snapshot.windowSettings.alwaysOnTop, alwaysOnTop);
    assert.ok(
      snapshot.messages.some(({ role, text }) => role === 'assistant' && text.includes(token)),
    );
    console.log('PASS macOS warm restart preserves active character, history and window setting');
  }
} finally {
  if (launched) {
    const deadline = setTimeout(() => launched.process().kill(), 45000);
    try {
      await launched.close();
    } finally {
      clearTimeout(deadline);
    }
  }
  if (gateway.listening) await new Promise((resolve) => gateway.close(resolve));
  if (real) {
    execFileSync(node, [path.join(resources, 'packages/runtime/bin/core.mjs'), 'stop'], {
      env: {
        HOME: home,
        PATH: '/usr/bin:/bin',
        CAPRI_MACOS_RUNTIME_ROOT: support,
        CAPRI_NODE_PATH: node,
      },
      timeout: 60000,
      stdio: 'inherit',
    });
    rmSync(path.join(support, 'data/models'), { recursive: true, force: true });
  }
}
if (real) {
  const transcript = JSON.parse(readFileSync(path.join(support, 'data/desktop/transcript.json')));
  const answer = transcript.messages.findLast((message) => message.role === 'assistant');
  assert.equal(answer.status, 'complete');
  if (mode === '--local') {
    assert.equal(answer.localDialogue, true);
  } else {
    const events = readFileSync(path.join(support, 'logs/response-provider.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .filter((event) => event.traceId === answer.turnId);
    assert.ok(events.some((event) => event.stage === 'provider_finished'));
    assert.ok(events.some((event) => event.stage === 'gateway_finished' && event.status === 200));
  }
}
if (mac) {
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  console.log('PASS bundle signature after launch and shutdown');
}

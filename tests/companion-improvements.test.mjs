// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmdirSync,
  unlinkSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  COMPANION_DEFAULTS,
  HOLIDAY_LIGHT_MODES,
  validateCompanionSettings,
} from '../apps/desktop/companion-settings.mjs';
import { desktopAvatarSizePercent } from '../apps/desktop/avatar-size.mjs';
import {
  savePersonality,
  readPersonality,
  defaultPersonality,
} from '../packages/runtime/src/personality.mjs';
import { clearSavedMemory } from '../apps/desktop/memory-controls.mjs';
import { TranscriptStore } from '../apps/desktop/storage.mjs';
import { AvatarStreamParser, avatarInstructions } from '../apps/desktop/avatar-protocol.mjs';
import { WakePhraseGate } from '../apps/desktop/wake-phrase.mjs';
import { fetchArtifact } from '../packages/installer/src/download.mjs';
import {
  StartupProgress,
  coreStartupDiagnostic,
  coreStartupFailure,
} from '../apps/desktop/startup-progress.mjs';
import { diagnosticState } from '../apps/desktop/diagnostics/state.mjs';
import { StartupPanel } from '../apps/desktop/renderer/startup-panel.mjs';
import { MicrophoneService } from '../apps/desktop/microphone-service.mjs';
import { EventEmitter } from 'node:events';
import { pullModel } from '../packages/runtime/src/providers/pull-model.mjs';
import { personaPrompt } from '../packages/runtime/src/context.mjs';
import {
  DRAG_LIGHTNING_DEFAULTS,
  DRAG_LIGHTNING_RANGES,
  dragLightningSettings,
  resolveDragTetherStyle,
} from '../apps/desktop/renderer/teleport-effects.mjs';
import { Preferences } from '../apps/desktop/preferences.mjs';

test('automatic drag chooses a character default independently of the teleport effect', () => {
  const previous = validateCompanionSettings({ teleportStyle: 'digital' });
  assert.equal(previous.avatarDragTetherStyle, 'auto');
  assert.equal(resolveDragTetherStyle(previous.avatarDragTetherStyle, true), 'realistic');
  assert.equal(resolveDragTetherStyle(previous.avatarDragTetherStyle, false), 'classic');
  const updated = validateCompanionSettings({ ...previous, avatarDragTetherStyle: 'realistic' });
  assert.equal(updated.avatarDragTetherStyle, 'realistic');
  assert.equal(resolveDragTetherStyle(updated.avatarDragTetherStyle, false), 'realistic');
  const savedClassic = validateCompanionSettings({ avatarDragTetherStyle: 'classic' });
  assert.equal(resolveDragTetherStyle(savedClassic.avatarDragTetherStyle, true), 'classic');
  assert.equal(updated.teleportStyle, 'digital');
  assert.throws(() => validateCompanionSettings({ avatarDragTetherStyle: 'digital' }));
  assert.throws(() => validateCompanionSettings({ teleportStyle: 'realistic' }));
});

test('drag lightning migrates the values shared with teleport and saves its own overrides', (t) => {
  const folder = fixture();
  const file = path.join(folder, 'companion.json');
  t.after(() => {
    unlinkSync(file);
    rmdirSync(folder);
  });
  const legacy = {
    teleportStyle: 'digital',
    teleportThickness: 149,
    teleportGlow: 75,
    teleportSparkAmount: 14,
    teleportSparkTravel: 32,
    teleportReducedFlash: true,
  };
  writeFileSync(file, JSON.stringify({ schemaVersion: 1, settings: legacy }));
  const open = () => new Preferences(file, COMPANION_DEFAULTS, validateCompanionSettings);
  const preferences = open();
  assert.equal(preferences.warning, null);
  assert.deepEqual(dragLightningSettings(preferences.value), {
    ...DRAG_LIGHTNING_DEFAULTS,
    avatarDragTetherThickness: 149,
    avatarDragTetherClassicGlow: 75,
    avatarDragTetherClassicSparkAmount: 14,
    avatarDragTetherClassicSparkTravel: 32,
    avatarDragTetherBloomWidth: 110,
    avatarDragTetherReducedFlash: true,
  });

  preferences.set({
    ...preferences.value,
    teleportThickness: 95,
    teleportGlow: 10,
    teleportReducedFlash: false,
    avatarDragTetherStyle: 'realistic',
    avatarDragTetherBloom: 156,
    avatarDragTetherGlints: 0,
    avatarDragTetherFlyingSpeed: 63,
    avatarDragTetherGlowColor: '#24ccf2',
  });
  const { value, warning } = open();
  assert.equal(warning, null);
  assert.equal(value.avatarDragTetherThickness, 149);
  assert.equal(value.avatarDragTetherClassicGlow, 75);
  assert.equal(value.avatarDragTetherBloomWidth, 110);
  assert.equal(value.avatarDragTetherReducedFlash, true);
  assert.equal(value.avatarDragTetherBloom, 156);
  assert.equal(value.avatarDragTetherGlints, 0);
  assert.equal(value.avatarDragTetherFlyingSpeed, 63);
  assert.equal(value.avatarDragTetherGlowColor, '#24ccf2');
  assert.equal(value.teleportStyle, 'digital');
  assert.equal(value.teleportThickness, 95);
  assert.equal(value.teleportGlow, 10);
  assert.equal(value.teleportReducedFlash, false);
});

test('drag lightning ranges enforce bounds and preserve valid zero effects', () => {
  for (const [key, { min, max }] of Object.entries(DRAG_LIGHTNING_RANGES)) {
    assert.equal(validateCompanionSettings({ [key]: min })[key], min);
    assert.equal(validateCompanionSettings({ [key]: max })[key], max);
    assert.throws(
      () => validateCompanionSettings({ [key]: min - 1 }),
      /Invalid companion settings/,
    );
    assert.throws(
      () => validateCompanionSettings({ [key]: max + 1 }),
      /Invalid companion settings/,
    );
  }
  assert.throws(() => validateCompanionSettings({ avatarDragTetherGlowColor: '#fff' }));
  assert.throws(() => validateCompanionSettings({ avatarDragTetherReducedFlash: 0 }));
  assert.deepEqual(dragLightningSettings(null), DRAG_LIGHTNING_DEFAULTS);
});

test('unrestricted conversation is an opt-in personality preference', () => {
  const workspace = {};
  const options = { personality: 'Capri', style: 'wild' };
  assert.equal(validateCompanionSettings({}).unrestrictedConversation, false);
  assert.equal(
    validateCompanionSettings({ unrestrictedConversation: true }).unrestrictedConversation,
    true,
  );
  assert.throws(() => validateCompanionSettings({ unrestrictedConversation: 'true' }));
  assert.doesNotMatch(personaPrompt(workspace, options), /FREE CONVERSATION MODE/);
  const prompt = personaPrompt(workspace, { ...options, unrestrictedConversation: true });
  assert.match(prompt, /FREE CONVERSATION MODE/);
  assert.match(prompt, /COMMUNICATION STYLE: wild/);
  assert.match(prompt, /permissions enforced by the host/);
});

test('core startup keeps repair guidance and a stable code without leaking raw errors', () => {
  const error = { code: 'CAPRI_MEMORY_MODEL_MISSING', message: 'private model path' };
  assert.deepEqual(coreStartupFailure(error), {
    code: error.code,
    message: 'Your saved data has been preserved. Repair Capri with the installer and try again.',
  });
  assert.equal(
    coreStartupFailure({ ...error, code: 'CAPRI_SERVICE_PORT_OCCUPIED' }).code,
    'CAPRI_SERVICE_PORT_OCCUPIED',
  );
  assert.deepEqual(coreStartupFailure({ ...error, code: 'unrecognized' }), {
    message: 'The local core is unavailable. Reconnect to try again.',
  });
  assert.deepEqual(coreStartupFailure({ code: 'CAPRI_SERVICE_EXITED', exitCode: -1073741819 }), {
    code: 'CAPRI_SERVICE_EXITED',
    message: 'Capri could not start.',
    exitCode: 0xc0000005,
  });
});

test('a report preserves the last startup step and technical error fields without private text', () => {
  const error = new TypeError('Private path, URL, and request content', {
    cause: Object.assign(new Error('Sensitive endpoint'), { code: 'ECONNREFUSED' }),
  });
  const lastCoreStartupFailure = coreStartupDiagnostic(error, 'gateway-probe', 148.7);
  assert.deepEqual(diagnosticState({ lastCoreStartupFailure }), {
    lastCoreStartupFailure: {
      coreStartupStep: 'gateway-probe',
      code: 'ECONNREFUSED',
      errorName: 'TypeError',
      elapsedMs: 149,
    },
  });
  assert.deepEqual(
    coreStartupDiagnostic(
      { code: 'unknown private code', name: 'private text' },
      'a private step',
      8,
    ),
    {
      coreStartupStep: 'prepare',
      code: 'CAPRI_CORE_STARTUP_FAILED',
      errorName: 'Error',
      elapsedMs: 8,
    },
  );
  assert.equal(
    coreStartupDiagnostic(new Error('HTTP 503 from http://127.0.0.1:12345'), 'gateway-start', 16)
      .httpStatus,
    503,
  );
  assert.equal(
    coreStartupDiagnostic({ exitCode: -1073741819 }, 'local-service', 14).exitCode,
    0xc0000005,
  );
});

const fixture = () => mkdtempSync(path.join(os.tmpdir(), 'capri-companion-'));
test('Ollama model download pauses its owned request and resumes through the verified pull API', async () => {
  const pauseFile = path.join(fixture(), 'pause');
  let requests = 0;
  await pullModel({ ollamaUrl: 'http://127.0.0.1:11434' }, 'fixture-model', {
    pauseFile,
    pollMs: 5,
    emit: (line) => {
      if (line.includes('pulling') && requests === 1) {
        writeFileSync(pauseFile, 'pause');
        setTimeout(() => unlinkSync(pauseFile), 40);
      }
    },
    fetchImpl: async (_url, options) => {
      requests++;
      if (requests > 1) return new Response('{"status":"success"}');
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode('{"status":"pulling layer","completed":10,"total":100}\n'),
            );
            options.signal.addEventListener(
              'abort',
              () => controller.error(options.signal.reason),
              { once: true },
            );
          },
        }),
      );
    },
  });
  assert.equal(requests, 2);
  await assert.rejects(
    pullModel({ ollamaUrl: 'http://127.0.0.1:11434' }, 'fixture', {
      emit: () => {},
      fetchImpl: async () => new Response('{"status":"pulling"}'),
      sleep: async () => {},
    }),
    /before verification completed/,
  );
});
test('manual voice input opens the existing wake gate without requiring a name or enabling an absent capture', () => {
  const worker = new EventEmitter();
  worker.send = async () => {};
  const service = new MicrophoneService({
    worker,
    config: {},
    emit: () => {},
    interrupt: () => {},
    submit: async () => {},
  });
  assert.equal(service.listenNow(), false);
  const wake = new WakePhraseGate({ enabled: true });
  service.capture = { id: 'fixture', wake, latestUtterance: 0, followUps: 3 };
  service.status = 'listening';
  assert.equal(service.listenNow(), true);
  assert.equal(wake.state, 'command');
  assert.equal(service.capture.followUps, 0);
  assert.equal(service.listenNow(), true);
  assert.equal(wake.state, 'waiting');
  wake.close();
});
test('private settings and personality validate input and restore default behavior', () => {
  assert.deepEqual(validateCompanionSettings({}), COMPANION_DEFAULTS);
  for (const value of [
    { wakeSound: 'https://external' },
    { wakeVolume: Infinity },
    { followUp: 'yes' },
    { followUpAfterAnyReply: 'yes' },
    { unknown: true },
  ])
    assert.throws(() => validateCompanionSettings(value));
  assert.equal(validateCompanionSettings({ followUp: true }).followUpAfterAnyReply, true);
  assert.equal(validateCompanionSettings({ followUp: false }).followUp, false);
  assert.equal(
    validateCompanionSettings({ followUpAfterAnyReply: false }).followUpAfterAnyReply,
    false,
  );
  const workspace = fixture();
  assert.equal(readPersonality(workspace), defaultPersonality());
  savePersonality(workspace, 'A playful fictional companion.');
  assert.equal(readPersonality(workspace), 'A playful fictional companion.');
  assert.throws(() => savePersonality(workspace, 'x'.repeat(24001)));
  savePersonality(workspace, '');
  assert.equal(readPersonality(workspace), defaultPersonality());
});
test('holiday decoration settings migrate and reject unsupported modes and slider values', () => {
  const updated = validateCompanionSettings({ windowLayout: 'horizontal' });
  assert.equal(updated.windowLayout, 'horizontal');
  assert.equal(updated.holidayLights, true);
  assert.equal(updated.holidayLightMode, 'twinkle');
  assert.equal(updated.holidayLightBrightness, 70);
  assert.equal(updated.holidayLightBloom, 40);
  assert.equal(updated.holidayLightGlare, 18);
  assert.equal(updated.holidayLightSpeed, 100);
  assert.equal(updated.holidaySnow, true);
  assert.equal(updated.holidaySnowIntensity, 45);
  assert.equal(updated.holidaySnowSpeed, 100);
  assert.equal(updated.holidaySnowSize, 100);

  for (const mode of HOLIDAY_LIGHT_MODES) {
    assert.equal(validateCompanionSettings({ holidayLightMode: mode }).holidayLightMode, mode);
  }
  const custom = {
    holidayLights: false,
    holidayLightMode: 'music',
    holidayLightBrightness: 0,
    holidayLightBloom: 100,
    holidayLightGlare: 0,
    holidayLightSpeed: 200,
    holidaySnow: false,
    holidaySnowIntensity: 100,
    holidaySnowSpeed: 25,
    holidaySnowSize: 150,
  };
  assert.deepEqual(validateCompanionSettings(custom), { ...COMPANION_DEFAULTS, ...custom });
  for (const invalid of [
    { holidayLights: 'true' },
    { holidayLightMode: 'flash' },
    { holidayLightBrightness: 101 },
    { holidayLightBloom: -1 },
    { holidayLightGlare: 100.5 },
    { holidayLightGlare: 101 },
    { holidayLightSpeed: 24 },
    { holidaySnow: 0 },
    { holidaySnowIntensity: -1 },
    { holidaySnowSpeed: 200.5 },
    { holidaySnowSize: '100' },
    { holidaySnowSize: 151 },
  ]) {
    assert.throws(() => validateCompanionSettings(invalid), /Invalid companion settings/);
  }
});

test('teleport effect preferences upgrade old settings and validate their bounds', () => {
  const upgraded = validateCompanionSettings({ wakeSound: 'off', glitchStrength: 37 });
  assert.equal(upgraded.wakeSound, 'off');
  assert.equal(upgraded.glitchStrength, 37);
  assert.equal(upgraded.teleportIntensity, 30);
  assert.equal(upgraded.teleportJaggedness, 70);
  assert.equal(upgraded.teleportBranches, 88);
  assert.equal(upgraded.teleportReducedFlash, false);
  assert.equal(upgraded.teleportColor, '#ff0033');
  assert.equal(upgraded.teleportThickness, 100);
  assert.equal(upgraded.teleportGlow, 0);
  assert.equal(upgraded.teleportSparkAmount, 50);
  assert.equal(upgraded.teleportSparkTravel, 50);
  assert.equal(upgraded.teleportSound, 'spark');
  const custom = {
    teleportIntensity: 0,
    teleportJaggedness: 100,
    teleportBranches: 30,
    teleportReducedFlash: true,
    teleportColor: '#7ddaff',
    teleportThickness: 200,
    teleportGlow: 45,
    teleportSparkAmount: 0,
    teleportSparkTravel: 100,
    teleportSound: 'thunder',
  };
  assert.deepEqual(validateCompanionSettings(custom), {
    ...COMPANION_DEFAULTS,
    ...custom,
    avatarDragTetherThickness: 200,
    avatarDragTetherClassicGlow: 45,
    avatarDragTetherClassicSparkAmount: 0,
    avatarDragTetherClassicSparkTravel: 100,
    avatarDragTetherReducedFlash: true,
    avatarDragTetherBloomWidth: 106,
  });
  for (const invalid of [
    { teleportIntensity: -1 },
    { teleportJaggedness: 101 },
    { teleportBranches: 1.5 },
    { teleportBranches: '10' },
    { teleportReducedFlash: 'true' },
    { teleportColor: '#abc' },
    { teleportColor: 'transparent' },
    { teleportThickness: 9 },
    { teleportThickness: 201 },
    { teleportGlow: 101 },
    { teleportSparkAmount: '65' },
    { teleportSparkTravel: -1 },
  ])
    assert.throws(() => validateCompanionSettings(invalid), /Invalid companion settings/);
});
test('sprite size defaults to 100 percent for existing settings and accepts a bounded integer', () => {
  assert.equal(validateCompanionSettings({ wakeSound: 'off' }).avatarSizePercent, 100);
  for (const avatarSizePercent of [60, 100, 175])
    assert.equal(
      validateCompanionSettings({ avatarSizePercent }).avatarSizePercent,
      avatarSizePercent,
    );
  for (const avatarSizePercent of [59, 175.1, 180, '125', null])
    assert.throws(
      () => validateCompanionSettings({ avatarSizePercent }),
      /Invalid companion settings/,
    );
});
test('only Johnny has a separate desktop avatar scale', () => {
  const legacy = validateCompanionSettings({ avatarSizePercent: 130 });
  assert.equal(legacy.avatarSizePercent, 130);
  assert.equal(legacy.johnnyDesktopSizePercent, 150);
  assert.equal(desktopAvatarSizePercent('capri', legacy), 130);
  assert.equal(desktopAvatarSizePercent('johnny', legacy), 150);
  assert.equal(desktopAvatarSizePercent('johnny', { avatarSizePercent: 75 }), 150);
  const updated = validateCompanionSettings({
    avatarSizePercent: 130,
    johnnyDesktopSizePercent: 225,
  });
  assert.equal(desktopAvatarSizePercent('johnny', updated), 225);
  assert.equal(desktopAvatarSizePercent('capri', updated), 130);
  for (const johnnyDesktopSizePercent of [59, 251, 150.25, '150', null])
    assert.throws(
      () => validateCompanionSettings({ johnnyDesktopSizePercent }),
      /Invalid companion settings/,
    );
});
test('memory reset uses supported index maintenance and preserves persona and conversation files', async () => {
  const workspace = fixture();
  mkdirSync(path.join(workspace, 'memory'));
  for (const name of [
    'USER.md',
    'MEMORY.md',
    'memory/note.md',
    'PERSONALITY.md',
    'transcript.json',
  ])
    writeFileSync(path.join(workspace, name), 'private fixture');
  const calls = [];
  await clearSavedMemory({ workspace }, async (args) => calls.push(args));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 3), ['memory', 'reset', '--agent']);
  assert.equal(readFileSync(path.join(workspace, 'USER.md'), 'utf8'), '');
  assert.equal(existsSync(path.join(workspace, 'memory/note.md')), false);
  for (const name of ['PERSONALITY.md', 'transcript.json'])
    assert.equal(readFileSync(path.join(workspace, name), 'utf8'), 'private fixture');
  const store = new TranscriptStore(path.join(workspace, 'display.json'));
  await store.clear();
  assert.deepEqual(new TranscriptStore(store.file).snapshot(), []);
});
test('model listening intent remains hidden across every stream split; gate stays bounded', () => {
  const sprites = [{ id: 'neutral', pose: 'idle', expression: 'smile', description: 'Relaxed' }];
  const text = '[avatar:neutral;listen]\nWhat would you like?';
  for (let at = 0; at < text.length; at++) {
    const parser = new AvatarStreamParser(sprites);
    const events = [
      ...parser.push(text.slice(0, at)),
      ...parser.push(text.slice(at)),
      ...parser.finish(),
    ];
    assert.equal(events.find((event) => event.type === 'avatar').followUp, true);
    assert.equal(
      events
        .filter((event) => event.type === 'text')
        .map((event) => event.text)
        .join('')
        .trim(),
      'What would you like?',
    );
  }
  assert.ok(!avatarInstructions(sprites).includes('LISTENING CONTROL'));
  assert.ok(avatarInstructions(sprites, { followUp: true }).includes('LISTENING CONTROL'));
  const gate = new WakePhraseGate({ enabled: true });
  gate.rearm(3);
  assert.equal(gate.continueListening(5000), true);
  assert.equal(gate.observe({ utterance: 3, text: 'stale', final: true }).accepted, false);
  assert.equal(
    gate.observe({ utterance: 4, text: 'Another song please.', final: true }).text,
    'Another song please.',
  );
  gate.close();
});
test('misplaced listening flags never leak from a partial stream or enable follow-up capture', () => {
  const sprites = [{ id: 'neutral', pose: 'idle', expression: 'smile' }];
  for (const suffix of [';listen', ';LISTEN', ';listen]', ';listen\n']) {
    const raw = '[avatar:neutral]\nWant to go elsewhere?' + suffix;
    for (let at = 0; at <= raw.length; at++) {
      const parser = new AvatarStreamParser(sprites);
      const events = [
        ...parser.push(raw.slice(0, at)),
        ...parser.push(raw.slice(at)),
        ...parser.finish(),
      ];
      assert.equal(
        events
          .filter((e) => e.type === 'text')
          .map((e) => e.text)
          .join('')
          .trim(),
        'Want to go elsewhere?',
        `${suffix}: split ${at}`,
      );
      assert.ok(
        events.every((e) => !e.followUp),
        'A malformed suffix cannot enable the microphone',
      );
    }
    const parser = new AvatarStreamParser([]);
    const events = [...[...raw].flatMap((char) => parser.push(char)), ...parser.finish()];
    assert.equal(
      events
        .filter((e) => e.type === 'text')
        .map((e) => e.text)
        .join('')
        .trim(),
      'Want to go elsewhere?',
    );
  }
  for (const raw of [
    'Just listen.',
    'A pause;listen carefully.',
    'A pause;listener.',
    'A list;list',
    'A pause;',
  ]) {
    const parser = new AvatarStreamParser([]);
    const events = [...[...raw].flatMap((char) => parser.push(char)), ...parser.finish()];
    assert.equal(events.map((e) => e.text).join(''), raw);
  }
  const parser = new AvatarStreamParser([]);
  assert.deepEqual(
    parser.push('An ordinary reply.'),
    [{ type: 'text', text: 'An ordinary reply.' }],
    'Normal speech is not buffered',
  );
  parser.push(';listen' + ' '.repeat(10000));
  assert.ok(parser.textTail.length <= 128, 'Suffix buffering remains bounded');
});
test('paused dependency transfer resumes a verified byte range instead of restarting', async () => {
  const folder = fixture(),
    pauseFile = path.join(folder, 'pause');
  const data = Buffer.alloc(512 * 1024, 37),
    ranges = [];
  let paused = false;
  const spec = {
    url: 'https://nodejs.org/fixture.zip',
    bytes: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
  };
  const file = await fetchArtifact(spec, folder, {
    pauseFile,
    progress: () => {
      if (!paused) {
        paused = true;
        writeFileSync(pauseFile, 'pause');
        setTimeout(() => unlinkSync(pauseFile), 60);
      }
    },
    fetchImpl: async (_url, options) => {
      const offset = Number(options.headers.Range?.match(/bytes=(\d+)-/)[1] ?? 0);
      ranges.push(offset);
      let cursor = offset;
      const body = new ReadableStream({
        async pull(controller) {
          await new Promise((resolve) => setTimeout(resolve, 8));
          if (cursor >= data.length) return controller.close();
          const end = Math.min(data.length, cursor + 65536);
          controller.enqueue(data.subarray(cursor, end));
          cursor = end;
        },
      });
      return new Response(body, {
        status: offset ? 206 : 200,
        headers: {
          'content-length': String(data.length - offset),
          ...(offset
            ? { 'content-range': `bytes ${offset}-${data.length - 1}/${data.length}` }
            : {}),
        },
      });
    },
  });
  assert.ok(ranges.length > 1 && ranges[1] > 0, JSON.stringify(ranges));
  assert.deepEqual(readFileSync(file), data);
});
test('startup reports measured stages and saves only bounded timing data', () => {
  let now = 1000;
  const file = path.join(fixture(), 'timings.json');
  const startup = new StartupProgress({ file, emit: () => {}, now: () => now });
  startup.start(['core', 'voice']);
  startup.begin('core');
  now += 2000;
  startup.end('core');
  startup.begin('voice');
  now += 4000;
  startup.end('voice', true);
  startup.finish();
  assert.equal(startup.snapshot().finished, true);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { core: 2 });
});

test('model startup reports only known engine codes and clears them on retry', () => {
  const startup = new StartupProgress({
    file: path.join(fixture(), 'timings.json'),
    emit: () => {},
  });
  startup.start(['models']);
  const failure = () => startup.snapshot().stages[0].code;
  startup.end('models', true, 'private-test-value');
  assert.equal(failure(), undefined);
  startup.end('models', true, 'CAPRI_LLAMA_WINDOWS_DLL_MISSING');
  assert.equal(failure(), 'CAPRI_LLAMA_WINDOWS_DLL_MISSING');
  startup.begin('models');
  assert.equal(failure(), undefined);
});

test('startup countdown follows the running stage and becomes indeterminate if it overruns', () => {
  const elements = {
    '.startup-summary': {},
    '.startup-eta': {},
    progress: {
      setAttribute() {},
      removeAttribute(name) {
        delete this[name];
      },
    },
  };
  const value = {
    stages: [
      { id: 'core', state: 'running', estimate: 15, started: 1000 },
      { id: 'models', state: 'waiting', estimate: 12 },
    ],
  };
  const panel = { hidden: false, querySelector: (selector) => elements[selector] };
  const renderer = {
    value,
    panel,
    ui: { text: (message, { seconds } = {}) => message.replace('{seconds}', String(seconds)) },
  };
  const eta = () => elements['.startup-eta'].textContent;
  StartupPanel.prototype.render.call(renderer, 10000);
  assert.equal(eta(), 'Estimated remaining: 6 s');
  StartupPanel.prototype.render.call(renderer, 17000);
  assert.equal(eta(), 'Still preparing. First startup may take longer.');
  assert.equal(elements.progress.value, undefined);

  value.stages[0].state = 'ready';
  Object.assign(value.stages[1], { state: 'running', started: 18000 });
  StartupPanel.prototype.render.call(renderer, 22000);
  assert.equal(eta(), 'Estimated remaining: 8 s');
  assert.ok(elements.progress.value > 50);
  value.finished = true;
  StartupPanel.prototype.render.call(renderer, 30000);
  assert.equal(panel.hidden, true);
});

// SPDX-License-Identifier: GPL-3.0-only
// Opt-in Word benchmark using the production planner, native bridge, and Escape stop.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ComputerAgent } from '../../apps/desktop/computer-agent.mjs';
import { ComputerControl } from '../../apps/desktop/computer-control.mjs';
import { computerPlanner } from '../../apps/desktop/computer-planner.mjs';
import { ControlOverlay } from '../../apps/desktop/main/control-overlay.mjs';
import { resourceResponse } from '../../apps/desktop/main/protocol.mjs';
import { NativeEscapeStop } from '../../apps/desktop/native-escape-stop.mjs';
import { callApplicationBridge } from '../../integrations/desktop-actions/service.mjs';
import { resourceRoot as root } from '../../packages/runtime/src/host/paths.mjs';
import {
  attestOfficeProcess,
  loadOfficeFixture,
  verifyOfficePackage,
} from './benchmark-office-scope.mjs';

const { values } = parseArgs({
  args: process.versions.electron
    ? JSON.parse(process.env.CAPRI_BENCHMARK_OFFICE_ARGUMENTS ?? '[]')
    : process.argv.slice(2),
  options: {
    help: { type: 'boolean' },
    case: { type: 'string', default: 'D39' },
    scratch: { type: 'string' },
    model: { type: 'string' },
    url: { type: 'string' },
    pid: { type: 'string' },
    'started-at': { type: 'string' },
    window: { type: 'string' },
    title: { type: 'string' },
  },
});
const usage = `node tools/verify/benchmark-office-control.mjs --case D39 --scratch DIRECTORY --pid PID --started-at UTC_TICKS --window HWND --title "Document1 - Word" --model MODEL --url http://127.0.0.1:PORT
Use a newly prepared D39 scratch folder and an explicitly selected new blank Word document.
The benchmark uses a writable native document control and the local Save As dialog. Escape stops input.`;
const unexpectedFile = (file) => Boolean(lstatSync(file, { throwIfNoEntry: false }));
const sameBinding = (state, target) =>
  ['windowId', 'processId', 'startedAtTicks'].every(
    (key) => String(state[key]) === String(target[key]),
  );
const normalize = (text) =>
  String(text ?? '')
    .replace(/\r\n?/gu, '\n')
    .replace(/\n$/u, '');
const editorField = (field) =>
  field.editable && !field.surface && field.type === 'ControlType.Document';
const fileField = (field) =>
  field.editable &&
  !field.surface &&
  /^(?:1001|FileNameControlHost)$/u.test(field.automationId ?? '') &&
  /\.(?:Edit|ComboBox)$/u.test(field.type);
const saveButton = (field) =>
  !field.surface &&
  field.type === 'ControlType.Button' &&
  /^(?:Save|Сохранить)$/iu.test(field.untrustedName);
const overlayResources = new Map(
  [
    'control-overlay.html',
    'control-overlay.css',
    'control-overlay.mjs',
    'control-task-chain.mjs',
    'teleport-lightning.mjs',
    'avatar-teleport-motion.mjs',
    'interface-animation.mjs',
    'spark-atlas.mjs',
    'teleport-effects.mjs',
  ].map((file) => [
    '/' + file,
    {
      file: path.join(root, 'apps/desktop/renderer', file),
      type: { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript' }[
        path.extname(file)
      ],
    },
  ]),
);

async function run(electron, fixture, url) {
  const { app, BrowserWindow, globalShortcut, protocol, screen } = electron;
  const { file, folder, scenario, scratch } = fixture;
  const profile = path.join(folder, 'office-electron-profile');
  mkdirSync(profile);
  app.setName('CapriCore Office Benchmark');
  for (const key of ['userData', 'sessionData', 'crashDumps']) app.setPath(key, profile);
  app.on('window-all-closed', () => {});
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'capri',
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ]);
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]);
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const report = {
    caseId: scenario.id,
    scope: 'real-word-local-d39',
    model: values.model,
    passed: false,
    plannerRequests: [],
    nativeActions: [],
  };
  const cancel = () => controller.abort(new Error('Office benchmark stopped.'));
  process.once('SIGINT', cancel);
  const nativeEscape = new NativeEscapeStop({ root, durationMs: 120000 });
  let overlay,
    control,
    identity,
    dialogId,
    stage = 'blank';
  const expected = scenario.success
    .find(({ target }) => target === 'Microsoft Word:document')
    .expected.join('\n');
  const block = (code) => {
    report.blocked = code;
    cancel();
    throw Object.assign(
      new Error('The Office operation is outside the verified scratch document.'),
      { code },
    );
  };
  const initial = {
    windowId: values.window,
    processId: values.pid,
    startedAtTicks: values['started-at'],
  };
  const selected = async (options) => {
    const state = await callApplicationBridge(root, { action: 'computer_state' }, options);
    if (
      String(state.processId) !== values.pid ||
      state.startedAtTicks !== values['started-at'] ||
      state.executable?.toLowerCase() !== identity.executable.toLowerCase()
    ) {
      return block('OFFICE_TARGET_CHANGED');
    }
    let controls;
    if (
      state.modal === true &&
      ['dialog-expected', 'dialog', 'filename', 'submitted'].includes(stage) &&
      /^(?:Save As|Сохранить как|Сохранение документа)$/iu.test(state.untrustedTitle ?? '')
    ) {
      if (
        (!dialogId && !attestOfficeProcess(values, fixture, state.windowId)?.processAttested) ||
        (dialogId && dialogId !== state.windowId)
      )
        return block('OFFICE_DIALOG_NOT_OWNED');
      dialogId = state.windowId;
      if (stage === 'dialog-expected') stage = 'dialog';
      controls = state.untrustedControls.filter((field) => fileField(field) || saveButton(field));
      if (controls.filter(fileField).length !== 1) return block('OFFICE_UNVERIFIED_SAVE_FIELD');
    } else {
      if (state.modal || !sameBinding(state, initial)) return block('OFFICE_TARGET_CHANGED');
      const currentTitle = state.untrustedTitle?.replace(/^\*\s*/u, '');
      const saved =
        existsSync(file) &&
        stage === 'submitted' &&
        new RegExp(
          '^' + path.parse(file).name + '(?:\\.docx)?(?: • Saved)? [-–—] (?:Microsoft )?Word$',
          'iu',
        ).test(currentTitle);
      if (currentTitle !== values.title && !saved) return block('OFFICE_UNVERIFIED_DOCUMENT');
      controls = state.untrustedControls.filter(editorField);
      const field = controls.length === 1 ? controls[0] : null;
      const wanted = stage === 'blank' ? '' : expected;
      if (!field || normalize(field.untrustedValue) !== wanted)
        return block('OFFICE_DOCUMENT_NOT_WRITABLE_OR_UNVERIFIED');
    }
    return { ...state, desktopSurfaces: [], untrustedControls: controls };
  };
  try {
    await app.whenReady();
    protocol.handle('capri', (request) => resourceResponse(request, overlayResources));
    identity = attestOfficeProcess(values, fixture);
    if (!identity?.processAttested) return block('OFFICE_PROCESS_NOT_ATTESTED');
    await selected({ signal });
    const bridge = async (command, options) => {
      if (command.action === 'computer_release')
        return callApplicationBridge(root, command, options);
      const state = await selected(options);
      if (command.action === 'computer_state') return state;
      if (!sameBinding(state, command) || command.surface || unexpectedFile(file))
        return block('OFFICE_INPUT_TARGET_OUT_OF_SCOPE');
      const field = state.untrustedControls.find(({ id }) => id === command.controlId);
      const type = command.action === 'computer_type' && command.mode === 'replace';
      const keys = command.action === 'computer_keys' && command.holdMs === 0;
      const click =
        command.action === 'computer_click' &&
        command.button === 'left' &&
        command.clickCount === 1;
      let next;
      if (
        stage === 'blank' &&
        type &&
        field?.focused &&
        editorField(field) &&
        command.text.replace(/\r\n?/gu, '\n') === expected
      )
        next = 'draft';
      if (
        stage === 'draft' &&
        keys &&
        command.keys.length === 1 &&
        command.keys[0] === 'F12' &&
        state.untrustedControls.some(
          ({ id, focused }) => focused && id === command.focusedControlId,
        )
      )
        next = 'dialog-expected';
      if (stage === 'dialog' && type && field && fileField(field) && command.text === file)
        next = 'filename';
      if (
        stage === 'filename' &&
        state.untrustedControls.some((item) => fileField(item) && item.untrustedValue === file)
      ) {
        if (click && field && saveButton(field)) next = 'submitted';
        if (
          keys &&
          command.keys.length === 1 &&
          command.keys[0] === 'ENTER' &&
          state.untrustedControls.some(
            (item) => fileField(item) && item.focused && item.id === command.focusedControlId,
          )
        )
          next = 'submitted';
      }
      if (!next) return block('OFFICE_ACTION_OUT_OF_SCOPE');
      if (
        state.modal &&
        (loadOfficeFixture(values).file !== file ||
          !attestOfficeProcess(values, fixture, state.windowId)?.processAttested)
      )
        return block('OFFICE_DIALOG_NOT_OWNED');
      signal.throwIfAborted();
      const action = { action: command.action, atMs: elapsed(), applied: false };
      report.nativeActions.push(action);
      try {
        const reply = await callApplicationBridge(root, command, options);
        assert(reply.ok === true);
        action.applied = true;
        stage = next;
        return reply;
      } catch {
        // Never repeat a native mutation whose outcome has not been verified.
        return block('OFFICE_NATIVE_ACTION_UNVERIFIED');
      }
    };
    control = new ComputerControl({
      allowed: () => !signal.aborted,
      canStart: () => !signal.aborted,
      bridge,
      visionAvailable: () => false,
      maxSteps: 5,
      timeoutMs: 120000,
      registerEscape: async (stop) => {
        const interrupt = () => {
          cancel();
          stop();
        };
        try {
          globalShortcut.register('Escape', interrupt);
        } catch {}
        return nativeEscape.start({ onEscape: interrupt, onFailure: interrupt });
      },
      unregisterEscape: () => {
        nativeEscape.stop();
        if (globalShortcut.isRegistered('Escape')) globalShortcut.unregister('Escape');
      },
      showBorder: async () => {
        overlay = new ControlOverlay({ BrowserWindow, screen, onLost: cancel });
        await overlay.show('CapriCore Word benchmark · Escape to stop');
      },
      hideBorder: () => {
        overlay?.hide();
        overlay = null;
      },
    });
    const planner = computerPlanner({
      url: url.href,
      model: values.model,
      params: { num_ctx: 16384 },
      fetchImpl: async (destination, options) => {
        assert.equal(String(destination), new URL('/api/chat', url).href);
        const request = { atMs: elapsed() };
        report.plannerRequests.push(request);
        try {
          const response = await fetch(destination, { ...options, redirect: 'error' });
          request.httpStatus = response.status;
          return response;
        } finally {
          request.durationMs = elapsed() - request.atMs;
        }
      },
    });
    const plan = (context, options) =>
      planner(
        {
          ...context,
          correction: [
            context.correction,
            'The owner has already selected the blank local Word document. It can be saved only using F12 to open the verified local Save As dialog. Use the complete requested scratch path. Do not select any account, online location or unrelated control.',
          ]
            .filter(Boolean)
            .join(' '),
        },
        options,
      );
    plan.outline = planner.outline;
    const agent = new ComputerAgent({
      control,
      plan,
      maxDecisions: 16,
      applications: {
        operation: (_id, _request, call) => call(),
        execute: () => block('OFFICE_CROSS_APPLICATION_ACTION'),
      },
      emit: ({ phase }) => overlay?.phase(phase),
      onPlan: (view) => overlay?.plan(view),
      audit: ({ lastOutcome }) => {
        report.agentOutcome = lastOutcome;
      },
    });
    const { ok, verified, status, steps } = await agent.run(
      scenario.prompt.replaceAll('{scratch}', () => scratch),
      { signal },
    );
    report.agent = { ok, verified, status, steps };
  } catch (error) {
    report.error = error.code ?? error.name;
  } finally {
    await control?.stop();
    process.off('SIGINT', cancel);
    if (stage === 'submitted' || unexpectedFile(file)) {
      try {
        report.package = verifyOfficePackage(values, fixture);
      } catch {
        report.package = { outcome: 'package-verification-failed' };
      }
    }
    report.passed =
      report.agent?.ok === true &&
      report.agent?.verified === true &&
      report.package?.outcome === 'package-proof-passed';
    report.durationMs = elapsed();
    writeFileSync(path.join(folder, 'office-report.json'), JSON.stringify(report, null, 2), {
      flag: 'wx',
    });
    app.exit(report.passed ? 0 : 1);
  }
}

if (values.help) console.log(usage);
else {
  assert.equal(
    values.case,
    'D39',
    'Only the blank local Word scenario is enabled for native input.',
  );
  assert(values.pid && values['started-at'] && values.window);
  assert(
    /^(?:Document|Документ)[1-9]\d*\s[-–—]\s(?:Microsoft )?Word$/iu.test(values.title ?? ''),
    'Select a fresh blank Word document.',
  );
  assert(/^[a-z0-9][a-z0-9._:/-]{1,149}$/iu.test(values.model ?? ''));
  const url = new URL(values.url);
  assert(
    url.protocol === 'http:' &&
      url.hostname === '127.0.0.1' &&
      url.port &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password,
    'Use an isolated local inference service.',
  );
  const fixture = loadOfficeFixture(values);
  assert(!unexpectedFile(fixture.file), 'The scratch output must not exist before the test.');
  if (process.versions.electron) {
    const electron = await import('electron');
    void run(electron, fixture, url).catch(() => electron.app.exit(1));
  } else {
    const bootstrap = path.join(fixture.folder, 'office-electron-run.mjs');
    writeFileSync(bootstrap, `await import(${JSON.stringify(import.meta.url)});\n`, { flag: 'wx' });
    const env = {
      ...process.env,
      CAPRI_BENCHMARK_OFFICE_ARGUMENTS: JSON.stringify(process.argv.slice(2)),
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(createRequire(import.meta.url)('electron'), [bootstrap], {
      cwd: root,
      env,
      stdio: 'inherit',
      windowsHide: true,
    });
    process.exitCode = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => resolve(code ?? 1));
    });
    const outcome = path.join(fixture.folder, 'office-report.json');
    if (existsSync(outcome)) console.log(readFileSync(outcome, 'utf8'));
    else console.error('Word benchmark exited before verifying a selected window.');
  }
}

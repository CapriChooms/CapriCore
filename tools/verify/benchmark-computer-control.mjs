// SPDX-License-Identifier: GPL-3.0-only
// Real Windows applications, with CapriCore's planner, executor and emergency stop.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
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
  createExplorerRenameScope,
  EXPLORER_BENCHMARK_CASES,
} from './benchmark-explorer-scope.mjs';

const catalogDefault = path.join(root, 'tools/verify/computer-control-scenarios.json');
const runtime = path.join(root, '.runtime');
const parent = path.join(runtime, 'computer-control-benchmark');
const { values } = parseArgs({
  args: process.versions.electron
    ? JSON.parse(process.env.CAPRI_BENCHMARK_ARGUMENTS ?? '[]')
    : process.argv.slice(2),
  options: {
    help: { type: 'boolean' },
    prepare: { type: 'boolean' },
    run: { type: 'boolean' },
    'verify-only': { type: 'boolean' },
    'wait-for-focus': { type: 'boolean' },
    catalog: { type: 'string', default: catalogDefault },
    case: { type: 'string' },
    scratch: { type: 'string' },
    model: { type: 'string' },
    url: { type: 'string' },
    pid: { type: 'string' },
    title: { type: 'string' },
    window: { type: 'string' },
    context: { type: 'string', default: '16384' },
    'timeout-ms': { type: 'string', default: '120000' },
  },
});

const usage = `node tools/verify/benchmark-computer-control.mjs --case ID --prepare
node tools/verify/benchmark-computer-control.mjs --case ID --scratch PATH --run --model MODEL --url http://127.0.0.1:PORT --pid PID --title TITLE [--window HWND]
node tools/verify/benchmark-computer-control.mjs --case ID --scratch PATH --verify-only
Use --catalog PATH to select a case catalog. A live run requires an already selected real
Calculator, scratch Notepad or scratch Explorer window (D11/H06). Select --wait-for-focus
to wait for that exact window before the model begins.
A hosted Windows Calculator needs the selected outer HWND and its owning PID.
Press Escape to stop. Prepare a fresh scratch folder for each run.`;

const appName = (value) => String(value).trim().toLowerCase();
const normalize = (value) => String(value ?? '').replace(/\r\n/gu, '\n');
const comparable = (value) => normalize(value).trim().normalize('NFKC').toLowerCase();
const fileProofs = new Set(['file-exists', 'file-absent', 'file-contents', 'directory-exists']);
const typedProofs = new Set(['ui-value', 'file-contents']);

function isDirectory(directory) {
  const stat = lstatSync(directory);
  assert(stat.isDirectory() && !stat.isSymbolicLink(), 'Expected a direct benchmark directory.');
  assert.equal(path.resolve(directory).toLowerCase(), realpathSync(directory).toLowerCase());
}

function scratchPath(scratch, relative, { createParents = false } = {}) {
  assert(typeof relative === 'string', 'Fixture paths must be strings.');
  const parts = relative.split(/[\\/]/u);
  assert(
    parts.every(
      (part) =>
        /^[a-z\d][a-z\d._ -]{0,99}$/iu.test(part) &&
        !/[ .]$/u.test(part) &&
        !/^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part),
    ),
    'Use a safe relative path within the scratch folder.',
  );
  let current = scratch;
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat) {
      assert(!stat.isSymbolicLink(), 'Scratch paths must not be links.');
      assert.equal(path.resolve(current).toLowerCase(), realpathSync(current).toLowerCase());
      if (index < parts.length - 1) isDirectory(current);
    } else if (createParents && index < parts.length - 1) {
      mkdirSync(current);
    }
  }
  return current;
}

function caseFromCatalog() {
  assert(/^[DH]\d\d$/u.test(values.case ?? ''), 'Specify a valid --case.');
  const catalog = JSON.parse(readFileSync(values.catalog, 'utf8'));
  const matches = catalog.filter(({ id }) => id === values.case);
  assert.equal(matches.length, 1, 'Expected exactly one case with the requested ID.');
  const [scenario] = matches;
  assert(Array.isArray(scenario.apps) && typeof scenario.prompt === 'string' && scenario.prompt);
  assert.equal(scenario.preparation?.runFolder, '{scratch}');
  assert(Array.isArray(scenario.preparation.files) && Array.isArray(scenario.success));
  assert(scenario.success.length, 'A benchmark must have independent success criteria.');
  return scenario;
}

function prepare(scenario) {
  mkdirSync(runtime, { recursive: true });
  isDirectory(runtime);
  mkdirSync(parent, { recursive: true });
  isDirectory(parent);
  const folder = mkdtempSync(path.join(parent, scenario.id + '-'));
  isDirectory(folder);
  const scratch = path.join(folder, 'workspace');
  mkdirSync(scratch);
  for (const file of scenario.preparation.files) {
    assert(typeof file.text === 'string' && Buffer.byteLength(file.text) <= 64 * 1024);
    writeFileSync(scratchPath(scratch, file.path, { createParents: true }), file.text, {
      flag: 'wx',
    });
  }
  writeFileSync(path.join(folder, 'case.json'), JSON.stringify(scenario), { flag: 'wx' });
  return { caseId: scenario.id, scratch, preconditions: scenario.preparation.preconditions };
}

function loadPrepared(scenario) {
  assert(values.scratch, 'Specify the scratch path returned by --prepare.');
  const scratch = path.resolve(values.scratch);
  const folder = path.dirname(scratch);
  assert.equal(path.basename(scratch), 'workspace');
  assert.equal(path.dirname(folder), parent);
  assert(new RegExp('^' + scenario.id + '-[A-Za-z0-9]{6}$', 'u').test(path.basename(folder)));
  for (const directory of [runtime, parent, folder, scratch]) isDirectory(directory);
  assert.deepEqual(JSON.parse(readFileSync(scratchPath(folder, 'case.json'), 'utf8')), scenario);
  return { folder, scratch };
}

function verifyProof(proof, scratch, view, app) {
  const { type, target, expected } = proof;
  const output = { type, target, passed: false };
  if (fileProofs.has(type)) {
    const file = scratchPath(scratch, target);
    const present = existsSync(file);
    if (type === 'file-absent') output.passed = !present;
    else if (present && type === 'directory-exists') output.passed = lstatSync(file).isDirectory();
    else if (present && lstatSync(file).isFile()) {
      output.passed =
        type === 'file-exists' ||
        (lstatSync(file).size <= 64 * 1024 &&
          normalize(readFileSync(file, 'utf8').replace(/^\uFEFF/u, '')) === normalize(expected));
    }
    return output;
  }
  if (!view) return { ...output, unavailable: true };
  if (type === 'app-visible' || type === 'window-title') {
    if (appName(target) !== app) return { ...output, unavailable: true };
    output.passed =
      type === 'app-visible'
        ? expected === true
        : comparable(view.untrustedTitle).includes(comparable(expected));
    return output;
  }
  if (type !== 'ui-value') return { ...output, unavailable: true };
  const [proofApp, field] = target.split(':');
  if (!field || appName(proofApp) !== app) return { ...output, unavailable: true };
  const needle = comparable(field);
  const calculator = app === 'calculator' && needle === 'display';
  const calculatorMode = app === 'calculator' && ['mode', 'converter-mode'].includes(needle);
  const editor = app === 'notepad' && needle === 'editor';
  const controls = view.untrustedControls.filter((control) =>
    calculator
      ? control.automationId === 'CalculatorResults'
      : calculatorMode
        ? control.automationId === 'Header'
        : comparable(control.automationId) === needle ||
          comparable(control.untrustedName) === needle ||
          (editor && control.editable),
  );
  if (controls.length !== 1) return { ...output, unavailable: true };
  const wanted = normalize(expected);
  output.passed = [
    ...(editor ? [] : [normalize(controls[0].untrustedName)]),
    normalize(controls[0].untrustedValue),
  ].some((value) =>
    calculator
      ? value === wanted ||
        /(?:^|[^\p{N}.,+\-])([+\-]?\p{N}+(?:[.,]\p{N}+)*)$/u.exec(value)?.[1] === wanted
      : value === wanted,
  );
  return output;
}

const calculatorControl =
  /^(?:num[0-9]Button|(?:clear|clearEntry|backSpace|plus|minus|multiply|divide|equal|decimalSeparator|negate|percent|squareRoot|xpower2|factorial|power)Button)$/iu;
const calculatorStaticLabel =
  /^(?:one|two|three|four|five|six|seven|eight|nine|zero|multiply(?: by)?|divide(?: by)?|plus|minus|equals?|clear(?: entry)?|backspace|standard|scientific|navigation(?: menu)?|menu|окно навигации|навигация|умножить|разделить|равно|очистить)$/iu;
const calculatorNavigation =
  /^(?:HistoryLabel|MemoryLabel|HistoryButton|MemoryButton|TogglePaneButton|NavigationButton)$/iu;
const calculatorModeName =
  /^(?:standard|scientific|programmer|time|обычный|инженерный|программист|время)$/iu;
const idsEqual = (left, right) =>
  ['processId', 'windowId', 'startedAtTicks'].every((key) => left[key] === right[key]);
const sameProcess = (left, right) =>
  ['processId', 'startedAtTicks', 'executable'].every((key) => left[key] === right[key]);
const saveDialog = /^(?:save as|сохранить как|сохранение(?: файла)?)$/iu;
const untitled =
  /^(?:untitled|безымянный|без названия|без имени)(?:\s*[-–—]\s*(?:notepad|блокнот))?$/iu;
const fileNameLabel = /^(?:file name|имя файла):?$/iu;
const saveLabel = /^(?:save|сохранить)$/iu;
const fileMenu = /^(?:file|файл)$/iu;
const saveMenu = /^(?:save(?: as)?|сохранить(?: как)?)(?:\s*…|\.{3})?$/iu;
const saveAsMenu = /^(?:save as|сохранить как)(?:\s*…|\.{3})?$/iu;
const menuItem = (field, label) =>
  field?.type === 'ControlType.MenuItem' && label.test(field.untrustedName);
const calculatorPackage = 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App';
const notepadPackage = 'Microsoft.WindowsNotepad_8wekyb3d8bbwe!App';
const allowedAppNames = {
  calculator:
    /^(?:calculator|windows calculator|calc|калькулятор|calculadora|calculatrice|rechner|taschenrechner|kalkulator)$/iu,
  notepad: /^(?:notepad|windows notepad|блокнот|bloc-notes|editor|bloc de notas|notatnik)$/iu,
  'file explorer':
    /^(?:file explorer|windows explorer|explorer|проводник|explorateur de fichiers)$/iu,
};
const editableField = ({ type, editable }) =>
  editable && /^ControlType\.(?:Edit|Document)$/u.test(type);
const dialogFilename = (field) =>
  field.editable && (field.automationId === '1001' || fileNameLabel.test(field.untrustedName));
const plainTitle = (title) => title.replace(/^\*\s*/u, '');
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

function belongsToApp(state, name) {
  const executable = path.win32.normalize(state.executable ?? '').toLowerCase();
  const windows = path.win32.normalize(process.env.SystemRoot ?? 'C:\\Windows').toLowerCase();
  if (name === 'file explorer') return executable === path.win32.join(windows, 'explorer.exe');
  if (name === 'notepad' && executable === path.win32.join(windows, 'system32', 'notepad.exe'))
    return true;
  const installed = path.win32
    .join(process.env.ProgramFiles ?? 'C:\\Program Files', 'WindowsApps')
    .toLowerCase();
  if (!executable.startsWith(installed + '\\')) return false;
  const packageExecutable = executable.slice(installed.length + 1);
  return name === 'notepad'
    ? /^microsoft\.windowsnotepad_[^\\]+\\notepad(?:\\notepad)?\.exe$/u.test(packageExecutable)
    : /^microsoft\.windowscalculator_[^\\]+\\calculatorapp\.exe$/u.test(packageExecutable);
}

function calculatorFrame(state) {
  const windows = path.win32.normalize(process.env.SystemRoot ?? 'C:\\Windows').toLowerCase();
  return (
    path.win32.normalize(state.executable ?? '').toLowerCase() ===
      path.win32.join(windows, 'system32', 'applicationframehost.exe') &&
    state.untrustedControls.some(({ automationId }) => automationId === 'CalculatorResults')
  );
}

function calculatorClick(field) {
  if (!field) return false;
  const { automationId: id, type } = field;
  if (type === 'ControlType.Button' && calculatorControl.test(id)) return true;
  if (type === 'ControlType.Text' && id === 'CalculatorResults') return true;
  if (
    /^ControlType\.(?:ListItem|RadioButton|MenuItem)$/u.test(type) &&
    calculatorModeName.test(field.untrustedName)
  )
    return true;
  return /^ControlType\.(?:Button|TabItem)$/u.test(type) && calculatorNavigation.test(id);
}

function calculatorInventory(view) {
  const ids = view.untrustedControls
    .map(({ automationId }) => automationId)
    .filter((id) => /^[a-z\d_.-]{1,60}$/iu.test(id));
  return {
    count: view.untrustedControls.length,
    ids: [...new Set(ids)].sort(),
    mathControlCount: ids.filter((id) => calculatorControl.test(id)).length,
    truncated: view.controlsTruncated === true,
  };
}

function safeState(state) {
  return {
    ...state,
    desktopSurfaces: [],
    untrustedControls: state.untrustedControls.filter(
      (field) =>
        !field.surface &&
        (!state.modal ||
          dialogFilename(field) ||
          (field.type === 'ControlType.Button' && saveLabel.test(field.untrustedName))),
    ),
  };
}

async function run(
  scenario,
  { folder, scratch },
  { app, BrowserWindow, globalShortcut, protocol, screen },
) {
  const names = scenario.apps.map(appName);
  const explorer = names[0] === 'file explorer' && EXPLORER_BENCHMARK_CASES.includes(scenario.id);
  assert(
    names.length === 1 && (explorer || ['calculator', 'notepad'].includes(names[0])),
    'This case needs a dedicated real-application runner.',
  );
  const [name] = names;
  assert(
    /^[1-9]\d{0,9}$/u.test(values.pid ?? '') && values.title,
    'Select an exact --pid and --title.',
  );
  assert(
    !values.window || /^[1-9]\d{0,19}$/u.test(values.window),
    'Choose a numeric native --window handle.',
  );
  assert(
    /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,149}$/u.test(values.model ?? ''),
    'Specify the real local --model.',
  );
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
    'Use a private localhost model server with an explicit port.',
  );
  const context = Number(values.context);
  const timeoutMs = Number(values['timeout-ms']);
  assert(Number.isInteger(context) && context >= 4096 && context <= 65536);
  assert(Number.isInteger(timeoutMs) && timeoutMs >= 10000 && timeoutMs <= 240000);

  const profile = path.join(folder, 'electron-profile');
  mkdirSync(profile);
  app.setName('CapriCore Computer Control Benchmark');
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  app.setPath('crashDumps', profile);
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'capri',
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ]);
  app.on('window-all-closed', () => {});
  const controller = new AbortController();
  let deadline = controller.signal;
  const cancel = () => controller.abort(new Error('Benchmark stopped.'));
  process.once('SIGINT', cancel);
  const report = {
    caseId: scenario.id,
    model: values.model,
    app: name,
    scratch,
    observationMode: 'native-accessibility',
    scope: 'production-planner-executor',
    plannerCalls: [],
    decisions: [],
    events: [],
    nativeActions: [],
    additionalGuardMs: 0,
    passed: false,
  };
  const started = performance.now();
  let control,
    overlay,
    target,
    frameVerified = false,
    saveRequested = false,
    saveDialogId = null,
    saveSubmitted = false,
    hasEdited = false;
  const elapsed = () => Math.round(performance.now() - started);
  const nativeEscape = new NativeEscapeStop({ root, durationMs: timeoutMs });
  const outputs = scenario.success.filter(
    ({ type, target: relative }) =>
      type === 'file-contents' && !scenario.preparation.files.some(({ path }) => path === relative),
  );
  const destination =
    name === 'notepad' && outputs.length === 1 ? scratchPath(scratch, outputs[0].target) : null;
  const focusSelected = async (state, options) => {
    const packageId = name === 'calculator' ? calculatorPackage : notepadPackage;
    const usePackage =
      !explorer && (name === 'calculator' || /[\\/]windowsapps[\\/]/iu.test(state.executable));
    const receipt = await callApplicationBridge(
      root,
      {
        action: 'catalog_launch',
        ...(usePackage ? { packageId } : { executable: state.executable }),
        windowId: state.windowId,
      },
      options,
    );
    if (
      !receipt.windowVerified ||
      !receipt.focused ||
      !idsEqual(state, {
        ...receipt,
        processId: String(receipt.processId),
      })
    ) {
      throw new Error('The native application catalog could not verify the selected window.');
    }
    return receipt;
  };
  const selectedState = async (options) => {
    const state = await callApplicationBridge(root, { action: 'computer_state' }, options);
    const workspaceDialog =
      target &&
      name === 'notepad' &&
      destination &&
      saveRequested &&
      state.modal &&
      sameProcess(target, state) &&
      (!saveDialogId || state.windowId === saveDialogId) &&
      saveDialog.test(state.untrustedTitle) &&
      state.untrustedControls.some(dialogFilename);
    const editorTitle =
      name === 'notepad' ? plainTitle(state.untrustedTitle) : state.untrustedTitle;
    const newDocumentTitle =
      name === 'notepad' &&
      hasEdited &&
      !saveSubmitted &&
      [...expectedText].some(
        (text) => editorTitle === normalize(text).split('\n')[0] + ' - Notepad',
      );
    const savedTitle =
      destination &&
      saveSubmitted &&
      existsSync(destination) &&
      [path.basename(destination), path.parse(destination).name].some(
        (filename) =>
          editorTitle === filename ||
          [` - Notepad`, ` — Notepad`, ` - Блокнот`, ` — Блокнот`].some(
            (suffix) => editorTitle === filename + suffix,
          ),
      );
    const mainWindow =
      !state.modal &&
      (!target || idsEqual(target, state)) &&
      (editorTitle === values.title || newDocumentTitle || savedTitle);
    const bindingMatches =
      String(state.processId) === values.pid &&
      (!values.window || state.windowId === values.window || workspaceDialog);
    const packagedCalculator = bindingMatches && name === 'calculator' && calculatorFrame(state);
    if (!target && packagedCalculator && mainWindow) {
      // An existing HWND is mandatory: the native AUMID lookup cannot start an
      // app in this form. It validates the real child process of the selected frame.
      assert(
        values.window,
        'A hosted Calculator requires the explicitly selected --window handle.',
      );
      await focusSelected(state, options);
      frameVerified = true;
    }
    if (
      !bindingMatches ||
      (!belongsToApp(state, name) && !(packagedCalculator && frameVerified)) ||
      (!mainWindow && !workspaceDialog)
    ) {
      report.foregroundCheck = {
        pidMatches: String(state.processId) === values.pid,
        windowMatches: state.windowId === values.window,
        titleMatches: editorTitle === values.title,
        modal: state.modal === true,
        expectedExecutable: belongsToApp(state, name),
        calculatorFrame: name === 'calculator' && calculatorFrame(state),
        calculatorDisplayExposed: state.untrustedControls.some(
          ({ automationId }) => automationId === 'CalculatorResults',
        ),
      };
      if (options.allowFocusWait) return null;
      cancel();
      throw new Error(
        'The selected non-modal application is no longer the verified foreground window.',
      );
    }
    if (workspaceDialog) saveDialogId = state.windowId;
    return safeState(state);
  };
  const expectedText = new Set(
    scenario.success
      .filter(({ type }) => typedProofs.has(type))
      .map(({ expected }) => expected)
      .filter((text) => typeof text === 'string' && text.length > 0 && text.length <= 400),
  );
  const fixtureText = new Set([
    '',
    ...scenario.preparation.files.map(({ text }) => normalize(text)),
  ]);
  const rejectInput = (action, code = 'BENCHMARK_ACTION_OUT_OF_SCOPE') => {
    report.blocked = { action, code };
    cancel();
    throw Object.assign(
      new Error('Benchmark blocked an action outside the selected app and fixture.'),
      { code },
    );
  };
  try {
    await app.whenReady();
    protocol.handle('capri', (request) => resourceResponse(request, overlayResources));
    if (values['wait-for-focus']) {
      const focusDeadline = AbortSignal.any([deadline, AbortSignal.timeout(60000)]);
      const focusStarted = elapsed();
      while (!target) {
        target = await selectedState({ signal: focusDeadline, allowFocusWait: true });
        if (!target) await delay(500, undefined, { signal: focusDeadline });
      }
      report.focusWaitMs = elapsed() - focusStarted;
    } else {
      target = await selectedState({
        signal: AbortSignal.any([deadline, AbortSignal.timeout(12000)]),
      });
    }
    deadline = AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]);
    delete report.foregroundCheck;
    if (name === 'calculator') report.initialCalculatorControls = calculatorInventory(target);
    const explorerScope =
      explorer &&
      createExplorerRenameScope({
        root,
        scratch,
        scenario,
        identity: target,
        signal: deadline,
      });
    const appId = randomUUID();
    const bridge = async (command, options) => {
      if (explorerScope) {
        const action = { action: command.action, atMs: elapsed(), applied: false };
        const isInput = !['computer_state', 'computer_release', 'computer_window_exists'].includes(
          command.action,
        );
        if (isInput) report.nativeActions.push(action);
        const result = await explorerScope.bridge(command, options);
        action.applied = result.ok === true;
        return result;
      }
      if (command.action === 'computer_release')
        return callApplicationBridge(root, command, options);
      const startGuard = elapsed();
      const state = await selectedState(options);
      if (command.action === 'computer_state') return state;
      report.additionalGuardMs += elapsed() - startGuard;
      if (command.action === 'computer_window_exists' && idsEqual(command, state))
        return callApplicationBridge(root, command, options);
      if (!idsEqual(command, state) || command.surface)
        return rejectInput(command.action, 'BENCHMARK_TARGET_OUT_OF_SCOPE');
      const field = state.untrustedControls.find(({ id }) => id === command.controlId);
      const click =
        command.action === 'computer_click' &&
        command.button === 'left' &&
        command.clickCount === 1;
      const type = command.action === 'computer_type' && command.mode === 'replace';
      const keys = command.action === 'computer_keys' && command.holdMs === 0;
      let allowed = false;
      if (name === 'calculator') {
        const focusedButton = state.untrustedControls.find(({ focused }) => focused);
        allowed =
          command.action === 'computer_calculate' ||
          (click && calculatorClick(field)) ||
          (keys &&
            command.keys.length === 1 &&
            /^(?:[0-9]|ENTER|BACKSPACE|DELETE)$/u.test(command.keys[0]) &&
            (!focusedButton ||
              calculatorControl.test(focusedButton.automationId) ||
              focusedButton.automationId === 'CalculatorResults'));
      } else if (state.modal) {
        const outputPath = scratchPath(scratch, outputs[0].target);
        const fileNameFields = state.untrustedControls.filter(dialogFilename);
        const isExactOutputPath = (value) =>
          typeof value === 'string' &&
          path.win32.isAbsolute(value) &&
          path.win32.normalize(value).toLowerCase() === outputPath.toLowerCase();
        const verifiedPath = fileNameFields.some(({ untrustedValue }) =>
          isExactOutputPath(untrustedValue),
        );
        if (!saveSubmitted && !existsSync(outputPath)) {
          allowed =
            (type && field && dialogFilename(field) && isExactOutputPath(command.text)) ||
            (verifiedPath &&
              ((click &&
                field?.type === 'ControlType.Button' &&
                saveLabel.test(field.untrustedName)) ||
                (keys &&
                  command.keys.length === 1 &&
                  command.keys[0] === 'ENTER' &&
                  fileNameFields.some(
                    ({ id, focused }) => focused && id === command.focusedControlId,
                  ))));
        }
        if (!allowed) {
          report.saveDialogBlock = {
            editMode: type,
            filenameTarget: Boolean(field && dialogFilename(field)),
            exactPath: isExactOutputPath(command.text),
            expectedBasename:
              typeof command.text === 'string' &&
              path.win32.basename(command.text) === path.win32.basename(outputPath),
            verifiedPath,
          };
        }
      } else if (type && field && editableField(field) && field.focused && !saveRequested) {
        allowed =
          expectedText.has(command.text) && fixtureText.has(normalize(field.untrustedValue));
      } else if (
        hasEdited &&
        destination &&
        !saveRequested &&
        !existsSync(scratchPath(scratch, outputs[0].target))
      ) {
        const freshDocument =
          untitled.test(values.title) &&
          target.untrustedControls.some((item) => editableField(item) && !item.untrustedValue);
        if (click) {
          allowed =
            menuItem(field, fileMenu) || menuItem(field, freshDocument ? saveMenu : saveAsMenu);
        } else if (keys) {
          const chord = [...command.keys].sort().join('+');
          allowed = chord === 'CTRL+S+SHIFT' || (chord === 'CTRL+S' && freshDocument);
        }
      }
      if (!allowed) {
        if (name === 'calculator' && command.action === 'computer_click') {
          report.calculatorBlockedTarget = {
            available: Boolean(field),
            ...(/^[a-z0-9_.-]{1,60}$/iu.test(field?.automationId ?? '') && {
              id: field.automationId,
            }),
            ...(/^ControlType\.[A-Za-z]+$/u.test(field?.type ?? '') && { type: field.type }),
            ...(calculatorStaticLabel.test(field?.untrustedName ?? '') && {
              label: field.untrustedName,
            }),
          };
        }
        if (name === 'notepad' && click && field) {
          report.notepadBlockedTarget = {
            ...(field.automationId &&
              /^[a-z0-9_.-]{1,60}$/iu.test(field.automationId) && {
                id: field.automationId,
              }),
            ...(/^ControlType\.[A-Za-z]+$/u.test(field.type ?? '') && { type: field.type }),
          };
        }
        return rejectInput(command.action);
      }
      const action = { action: command.action, atMs: elapsed(), applied: false };
      if (field && /^[a-z0-9_.-]{1,60}$/iu.test(field.automationId ?? ''))
        action.control = field.automationId;
      report.nativeActions.push(action);
      const result = await callApplicationBridge(root, command, options).catch((error) => {
        if (/^COMPUTER_[A-Z_]+$/u.test(error.code ?? '')) action.code = error.code;
        if (error.inputPerformed === false) action.inputPerformed = false;
        throw error;
      });
      action.applied = result.ok === true;
      if (name === 'notepad' && result.ok === true) {
        if (state.modal && !type) saveSubmitted = true;
        if (!state.modal && type) hasEdited = true;
        if (!state.modal && (keys || (click && menuItem(field, saveMenu)))) saveRequested = true;
      }
      return result;
    };
    control = new ComputerControl({
      allowed: () => !deadline.aborted,
      canStart: () => !deadline.aborted,
      calculateInWindowAllowed: () => name === 'calculator' && !deadline.aborted,
      bridge,
      visionAvailable: () => false,
      registerEscape: async (interrupt) => {
        const stop = () => {
          cancel();
          interrupt();
        };
        try {
          globalShortcut.register('Escape', stop);
        } catch {}
        return nativeEscape.start({ onEscape: stop, onFailure: stop });
      },
      unregisterEscape: () => {
        nativeEscape.stop();
        if (globalShortcut.isRegistered('Escape')) globalShortcut.unregister('Escape');
      },
      showBorder: async () => {
        overlay = new ControlOverlay({ BrowserWindow, screen, onLost: cancel });
        await overlay.show('CapriCore benchmark · Escape to stop');
      },
      hideBorder: () => {
        overlay?.hide();
        overlay = null;
      },
      timeoutMs,
      maxSteps: 32,
      emit: (event) => {
        if (event.type === 'computer.input') overlay?.pulse(event.action);
      },
    });
    const planner = computerPlanner({
      url: url.href,
      model: values.model,
      params: { num_ctx: context },
      fetchImpl: async (destination, options) => {
        assert.equal(String(destination), new URL('/api/chat', url).href);
        const request = { atMs: elapsed() };
        report.plannerCalls.push(request);
        try {
          const response = await fetch(destination, { ...options, redirect: 'error' });
          request.httpStatus = response.status;
          return response;
        } finally {
          request.durationMs = elapsed() - request.atMs;
        }
      },
    });
    const plan = async (contextState, options) => {
      const step = await planner(contextState, options);
      report.decisions.push({ action: step.action ?? 'review', atMs: elapsed() });
      return step;
    };
    plan.outline = planner.outline;
    const agent = new ComputerAgent({
      control,
      plan,
      applications: {
        operation: (_id, _options, fn) => fn(),
        findApplications: async (query, signal) => {
          if (!allowedAppNames[name].test(String(query ?? '').trim())) return [];
          const startGuard = elapsed();
          const state = await selectedState({ signal });
          report.additionalGuardMs += elapsed() - startGuard;
          if (state.modal) return [];
          const packageId =
            name === 'calculator'
              ? calculatorPackage
              : /[\\/]windowsapps[\\/]/iu.test(state.executable)
                ? notepadPackage
                : undefined;
          return [
            {
              id: appId,
              name: scenario.apps[0],
              executable: state.executable,
              ...(packageId && { packageId }),
              launch: true,
              inspect: false,
              text: false,
            },
          ];
        },
        execute: async (_id, request, _approvals, signal) => {
          const selectedApp =
            request.appId === undefined
              ? allowedAppNames[name].test(String(request.query ?? '').trim())
              : request.appId === appId;
          if (
            request.action !== 'launch' ||
            !selectedApp ||
            (request.windowId !== undefined && request.windowId !== target.windowId) ||
            (request.windowTitle !== undefined && request.windowTitle !== target.untrustedTitle)
          ) {
            return rejectInput(request.action, 'BENCHMARK_APPLICATION_OUT_OF_SCOPE');
          }
          const startGuard = elapsed();
          const state = await selectedState({ signal });
          report.additionalGuardMs += elapsed() - startGuard;
          if (state.modal) return rejectInput(request.action, 'BENCHMARK_TARGET_OUT_OF_SCOPE');
          const receipt = await focusSelected(state, { signal });
          report.nativeActions.push({
            action: 'catalog_focus_selected',
            atMs: elapsed(),
            applied: true,
          });
          return receipt;
        },
      },
      language: () => scenario.language,
      emit: ({ phase, steps }) => {
        report.events.push({ phase, steps, atMs: elapsed() });
        overlay?.phase(phase);
      },
      onPlan: (planView) => overlay?.plan(planView),
      audit: ({ lastOutcome, lastFailure, actions }) => {
        report.agent = {
          lastOutcome,
          lastFailure,
          actions: actions.map(({ action, outcome }) => ({ action, outcome })),
        };
      },
      maxDecisions: 32,
    });
    const goal = scenario.prompt.replaceAll('{scratch}', () => scratch);
    const { ok, status, steps, verified } = await agent.run(goal, { signal: deadline });
    report.agentResult = { ok, status, steps, verified: verified === true };
    const startEvidence = elapsed();
    const view = deadline.aborted
      ? null
      : await selectedState({ signal: AbortSignal.timeout(12000) });
    report.checks = explorerScope
      ? explorerScope.verify()
      : scenario.success.map((proof) => verifyProof(proof, scratch, view, name));
    report.evidenceVerificationMs = elapsed() - startEvidence;
    report.passed = ok === true && verified === true && report.checks.every(({ passed }) => passed);
  } catch (error) {
    report.error = { name: error.name, code: error.code, message: error.message };
    report.checks ??= scenario.success.map((proof) => verifyProof(proof, scratch, null, name));
  } finally {
    await control?.stop();
    process.off('SIGINT', cancel);
    report.durationMs = elapsed();
    report.outcome = report.passed
      ? 'passed'
      : report.blocked
        ? 'blocked'
        : report.checks?.some(({ unavailable }) => unavailable)
          ? 'unscored'
          : 'failed';
    writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2), {
      flag: 'wx',
    });
    app.exit(report.passed ? 0 : 1);
  }
}

if (values.help) console.log(usage);
else {
  assert.equal(
    [values.prepare, values.run, values['verify-only']].filter(Boolean).length,
    1,
    usage,
  );
  const scenario = caseFromCatalog();
  if (values.prepare) console.log(JSON.stringify(prepare(scenario)));
  else {
    const prepared = loadPrepared(scenario);
    if (values['verify-only']) {
      const checks = scenario.success.map((proof) => verifyProof(proof, prepared.scratch));
      console.log(JSON.stringify({ caseId: scenario.id, checks }));
      process.exitCode = checks.every(({ passed }) => passed) ? 0 : 1;
    } else {
      assert.equal(process.platform, 'win32', 'Live Windows benchmark requires Windows.');
      if (process.versions.electron) {
        const electron = await import('electron');
        // Electron emits "ready" after the entry module resolves.
        void run(scenario, prepared, electron).catch((error) => {
          try {
            writeFileSync(
              path.join(prepared.folder, 'startup-error.txt'),
              String(error.stack ?? error),
              { flag: 'wx' },
            );
          } finally {
            electron.app.exit(1);
          }
        });
      } else {
        const env = {
          ...process.env,
          CAPRI_BENCHMARK_ARGUMENTS: JSON.stringify(process.argv.slice(2)),
        };
        delete env.ELECTRON_RUN_AS_NODE;
        const bootstrap = scratchPath(prepared.folder, 'electron-run.mjs');
        const diagnostic = scratchPath(prepared.folder, 'startup-error.txt');
        writeFileSync(
          bootstrap,
          `
import { writeFileSync } from 'node:fs';
import { app } from 'electron';
try {
  await import(${JSON.stringify(import.meta.url)});
} catch (error) {
  writeFileSync(${JSON.stringify(diagnostic)}, String(error.stack ?? error));
  app.exit(1);
}
`,
          { flag: 'wx' },
        );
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
        const report = scratchPath(prepared.folder, 'report.json');
        if (existsSync(report)) console.log(readFileSync(report, 'utf8'));
        else if (existsSync(diagnostic)) console.error(readFileSync(diagnostic, 'utf8'));
        else console.error('Electron stopped before recording a benchmark result.');
      }
    }
  }
}

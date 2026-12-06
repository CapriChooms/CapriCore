import { personaPrompt } from '../../packages/runtime/src/context.mjs';
/** Isolated real Qwen and Windows Calculator; no owner conversation or preexisting window. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { localTestInference } from './local-test-inference.mjs';
import { startIsolatedTestGateway } from './isolated-test-gateway.mjs';
import { DatabaseSync } from 'node:sqlite';
import { root, runtime, stopManaged, runCli } from '../../packages/runtime/src/index.mjs';
import { ChatService } from '../../apps/desktop/chat-service.mjs';
import { callApplicationBridge } from '../../integrations/desktop-actions/service.mjs';
import { loadAvatarCatalog, ACTIVE_AVATAR_CATALOG } from '../../apps/desktop/avatar-catalog.mjs';
const parent = path.join(root, '.runtime/application-model-verification');
mkdirSync(parent, { recursive: true });
const folder = mkdtempSync(path.join(parent, 'run-'));
const rt = runtime({
  stateDir: path.join(folder, 'openclaw'),
  workspace: path.join(folder, 'workspace'),
  gatewayPort: 18796,
  logPrefix: 'applications-verification-' + randomUUID().slice(0, 8),
});
rt.ollamaUrl = localTestInference(rt.ollamaUrl);
const state = path.join(folder, 'app-state');
mkdirSync(state);
writeFileSync(
  path.join(state, 'applications.json'),
  JSON.stringify({ schemaVersion: 1, settings: { notepad: false, calculator: true } }),
);
const catalog = loadAvatarCatalog(path.join(root, ACTIVE_AVATAR_CATALOG)),
  messages = new Map(),
  key = 'agent:capri:apps-test-' + randomUUID();
const chat = new ChatService({
  gatewayUrl: rt.gatewayUrl,
  agentId: 'capri',
  sessionKey: key,
  token: () => readFileSync(rt.tokenPath, 'utf8').trim(),
  persona: () =>
    personaPrompt(rt) +
    '\nIsolated application integration verification. Only use application_control. Do not write memories.',
  avatarSprites: catalog.publicSprites(),
  defaultAvatarId: catalog.defaultId,
  store: {
    snapshot: () => [...messages.values()],
    put: (value) => messages.set(value.id, structuredClone(value)),
  },
});
const report = { passed: false, folder, turns: [], toolCalls: [] };
let sentAt;
function nativeResults() {
  const database = new DatabaseSync(path.join(state, 'operations.sqlite'), { readOnly: true });
  try {
    return database
      .prepare("SELECT result FROM operations WHERE state='complete'")
      .all()
      .map((row) => JSON.parse(row.result));
  } finally {
    database.close();
  }
}

function expectedDisplayedCalculation(result) {
  return (
    result.ok === true &&
    result.app === 'calculator' &&
    Number(result.result) === 70 &&
    result.display?.ok === true &&
    /(?<![\d.,])17[.,]5\s*[×*]\s*4\s*=\s*$/u.test(result.display.untrustedExpressionLabel ?? '') &&
    /(?<![\d.,])70(?:[.,]0+)?\s*$/u.test(result.display.untrustedResultLabel ?? '')
  );
}
const calculatorProcessFilter = String.raw`
$calculatorPackage = [Environment]::GetFolderPath('ProgramFiles') + '\WindowsApps\Microsoft.WindowsCalculator_'
function Test-FixtureCalculator($candidate) {
  try {
    $candidate.ProcessName -eq 'CalculatorApp' -and
      $candidate.MainWindowHandle -ne [IntPtr]::Zero -and
      $candidate.StartTime.ToUniversalTime().Ticks -ge [long]$env:CAPRI_CALCULATOR_TEST_TICKS -and
      $candidate.Path.StartsWith($calculatorPackage, [StringComparison]::OrdinalIgnoreCase)
  } catch { $false }
}
`;

async function closeFixtureCalculator(results) {
  const display = results.find(
    (result) => result.ok && result.app === 'calculator' && result.display?.ok,
  )?.display;
  const launch = results.find(
    (result) => result.ok && result.app === 'calculator' && result.processId,
  );
  if (!display && !launch) return 'unverified';
  const env = {
    ...process.env,
    CAPRI_CALCULATOR_TEST_TICKS: (621355968000000000n + BigInt(sentAt) * 10000n).toString(),
  };
  const powershell = (command, extraEnv) =>
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', calculatorProcessFilter + command],
      { env: { ...env, ...extraEnv }, encoding: 'utf8', windowsHide: true, timeout: 5000 },
    ).trim();
  const candidate = powershell(String.raw`
$windows = @(Get-Process -Name CalculatorApp -ErrorAction SilentlyContinue | Where-Object { Test-FixtureCalculator $_ })
if ($windows.Count -eq 1) {
  $window = $windows[0]
  @{ pid = "$($window.Id)"; ticks = "$($window.StartTime.ToUniversalTime().Ticks)"; handle = "$($window.MainWindowHandle.ToInt64())" } | ConvertTo-Json -Compress
}
`);
  if (!candidate) return 'unverified';
  const { pid, ticks, handle } = JSON.parse(candidate);
  if (
    ![pid, ticks, handle].every((value) => typeof value === 'string' && /^\d{1,20}$/u.test(value))
  )
    return 'unverified';
  if (launch && (String(launch.processId) !== pid || launch.startedAtTicks !== ticks))
    return 'unverified';
  if (display) {
    const live = await callApplicationBridge(root, { action: 'controls', app: 'calculator' });
    const matches = (id, name) =>
      typeof name === 'string' &&
      live.untrustedControls?.some((control) => control.id === id && control.name === name);
    if (
      !matches('CalculatorExpression', display.untrustedExpressionLabel) ||
      !matches('CalculatorResults', display.untrustedResultLabel)
    )
      return 'unverified';
  }
  const requestedClose = powershell(
    String.raw`
$window = Get-Process -Id ([int]$env:CAPRI_CALCULATOR_TEST_PID) -ErrorAction SilentlyContinue
if ((Test-FixtureCalculator $window) -and
    $window.StartTime.ToUniversalTime().Ticks -eq [long]$env:CAPRI_CALCULATOR_TEST_START -and
    $window.MainWindowHandle.ToInt64() -eq [long]$env:CAPRI_CALCULATOR_TEST_HANDLE -and
    $window.CloseMainWindow()) {
  if ($window.WaitForExit(2000)) { 'closed' }
  else {
    $window.Refresh()
    if ($window.MainWindowHandle.ToInt64() -ne [long]$env:CAPRI_CALCULATOR_TEST_HANDLE) { 'closed' }
  }
}
`,
    {
      CAPRI_CALCULATOR_TEST_PID: pid,
      CAPRI_CALCULATOR_TEST_START: ticks,
      CAPRI_CALCULATOR_TEST_HANDLE: handle,
    },
  );
  if (requestedClose !== 'closed') return 'unverified';
  const verified = await callApplicationBridge(root, {
    action: 'computer_window_exists',
    windowId: handle,
    processId: pid,
    startedAtTicks: ticks,
  });
  return verified.ok && verified.exists === false ? 'closed' : 'unverified';
}

try {
  if ((await callApplicationBridge(root, { action: 'status', app: 'calculator' })).running)
    throw new Error('A user Calculator window is already open; leave it untouched.');
  await startIsolatedTestGateway(rt, {
    tool: 'application_control',
    pluginStates: { 'capri-applications': state },
  });
  if ((await callApplicationBridge(root, { action: 'status', app: 'calculator' })).running)
    throw new Error('Calculator opened while the fixture was preparing; leave it untouched.');
  sentAt = Date.now();
  const started = performance.now();
  await chat.send(
    {
      id: randomUUID(),
      text: 'Open Calculator and use it to work out seventeen point five times four. Tell me the result.',
    },
    (e) => {
      if (e.type === 'turn.completed')
        report.turns.push({
          answer: e.assistant.text,
          elapsedMs: Math.round(performance.now() - started),
        });
    },
  );
  const history = JSON.parse(
    (
      await runCli(
        [
          'gateway',
          'call',
          'chat.history',
          '--params',
          JSON.stringify({ sessionKey: key, limit: 200 }),
          '--json',
          '--timeout',
          '60000',
        ],
        rt,
      )
    ).stdout,
  );
  for (const message of history.messages ?? []) {
    for (const part of Array.isArray(message.content) ? message.content : []) {
      if (['toolCall', 'tool_use'].includes(part.type)) {
        let args = part.arguments ?? part.input;
        if (typeof args === 'string') args = JSON.parse(args);
        report.toolCalls.push({ name: part.name, action: args?.action });
      }
    }
  }
  const actual = nativeResults().find(expectedDisplayedCalculation);
  assert.ok(
    actual,
    'The fixture must verify the requested expression and numeric result in the Calculator display.',
  );
  report.displayedResult = actual.display.untrustedResultLabel;
  assert.equal(report.turns.length, 1);
  assert.match(report.turns[0].answer, /(?:^|\D)70(?:\D|$)|\bseventy\b/i);
  assert.match(report.displayedResult ?? '', /(?:^|\D)70(?:\D|$)/);
  assert.ok(
    report.toolCalls.some((c) => c.name === 'application_control' && c.action === 'calculate'),
  );
  assert.ok(report.toolCalls.every((c) => c.name === 'application_control'));
  report.passed = true;
} finally {
  if (sentAt)
    try {
      report.calculatorCleanup = await closeFixtureCalculator(nativeResults());
    } catch {
      report.calculatorCleanup = 'unverified';
    }
  try {
    await stopManaged(rt.logPrefix);
  } finally {
    writeFileSync(
      path.join(root, 'logs/application-model-verification.json'),
      JSON.stringify(report, null, 2),
    );
  }
}
console.log(JSON.stringify(report));

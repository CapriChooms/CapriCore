// SPDX-License-Identifier: GPL-3.0-only
import { isBrowser } from './commands.mjs';
import { exactApplications } from '../application-target.mjs';
import { lifecycleBody, namedDestination } from './desktop.mjs';
import { identity, receipt, sameWindow, realtimeError } from './instant.mjs';
import { selectedTab, tabTitle } from './surfaces.mjs';
import { tabTarget } from './navigation.mjs';

// An explicit tab title can identify a browser even when there is no
// readable foreground tree. Never transfer relative or chained actions.
export async function recoverTabView(s, control, command, signal) {
  const steps = command.steps ?? [command];
  const [step] = steps;
  if (
    steps.length !== 1 ||
    command.query ||
    command.follow ||
    command.sourcePage ||
    !['tab', 'nextTab', 'previousTab', 'select'].includes(step.kind) ||
    s.scope.bound ||
    !s.voiceAuthority?.() ||
    !s.turn?.checkForeground ||
    !s.observation?.pin
  )
    return;
  const options = { signal, stillAllowed: s.voiceAuthority };
  const list = await control.bridge(
    { action: 'computer_realtime_list', scope: 'lifecycle' },
    options,
  );
  signal.throwIfAborted();
  if (!list?.ok || !Array.isArray(list.windows)) return;
  const browsers = list.windows.filter((w) => isBrowser(w.executable));
  const currentBrowsers = browsers.filter((w) => w.foreground && w.foregroundId === w.windowId);
  if (currentBrowsers.length === 1) {
    // A fast browser read may expire during redraw. Only retry observation,
    // on the same foreground epoch and with the process identity pinned.
    const [active] = currentBrowsers;
    if (!sameWindow(active, active)) return;
    await s.turn.checkForeground();
    const full = await s.instant.view(active, signal, 'snapshot');
    await s.turn.checkForeground();
    signal.throwIfAborted();
    if (
      !sameWindow(active, full) ||
      !full.foreground ||
      full.modal ||
      full.sensitive ||
      full.loading ||
      full.tabStripIncomplete ||
      !s.voiceAuthority()
    )
      return;
    s.ticket?.stage('tabReadRecovered');
    return full;
  }
  if (list.truncated || browsers.length !== 1 || step.kind !== 'tab' || !step.name || step.offset)
    return;
  const browser = browsers[0];
  if (
    !sameWindow(browser, browser) ||
    !browser.foregroundId ||
    !/^[a-f0-9]{64}$/u.test(browser.stamp)
  )
    return;
  const match = (view) => {
    if (
      !sameWindow(browser, view) ||
      view.modal ||
      view.sensitive ||
      view.loading ||
      view.tabStripIncomplete ||
      !isBrowser(view.executable)
    )
      return;
    const row = tabTarget(view, step);
    if (row?.browserTab && !row.truncated) return row.id;
  };
  const preview = await s.instant.view(browser, signal);
  const id = match(preview);
  if (!id) return;
  await s.turn.checkForeground();
  signal.throwIfAborted();
  if (preview.foreground) return;
  const session = control.requireSession();
  await s.capability.waitForSpeech(signal);
  await s.turn.checkForeground();
  signal.throwIfAborted();
  if (!s.voiceAuthority() || session.steps + 2 > session.maxSteps) return;
  session.steps++;
  const result = await control.bridge(
    {
      action: 'computer_realtime_window',
      operation: 'focusBrowser',
      ...identity(browser),
      foregroundId: browser.foregroundId,
      realtimeStamp: browser.stamp,
    },
    options,
  );
  signal.throwIfAborted();
  if (!result?.ok || !result.verified) throw realtimeError('COMPUTER_FOREGROUND_CHANGED');
  // Rebind only after our own verified focus operation. Do not select
  // anything if a page changed or a second matching tab has appeared.
  const check = await s.observation.pin(signal);
  const current = await s.instant.view(browser, signal);
  await check();
  signal.throwIfAborted();
  if (!s.voiceAuthority() || !current.foreground || match(current) !== id)
    throw realtimeError('COMPUTER_FOREGROUND_CHANGED');
  s.turn.checkForeground = check;
  s.ticket?.stage('browserRecovered');
  return current;
}

// A small model can confuse "close" with "previous" or "stop listening".
// A lifecycle request has a different postcondition from navigation.
const operations = new Map([
  ['close', /^(?:close|закрой|закрыть|ferme|cierra|fechar|feche|schließe|chiudi)\s+/iu],
  ['minimize', /^(?:minimi[sz]e|roll up|сверни|свернуть|minimiza|réduis|minimiere)\s+/iu],
  ['maximize', /^(?:maximi[sz]e|разверни|развернуть|maximiza|agrandis|maximiere)\s+/iu],
  ['restore', /^(?:restore|восстанови|restaura|rétablis)\s+/iu],
]);
const tab = /(?:^|\s)(?:tab|вкладку|pestaña|onglet|aba|scheda)(?=\s|$)/iu;
const windowName =
  /(?:^|\s)(?:window|app|application|окно|приложение|ventana|janela|fenêtre|fenster)(?=\s|$)/iu;
const key = (name) => name.normalize('NFKC').toLowerCase().replace(/\s+/gu, '');

export function windowRequest(text) {
  text = lifecycleBody(text);
  for (const [operation, verb] of operations) {
    if (!verb.test(text)) continue;
    const target = text
      .replace(verb, '')
      .replace(
        /^(?:(?:the|this|current|active|my|эту|это|текущее|текущую|активное|активную|el|la|le|a|o|das|den) )+/iu,
        '',
      );
    const isTab = tab.test(target);
    if (isTab && operation !== 'close') return;
    if (/(?:^|\s)(?:and|then|except|all|и|кроме|все|затем|потом)(?:\s|$)/iu.test(target)) return;
    const name = target.replace(isTab ? tab : windowName, ' ').trim();
    if (!isTab && /^(?:it|that|его|её|ее|это|lo|la|le|es)$/iu.test(name))
      return { operation, previous: true };
    if (name && !/^[\p{L}\d +#.-]{1,80}$/u.test(name)) return;
    if (!name && !isTab && !windowName.test(target)) return;
    // A named panel belongs to the current app. Never close its host or
    // another process of the same name when the owner dismisses a panel.
    const panel =
      operation === 'close' &&
      !isTab &&
      !windowName.test(target) &&
      /^(?:settings|preferences|options|menu|sidebar|dialog|panel|настройки|параметры|меню|боковую панель|диалог|панель|paramètres|ajustes|configuración|einstellungen|configurações|impostazioni)$/iu.test(
        name,
      );
    return { operation: isTab ? 'closeTab' : operation, name, ...(panel && { panel }) };
  }
}

export function windowTarget(request, view) {
  if (!view || view.sensitive || view.modal || view.loading) return;
  const isTab = request.operation === 'closeTab';
  const pinned = !isTab && (request.name || request.previous) && view.foregroundId;
  if (!view.foreground && !pinned) return;
  const current = isTab && selectedTab(view);
  if (
    isTab &&
    (!isBrowser(view.executable) || !current?.browserTab || (request.name && current.truncated))
  )
    return;
  if (
    request.name &&
    (isTab
      ? !tabTitle(current)
          .split(/\s+[-–—|]\s+/u)
          .some((n) => key(n) === key(request.name))
      : !matchesApp(view, request.name))
  )
    return;
  return {
    action: 'computer_realtime_window',
    ...identity(view),
    realtimeStamp: view.stamp,
    operation: request.operation,
    ...(isTab && { controlId: current.id }),
    ...(pinned && { foregroundId: view.foregroundId }),
  };
}

// Never identify an application by a page or document title.
function matchesApp(view, name) {
  const app = { name: view.appName, executable: view.executable };
  const aliases = namedDestination(name)?.queries ?? [name];
  return aliases.some((alias) => exactApplications([app], alias).length === 1);
}

async function targetView(s, control, request, signal, now) {
  if (request.operation === 'closeTab') return s.instant.view(null, signal, 'instant');
  // Current-window actions only need the lifecycle inventory. A content
  // reader can be intentionally unavailable even for a controllable window.
  const current = !request.name && !request.previous;
  if (request.previous && !(s.lastLaunch?.until > now)) {
    s.ticket?.stage('noRecentWindow');
    return;
  }
  const list = await control.bridge(
    { action: 'computer_realtime_list', scope: 'lifecycle' },
    { signal, stillAllowed: s.voiceAuthority },
  );
  signal.throwIfAborted();
  if (!list?.ok || !Array.isArray(list.windows) || (!current && list.truncated)) {
    s.ticket?.stage('windowListIncomplete');
    return;
  }
  const valid = list.windows.filter(
    (view) => sameWindow(view, view) && /^[a-f0-9]{64}$/u.test(view.stamp),
  );
  if (current) {
    const active = valid.filter((view) => view.foreground && view.foregroundId === view.windowId);
    if (active.length === 1) return active[0];
    s.ticket?.stage('windowNotVerified');
    return;
  }
  const matches = valid.filter((view) =>
    request.previous ? sameWindow(view, s.lastLaunch) : matchesApp(view, request.name),
  );
  // A pronoun is not authority to close or hide a background app.
  if (request.previous && ['close', 'minimize'].includes(request.operation)) {
    const active = matches.find((view) => view.foreground && view.foregroundId === view.windowId);
    if (!active) s.ticket?.stage('noRecentWindow');
    return active;
  }
  const selected =
    matches.length === 1
      ? matches[0]
      : matches.find((view) => view.foreground && view.foregroundId === view.windowId);
  if (!matches.length) {
    s.ticket?.stage('noMatchingWindow');
    return null;
  }
  if (!selected) s.ticket?.stage('multipleWindows');
  else s.ticket?.stage(selected.foreground ? 'activeWindow' : 'backgroundWindow');
  return selected;
}

export async function manageWindow(s, control, request, signal, language, now) {
  const view = await targetView(s, control, request, signal, now);
  // Only a complete inventory can establish that no application matched.
  // Never fuzzy-match lifecycle actions or use an untrusted window title.
  if (view === null && request.name && request.operation !== 'closeTab') {
    const result = receipt('changed', language);
    result.summary = /^ru(?:-|$)/iu.test(language)
      ? 'Я услышала «' +
        request.name +
        '». Такого окна не нашла. ' +
        (request.operation === 'close'
          ? 'Если оно активно, скажите «Закрой это окно».'
          : 'Повторите название приложения.')
      : 'I heard “' +
        request.name +
        '”. No window matched. ' +
        (request.operation === 'close'
          ? 'If it’s in front, say “Close this window”.'
          : 'Please repeat the app name.');
    return result;
  }
  const command = windowTarget(request, view);
  if (!command) {
    if (view)
      s.ticket?.stage(request.operation === 'closeTab' ? 'tabNotVerified' : 'windowNotVerified');
    return receipt('changed', language);
  }
  await s.capability.waitForSpeech(signal);
  // Focus can leave and return while a newer utterance is being checked.
  await s.turn?.checkForeground?.();
  signal.throwIfAborted();
  const session = control.requireSession();
  const valid = s.voiceAuthority;
  if (!valid?.() || session.steps >= session.maxSteps) return receipt('changed', language);
  session.steps++;
  const result = await control.bridge(command, { signal, stillAllowed: valid });
  signal.throwIfAborted();
  if (!result.ok || !result.verified)
    s.ticket?.stage(request.operation === 'close' ? 'closePending' : 'windowNotVerified');
  return result.ok && result.verified
    ? receipt('success', language, 1, true)
    : receipt('uncertain', language, 1);
}

// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { browserKeys, instantCommand, isBrowser } from './commands.mjs';
import {
  tabs,
  nativeTabs,
  selectableBrowserTabs,
  selectedTab as tab,
  soleTabTitle,
  visibleScroll,
  underPointer,
  scrollSurface,
  documentChange,
  pageId,
  identity,
  sameWindow,
} from './surfaces.mjs';
import { exactTarget, operationFor, verifiedPattern } from './targets.mjs';
import { maxNavigationSteps, tabTarget } from './navigation.mjs';
import { checkCondition } from './conditions.mjs';
import { fillSearch } from './document-search.mjs';
import { scrollMotion } from './frames.mjs';
import { awaitRead } from './model-response.mjs';

export { identity, sameWindow };
export const realtimeError = (code) => Object.assign(new Error(code), { code });
const phrases = {
  channelMissing: [
    'I couldn’t identify a unique Discord destination. Show the sidebar and try the full channel or server name.',
    'Не удалось однозначно определить цель в Discord. Покажи боковую панель и назови канал или сервер полностью.',
  ],
  pressed: ['Button clicked.', 'Кнопка нажата.'],
  fieldClicked: ['Clicked the field.', 'Нажала на поле ввода.'],
  written: ['Text entered without submitting.', 'Текст введён без отправки.'],
  missingField: [
    'I couldn’t verify one empty editable field. Click the intended field and try again.',
    'Не удалось определить нужное пустое поле. Поставь в него курсор и повтори команду.',
  ],
  missingButton: [
    'I couldn’t verify a single matching button in this window.',
    'Не удалось однозначно определить кнопку в этом окне.',
  ],
  visionFailed: [
    'The model could not analyze the screenshot. No input was sent.',
    'Модель не смогла обработать снимок экрана. Команда не выполнена.',
  ],
  tab: ['The requested tab is selected.', 'Открыта нужная вкладка.'],
  tabScope: [
    'I need a complete set of up to 12 visible tabs in the same window and enough actions left to check them.',
    'Для сравнения нужно видеть до 12 вкладок одного окна и иметь запас действий на их проверку.',
  ],
  tabMissing: [
    'I couldn’t identify a single tab. Tell me its number or a more specific name.',
    'Не удалось однозначно определить вкладку. Уточни её номер или название.',
  ],
  navigation: ['All steps verified.', 'Все шаги выполнены и проверены.'],
  scroll: ['Scrolled.', 'Страница прокручена.'],
  undoText: ['Undid the last edit.', 'Последняя правка отменена.'],
  editFocus: [
    'Place the cursor in an editable text field first.',
    'Сначала поставь курсор в поле для ввода текста.',
  ],
  nextTab: ['Switched to the next tab.', 'Открыта следующая вкладка.'],
  previousTab: ['Switched to the previous tab.', 'Открыта предыдущая вкладка.'],
  newTab: ['Opened a new tab.', 'Открыта новая вкладка.'],
  find: ['Find is open.', 'Поиск открыт.'],
  back: ['Went back.', 'Открыта предыдущая страница.'],
  forward: ['Went forward.', 'Открыта следующая страница.'],
  reload: ['The page is loading again.', 'Страница перезагружается.'],
  navigated: ['The tab opened a different page.', 'Во вкладке открылась другая страница.'],
  unverifiedLink: [
    'I couldn’t verify the link destination. Open it yourself or use a link that shows its full HTTPS address.',
    'Не могу проверить адрес ссылки. Открой её вручную или выбери ссылку, в которой виден полный адрес HTTPS.',
  ],
  pointer: [
    'Point at the part of the window to scroll, then ask again.',
    'Наведи курсор на область прокрутки и повтори просьбу.',
  ],
  focus: [
    'Bring the selected window to the front first.',
    'Сначала выведи выбранное окно на передний план.',
  ],
  browser: ['Select a browser window for this command.', 'Для этой команды выбери окно браузера.'],
  changed: [
    'The target changed. No new input was sent.',
    'Окно или элемент изменился. Новых действий не было.',
  ],
  uncertain: [
    'I sent the command once but could not verify the result.',
    'Команда отправлена один раз. Подтвердить результат не удалось.',
  ],
  previous: [
    'Tell me which way to scroll in this window.',
    'Уточни, в какую сторону прокрутить это окно.',
  ],
  edge: ['This area is already at the edge.', 'Дальше прокручивать некуда.'],
  interrupted: [
    'The focus or pointer changed. Check the result.',
    'Изменился фокус окна или положение мыши. Проверь результат.',
  ],
  unsupported: [
    'I cannot perform this action in that window.',
    'В выбранном окне это действие недоступно.',
  ],
  busy: [
    'Release the mouse and modifier keys first.',
    'Сначала отпусти кнопки мыши и клавиши-модификаторы.',
  ],
  success: ['Done.', 'Готово.'],
  searched: ['Entered the text in Find on this page.', 'Ввела текст в поиск по этой странице.'],
  searchUnavailable: [
    'I could not identify the browser’s Find field. No text was entered.',
    'Не удалось определить поле поиска по странице. Текст не вводила.',
  ],
  conditionFalse: [
    'The condition is false. I skipped the remaining steps.',
    'Условие не выполнено. Пропустила остальные шаги.',
  ],
  conditionUnknown: [
    'I could not verify the condition on screen. I stopped before the next action.',
    'Не смогла проверить условие на экране. Остановилась перед следующим действием.',
  ],
};
export function receipt(code, language, steps = 0, ok = false) {
  const summary = (phrases[code] ?? phrases.unsupported)[/^ru(?:-|$)/iu.test(language) ? 1 : 0];
  return {
    ok,
    verified: ok,
    status: ok ? 'completed' : steps ? 'incomplete' : 'needs_user',
    summary,
    steps,
    reason: code,
  };
}
export function inputFailure(error, language, sent = false) {
  const code = {
    COMPUTER_TARGET_COVERED: 'pointer',
    COMPUTER_FOREGROUND_CHANGED: 'focus',
    COMPUTER_INPUT_BUSY: 'busy',
    COMPUTER_SCROLL_EDGE: 'edge',
    COMPUTER_TARGET_STALE: 'changed',
    COMPUTER_OBSERVATION_CHANGED: 'changed',
    COMPUTER_FIELD_STALE: 'editFocus',
    COMPUTER_FIELD_NOT_FOUND: 'editFocus',
    COMPUTER_FIELD_NOT_EMPTY: 'editFocus',
    COMPUTER_FIELD_AMBIGUOUS: 'editFocus',
    COMPUTER_FIELD_FOCUS_CHANGED: 'editFocus',
  }[error?.code];
  const uncertain = sent && error?.inputPerformed !== false;
  return receipt(uncertain ? 'uncertain' : (code ?? 'unsupported'), language, Number(uncertain));
}
export function makeView(data, binding, now = Date.now()) {
  if (
    !data?.ok ||
    !sameWindow(data, binding ?? data) ||
    !Array.isArray(data.controls) ||
    data.controls.some((c) => !c || typeof c.id !== 'string' || !c.id.trim()) ||
    new Set(data.controls.map((c) => c.id)).size !== data.controls.length ||
    !/^[a-f0-9]{64}$/u.test(data.stamp) ||
    data.controls.length > 100
  )
    throw realtimeError('COMPUTER_TARGET_STALE');
  return { ...data, observationId: randomUUID(), at: now };
}
export { visibleScroll, underPointer } from './surfaces.mjs';
const tabStep = (kind) => ['tab', 'nextTab', 'previousTab'].includes(kind);
const usesTabs = ({ kind }) => tabStep(kind) || kind === 'newTab';
export const requiresTabStrip = (command) =>
  command.kind === 'survey' || (command.steps ?? [command]).some(usesTabs);

// Only a cut-off native walk needs a second observation. This is the same
// rule before selecting a tab, after input, and when saving a return point.
export async function completeTabView(view, { signal, snapshot, capability }) {
  if (!view.tabStripIncomplete) return view;
  const stale = () => realtimeError('COMPUTER_TARGET_STALE');
  if (!snapshot || !view.foreground || view.sensitive || !capability?.valid()) throw stale();
  const fresh = await awaitRead(signal, () => snapshot(view));
  if (
    !sameWindow(view, fresh) ||
    !fresh.foreground ||
    fresh.sensitive ||
    fresh.stamp !== view.stamp ||
    (view.documentKey && view.documentKey !== fresh.documentKey) ||
    (view.documentId && view.documentId !== fresh.documentId) ||
    !tab(fresh) ||
    !capability.valid() ||
    !capability.matches(fresh)
  )
    throw stale();
  const strip = tabs(fresh);
  const observed = view.controls.filter(
    (row) => row.browserTab || (row.role === 'TabItem' && row.tabGroup && !row.webContent),
  );
  if (
    observed.some(
      (row, i) =>
        row.id !== strip[i]?.id ||
        row.tabGroup !== strip[i].tabGroup ||
        (typeof row.selected === 'boolean' && row.selected !== strip[i].selected),
    )
  )
    throw stale();
  return fresh;
}
export function canNavigateWindow(view, command) {
  if (isBrowser(view.executable)) return true;
  const needsBrowser = (command.steps ?? [command]).filter(
    ({ kind }) => kind === 'tab' || Object.hasOwn(browserKeys, kind),
  );
  return (
    !needsBrowser.length ||
    (needsBrowser.every((step) => tabStep(step.kind)) && nativeTabs(view).length > 0)
  );
}
function editableVersion(view) {
  const field = view.controls.find(
    (c) => c.id === view.focusId && c.role === 'Edit' && c.actions?.includes('set'),
  );
  return /^[a-f0-9]{64}$/u.test(field?.version) ? field.version : null;
}
export function verifiedShortcut(before, after, command) {
  if (!sameWindow(before, after) || !after.foreground || after.sensitive) return false;
  if (usesTabs(command) && (before.tabStripIncomplete || after.tabStripIncomplete)) return false;
  const changedTitle = !!after.untrustedTitle && before.untrustedTitle !== after.untrustedTitle;
  const previous = tab(before),
    current = tab(after);
  switch (command.kind) {
    case 'undoText':
      return (
        before.focusId === after.focusId &&
        pageId(before) === pageId(after) &&
        !!editableVersion(before) &&
        !!editableVersion(after) &&
        editableVersion(before) !== editableVersion(after)
      );
    case 'scroll':
      return visibleScroll(before).some((row) => {
        const next = after.controls.find((other) => other.id === row.id);
        return (
          next?.scroll >= 0 &&
          underPointer(row, before) &&
          (row.scroll - next.scroll) * command.amount > 0
        );
      });
    case 'nextTab':
    case 'previousTab': {
      const items = tabs(before);
      // Chromium sometimes exposes only the Find popup to UIA. The selected
      // tab is then absent on both sides, even though its title changed.
      const direction = command.kind === 'nextTab' ? 1 : -1;
      const next = items[(items.indexOf(previous) + direction + items.length) % items.length];
      if (changedTitle && (!items.length || !tabs(after).length)) {
        if (!items.length && !tabs(after).length)
          return !!before.findFocused && !!after.findFocused;
        if (!tabs(after).length)
          return !!previous && !!after.findFocused && soleTabTitle(after, items, next);
        const available = tabs(after);
        const from =
          available[(available.indexOf(current) - direction + available.length) % available.length];
        return !!current && !!before.findFocused && soleTabTitle(before, available, from);
      }
      return !!previous && !!current && current.id !== previous.id && next?.id === current.id;
    }
    case 'newTab':
      return (
        !!current &&
        !tabs(before).some((item) => item.id === current.id) &&
        tabs(after).length > tabs(before).length
      );
    case 'find':
      return after.findFocused === true;
    case 'back':
    case 'forward':
      return documentChange(before, after) === 'navigated';
    // A key receipt alone cannot establish that the site reloaded.
    case 'reload':
      return documentChange(before, after) === 'reload';
    default:
      return false;
  }
}

// The repeat memory holds only the last *verified* wheel direction and window.
// It cannot replay clicks, text, navigation or actions in another app.
export class InstantControl {
  constructor({ control, language = () => 'en', now = Date.now, wait = delay, capture }) {
    Object.assign(this, { control, language, now, wait, capture });
  }
  clear() {
    this.last = null;
  }
  recent() {
    return Boolean(this.last && this.now() >= this.last.at && this.now() - this.last.at < 12000);
  }
  parse(goal) {
    return instantCommand(goal, { recent: this.recent() });
  }
  async view(binding, signal, detail = 'instant') {
    const session = this.control.requireSession();
    const data = await this.control.bridge(
      {
        action: 'computer_realtime_view',
        detail,
        ...(binding && identity(binding)),
        ...(!binding && session.realtime?.desktop && { scope: 'active' }),
      },
      { signal, stillAllowed: () => this.control.session === session && this.control.allowed() },
    );
    signal.throwIfAborted();
    if (this.control.requireSession() !== session) throw realtimeError('COMPUTER_TARGET_STALE');
    return makeView(data, binding, this.now());
  }
  // Reuse the verified result of a step as the observation for the next.
  // No repeating failed input, no re-planning against a different window.
  async sequence(steps, { view, read, snapshot, signal, capability, phase, match, model, origin }) {
    const language = this.language();
    let reading;
    const session = this.control.requireSession();
    const sessionLimit = session.maxSteps - session.steps;
    if (
      !steps.length ||
      steps.length > maxNavigationSteps ||
      steps.at(-1).kind === 'condition' ||
      steps.reduce((n, s) => n + Number(s.kind !== 'condition') + Number(!!s.needle), 0) >
        sessionLimit
    )
      return { result: receipt('unsupported', language) };
    if (view.tabStripIncomplete && steps.some(usesTabs)) {
      try {
        view = await completeTabView(view, { signal, snapshot, capability });
      } catch (error) {
        signal.throwIfAborted();
        return { result: inputFailure(error, language), view };
      }
    }
    origin ??= tab(view)?.id;
    if (steps.some((step) => step.origin) && !tabs(view).some((row) => row.id === origin))
      return { result: receipt('changed', language), view };
    const valid = (current) =>
      capability.valid() &&
      this.control.requireSession() === session &&
      capability.matches(current);
    let inputs = 0;
    for (const [index, step] of steps.entries()) {
      signal.throwIfAborted();
      if (!valid(view)) throw realtimeError('COMPUTER_TARGET_STALE');
      if (step.kind === 'condition') {
        phase?.('observing');
        const check = await checkCondition({ step, view, snapshot, signal, valid, model, match });
        if (check.reason) return { result: receipt(check.reason, language, inputs), view };
        view = check.view;
        continue;
      }
      if (step.readBefore) {
        if (!snapshot || !step.origin || !origin || index !== steps.length - 1)
          return { result: receipt('unsupported', language, inputs), view };
        const observed = await snapshot();
        signal.throwIfAborted();
        if (
          !valid(observed) ||
          !observed.foreground ||
          observed.sensitive ||
          observed.loading ||
          pageId(observed) !== pageId(view)
        )
          return { result: receipt('changed', language, inputs), view };
        reading = view = observed;
      }
      const before = view;
      let result = await this.run(step, {
        view,
        signal,
        capability,
        snapshot,
        phase,
        origin,
        read,
        onVerified: (_, after) => {
          view = after;
        },
      });
      if (result.verified && step.kind === 'find' && step.needle) {
        const search = await fillSearch({
          before,
          view,
          signal,
          valid,
          text: step.needle,
          wait: this.wait,
          read: () => read(view),
          write: (args) =>
            this.control.execute({ ...args, observationId: view.observationId }, signal, {
              realtimeView: view,
              capability,
            }),
        });
        if (search.view) view = search.view;
        result = receipt(
          search.reason,
          language,
          result.steps + Number(!!search.sent),
          search.reason === 'searched',
        );
      }
      inputs += result.steps;
      if (!result.verified || index + 1 === steps.length) {
        const status =
          result.verified && steps.length > 1
            ? receipt('navigation', language, inputs, true)
            : { ...result, steps: inputs };
        if (steps.length > 1)
          status.summary =
            (/^ru/iu.test(language) ? 'Шаг ' : 'Step ') +
            (index + 1) +
            '/' +
            steps.length +
            '. ' +
            status.summary;
        return { result: status, view, ...(reading && status.verified && { reading }) };
      }
    }
  }
  async run(
    command,
    {
      signal,
      view,
      capability,
      read = (binding) => this.view(binding, signal),
      snapshot = read,
      onVerified,
      phase = () => {},
      origin,
      refreshed = false,
    },
  ) {
    let sent = false;
    const language = this.language();
    const last = this.recent() ? this.last : null;
    this.clear();
    try {
      phase('observing');
      let before = view ?? (await read());
      signal.throwIfAborted();
      if (!before.foreground) return receipt('focus', language);
      if (before.sensitive) return receipt('unsupported', language);
      const complete = (sample) => completeTabView(sample, { signal, snapshot, capability });
      const tabAction = usesTabs(command);
      if (tabAction && before.tabStripIncomplete) before = await complete(before);
      if (command.kind === 'repeatScroll') {
        if (!sameWindow(last, before) || last.page !== pageId(before))
          return receipt('previous', language);
        command = {
          kind: 'scroll',
          amount: Math.sign(last.amount) * (command.amount ?? Math.abs(last.amount)),
        };
      }
      const wheel = command.kind === 'scroll';
      const undo = command.kind === 'undoText';
      if (undo && (!capability?.desktop || !editableVersion(before)))
        return receipt('editFocus', language);
      const positioned = wheel && (command.boundary || command.restorePercent !== undefined);
      const select =
        capability &&
        tabStep(command.kind) &&
        (isBrowser(before.executable)
          ? command.kind === 'tab' || selectableBrowserTabs(before).length > 1
          : nativeTabs(before).length > 0);
      if (
        !wheel &&
        !undo &&
        !select &&
        (!isBrowser(before.executable) || !Object.hasOwn(browserKeys, command.kind))
      )
        return receipt('browser', language);
      const areas =
        wheel && before.underPointer
          ? visibleScroll(before).filter((row) => underPointer(row, before))
          : [];
      // A wheel event goes to the window under the cursor. When the cursor is
      // elsewhere, scroll one unambiguous active surface through UIA instead.
      const surface = select
        ? command.kind === 'tab'
          ? tabTarget(before, command, origin)
          : exactTarget(before, command)
        : wheel && capability && (positioned || !areas.length)
          ? scrollSurface(before)
          : null;
      const direct = surface && operationFor(select ? { kind: 'select' } : command, surface);
      if (select) {
        if (!direct || surface.truncated) return receipt('tabMissing', language);
        if (surface.selected === true && tab(before)?.id === surface.id) {
          onVerified?.(before, before);
          return receipt('tab', language, 0, true);
        }
      }
      if (
        command.document &&
        (!surface ||
          surface.id !== command.document ||
          !surface.webContent ||
          surface.role !== 'Document')
      )
        return receipt('changed', language);
      if (wheel && (!before.underPointer || positioned) && !direct)
        return receipt('pointer', language);
      const area = surface ?? (areas.length === 1 ? areas[0] : null);
      if (area && area.scroll === (command.amount > 0 ? 0 : 100))
        return command.boundary ? receipt('scroll', language, 0, true) : receipt('edge', language);
      if (command.kind === 'find' && before.findFocused) return receipt('find', language, 0, true);
      const sample = async (view) => {
        try {
          return await this.capture?.(view, signal);
        } catch {
          signal.throwIfAborted();
          return null;
        }
      };
      const initial =
        wheel && !before.wheelOnly && !direct && !areas.length ? await sample(before) : null;
      signal.throwIfAborted();
      phase('acting');
      const args =
        direct ||
        (wheel
          ? { action: 'scroll', amount: command.amount }
          : { action: 'press_keys', keys: undo ? ['CTRL', 'Z'] : [...browserKeys[command.kind]] });
      sent = true;
      let result;
      try {
        result = await this.control.execute(
          { ...args, observationId: before.observationId },
          signal,
          { realtimeView: before, capability },
        );
      } catch (error) {
        signal.throwIfAborted();
        // Chrome may add memory usage to a tab's title between the
        // observation and Select. Rebind once only after the native helper
        // positively reports zero input and every tab is still in place.
        if (
          refreshed ||
          !surface?.browserTab ||
          !select ||
          !direct ||
          error.code !== 'COMPUTER_TARGET_STALE' ||
          error.inputPerformed !== false
        )
          throw error;
        const fresh = await read(before);
        signal.throwIfAborted();
        const strip = selectableBrowserTabs(before),
          current = selectableBrowserTabs(fresh);
        if (
          !sameWindow(before, fresh) ||
          !fresh.foreground ||
          fresh.sensitive ||
          !capability.valid() ||
          !capability.matches(fresh) ||
          pageId(before) !== pageId(fresh) ||
          !strip.length ||
          strip.length !== current.length ||
          strip.some((t, i) => t.id !== current[i].id || t.selected !== current[i].selected) ||
          !['previousTab', 'nextTab'].includes(command.kind)
        )
          throw error;
        return this.run(command, {
          signal,
          view: fresh,
          capability,
          read,
          snapshot,
          onVerified,
          phase,
          origin,
          refreshed: true,
        });
      }
      if (!result?.ok) return receipt('uncertain', language, 1);
      // This limited view has no screenshot or document tree. Without a
      // starting scroll position, more samples cannot establish movement.
      if (before.wheelOnly && !areas.length) return receipt('uncertain', language, 1);
      if (direct && !result.undisturbed) return receipt('interrupted', language, 1);
      phase('verifying');
      const delays = [0, 70, 125, 250];
      for (const [attempt, ms] of delays.entries()) {
        signal.throwIfAborted();
        if (ms) await this.wait(ms, undefined, { signal });
        // A fast read can still show the previous tab without indicating
        // truncation. Spend the last read on a full snapshot, never on a retry
        // of the input. All identity and selection checks still apply.
        const full = tabAction && snapshot !== read && attempt === delays.length - 1;
        const sampleAfter = await (full ? snapshot : read)(before);
        const after =
          tabAction && !full && sampleAfter.tabStripIncomplete
            ? await complete(sampleAfter)
            : sampleAfter;
        signal.throwIfAborted();
        if (!sameWindow(before, after) || !after.foreground || after.sensitive) break;
        if (
          full &&
          (after.tabStripIncomplete || !capability?.valid() || !capability.matches(after))
        )
          break;
        if (wheel && pageId(before) !== pageId(after)) break;
        const verified = direct
          ? verifiedPattern(direct, surface, after, result, before)
          : verifiedShortcut(before, after, command);
        if (
          !verified &&
          !(
            initial &&
            before.stamp === after.stamp &&
            scrollMotion(initial, await sample(after), command.amount)
          )
        )
          continue;
        signal.throwIfAborted();
        if (wheel && !command.document)
          this.last = {
            ...identity(after),
            stamp: after.stamp,
            page: pageId(after),
            at: this.now(),
            amount: command.amount,
          };
        onVerified?.(before, after);
        return receipt(command.kind, language, 1, true);
      }
      return receipt('uncertain', language, 1);
    } catch (error) {
      signal.throwIfAborted();
      return inputFailure(error, language, sent);
    }
  }
}

// SPDX-License-Identifier: GPL-3.0-only
import { createHash } from 'node:crypto';
import {
  pageId,
  sameWindow,
  scrollSurface,
  tabs as tabStrip,
  selectedTab,
  selectableBrowserTabs,
  nativeTabs,
  tabTitle,
} from './surfaces.mjs';
import { messageFrom, openedMessage, sameMessage } from './inbox.mjs';

export const cleanLabel = (label) =>
  String(label ?? '')
    .normalize('NFKC')
    .replace(/[\p{Cf}\p{Cc}]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 100);
// Only keyboard accelerators, never other qualifiers such as an account.
export const withoutAccelerator = (label) =>
  label.replace(
    /\s+\((?:(?:ctrl|alt|shift|win|cmd)\+)*(?:esc|enter|return|space|[a-z0-9]|f\d{1,2})\)$/iu,
    '',
  );
const normalize = (label) =>
  withoutAccelerator(cleanLabel(label))
    .replace(/[.…:]+$/iu, '')
    .trim()
    .toLowerCase()
    .replaceAll('ё', 'е');
export { normalize as labelKey };
const addressLabels = [
  'address and search bar',
  'адресная строка и строка поиска',
  'адресная строка',
  'адресной строке',
  'адресную строку',
  'address bar',
  'barra de direcciones',
  'barre d’adresse',
  'adressleiste',
];
export const addressLabel = (label) => addressLabels.includes(normalize(label));
const aliases = [
  ['login', 'log in', 'sign in', 'sign-in', 'signin', 'войти', 'вход'],
  [
    'play',
    'плей',
    'плэй',
    'играть',
    'воспроизвести',
    'jouer',
    'spielen',
    'jugar',
    'jogar',
    'gioca',
    'graj',
    'プレイ',
    '开始游戏',
    '開始遊戲',
    '플레이',
  ],
  ['find', 'найти', 'поиск', 'buscar', 'rechercher', 'suchen'],
  ['find next', 'next match', 'найти далее', 'следующий результат'],
  ['close find bar', 'закрыть панель поиска', 'закрыть поиск'],
  [
    'display resolution',
    'разрешение дисплея',
    'разрешение экрана',
    'résolution de l’écran',
    'auflösung',
  ],
  ['display', 'экран', 'дисплей', 'pantalla', 'écran', 'bildschirm'],
  ['system', 'система', 'sistema', 'système'],
  [
    'new tab',
    'новая вкладка',
    'новую вкладку',
    'nouvel onglet',
    'nueva pestaña',
    'nova aba',
    'neuer tab',
  ],
  addressLabels,
  ['refresh', 'reload', 'обновить', 'перезагрузить'],
  ['back', 'назад', 'atrás', 'retour', 'zurück'],
  ['forward', 'вперед', 'adelante', 'suivant', 'vorwärts'],
  ['settings', 'параметры', 'настройки', 'configuración', 'paramètres', 'einstellungen'],
  ['downloads', 'загрузки', 'descargas', 'téléchargements'],
  ['calendar', 'календарь', 'calendario', 'calendário', 'calendrier', 'kalender', 'календар'],
  [
    'start date',
    'дата начала',
    'дату начала',
    'начало date',
    'fecha de inicio',
    'date de début',
    'startdatum',
  ],
  ['start time', 'время начала', 'начало time', 'hora de inicio', 'heure de début', 'startzeit'],
  [
    'end date',
    'дата окончания',
    'дату окончания',
    'конец date',
    'fecha de fin',
    'date de fin',
    'enddatum',
  ],
  ['end time', 'время окончания', 'конец time', 'hora de fin', 'heure de fin', 'endzeit'],
  [
    'save and close',
    'сохранить и закрыть',
    'сохрани и закрой',
    'guardar y cerrar',
    'speichern und schließen',
  ],
  ['edit', 'изменить', 'изменить событие', 'редактировать', 'editar', 'modifier', 'bearbeiten'],
  ['mail', 'почту', 'почта', 'correo', 'correio', 'courrier', 'e-mail-ansicht'],
  ['inbox', 'входящие', 'bandeja de entrada', 'boîte de réception', 'posteingang'],
  ['drafts', 'черновики', 'borradores', 'brouillons', 'entwürfe'],
  ['reply', 'ответить', 'responder', 'répondre', 'antworten'],
  ['play', 'воспроизвести', 'reproducir', 'lecture', 'wiedergabe'],
  ['pause', 'пауза', 'pausa'],
  ['help', 'справка', 'помощь', 'ayuda', 'aide', 'hilfe'],
  ['search', 'search box', 'search field', 'поле поиска', 'строка поиска', 'поиск'],
  ['name', 'имя', 'nombre', 'nom', 'nome'],
  ['characters to copy', 'для копирования', 'символы для копирования'],
  ['email', 'e-mail', 'email address', 'электронная почта', 'почта'],
  ['clear', 'очистить', 'стереть', 'effacer', 'borrar'],
  ['clear entry', 'очистить ввод', 'стереть ввод'],
  ['copy', 'копировать', 'скопировать', 'copier', 'copiar', 'kopieren'],
  ['plus', 'плюс', 'add', 'сложить'],
  ['minus', 'минус', 'subtract', 'вычесть'],
  ['equals', 'равно', 'равняется', 'equal'],
  ['multiply by', 'multiply', 'умножить на', 'умножить'],
  ...['zero one two three four five six seven eight nine'.split(' ')].flatMap((a) =>
    a.map((v, i) => [
      String(i),
      v,
      'ноль один два три четыре пять шесть семь восемь девять'.split(' ')[i],
    ]),
  ),
];
// Strip a spoken role only on a button lookup. A literal UI caption always
// takes precedence, and this never changes a value to type or search for.
export function buttonCaption(label) {
  const text = cleanLabel(label);
  return (
    text
      .replace(
        /^(?:(?:the|a|la|le|el|die|der)\s+)?(?:кнопк[ауы]|button|bouton|botón|pulsante|botão|schaltfläche)\s+/iu,
        '',
      )
      .replace(/^(?:the |a )?(.+?)\s+(?:button|кнопк[ауы]|schaltfläche)$/iu, '$1')
      .replace(/^[«“"](.+)[»”"]$/u, '$1')
      .trim() || text
  );
}
export const equivalentLabels = (label) =>
  aliases.find((group) => group.includes(normalize(label))) ?? [];
function matchingLabels(view, label, filter) {
  const name = normalize(label);
  if (!name) return [];
  const candidates = view.controls.filter((c) => !c.truncated && c.label && filter(c));
  let found = candidates.filter((c) => normalize(c.label) === name);
  if (!found.length) {
    const choices = aliases.filter((list) => list.includes(name)).flat();
    found = candidates.filter((c) => choices.includes(normalize(c.label)));
  }
  return found;
}
export function resolveLabel(view, label, filter = () => true) {
  const found = matchingLabels(view, label, filter);
  return found.length === 1 ? found[0] : null;
}
// Distinguish an absent label from an ambiguous one. A literal caption
// wins over a spoken role, and a partial word never matches.
export function fieldMatches(view, command) {
  const accepts = (row) => row.actions.includes(command.kind);
  const found = matchingLabels(view, command.label, accepts);
  if (found.length || command.kind !== 'set' || !command.label || command.literalRole) return found;
  const caption = command.label.replace(/^field\s+|\s+field$/iu, '');
  return caption === command.label ? found : matchingLabels(view, caption, accepts);
}
// A partial label is useful for *pointing*, never for clicking. Ignore
// decorative text when exactly one named, interactive parent matches.
export function guideTarget(view, label) {
  const primary =
    resolveLabel(view, label, (c) => c.actions.length > 0) ??
    resolveLabel(view, label, (c) => c.actions.includes('invoke')) ??
    resolveLabel(view, label);
  if (primary) return primary;
  const name = normalize(label);
  if (name.length < 3 || label.length > 100) return null;
  const matches = view.controls.filter(
    (c) =>
      !c.truncated &&
      c.label &&
      (' ' + normalize(c.label).replace(/[^\p{L}\d]+/gu, ' ') + ' ').includes(
        ' ' + name.replace(/[^\p{L}\d]+/gu, ' ') + ' ',
      ),
  );
  const actionable = matches.filter((c) => c.actions.length);
  return actionable.length === 1 ? actionable[0] : matches.length === 1 ? matches[0] : null;
}
// Speech recognition can turn spoken digits into words with the same
// sound. Resolve those only against the verified native Calculator keypad,
// never against other apps or a text value supplied for a form.
const keypadSounds = new Map([
  ['oh', '0'],
  ['won', '1'],
  ['to', '2'],
  ['too', '2'],
  ['for', '4'],
  ['ate', '8'],
]);
function calculatorKey(view, label, voice) {
  if (!calculatorDisplay(view)) return null;
  const name = normalize(label);
  const digit = voice && keypadSounds.get(name);
  const clear = aliases.find((list) => list[0] === 'clear').includes(name);
  const key = digit || (clear ? 'clear entry' : null);
  return key && resolveLabel(view, key, (c) => c.role === 'Button' && c.actions.includes('invoke'));
}
// A browser may expose "Document – Site – Memory usage – 42 MB".
// Match complete title components only, never a substring or a page widget.
export function spokenSelections(view, command) {
  const { label } = command;
  const exact = fieldMatches(view, command);
  const browser = selectableBrowserTabs(view);
  const rows = browser.length ? browser : nativeTabs(view);
  const key = normalize(label);
  if (!key || label.length > 100 || !rows.length) return exact;
  const matches = rows.filter((row) =>
    tabTitle(row)
      .split(/\s+[-–—|]\s+/u)
      .some((part) => part.length <= 100 && normalize(part) === key),
  );
  // An exact page item and a decorated tab can both match the same
  // spoken phrase. Do not silently choose between different controls.
  return [...new Set([...exact, ...matches])];
}
export function exactTarget(view, command, voice = false) {
  if (command.kind === 'link') {
    const links = view.controls.filter((c) => c.role === 'Hyperlink');
    return links.length === 1 &&
      !links[0].truncated &&
      /^https:\/\//iu.test(links[0].label) &&
      links[0].actions.includes('invoke')
      ? links[0]
      : null;
  }
  if (command.kind === 'message') return messageFrom(view, command.label);
  if (command.kind === 'scroll') return scrollSurface(view);
  if (command.kind === 'nextTab' || command.kind === 'previousTab') {
    const tabs = tabStrip(view).filter((c) => c.actions.includes('select'));
    const active = tabs.filter((c) => c.selected);
    if (active.length !== 1 || tabs.length < 2) return null;
    return tabs[
      (tabs.indexOf(active[0]) + (command.kind === 'nextTab' ? 1 : -1) + tabs.length) % tabs.length
    ];
  }
  if (!command.label) return null;
  if (voice && command.kind === 'select') {
    const matches = spokenSelections(view, command);
    return matches.length === 1 ? matches[0] : null;
  }
  if (command.kind === 'set' || command.kind === 'toggle') {
    const matches = fieldMatches(view, command);
    return matches.length === 1 ? matches[0] : null;
  }
  if (command.kind === 'invoke') {
    if (command.role)
      return resolveLabel(
        view,
        command.label,
        (c) => c.role === command.role && c.actions.includes('invoke'),
      );
    const target = resolveLabel(view, command.label, (c) => c.actions.includes('invoke'));
    if (target) return target;
    const key = calculatorKey(view, command.label, voice);
    if (key) return key;
  }
  return resolveLabel(
    view,
    command.label,
    (c) =>
      command.kind === 'guide' ||
      c.actions.includes(command.kind) ||
      (command.kind === 'invoke' && (c.actions.includes('toggle') || c.actions.includes('select'))),
  );
}
export function operationFor(command, field) {
  if (!field) return null;
  let operation = command.kind;
  if (operation === 'link') operation = 'invoke';
  if (['nextTab', 'previousTab'].includes(operation)) operation = 'select';
  if (operation === 'message') operation = 'openItem';
  if (operation === 'invoke' && !field.actions.includes('invoke'))
    operation = field.actions.includes('toggle') ? 'toggle' : 'select';
  if (!field.actions.includes(operation)) return null;
  return {
    action: 'uia',
    operation,
    controlId: field.id,
    ...(operation === 'toggle' && command.desired !== undefined && { desired: command.desired }),
    ...(operation === 'set' && { text: command.text }),
    ...(operation === 'scroll' && {
      amount: command.amount,
      ...(command.boundary && { boundary: true }),
      ...(command.restorePercent !== undefined && { restorePercent: command.restorePercent }),
    }),
  };
}
export function sameTarget(a, b) {
  return (
    !!a &&
    !!b &&
    [
      'id',
      'label',
      'role',
      'x',
      'y',
      'width',
      'height',
      'version',
      'selected',
      'toggled',
      'scroll',
    ].every((k) => a[k] === b[k]) &&
    a.actions.join(',') === b.actions.join(',')
  );
}
export function needsConfirmation(op, field, proposed, voice, view) {
  return field.role === 'Hyperlink' || requiresInputReview(op, field, proposed, voice, view);
}

// Page navigation is constrained independently by the browser document
// and observation binding. Apply the same content checks as for a button.
export function requiresInputReview(op, field, proposed, voice, view) {
  if (
    proposed ||
    (op.operation === 'invoke' && equivalentLabels(field.label).includes('log in')) ||
    (op.operation === 'invoke' &&
      /^(?:ok|ок|yes|да|sí|oui|ja|sim)$/iu.test(normalize(field.label))) ||
    ['double', 'openItem'].includes(op.operation) ||
    (op.operation === 'set' && !field.empty)
  )
    return true;
  if (
    voice &&
    ['invoke', 'set', 'toggle'].includes(op.operation) &&
    !(op.operation === 'invoke' && calculatorDisplay(view) && keypad(field.label))
  )
    return true;
  return /(?:send|post|publish|submit|pay|buy|order|install|grant|accept|delete|remove|confirm|save|sign in|log in|close|quit|exit|allow|transfer|purchase|upload|share|unsubscribe|uninstall|reset|erase|отправ|купить|оплат|заказ|удали|подтвер|установ|разреш|сохран|закры|выход|войти|публиков|перевести деньги|поделиться|сбросить|enviar|pagar|borrar|supprimer|envoyer|kaufen|löschen)/iu.test(
    field.label,
  );
}
// A spoken instruction can authorize its own unambiguous low-risk input.
// Never infer approval from a model proposal, a modal or a stale observation.
export function directVoiceInput(op, field, view) {
  if (
    !view.foreground ||
    view.sensitive ||
    view.modal ||
    view.loading ||
    field.truncated ||
    !field.label ||
    needsConfirmation(op, field, false, false, view)
  )
    return false;
  return (
    (op.operation === 'invoke' && field.role === 'Button') ||
    (op.operation === 'set' && field.empty === true) ||
    (op.operation === 'toggle' && [0, 1].includes(op.desired))
  );
}
export function supportedInBackground(op, field) {
  return (op?.operation === 'set' && field?.backgroundSet === true) || op?.operation === 'scroll';
}
const keypad = (label) =>
  /^(?:\d|zero|one|two|three|four|five|six|seven|eight|nine|plus|minus|equals|clear|clear entry|multiply(?: by)?|divide(?: by)?|ноль|один|два|три|четыре|пять|шесть|семь|восемь|девять|плюс|минус|равно|очистить(?: ввод)?|умножить(?: на)?|разделить(?: на)?)$/iu.test(
    label,
  );
export function calculatorDisplay(view) {
  const read = (id) => view?.controls.find((c) => c.readout === id && !c.truncated)?.label;
  const display = read('CalculatorResults');
  if (!display) return null;
  const expression = read('CalculatorExpression') ?? '';
  const number = display.replace(/^[^\d+−–(-]+(?=[\d+−–(-])/u, '');
  const equation = expression.replace(/^[^\d+−–(-]+/u, '').replace(/\s*=\s*$/u, ' =');
  return {
    display,
    expression,
    text: cleanLabel(equation.endsWith('=') ? equation + ' ' + number : number),
  };
}
export function verifiedPattern(op, field, after, result, before) {
  if (result?.ok !== true || result.undisturbed !== true || result.windowId !== after.windowId)
    return false;
  const current = after.controls.find((c) => c.id === field.id && c.role === field.role);
  // Browsers append changing media and memory annotations to tab labels.
  // Identity and selection are the postcondition, regardless of those annotations.
  if (op.operation === 'select' && field.browserTab === true)
    return current?.browserTab === true && selectedTab(after)?.id === field.id;
  if (op.operation === 'select' && field.tabGroup)
    return current?.tabGroup === field.tabGroup && selectedTab(after)?.id === field.id;
  if (op.operation === 'openItem')
    return sameMessage(current, field) && openedMessage(field, after);
  if (op.operation === 'invoke') {
    const from = calculatorDisplay(before),
      to = calculatorDisplay(after);
    // Disappearance alone cannot prove a press. The native reader can
    // distinguish a disabled button from one that has merely gone missing.
    if (
      field.role === 'Button' &&
      field.id &&
      !current &&
      after.disabledButtonId === field.id &&
      field.actions?.includes('invoke') &&
      after.foreground &&
      !after.sensitive &&
      !after.loading &&
      sameWindow(before, after) &&
      before.stamp &&
      pageId(before) === pageId(after)
    )
      return true;
    // Most apps have no general postcondition for Invoke. The native adapter
    // marks readouts only inside the verified Windows Calculator package.
    if (from && to && keypad(field.label))
      return from.display !== to.display || from.expression !== to.expression;
    if (current?.selected === true && field.selected === false && current.label === field.label)
      return true;
    const active = (v) =>
      v?.controls.some(
        (c) => c.selected && c.role === 'TabItem' && normalize(c.label) === normalize(field.label),
      );
    return !!before && !active(before) && active(after);
  }
  if (
    !current ||
    (current.label !== field.label && !(op.operation === 'select' && sameMessage(current, field)))
  )
    return false;
  if (op.operation === 'select') return current.selected === true;
  if (op.operation === 'toggle')
    return (
      current.toggled !== undefined &&
      current.toggled !== field.toggled &&
      (op.desired === undefined || current.toggled === op.desired)
    );
  if (op.operation === 'scroll') {
    if (op.revealField)
      return (
        !!exactTarget(after, { kind: op.revealKind ?? 'set', label: op.revealField }) &&
        current.scroll >= 0 &&
        current.scroll !== field.scroll
      );
    if (op.boundary) return current.scroll === (op.amount > 0 ? 0 : 100);
    if (op.restorePercent !== undefined)
      return current.scroll > 0 && Math.abs(current.scroll - op.restorePercent) <= 0.05;
    return current.scroll >= 0 && (field.scroll - current.scroll) * op.amount > 0;
  }
  // Web-rendered edits acknowledge SetValue before the accessibility tree
  // refreshes. Compare a subsequent read of the same field, never retype.
  return op.operation === 'set' && matchesFieldValue(current, op.text);
}

export function matchesFieldValue(current, text) {
  return (
    current.role === 'Edit' &&
    current.actions.includes('set') &&
    !current.truncated &&
    !current.empty &&
    [text, text + '\r'].some(
      (value) => createHash('sha256').update(value).digest('hex') === current.version,
    )
  );
}

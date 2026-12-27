// SPDX-License-Identifier: GPL-3.0-only
import {
  browserKeys,
  commandBody,
  joinedShortcuts,
  sessionCommand,
  explicitNavigation,
} from './commands.mjs';
import { polite, requestText } from '../renderer/computer-command.mjs';
import { number, last, clauses, connectors, maskLiterals, actionSeparator } from './sequence.mjs';
import { conditional, guardClause } from './conditions.mjs';
import { documentSearch } from './document-search.mjs';
import { tabs, tabTitle } from './surfaces.mjs';
import { scrollExtent, scrollIntents } from './scroll-distance.mjs';

// Compile a complete, bounded itinerary before any input. Only navigation
// verbs and a final read-only question belong here. Unknown clauses stay
// together for the selected model, never execute a recognized prefix.
export const maxNavigationSteps = 12;
const normalize = (s) => s.toLowerCase().replaceAll('ё', 'е').replace(/\s+/gu, ' ').trim();
const quoted = /["«»“”„\x60]/u;
const lead =
  /^(?:first|then|finally|сначала|сперва|наконец|в конце|снова|затем|потом|далее|теперь|пожалуйста|please)\s+/u;
const tabVerb =
  /^(?:switch to|move to|go to|go back to|jump to|return to|select|open|show(?: me)?|activate|перейди на|переключись на|переключи на|вернись на|открой|покажи(?: мне)?|выбери|активируй|abre|ve a|cambia a|selecciona|ouvre|va au|sélectionne|öffne|wechsle zum|abra|selecione)\s+/u;
const article = /^(?:the|la|le|el|a|den|die|das)\s+/u;
const tabOperand = (text) => text.replace(/^(?:на|to) /u, '').replace(article, '');
const direction = new Map([
  ...'next forward ahead right следующую следующая вперед вправо справа правую правая правее дальше siguiente suivant prochain próxima nächster nächsten nächste'
    .split(' ')
    .map((k) => [k, 'nextTab']),
  ...'previous preceding left back backward backwards предыдущую предыдущая назад влево слева левую левая левее anterior précédent vorheriger vorherigen vorherige'
    .split(' ')
    .map((k) => [k, 'previousTab']),
]);
const navSet = new Set([...Object.keys(browserKeys), 'scroll', 'repeatScroll', 'tab']);
const repeat = (step, n) =>
  n > 0 && n <= maxNavigationSteps ? Array.from({ length: n }, () => ({ ...step })) : null;

// An ordinal in an utterance is only a possible target. The language model
// decides whether the *whole* request is a simple switch or switch + read.
// The index itself must come from the owner, never from model output.
const tabNoun = /^(?:tabs?|вкладо?к\p{L}*|pestañas?|onglets?|abas?|schede?|sekme|टैब)$/u;
// Role words returned alongside the verbatim title are qualifiers,
// never a reason to translate or invent a tab that was not requested.
export function spokenTitle(title) {
  const words = title.toLowerCase().trim().split(/\s+/u);
  if (tabNoun.test(words[0])) words.shift();
  if (tabNoun.test(words.at(-1))) words.pop();
  if (
    words.some((w) => tabNoun.test(w)) ||
    (words.length === 1 && (direction.has(words[0]) || tabOrdinal(words[0])))
  )
    return;
  return words.join(' ');
}
export function mentionsTab(goal) {
  return normalize(maskLiterals(goal))
    .split(/[^\p{L}\p{M}]+/u)
    .some((word) => tabNoun.test(word));
}
const tabMention =
  /(?:^|[^\p{L}\p{M}\d])([\p{L}\p{M}\d]+)\.?\s+(?:tab|вкладк[уае]|pestaña|onglet|aba|scheda|sekmeye|sekme|टैब)(?![\p{L}\p{M}\d])|(?<![\d一二三四五六七八九十百千万零〇])第?([\d一二两兩三四五六七八九十]{1,3})(?:番目の|つ目の|個|个)?(?:タブ|标签页|標籤頁|选项卡)/giu;
// An edge is an absolute position. A bare direction is relative. Do not
// let either one turn into a title lookup or a vertical scroll.
const edgeMarker = /^(?:far|furthest|farthest|extreme|крайн(?:яя|юю|ей)|сам(?:ая|ую|ой))$/u;
function tabOrdinal(token) {
  const name = token.replace(/^(?:very|самую|самая|самой) /u, '');
  if (name === 'leftmost') return 1;
  if (name === 'rightmost' || last.test(name)) return -1;
  const parts = token.split(' ');
  if (parts.length === 2 && parts.some((w) => edgeMarker.test(w))) {
    const dir = direction.get(parts.find((w) => direction.has(w)));
    if (dir) return dir === 'previousTab' ? 1 : -1;
  }
  return number(name);
}
export function tabPosition(goal) {
  if (!goal || goal.length > 700 || conditional.test(goal) || quoted.test(goal)) return null;
  const text = normalize(goal.normalize('NFKC')).replace(/[०-९]/gu, (d) =>
    String(d.charCodeAt(0) - 0x966),
  );
  const matches = [...text.matchAll(tabMention)];
  if (matches.length !== 1) return null;
  const [, word, eastern] = matches[0];
  if (eastern) return number(eastern) || null;
  if (/^(?:one|одну|одна|один)$/u.test(word)) return null;
  const rest = commandBody(
    text.slice(matches[0].index + matches[0][0].length).replace(/[?？]+$/u, ''),
  );
  if (edgeMarker.test(word)) return tabOrdinal(word + ' ' + rest) || null;
  if (
    /^(?:from (?:the )?(?:right|end)|справа|с конца|desde la derecha|von rechts|en partant de la droite)(?!\p{L})/u.test(
      rest,
    )
  )
    return null;
  const prior = text.slice(0, matches[0].index).trim().split(' ').at(-1);
  return tabOrdinal(prior + ' ' + word) || tabOrdinal(word) || null;
}

const labelMarker =
  /(?:named|called|titled|with (?:the )?(?:name|title)|с названием|под названием|с заголовком|с именем|номер|number|№)/u;
export const byTabName = new RegExp(
  '(?:^|\\s)(?:tab|вкладк[уа]|pestaña|onglet|aba) ' + labelMarker.source + ' ',
  'iu',
);
const byTitle = new RegExp(
  '^(?:tab|вкладк[уа]|pestaña|onglet|aba) (?:(' + labelMarker.source + ') )?(.{1,100})$',
  'u',
);
// Distinguish references to the current tab from titles and numeric
// operands before the classifier can mistake a pronoun for a count.
const adjacentTab =
  /(?:^|\s)(?:tab|вкладк[ау]|onglet|pestaña|aba) (?:(?:that comes|которая идет|которая находится) )?(?:(?:just|right|immediately|сразу) )?(after|before|после|за|перед|après|avant|después de|antes de) (.{1,90})$/u;
const currentTab = /^(?:this (?:one|tab)|the current tab|(?:этой|текущей)(?: вкладк(?:и|ой))?)$/u;
function neighbour(match) {
  const offset = /^(?:before|перед|avant|antes de)$/u.test(match[1]) ? -1 : 1;
  return currentTab.test(match[2])
    ? { kind: offset < 0 ? 'previousTab' : 'nextTab' }
    : { kind: 'tab', name: match[2], offset };
}
function tabCommand(text) {
  const clean = text.replace(tabVerb, '').replace(article, '');
  const adjacent = adjacentTab.exec(clean);
  if (adjacent?.index === 0) return [neighbour(adjacent)];
  const relative =
    /^(?:(?:go|move|switch|вернись|перейди|переключись|переключи|пролистай) )?(?:(back|forward|ahead) )?(?:на )?(\S+) (?:tabs?|вкладк[уи]|вкладок)(?: (.+))?$/u.exec(
      text,
    );
  if (relative && !(relative[1] && relative[3])) {
    const kind = direction.get(relative[1] || tabOperand(relative[3] ?? ''));
    const count = number(relative[2]);
    if (kind && count !== undefined) return repeat({ kind }, count);
  }
  const position = /^(.{1,100}) (?:tab|вкладк[уа]|pestaña|onglet|aba)$/u.exec(clean);
  const title = byTitle.exec(clean);
  if (!position && !title) return null;
  const token = position ? position[1] : title[2];
  if (position && /\s/u.test(token) && !tabVerb.test(text)) return null;
  // An explicit title can itself be an ordinal or a direction.
  if (title?.[1]) {
    if (!/^(?:номер|number|№)$/u.test(title[1])) return [{ kind: 'tab', name: token }];
    const index = number(token);
    return index ? [{ kind: 'tab', index }] : null;
  }
  const kind = direction.get(token.replace(/^my /u, ''));
  if (kind) return [{ kind }];
  const index = tabOrdinal(token);
  if (index !== undefined) return index ? [{ kind: 'tab', index }] : null;
  if (title && !/^(?:switch|open|find|search|group|with|on|для|с|в|на)(?: |$)/u.test(token))
    return [{ kind: 'tab', name: token }];
  // The title can precede the role. Only explicit navigation may use
  // this form. tabTarget still requires a unique native title match.
  if (
    position &&
    tabVerb.test(text) &&
    !/^(?:new|another|current|this|that|active|other|last closed|closed|новую|текущую|эту|другую|закрытую)(?: |$)/u.test(
      token,
    ) &&
    !actionSeparator.test(token)
  )
    return [{ kind: 'tab', name: token }];
  return null;
}

function navigationClause(raw, continuation) {
  const text = normalize(raw)
    .replace(lead, '')
    .replace(lead, '')
    .replace(/^(scroll|прокрути|пролистай) (?:it|ее|его) /u, '$1 ');
  const adjacent = tabOperand(text.replace(tabVerb, '')).replace(/ one$/u, '');
  if (continuation && direction.has(adjacent)) return [{ kind: direction.get(adjacent) }];
  if (
    continuation &&
    /^(?:come back|(?:go back|switch back|return) to (?:the )?(?:original|starting|initial)(?: tab| one)?|вернись обратно|вернись на (?:исходн|начальн|первоначальн)(?:ую|ое|ый)(?: вкладку| страницу| экран)?|vuelve a la pestaña original|retourne à l['’]onglet initial|volte à aba original)$/u.test(
      text,
    )
  )
    return [{ kind: 'tab', origin: true }];
  const count = / (twice|дважды|трижды|(\S+) (?:times|раза?|fois|veces|mal))$/u.exec(text);
  const base = count ? text.slice(0, -count[0].length) : text;
  const command = sessionCommand(base);
  let actions =
    command && navSet.has(command.kind)
      ? [command]
      : (joinedShortcuts(base, maxNavigationSteps) ?? tabCommand(base));
  if (!actions && continuation) {
    const ordinal = tabOperand(text).replace(/ one$/u, '');
    const index = last.test(ordinal) ? -1 : number(ordinal);
    if (index) actions = [{ kind: 'tab', index }];
  }
  if (!actions) return null;
  if (!count) return actions;
  if (actions.length !== 1 || !['nextTab', 'previousTab', 'scroll'].includes(actions[0].kind))
    return null;
  return repeat(actions[0], count[2] ? number(count[2]) : count[1] === 'трижды' ? 3 : 2);
}
const question =
  /^(?:tell me|read|describe|what(?:'s| is| do)|how many|show me what|check (?:if|whether)|скажи|расскажи|прочитай|прочти|зачитай|опиши|что|сколько|проверь(?:,? (?:есть|как|сколько|что|[^, ]+ ли))|dime|lis|dis-moi|décris|lies|sag mir|beschreibe|leia|descreva|diga)(?=[\s,.:;!?]|$)/iu;
const stripSequenceLead = (s) =>
  s.replace(/^(?:now|а теперь|теперь|то|dann|entonces|alors)\s+/iu, '');
const leavesTab = (steps) => steps.some((s) => ['nextTab', 'previousTab', 'tab'].includes(s.kind));
function questionBeforeReturn(part, steps) {
  const joins = [...maskLiterals(part).matchAll(new RegExp(connectors.source, 'giu'))];
  const last = joins.at(-1);
  if (!last || !leavesTab(steps)) return part;
  const tail = part.slice(last.index + last[0].length);
  const back = /^(?:return|вернись)$/iu.test(tail.trim())
    ? [{ kind: 'tab', origin: true }]
    : navigationClause(tail, true);
  if (back?.length !== 1 || !back[0].origin) return part;
  steps.push({ ...back[0], readBefore: true });
  return part.slice(0, last.index).trim();
}
function navigationDraft(goal, fromPrior = false) {
  if (typeof goal !== 'string' || goal.length > 1024 || quoted.test(maskLiterals(goal)))
    return null;
  const request = requestText(goal);
  // Only an explicit polite request with a navigation verb may lose a
  // question mark. "Next tab?" alone remains a question.
  const instructed = polite.test(goal.trim()) && tabVerb.test(normalize(request));
  const input = commandBody(instructed ? request.replace(/[?？]+$/u, '') : request)
    .replace(/^check (?:whether|if) (.{1,180}?),?\s+(?:and |then )?if so[ ,]+/iu, 'if $1, then ')
    .trim();
  const parts = clauses(input, (rest) => question.test(stripSequenceLead(rest))).map(
    stripSequenceLead,
  );
  if (!parts.length || parts.length > maxNavigationSteps) return null;
  const steps = [];
  let query, missing;
  for (const [i, part] of parts.entries()) {
    const guard = guardClause(part);
    if (guard) {
      if (i + 1 === parts.length || steps.at(-1)?.kind === 'condition') return null;
      steps.push(guard);
      continue;
    }
    if (i > 0 && i === parts.length - 1 && question.test(part)) {
      query = questionBeforeReturn(part, steps);
      if (!query || actionSeparator.test(query) || steps.length > maxNavigationSteps) return null;
      break;
    }
    if (conditional.test(maskLiterals(part))) return null;
    const search = documentSearch(part);
    if (search) {
      if (i + 1 !== parts.length) return null;
      steps.push(search);
      continue;
    }
    if (quoted.test(part)) return null;
    const actions = navigationClause(part, i > 0 || fromPrior);
    if (!actions) {
      if (missing || parts.length < 2 || part.length > 120) return null;
      missing = { index: steps.length, text: part };
    } else {
      // Returning to a tab is meaningful only if we actually left it.
      // A scroll followed by "go back" could mean the scroll position.
      if (actions.some((action) => action.origin) && !leavesTab(steps) && !fromPrior) return null;
      steps.push(...actions);
    }
    if (steps.length + Number(!!missing) > maxNavigationSteps) return null;
  }
  if (!steps.length && !(missing && query)) return null;
  if (
    steps.some((s) => s.kind === 'condition') &&
    (missing ||
      steps.at(-1).kind === 'condition' ||
      steps.some(
        (s) =>
          !['tab', 'nextTab', 'previousTab', 'scroll', 'repeatScroll', 'condition'].includes(
            s.kind,
          ),
      ))
  )
    return null;
  return { input, steps, query, missing };
}
// A speaker may pause after a verified tab switch. Preserve only the
// original tab ID and the exact destination page for a short return trip.
export function returnTrip(goal, previous, now) {
  if (!previous || now < previous.at || now - previous.at >= 12000) return null;
  const draft = navigationDraft(goal, true);
  if (
    !draft ||
    draft.query ||
    draft.missing ||
    !draft.steps.at(-1)?.origin ||
    !draft.steps.slice(0, -1).every((step) => ['scroll', 'repeatScroll'].includes(step.kind))
  )
    return null;
  return { kind: 'navigation', steps: draft.steps, origin: previous.id, sourcePage: previous.page };
}

export function navigationPlan(goal, { includeSingle = false } = {}) {
  const draft = navigationDraft(goal);
  if (!draft || draft.missing) return null;
  const { steps, query, input } = draft;
  if (
    !includeSingle &&
    steps.length === 1 &&
    !query &&
    steps[0].kind !== 'tab' &&
    sessionCommand(input)?.kind === steps[0].kind
  )
    return null;
  return { kind: 'navigation', steps, query };
}

// Only an explicit relative reference may reuse the last read-only question.
// The answer and page text are never replayed as a command. The caller also
// checks that the original document is still in front before navigating.
const reference =
  /^(?:(?:and )?what about (?:on |in )?(?:the )?|and (?:on |in )?(?:the )?|а (?:что |сколько )?(?:на |в )|и (?:на |в )|(?:et|y|e) (?:sur |en |na )?(?:la |le |el )?|und (?:im |auf dem |der |die )?)(\p{L}+)(?: one| tab| вкладке| странице| onglet| pestaña| aba)?$/iu;
const relativeNext = /^(?:next|следующ(?:ей|ий|ая|ую)|suivant|siguiente|próxima|nächsten?)$/iu;
const relativePrevious = /^(?:previous|предыдущ(?:ей|ий|ая|ую)|précédent|anterior|vorherigen?)$/iu;

export function readingFollowUp(goal, previous, now) {
  if (!previous || now < previous.at || now - previous.at >= 45000) return null;
  const token = reference.exec(goal.trim().replace(/^¿|[.?!。？！]+$/gu, ''))?.[1];
  if (!token) return null;
  const kind = relativeNext.test(token)
    ? 'nextTab'
    : relativePrevious.test(token)
      ? 'previousTab'
      : null;
  if (!kind) return null;
  return {
    kind: 'navigation',
    steps: [{ kind }],
    query: previous.query,
    sourcePage: previous.page,
  };
}

const scrollDirection = new Map([
  ...'up top вверх выше повыше верх наверх arriba cima haut oben'
    .split(' ')
    .map((key) => [key, 'up']),
  ...'down bottom вниз ниже пониже низ abajo baixo bas unten'
    .split(' ')
    .map((key) => [key, 'down']),
]);

// A classifier only chooses a tool. Resolve a single explicit direction
// from the current utterance. Do not guess missing objects, reverse "back"
// to "next", or follow opposing directions as a single operation.
export function navigationIntent(text, intent) {
  if (intent === 'screen') return { kind: 'screen' };
  const tabs = ['nextTab', 'previousTab', 'newTab'].includes(intent);
  if (!tabs && !Object.hasOwn(scrollIntents, intent)) return null;
  const goal = normalize(maskLiterals(requestText(text)));
  const reference = tabs && adjacentTab.exec(goal);
  if (reference) {
    if (!currentTab.test(reference[2]) || intent === 'newTab') return null;
    const prefix = goal.slice(0, reference.index);
    if (
      mentionsTab(prefix) ||
      prefix.split(' ').some((w) => number(w) || direction.has(w)) ||
      actionSeparator.test(prefix) ||
      explicitNavigation(prefix).size
    )
      return null;
    return neighbour(reference);
  }
  const words = goal.split(/[^\p{L}\p{M}]+/u).filter(Boolean);
  const known = explicitNavigation(goal);
  const vocabulary = tabs ? direction : scrollDirection;
  const hints = new Set(words.map((word) => vocabulary.get(word)).filter(Boolean));
  if (known.size > 1 || hints.size > 1) return null;
  const [whole] = known,
    [hint] = hints;
  if (tabs && byTabName.test(goal)) return null;
  if (!tabs && mentionsTab(goal) && !whole && !hint) return null;
  // A relative count with an unrecognized direction must not default
  // to Next. A final lost word can reverse an otherwise valid request.
  if (tabs && !whole && !hint && mentionsTab(goal) && words.some((w) => number(w))) return null;
  const requested = tabs ? intent : scrollIntents[intent].direction;
  if (whole && (tabs !== whole.endsWith('Tab') || (hint && whole !== hint))) return null;
  if (!whole && hint && (tabs || hint !== requested)) {
    const target = tabs ? tabNoun : /^(?:scroll\p{L}*|прокрут\p{L}*|листай|пролист\p{L}*)$/u;
    if (!words.some((w) => target.test(w))) return null;
  }
  if (!tabs && words.length === 1 && /^(?:scroll|прокрути|пролистай|листай)$/u.test(words[0]))
    return null;
  const kind = whole ?? hint ?? requested;
  if ((kind === 'newTab') !== (intent === 'newTab')) return null;
  return tabs ? { kind } : scrollExtent(goal, intent, kind);
}

// Only after the model routes the *entire* utterance as an action can it
// resolve one mistyped or misheard clause. No generated text, targets, app
// names, or shortcuts are accepted. Failure returns the whole goal intact.
export async function resolveNavigation(goal, classify) {
  if (conditional.test(goal) || /(?:^|\s)(?:only|except|только|sauf)(?=\s|$)/iu.test(goal))
    return null;
  const draft = navigationDraft(goal);
  if (!draft?.missing) return null;
  const { missing, steps, query } = draft;
  if (
    /[?？\d]|\b(?:twice|times|again)\b|(?:^|\s)(?:дважды|раза?|трижды)(?:\s|$)/iu.test(missing.text)
  )
    return null;
  const decision = await classify(missing.text);
  const step = navigationIntent(missing.text, decision?.intent);
  if (!step || !['nextTab', 'previousTab', 'scroll'].includes(step.kind)) return null;
  steps.splice(missing.index, 0, step);
  return { kind: 'navigation', steps, query };
}

// Match whole title words, not substrings or a page-controlled tab widget.
// There must be a single result even when a browser decorates its labels.
export const titleWords = (s) =>
  normalize(s)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const letters = 'a b v g d e zh z i y k l m n o p r s t u f kh ts ch sh shch  y  e yu ya'.split(
  ' ',
);
const romanize = (s) => s.replace(/[а-я]/gu, (ch) => letters[ch.charCodeAt(0) - 1072]);
function wordMatch(rows, phrase, fold = titleWords) {
  return rows.filter(
    (row) =>
      row.label && !row.truncated && (' ' + fold(tabTitle(row)) + ' ').includes(' ' + phrase + ' '),
  );
}
export function tabTarget(view, command, origin) {
  const all = tabs(view);
  if (command.origin) return origin && all.find((row) => row.id === origin);
  if (command.index) return all.at(command.index === -1 ? -1 : command.index - 1);
  if (!command.name) return null;
  const target = titleWords(command.name);
  if (!target) return null;
  let found = wordMatch(all, target);
  if (!found.length && /[а-я]/u.test(target) && romanize(target).length >= 3)
    found = wordMatch(
      all.filter((row) => /[a-z]/iu.test(row.label)),
      romanize(target),
    );
  if (found.length !== 1) return null;
  if (!command.offset) return found[0];
  if (![-1, 1].includes(command.offset)) return null;
  return all[all.indexOf(found[0]) + command.offset] ?? null;
}

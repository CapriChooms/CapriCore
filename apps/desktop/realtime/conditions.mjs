// SPDX-License-Identifier: GPL-3.0-only
import { setTimeout as delay } from 'node:timers/promises';
import { observationModel } from './inference.mjs';
import { awaitInference } from './model-response.mjs';
import { pageId, selectedTab, tabTitle, documentText, scrollSurface } from './surfaces.mjs';
import { maskLiterals } from './sequence.mjs';
import { controlState, unquote } from './control-request.mjs';
import { threshold, measuredColumn, quantityName, quantityReference } from './measurements.mjs';

export const conditional =
  /(?:^|[\s,;])(?:if|unless|until|only if|except if|when|as soon as|если|кроме|пока|только если|когда|как только|wenn|falls|si|sauf|se|jeśli|якщо)(?=\s|$)/iu;
const clause =
  /^(?:а |and |то )?(?:if|only if|если|только если|wenn|falls|si|se|jeśli|якщо|(when|as soon as|когда|как только)) (.{1,200})$/iu;
const areas = ['page', 'title', 'checked', 'unchecked', 'unknown'];
const relations = ['contains', 'equals', 'starts', 'ends'];
const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['area', 'relation', 'literal'],
  properties: {
    area: { type: 'string', enum: areas },
    relation: { type: 'string', enum: relations },
    literal: { type: 'string' },
  },
};
const normalized = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();

export function guardClause(part) {
  const found = clause.exec(part);
  if (!found) return null;
  const source = maskLiterals(found[2]);
  if (conditional.test(source)) return null;
  const wait = found[1] || /(?:^|\s)(?:appears|появится|увидишь)(?=\s|$)/iu.test(source);
  return { kind: 'condition', test: found[2], ...(wait && { wait: true }) };
}

// The model translates the owner's predicate, never the truth value and
// never the action. It receives no page content, tool handles or choices.
export function conditionMatcher(options) {
  const complete = observationModel(options);
  return async ({ test, model, signal, quantity, identity }) => {
    if (quantity) return quantityName(complete, { test, model, signal });
    if (identity)
      return complete({
        name: 'heading',
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['name'],
          properties: { name: { type: 'string' } },
        },
        selected: model.name,
        signal,
        messages: [
          {
            role: 'system',
            content:
              'Translate the specified name or topic to a short English noun phrase as it would appear in a heading. Preserve all words that identify it. Use singular nouns and no articles or possessive endings. Return JSON {"name":"..."}. If this is a visual test, sentence, instruction, comparison or not a specific name, use an empty string.',
          },
          { role: 'user', content: JSON.stringify({ name: test }) },
        ],
      });
    return complete({
      name: 'condition',
      schema,
      selected: model.name,
      signal,
      messages: [
        {
          role: 'system',
          content: [
            'Convert only a positive condition on visible text into one literal test.',
            'area=page for visible text, title for the active tab title, checked or unchecked for the state of a named checkbox.',
            'Use relation contains, equals, starts or ends. Use equals for a checkbox name. Copy literal verbatim from the request without quotes. Never translate it.',
            'Use area unknown and an empty literal for color, appearance, comparisons, missing text, negation, more than one condition, instructions, or uncertainty.',
            'Return JSON with area, relation and literal.',
          ].join(' '),
        },
        { role: 'user', content: JSON.stringify({ condition: test }) },
      ],
    });
  };
}

// Never infer a visual attribute or absence from incomplete accessibility
// data. A condition can authorize only the navigation already spoken.
const present =
  /^(?:you (?:can )?see|(?:(?:the|this) )?(?:page|document|report|text|screen) (?:contains|shows|says|mentions|includes)|there is|(?:ты )?(?:видишь|увидишь)|(?:здесь |там )?(?:есть|появится)|(?:на (?:этой )?странице|на экране|в (?:этом )?(?:документе|тексте|отч[её]те)) (?:есть|видно|написано|видишь|увидишь|появится|упоминается|упоминаются)|ves|vois|tu vois|você vê) (.+?)(?: on (?:the |this )?(?:page|screen)| на (?:этой )?(?:странице|экране))?$/iu;
const appears = /^(.+?) (?:appears|is visible)(?: on (?:the |this )?(?:page|screen))?$/iu;
const visibleLabel =
  /^(?:(?:the|an?) )?(?:(word|text|phrase|слово|фраз[ау]|текст|la palabra|le mot|a palavra) )?(.+)$/iu;
const widgets = [
  ['Button', /^(?:button|кнопк[ау]|botón|bouton|botão)$/iu],
  ['Hyperlink', /^(?:link|hyperlink|ссылк[ау]|enlace|lien)$/iu],
  ['CheckBox', /^(?:checkbox|флажок|чекбокс|casilla)$/iu],
];
function textCondition(test) {
  const phrase = (present.exec(test) ?? appears.exec(test))?.[1];
  if (!phrase) return null;
  const [, type, value] = visibleLabel.exec(phrase);
  // A named control must exist as a control. A sentence referring to
  // its caption in a document is not evidence that the control appeared.
  const words = value.split(' ');
  const role =
    !type &&
    words.length > 1 &&
    widgets.find(([, re]) => re.test(words[0]) || re.test(words.at(-1)));
  if (role) {
    if (role[1].test(words[0])) words.shift();
    else words.pop();
  }
  const caption = role
    ? words.join(' ').replace(/^(?:named|called|labelled|labeled|с надписью|с названием) /iu, '')
    : value;
  const literal = normalized(unquote(caption));
  if (!literal || literal.length > 100 || /["«»“”]/u.test(literal)) return null;
  if (role) return { area: 'page', relation: 'equals', role: role[0], literal };
  const word = /^(?:word|слово|la palabra|le mot|a palavra)$/iu.test(type);
  return { area: 'page', relation: word ? 'word' : 'contains', literal };
}
const negative =
  /(?:^|\s)(?:not|never|no|\p{L}+n['’]t|не|нет|ни|без|отсутств\p{L}*|kein\p{L}*|nicht|pas|sans|não)(?=\s|$)/iu;
const inclusion =
  /(?:^|\s)(?:contains?|includes?|mentions?|shows?|says?|word|text|содержит|написано|слово|есть|видно|contient|contiene|contém|enthält)(?=\s|$)/iu;
// An identity must appear as a complete segment of the heading or
// active title. Mentions further down the page are not the page identity.
// Only reversible navigation can follow a successfully checked condition.
const identity =
  /^(?:(?:it|this|that) is (?:the |an? )?|(?:it|that)['’]s (?:the |an? )?|(?:там|это|здесь) )([\p{L}\p{M}][\p{L}\p{M} -]{1,78})$/iu;
const qualified =
  /(?:^|\s)(?:and|or|but|и|или|но|then|затем|потом|если|кроме|вижу|есть|see|not|is|has|page|tab|страниц\p{L}*|вкладк\p{L}*|кнопк\p{L}*|button|checked|unchecked|checkbox|флажок|галочк\p{L}*)(?=\s|$)/iu;
const headingPhrase = (name) =>
  typeof name === 'string' &&
  /^[\p{L}\p{M}-]+(?: [\p{L}\p{M}-]+){1,6}$/u.test(name) &&
  !qualified.test(name);

async function headingCondition(name, { model, match, signal }) {
  const predicate = { area: 'heading', literal: normalized(name) };
  if (model && match && /[^\p{Script=Latin} -]/u.test(name)) {
    const reply = await match({ model, test: name, identity: true, signal });
    signal.throwIfAborted();
    if (headingPhrase(reply?.name)) predicate.translated = normalized(reply.name);
  }
  return predicate;
}

export async function compileCondition({ test, model, match, signal }) {
  const source = maskLiterals(test);
  if (/(?:^|\s)(?:or|или|либо|but|но|unless)(?=\s|$)/iu.test(source)) return null;
  // An explicit word such as 'on' is visible text, independent of the
  // current checkbox state.
  const text = textCondition(test);
  if (text?.relation === 'word' && !negative.test(source)) return text;
  const state = controlState(test);
  if (state) return { ...state, literal: normalized(state.literal) };
  if (negative.test(source)) return null;
  const compare = threshold(source);
  if (compare) {
    const literal = await quantityReference({ test, model, signal, match });
    return literal ? { area: 'quantity', literal, ...compare, test } : null;
  }
  if (text) return text;
  const name = identity.exec(test)?.[1];
  if (headingPhrase(name)) return headingCondition(name, { model, match, signal });
  if (!model || !match) return null;
  const plan = await match({ model, test, signal });
  signal.throwIfAborted();
  if (
    !plan ||
    !areas.includes(plan.area) ||
    plan.area === 'unknown' ||
    !relations.includes(plan.relation) ||
    typeof plan.literal !== 'string'
  )
    return null;
  const literal = normalized(plan.literal);
  if (
    plan.area === 'page' &&
    /(?:^|\s)(?:checkbox|switch|check box|флажок|галочк\p{L}*|переключатель|casilla|case|caixa)(?:\s|$)/iu.test(
      source,
    )
  )
    return null;
  if (!literal || literal.length > 100 || !normalized(test).includes(literal)) return null;
  const quoted = test.match(/["«“]([^"»”]+)["»”]/u);
  if (quoted && normalized(quoted[1]) !== literal) return null;
  if (!quoted && plan.relation === 'contains' && !inclusion.test(source)) return null;
  return {
    ...plan,
    literal:
      !quoted && plan.relation === 'contains' ? literal.replace(/^(?:the|an?) /u, '') : literal,
  };
}

function matches(text, { relation, literal }) {
  const value = normalized(text);
  switch (relation) {
    case 'equals':
      return value === literal;
    case 'starts':
      return value.startsWith(literal);
    case 'ends':
      return value.endsWith(literal);
    case 'word':
      // JavaScript \b treats Cyrillic letters as non-word characters.
      return new RegExp(
        '(?<![\\p{L}\\p{M}\\p{N}_])' + RegExp.escape(literal) + '(?![\\p{L}\\p{M}\\p{N}_])',
        'u',
      ).test(value);
    case 'contains':
      return value.includes(literal);
    default:
      return false;
  }
}

export function evidenceFor(view, plan) {
  if (!plan?.literal || view.sensitive || !view.foreground || view.loading) return null;
  const tab = selectedTab(view);
  if (plan.area === 'title') {
    let title = tab;
    if (!title) {
      if (
        view.truncated ||
        view.controls.some((c) => c.role === 'TabItem' && c.selected && !c.webContent)
      )
        return null;
      const documents = view.controls.filter((c) => c.role === 'Document');
      if (documents.length !== 1) return null;
      [title] = documents;
    }
    if (!title?.label || title.truncated) return null;
    return matches(tabTitle(title), plan);
  }
  const inBrowser =
    (!!tab && !tab.tabGroup) || view.controls.some((c) => c.webContent || c.browserTab);
  const items = view.controls.filter(
    (c) =>
      (!inBrowser || c.webContent) &&
      c.role !== 'Document' &&
      c.role !== 'Edit' &&
      c.label &&
      !c.truncated,
  );
  if (plan.area === 'heading') {
    const header = scrollSurface(view)?.scroll > 0 ? null : documentText(view)[0];
    const headings = [tab && !tab.truncated && tabTitle(tab), header].filter(Boolean);
    return (
      headings.some((text) =>
        normalized(text)
          .split(/\s*[,|:;·•—–]\s*/u)
          .some((segment) => segment === plan.literal || segment === plan.translated),
      ) || null
    );
  }
  if (plan.area === 'quantity') {
    if (view.truncated) return null;
    const lines = documentText(view);
    const column = measuredColumn([{ lines }], plan.literal, plan.test);
    if (!column) return null;
    const value = column.items[0].units;
    return plan.relation === 'gt' ? value > plan.units : value < plan.units;
  }
  if (plan.area === 'page')
    return (
      items.some((c) => (!plan.role || c.role === plan.role) && matches(c.label, plan)) || null
    );
  if (view.truncated || (plan.area !== 'checked' && plan.area !== 'unchecked')) return null;
  const fields = view.controls.filter(
    (c) =>
      (!inBrowser || c.webContent) &&
      c.actions?.includes('toggle') &&
      (plan.role ? c.role === plan.role : !c.truncated && normalized(c.label) === plan.literal),
  );
  if (fields.length !== 1 || fields[0].truncated || ![0, 1].includes(fields[0].toggled))
    return null;
  return fields[0].toggled === (plan.area === 'checked' ? 1 : 0);
}

// Present conditions test once. For an explicit future event, only repeat
// the local observation, never the model call or the action.
const rechecks = [80, 160, 320, 500, 500];
export async function checkCondition({
  step,
  view,
  snapshot,
  signal,
  valid,
  model,
  match,
  wait = delay,
}) {
  signal.throwIfAborted();
  if (!valid(view) || !view.foreground || view.sensitive) return { reason: 'changed' };
  if (!snapshot) return { reason: 'conditionUnknown' };
  const page = pageId(view);
  const predicate = await awaitInference(signal, () =>
    compileCondition({ test: step.test, signal, model, match }),
  ).catch(() => {
    signal.throwIfAborted();
    return null;
  });
  signal.throwIfAborted();
  if (!predicate) return { reason: 'conditionUnknown' };
  const deadline = step.wait ? performance.now() + 2000 : Infinity;
  for (let attempt = 0; ; attempt++) {
    if (!valid(view)) return { reason: 'changed' };
    if (performance.now() > deadline) return { reason: 'conditionUnknown' };
    const observed = await snapshot();
    signal.throwIfAborted();
    if (
      !observed ||
      !valid(observed) ||
      page !== pageId(observed) ||
      !observed.foreground ||
      observed.sensitive
    )
      return { reason: 'changed' };
    if (performance.now() > deadline) return { reason: 'conditionUnknown' };
    const evidence = evidenceFor(observed, predicate);
    if (evidence === true) return { view: observed, reason: null };
    const pause = rechecks[attempt];
    if (!step.wait || !pause || performance.now() + pause > deadline)
      return { view: observed, reason: evidence === false ? 'conditionFalse' : 'conditionUnknown' };
    await wait(pause, undefined, { signal });
    signal.throwIfAborted();
  }
}

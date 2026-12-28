// SPDX-License-Identifier: GPL-3.0-only
import { commandBody } from '../command-wording.mjs';
import { fieldMatches, labelKey } from './targets.mjs';
import { unquote } from './literals.mjs';
export { unquote };

// Turn a complete control request into an operation on a label. Role and
// location words outside quotes are qualifiers, never part of a fuzzy match.
const scope =
  /(?:on (?:this|the|the current) page|in (?:this|the current) window|на (?:этой|текущей) странице|в (?:этом|текущем) окне)/iu;
const prefix = new RegExp('^' + scope.source + '[, ]+', 'iu');
const suffix = new RegExp(' ' + scope.source + '$', 'iu');
const states = [
  // Only these verbs can also start a task outside the current form.
  [1, /^(?:turn on|enable|включи|активируй|ativar) /iu, true],
  [0, /^(?:turn off|disable|выключи|отключи) /iu, true],
  [1, /^(?:check|tick|поставь галочку|установи флажок|отметь|marca|cocher|coche|marque) /iu],
  [0, /^(?:uncheck|untick|сними галочку|сними флажок|desmarca|décoche|desmarque) /iu],
];
const press =
  /^(?:click|press|tap|hit|нажми|жми|ткни|pulsa|clique sur|clique em|klicke auf|на́тисни|натисни|点击) /iu;
const operations = [
  [
    'double',
    /^(?:double[ -]click|дважды (?:нажми|щ[её]лкни)|двойной клик|doble clic|double-clique|doppelklick) /iu,
  ],
  ['select', /^(?:select|выбери|selecciona) /iu],
  ['toggle', /^(?:toggle|переключи) /iu],
  ['invoke', press],
  ['invoke', /^(?:open|открой|abre) /iu],
];
// Sequence boundaries must use the very same verbs as the single-action
// parser. Otherwise a second instruction can become the first field's value.
export const controlVerbs = [...states, ...operations]
  .map(([, pattern]) => pattern.source.replace(/^\^/u, '').trimEnd())
  .join('|');

const description =
  /^(?:the |el |la |le |die )?(?:(?:checkbox|check box|switch|(?<button>button|кнопк[ауе])|флажок|чекбокс|галочк[ау]|переключатель|вкладку|casilla|case|caixa) )?(?:(?:labeled|labelled|called|named|с надписью|с названием|под названием) )?/iu;
const role =
  / (?:checkbox|check box|switch|(?<button>button|кнопка)|флажок|чекбокс|переключатель)$/iu;
const enabled =
  /^(?:checked|ticked|on|включ[её]н[аоы]?|отмечен[аоы]?|установлен[аоы]?|marcad[oa]|cochée?|aktiviert)$/iu;
const disabled =
  /^(?:unticked|unchecked|off|выключен[аоы]?|снят[аоы]?|отключ[её]н[аоы]?|desmarcad[oa]|décochée?|deaktiviert)$/iu;
const checkbox =
  /^(?:(?:the )?(?:checkbox|check box|box)|галочк[ау]|флажок|чекбокс|casilla|caixa de seleção)$/iu;
const changeState = (label, desired, quoted = false) =>
  !quoted && checkbox.test(label)
    ? { kind: 'toggle', role: 'CheckBox', desired }
    : { kind: 'toggle', label, desired };

const bareLabel = (s) => s.replace(description, '').replace(role, '').trim();
export const controlLabel = (s) => unquote(bareLabel(s));

// A label being visible and a checkbox having a value are different facts.
// The requested polarity must come from the owner, not the page or model.
const compoundState =
  /(?:^|\s)(?:and|or|but|not|never|no|\p{L}+n['’]t|и|или|либо|но|не|нет|ни|без|если|if|unless|nicht|pas|não)(?=\s|$)/iu;
export function controlState(text) {
  const parsed = /^(.+?) (?:(is not|isn['’]t|не) |(?:is|est|está|ist) )?(\S+)$/iu.exec(text);
  if (!parsed) return null;
  const state = enabled.test(parsed[3]) ? 1 : disabled.test(parsed[3]) ? 0 : null;
  if (state === null) return null;
  // Only an explicit negation attached to a binary state can invert it.
  // Never send a compound predicate to the form matcher as a field name.
  const raw = bareLabel(parsed[1]);
  const label = unquote(raw);
  if (!label || /["«»“”]/u.test(label) || (raw === label && compoundState.test(label))) return null;
  const checked = parsed[2] ? !state : !!state;
  return {
    area: checked ? 'checked' : 'unchecked',
    relation: 'equals',
    literal: label,
    ...(raw === label && checkbox.test(label) && { role: 'CheckBox' }),
  };
}

// A condition on a switch followed by an explicit reference to the same
// switch is an idempotent request. No second target, generalised negation
// or inferred action belongs here.
const switchActions = [
  /^(?:turn it off|uncheck it|disable it|выключи (?:его|е[её])|сними (?:его|е[её]))$/iu,
  /^(?:turn it on|check it|enable it|включи (?:его|е[её])|поставь (?:его|е[её]))$/iu,
];
export function conditionalSwitch(text) {
  const pair =
    /^(?:if|если) ([^,.;!?]{1,120}),?\s+(?:(?:then|то) )?((?:turn |uncheck |check |enable |disable |выключи |включи |сними |поставь ).+)$/iu.exec(
      text.trim().replace(/[.!。！]+$/u, ''),
    );
  if (!pair) return null;
  const guard = controlState(pair[1]);
  const desired = switchActions.findIndex((re) => re.test(pair[2].trim()));
  return guard?.literal && desired === Number(guard.area === 'unchecked')
    ? changeState(guard.literal, desired, /["«“]/u.test(pair[1]))
    : null;
}

export function switchQuestion(text) {
  const state =
    /^(?:(?:tell me|check|verify|confirm) (?:if|whether|that) (?:it is|it['’]s|they are|the (?:box|checkbox|switch) is)|(?:скажи|проверь|подтверди),? что (?:он|она|оно|они|флажок|галочка)) (\S+?)[.!?]*$/iu.exec(
      text,
    )?.[1];
  return !!state && (enabled.test(state) || disabled.test(state));
}

export function controlRequest(text) {
  const instruction = text.replace(prefix, '').replace(suffix, '');
  // ASR often inserts a comma between a checkbox role and its name. Only
  // split after a complete role, never at punctuation inside a label.
  const pause = /^([^,]{1,60}),\s+(.+)$/u.exec(instruction);
  if (pause) {
    const head = pause[1] + ' ';
    const verb = states.find(([, re]) => re.test(head));
    if (verb) {
      const role = head.replace(verb[1], '').trim();
      const label = unquote(pause[2]);
      if ((!role || checkbox.test(role)) && label && label.length <= 100)
        return { kind: 'toggle', label, desired: verb[0] };
    }
  }
  const state = states.find(([, re]) => re.test(instruction));
  const operation = state ?? operations.find(([, re]) => re.test(instruction));
  if (!operation) return null;
  let operand = instruction
    .replace(operation[1], '')
    .replace(/^(?:on|на|в поле|у|sobre|sur|auf) /iu, '');
  // Strip a courtesy qualifier only next to a named UI role. Never
  // shorten arbitrary captions, quoted labels, or text supplied for entry.
  if (state && !/["«»“”]/u.test(operand)) {
    const adjusted = commandBody(operand.replace(/^(?:мне|нам)[, ]+/iu, '')).replace(
      / (?:for me|for us)$/iu,
      '',
    );
    if (adjusted && (checkbox.test(adjusted.split(' ')[0]) || role.test(adjusted)))
      operand = adjusted;
  }
  // The text after a relative clause is still an explicit button label,
  // not a second instruction. Keep the requested caption intact.
  if (operation[0] === 'invoke' && press.test(instruction)) {
    const named =
      /^(?:(?:the|that|ту|эту|la|le) )?(?:button|кнопк[уа]|bouton|botón)[, ]+(?:that (?:says|reads)|где написано|на которой написано|qui (?:dit|indique)|que dice)[: ]+(.{1,100})$/iu.exec(
        operand,
      );
    if (named) return { kind: 'invoke', label: unquote(named[1]), role: 'Button' };
  }
  const label = controlLabel(operand);
  if (!label || label.length > 100) return null;
  if (
    ['select', 'invoke'].includes(operation[0]) &&
    (description.exec(operand)?.groups.button || role.exec(operand)?.groups.button)
  )
    return { kind: 'invoke', label, role: 'Button' };
  return state
    ? changeState(label, state[0], /["«“]/u.test(instruction))
    : { kind: operation[0], label };
}

// A label can also be the name of a browser shortcut. The actual verb
// determines whether a control must exist in the current window.
export function pressedLabel(text) {
  if (!press.test(text)) return;
  return controlRequest(text)?.label;
}

// State verbs can also describe a whole task. Explicit widget, quoted and
// window-scoped requests must stay in the original interaction path.
export function unboundStateChange(text, command, view) {
  if (
    command?.kind !== 'toggle' ||
    !command.label ||
    command.role ||
    command.review ||
    command.semantic ||
    view.modal ||
    view.loading ||
    view.truncated ||
    view.sensitive ||
    !view.foreground
  )
    return false;
  const phrase = text.trim().replace(/[.!?。！？]+$/u, '');
  const state = states.find(([, re, general]) => general && re.test(phrase));
  if (!state || /["«»“”\x60]|['‘][^'’]+['’]/u.test(phrase)) return false;
  const requested = phrase.replace(state[1], '').replace(/^(?:the|el|la|le|die) /iu, '');
  if (
    requested.toLowerCase() !== command.label.toLowerCase() ||
    /^(?:button|switch|toggle|переключатель|кнопк[ау])$/iu.test(requested)
  )
    return false;
  // Use the form's matching rules, including translated aliases. Keep
  // ambiguous matches local too, so another route cannot pick between them.
  const controls = view.controls.filter((c) => c.actions?.includes('toggle'));
  const label = labelKey(command.label);
  if (controls.some((c) => c.truncated) || view.controls.some((c) => labelKey(c.label) === label))
    return false;
  return fieldMatches({ controls }, command).length === 0;
}

// SPDX-License-Identifier: GPL-3.0-only
import { normalizeCardinals } from '../../../integrations/desktop-actions/spoken-numbers.mjs';

// A descriptive match may translate words, but must not silently change a
// numeric identifier (model, episode, year) into a different result.
export function matchesSpokenNumbers(request, candidate) {
  const numbersIn = (text) => normalizeCardinals(text.normalize('NFKC')).match(/\d+/gu) ?? [];
  const required = numbersIn(request).filter((n) => n.length >= 2);
  if (!required.length) return true;
  const found = new Set(numbersIn(candidate ?? ''));
  return required.every((n) => found.has(n));
}
import { followingCommand } from '../renderer/computer-command.mjs';
import { fieldLead, maskLiterals } from './field-commands.mjs';
export { maskLiterals };
import { controlVerbs } from './control-request.mjs';

// Shared ordinal vocabulary for tab positions, repetition and visible text.
// Unknown or out-of-range positions must not silently become the first one.
const numbers = new Map(
  [
    'one first один одна одну первую первый первое первая первой primer primera premier première erste ersten prima primo birinci पहली पहले 一',
    'two second два две вторую второй второе вторая segunda segundo deuxième zweite zweiten dos deux zwei duas dois seconda secondo ikinci दूसरे दूसरी 二 两 兩',
    'three third три третью третий третье третья tercera tercer troisième dritte dritten terceira terceiro tres trois drei três terza terzo üçüncü तीसरा तीसरी तीसरे 三',
    'four fourth четыре четвертую четвертый четвертое четвёртый четвёртое четвёртую четвертая cuarta quatrième quarta quarto vierte vierten dördüncü चौथे चौथी 四',
    'five fifth пять пятую пятый пятое пятая quinta cinquième fünfte fünften quinto beşinci पांचवें पाँचवें पांचवीं 五',
    'six sixth шесть шестую шестой шестое шестая sexta sixième sechste sechsten sesta sesto altıncı छठे छठी 六',
    'seven seventh семь седьмую седьмой седьмое седьмая séptima septième siebte siebten settima settimo yedinci सातवें सातवीं 七',
    'eight eighth восемь восьмую восьмой восьмое восьмая octava huitième achte achten ottava ottavo sekizinci आठवें आठवीं 八',
    'nine ninth девять девятую девятый девятое девятая novena neuvième neunte neunten nona nono dokuzuncu नौवें नौवीं 九',
    'ten tenth десять десятую десятый десятое десятая décima dixième zehnte zehnten decima decimo onuncu दसवें दसवीं 十',
    'eleven eleventh одиннадцать одиннадцатую одиннадцатый одиннадцатое undicesima undicesimo onbirinci ग्यारहवें 十一',
    'twelve twelfth двенадцать двенадцатую двенадцатый двенадцатое dodicesima dodicesimo onikinci बारहवें 十二',
  ].flatMap((line, i) => line.split(' ').map((word) => [word, i + 1])),
);
export function number(word) {
  const n = /^(\d{1,3})(?:st|nd|rd|th|-?ю|-?ую|-?я)?$/u.exec(word);
  if (n) return Number(n[1]);
  const position = numbers.get(word);
  if (position || !word) return position;
  const count = normalizeCardinals(word);
  return /^\d{1,3}$/u.test(count) ? Number(count) : undefined;
}
export const last =
  /^(?:last|последнюю|последняя|последний|последнее|última|dernier|letzte|letzten)$/u;
export const connectors =
  /(?:\s*[,.;!。！、，]+\s*|\s+)(?:(?:and then|and|then|и затем|а затем|а потом|и потом|и|а|потом|затем|далее|после этого|y luego|después|luego|y|et puis|puis|ensuite|et|und dann|dann|und|e depois|depois|e|poi|a potem|następnie|потім)\s+)|\s*[,.;!。！、，]+\s*/iu;

export function clauses(input, finalClause) {
  const parts = [];
  let start = 0;
  for (const join of maskLiterals(input).matchAll(new RegExp(connectors.source, 'giu'))) {
    // A final question can contain commas or words that would introduce
    // actions in another language. Preserve the owner's exact wording.
    if (start && finalClause?.(input.slice(start))) break;
    parts.push(input.slice(start, join.index));
    start = join.index + join[0].length;
  }
  parts.push(input.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}
const additionalAction =
  /(?:delete|move|copy|paste|cut|cancel|change|submit|scroll|switch|stop|pause|read|tell me|show me|verify|confirm|удали|отмени|скопируй|измени|поставь|сними|прокрути|стоп|подожди|покажи|прочитай|скажи|проверь|подтверди)(?:\s|,|$)/iu;
const actionStart = [
  followingCommand.source,
  additionalAction.source,
  '(?:' + fieldLead + '|' + controlVerbs + ')(?:\\s|$)',
].join('|');
export const actionSeparator = new RegExp(
  `(?:${connectors.source}|[?:]\\s*)(?=${actionStart})`,
  'iu',
);

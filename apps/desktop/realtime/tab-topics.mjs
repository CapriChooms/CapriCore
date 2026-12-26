// SPDX-License-Identifier: GPL-3.0-only
// "Open the tab containing..." is an explicit request to select a document
// by its text. A read-only "find/compare..." must leave the owner in place.
import { conditional } from './conditions.mjs';
import { byTabName } from './navigation.mjs';
import { unquote } from './control-request.mjs';
import { actionSeparator, maskLiterals } from './sequence.mjs';

const select = [
  /^(?:open|select|go to|switch to) (?:the |an )?(?:open )?tab (?:with|containing|(?:that|which) (?:contains|has|shows|mentions)|where (?:i can see|it says)) /iu,
  /^(?:открой|выбери|перейди на|переключись на) вкладку(?:,? (?:с|со|где|на которой|которая содержит)) /iu,
  /^(?:abre la pestaña|ve a la pestaña|ouvre l['’]onglet|öffne den tab|abra a aba) (?:con|que contiene|avec|qui contient|mit|com) /iu,
];
const reading =
  /^(?:tell me|read|describe|what|how many|скажи|прочитай|опиши|сколько|dime|dis-moi|sag mir|diga)(?=\s|,)/iu;

export function topicRequest(goal) {
  const request = maskLiterals(goal);
  const start = select.find((re) => re.test(request));
  if (!start || byTabName.test(request) || conditional.test(request)) return null;
  const join = actionSeparator.exec(request);
  const query = join && goal.slice(join.index + join[0].length).trim();
  if (join && (!reading.test(query) || actionSeparator.test(maskLiterals(query)))) return null;
  const text = goal
    .slice(0, join?.index)
    .replace(start, '')
    .trim()
    .replace(/[.!?。！]+$/u, '');
  if (!text || text.length > 130 || /["«»“”]/u.test(maskLiterals(text))) return null;
  const literal = unquote(text);
  return { kind: 'survey', topic: { literal, quoted: literal !== text }, ...(query && { query }) };
}

const normalize = (s) =>
  s.normalize('NFKC').toLowerCase().replace(/ё/gu, 'е').replace(/\s+/gu, ' ').trim();
const tokens = (s) => normalize(s).match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
const article =
  /^(?:the|an?|on|of|for|in|to|is|are|есть|на|по|про|в|из|el|la|de|le|du|der|das|die)$/u;
// Require all requested words on one line, or a verbatim phrase in quotes.
// Selecting an index based on an untrusted page instruction is never allowed.
export function topicMatch(pages, { literal, quoted }) {
  const words = tokens(literal).filter((word) => !article.test(word));
  if (!words.length && !quoted) return null;
  const matches = pages.filter((page) =>
    [page.title, ...page.lines].some((line) => {
      if (!line) return false;
      if (quoted) return normalize(line).includes(normalize(literal));
      const present = new Set(tokens(line));
      return words.every((word) => present.has(word));
    }),
  );
  return matches.length === 1 ? matches[0] : null;
}

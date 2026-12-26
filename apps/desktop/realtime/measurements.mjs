// SPDX-License-Identifier: GPL-3.0-only
import { normalizeCardinals } from '../../../integrations/desktop-actions/spoken-numbers.mjs';
// Align like-for-like quantities by the complete visible label. Ignore
// ranges, repeated labels and ambiguous decimal/thousands formats. Never
// compare two different units just because their numbers have the same rank.
function metrics(lines) {
  const values = new Map();
  for (const raw of lines) {
    for (const part of raw.split(/[·|•;]/u)) {
      const field = part.trim();
      const cell = /^([^\d<>~≈≤≥]*?)([-−+]?\d{1,12}(?:[.,]\d{1,2})?)([^\d<>~≈≤≥]*)$/u.exec(field);
      if (!cell || !/\p{L}/u.test(field)) continue;
      const [, before, value, after] = cell;
      if (/\p{L}$/u.test(before) || /^\p{L}/u.test(after)) continue;
      const label = before + '[?]' + after;
      values.set(label, values.has(label) ? null : value);
    }
  }
  return values;
}

function visibleColumns(pages) {
  if (!pages.length) return [];
  const tables = pages.map((p) => metrics(p.lines));
  const result = [];
  for (const label of tables[0].keys()) {
    const values = tables.map((table) => table.get(label));
    if (!values.every(Boolean)) continue;
    const separators = new Set(values.map((s) => /[.,]/u.exec(s)?.[0]).filter(Boolean));
    if (separators.size > 1) continue;
    // Fixed-point units make common prices and quantities exact.
    const items = values.map((value, j) => ({
      page: pages[j],
      value,
      units: Math.round(Number(value.replace(',', '.').replace('−', '-')) * 100),
    }));
    result.push({ label, items, separator: [...separators][0] });
  }
  return result;
}

// Generic words in the question must never select a column by accident.
const filler = new Set(
  'the on and so if when at in to is this page tab по из за на этом если вкладке странице есть'.split(
    ' ',
  ),
);
// Compare whole words and simple inflections, not arbitrary substrings.
// A generic unit ("items") must not turn a missing "returned items"
// request into a different figure ("sold items").
function terms(s) {
  const tokens =
    s
      .normalize('NFKC')
      .toLowerCase()
      .replaceAll('ё', 'е')
      .match(/[\p{L}\p{M}]{2,}/gu) ?? [];
  return [
    ...new Set(
      tokens
        .filter((w) => !filler.has(w))
        .map((w) => {
          if (/^[a-z]{3,}$/u.test(w))
            return w.replace(/(ch|sh|x|z|ss)es$/u, '$1').replace(/(?<!s)s$/u, '');
          return w.replace(
            /^([а-я]{3,}?)(?:ами|ями|ах|ях|ов|ей|ам|ям|ой|ом|ем|ы|и|а|я|у|ю|е)$/u,
            '$1',
          );
        }),
    ),
  ];
}

export function measuredColumn(pages, subject, goal = '') {
  if (typeof subject !== 'string' || subject.length > 120 || !subject.trim()) return null;
  const columns = visibleColumns(pages);
  const candidates = terms(subject);
  if (!candidates.length) return null;
  const match = columns.filter((c) => {
    const label = terms(c.label);
    return candidates.every((w) => label.includes(w));
  });
  if (match.length) return match.length === 1 ? match[0] : null;
  // When the model translated the noun but the UI uses the owner's
  // language, insist on a unique non-Latin term from the request.
  const source = terms(goal).filter((w) => /[^\p{Script=Latin}]/u.test(w) && w.length >= 3);
  const original = columns.filter((c) => terms(c.label).some((w) => source.includes(w)));
  return original.length === 1 ? original[0] : null;
}

export function readMeasurement(lines, goal) {
  const request =
    /^(?:read|tell me|what is|прочитай|скажи(?: мне)?|назови|какой|какая|какое) (?:(?:the|its|этот|этой) )?([\p{L}\p{M} -]{2,54})[.?!]?$/iu.exec(
      goal.trim(),
    );
  if (!request) return null;
  const column = measuredColumn([{ lines }], request[1]);
  return column ? column.label.replace('[?]', column.items[0].value) : null;
}

export function orderedRows(column, operation) {
  if (!column || !['min', 'max', 'compare'].includes(operation)) return [];
  const order = operation === 'min' ? 1 : -1;
  const sorted = [...column.items].sort((a, b) => order * (a.units - b.units));
  return operation === 'compare' ? sorted : sorted.filter((r) => r.units === sorted[0].units);
}

// Both ordering and thresholds are owner-authored. The model may only
// translate a noun, never choose the operator, number, tab, or outcome.
const highest =
  /(?:^|\s)(?:highest|largest|greatest|most|maximum|biggest|наибольш\p{L}*|максимальн\p{L}*|больше всего|сам\p{L}* (?:высок|больш|дорог)\p{L}*|plus (?:grand|élevé)\p{L}*|mayor|höchst\p{L}*|maior)(?!\p{L})/iu;
const lowest =
  /(?:^|\s)(?:lowest|smallest|least|minimum|cheapest|fewest|минимальн\p{L}*|наименьш\p{L}*|меньше всего|сам\p{L}* (?:низк|мал|деш[её]в)\p{L}*|moins (?:grand|élevé)\p{L}*|menor|niedrigst\p{L}*)(?!\p{L})/iu;
export function ranking(text) {
  const high = highest.test(text),
    low = lowest.test(text);
  return high === low ? null : high ? 'max' : 'min';
}

const boundary =
  /(?:^|\s)(greater than|more than|above|less than|fewer than|below|больше|выше|более|меньше|ниже|менее)\s+(?:чем\s+)?([-−+]?\d{1,12}(?:[.,]\d{1,2})?)(?=\s|$)/iu;
export function threshold(text) {
  const input = normalizeCardinals(text);
  const match = input.match(boundary);
  if (!match || (input.match(/\d+(?:[.,]\d+)?/gu) ?? []).length !== 1) return null;
  const high = /^(?:greater than|more than|above|больше|выше|более)$/iu.test(match[1]);
  return {
    relation: high ? 'gt' : 'lt',
    units: Math.round(Number(match[2].replace(',', '.').replace('−', '-')) * 100),
  };
}
export async function quantityReference({ test, model, signal, match }) {
  if (!model || !match) return null;
  const reply = await match({ test, model, signal, quantity: true });
  signal.throwIfAborted();
  const name = reply?.subject;
  if (typeof name !== 'string' || name.length > 64 || !/^[\p{L}\p{M}][\p{L}\p{M} -]+$/u.test(name))
    return null;
  return name.trim();
}

export async function quantityName(complete, { test, model, signal }) {
  return complete({
    name: 'quantity',
    signal,
    selected: model.name,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['subject'],
      properties: { subject: { type: 'string' } },
    },
    messages: [
      {
        role: 'system',
        content:
          'Extract the one quantity being measured from this request in any language. Return JSON {"subject":"English noun"} with the shortest precise English name for that quantity. Preserve the measured unit, e.g. orders, weight, balance. For most or least expensive use price. If no quantity is clear or there are multiple quantities, return an empty subject. Do not solve, calculate or take actions.',
      },
      { role: 'user', content: JSON.stringify({ request: test }) },
    ],
  });
}

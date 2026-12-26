// SPDX-License-Identifier: GPL-3.0-only
// Only the owner supplies field values. Preserve case, spacing and Unicode
// even when the field label and the app use different languages.
import { prefix } from '../renderer/computer-command.mjs';
import { maskLiterals, unquote } from './literals.mjs';
export { maskLiterals };

const type = /(?:type|enter|(?:введи|впиши|напиши)(?:те)?)/iu;
const field = /(?:in (?:the )?field|в поле)/iu;
export const fieldLead = [
  type.source,
  field.source,
  'set',
  'fill',
  'populate',
  'заполни(?:те)?',
  'установи(?:те)?',
].join('|');
const verbFirst = new RegExp('^' + type.source + ' ' + field.source + ' ', 'iu');
const fieldFirst = new RegExp('^' + field.source + ' ', 'iu');
const verb = new RegExp(' ' + type.source + ' ', 'giu');
const incomplete = new RegExp(' ' + type.source + '$', 'iu');

function assignment(left, right) {
  const name = left
    .trim()
    .replace(/[.!。！]+$/u, '')
    .replace(/^field (?=["«“])/iu, '')
    .replace(/(?<=["»”]) field$/iu, '');
  const raw = right.trim().replace(/(["»”])[.!。！]+$/u, '$1');
  if ([name, raw].some((s) => /^["«“]/u.test(s) && unquote(s) === s)) return null;
  const label = unquote(name),
    text = unquote(raw);
  if (!label || label.length > 100 || /[?？]/u.test(label) || !text.trim() || text.length > 512)
    return null;
  const literalRole = name !== label && /(?:^field\s|\sfield$)/iu.test(label);
  return { kind: 'set', label, text, ...(literalRole && { literalRole: true }) };
}

// An implicit boundary ("in the field Project Name Blue Lake") must match
// exactly one visible label. Never ask a model to guess where a value ends.
function split(input, separators) {
  const variants = [];
  for (const match of maskLiterals(input).matchAll(separators)) {
    if (match.index > 102) break;
    const candidate = assignment(
      input.slice(0, match.index),
      input.slice(match.index + match[0].length),
    );
    if (candidate) variants.push(candidate);
  }
  if (!variants.length) return null;
  return variants.length === 1 ? variants[0] : { kind: 'set', variants };
}
// "And in the field X …" can borrow the preceding write verb. A standalone
// statement or question about a field cannot authorize a write.
export function continuedField(value) {
  const mask = maskLiterals(value);
  if (!fieldFirst.test(mask) || /["«“»”?？]/u.test(mask) || incomplete.test(mask)) return null;
  return split(value.replace(fieldFirst, ''), /\s+/gu);
}
export function fillCommand(value) {
  const input = value
    .trim()
    .replace(prefix, '')
    .replace(/^(?:please|пожалуйста)[, ]+/iu, '');
  const mask = maskLiterals(input);
  if (/["«“»”]/u.test(mask)) return null;
  const english = /^set (?:the )?(?:field )?(.+)$/iu.exec(input)?.[1];
  if (english) return split(english, / to |[=:]\s+/giu);
  if (fieldFirst.test(mask)) return split(input.replace(fieldFirst, ''), verb);
  if (verbFirst.test(mask)) return split(input.replace(verbFirst, ''), /\s+/gu);
  const fill =
    /^(?:fill(?: in| out)?|populate) (?:the )?(?:field )?(.{1,100}?) (?:with|using) (.{1,512})$/diu.exec(
      mask,
    ) ??
    /^(?:заполни|установи)(?:те)? (?:поле )?(.{1,100}?)(?: значением | текстом |[=:]\s+)(.{1,512})$/diu.exec(
      mask,
    );
  if (fill) {
    return assignment(input.slice(...fill.indices[1]), input.slice(...fill.indices[2]));
  }
  const implicit = /^заполни(?:те)? поле (.+)$/iu.exec(input);
  if (implicit) return split(implicit[1], /\s+/gu);
  const typed =
    /^(?:type|enter|(?:введи|впиши|напиши)(?:те)?) (.{1,512}) (?:into |in |в )(?:the |поле )?(.{1,100})$/diu.exec(
      mask,
    );
  if (!typed) return null;
  return assignment(input.slice(...typed.indices[2]), input.slice(...typed.indices[1]));
}

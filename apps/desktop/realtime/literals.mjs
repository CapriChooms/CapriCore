// SPDX-License-Identifier: GPL-3.0-only
// Use one notion of quoted text for parsing clauses, spoken labels and
// model operands. Offsets refer to the unmodified transcript (UTF-16).
const literals = /"[^"]*"|«[^»]*»|“[^”]*”|„[^“]*“|「[^」]*」|『[^』]*』|‘[^’]*’|\x60[^\x60]*\x60/gu;

export function maskLiterals(text) {
  return text.replace(literals, (s) => '…'.repeat(s.length));
}
export function unquote(text) {
  const value = text.trim();
  const first = value.matchAll(literals).next().value;
  return first?.[0] === value ? value.slice(1, -1) : value;
}

// A selected value may be quoted, but taking only part of a quoted
// command or label can change what its owner asked for.
export function wholeLiteral(text, start, end) {
  for (const match of text.matchAll(literals)) {
    const finish = match.index + match[0].length;
    if (end <= match.index) break;
    if (start >= finish) continue;
    if (start === match.index + 1 && end === finish - 1) return true;
    if (start > match.index || end < finish) return false;
  }
  return true;
}

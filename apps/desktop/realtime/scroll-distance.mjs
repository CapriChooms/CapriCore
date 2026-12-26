// SPDX-License-Identifier: GPL-3.0-only
import { number } from './sequence.mjs';

// The same finite set is offered to every interpreter. Neither provider
// output nor translated words can supply a wheel count.
export const scrollIntents = Object.freeze({
  scrollUp: { direction: 'up' },
  scrollDown: { direction: 'down' },
  scrollToTop: { direction: 'up', boundary: true },
  scrollToBottom: { direction: 'down', boundary: true },
  scrollUpSmall: { direction: 'up', small: true },
  scrollDownSmall: { direction: 'down', small: true },
});

export function scrollExtent(text, intent, direction) {
  const { boundary, small } = scrollIntents[intent];
  const sign = direction === 'up' ? 1 : -1;
  // Counts may appear anywhere. Reject ranges, signed or fractional
  // numbers, mixed identifiers and conflicts with a document boundary.
  // An exact count takes precedence over an approximate gesture size.
  const goal = text.normalize('NFKC');
  if (/[+\-−]\s*\d|\d\s*%/u.test(goal)) return null;
  let count;
  for (const token of goal.match(/[\p{L}\p{M}\p{N}_]+/gu) ?? []) {
    const n = number(token);
    if (n === undefined && !/\p{N}/u.test(token)) continue;
    if (!n || n > 10 || count || boundary) return null;
    count = n;
  }
  return boundary
    ? { kind: 'scroll', boundary: true, amount: sign }
    : { kind: 'scroll', amount: sign * (count ?? (small ? 1 : 3)) };
}

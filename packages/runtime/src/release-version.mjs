// SPDX-License-Identifier: GPL-3.0-only
export function parseVersion(tag) {
  const match =
    typeof tag === 'string' &&
    tag.match(
      /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/,
    );
  if (!match || tag.length > 100) throw new Error('Invalid release version');
  const numbers = match.slice(1, 4).map(Number);
  if (numbers.some((n) => !Number.isSafeInteger(n))) throw new Error('Invalid release version');
  const pre = match[4]?.split('.') ?? [];
  if (pre.some((n) => /^\d+$/.test(n) && (n.length > 15 || (n.length > 1 && n[0] === '0'))))
    throw new Error('Invalid release version');
  return { numbers, pre, version: numbers.join('.') };
}
export function compareVersions(a, b) {
  a = parseVersion(a);
  b = parseVersion(b);
  for (let i = 0; i < 3; i++)
    if (a.numbers[i] !== b.numbers[i]) return Math.sign(a.numbers[i] - b.numbers[i]);
  if (!a.pre.length || !b.pre.length) return Math.sign(b.pre.length - a.pre.length);
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    if (a.pre[i] === undefined) return -1;
    if (b.pre[i] === undefined) return 1;
    if (a.pre[i] === b.pre[i]) continue;
    const an = /^\d+$/.test(a.pre[i]),
      bn = /^\d+$/.test(b.pre[i]);
    if (an && bn) return Math.sign(Number(a.pre[i]) - Number(b.pre[i]));
    if (an !== bn) return an ? -1 : 1;
    return a.pre[i] < b.pre[i] ? -1 : 1;
  }
  return 0;
}

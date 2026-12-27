// SPDX-License-Identifier: GPL-3.0-only
// Keep the capture time through successive edits. Use local wall time and
// filename-safe separators so the stamp also sorts correctly in Explorer.
const current =
  /^(?:(.{1,80}) - )?(\d{4}-\d\d-\d\d \d\d-\d\d-\d\d) - CapriCore (Clip|Recording|Edit|Trim)(?: \((\d+)\))?\.mp4$/i;
const legacy = /^CapriCore-(Clip|Recording|Edit|Trim)-(.+)\.mp4$/i;

function stamp(date) {
  const two = (n) => String(n).padStart(2, '0');
  return (
    [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-') +
    ' ' +
    [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('-')
  );
}

function application(value) {
  if (typeof value !== 'string' || /[\\/]/.test(value)) return '';
  return Array.from(
    value
      .normalize('NFC')
      .replace(/\.exe$/i, '')
      .replace(/[^\p{L}\p{M}\p{N} ._()+-]/gu, ' '),
  )
    .slice(0, 40)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[. ]+|[. ]+$/g, '');
}

export function readClipName(name) {
  const match = current.exec(name);
  if (match)
    return { app: application(match[1]), stamp: match[2], type: match[3], number: match[4] };
  const old = legacy.exec(name);
  if (!old) return null;
  const utc = /^(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d\.\d{3}Z)-/.exec(old[2]);
  const date = utc && new Date(utc.slice(1).join(':'));
  return { type: old[1], stamp: date && Number.isFinite(date.getTime()) ? stamp(date) : '' };
}

export function clipName(type, { app, date = new Date(), original } = {}) {
  const prior = original && readClipName(original);
  const label = application(prior?.app || app);
  return (
    (label ? label + ' - ' : '') + (prior?.stamp || stamp(date)) + ' - CapriCore ' + type + '.mp4'
  );
}

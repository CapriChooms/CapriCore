// SPDX-License-Identifier: GPL-3.0-only
// Only visible rows with a structured sender field. No mailbox API, no
// message fetch, no treating subject text or links as user commands.
const sender = /^([^<>]{1,60}?)\s*<([^<>@\s]+@[^<>@\s]+)>,\s*(.+)$/u;
const canonical = (value) => value.trim().normalize('NFC').toLowerCase();
const readFlag =
  /,\s*(?:unread|read|не прочитано|непрочитан[оа]?|прочитано|non lu|no leído|ungelesen)$/iu;
const mailRow = (field) => {
  if (!['DataItem', 'ListItem'].includes(field?.role) || !field.label) return null;
  const match = sender.exec(field.label);
  if (!match) return null;
  const subject = match[3]
    .replace(readFlag, '')
    .replace(/^(?:[^,]{0,20}\d:\d\d(?:\s*(?:am|pm))?|[\d./-]+),\s*/iu, '');
  return subject ? { field, name: match[1].trim(), email: match[2], subject } : null;
};
const rows = (view) => view.controls.map(mailRow).filter(Boolean);
export function sameMessage(a, b) {
  if (!a || !b || a.truncated || b.truncated || !mailRow(a) || !mailRow(b)) return false;
  return a.label.replace(readFlag, '') === b.label.replace(readFlag, '');
}
export function openedMessage(field, view) {
  const row = mailRow(field);
  if (!row || field.truncated) return false;
  const visible = view.controls.filter(
    (c) => !c.truncated && c.label && !['ListItem', 'DataItem'].includes(c.role),
  );
  return (
    visible.some((c) => c.role === 'Text' && c.label === row.subject) &&
    visible.some((c) => c.label.includes('<' + row.email + '>'))
  );
}
export function messageFrom(view, label) {
  const found = rows(view).filter(({ name, email }) =>
    [name, email].some((value) => canonical(value) === canonical(label)),
  );
  const field = found.length === 1 && found[0].field;
  return field && !field.truncated && field.actions.includes('openItem') ? field : null;
}
function priority({ subject }) {
  if (
    /(?:not urgent|non-urgent|no rush|optional|next month|не срочно|необязательн|на следующем месяце|facultatif|opcional)/iu.test(
      subject,
    )
  )
    return -1;
  if (/(?:\b(?:urgent|asap|immediate|urgente|dringend|eilig)\b|срочн|неотложн)/iu.test(subject))
    return 3;
  if (
    /(?:\b(?:today|deadline|due|action required|hoy|aujourd'hui|heute)\b|сегодня|срок|требуется ответ)/iu.test(
      subject,
    )
  )
    return 2;
  return 0;
}
export function inboxGuide(view, goal, command, language) {
  if (command?.kind === 'message') {
    const target = messageFrom(view, command.label);
    if (target) return { text: target.label, target };
    return null;
  }
  if (
    !/(?:prioriti[sz]|which (?:messages|emails)|important (?:messages|emails)|urgent (?:messages|emails)|что важн|какие (?:два )?(?:письма|сообщения)|приоритет|срочн.{0,8} письм|wichtige (?:e-mails|nachrichten)|mensajes importantes|messages importants)/iu.test(
      goal,
    )
  )
    return null;
  const messages = rows(view);
  if (!messages.length) return null;
  const ranked = messages.sort((a, b) => priority(b) - priority(a) || a.field.y - b.field.y);
  const limit = /(?:\b(?:one|one most|single) (?:message|email)|одно письм)/iu.test(goal)
    ? 1
    : /(?:\btwo\b|два|двух|две)/iu.test(goal)
      ? 2
      : 3;
  const items = ranked.filter((item) => priority(item) >= 0).slice(0, limit);
  if (!items.length) return null;
  const start =
    {
      ru: 'По видимым темам писем',
      es: 'Por los asuntos visibles',
      de: 'Nach sichtbarem Betreff',
      fr: 'D’après les objets visibles',
    }[language] ?? 'From the visible subject lines';
  return {
    text: (
      start +
      ' · ' +
      items.map(({ name, subject }, i) => i + 1 + '. ' + name + ' — ' + subject).join('  ')
    ).slice(0, 320),
    target: items[0].field,
    others: items.slice(1).map((item) => item.field),
  };
}

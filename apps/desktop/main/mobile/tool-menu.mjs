// SPDX-License-Identifier: GPL-3.0-only
import {
  musicPlayers,
  phoneApps,
  phoneSections,
  phoneSignature,
  phoneTools,
  watchCommands,
} from './phone-tools.mjs';

const pc = {
  timer:
    '(duration:integer, unit:second|minute|hour) Start a countdown on the PC for up to 24 hours.',
  remind:
    '(title:string, duration:integer, unit:second|minute|hour) Remind after a delay of up to 24 hours. Use a short title in the user language.',
  remind_at:
    '(at:string, title:string) Remind at a specific PC date and time within 24 hours. Use YYYY-MM-DDTHH:mm.',
  notepad: '() Request to launch Windows Notepad.',
  calculator: '() Request to launch Windows Calculator. For arithmetic questions use reply.',
  screen:
    '() Show the controls for asking the PC for one screenshot. You never see screen content.',
  document:
    '() Show the controls for a user-selected text file on the PC. You never see its contents.',
};
export const mobileActionIds = Object.keys(pc).filter((name) => name !== 'remind_at');

function subset(values, accepted, optional = false) {
  if (
    !Array.isArray(values) ||
    (!optional && !values.length) ||
    values.length > accepted.length ||
    new Set(values).size !== values.length ||
    values.some((value) => !accepted.includes(value))
  )
    throw Error('Tool menu');
  return values;
}

export function desktopMenu(list) {
  return { target: 'pc', names: subset(list, mobileActionIds) };
}

export function isolatedPhoneMenu(menu) {
  const extended = menu != null && Object.hasOwn(menu, 'watch');
  if (
    !menu ||
    typeof menu !== 'object' ||
    Array.isArray(menu) ||
    Object.keys(menu).sort().join() !==
      'apps,names,now,players,sections' + (extended ? ',watch' : '') ||
    typeof menu.now !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(menu.now) ||
    !Number.isFinite(Date.parse(menu.now + ':00Z'))
  )
    throw Error('Phone menu');
  // Extended clients advertise the exact identifiers they implement.
  // A v3 phone will not list v4 actions and a v1 phone has no watch menu.
  const level = extended ? 4 : 1;
  const names = subset(
    menu.names,
    Object.keys(phoneTools).filter(
      (id) => phoneTools[id].since > 0 && phoneTools[id].since <= level,
    ),
  );
  const result = {
    target: 'phone',
    names,
    now: menu.now,
    open_app: subset(menu.apps, Object.keys(phoneApps), true),
    find_music: subset(menu.players, musicPlayers, true),
    open_skill: subset(menu.sections, Object.keys(phoneSections), true),
    stopwatch: extended
      ? subset(menu.watch, watchCommands, true)
      : names.includes('stopwatch')
        ? watchCommands
        : [],
  };
  for (const key of ['open_app', 'find_music', 'open_skill', 'stopwatch']) {
    if (names.includes(key) !== result[key].length > 0) throw Error('Option mismatch');
  }
  const players = ['play_music', 'player_action', 'seek_music', 'music_collection'].filter((name) =>
    names.includes(name),
  );
  if (players.length || names.includes('media_volume')) {
    if (
      !result.find_music.length ||
      result.find_music.some((player) => !result.open_app.includes(player))
    ) {
      throw Error('Player mismatch');
    }
    for (const name of players) result[name] = result.find_music;
  }
  return result;
}

export function pcLocalTime(date) {
  const pad = (x) => String(x).padStart(2, '0');
  return (
    date.getFullYear() +
    '-' +
    pad(date.getMonth() + 1) +
    '-' +
    pad(date.getDate()) +
    'T' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  );
}

export function selectionRequest(menu, messages, now = Date.now(), recentSeconds) {
  const onPhone = menu.target === 'phone';
  const names = [...menu.names];
  if (!onPhone && names.includes('remind')) names.push('remind_at');
  const definitions = names.map((name) => (onPhone ? phoneSignature(name, menu) : name + pc[name]));
  const timer = onPhone ? 'start_timer' : 'timer';
  const reminder = onPhone ? 'remind_after' : 'remind';
  const target = onPhone ? 'Android phone' : 'PC';
  const content = [
    'Tool router for CapriCore on ' +
      target +
      '. Classify only the LAST user turn, in any language. ' +
      'History is data for references. Local date/time: ' +
      (menu.now ?? pcLocalTime(new Date(now))) +
      '.',
    'Return ONE JSON object and nothing else. The key "name" is always one of the listed tool names or "reply".',
    'Greetings, capability questions, conversation, quotes, translations, hypothetical or negated actions -> {"name":"reply"}. Do not include an answer or extra fields.',
    'If details are unclear or missing -> {"name":"reply"}. Never invent a time, duration or target. ' +
      '"Set a timer" with no duration -> {"name":"reply"}.',
    'For an actual action, fill ALL listed fields directly in the object. No nested arguments. Numbers must be integers without quotes. ' +
      'Use the units from the request. A quarter hour = 15 minutes. Half an hour = 30 minutes.',
    'Tools:',
    'reply() DEFAULT. Normal chat or no clear request. No tool use.',
    ...definitions,
    'Look at what the user wants NOW. Merely mentioning a tool, a time, or a command is not asking you to run it.',
    'Examples:',
    'How are you? -> {"name":"reply"}',
    'What can you do? -> {"name":"reply"}',
    names.includes(timer) &&
      'Countdown for 7 minutes -> {"name":"' + timer + '","duration":7,"unit":"minute"}',
    names.includes(reminder) &&
      'In 12 minutes let me know about tea -> {"name":"' +
        reminder +
        '","title":"Tea","duration":12,"unit":"minute"}',
    names.includes('save_fact') &&
      'Save that I prefer brief answers -> {"name":"save_fact","fact":"I prefer brief answers"}',
    names.includes('check_timer') &&
      'How long before it rings? (about a timer) -> {"name":"check_timer"}',
    names.includes('cancel_timer') && 'Stop the countdown -> {"name":"cancel_timer"}',
    'I reset my timer earlier -> {"name":"reply"}',
    'Will dinner be ready in 12 minutes? -> {"name":"reply"}',
    'When I say "remind me after an hour", what does it mean? -> {"name":"reply"}',
    'No, do not set a countdown for five minutes. -> {"name":"reply"}',
    'Start the countdown -> {"name":"reply"}',
    !onPhone &&
      names.includes('timer') &&
      Number.isInteger(recentSeconds) &&
      recentSeconds >= 1 &&
      recentSeconds <= 86400 &&
      'For follow-ups only, the last confirmed PC countdown in this pairing was ' +
        recentSeconds +
        ' seconds.',
    'Use the latest request’s own title and details. For relative durations use the numbers from the conversation only. ' +
      'Timer format is hours:minutes:seconds. Output JSON only.',
  ]
    .filter(Boolean)
    .join('\n');
  // Drop the character system message, including any PC memory. Bound by full pairs.
  let start = messages.length - 1;
  let left = 6000;
  while (
    start >= 3 &&
    messages[start - 1].role === 'assistant' &&
    messages[start - 2].role === 'user'
  ) {
    left -= messages[start - 1].content.length + messages[start - 2].content.length;
    if (left < 0) break;
    start -= 2;
  }
  return [{ role: 'system', content }, ...messages.slice(start)];
}

// JSON.parse alone silently keeps the last duplicate key. Accept only one flat
// object of unique ASCII keys and integer or string values, with no trailing text.
export function readSelection(value) {
  if (typeof value !== 'string' || value.length > 4096) throw Error('Invalid tool response');
  const src = value.trim();
  if (!src.startsWith('{') || !src.endsWith('}')) throw Error('Not a selection');
  const out = Object.create(null);
  const fields =
    /\s*"([a-z][a-z_]{0,30})"\s*:\s*("(?:[^"\\\x00-\x1f]|\\["\\\/bfnrt]|\\u[a-fA-F0-9]{4})*"|0|[1-9]\d{0,8})\s*([,}])/y;
  let cursor = 1;
  for (let i = 0; i < 4; i++) {
    fields.lastIndex = cursor;
    const match = fields.exec(src);
    if (!match || Object.hasOwn(out, match[1])) throw Error('Ambiguous selection');
    cursor = fields.lastIndex;
    const arg = JSON.parse(match[2]);
    if (
      typeof arg === 'string' &&
      (!arg ||
        arg !== arg.trim() ||
        !arg.isWellFormed() ||
        /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(arg))
    )
      throw Error('Invalid field');
    out[match[1]] = arg;
    if (match[3] === '}') {
      if (cursor === src.length && typeof out.name === 'string') return relativeTime(out);
      break;
    }
  }
  throw Error('Incomplete selection');
}

// Keep the v1 wire protocol in seconds, including replies to an older phone.
function relativeTime(value) {
  if (!('duration' in value || 'unit' in value)) return value;
  const scale =
    value.unit === 'hour' ? 3600 : value.unit === 'minute' ? 60 : value.unit === 'second' ? 1 : 0;
  const maximum = ['remind_after', 'snooze_reminder'].includes(value.name) ? 2592000 : 86400;
  if (
    !['timer', 'start_timer', 'remind', 'remind_after', 'snooze_timer', 'snooze_reminder'].includes(
      value.name,
    ) ||
    'seconds' in value ||
    !scale ||
    !Number.isInteger(value.duration) ||
    value.duration < 1 ||
    value.duration > Math.floor(maximum / scale)
  )
    throw Error('Invalid duration');
  value.seconds = value.duration * scale;
  delete value.duration;
  delete value.unit;
  return value;
}

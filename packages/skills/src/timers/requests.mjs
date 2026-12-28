// SPDX-License-Identifier: GPL-3.0-only
const amounts = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  одну: 1,
  один: 1,
  одна: 1,
  две: 2,
  два: 2,
  три: 3,
  четыре: 4,
  пять: 5,
  шесть: 6,
  семь: 7,
  восемь: 8,
  девять: 9,
  десять: 10,
  пятнадцать: 15,
  двадцать: 20,
  тридцать: 30,
};
const units = new Map([
  [86400, 'days?|день|дня|дней'],
  [3600, 'hours?|hrs?|h|час|часа|часов'],
  [60, 'minutes?|mins?|m|минут[ауые]?|минут|мин'],
  [1, 'seconds?|secs?|s|секунд[ауые]?|секунд|сек'],
]);
const duration = String.raw`(?<amount>\d{1,8}(?:[.,]\d{1,3})?|${Object.keys(amounts).join('|')})(?:\s*[-‐‑–]\s*|\s*)(?<unit>${[...units.values()].join('|')})`;
const absolute = String.raw`(?<at>\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?)`;
const russianReminder = 'напоминани[ея]|напоминалк[ауи]';
const anotherClockAction = new RegExp(
  String.raw`\s(?:in|через)\s+${duration}[, ]+(?:and|и)\s+(?:(?:set|start|run|cancel|stop|create|schedule)(?:\s+\S+){0,5}\s+(?:timer|countdown|stopwatch|reminder)\b|remind\s+me\b|(?:поставь|включи|запусти|установи|отмени|останови)(?:\s+мне)?\s+(?:таймер|секундомер|${russianReminder})(?=\s|$)|напомни(?=\s|$))`,
  'iu',
);
const request = (source) => new RegExp(`^${source}$`, 'iu');
const reminders = [
  request(`remind me (?:to |about )(?<title>.+?) in ${duration}`),
  request(`remind me in ${duration} (?:to |about )(?<title>.+)`),
  request(
    `(?:set|create|schedule) (?:me )?(?:(?:a|the) )?reminder (?:to |for |about )(?<title>.+?) in ${duration}`,
  ),
  request(
    `(?:set|create|schedule) (?:me )?(?:(?:a|the) )?reminder in ${duration}[, ]+(?:to |for |about )(?<title>.+)`,
  ),
  request(`remind me (?:to |about )(?<title>.+?) at ${absolute}`),
  request(`напомни(?: мне)? через ${duration}[, ]+(?<title>.+)`),
  request(`напомни(?: мне)?[, ]+(?<title>.+?) через ${duration}`),
  request(
    `(?:поставь|создай|установи)(?: мне)? (?:${russianReminder}) через ${duration}[,: ]+(?<title>.+)`,
  ),
];
const timers = [
  request(`(?:set|start|run) (?:me )?(?:(?:a|the) )?(?:countdown|timer)(?: for)? ${duration}`),
  request(`(?:set|start|run) (?:me )?(?:a )?${duration} (?:countdown|timer)`),
  request(`(?:поставь|включи|запусти|установи)(?: мне)? таймер(?: на)? ${duration}`),
];
const stopwatch = request(
  '(?:(?:start|run) (?:(?:a|the) )?stopwatch|(?:запусти|включи) секундомер|засеки(?:те)? время)',
);
const cancellation = request(
  '(?:(?:cancel|stop) (?:(?:the|my) )?(?<english>timer|reminder|stopwatch)|(?:отмени|останови)(?: мой| моё)? (?<russian>таймер|напоминание|секундомер))',
);
const clockKinds = { таймер: 'timer', напоминание: 'reminder', секундомер: 'stopwatch' };
const durationSeconds = ({ amount, unit }) =>
  (amounts[amount.toLowerCase()] ?? Number(amount.replace(',', '.'))) *
  [...units].find(([, expression]) => request(expression).test(unit))[0];

export function normalizeTimeRequest(text) {
  if (typeof text !== 'string' || text.length > 1100 || /[\r\n]/u.test(text)) return null;
  return text
    .normalize('NFKC')
    .trim()
    .replace(
      /^(?:(?:hey|hi|эй)[, ]+)?(?:capri|капри|johnny(?: silverhand)?|джонни(?: сильверхенд)?)[,: ]+/iu,
      '',
    )
    .replace(
      /^(?:(?:can|could|would) you |(?:можешь|можете)[, ]+)?(?:please[, ]+|пожалуйста[, ]+)?/iu,
      '',
    )
    .replace(/[.!?]+$/u, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

const remaining =
  /^(?:(?:(?:how much time|how long) (?:is )?(?:left|remaining) (?:on|for) (?:the|my) timer)|сколько (?:ещ[её] )?(?:времени )?осталось(?: времени)? (?:по|на) таймер[уе])$/u;
const list =
  /^(?:(?:show(?: me)? (?:the )?list of |show(?: me)? |list )(?:my |the )?(?:active )?timers|(?:покажи(?: мне)?|перечисли) (?:список )?(?:активных |активные )?таймер(?:ы|ов))$/u;
const elapsed =
  /^(?:how (?:much time has passed|long has it been)|(?:what is |what's )?the (?:elapsed|stopwatch|timer) time|сколько (?:времени )?прошло|сколько на секундомере|какое время на секундомере)$/u;
const follow = /^(?:and now|what about now|now|а сейчас|и сейчас|а теперь|сейчас|теперь)$/u;

function readMode(phrase) {
  if (!phrase) return null;
  if (remaining.test(phrase)) return 'remaining';
  if (list.test(phrase)) return 'list';
  if (elapsed.test(phrase)) return 'elapsed';
  return follow.test(phrase) ? 'follow' : null;
}

export function clockReadRequest(text) {
  return readMode(normalizeTimeRequest(text)?.toLowerCase());
}

// The composer and the host must agree on complete commands that work
// without inference. Only the live conversation can resolve "and now?".
export function explicitTimeRequest(text) {
  const phrase = normalizeTimeRequest(text);
  if (!phrase) return null;
  const read = readMode(phrase.toLowerCase());
  if (read) return read === 'follow' ? null : { read };
  const command = parseAction(phrase);
  return command ? { command } : null;
}

export function standaloneTimeRequest(text) {
  return explicitTimeRequest(text)?.command ?? null;
}

function parseAction(phrase) {
  if (stopwatch.test(phrase)) return { action: 'stopwatch' };
  const cancelled = cancellation.exec(phrase)?.groups;
  if (cancelled)
    return {
      action: 'cancel',
      kind: cancelled.english?.toLowerCase() ?? clockKinds[cancelled.russian.toLowerCase()],
    };
  for (const pattern of reminders) {
    const data = pattern.exec(phrase)?.groups;
    if (!data) continue;
    // Separate actions still go through the ordinary conversation route.
    const title = data.title.trim();
    if (
      !title ||
      title.length > 1000 ||
      /[;\r\n]|[.!?]\s|(?:,\s*|\s+)(?:and then|then|а затем)\s/iu.test(title) ||
      anotherClockAction.test(title)
    )
      return null;
    return data.at
      ? { action: 'remind', title, at: data.at.replace(' ', 'T').toUpperCase() }
      : { action: 'remind', title, seconds: durationSeconds(data) };
  }
  for (const pattern of timers) {
    const data = pattern.exec(phrase)?.groups;
    if (data) return { action: 'timer', seconds: durationSeconds(data) };
  }
  return null;
}

export function resolveTimeRequest(request, snapshot) {
  if (request.action !== 'cancel') return request;
  const targets = snapshot.filter(
    ({ kind, state }) => kind === request.kind && ['running', 'paused', 'due'].includes(state),
  );
  return targets.length === 1 ? { action: 'cancel', id: targets[0].id } : null;
}

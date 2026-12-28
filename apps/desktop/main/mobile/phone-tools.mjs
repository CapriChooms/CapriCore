// SPDX-License-Identifier: GPL-3.0-only
// The phone model and the isolated PC model see the same descriptions and
// parameter types. Android generates its typed builders from this file. Only
// identifiers, never descriptions, are accepted from the paired client.
export const phoneSections = {
  microphone: 'dictation',
  voice: 'spoken replies',
  reasoning: 'thinking effort',
  dialogue: 'saved chat facts',
  initiative: 'check-ins and quiet hours',
  calls: 'voice conversation with Capri',
  'web-search': 'web search preferences',
  time: 'timer list, reminders, stopwatch',
  calculator: 'calculator and unit conversion',
  applications: 'app access and nicknames',
  computer: 'Android controls and links',
  attachments: 'attach photos or a document',
  files: 'file picker',
  knowledge: 'search local folders',
  'private-memory': 'locked notes',
  coding: 'review or save code',
  workflows: 'routines',
  'user-tools': 'custom commands',
  clipping: 'record a screen video',
  screen: 'take one screenshot',
  chess: 'chessboard',
  spotify: 'Spotify',
  'youtube-music': 'YouTube Music',
  music: 'dance to music',
  'avatar-skill': 'touch reactions',
  mobile: 'pair a PC',
  telegram: 'share via Telegram',
  discord: 'share via Discord',
};

export const phoneApps = {
  clock: '',
  calendar: '',
  camera: '',
  settings: 'Android system settings only',
  spotify: '',
  music: 'YouTube Music',
  youtube: '',
};
export const watchCommands = ['start', 'pause', 'read', 'reset'];
export const musicPlayers = ['music', 'spotify'];

const text = (length) => ({ length });
const count = (max) => ({ min: 1, max });
const select = (options, hints = {}) => ({ options, hints });
const tool = (description, fields = {}, since = 1) => ({ description, fields, since });

// since = 0 for direct requests only. A paired PC never receives a model web search grant.
export const phoneTools = {
  calculate: tool(
    'Evaluate math or convert units, e.g. sqrt(49)+3 or 2 km to m. For date arithmetic use date(2024-02-28; +2d) or date(2024-02-28; 2024-03-01); for bit operations use bits8(0xff & 15), bits16, bits32 or bits64.',
    { expression: text(128) },
  ),
  chess_hint: tool(
    'Show a private offline suggestion for the current chessboard in CapriCore. For reviewing games only. Never moves a piece or sends a position.',
    {},
    4,
  ),
  find_file: tool(
    'Show files by name in a folder the owner selected on this phone. No paths. The owner chooses any further action. No names or contents are returned to you.',
    { query: text(128) },
    4,
  ),
  find_documents: tool(
    'Search names and text inside user-selected phone folders. Use short keywords, never a path. Results are reviewed locally and are not returned to you.',
    { query: text(160) },
    4,
  ),
  find_saved_facts: tool(
    'Filter saved conversation facts locally on the phone for review, correction or deletion. Use a short keyword. Never claim access to matches or locked notes.',
    { query: text(100) },
    4,
  ),
  find_in_code: tool(
    'Find literal text in the open code draft on the phone. Do not supply a path. Results remain local.',
    { query: text(120) },
    4,
  ),
  search_web: tool(
    'Look up current public information. Omit private data, names from memory and credentials.',
    { query: text(350) },
    0,
  ),
  start_timer: tool(
    'Countdown for a specified duration up to 24 h. Use the same unit. If there is no duration, ask the user instead.',
    { seconds: count(86400) },
  ),
  remind_after: tool(
    "Remind after an explicit delay up to 30 days such as 'in 15 minutes'. For a clock time use remind_at. Title in the user's language.",
    { title: text(160), seconds: count(30 * 24 * 3600) },
  ),
  remind_at: tool(
    "Remind at a clock time such as 'tomorrow at noon'. Use local YYYY-MM-DDTHH:mm. Title in the user's language.",
    { at: text(16), title: text(160) },
  ),
  stopwatch: tool(
    'Only if asked to operate the stopwatch to track elapsed time. Never use for a fixed duration.',
    { action: select(watchCommands) },
  ),
  check_timer: tool(
    'Check whether a phone timer is active or show the actual time left. Never guess from chat history.',
    {},
    2,
  ),
  pause_timer: tool(
    'Pause a running phone countdown without losing the remaining time. The user picks which one.',
    {},
    3,
  ),
  resume_timer: tool(
    'Continue a paused phone countdown from the time left. The user picks which one.',
    {},
    3,
  ),
  snooze_timer: tool(
    'Reschedule one active phone countdown to ring this many seconds from now. The user picks it. Only for explicit rescheduling, up to 24 h.',
    { seconds: count(86400) },
    4,
  ),
  snooze_reminder: tool(
    'Reschedule one existing phone reminder to this many seconds from now. The user picks it. Only for explicit rescheduling, up to 30 days.',
    { seconds: count(30 * 24 * 3600) },
    4,
  ),
  cancel_timer: tool(
    'Ask the user which phone countdown to stop. Only on a request to cancel.',
    {},
    2,
  ),
  cancel_reminder: tool(
    'Ask the user which phone reminder to cancel. Only on a request to cancel.',
    {},
    2,
  ),
  calendar_draft: tool(
    'Prepare an event in Calendar starting this many minutes from now. The user saves it.',
    { title: text(160), minutes: count(43200) },
  ),
  save_fact: tool('Propose saving a short fact on this phone only when asked to remember it.', {
    fact: text(512),
  }),
  open_app: tool('Launch an allowed external app.', {
    app: select(Object.keys(phoneApps), phoneApps),
  }),
  avatar_action: tool(
    'Move the visible avatar on the phone or wave only when directly asked. Never for a greeting, a question about abilities, device sleep or instructions to another person.',
    {
      action: {
        values: [
          'wave',
          'center',
          'stand',
          'sit',
          'sleep',
          'crouch',
          'left',
          'right',
          'ceiling',
          'upside_down',
        ],
      },
    },
    3,
  ),
  avatar_performance: tool(
    'Play a visual trick on the avatar only if directly requested. mime_* imitates a search field. Never search, scan real data, play audio or operate other apps with this.',
    {
      action: {
        values: [
          'pull_up',
          'catch_chip',
          'wrist_scan',
          'keytar',
          'lean',
          'peek',
          'mime_read',
          'mime_tap',
          'mime_search',
          'perch',
          'point',
        ],
      },
    },
    4,
  ),
  android_settings: tool(
    'Show a specific Android settings screen on request. Only the user changes settings.',
    {
      panel: {
        values: [
          'wifi',
          'bluetooth',
          'sound',
          'display',
          'storage',
          'language',
          'keyboard',
          'battery',
          'notifications',
        ],
      },
    },
    3,
  ),
  system_panel: tool(
    'Show Android controls. The owner makes the change. Use internet or volume for a compact system panel.',
    {
      panel: {
        values: [
          'internet',
          'volume',
          'location',
          'date_time',
          'accessibility',
          'apps',
          'default_apps',
          'nfc',
        ],
      },
    },
    4,
  ),
  phone_draft: tool(
    'Prepare an Android action. dial: ONLY a phone number copied from the last user turn. sms or email: message body without recipients. contact: new contact name. map: place or address. Never sends or calls.',
    { action: { values: ['dial', 'sms', 'email', 'contact', 'map'] }, value: text(800) },
    4,
  ),
  clock_alarm: tool(
    'Set a one-time wake-up alarm in Android Clock for the next occurrence of a specific time. Local HH:mm in 24-hour format. Not for durations, dates or reminders.',
    { at: text(5) },
    4,
  ),
  open_shortcut: tool(
    'Open an installed Android app or saved shortcut by its name copied from the user message. Never guess a package or URL.',
    { label: text(80) },
  ),
  find_music: tool('Search for a song, artist, album or playlist without autoplay.', {
    app: select(musicPlayers, phoneApps),
    query: text(200),
  }),
  play_music: tool(
    'Request playback of a named song, artist, album or playlist. Use the title and artist or a music link supplied by the user.',
    { app: select(musicPlayers, phoneApps), query: text(200) },
    3,
  ),
  media_volume: tool(
    'Change Android media volume for all players, in percent. Only on explicit request. Use raise/lower for relative changes.',
    { mode: { values: ['set', 'raise', 'lower'] }, percent: { min: 0, max: 100 } },
    3,
  ),
  music_collection: tool(
    'Show the user their liked songs, playlists or albums in the requested music service.',
    { app: select(musicPlayers, phoneApps), section: { values: ['liked', 'playlists', 'albums'] } },
    4,
  ),
  player_action: tool(
    'Control a specific named Android player. Never switch apps to complete a request. status shows playback state on the phone.',
    {
      app: select(musicPlayers, phoneApps),
      command: { values: ['play', 'pause', 'next', 'previous', 'back_15', 'forward_15', 'status'] },
    },
    4,
  ),
  seek_music: tool(
    'Seek to an absolute position in the current item of a named player. Zero is the start.',
    { app: select(musicPlayers, phoneApps), position_seconds: { min: 0, max: 86400 } },
    4,
  ),
  media_key: tool('Control the active Android media player only when no player is named.', {
    command: { values: ['play', 'pause', 'next', 'previous'] },
  }),
  open_search: tool(
    'Open Android search only on request to search online. No results return to you.',
    { query: text(350) },
  ),
  telegram_draft: tool(
    'Prepare a text to share in Telegram when the user supplies a message or topic. Body only, in their language. The user chooses recipients and sends.',
    { text: text(1200) },
    2,
  ),
  discord_draft: tool(
    'Prepare a text to share in Discord when the user supplies a message or topic. Body only, in their language. The user chooses recipients and sends.',
    { text: text(1200) },
    2,
  ),
  review_workflow: tool(
    'Let the user choose and review a saved multi-step routine before running it. No steps are generated by you.',
    {},
    2,
  ),
  review_shortcut: tool(
    'Let the user choose a saved custom command and enter its value on the phone. For user tools, not installed apps.',
    {},
    2,
  ),
  open_skill: tool(
    'Open a CapriCore skill or its settings on request. The user completes the task. Prefer a specific tool for direct actions.',
    { section: select(Object.keys(phoneSections), phoneSections) },
  ),
};

export function phoneSignature(name, menu) {
  const { fields, description } = phoneTools[name];
  const hints = [],
    signature = [];
  for (const [key, spec] of Object.entries(fields)) {
    if (spec.options) {
      const options = menu[name];
      signature.push(key + ':' + options.join('|'));
      for (const id of options) if (spec.hints[id]) hints.push(id + ' = ' + spec.hints[id]);
    } else if (spec.values) signature.push(key + ':' + spec.values.join('|'));
    else if (spec.min !== undefined) {
      const range = ':integer(' + spec.min + '..' + spec.max + ')';
      if (key === 'seconds') signature.push('duration' + range, 'unit:second|minute|hour');
      else signature.push(key + range);
    } else signature.push(key + ':string');
  }
  return (
    name +
    '(' +
    signature.join(', ') +
    ') ' +
    description +
    (hints.length ? ' ' + hints.join(', ') + '.' : '')
  );
}

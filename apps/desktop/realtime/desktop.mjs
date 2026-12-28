// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import { DEFAULT_BROWSER } from '../browser-identity.mjs';
import { youtubeMusicHomeDestination } from '../browser-search-state.mjs';
import { exactApplications } from '../application-target.mjs';
import {
  knownApplication,
  nativeAppNames,
  resolveApplicationNames,
} from '../known-applications.mjs';
import { requestText } from '../renderer/computer-command.mjs';
import { receipt } from './instant.mjs';
import { commandBody } from './commands.mjs';
import { message } from './messages.mjs';

export const spokenRequest = (text) =>
  requestText(String(text).replace(/^\s*(?:(?:uh+|um+|эм+|э+)[,\s]+)+/iu, ''))
    .replace(/^(?:never mind|nevermind|неважно|не важно)[,.;!]\s+(?:now |теперь )?(?=\S)/iu, '')
    .replace(
      /^(open|launch|start|запусти|открой|close|закрой|сверни|разверни)[, ]+(?:(?:uh+|um+|эм+|э+|please|пожалуйста)[, ]+)*/iu,
      '$1 ',
    )
    .replace(/[.!?。！？]+$/u, '')
    .trim();

export function startDesktopRequest(text) {
  if (typeof text !== 'string' || text.length > 160 || /[\p{Cc}\p{Cf}]/u.test(text)) return false;
  const key = spokenRequest(text)
    .replace(/\s+/gu, ' ')
    .replace(/[, ]+(?:please|пожалуйста)$/iu, '');
  return /^(?:(?:start|enable|activate|actuate|turn on|switch on) (?:the )?(?:(?:real[ -]?time|live|voice|hands[ -]?free) (?:computer |desktop |pc )?|(?:computer|desktop|pc) )control(?: mode)?|(?:включи|запусти|активируй|начни) (?:режим )?(?:(?:голосовое|голосового|прямого|прямое|живое) )?управлени[ея](?: (?:компьютером|пк))?(?: в реальном времени| голосом)?|(?:включи|запусти) (?:режим )?реал[ -]?тайм|inicia el control en tiempo real|active le contrôle en temps réel|starte die echtzeitsteuerung|ativar controle em tempo real)$/iu.test(
    key,
  );
}

// Only an entire hostname, never a path, argument, local address or custom
// protocol. Keep spoken dots between labels and preserve the usual aliases.
function spokenSite(name) {
  if (!name || name.length > 100) return;
  const host = name
    .toLowerCase()
    .replace(/^(?:website |site |сайт |el sitio |le site |https:\/\/)/u, '')
    .replace(/\s+(?:dot|точка|punto|point|punkt|ponto)\s+|\s*\.\s*/gu, '.')
    .replace(/\.ру$/u, '.ru')
    .replace(/\.ком$/u, '.com');
  if (
    !/\.(?:com|org|net|edu|gov|io|dev|ai|app|info|me|co|ru|de|es|fr|it|uk|br|jp|ca|us|in|au|pl|nl|ua|tv|gg|cloud)$/u.test(
      host,
    )
  )
    return;
  if (!host.split('.').every((label) => /^(?!xn--)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(label)))
    return;
  return { url: 'https://' + host + '/' };
}

// ASR can merge the verb into a hostname or transliterate an address.
// Never strip a possible prefix or hand a guessed domain to a planner.
export function uncertainSite(goal, command) {
  if (!command) return !!spokenSite(goal);
  if (command.kind !== 'invoke') return false;
  return /^(?:(?:website|site|сайт|el sitio|le site) [\p{L}\d.-]+(?:\s*\.\s*| (?:dot|точка|punto|point|punkt|ponto) )\p{L}{2,12}|[\p{L}\d.-]+ (?:dot|точка|punto|point|punkt|ponto) \p{L}{2,12})$/iu.test(
    command.label,
  );
}

// Public home pages only. Match the entire owner-supplied service name,
// never a model-generated address or a prefix of a longer workflow.
const serviceHomes = new Map([
  ['googletranslate', 'translate.google.com'],
  ['googleпереводчик', 'translate.google.com'],
  ['гуглпереводчик', 'translate.google.com'],
  ['googledrive', 'drive.google.com'],
  ['googledocs', 'docs.google.com'],
  ['googlemaps', 'maps.google.com'],
  ['googlecalendar', 'calendar.google.com'],
  ['googlesheets', 'sheets.google.com'],
]);
const destinations = [
  [
    /^(?:my |the )?(?:mail|e-?mail|inbox|mailbox)$|^(?:(?:мою |мне )?(?:электронную )?почту|почтовый ящик|входящие|el correo|mon courrier|meine mails|meu e-mail)$/iu,
    { mail: true },
  ],
  [
    /^(?:gmail|g[ -]mail|google mail|gmail inbox|джи[ -]?мейл|джимейл|гугл почту|почту гугл)$/iu,
    { url: 'https://mail.google.com/' },
  ],
  [
    /^(?:(?:yandex|яндекс)[ .-]?(?:mail|почт[ау]|inbox)|(?:почт[ау]|mail|inbox) (?:(?:on|на|в) )?(?:yandex|яндекс[ае]?))$/iu,
    { url: 'https://mail.yandex.ru/' },
  ],
  [/^(?:mail\.ru|почту майл ру)$/iu, { url: 'https://e.mail.ru/' }],
  [/^(?:outlook online|outlook web)$/iu, { url: 'https://outlook.live.com/mail/' }],
  [/^(?:youtube|you tube|ютуб|ютьюб)$/iu, { url: 'https://www.youtube.com/' }],
];

export function applicationAliases(name) {
  return knownApplication(name)?.aliases ?? [];
}
// Speech recognition can change word spacing without changing an app
// name. Preserve punctuation and qualifiers that distinguish two titles.
export const applicationNameKey = (name) =>
  name.normalize('NFKC').toLowerCase().replaceAll(' ', '');
export function namedDestination(name) {
  const client = knownApplication(name);
  if (client) return { queries: client.queries };
  const service = serviceHomes.get(applicationNameKey(name));
  if (service) return { url: 'https://' + service + '/' };
  const music = youtubeMusicHomeDestination('open ' + name);
  if (music) return { url: music };
  return destinations.find(([pattern]) => pattern.test(name))?.[1] ?? spokenSite(name);
}
// Only strip trailing courtesy from app/window requests, never dictated
// text or a phrase the owner wants to search for.
export function lifecycleBody(goal) {
  return commandBody(spokenRequest(goal).replace(/\s+/gu, ' ')).replace(/[, ]+for me$/iu, '');
}
// Lifecycle verbs use the same inventory for window operations and for
// detecting a clipped onset. A suffix shared by opposing verbs is never
// evidence to launch (or close) the app the recognizer did capture.
const verbs = {
  launch: ['open', 'launch', 'start', 'открой', 'запусти', 'abre', 'ouvre', 'öffne', 'abra'],
  close: ['close', 'закрой', 'закрыть', 'ferme', 'cierra', 'fechar', 'feche', 'schließe', 'chiudi'],
  minimize: [
    'minimize',
    'minimise',
    'roll up',
    'сверни',
    'свернуть',
    'minimiza',
    'réduis',
    'minimiere',
  ],
  maximize: ['maximize', 'maximise', 'разверни', 'развернуть', 'maximiza', 'agrandis', 'maximiere'],
  restore: ['restore', 'восстанови', 'restaura', 'rétablis'],
};
const verbPattern = (words) => words.map((word) => RegExp.escape(word)).join('|');
export const windowOperations = Object.entries(verbs)
  .filter(([operation]) => operation !== 'launch')
  .map(([operation, words]) => [operation, new RegExp('^(?:' + verbPattern(words) + ') +', 'iu')]);
const destinationPattern = new RegExp(
  '^(?:(?<launch>' +
    verbPattern(verbs.launch) +
    ')|switch to|go to|bring up|(?:зайди|перейди|переключись) (?:в|на))[, ]+(?<target>.{1,80})$',
  'iu',
);
const clipped = new Set();
for (const word of verbs.launch) {
  for (let at = 1; at <= word.length - 3; at++) {
    const tail = word.slice(at);
    if (verbs.close.some((other) => other.endsWith(tail))) clipped.add(tail);
  }
}

// A caption on its own can be the remainder of either "open" or "close".
// Look up only whole names already in memory, never discover apps here.
export function missingAppAction(goal, applications, target) {
  const request = lifecycleBody(goal);
  if (!request || request.length > 100) return false;
  const [first, rest] = request.toLowerCase().split(/[, ]+/u, 2);
  if (rest && clipped.has(first)) return true;
  if (namedDestination(request)) return true;
  const key = applicationNameKey(request);
  if (target && applicationNameKey(target) === key) return true;
  return !!applications
    ?.availableApps?.()
    ?.some((app) => app.launch && app.name && applicationNameKey(app.name) === key);
}

// Preserve the distinction between launching an application and navigating
// to a destination. Each platform still verifies the exact app in its catalog.
export function desktopTarget(goal) {
  const request = lifecycleBody(goal);
  const match = destinationPattern.exec(request);
  if (!match) return;
  const operand = match.groups.target;
  const name = (/^open /iu.test(request) ? operand.replace(/^up /iu, '') : operand)
    .replace(/^(?:for me|мне)[, ]+/iu, '')
    .replace(/^(?:please|пожалуйста)[, ]+/iu, '')
    .replace(/^(?:the|my|мою|мне) /iu, '');
  const label = name.replace(
    /^(?:app|application|приложение|la aplicación|l['’]application|o aplicativo|die app)[, ]+| (?:app|application)$/giu,
    '',
  );
  return { request, operand, name, label, launch: !!match.groups.launch };
}
export function desktopDestination(goal, applications) {
  const target = desktopTarget(goal);
  if (!target) return;
  const { request, name, label } = target;
  const known = namedDestination(name);
  if (known) return known;
  if (target.launch) {
    const app = label !== name && knownApplication(label);
    if (app) return { queries: app.queries };
    const native = nativeAppNames.find(
      (candidate) => applicationNameKey(candidate) === applicationNameKey(label),
    );
    if (native) return { queries: [native] };
  }
  if (!applications?.availableApps) return;
  // Only a literal launch request for an already-known app. Ignore paths,
  // arguments, partial titles, and page controls. Recheck capability at launch.
  if (
    !/^(?:launch|start|запусти|open|открой|abre la aplicación|ouvre l['’]application|abra o aplicativo|öffne die app) /iu.test(
      request,
    )
  )
    return;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} +#-]{1,59}$/u.test(label)) return;
  const matches = exactApplications(applications.availableApps(), label);
  if (
    matches.length === 1 &&
    matches[0].launch === true &&
    matches[0].name &&
    applicationNameKey(matches[0].name) === applicationNameKey(label)
  )
    return { queries: [matches[0].name] };
}

export async function launchDestination(
  destination,
  { applications, signal, validate, language, waitForSpeech, onWindow, onAction },
) {
  const guard = () => {
    signal.throwIfAborted();
    validate();
  };
  guard();
  let { url, queries } = destination;
  if (destination.mail) {
    // Use a registered mail reader if possible. mailto: would compose a new
    // message instead of opening the inbox.
    queries = ['Outlook', 'Thunderbird', 'Microsoft Outlook', 'Почта', 'Mail'];
  }
  const matches = await resolveApplicationNames(applications, queries ?? [], signal);
  guard();
  if (matches.length > 1) return receiptWithMessage('chooseApp', language);
  const [app] = matches;
  if (!app && destination.mail) url = 'https://mail.google.com/';
  if (!app && !url) return { ...receiptWithMessage('missingApp', language), missing: true };
  // A proposal can enter the queue more than once. Only a delivered
  // operation spends the step, never a lookup or a cancelled preflight.
  let recorded = false;
  const delivered = () => {
    if (recorded) return;
    recorded = true;
    onAction?.();
  };
  const beforeInput = async (current) => {
    await waitForSpeech?.(current);
    current.throwIfAborted();
    guard();
    return delivered;
  };
  await beforeInput(signal);
  const result = await applications.execute(
    randomUUID(),
    app ? { action: 'launch', appId: app.id } : { action: 'open_url', query: DEFAULT_BROWSER, url },
    {
      realtime: true,
      beforeInput,
      propose: async (proposal) => {
        await beforeInput(signal);
        return proposal.execute();
      },
    },
    signal,
  );
  // Some catalogs return a receipt directly, without a queued operation.
  if (
    result?.ok === true &&
    !result.needsWindow &&
    !result.needsApproval &&
    result.inputPerformed !== false
  )
    delivered();
  guard();
  return launchReceipt(result, language, destination.mail, app && onWindow);
}

// A native launch can start a process without bringing its window forward.
// Use the same evidence for shortcuts, named app plans and explicit paths.
export function launchReceipt(result, language, mail = false, onWindow) {
  if (result?.needsWindow) return receiptWithMessage('chooseApp', language);
  if (result?.ok !== true || result.needsApproval || result.inputPerformed === false)
    return receipt('uncertain', language, 1);
  if (result.windowVerified === true) {
    // Keep an identified window available for a follow-up focus request
    // even if the OS denied bringing it forward on the first attempt.
    onWindow?.(result);
    if (result.focused === false) return receiptWithMessage('notFocused', language, 1);
    if (result.maximized === false) return receiptWithMessage('notMaximized', language, 1);
    return receipt('success', language, 1, true);
  }
  if (result.launched) return receiptWithMessage('launchRequested', language, 1);
  if (result.navigationRequested)
    return receiptWithMessage(mail ? 'mailRequested' : 'navigationRequested', language, 1);
  return receipt('uncertain', language, 1);
}
function receiptWithMessage(code, language, steps = 0) {
  return { ...receipt(code, language, steps), summary: message(code, language) };
}

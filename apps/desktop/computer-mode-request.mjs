// SPDX-License-Identifier: GPL-3.0-only
import { commandBody } from './command-wording.mjs';
import {
  playerMention,
  playerCandidate,
  playbackPhrase,
  indefiniteTrack,
  cleanTrack,
} from './music-wording.mjs';
import { cyberpunkSteamLaunch } from './steam-game-launch.mjs';
import { edgerunnersTeaserRequest } from './edgerunners-teaser.mjs';
import { callTaskRequest } from './call-computer-task.mjs';
import {
  explicitBrowserDestination,
  ownerYouTubeRequest,
  youtubeHomeDestination,
  youtubeMusicHomeDestination,
} from './browser-search-state.mjs';
import { steamGameCommand } from './steam-task-state.mjs';
import {
  action,
  chainSeparator,
  computerTaskCommand,
  enable,
  englishMode,
  mode,
  ownerExecutableLaunch,
  personalComputer,
  personalComputerCommand,
  prefix,
  recoveredMode,
  requestText,
  trailing,
  using,
} from './renderer/computer-command.mjs';

export { computerTaskCommand, ownerExecutableLaunch };

// Recognize owner wording so the model can be offered the appropriate tools.
const accessStatusQuestions = [
  new RegExp(
    String.raw`^(?:(?:do you (?:currently )?have|have you got) (?:${englishMode})|is (?:the )?${englishMode}(?: (?:enabled|active|on))?)[.?]*$`,
    'iu',
  ),
  /^(?:(?:voc[eê] |tu )?(?:tem|tens|est[aá] com)|(?:me (?:diz|diga)|pode me dizer) se (?:voc[eê] )?tem) acesso (?:total|completo) (?:ao(?: meu| seu)?|à(?: minha| sua)?) (?:computador|pc|m[aá]quina)[.?]*$/iu,
  /^(?:у тебя (?:сейчас )?есть полный доступ|есть ли у тебя (?:сейчас )?полный доступ) к (?:(?:моему|этому) )?(?:компьютеру|пк)[.?]*$/iu,
];

export function computerAccessStatusQuestion(text) {
  const request = text.normalize('NFKC').trim().replace(prefix, '').replace(/\s+/gu, ' ');
  return accessStatusQuestions.some((pattern) => pattern.test(request));
}

const disable = new RegExp(
  String.raw`^(?:disable|deactivate|turn\s+off|revoke|отключи(?:ть)?|выключи(?:ть)?|отзови)\s+(?:the\s+)?${mode}(?=$|[\s,.:;!?])`,
  'iu',
);
const mention = new RegExp(String.raw`(?:^|\s)${mode}(?=$|[\s,.:;!?])`, 'iu');
const spanishMode = String.raw`(?:control|acceso) (?:total|completo) (?:del?|al?|sobre) (?:(?:el|la|mi|tu) )?(?:ordenador|computadora?|equipo|pc)`;
const settingId = String.raw`(?:fullComputerAccess?|"fullComputerAccess?"|“fullComputerAccess?”|«fullComputerAccess?»)`;
const spanishModeChange = new RegExp(
  String.raw`^[¿¡]?\s*(?:por favor[,\s]+)?(?:(?:puedes|podr[ií]as)\s+)?(?:(?<enable>activ(?:a|ar)|habilit(?:a|ar)|enciende|encender)|desactiv(?:a|ar)|deshabilit(?:a|ar)|apaga|apagar|revoc(?:a|ar))\s+(?:el\s+)?(?:${spanishMode}|${settingId})(?:\s+para (?:empezar|comenzar))?(?:,?\s+por favor)?[.!?\s]*$`,
  'iu',
);
const accessTask =
  /(?:^|[\s,])(?:use|using|with)\s+(?:uh\s+)?(?:(?:my|your|the)\s+)?computer\s+access(?=\s|[.!?,]|$)/iu;
const taskCommand =
  /^(?:open|launch|start|search|find|google|use|открой|открыть|запусти|запустить|найди|найти|поищи|используй)(?=\s)/iu;
const openReference =
  /^(?:(?:and\s+)?then\s+)?(?:open|launch|start)\s+(?:it|that)[.!?\s]*$|^(?:тогда\s+)?(?:открой|запусти)\s+(?:его|её|ее|это)[.!?\s]*$/iu;
const computerAppReference = (text) => openReference.test(requestText(text));
export const rejectsDesktopAction = (text) =>
  /^(?:do\s+not|don['’]t|never|не)\s+(?:enable|activate|turn\s+on|open|launch|start|use|click|press|включай|включать|включи|активируй|открывай|открыть|открой|запускай|запускайся|используй|нажимай|нажми)(?!\p{L})/iu.test(
    requestText(text),
  );

export function youtubeBrowseRequest(text) {
  const command = computerTaskCommand(text).replace(personalComputer, '');
  const value = command.replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/gu, '');
  if (
    /\b(?:without\s+(?:a\s+|the\s+)?browser|(?:do not|don['’]t|never)\s+(?:use|open)\s+(?:a\s+|the\s+)?browser)\b|не\s+(?:используй|открывай)\s+браузер/iu.test(
      value,
    )
  )
    return false;
  if (ownerYouTubeRequest(command)?.recommendation) return true;
  const findVideo =
    /^(?:finde?|search|pick|choose|recommend|suggest|найди|поищи|подбери|выбери|посоветуй|порекомендуй)\s/iu;
  const [opening, followUp] = value.split(
    /\s*[,;:]\s*(?:(?:and|then|и|затем|потом)\s+)?|\s+(?:and(?:\s+then)?|then|и|затем|потом)\s+/iu,
    2,
  );
  if (followUp && youtubeHomeDestination(opening) && findVideo.test(followUp)) return true;
  const withVideos =
    /^(.*?)\s*,?\s+(?:with|с)\s+(?:[\p{L}\p{N}'’\-]+\s+){0,6}(?:[vw]ideos?\b|видео(?!\p{L})|ролик\p{L}*(?!\p{L}))/iu.exec(
      value,
    );
  if (withVideos && youtubeHomeDestination(withVideos[1])) return true;
  return (
    findVideo.test(value) &&
    !/(?:\b(?:youtube|yt)\s+music\b|ютуб[-\s]+музык)/iu.test(value) &&
    (/(?:\b(?:on|in)\s+(?:the\s+)?youtube\b|(?:^|\s)(?:на|в)\s+(?:youtube(?!\p{L})|ютуб\p{L}*))/iu.test(
      value,
    ) ||
      (/\b[vw]ideos?\b/iu.test(value) && /\b(?:on|in)\s+yt\b/iu.test(value)))
  );
}

/** A direct request to browse on the PC can refer to the immediately preceding YouTube request. */
export function youtubeBrowseFollowUp(text, previous) {
  const task = personalComputerCommand(requestText(text));
  return Boolean(
    previous &&
    youtubeBrowseRequest(previous) &&
    /^(?:find|search for|choose|pick)\s+(?:something|anything)(?:\s+(?:interesting|for me|on your own|you (?:like|recommend)).*)?[.!?]*$/iu.test(
      task ?? '',
    ),
  );
}
const launchPrefix =
  /^(?:open|launch|start|открой|открыть|запусти|запустить|abre|abrir|inicia|iniciar|lanza|lanzar|ouvre|ouvrez|ouvrir|lance|lancez|lancer|démarre|démarrez|démarrer)\s+/iu;
export function browserNavigationAfterLaunch(command) {
  const continuation = chainSeparator.exec(command);
  return Boolean(
    continuation &&
    /^(?:(?:uh+|um+|erm+|э+|эм)[,\s]+){0,4}(?:google|search|find|go\s+to|перейди|найди|va\s+sur|cherche|recherche)\s/iu.test(
      command.slice(continuation.index + continuation[0].length),
    ),
  );
}
const section = String.raw`(?:library|settings|preferences|downloads|history|inbox|biblioth[eè]que|param[eè]tres|pr[eé]f[eé]rences|t[eé]l[eé]chargements|historique|библиотек[ау]|настройки|загрузки|истори[яю]|входящие)`;
const sectionFirst = new RegExp(
  String.raw`^(?:(?:the|my|la|les|ma|mes|мою)\s+)?(${section})(?:\s+(?:(?:in|of|dans|de|в)\s+)?(.+))?$`,
  'iu',
);
const sectionLast = new RegExp(String.raw`^(.+?)\s+(${section})$`, 'iu');
const appName = /^[\p{L}\p{N}][\p{L}\p{N} ._+&'’\-]{0,79}$/u;
function clientName(value) {
  const name = value.replace(
    /^(?:l['’](?:application|appli)|le client|the (?:app|application|client)|приложение|клиент)\s+/iu,
    '',
  );
  return /^стим(?:а|е)?$/iu.test(name) ? 'Steam' : name;
}

// A section may stand on its own. A suffix inferred from a longer title
// is only a candidate until it resolves to an application in the catalog.
export function sectionDestination(value) {
  if (!value) return null;
  const first = sectionFirst.exec(value);
  const last = first ? null : sectionLast.exec(value);
  if (!first && !last) return null;
  const subject = first?.[2] ?? last?.[1];
  const name = subject && clientName(subject);
  if (name && !appName.test(name)) return null;
  return { section: first?.[1] ?? last[2], name, suffix: Boolean(last) };
}

/** Keep desktop tools available for indirect owner requests, even after a classifier miss. */
export function computerModelCandidate(text) {
  const unquoted = computerTaskCommand(text).replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/gu, '');
  const desktopMention =
    /\b(?:steam|discord|window|taskbar|browser|desktop|computer|app)\b|стим|дискорд|окн[оае]|панел\p{L}* задач|браузер|компьютер|рабочи\p{L}* стол|приложени/iu;
  const ownerRequest =
    /^(?:i (?:need|want|would like)|open|start|play|show|put|make|use|help|открой|покажи|сделай|нужн[оа]|мне нужн[оа]|я хочу)\s|\b(?:can you|could you|would you|for me|take care of)\b|(?:^|\s)(?:можешь|пожалуйста)(?:\s|$)/iu;
  return (
    !rejectsDesktopAction(text) &&
    (/^(?:click|drag|minimi[sz]e|maximi[sz]e|bring up|switch to|launch|кликни|нажми|перетащи|сверни|разверни|переключись|запусти)\s/iu.test(
      unquoted,
    ) ||
      (desktopMention.test(unquoted) && ownerRequest.test(unquoted)))
  );
}

// Application lookup needs only the leading destination. The next clause
// belongs to the model even when its verb is unknown to the shortcut parser.
// Preserve quoted names, dotted product names, and a possible literal title.
function applicationClause(text) {
  const quoted = /^(?:"[^"]+"|«[^»]+»|“[^”]+”)/u.exec(text)?.[0].length ?? 0;
  const rest = text.slice(quoted);
  const known = rest.search(chainSeparator);
  const boundary = rest.search(
    /(?:[,;!?，；。！？]\s*|[.:]\s+|\s+(?:and|then|и|потом|затем|et|puis|ensuite)\s+)(?=\S)/iu,
  );
  const end = boundary < 0 ? known : known < 0 ? boundary : Math.min(boundary, known);
  if (end < 0) return { name: text, single: true };
  const fullName = text.replace(/[.!?]+$/u, '').trim();
  return {
    name: text.slice(0, quoted + end),
    single: false,
    ...(end !== known && appName.test(fullName) && { literalName: fullName }),
  };
}

// Navigation may refer to a section in the current app. Only the leading
// destination is a lookup hint, never a name from a later message or label.
export function chainedAppDestination(text) {
  const command = computerTaskCommand(text);
  const leading = applicationClause(command);
  if (leading.single) return null;
  const clause = leading.name.trim();
  const match =
    /^(?:switch to|go (?:back )?to|перейди в|переключись (?:в|на)|вернись в|passe à|va dans|wechsel zu|cambia a)\s+(.+)$/iu.exec(
      clause,
    );
  if (!match || sectionDestination(match[1])) return null;
  const name = clientName(match[1]);
  return appName.test(name) ? name : null;
}

export function ownerAppLaunch(text) {
  const command = computerTaskCommand(text);
  if (steamGameCommand(command)) return { name: 'Steam', single: false };
  if (
    youtubeHomeDestination(command) ||
    youtubeMusicHomeDestination(command) ||
    youtubeBrowseRequest(command)
  )
    return null;
  if (!launchPrefix.test(command) || computerAppReference(command)) return null;
  const remainder = commandBody(command.replace(launchPrefix, '').replace(/[?？]+$/u, ''));
  const leading = applicationClause(remainder);
  let name = leading.name
    .replace(/^мне\s+/iu, '')
    .replace(/\s+for me$/iu, '')
    .trim()
    .replace(
      /^(?:"([^"]+)"|«([^»]+)»|“([^”]+)”)$/u,
      (_, straight, french, curly) => straight ?? french ?? curly,
    );
  const part = sectionDestination(name);
  // Keep exact single-name applications eligible (e.g. system settings).
  if (part && !part.name && part.section !== name) return null;
  const destination = part?.name && part.section;
  const literalName = name;
  name = part?.name ?? clientName(name);
  if (!appName.test(name)) return null;
  if (destination)
    return {
      name,
      single: false,
      section: destination,
      literalName,
      ...(leading.single && { sectionOnly: true }),
    };
  // An owner can name both the app and the surface to create. Keep creation
  // in the original goal and use only the app name for identity verification.
  const newSurface =
    /^(?:(?:a|an|the)\s+)?(?:new|fresh|blank|empty)\s+(.+?)\s+(?:document|window|tab)$/iu.exec(
      name,
    );
  if (newSurface && appName.test(newSurface[1]))
    return { name: newSurface[1], single: false, literalName: name };
  const appWithoutType = name.replace(/\s+(?:app(?:lication)?|window)$/iu, '');
  if (appWithoutType !== name && appName.test(appWithoutType))
    return { name: appWithoutType, single: leading.single, literalName: name };
  return { ...leading, name };
}

/** Resolve an app substitution only after an explicit, single-app launch. */
export function ownerAppLaunchFollowUp(text, previous) {
  if (!previous || !ownerAppLaunch(previous)?.single) return null;
  const name =
    /^(?:(?:o+k+a*y*|never\s*mind)[,.!\s]+)*(?:and\s+)?(?:what|how)\s+about\s+(.+?)[?!.\s]*$/iu.exec(
      requestText(text),
    )?.[1];
  if (
    !name ||
    !appName.test(name) ||
    !/[\p{Lu}\p{N}]/u.test(name) ||
    /\b(?:and|then|instead|before|after|to)\b/iu.test(name)
  )
    return null;
  return 'Open ' + name;
}

export const computerTaskFollowUp = (text) =>
  computerAppReference(text) ||
  /^(?:continue(?:\s+(?:the|that|this)\s+task)?[.!?\s]*$|(?:open|load|show)\s+(?:(?:your|my|the|that|this)\s+)?(?:(?:most\s+)?(?:recent|latest)\s+)?project\b|(?:export|render)\s+(?:it|that|this|the project|the video)\b|продолжи(?:ть)?(?:\s+(?:задачу|это))?[.!?\s]*$|(?:открой|загрузи)\s+(?:(?:мой|этот|последний|текущий)\s+)?проект\b)/iu.test(
    requestText(text),
  );

// Keep the settings and desktop tools available for semantic paraphrases, without
// treating a mere mention as permission or starting a session.
export const mentionsComputerMode = (text) => mention.test(String(text).normalize('NFKC'));

export function exactClickLabel(text) {
  const request = requestText(text);
  const access = enable.exec(request) ?? using.exec(request) ?? recoveredMode.exec(request);
  const command = (access ? request.slice(access[0].length) : request)
    .replace(/^[,.:;\s]+/u, '')
    .replace(/^(?:and|to|и)\s+/iu, '')
    .replace(trailing, '');
  return (
    /^(?:click|press|нажми|кликни|clique(?:z)? sur|pulsa|haz clic en)\s+(?:(?:the\s+)?button\s+|(?:на\s+)?кнопку\s+)?(?:"([^"\r\n]{1,100})"|«([^»\r\n]{1,100})»|“([^”\r\n]{1,100})”)[.!?\s]*$/iu
      .exec(command)
      ?.slice(1)
      .find(Boolean)
      ?.trim() || null
  );
}

function musicRequestScope(text) {
  const value = String(text).normalize('NFKC');
  if (
    mentionsComputerMode(value) ||
    personalComputerCommand(requestText(value)) ||
    rejectsDesktopAction(value)
  )
    return null;
  const gui =
    /\b(?:click|press|drag|cursor|mouse|keyboard|button|search\s+bar|address\s+bar|type|write|clipboard)\b|нажми|кликни|перетащи|курсор|мыш[ьи]|клавиш|кнопк|строк[ауе]\s+поиска|введи|напиши/iu.test(
      value,
    );
  const mixed =
    /\b(?:chrome|edge|browser|notepad|discord|davinci|calculator|timer|reminder|file|folder)\b|хром|браузер|блокнот|дискорд|давинчи|калькулятор|таймер|напомни|файл|папк/iu.test(
      value,
    );
  return gui || mixed ? null : value;
}

/** Candidate only; the bounded semantic planner must confirm a music action. */
export function spotifyPlaybackCandidate(text) {
  const scoped = musicRequestScope(text);
  if (scoped === null) return false;
  const candidate = playerCandidate(scoped);
  if (candidate === false) return false;
  if (candidate === true) return !ownerAppLaunch(scoped)?.single;
  return /^(?:play|put\s+on|turn\s+on|resume|pause|skip|next|previous|включи|поставь|воспроизведи|продолжи|приостанови|останови)(?=\s|[.!?]|$)/iu.test(
    requestText(scoped),
  );
}

const spotifyPlaybackControls = [
  [
    'pause',
    /^(?:pause|stop|приостанови|останови)(?:\s+(?:the\s+)?(?:music|playback|музыку|воспроизведение))?$/iu,
  ],
  [
    'resume',
    /^(?:play|resume|continue|включи|поставь|продолжи|возобнови)(?:\s+(?:(?:some|any|the|good|nice|great|любую|хорошую|какую-нибудь)\s+)*(?:music|playback|музыку|воспроизведение|something|что-нибудь))?$/iu,
  ],
  [
    'next',
    /^(?:(?:play\s+(?:the\s+)?|skip\s+to\s+(?:the\s+)?)?next(?:\s+(?:song|track))?|skip(?:\s+(?:the\s+|this\s+)?(?:song|track))?|следующ(?:ий трек|ую песню)|переключи трек)$/iu,
  ],
  [
    'previous',
    /^(?:(?:play\s+(?:the\s+)?|go\s+to\s+(?:the\s+)?)?previous(?:\s+(?:song|track))?|предыдущ(?:ий трек|ую песню))$/iu,
  ],
];

export function explicitSpotifyControl(text) {
  const scoped = musicRequestScope(text);
  if (scoped === null) return null;
  const request = requestText(scoped)
    .replace(/[.!?\s]+$/u, '')
    .replace(/[, \t]+(?:please|пожалуйста)$/iu, '');
  if (/^(?:pausiere\s+spotify|spotify\s+pausieren)$/iu.test(request)) return { action: 'pause' };
  if (
    /^(?:what(?:['’]s| is)\s+(?:(?:now|currently)\s+)?playing|(?:what|which)\s+(?:song|track)\s+is\s+(?:(?:now|currently)\s+)?playing)\s+(?:on|in)\s+spotify$/iu.test(
      request,
    ) ||
    /^(?:что|какая песня|какой трек)\s+(?:сейчас\s+)?(?:играет|воспроизводится)\s+в\s+(?:spotify|спотифа[йе])$/iu.test(
      request,
    ) ||
    /^(?:welcher (?:titel|song|track)|welches lied|was)\s+(?:läuft|spielt)\s+(?:gerade\s+)?(?:auf|in)\s+spotify$/iu.test(
      request,
    )
  )
    return { action: 'status' };
  const subject = /^(.*?)\s+(?:(?:in|on|в|на)\s+)?(?:spotify|спотифа[йе])$/iu.exec(request)?.[1];
  const track = subject && playbackPhrase.exec(subject)?.[1];
  if (track && indefiniteTrack.test(track)) return { action: 'resume' };
  const match = subject && spotifyPlaybackControls.find(([, pattern]) => pattern.test(subject));
  return match ? { action: match[0] } : null;
}

/** Only an explicit, single owner request can bypass generated tool syntax. */
export function namedSpotifyPlay(text) {
  const scoped = musicRequestScope(text);
  if (scoped === null) return null;
  const request = requestText(scoped)
    .replace(/[,\s]+(?:please|пожалуйста)[.!?\s]*$/iu, '')
    .replace(/[.!?\s]+$/u, '');
  const match = /^(?:play|put\s+on|turn\s+on|включи|поставь|воспроизведи)\s+(.+)$/iu.exec(request);
  if (!match) return null;
  let query = match[1];
  const spotify =
    /^(?:in|on|в)\s+(?:spotify|спотифа[йе])\s+|\s+(?:in|on|в)\s+(?:spotify|спотифа[йе])$/iu;
  const explicit = spotify.test(query);
  query = query.replace(spotify, '').replace(/^(?:me\s+|мне\s+)/iu, '');
  const named = /^(?:the\s+)?(?:song|track|песню|трек)\s+/iu;
  if (!explicit && !named.test(query) && !/\s[-–—]\s/u.test(query)) return null;
  if (indefiniteTrack.test(query) || playerCandidate(request) === false) return null;
  query = cleanTrack(query.replace(named, ''));
  // Ambiguous references, compound tasks and quoted tool output stay on the
  // normal language-model route. Never repair/execute assistant text here.
  if (
    !query ||
    query.length > 180 ||
    /[\x00-\x1f{}<>;`]/u.test(query) ||
    /\b(?:and|then|but|before|after|instead|not|don't|never|if|when)\b|(?:^|\s)(?:и|затем|потом|не|если|когда)(?=\s|$)/iu.test(
      query,
    ) ||
    /^(?:is|means|was|are|were)\b/iu.test(query) ||
    /^(?:(?:some|any|the|this|that|my|your|current|next|previous)\s+)*(?:music|song|track|playlist|it|something|anything)$|^(?:музыку|песню|трек|её|ее|его|это|что-нибудь)$/iu.test(
      query,
    )
  )
    return null;
  return { action: 'play', query };
}

/** Topic guard only: never authorizes a tool, execution or a verified-action reply. */
export function dedicatedMusicContext(text) {
  const value = musicRequestScope(text);
  return (
    value !== null &&
    (playerMention.test(value) ||
      /\b(?:music|songs?|tracks?|playlists?|volume|shuffle|quieter|louder)\b|музык|песн|трек|плейлист|громк|потише|погромче/iu.test(
        value,
      ))
  );
}

/** Music playback is a dedicated skill, not an implicit request for a GUI session. */
export function windowsMediaPlayerTask(text) {
  const command = computerTaskCommand(text).replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/gu, 'track');
  if (/\b(?:spotify|youtube)\b|спотифа[йе]|ютуб/iu.test(command)) return false;
  return (
    /^(?:play|pause|resume|stop|skip|shuffle|put\s+on)\s+[^.!?;\n]{0,150}\b(?:from|in|on)\s+(?:(?:my|the)\s+)?(?:windows(?:['’]s?)?\s+)?media\s+player[.!\s]*$/iu.test(
      command,
    ) ||
    /^(?:включи|поставь|воспроизведи|приостанови|продолжи|останови|переключи)\s+[^.!?;\n]{0,150}\s+в\s+(?:проигрывателе\s+windows|media\s+player)[.!\s]*$/iu.test(
      command,
    )
  );
}

export function dedicatedMusicRequest(text) {
  if (windowsMediaPlayerTask(text)) return false;
  const value = musicRequestScope(text);
  if (value === null) return false;
  const request = requestText(value)
    .replace(/[.!?\s]+$/u, '')
    .replace(/[,\s]+(?:please|пожалуйста)$/iu, '')
    .trim();
  // A topic or a quoted song title is not an instruction. Unrecognized wording
  // stays on the general model path rather than being promoted to an action.
  if (/^(?:do\s+not|don['’]t|not|never|не)(?=\s)/iu.test(request)) return false;
  const frenchSpotify = request.replace(/^(?:peux-tu|pourrais-tu)\s+/iu, '');
  if (
    /^(?:(?:mets?|joue|lance|cherche|recherche|reprends?|relance|arrête|jouer|lancer|chercher|mettre|reprendre)\s+[^;\r\n]{1,180}\s+sur\s+spotify|(?:mets?|mettre)\s+spotify\s+en\s+pause)$/iu.test(
      frenchSpotify,
    ) &&
    !/\b(?:et|puis)\s+(?:ouvre|lance|clique|appuie|crée|écris|ferme|change|joue)\b/iu.test(
      frenchSpotify,
    )
  )
    return true;
  if (
    /^(?:play|pause|stop|next|previous|repeat|shuffle|volume)\s+(?:is|means|was|are|were)\b/iu.test(
      request,
    ) ||
    /^(?:start|find|search(?:\s+for)?|repeat)\s+(?:(?:a|the)\s+)?(?:discussion|conversation|meaning|lyrics|title|name|history)\b/iu.test(
      request,
    ) ||
    /^repeat\s+(?:(?:the|this|current)\s+)?(?:song|track)\s+(?:title|name|lyrics)\b/iu.test(request)
  )
    return false;
  if (/^(?:pause|resume|next|previous|skip)$/iu.test(request)) return true;
  if (
    /^(?:(?:a\s+(?:little|bit)|slightly|even|much)\s+)?(?:quieter|louder)$/iu.test(request) ||
    /^(?:(?:сделай|сделать)\s+)?(?:(?:чуть|немного|ещ[её])\s+)?(?:потише|погромче)$/iu.test(request)
  )
    return true;
  if (
    /^(?:what(?:['’]s|\s+is)\s+(?:(?:currently|now)\s+)?playing|(?:what|which)\s+(?:song|track|music)\s+is\s+(?:(?:currently|now)\s+)?playing)(?:\s+(?:on|in)\s+spotify)?(?:\s+(?:right\s+now|now))?$/iu.test(
      request,
    ) ||
    /^(?:что|какая\s+песня|какой\s+трек)\s+(?:сейчас\s+)?(?:играет|воспроизводится)(?:\s+в\s+(?:spotify|спотифа[йе]))?(?:\s+сейчас)?$/iu.test(
      request,
    ) ||
    /^(?:check|show|tell\s+me)\s+(?:(?:the|current|spotify['’]s?)\s+)*(?:spotify\s+)?(?:volume|playback\s+status|now\s+playing)(?:\s+(?:on|in)\s+spotify)?$/iu.test(
      request,
    ) ||
    /^(?:проверь|покажи)\s+(?:текущую\s+)?(?:громкость|статус\s+воспроизведения)(?:\s+(?:в\s+)?(?:spotify|спотифа[йе]))?$/iu.test(
      request,
    )
  )
    return true;
  const music =
    /\b(?:spotify|music|songs?|tracks?|playlists?|shuffle)\b|спотиф|музык|песн|трек|плейлист/iu.test(
      request,
    );
  const playback =
    /^(?:play|pause|resume|stop|skip|next|previous|shuffle|repeat|seek|turn\s+on|put\s+on|start|search|find|включи(?:ть)?|поставь|поставить|воспроизведи|воспроизвести|проиграй|проиграть|останови(?:ть)?|приостанови(?:ть)?|продолжи(?:ть)?|переключи(?:ть)?|найди|найти|поищи)(?=\s|$)/iu.test(
      request,
    );
  const openAndPlay =
    /^(?:open|launch|открой|запусти)\s/iu.test(request) &&
    /\s(?:and(?:\s+then)?|then|и|затем)\s+(?:turn\s+on|put\s+on|play|start|resume|включи|поставь|воспроизведи)(?=\s)/iu.test(
      request,
    );
  if (music && (playback || openAndPlay)) return true;
  const volumeAction =
    /^(?:turn|make|set|adjust|lower|reduce|raise|increase|decrease|mute|unmute|убавь|уменьши|прибавь|увеличь|сделай|сделать|установи|настрой)(?=\s|$)/iu.test(
      request,
    );
  const volume =
    /\b(?:volume|quieter|louder|mute|unmute)\b|громк|потише|погромче/iu.test(request) ||
    (music && /\b(?:up|down)\b/iu.test(request));
  return (
    volumeAction &&
    volume &&
    !/\bvolume\s+of\s+(?!(?:(?:the|my)\s+)?(?:spotify|music|song|track)\b)/iu.test(request)
  );
}

// This is only an application anchor for semantic routing, never permission or
// an action classifier. Keep translated product names usable with any language.
export const mentionsDiscord = (text) =>
  /\bdiscord\b|(?<!\p{L})дискорд(?:а|е|ом|у)?(?!\p{L})|ディスコード|디스코드|迪斯科德|狄斯科德|ديسكورد|דיסקורד|डिस्कॉर्ड/iu.test(
    String(text).normalize('NFKC'),
  );

function authorizedDiscordCommand(text) {
  // A quoted command is data. Questions and less familiar phrasing go through
  // the multilingual intent classifier, including polite action questions.
  const unquoted = String(text)
    .normalize('NFKC')
    .replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/gu, '');
  const addressed = unquoted.trim().replace(prefix, '');
  if (
    !mentionsDiscord(unquoted) ||
    /[?？]|^(?:(?:can|could|would)\s+you(?!\p{L})|(?:можешь|можете)(?!\p{L}))/iu.test(addressed)
  )
    return false;
  const command = requestText(unquoted);
  if (
    /^(?:join|connect|leave|disconnect|navigate|go\s+to|switch\s+to|подключись|присоединись|отключись|покинь|выйди|войди|зайди|перейди|переключись)(?=\s)/iu.test(
      command,
    )
  )
    return true;
  return (
    /^(?:send|post|type|write|отправь|напиши|введи|набери)(?=\s)/iu.test(command) &&
    /\b(?:in|into|to|on)\s+(?:the\s+)?discord\b|(?:^|\s)в\s+(?:discord\b|дискорд(?:а|е|ом|у)?(?!\p{L}))/iu.test(
      command,
    )
  );
}

// Route an already-authorized app sequence as one goal. An address-bar draft
// remains a single narrow action.
function authorizedSequence(value) {
  const unquoted = value.replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/gu, '');
  const command = requestText(unquoted);
  const browser =
    /\b(?:chrome|edge|browser|computer\s+control)\b|хром|браузер|управлени[ея]\s+компьютером/iu;
  const app = /\b(?:discord|davinci\s+resolve)\b|дискорд|давинчи/iu;
  const nextNavigation =
    /(?:,\s*|\b(?:and(?:\s+then)?|then|after\s+(?:this|that)|next|finally)\s+|(?:затем|потом|после\s+этого|и)\s+)(?:(?:please|uh|um)\s+)*(?:go\s+to|click|open|search|find|google|show|display|press|navigate|watch|export|перейди|нажми|открой|найди|поищи|покажи|разверни)(?=\s)/iu;
  return (
    taskCommand.test(command) &&
    ((accessTask.test(unquoted) &&
      /\b(?:open|search|google|find|launch|turn\s+on|go\s+to)\b/iu.test(command)) ||
      (/^(?:open|launch|start|открой|запусти)\s/iu.test(command) &&
        nextNavigation.test(unquoted)) ||
      ((browser.test(unquoted) || app.test(unquoted)) && nextNavigation.test(unquoted)) ||
      (app.test(unquoted) &&
        /\b(?:uh|um)\s+(?:go\s+to|open|click|type|press|export)\s/iu.test(command)) ||
      (/^(?:search|find|google)\s/iu.test(command) && browser.test(unquoted)))
  );
}

export function computerModeRequest(text, { fullComputerAccess = false } = {}) {
  if (callTaskRequest(text)) return { enabled: true, run: true };
  const value = requestText(text);
  const spanish = spanishModeChange.exec(value);
  if (spanish) return { enabled: Boolean(spanish.groups.enable), run: false };
  const off = disable.exec(value);
  if (off && !value.slice(off[0].length).replace(/[\s.!?,;:]/g, ''))
    return { enabled: false, run: false };
  const on = enable.exec(value) ?? using.exec(value);
  if (on) {
    const remaining = value
      .slice(on[0].length)
      .replace(/^[\s,.:;!?]*(?:please|пожалуйста|now|сейчас)?[\s,.:;!?]*$/iu, '')
      .trim();
    return { enabled: true, run: Boolean(remaining) };
  }
  if (personalComputerCommand(value)) return { enabled: true, run: true };
  // Common voice transcription of "use full"; require an actual task after it.
  const recovered = recoveredMode.exec(value);
  if (recovered) {
    const command = value
      .slice(recovered[0].length)
      .replace(/^[,.:;\s]+/u, '')
      .replace(/^(?:and|to|и)\s+/iu, '');
    if (action.test(command) || /^(?:do|switch|press|navigate|go)\s/iu.test(command))
      return { enabled: true, run: true };
  }
  if (action.test(value) && trailing.test(value)) return { enabled: true, run: true };
  if (fullComputerAccess && windowsMediaPlayerTask(value)) return { enabled: true, run: true };
  if (fullComputerAccess && youtubeMusicHomeDestination(computerTaskCommand(value)))
    return { enabled: true, run: true };
  // "Open Spotify and turn on music" can look like one application name to
  // the permissive app launcher. Keep playback on its dedicated permission.
  if (dedicatedMusicRequest(value)) return null;
  if (fullComputerAccess) {
    if (ownerExecutableLaunch(text)) return { enabled: true, run: true };
    if (explicitBrowserDestination(computerTaskCommand(value))) return { enabled: true, run: true };
    if (youtubeHomeDestination(computerTaskCommand(value))) return { enabled: true, run: true };
    if (youtubeBrowseRequest(computerTaskCommand(value))) return { enabled: true, run: true };
    if (authorizedDiscordCommand(text)) return { enabled: true, run: true };
    if (exactClickLabel(text)) return { enabled: true, run: true };
    if (cyberpunkSteamLaunch(value) || edgerunnersTeaserRequest(value))
      return { enabled: true, run: true };
    const opening = ownerAppLaunch(value);
    const browserDraft =
      opening &&
      /^(?:google chrome|chrome|edge|microsoft edge|browser|браузер|хром)$/iu.test(opening.name);
    if (authorizedSequence(value) || (opening && (opening.single || !browserDraft)))
      return { enabled: true, run: true };
  }
  return null;
}

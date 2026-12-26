// SPDX-License-Identifier: GPL-3.0-only
// Native omnibox observations, not a model's completion claim, establish navigation.
export const requiresFullscreen = (goal) =>
  /\bfull[ -]?screen\b|на\s+весь\s+экран|полноэкран/iu.test(
    String(goal).replace(
      /\b(?:do not|don't|never|without)\b[^.!?\n]{0,50}\bfull[ -]?screen\b|не\s+[^.!?\n]{0,40}(?:полноэкран[\p{L}]*|на\s+весь\s+экран)/giu,
      '',
    ),
  );
export const storeSearchFieldRequested = (goal) =>
  /\b(?:search (?:the )?(?:steam )?store|(?:steam )?store(?:'s)? search (?:bar|box|field|input))\b|поиск[\p{L}]*\s+по\s+магазин[\p{L}]*/iu.test(
    goal,
  );
export function requiresPageSearch(goal) {
  const value = String(goal).replace(
    /\b(?:do not|don't|never|not|without)\b[^.!?\n]{0,60}\baddress\s+bar\b|не\s+[^.!?\n]{0,50}адресн[\p{L}]*\s+строк[\p{L}]*/giu,
    '',
  );
  return (
    (storeSearchFieldRequested(value) ||
      /\bsearch\s+(?:bar|box|field|input)\b|(?:строк[\p{L}]*|пол[\p{L}]*)\s+поиска/iu.test(
        value,
      )) &&
    !/\baddress\s+bar\b|адресн[\p{L}]*\s+строк/iu.test(value)
  );
}

export function observedSteamStoreProduct(view) {
  const url = observedBrowserPageUrl(view);
  if (!url) return null;
  try {
    if (
      url.origin !== 'https://store.steampowered.com' ||
      !/^\/app\/\d+(?:\/|$)/u.test(url.pathname)
    )
      return null;
    return (
      /^(.*?)\s+(?:on|в)\s+Steam(?:\s+[-–—]\s+.+)?$/iu
        .exec(view.window?.untrustedTitle ?? '')?.[1]
        ?.trim() || null
    );
  } catch {
    return null;
  }
}

const rejectCookiesLabel =
  /^(?:reject all|reject optional cookies|only necessary|necessary cookies only|reject the use of cookies and other data for the purposes described|отклонить все|только необходимые|tout refuser|alle ablehnen|rechazar todo|rejeitar tudo)$/iu;
const acceptCookiesLabel =
  /^(?:accept all|accept the use of cookies and other data for the purposes described|i agree|принять все|tout accepter|alle akzeptieren|aceptar todo|aceitar tudo)$/iu;
const youtubeCookieDialogButton =
  /^(?:reject|accept) the use of cookies and other data for the purposes described$/iu;

// A blocking dialog is actionable screen state, not a failed navigation. This
// only releases the loading wait; the planner still chooses and validates a
// current control. Nothing here accepts consent or bypasses a warning.
export function browserNavigationObstacle(view) {
  if (view.window?.modal === true) return 'modal';
  const controls = view.targets ?? [];
  if (
    controls.some((target) => {
      const label = target.untrustedLabel?.trim() ?? '';
      return acceptCookiesLabel.test(label) || rejectCookiesLabel.test(label);
    }) &&
    controls.some((target) =>
      /cookie|cookies|consent|файл[\p{L}]* cookie|конфиденциальност/iu.test(
        target.untrustedLabel ?? '',
      ),
    )
  )
    return 'cookie_consent';
  return null;
}

export function observedBrowserAddress(view) {
  const fields = (view.targets ?? []).filter((target) => target.browserAddress);
  // Input and navigation checks need to see the address-bar draft, if present.
  const omnibox = fields.find((target) => !target.browserDocumentAddress);
  return omnibox ?? activeBrowserDocument(view, fields);
}

function activeBrowserDocument(view, fields) {
  // When the browser exposes multiple documents, prefer the active window
  // title and reject different URLs among documents that share that title.
  const title = view.window?.untrustedTitle?.trim() ?? '';
  const matching = fields.filter((target) => {
    const label = target.untrustedLabel?.trim();
    return (
      label &&
      (title === label || title.startsWith(label + ' - ') || title.startsWith(label + ' — '))
    );
  });
  const current = matching.length ? matching : fields;
  return current.length &&
    current.every((target) => target.untrustedValue === current[0].untrustedValue)
    ? current[0]
    : null;
}

const hasScheme = (address) => /^[a-z]+:\/\//iu.test(address);
function parseBrowserAddress(value) {
  if (typeof value !== 'string' || !value) return null;
  const url = URL.parse(hasScheme(value) ? value : 'https://' + value);
  return url && ['http:', 'https:'].includes(url.protocol) ? url : null;
}

export function observedBrowserPageUrl(view, { allowFocused = false } = {}) {
  const address = observedBrowserAddress(view);
  const value = address?.untrustedValue;
  const visible = parseBrowserAddress(value);
  if (!visible || (address.focused && !allowFocused)) return null;
  const documents = (view.targets ?? []).filter(
    (target) => target.browserAddress && target.browserDocumentAddress,
  );
  if (!documents.length) return address.focused ? null : visible;
  const page = parseBrowserAddress(activeBrowserDocument(view, documents)?.untrustedValue);
  if (!page) return null;
  // An unfocused omnibox can already show a new URL while the active document
  // is still the old one. Only normalize the scheme and www hidden by Chrome.
  if (!hasScheme(value)) {
    visible.protocol = page.protocol;
    if (page.hostname === `www.${visible.hostname}`) visible.hostname = page.hostname;
  }
  // The omnibox and active document can encode a YouTube search term's spaces
  // differently. Compare the decoded query pairs without dropping any of them.
  const equivalentYouTubeUrl =
    youtubeOrigin(visible) &&
    youtubeOrigin(page) &&
    visible.origin === page.origin &&
    visible.pathname === page.pathname &&
    visible.hash === page.hash &&
    visible.searchParams.toString() === page.searchParams.toString();
  return visible.href === page.href || equivalentYouTubeUrl ? page : null;
}

export function browserNavigationState(view, navigation) {
  if (
    navigation.allowUnboundNavigation &&
    navigation.browserExecutable &&
    view.window?.browserExecutable !== navigation.browserExecutable
  )
    return 'loading';
  if (view.window?.windowId !== navigation.windowId && !navigation.allowUnboundNavigation)
    return 'window_changed';
  const actual = observedBrowserPageUrl(view, { allowFocused: true });
  if (!actual) return 'loading';
  try {
    const requested = new URL(navigation.navigationUrl);
    if (/^(?:www\.)?google\.com$/i.test(actual.hostname) && actual.pathname.startsWith('/sorry/'))
      return 'challenge';
    if ((view.targets ?? []).some((t) => /^ERR_[A-Z_]+$/.test(t.untrustedLabel ?? '')))
      return 'network';
    const netflix =
      requested.protocol === 'https:' &&
      /^(?:www\.)?netflix\.com$/i.test(requested.hostname) &&
      actual.protocol === 'https:' &&
      /^(?:www\.)?netflix\.com$/i.test(actual.hostname) &&
      actual.port === requested.port &&
      !observedBrowserAddress(view).focused;
    const netflixPath =
      actual.pathname.replace(/^\/[a-z]{2}(?:-[a-z]{2})?\//i, '/').replace(/\/$/, '') || '/';
    if (netflix && /^\/(?:login|signup)(?:\/|$)/i.test(netflixPath)) return 'sign_in';
    if (netflix && /^\/(?:profiles|ManageProfiles)(?:\/|$)/i.test(netflixPath)) return 'profile';
    const netflixTitle = /^\/title\/(\d+)$/.exec(requested.pathname)?.[1];
    const sameNetflixPage =
      netflix &&
      ((requested.pathname === '/' && !requested.search && netflixPath === '/browse') ||
        (netflixTitle &&
          (netflixPath === requested.pathname ||
            (netflixPath === '/browse' && actual.searchParams.get('jbv') === netflixTitle))));
    const officialSeriesPage =
      requested.hostname === 'www.cyberpunk.net' &&
      requested.pathname === '/en/edgerunners2' &&
      /^\/[a-z]{2}(?:-[a-z]{2})?\/edgerunners2\/?$/i.test(actual.pathname);
    if (
      actual.protocol === requested.protocol &&
      actual.port === requested.port &&
      (actual.hostname.replace(/^www\./i, '') === requested.hostname.replace(/^www\./i, '') ||
        (youtubeOrigin(actual) && youtubeOrigin(requested))) &&
      (actual.pathname === requested.pathname || sameNetflixPage || officialSeriesPage) &&
      [...requested.searchParams].every(([key, value]) => actual.searchParams.get(key) === value) &&
      view.window.untrustedTitle &&
      !/^(?:https?:|new tab\b|новая вкладка(?:\s|$))/iu.test(view.window.untrustedTitle)
    )
      return 'ready';
  } catch {}
  return 'loading';
}

const youtubeOrigin = (url) =>
  Boolean(
    url &&
    url.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    !url.password &&
    /^(?:(?:www|m)\.)?youtube\.com$/i.test(url.hostname),
  );
const browserQueryKey = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();

export function browserPageState(view) {
  try {
    const url = observedBrowserPageUrl(view);
    if (!url) return null;
    const site = youtubeOrigin(url) ? 'youtube' : 'google';
    const query = url.searchParams.get(site === 'youtube' ? 'search_query' : 'q');
    if (
      !query ||
      browserSearchState(view, { windowId: view.window?.windowId, text: query, site }) !== 'ready'
    )
      return null;
    return {
      source: 'Current browser address and window title',
      query,
      ...(site === 'youtube' ? { site: 'youtube' } : {}),
      results:
        site === 'youtube'
          ? 'video'
          : url.searchParams.get('udm') === '2' || url.searchParams.get('tbm') === 'isch'
            ? 'images'
            : 'web',
      ...(/[?#&](?:imgrc|vhid|imgdii|vssid|sv)=/i.test(url.href) ? { imageViewer: true } : {}),
    };
  } catch {
    return null;
  }
}

export function browserSearchState(view, search, { allowFocused = false } = {}) {
  if (
    search.allowUnboundNavigation &&
    search.browserExecutable &&
    view.window?.browserExecutable !== search.browserExecutable
  )
    return 'loading';
  if (view.window?.windowId !== search.windowId && !search.allowUnboundNavigation)
    return 'window_changed';
  const url = observedBrowserPageUrl(view, { allowFocused });
  if (!url) return 'loading';
  const google = /^(?:www\.)?google\.com$/i.test(url.hostname);
  const youtube = youtubeOrigin(url);
  if (google && url.pathname.startsWith('/sorry/')) return 'challenge';
  if ((view.targets ?? []).some((t) => /^ERR_[A-Z_]+$/.test(t.untrustedLabel ?? '')))
    return 'network';
  const title = browserQueryKey(view.window?.untrustedTitle);
  if (search.site === 'youtube') {
    if (
      !youtube ||
      url.pathname !== '/results' ||
      url.searchParams.getAll('search_query').length !== 1 ||
      browserQueryKey(url.searchParams.get('search_query')) !== browserQueryKey(search.text) ||
      !/youtube/i.test(title) ||
      /^https?:/i.test(title)
    )
      return 'loading';
    const filters = view.targets.some(
      (target) =>
        /^(?:filters?|search filters?|фильтры|фильтр поиска|filtres?|filter|filtros?)$/iu.test(
          (target.untrustedLabel ?? '').trim(),
        ) && !target.editable,
    );
    return title.includes(browserQueryKey(search.text)) || filters ? 'ready' : 'loading';
  }
  if (
    google &&
    url.pathname === '/search' &&
    browserQueryKey(url.searchParams.get('q')) === browserQueryKey(search.text) &&
    !/^https?:/i.test(title) &&
    title.includes(browserQueryKey(search.text))
  )
    return 'ready';
  return 'loading';
}

export const browserSearchUrl = (text, site = 'google') =>
  (site === 'youtube'
    ? 'https://www.youtube.com/results?search_query='
    : 'https://www.google.com/search?q=') + encodeURIComponent(text.trim());

const youtubePageLink = (target) =>
  target.pageContent === true &&
  target.role === 'ControlType.Hyperlink' &&
  target.automationId !== 'channel-thumbnail' &&
  !target.browserAddress &&
  !target.surface &&
  target.source !== 'vision';

function youtubeVideoId(url) {
  const id = url.pathname === '/watch' ? url.searchParams.get('v') : null;
  return id && /^[\w-]{11}$/u.test(id) ? id : null;
}

export function youtubeHomePageOpen(view, options) {
  const page = observedBrowserPageUrl(view, options);
  return youtubeOrigin(page) && page.pathname === '/';
}

export const youtubeHomeFeedDisabled = (view) =>
  (view.targets ?? []).some(
    (target) =>
      target.pageContent === true &&
      !target.surface &&
      target.source !== 'vision' &&
      /^(?:your youtube history is off|история (?:просмотра|просмотров)(?: на youtube)? отключена)[.!]?$/iu.test(
        target.untrustedLabel?.trim() ?? '',
      ),
  );

export function youtubeVideoCandidates(view, query) {
  if (!view.window?.windowId || browserNavigationObstacle(view)) return [];
  const proof = { allowFocused: true };
  const ready = query
    ? browserSearchState(
        view,
        { windowId: view.window.windowId, text: query, site: 'youtube' },
        proof,
      ) === 'ready'
    : youtubeHomePageOpen(view, proof);
  if (!ready) return [];
  const candidates = new Map();
  for (const target of view.targets ?? []) {
    if (!youtubePageLink(target) || target.automationId === 'thumbnail') continue;
    const url = URL.parse(target.untrustedValue ?? '');
    const title = target.untrustedLabel?.trim();
    const id = youtubeOrigin(url) ? youtubeVideoId(url) : null;
    if (
      id &&
      title?.length > 1 &&
      !/^(?:watch|play|смотреть|воспроизвести)$/iu.test(title) &&
      !candidates.has(id)
    )
      candidates.set(id, { id, title });
  }
  return [...candidates.values()];
}

/** Use native YouTube result links and their displayed authors as recommendation evidence. */
export function youtubeCreatorCandidates(view, request) {
  if (
    view.window?.modal ||
    browserSearchState(view, {
      windowId: view.window?.windowId,
      text: request.query,
      site: 'youtube',
    }) !== 'ready'
  )
    return [];
  const videos = [];
  const authors = [];
  for (const [index, target] of (view.targets ?? []).entries()) {
    if (!youtubePageLink(target)) continue;
    const url = URL.parse(target.untrustedValue ?? '');
    const evidence = target.untrustedLabel?.trim();
    if (!evidence || !youtubeOrigin(url)) continue;
    const id = youtubeVideoId(url);
    if (id) {
      videos.push({ id, index, evidence, position: target.position });
    } else if (/^\/(?:@[^/]+|(?:channel|c|user)\/[^/]+)\/?$/u.test(url.pathname)) {
      url.search = '';
      url.hash = '';
      authors.push({ url: url.href, evidence, index, position: target.position });
    }
  }
  const candidates = new Map();
  const hasPositions = videos.some((video) => video.position);
  let previousAuthor = -1;
  for (const author of authors) {
    let video;
    if (author.position && hasPositions) {
      // UI Automation can return every title before every byline. Match each byline
      // to the nearest title above it in the same part of the results page.
      let closest = Infinity;
      for (const title of videos) {
        if (!title.position) continue;
        const vertical = author.position.y - title.position.y;
        const horizontal = Math.abs(author.position.x - title.position.x);
        if (vertical <= 0 || vertical > 18 || horizontal > 35) continue;
        const distance = vertical + horizontal / 4;
        if (distance < closest) {
          closest = distance;
          video = title;
        }
      }
    } else {
      const preceding = new Map(
        videos
          .filter(({ index }) => index > previousAuthor && index < author.index)
          .map((title) => [title.id, title]),
      );
      if (preceding.size === 1) video = preceding.values().next().value;
    }
    previousAuthor = author.index;
    if (!video || candidates.has(author.url)) continue;
    const { url, evidence } = author;
    const name = evidence.replace(/^(?:go to (?:the )?channel|перейти на канал)\s+/iu, '').trim();
    if (name) candidates.set(url, { name, evidence, url, videoTitle: video.evidence });
  }
  return [...candidates.values()].slice(0, 12);
}

/** Recognize an explicit final results page while leaving compound searches to the planner. */
export function finalBrowserSearch(command) {
  const text = String(command ?? '')
    .normalize('NFKC')
    .trim();
  const search =
    /^(?:open|launch)\s+(?<browser>Google Chrome|Chrome|Microsoft Edge|Edge|Firefox|Brave|Vivaldi|Opera)\s*,?\s*(?:and(?: then)?|then)\s+search\s+(?<engine>Google|YouTube)\s+for\s+(?<query>[^\r\n;]{1,204})$/iu;
  const finalView =
    /\.\s*(?:leave|keep)\s+(?:the\s+)?(?:(?<engine>Google|YouTube)\s+)?(?:search\s+)?results(?:\s+page)?\s+(?:open|visible)[.!?]*$/iu;
  const ending = finalView.exec(text);
  const match = ending && search.exec(text.slice(0, ending.index))?.groups;
  if (!match) return null;
  const site = match.engine.toLowerCase();
  if (ending.groups.engine && ending.groups.engine.toLowerCase() !== site) return null;
  const query = match.query.trim();
  const quoted = /^(?:"([^"\r\n]+)"|“([^”\r\n]+)”|«([^»\r\n]+)»)$/u.exec(query);
  const literal = quoted?.[1] ?? quoted?.[2] ?? quoted?.[3];
  if (
    !literal &&
    /[.!?"“”«»]|\b(?:and then|then |also |and (?:open|click|play|save|copy|download|find|go|visit|tell|show|take)\b)/iu.test(
      query,
    )
  )
    return null;
  const value = (literal ?? query).trim();
  return value && value.length <= 200 ? { browser: match.browser, site, query: value } : null;
}

/** A single home-page request. Leave in-site actions and tab selections to the task executor. */
export const YOUTUBE_HOME_URL = 'https://www.youtube.com/';
const youtubeSite = String.raw`(?:(?:https:\/\/)?(?:(?:www|m)\.)?youtube\.com\/?|you\s*tube|yt|юту(?:б|бчик)(?:е|а|у|ом)?|ютью(?:б|бчик)(?:е|а|у|ом)?)(?![\p{L}\p{N}/-]|\.[\p{L}\p{N}]|\s+(?:music|музык\p{L}*))`;
const youtubeHomeRequest = new RegExp(
  String.raw`^(?:open|visit|go\s+to|открой|перейди\s+на|abre|ouvre|ouvrez)\s+${youtubeSite}[.!?]*$`,
  'iu',
);

export function youtubeHomeDestination(command) {
  return youtubeHomeRequest.test(command.trim()) ? YOUTUBE_HOME_URL : null;
}

export function youtubeMusicHomeDestination(command) {
  const commandText = String(command ?? '')
    .normalize('NFKC')
    .trim();
  if (
    /^(?:open|launch|visit|go\s+to|открой|запусти|перейди\s+на|abre|abra|ouvre|ouvrez|öffne)\s+(?:you\s*tube\s+music|yt\s*music|ютуб[ -]?(?:музыка|мьюзик)|(?:https:\/\/)?music\.youtube\.com\/?)[.!?]*$/iu.test(
      commandText,
    )
  )
    return 'https://music.youtube.com/';
}

export function youtubePageOpen(view, options) {
  return youtubeOrigin(observedBrowserPageUrl(view, options));
}

const siteOpening = String.raw`(?:open|launch|visit|go\s+to|navigate\s+to|открой|открыть|(?:зайди|перейди)\s+(?:на|в)|ouvre|ouvrez|va\s+sur|abre|abrir|ve\s+a|öffne)`;
const youtubeOpening = new RegExp(
  String.raw`^${siteOpening}\s+(?:(?:the\s+)?(?:website|site)\s+|сайт\s+)?${youtubeSite}`,
  'iu',
);
const browserOpening = new RegExp(
  String.raw`^${siteOpening}\s+(Google Chrome|Chrome|Microsoft Edge|Edge|Firefox|Brave|Vivaldi|Opera(?: GX)?)(?=[\s,.;!?]|$)`,
  'iu',
);
const youtubeSearchStart =
  /^(?:search(?:\s+for)?|find|look\s+(?:up|for)|recommend|suggest|найди|найти|поищи|поискать|посоветуй|подбери|порекомендуй|cherche|recherche|busca|buscar|suche(?:\s+nach)?)\s+/iu;
const creatorRecommendation = [
  /^(?:мне\s+)?(?:(?:какого[- ]нибудь|кого[- ]нибудь|какой[- ]нибудь|хорош(?:его|ий)|интересн(?:ого|ый)|подходящ(?:его|ий)|достой(?:ного|ный)|русскоязычн(?:ого|ый))\s+)*(?:обзорщик(?:а|ов)?|блогер(?:а|ов)?|автор(?:а|ов)?|ютубер(?:а|ов)?|канал(?:а|ы|ов)?)(?:\s+(?:по|про|об?|на тему)\s+(?<topic>\S.*))?$/iu,
  /^(?:me\s+)?(?:(?:a|an|some|good|reliable|great|helpful|interesting)\s+)*(?:reviewers?|creators?|(?:youtube\s+)?channels?|youtubers?)(?:\s+(?:for|about|on|covering)\s+(?<topic>\S.*))?$/iu,
];
const openEndedVideoRequest =
  /^(?:(?:me\s+)?(?:(?:something|anything)(?:\s+(?:good|interesting|cool|fun|funny))?|(?:(?:a|an|some)\s+)?(?:(?:good|interesting|cool|funny|random)\s+)?(?:videos?|clips?))(?:\s+to\s+watch)?|(?:мне\s+)?(?:(?:что|ч[её])[- ]?(?:нибудь|то|либо)(?:\s+(?:годное|хорошее|интересное|классное|прикольное|смешное|посмотреть))?|(?:хорошее\s+|интересное\s+|годное\s+)?(?:видео|ролик)))$/iu;
const youtubeSearchField =
  /\s+(?:in|using|via)\s+(?:the\s+)?(?:youtube(?:['’]s)?\s+)?search\s+(?:bar|box|field|input)\b|\s+(?:в|через)\s+(?:(?:строк|пол)\p{L}*\s+поиска|поиск\p{L}*)(?:\s+(?:на\s+)?(?:ютуб\p{L}*|youtube))?(?=[\s,.;!?]|$)/iu;
const youtubeSearchNextStep =
  /[;\n]|[.!?](?=\s+(?:and|then|also|open|play|show|и|затем|потом|открой|включи|покажи|et|puis|y|luego)(?=\s|[,.;!?]))|\s*[,]?\s+(?:(?:and\s+then|then|after\s+that|затем|потом|puis|ensuite|luego)\s+|(?:and|и|et|y)\s+(?=(?:open|click|play|watch|save|copy|download|show|display|find|search|go|visit|tell|открой|нажми|включи|скачай|покажи|найди|перейди|ouvre|montre|abre|muestra)(?=\s|$)))/iu;
const explicitYoutubeSearchSite = new RegExp(
  String.raw`^(?:(?:on|in|на|в|sur|en|auf)\s+(?:(?:the|le|el)\s+)?)?${youtubeSite}(?:\s+(?:for|pour|de|nach))?\s+`,
  'iu',
);
const trailingYoutubeSearchSite = new RegExp(
  String.raw`\s+(?:on|in|на|в|sur|en|auf)\s+(?:(?:the|le|el)\s+)?${youtubeSite}(?:['’]s\s+search\s+(?:bar|box|field))?(?=[\s,.;!?]|$)`,
  'iu',
);
const stripSearchJoin =
  /^[\s,.;:!?]*(?:(?:and(?:\s+then)?|then|и|затем|потом|et(?:\s+puis)?|puis|ensuite|y(?:\s+luego)?|luego|und)\s+)?(?:\s*(?:uh+|um+|erm+|э+|эм|please|пожалуйста)[,\s]+){0,4}/iu;
const quoteSpans = /"[^"\r\n]*"|“[^”\r\n]*”|«[^»\r\n]*»/gu;
const maskQuoteSpans = (value) => value.replace(quoteSpans, (part) => '\u0001'.repeat(part.length));
const canonicalBrowsers = { chrome: 'Google Chrome', edge: 'Microsoft Edge' };
const externalSearchSite =
  /^(?:google|bing|duckduckgo)(?:\s+for\b|\s*:)|^(?:the\s+)?(?:web|internet)(?:\s+(?:for|about)\b|\s*:)|\s+(?:on|in|via|through|using)\s+(?:the\s+)?(?:google|bing|duckduckgo|web|internet|netflix|spotify|twitch|vimeo)\b|(?:^|\s)(?:в\s+гугле|в\s+интернете|погугли|на\s+нетфликсе)(?=[\s,.;!?]|$)/iu;
const explicitOmnibox =
  /\b(?:in|into|using|via|with)\s+(?:the\s+)?(?:browser(?:['’]s)?\s+)?address\s+bar\b|(?:^|\s)(?:в|через)\s+адресн\p{L}*\s+строк\p{L}*/iu;
const switchDestination = new RegExp(
  String.raw`^(?:${siteOpening}|switch\s+to|переключись\s+на)\s+(?:(?:the|le|el)\s+)?`,
  'iu',
);
const otherNamedDestination =
  /^(?:netflix|spotify|twitch|vimeo|discord|steam|notepad|calculator|microsoft\s+edge|google\s+chrome|firefox|opera|reddit|википедия|блокнот|калькулятор|нетфликс|спотифай|дискорд|стим)(?=[\s,.;!?]|$)/iu;

function switchesAfterYouTubeSearch(command) {
  const next = command.replace(stripSearchJoin, '');
  if (
    /^(?:google|bing|погугли|search\s+(?:google|bing|the\s+web|the\s+internet)|поищи\s+в\s+(?:гугле|интернете))(?=\s)/iu.test(
      next,
    )
  )
    return true;
  const navigation = switchDestination.exec(next);
  if (!navigation) return false;
  const destination = next.slice(navigation[0].length);
  if (otherNamedDestination.test(destination)) return true;
  const address = /^["“«]?(https?:\/\/[^\s"”»<>]+)(?=[\s"”»]|$)/iu.exec(destination)?.[1];
  const url = address ? URL.parse(address) : null;
  return Boolean(url && !url.username && !url.password && !youtubeOrigin(url));
}

/** YouTube scope comes from the owner's words, independently of the current open tab. */
export function ownerYouTubeRequest(goal) {
  if (typeof goal !== 'string' || goal.length > 2000) return null;
  let command = goal
    .trim()
    .replace(
      /^(?:(?:please|пожалуйста|capri|капри|johnny|джонни)[,\s]+|(?:can|could|would)\s+you\s+|(?:можешь|можете)\s+|(?:use\s+(?:my|this|the)\s+(?:pc|computer)|используй\s+(?:мой\s+)?(?:пк|компьютер))\s*(?:to|and|чтобы|[,;:])\s*)+/iu,
      '',
    );
  const mask = maskQuoteSpans(command);
  if (
    /\b(?:do not|don['’]t|never|without)\s+(?:press(?:ing)?\s+enter|submit(?:ting)?|navigat\w*|(?:use|open|visit)\s+(?:a\s+|the\s+)?browser)\b|не\s+(?:нажимай\p{L}*\s+(?:enter|ввод)|отправляй\p{L}*|открывай\s+браузер)/iu.test(
      mask,
    )
  )
    return null;

  const initialBrowser = browserOpening.exec(mask);
  if (initialBrowser) {
    command = command.slice(initialBrowser[0].length).replace(stripSearchJoin, '');
  }
  const opening = youtubeOpening.exec(maskQuoteSpans(command));
  if (opening) command = command.slice(opening[0].length).replace(stripSearchJoin, '');
  const searching = youtubeSearchStart.exec(maskQuoteSpans(command));
  if (!searching) return null;

  let pending = command.slice(searching[0].length);
  const leadingSite = explicitYoutubeSearchSite.exec(maskQuoteSpans(pending));
  if (leadingSite) pending = pending.slice(leadingSite[0].length);
  const queryMask = maskQuoteSpans(pending);
  const next = youtubeSearchNextStep.exec(queryMask);
  const clause = next ? pending.slice(0, next.index) : pending;
  const clauseMask = maskQuoteSpans(clause);
  const trailingSite = trailingYoutubeSearchSite.exec(clauseMask);
  if (
    (!opening && !leadingSite && !trailingSite) ||
    externalSearchSite.test(clauseMask) ||
    explicitOmnibox.test(clauseMask) ||
    /\b(?:do\s+not|don['’]t|never)\s+(?:search|use|open|visit)\b[^.!?;]{0,40}\byoutube\b|не\s+(?:ищи|открывай|используй)\s+(?:(?:на|в)\s+)?(?:ютуб|youtube)/iu.test(
      clauseMask,
    )
  )
    return null;
  const field = youtubeSearchField.exec(clauseMask);
  const searchClauseEnd = Math.max(
    trailingSite ? trailingSite.index + trailingSite[0].length : 0,
    field ? field.index + field[0].length : 0,
  );
  let query = clause
    .slice(0, Math.min(trailingSite?.index ?? clause.length, field?.index ?? clause.length))
    .replace(/[\s,.;!?]+$/u, '')
    .trim();
  const browser = initialBrowser?.[1];
  const browserPreference = browser
    ? { browser: canonicalBrowsers[browser.toLowerCase()] ?? browser }
    : {};
  const explicitField = Boolean(field || (trailingSite && /['’]s\s+search/i.test(trailingSite[0])));
  const endsAtSearch =
    !next && (!searchClauseEnd || /^[\s,.;!?]*$/u.test(clauseMask.slice(searchClauseEnd)));
  if (opening && !explicitField) {
    query = query.replace(/^(?:там|здесь|there)\s+/iu, '');
  }
  const literal = /^(?:"([^"\r\n]+)"|“([^”\r\n]+)”|«([^»\r\n]+)»)$/u.exec(query);
  if (!literal && !explicitField && openEndedVideoRequest.test(query.replace(/\s+there$/iu, ''))) {
    return endsAtSearch ? { recommendation: 'videos', ...browserPreference } : null;
  }
  const unmodifiedQuery = query;
  const creator =
    !literal && creatorRecommendation.map((pattern) => pattern.exec(query)).find(Boolean);
  if (literal) query = (literal[1] ?? literal[2] ?? literal[3]).trim();
  else if (creator) query = creator.groups.topic ?? '';
  else {
    query = query
      .replace(
        /^(?:me\s+)?(?:(?:some|a\s+few|a\s+couple\s+of)\s+)?(?:(?:good|interesting|cool|new|recent)\s+)?(?:videos?|clips?)\s+(?:by|from|about)\s+/iu,
        '',
      )
      .replace(
        /^(?:мне\s+)?(?:несколько\s+)?(?:(?:хороших|интересных|новых)\s+)?(?:видео|ролик\p{L}*)\s+(?:от|про|о)\s+/iu,
        '',
      );
    if (
      /^(?:it|that|this|something|anything|(?:some\s+)?(?:good\s+|interesting\s+)?(?:videos?|clips?)|это|что[- ]нибудь|видео|ролик)$/iu.test(
        query,
      )
    )
      return null;
  }
  if (!query || query.length > 200 || /[\x00-\x1f\x7f"“”«»]/u.test(query)) return null;
  const followUp = next && switchesAfterYouTubeSearch(pending.slice(next.index + next[0].length));
  return {
    query,
    explicitField,
    searchOnly: Boolean(endsAtSearch && (literal || unmodifiedQuery === query)),
    ...(endsAtSearch && creator && { recommendation: 'creator' }),
    ...browserPreference,
    ...(followUp && { followUp: true }),
  };
}

export function ownerYouTubeSearch(goal) {
  const request = ownerYouTubeRequest(goal);
  return request?.query ? request : null;
}

/** Only freshly observed controls on the active YouTube page may receive a search. */
export function youtubeSearchControlState(view, request) {
  const activeWindow = Boolean(view?.window?.windowId && !view.window.modal);
  const activeYoutubeDocument = () => {
    const docs = (view.targets ?? []).filter(
      (target) =>
        target.browserAddress &&
        target.browserDocumentAddress &&
        !target.surface &&
        target.source !== 'vision',
    );
    const current = activeBrowserDocument(view, docs);
    const label = current?.untrustedLabel?.trim();
    const title = view.window.untrustedTitle?.trim() ?? '';
    return label &&
      (title === label || title.startsWith(label + ' - ') || title.startsWith(label + ' — '))
      ? parseBrowserAddress(current.untrustedValue)
      : null;
  };
  const url = activeWindow
    ? (observedBrowserPageUrl(view) ??
      (observedBrowserAddress(view)?.focused ? activeYoutubeDocument() : null))
    : null;
  const page = youtubeOrigin(url);
  const results = Boolean(
    page &&
    request?.query &&
    browserSearchState(view, {
      windowId: view.window.windowId,
      site: 'youtube',
      text: request.query,
    }) === 'ready',
  );
  const unique = (values) => (values.length === 1 ? values[0] : null);
  const nativeControls = page
    ? (view.targets ?? []).filter(
        (target) =>
          target.targetId &&
          !target.browserAddress &&
          !target.browserDocumentAddress &&
          !target.surface &&
          target.source !== 'vision' &&
          target.enabled !== false,
      )
    : [];
  const targets = nativeControls.filter((target) => target.pageContent === true);
  const field = unique(targets.filter((target) => target.browserSearch && target.editable));
  // Chrome exposes the consent dialog separately from the page document.
  const cookieButtons = nativeControls.filter(
    (target) =>
      target.role === 'ControlType.Button' &&
      (target.pageContent === true ||
        youtubeCookieDialogButton.test(target.untrustedLabel?.trim() ?? '')),
  );
  const optionalCookiesBlocked =
    cookieButtons.some((target) => acceptCookiesLabel.test(target.untrustedLabel?.trim() ?? '')) &&
    browserNavigationObstacle(view) === 'cookie_consent';
  const rejectCookies = optionalCookiesBlocked
    ? unique(
        cookieButtons.filter((target) =>
          rejectCookiesLabel.test(target.untrustedLabel?.trim() ?? ''),
        ),
      )
    : null;
  const searchButton = unique(
    targets.filter(
      (target) =>
        !target.editable &&
        target.role === 'ControlType.Button' &&
        (Boolean(field) ||
          /^(?:search|search-button|search-icon(?:-legacy)?|search-toggle)$/iu.test(
            target.automationId ?? '',
          ) ||
          /^\/(?:results\/?)?$/iu.test(url.pathname)) &&
        /^(?:search(?: youtube)?|поиск(?: на youtube)?|найти|buscar|rechercher|suchen)$/iu.test(
          target.untrustedLabel?.trim() ?? '',
        ),
    ),
  );
  return {
    page,
    results,
    field,
    fieldHasQuery: Boolean(field && request?.query && field.untrustedValue === request.query),
    reveal: field ? null : searchButton,
    submit: field ? searchButton : null,
    ...(optionalCookiesBlocked && { optionalCookiesBlocked, rejectCookies }),
  };
}

/** Identify a specific owner-supplied URL for validating the model’s navigation. */
export function explicitBrowserDestination(goal) {
  const match =
    /^(?:please\s+)?(?:open|launch|start)\s+(Google Chrome|Chrome|Microsoft Edge|Edge|Firefox|Brave|Vivaldi|Opera)\s*,?\s*(?:and\s+(?:then\s+)?|then\s+)(?:go\s+to|open|navigate\s+to|visit)\s+(?:"(https?:\/\/[^"\s]+)"|(https?:\/\/[^\s"<>]+?))\s*(?:[.!?](?=\s|$)|$)([\s\S]*)$/iu.exec(
      String(goal).trim(),
    );
  if (!match) return null;
  const suffix = match[4].trim();
  if (
    suffix &&
    !/^leave\s+(?:this|the)\s+(?:tab|page|video)\s+open[.;]?\s*(?:do\s+not\s+sign\s+in\s+or\s+change\s+any\s+settings[.!]?)?$/iu.test(
      suffix,
    )
  )
    return null;
  try {
    const url = new URL(match[2] ?? match[3]);
    if (
      url.href.length > 2048 ||
      url.username ||
      url.password ||
      url.hash ||
      !['http:', 'https:'].includes(url.protocol)
    )
      return null;
    return { browser: match[1], url: url.href };
  } catch {
    return null;
  }
}

/** Only an explicit, literal YouTube search. Do not infer a site from page content. */
export function quotedYouTubeSearch(goal) {
  if (
    requiresPageSearch(goal) ||
    /\b(?:do not|don't|never)\s+(?:search|open|visit|use)\b[^.!?;]{0,50}\byoutube\b|не\s+(?:открывай|ищи|используй)\s+(?:ютуб|youtube)/iu.test(
      goal,
    )
  )
    return null;
  const match =
    /(?:\b(?:go\s+to|visit|open)\s+(?:www\.)?youtube\b|(?:открой|перейди\s+на)\s+(?:ютуб|youtube))\s*[,;:]?\s*(?:(?:and|then|и|затем)\s+)?(?:search\s+for|find|найди|поищи)\s+["“«]([^"”»\r\n]{1,200})["”»]/iu.exec(
      goal,
    );
  return match?.[1]?.trim() || null;
}

const videoTitleKey = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// Keep the exact title separate from the search keywords. A watch page for a
// related music video, anniversary trailer or recommendation is not proof.
export function youtubeWatchRequirement(goal) {
  const query = quotedYouTubeSearch(goal);
  if (!query) return null;
  const suffix = goal.slice(goal.indexOf(query) + query.length + 1);
  const followUp = /^(?:"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|[^.!?\n"“«])*/u.exec(suffix)?.[0] ?? '';
  if (
    /\b(?:do not|don['’]t|never)\s+(?:open|play|watch|click)\b|не\s+(?:открывай|включай|смотри)/iu.test(
      followUp,
    )
  )
    return null;
  const match =
    /(?:\b(?:open|play|watch|click)\s+|(?:открой|включи|посмотри)\s+)(?:the\s+)?(?:video\s+(?:titled|named)\s+)?["“«]([^"”»\r\n]{1,200})["”»]/iu.exec(
      followUp,
    );
  if (match) return { exactTitle: videoTitleKey(match[1]) };
  if (!/\b(?:open|play|watch|click)\b|открой|включи|посмотри/iu.test(followUp)) return null;
  const teaser = /\bteaser\b|тизер/iu.test(followUp);
  const trailer = /\btrailer\b|трейлер/iu.test(followUp);
  if (teaser || trailer) {
    const topic = videoTitleKey(query)
      .split(' ')
      .filter(
        (word) =>
          word.length > 2 &&
          !/^(?:the|for|official|teaser|trailer|video|netflix|youtube|официальн\p{L}*|тизер|трейлер)$/u.test(
            word,
          ),
      );
    return { teaser, trailer, topic, netflix: /\bofficial\s+netflix\b/iu.test(followUp) };
  }
  return { watchPage: true };
}

export function exactYoutubeVideoTarget(view, requirement) {
  if (!requirement?.exactTitle || browserPageState(view)?.site !== 'youtube') return null;
  const matches = (view.targets ?? []).filter(
    (target) =>
      target.pageContent === true &&
      target.role === 'ControlType.Hyperlink' &&
      target.targetId &&
      videoTitleKey(target.untrustedLabel) === requirement.exactTitle,
  );
  return matches.length === 1 ? matches[0].targetId : null;
}

export function youtubeWatchVerified(view, requirement) {
  if (!requirement) return true;
  const url = observedBrowserPageUrl(view);
  if (!url || view.window?.modal) return false;
  if (
    !youtubeOrigin(url) ||
    url.pathname !== '/watch' ||
    !/^[\w-]{11}$/.test(url.searchParams.get('v') ?? '')
  )
    return false;
  const rawTitle = String(view.window?.untrustedTitle ?? '');
  const title = videoTitleKey(rawTitle.replace(/\s+[-–—]\s+YouTube(?:\s+[-–—]\s+.*)?$/iu, ''));
  const words = new Set(title.split(' '));
  if (requirement.exactTitle) return title === requirement.exactTitle;
  if (requirement.watchPage) return Boolean(title && title !== 'youtube');
  const netflixChannel = (view.targets ?? []).some(
    (target) =>
      target.pageContent === true &&
      !target.editable &&
      /^netflix(?: anime| geeked)?$/iu.test(String(target.untrustedLabel ?? '').trim()) &&
      /^https:\/\/(?:www\.)?youtube\.com\/@netflix(?:anime|geeked)?\/?$/iu.test(
        target.untrustedValue ?? '',
      ),
  );
  return Boolean(
    title &&
    (!requirement.teaser || words.has('teaser') || words.has('тизер')) &&
    (!requirement.trailer || words.has('trailer') || words.has('трейлер')) &&
    requirement.topic.every((word) => words.has(word)) &&
    (!requirement.netflix || netflixChannel),
  );
}

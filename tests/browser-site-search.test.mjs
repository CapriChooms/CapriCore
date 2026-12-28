// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  browserNavigationObstacle,
  browserNavigationState,
  ownerYouTubeRequest,
  ownerYouTubeSearch,
  youtubeCreatorCandidates,
  youtubeSearchControlState,
} from '../apps/desktop/browser-search-state.mjs';
import {
  siteSearchStepAllowed,
  youtubeSearchProgress,
} from '../apps/desktop/computer-site-search.mjs';

const query = 'Cyberpunk Edgerunners 2';
const request = { query, explicitField: false, searchOnly: true };
const chainedRequest = { ...request, searchOnly: false };
const youtube = 'https://www.youtube.com/';

test('ordered and explicit YouTube requests retain the exact search and named browser', () => {
  for (const [command, expected] of [
    [`Open YouTube and find ${query}`, request],
    [`зайди на ютуб и найди ${query}`, request],
    [`Open youtube.com and find ${query}`, request],
    [`Open https://www.youtube.com/ and find ${query}`, request],
    [`Ouvre YouTube et cherche ${query}`, request],
    [`Abre YouTube y busca ${query}`, request],
    [`Find ${query} on YouTube.`, request],
    [`Search YouTube for ${query}`, request],
    [
      `Use my computer to open Chrome, go to YouTube, then uh find ${query}`,
      { ...request, browser: 'Google Chrome' },
    ],
    [
      `Open Edge, then find ${query} on YouTube in the search bar.`,
      { ...request, browser: 'Microsoft Edge', explicitField: true },
    ],
    [
      `Open YouTube, then search for "${query}?" in the YouTube search box`,
      { ...request, query: query + '?', explicitField: true },
    ],
    [
      `Find "${query} and then Google" on YouTube`,
      { ...request, query: query + ' and then Google' },
    ],
    [`Open YouTube and find ${query}, then open Netflix.`, { ...chainedRequest, followUp: true }],
    [`Find ${query} on YouTube then Google something else.`, { ...chainedRequest, followUp: true }],
    [
      `Open YouTube and find ${query}; go to https://example.com/`,
      { ...chainedRequest, followUp: true },
    ],
    [`Open YouTube and find ${query}, then open the first video.`, chainedRequest],
    [
      `Open YouTube and find ${query}, then open the first video, then open Netflix.`,
      chainedRequest,
    ],
    [
      `Open YouTube and find ${query}; go to https://www.youtube.com/watch?v=abcdefghijk`,
      chainedRequest,
    ],
    [`Открой YouTube, найди ${query} и включи первое видео`, chainedRequest],
    [`Find Google Pixel on YouTube`, { ...request, query: 'Google Pixel' }],
    [`Find some good videos from Marmok on YT`, { ...chainedRequest, query: 'Marmok' }],
    [
      'открой ютубчик и найди какого-нибудь хорошего обзорщика по вар тандеру авиация',
      { ...chainedRequest, query: 'вар тандеру авиация', recommendation: 'creator' },
    ],
    [
      'Recommend a good reviewer about War Thunder aviation on YouTube.',
      { ...chainedRequest, query: 'War Thunder aviation', recommendation: 'creator' },
    ],
    [
      'Открой ютьюбчик и найди хорошего обзорщика про авиацию, потом открой Steam.',
      { ...chainedRequest, query: 'авиацию', followUp: true },
    ],
  ]) {
    assert.deepEqual(ownerYouTubeSearch(command), expected, command);
  }
});

test('off-site, draft, negative and quoted instructions do not imply YouTube search', () => {
  for (const command of [
    'Open YouTube.',
    `Open YouTube and find ${query} in the address bar`,
    `Open YouTube and search the web for ${query}`,
    `Open YouTube then search Google for ${query}`,
    `Open YouTube then search Google: ${query}`,
    `Open YouTube then search for ${query} on Netflix`,
    `Open YouTube then Google ${query}`,
    `Open YouTube and find ${query} via Google`,
    `Open YouTube and find ${query} without pressing Enter`,
    `Find ${query} but don't search on YouTube`,
    `Do not open YouTube and find ${query}`,
    `Open YouTube Music and find ${query}`,
    `Открой ютубчик музыку и найди ${query}`,
    `Open youtube.com.evil.example and find ${query}`,
    `Type "Open YouTube and find ${query}" into Notepad`,
    `Search for "on YouTube" on Google`,
  ]) {
    assert.equal(ownerYouTubeSearch(command), null, command);
  }
});

test('open-ended YouTube requests do not turn into literal search queries', () => {
  for (const command of [
    'Открой ютубчик и найди там что-нибудь годное.',
    'Open YouTube and find something good there.',
    'Find me something interesting on YouTube.',
  ]) {
    assert.equal(ownerYouTubeSearch(command), null, command);
    assert.deepEqual(ownerYouTubeRequest(command), { recommendation: 'videos' }, command);
  }
  assert.deepEqual(ownerYouTubeRequest('Open Chrome, go to YouTube and find something good.'), {
    recommendation: 'videos',
    browser: 'Google Chrome',
  });
  for (const command of [
    'Open YouTube and find something good, then play it.',
    'Open YouTube and search for something good in the address bar.',
    'Do not open YouTube and find something good.',
  ]) {
    assert.equal(ownerYouTubeRequest(command), null, command);
  }
  assert.deepEqual(ownerYouTubeSearch('Открой ютубчик и найди там Мармока.'), {
    ...request,
    query: 'Мармока',
  });
  assert.deepEqual(ownerYouTubeSearch('Найди «там что-нибудь годное» на YouTube.'), {
    ...request,
    query: 'там что-нибудь годное',
  });
});

const omnibox = (value, focused = false) => ({
  targetId: 'omnibox',
  untrustedValue: value,
  editable: true,
  browserAddress: true,
  focused,
});
const searchField = {
  targetId: 'search-field',
  pageContent: true,
  browserSearch: true,
  editable: true,
  focused: true,
  untrustedValue: query,
};
const searchButton = {
  targetId: 'search-button',
  pageContent: true,
  untrustedLabel: 'Найти',
  role: 'ControlType.Button',
};

test('creator evidence requires a current YouTube result and a native author link beside a video', () => {
  const search = { query: 'вар тандеру авиация' };
  const address =
    'https://www.youtube.com/results?search_query=' + encodeURIComponent(search.query);
  const link = (untrustedLabel, untrustedValue, extra) => ({
    untrustedLabel,
    untrustedValue,
    role: 'ControlType.Hyperlink',
    pageContent: true,
    ...extra,
  });
  const url = 'https://www.youtube.com/@FlightChannel';
  const videoTitle = 'Авиация War Thunder для начинающих';
  const targets = [
    omnibox(address),
    link('Go to channel Flight Channel', url), // Thumbnail can precede all result titles.
    link(videoTitle, 'https://www.youtube.com/watch?v=Q2vI5bEfG7s'),
    link('Имитатор канала', 'https://youtube.com.example.org/@NotAChannel'),
    link('Тот же канал вне страницы', 'https://www.youtube.com/@WrongPage', { pageContent: false }),
    link('Flight Channel', url + '?tracking=ignored'),
  ];
  const view = { window: { windowId: '44', untrustedTitle: `${search.query} - YouTube` }, targets };
  assert.deepEqual(youtubeCreatorCandidates(view, search), [
    { name: 'Flight Channel', evidence: 'Flight Channel', url, videoTitle },
  ]);
  assert.deepEqual(youtubeCreatorCandidates(view, { query: 'some other topic' }), []);
  assert.deepEqual(
    youtubeCreatorCandidates({ ...view, targets: targets.slice(0, -1) }, search),
    [],
  );
  const complete = { site: 'youtube', phase: 'complete', recommendation: 'creator' };
  assert.equal(siteSearchStepAllowed(complete, { action: 'scroll', amount: -2 }, view), true);
  assert.equal(
    siteSearchStepAllowed(complete, { action: 'click', targetId: 'example' }, view),
    false,
  );
});

test('grouped Chrome links pair each author with the video in its row', () => {
  const search = { query: 'вар тандеру авиация' };
  const address =
    'https://www.youtube.com/results?search_query=' + encodeURIComponent(search.query);
  const rows = [
    {
      title: 'Авиабои для начинающих',
      video: 'Q2vI5bEfG7s',
      author: 'Flight Channel',
      slug: 'FlightChannel',
      titleY: 22,
      authorY: 26,
      authorX: 30,
    },
    {
      title: 'War Thunder глазами новичка',
      video: 'ZfJMHNm1wRc',
      author: 'New Pilot',
      slug: 'NewPilot',
      titleY: 44,
      authorY: 48,
      authorX: 32,
    },
    {
      title: 'How to survive an air battle',
      video: 'A5LxiRqN9Pk',
      author: 'Air Combat',
      slug: 'AirCombat',
      titleY: 66,
      authorY: 71,
      authorX: 30,
    },
    {
      title: 'Основные авиационные манёвры',
      video: 'ReFsiGYzLi4',
      author: 'Flight Guide',
      slug: 'FlightGuide',
      titleY: 88,
      authorY: 93,
      authorX: 31,
    },
  ];
  const link = (untrustedLabel, untrustedValue, position) => ({
    untrustedLabel,
    untrustedValue,
    position,
    role: 'ControlType.Hyperlink',
    pageContent: true,
  });
  // Chrome's native control tree can list all the titles before any author bylines.
  const targets = [
    omnibox(address),
    ...rows.map(({ title, video, titleY }) =>
      link(title, `https://www.youtube.com/watch?v=${video}`, { x: 37, y: titleY }),
    ),
    ...rows
      .toReversed()
      .map(({ author, slug, authorX, authorY }) =>
        link(author, `https://www.youtube.com/@${slug}`, { x: authorX, y: authorY }),
      ),
  ];
  const view = { window: { windowId: '44', untrustedTitle: `${search.query} - YouTube` }, targets };
  const matches = new Map(
    youtubeCreatorCandidates(view, search).map((candidate) => [candidate.name, candidate]),
  );
  assert.equal(matches.size, rows.length);
  for (const { title, author, slug } of rows) {
    assert.deepEqual(matches.get(author), {
      name: author,
      evidence: author,
      url: `https://www.youtube.com/@${slug}`,
      videoTitle: title,
    });
  }
  const targetsWithoutPositions = targets.map(({ position, ...target }) => target);
  assert.deepEqual(
    youtubeCreatorCandidates({ ...view, targets: targetsWithoutPositions }, search),
    [],
  );
});

const window = { windowId: '44', untrustedTitle: 'YouTube - Google Chrome' };
const document = (value, untrustedLabel = 'YouTube') => ({
  targetId: 'document',
  browserAddress: true,
  browserDocumentAddress: true,
  untrustedLabel,
  untrustedValue: value,
});

test('a focused Chrome draft does not hide a matching active native YouTube document', () => {
  const targets = [omnibox(query, true), document(youtube), searchField, searchButton];
  const state = youtubeSearchControlState({ window, targets }, request);
  assert.deepEqual(state, {
    page: true,
    results: false,
    field: searchField,
    fieldHasQuery: true,
    reveal: null,
    submit: searchButton,
  });
  for (const otherDocument of [
    document('https://youtube.com.evil.example/'),
    document('https://www.youtube.com:9999/'),
    document(youtube, 'Background tab'),
    { ...document(youtube), source: 'vision' },
  ]) {
    const state = youtubeSearchControlState(
      {
        window,
        targets: [omnibox(query, true), otherDocument, searchField, searchButton],
      },
      request,
    );
    assert.equal(state.page, false);
    assert.equal(state.field, null);
  }
});

test('implicit search only reveals or uses a unique fresh native control on the current page', () => {
  let state = youtubeSearchControlState(
    {
      window,
      targets: [omnibox(youtube), searchButton, { ...searchField, source: 'vision' }],
    },
    request,
  );
  assert.equal(state.field, null);
  assert.equal(state.reveal, searchButton);
  assert.equal(state.submit, null);
  state = youtubeSearchControlState(
    {
      window,
      targets: [omnibox(youtube + '@a-channel'), searchButton],
    },
    request,
  );
  assert.equal(state.reveal, null);
  state = youtubeSearchControlState(
    {
      window,
      targets: [
        omnibox(youtube),
        searchButton,
        { ...searchButton, targetId: 'other-search-button' },
      ],
    },
    request,
  );
  assert.equal(state.reveal, null);
  state = youtubeSearchControlState(
    {
      window: { ...window, modal: true },
      targets: [omnibox(youtube), searchButton],
    },
    request,
  );
  assert.equal(state.page, false);
  assert.equal(state.reveal, null);
});

test('a YouTube cookie dialog permits only the verified optional-cookie rejection', () => {
  const consent = (targetId, verb) => ({
    ...searchButton,
    targetId,
    pageContent: false,
    untrustedLabel: `${verb} the use of cookies and other data for the purposes described`,
  });
  const reject = consent('reject-cookies', 'Reject');
  const accept = consent('accept-cookies', 'Accept');
  const view = { window, targets: [omnibox(youtube), searchField, searchButton, reject, accept] };
  assert.equal(browserNavigationObstacle(view), 'cookie_consent');
  const state = youtubeSearchProgress(view, request, {}, true);
  assert.equal(state.optionalCookiesBlocked, true);
  const allowedClick = (targetId) =>
    siteSearchStepAllowed(state, { action: 'click', targetId }, view);
  assert.equal(allowedClick(reject.targetId), true);
  assert.equal(allowedClick(accept.targetId), false);
  assert.equal(allowedClick(searchButton.targetId), false);
  const blocked = youtubeSearchProgress(
    { ...view, targets: view.targets.filter((target) => target !== reject) },
    request,
    {},
    true,
  );
  assert.equal(blocked.optionalCookiesBlocked, true);
  assert.equal(blocked.revealId, undefined);
});

test('matching query is complete only on verified YouTube results, including localized layout', () => {
  const publicResults =
    'https://m.youtube.com/results?hl=ru&search_query=' + encodeURIComponent(query);
  const initial = { window, targets: [omnibox(youtube), searchField] };
  assert.equal(youtubeSearchControlState(initial, request).results, false);
  const active = {
    window: { ...window, untrustedTitle: query + ' - YouTube - Google Chrome' },
    targets: [omnibox(publicResults)],
  };
  assert.equal(youtubeSearchControlState(active, request).results, true);
  assert.equal(
    youtubeSearchControlState(active, { query: 'Cyberpunk Edgerunners' }).results,
    false,
  );
  assert.equal(
    youtubeSearchControlState(
      {
        ...active,
        window: { ...window, untrustedTitle: 'YouTube - Google Chrome' },
      },
      request,
    ).results,
    false,
  );
  assert.equal(
    youtubeSearchControlState(
      {
        window,
        targets: [...active.targets, { ...searchButton, untrustedLabel: 'Фильтры' }],
      },
      request,
    ).results,
    true,
  );
  assert.equal(
    browserNavigationState(
      {
        window,
        targets: [omnibox('https://m.youtube.com/?hl=ru')],
      },
      { windowId: window.windowId, navigationUrl: youtube },
    ),
    'ready',
  );
});

// SPDX-License-Identifier: GPL-3.0-only
export const WEB_SEARCH_NOTICES = Object.freeze({
  empty: 'Web search found no results.',
  sensitive_query: 'Web search was skipped because the request may contain private credentials.',
  rate_limited:
    'Web search is unavailable: Keenable’s rate limit was reached. Try again later or choose another search engine in Settings.',
  key_rejected:
    'Web search is unavailable: Keenable rejected the API key in KEENABLE_API_KEY. Check or remove it.',
  credits_exhausted:
    'Web search is unavailable: the Keenable account is out of credits. Add credits or choose another search engine in Settings.',
});

export function webSearchSettings(value) {
  const engine = ['wikipedia', 'duckduckgo', 'keenable'].includes(value?.engine)
    ? value.engine
    : 'duckduckgo';
  const sort = value?.sort === 'title' ? 'title' : 'relevance';
  const domains = typeof value?.domains === 'string' ? value.domains : '';
  const list = [
    ...new Set(
      domains
        .toLowerCase()
        .split(/[,\s]+/u)
        .filter(Boolean),
    ),
  ];
  if (
    domains.length > 512 ||
    list.length > 12 ||
    list.some((domain) => !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u.test(domain))
  )
    throw new Error('Enter up to 12 website domains without paths or URLs.');
  return { engine, sort, domains: list.join(', '), exclude: value?.exclude === true };
}

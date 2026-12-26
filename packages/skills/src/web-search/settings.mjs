// SPDX-License-Identifier: GPL-3.0-only
export const WEB_SEARCH_NOTICES = Object.freeze({
  empty: 'Web search found no results.',
  sensitive_query: 'Web search was skipped because the request may contain private credentials.',
  keenable_rate_limited:
    'Keenable reached its search limit. Try again later or choose another search engine.',
  keenable_key_rejected:
    'Keenable did not accept the API key. Check KEENABLE_API_KEY or remove it to use keyless search.',
  keenable_credits_exhausted:
    'The Keenable account has no search credits left. Add credits or choose another search engine.',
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

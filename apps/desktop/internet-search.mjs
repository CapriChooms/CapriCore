// SPDX-License-Identifier: GPL-3.0-only
export {
  prepareInternetSearch,
  WEB_SEARCH_INSTRUCTION,
} from '../../packages/skills/src/web-search/index.mjs';

const offlineRequest = [
  /^(?:without (?:using|searching|browsing) (?:the )?(?:internet|web)|(?:please )?(?:don['’]t|do not|never) (?:search|browse|use) (?:the )?(?:internet|web)|(?:please )?(?:answer|respond) offline)\b/iu,
  /^(?:пожалуйста[, ]+)?(?:без (?:интернета|веб-поиска|поиска в интернете)|не (?:ищи|поищи|смотри) в интернете|не используй (?:интернет|веб-поиск)|ответь офлайн)(?:$|[\s,.!?])/iu,
  /^(?:sans (?:internet|faire de recherche|chercher sur (?:le web|internet))|ne (?:cherche|navigue) pas sur (?:le web|internet))\b/iu,
  /^(?:sin (?:internet|usar (?:el )?internet|buscar en (?:la web|internet))|no (?:uses internet|busques en (?:la web|internet)))\b/iu,
];

export function declinesInternetSearch(text) {
  return text
    .split(/[.!?。！？;\r\n]\s*/u)
    .some((clause) => offlineRequest.some((pattern) => pattern.test(clause.trim())));
}

const address =
  /^(?:(?:hey|hi|привет)[,\s]+)?(?:capri|капри|johnny(?: silverhand)?|джон+и(?: сильверхенд)?)[,:]\s*/iu;
const polite = /^(?:(?:can|could|would) you\s+|можешь\s+)?(?:(?:please|пожалуйста)[,\s]+)?/iu;
const webCommands = [
  /^(?:search|look up|look)\s+(?:(?:on|in)\s+)?(?:the\s+)?(?:web|internet|online)\s+(?:(?:for|about)\s+)?(.+)$/iu,
  /^(?:search\s+(?:google|bing|duckduckgo)|google)\s+for\s+(.+)$/iu,
  /^(?:search\s+for|look up)\s+(.+?)\s+(?:online|on\s+the\s+web|on\s+google)[.!?]*$/iu,
  /^(?:погугли|загугли)\s+(.+)$/iu,
  /^(?:поищи|найди|проверь|посмотри)\s+(?:в\s+интернете|в\s+сети|онлайн|в\s+гугле)\s+(.+)$/iu,
  /^(?:поищи|найди|проверь|посмотри)\s+(.+?)\s+(?:в\s+интернете|в\s+сети|онлайн|в\s+гугле)[.!?]*$/iu,
  /^(?:busca|busque)\s+(?:en\s+internet|en\s+la\s+web|en\s+línea)\s+(.+)$/iu,
  /^(?:cherche|cherchez|recherche|recherchez)\s+(?:sur\s+internet|sur\s+le\s+web|en\s+ligne)\s+(.+)$/iu,
];

/** Recognize an owner command to search. Ordinary questions still go to the model. */
export function explicitInternetQuery(text) {
  if (typeof text !== 'string' || /[\r\n]/u.test(text)) return null;
  const command = text.trim().replace(address, '').replace(polite, '');
  for (const pattern of webCommands) {
    const query = pattern.exec(command)?.[1];
    if (query) return query.replace(/[.!?。！？]+$/u, '').trim();
  }
  return null;
}

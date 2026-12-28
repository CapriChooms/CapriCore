// SPDX-License-Identifier: GPL-3.0-only
// Service names in a quoted title or a pasted command do not route a turn.
export const quoted = /"[^"\r\n]*"|“[^”\r\n]*”|«[^»\r\n]*»|「[^」\r\n]*」/gu;
export const playerMention = /\bspotify\b|спотиф/iu;
export const anotherPlayer = /\byoutube\b|\b(?:apple music|deezer|soundcloud|tidal)\b|ютуб/iu;
export const playbackPhrase =
  /^(?:play|put on|turn on|включи|поставь|воспроизведи|проиграй|joue|mets|reproduce|pon|toca|spiele)\s+(.+)$/iu;
export const indefiniteTrack =
  /^(?:(?:a|some|any|random|any random)\s+(?:song|track)|(?:какую-нибудь|любую)\s+песню)$/iu;

export function cleanTrack(value) {
  return value
    ?.trim()
    .replace(
      /^(?:"([^"]+)"|«([^»]+)»|“([^”]+)”|「([^」]+)」)$/u,
      (_, plain, french, curly, japanese) => plain ?? french ?? curly ?? japanese,
    )
    .trim();
}

// Only nominate a turn for a scoped model decision. An unqualified
// request retains its existing default-player rules. The player name
// itself never authorizes or determines an action.
export function playerCandidate(text) {
  if (text.length > 500) return false;
  const scope = text.replace(quoted, '');
  if (anotherPlayer.test(scope) || /[\r\n;{}<>]/u.test(scope)) return false;
  if (!playerMention.test(scope)) return playerMention.test(text) ? false : undefined;
  if (!scope.replace(playerMention, '').match(/[\p{L}\d]/u)) return false;
  return !/^(?:do not|don['’]t|never|не|no|não|ne|nicht)\s/iu.test(scope.trim());
}

const normalize = (value) => value.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();

// A plan is not a license to send the full prompt or an invented name
// as a search query. All playback search text must occur in the request.
export function groundedPlaybackQuery(text, query) {
  const request = normalize(text);
  const title = normalize(query);
  if (!title || title === request || !request.includes(title)) return false;
  if (playerMention.test(title) || anotherPlayer.test(title)) return false;
  return !(playbackPhrase.test(title) && request.startsWith(title + ' '));
}

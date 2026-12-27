// SPDX-License-Identifier: GPL-3.0-only
import { LOCAL_RUNNER_POLICY } from '../../packages/runtime/src/providers/runner-policy.mjs';
import { youtubeMusicCollections } from '../../integrations/youtube-music/service.mjs';
import { groundedPlaybackQuery } from './music-wording.mjs';
import { validateCommand } from '../../integrations/spotify/service.mjs';
import { matchesPlannerSchema } from './planner-json.mjs';

const shape = (action, properties = {}, required = []) => ({
  type: 'object',
  additionalProperties: false,
  required: ['action', ...required],
  properties: { action: { const: action }, ...properties },
});
const planFailure = (player, reason, httpStatus, cause) =>
  Object.assign(new Error(`${player} request could not be planned.`), {
    code: `CAPRI_${player === 'YouTube Music' ? 'YOUTUBE_MUSIC' : 'SPOTIFY'}_PLAN_${reason}`,
    ...(Number.isInteger(httpStatus) ? { httpStatus } : {}),
    ...(cause ? { cause } : {}),
  });
export const SPOTIFY_PLAN_SCHEMA = {
  anyOf: [
    ...['start', 'none', 'resume', 'pause', 'next', 'previous'].map((action) => shape(action)),
    shape(
      'play',
      {
        query: { type: 'string', minLength: 1, maxLength: 180 },
        type: { type: 'string', enum: ['track', 'album', 'artist', 'playlist'] },
      },
      ['query'],
    ),
    shape('volume', { value: { type: 'number', minimum: 0, maximum: 100 } }, ['value']),
    shape('volume', { delta: { type: 'number', minimum: -100, maximum: 100 } }, ['delta']),
  ],
};
const YOUTUBE_MUSIC_PLAN_SCHEMA = {
  anyOf: [
    ...['none', 'open', 'status', 'start', 'resume', 'pause', 'next', 'previous'].map((action) =>
      shape(action),
    ),
    ...['play', 'search'].map((action) =>
      shape(
        action,
        {
          query: { type: 'string', minLength: 1, maxLength: 180 },
          collection: { type: 'string', enum: youtubeMusicCollections },
        },
        ['query'],
      ),
    ),
    ...SPOTIFY_PLAN_SCHEMA.anyOf.slice(-2),
  ],
};

/** A small, isolated skill plan. Native tool syntax and old gateway history
 * cannot become either a command or a spoken reply at this boundary. */
export function spotifyPlanner({
  url,
  model,
  params = {},
  modelCapabilities,
  fetchImpl = fetch,
  player = 'Spotify',
}) {
  const base = new URL(url);
  if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || base.username || base.password)
    throw new Error('Music planning requires the local inference boundary.');
  const youtubeMusic = player === 'YouTube Music';
  const schema = youtubeMusic ? YOUTUBE_MUSIC_PLAN_SCHEMA : SPOTIFY_PLAN_SCHEMA;
  const instruction = youtubeMusic
    ? 'Translate one owner instruction concerning YouTube Music into matching JSON. YouTube Music has already been selected, so the owner need not name it. Understand any language. No prose or tool calls. Keep only the actual name in query, without quotes or request words. For a named playlist or album, set collection to playlist or album. For the owner’s own or saved playlists and albums use library_playlist or library_album instead. Omit collection for tracks and artists. Never invent a title. Use play for requested named playback (for example, "Play Hikari") and search to show results. A generic request to play music with no name means start. Use resume only when asked to continue existing playback. Use open to visit YouTube Music and status only for an actual question about what is currently playing. For the player volume, use volume with value for a target level ("set it to fifty percent") or delta for a signed change in percentage points ("increase it by ten percent"). For system volume return none. For a capability question, conversation, lyrics, comparison, games, videos, quoted, negated, hypothetical, unrelated or compound task return none. Do not substitute for Spotify, standard YouTube or generic desktop control. Only the latest owner text is supplied and music is never selected by guessing a query.'
    : `Translate the latest owner request in ANY language into one Spotify playback action. Output only matching JSON. The owner chooses the language; never translate a title.
{"action":"start"} means play ANY music, some music, a song, any song, random music, turn music on. No specific title needed. If asked to open the player and play music, start.
{"action":"resume"} means continue paused playback.
{"action":"play","query":"TITLE"} requires a specific song/artist/album/genre or playlist name COPIED from the request. Strip verbs, player names, quotes and particles. "Play The Harbor on Spotify" → {"action":"play","query":"The Harbor"}. "Play a song" → {"action":"start"}. Only set type when requested.
Use pause, next, previous, or player volume only on explicit request. Value is an absolute percent. Delta is a signed change.
{"action":"none"} for conversation, negation, quotes, lyrics, comparisons, other players, games, videos, ambiguous references, hypothetical or multi-step requests. Merely opening an app is not playback. "Play that song" → {"action":"none"}.`;
  return async (text, { signal } = {}) => {
    const requestSignal = AbortSignal.any([
      ...(signal ? [signal] : []),
      AbortSignal.timeout(45000),
    ]);
    const response = await fetchImpl(new URL('/api/chat', base), {
      method: 'POST',
      redirect: 'error',
      signal: requestSignal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        ...LOCAL_RUNNER_POLICY,
        ...(!modelCapabilities || modelCapabilities.includes('thinking') ? { think: false } : {}),
        options: { ...params, temperature: 0, num_predict: 192 },
        format: schema,
        messages: [
          {
            role: 'system',
            content: instruction,
          },
          { role: 'user', content: text },
        ],
      }),
    }).catch((error) => {
      requestSignal.throwIfAborted();
      throw planFailure(player, 'HTTP_ERROR', undefined, error);
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw planFailure(player, 'HTTP_ERROR', response.status);
    }
    try {
      const raw = await response.text();
      if (raw.length > 8192) throw new Error();
      const packet = JSON.parse(raw);
      if (
        packet.done !== true ||
        packet.done_reason === 'length' ||
        packet.message?.tool_calls?.length
      )
        throw new Error();
      const content = packet.message?.content;
      // Some external providers return a fenced JSON object even in JSON mode.
      const fenced = /^\s*```(?:json)?[ \t]*\r?\n(\{[\s\S]*\})\s*```\s*$/iu.exec(content);
      const plan = JSON.parse(fenced?.[1] ?? content);
      if (!matchesPlannerSchema(plan, schema)) throw new Error();
      if (plan.action === 'none') return null;
      if (youtubeMusic) return plan;
      if (plan.action === 'play' && !groundedPlaybackQuery(text, plan.query)) throw new Error();
      // Spotify resumes its current context for generic music. No search
      // request leaves the app unless a title was given.
      return validateCommand(plan.action === 'start' ? { action: 'resume' } : plan);
    } catch {
      requestSignal.throwIfAborted();
      throw planFailure(player, 'INVALID');
    }
  };
}

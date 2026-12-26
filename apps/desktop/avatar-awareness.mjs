// SPDX-License-Identifier: GPL-3.0-only
import { hatSocket } from './renderer/new-year/santa-skin.mjs';
import { letterSeason } from './renderer/new-year/season.mjs';

// Keep this single cosmetic fact independent of the language-specific pose
// classifier. Never insert arbitrary renderer strings into a system message.
export function outfitInstructions(headwear) {
  if (headwear === 'santa-hat')
    return [
      'You are wearing a red Santa hat with white trim, a white pom-pom, stars and a gold lightning bolt. Mention it only when relevant. Your current appearance supersedes older messages.',
    ];
  if (headwear === 'none')
    return [
      'Your head is uncovered right now. Mention this only when relevant. Your current appearance supersedes older messages.',
    ];
  return [];
}

export const AVATAR_REPLY_INSTRUCTION =
  'The companionAvatar field describes your onscreen body. Use it for questions or comments about your visible appearance or pose. On those turns, answer in the first person using the relevant supplied detail and correct mistaken assumptions. For other questions leave the avatar out of your answer. For questions about an attached image, use the image itself.';

const appearance =
  'Very large, jagged bright red hair, an angular neon-green face and large blue cybernetic eyes.';

const forms = {
  portrait: 'Character visible in the home window.',
  desktop: 'Character visible on the desktop outside the home window.',
  compact: 'Only the compact signal core is visible.',
  dialogue: 'Only the dialogue is visible.',
  moving: 'The avatar is moving between positions.',
  hidden: 'The character is currently off-screen or its pose is unavailable.',
};

const actions = {
  wink: 'Winking',
  gaze: 'Looking around',
  surprise: 'Showing surprise',
  laugh: 'Laughing',
  excited: 'Showing excitement',
  sleepy: 'Looking sleepy',
};

/** Descriptive data from the app's own artwork and presentation, with no screen or app access. */
export function describeOwnAvatar({
  mode,
  frame,
  expression,
  activity,
  placement,
  character,
  characterId = 'capri',
  characterName,
  santaHatReady = false,
  now = new Date(),
}) {
  const state = {
    form: forms[mode],
    ...(characterId && characterName && { name: characterName }),
    ...(characterId && {
      appearance:
        characterId === 'capri'
          ? appearance
          : characterId === 'johnny'
            ? 'Shoulder-length dark hair, beard, black armored vest and a silver cybernetic left arm.'
            : 'A violet mannequin with a smooth bald head and a layered animated face.',
    }),
  };
  if (!character) return { ...state, form: 'The character artwork is unavailable.' };
  if (!frame || !['portrait', 'desktop'].includes(mode)) return state;
  const pose =
    mode === 'desktop' && ['ceiling_hands', 'ceiling_feet'].includes(frame.pose)
      ? `Hanging ${frame.pose === 'ceiling_feet' ? 'upside down by the feet' : 'by both hands'} from ${placement === 'window' ? 'a window edge' : 'the top edge of the screen, like a ceiling'}.`
      : mode === 'desktop' && frame.pose === 'seat' && placement !== 'window'
        ? 'Sitting on a desktop edge.'
        : frame.pose === 'idle'
          ? 'Standing.'
          : frame.description;
  return {
    ...state,
    ...(characterId === 'capri' && letterSeason(now).active && hatSocket(frame.id)
      ? { headwear: santaHatReady ? 'santa-hat' : 'none' }
      : {}),
    ...(pose && { pose }),
    ...(frame.pose === 'sleep' && { action: 'Sleeping with eyes closed' }),
    ...(frame.pose !== 'sleep' &&
      frame.kind !== 'reviewed_music' &&
      expression && {
        expression: ['neutral', 'neutral_small_smile'].includes(expression)
          ? 'relaxed with a small smile'
          : expression.replace(/^idle-/, '').replaceAll('_', ' '),
        ...(actions[activity] && { action: actions[activity] }),
      }),
  };
}

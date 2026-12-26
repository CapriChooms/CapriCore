// SPDX-License-Identifier: GPL-3.0-only
import lore from '../../config/cyberpunk-lore.json' with { type: 'json' };

const normalize = (text) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
const unsegmentedScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const reference = [...lore.world, ...lore.characters].map((entry) => ({
  ...entry,
  keys: entry.aliases.map(normalize),
}));
const companionLoreNames = new Map([
  ['capri', 'Capri (Capricorn)'],
  ['johnny', 'Johnny Silverhand'],
]);
const capriName = /^(?:capri|капри|カプリ|卡普里)$/u;
const capriTopic =
  /(?:\b(?:who is|about) capri\b|\bcapri s (?:origins?|backstory|past)\b|кто такая капри|истори[яию] капри|происхождение капри|(?:про|об?) капри|カプリ(?:とは|は誰)|卡普里是谁)/u;
const selfTopic =
  /(?:\b(?:who are you|your origins?|your (?:backstory|past)|qui es tu|quién eres|chi sei|quem é você|wer bist du)\b|кто ты|откуда ты|тво[ёе] прошлое|тво[яю] истори[яю]|あなたは誰|你是谁)/u;
const vTopic =
  /(?:\b(?:cyberpunk|phantom liberty|night city)\b|киберпанк|фантом либерти|призрачная свобода|найт сити)/u;

/** A possible public title for voice searches with a fragmented franchise name. */
export function cyberpunkSeriesTitleHint(query) {
  if (typeof query !== 'string') return '';
  const input = normalize(query.replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/gu, ' '));
  if (!/\b(?:netflix|anime|trailer|teaser)\b/u.test(input)) return '';
  const fragment = /\bcyber(?:\s+punk|punk)?(?:\s+\p{L}+){0,3}\s+(?:edge\s*)?runners?\b/u.exec(
    input,
  );
  if (!fragment) return '';
  const sequel = /^\s+(?:(?:uh|um|season)\s+){0,2}(?:2|two|too)\b/u.test(
    input.slice(fragment.index + fragment[0].length),
  );
  return sequel ? 'Cyberpunk: Edgerunners 2' : 'Cyberpunk: Edgerunners';
}

/** Release data stays available across conversations and owner memory resets. */
export function cyberpunkLoreContext(query, characterId = 'capri') {
  if (typeof query !== 'string') return '';
  const input = normalize(query);
  if (!input) return '';
  const padded = ' ' + input + ' ';
  const self = selfTopic.test(input) ? companionLoreNames.get(characterId) : null;
  const aboutCapri = capriTopic.test(input);
  const aboutV = vTopic.test(input) && (padded.includes(' v ') || padded.includes(' ви '));
  const ranked = reference
    .map((entry) => {
      const matched = entry.keys.filter((key) => {
        if (capriName.test(key) && !aboutCapri) return false;
        return unsegmentedScript.test(key) ? input.includes(key) : padded.includes(' ' + key + ' ');
      });
      const specificity = Math.max(
        entry.name === self || (aboutV && entry.name === 'V') ? 16 : 0,
        ...matched.map((key) => key.length),
      );
      return { entry, specificity };
    })
    .filter(({ specificity }) => specificity > 0)
    .sort((a, b) => b.specificity - a.specificity)
    .slice(0, 4);
  if (!ranked.length) return '';
  return (
    'Cyberpunk fictional universe reference. Use only facts relevant to the current question. Keep unasked plot spoilers out.\n' +
    ranked
      .map(
        ({ entry }) =>
          entry.name + (entry.group ? ' (' + entry.group + ')' : '') + ' — ' + entry.fact,
      )
      .join('\n')
  );
}

export const CYBERPUNK_CHARACTER_GUIDE =
  '\nFictional character reference for images, relevant only if the current pixels support a match. ' +
  'When identifying a subject, compare visible details of the hair, face, outfit and accessories to the descriptions below. Give the name with one or two matching details. ' +
  'A color, franchise logo, label or suggested name alone proves nothing. Say when the view is inconclusive. Distinguish a fictional design in fan art or cosplay from the identity of an actual person. If the subject is unrelated, answer normally. ' +
  'Avoid adding biographical details unless asked. Use the edition of the series stated in the reference.\n' +
  lore.characters
    .map(({ name, group, look }) => '- ' + name + ' (' + group + '): ' + look)
    .join('\n');

export function portraitEvidence(images, identifyPortrait) {
  const matches = images.flatMap((image, index) => {
    const match = identifyPortrait(image);
    const character = lore.characters.find(({ name }) => name === match);
    if (!character) return [];
    return [
      'Image ' +
        (index + 1) +
        ' matches a reference portrait of ' +
        character.name +
        ' (' +
        character.group +
        '). ' +
        character.fact,
    ];
  });
  return matches.length ? '\nReference portrait matches:\n' + matches.join('\n') : '';
}

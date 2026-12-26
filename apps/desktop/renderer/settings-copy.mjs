// SPDX-License-Identifier: GPL-3.0-only

// Keep the shared translation keys stable. In Settings, the product and the
// currently selected character are two different things.
const characterContexts = [
  /^(?:Ask|Bring|Customize|Drag|Enable|Expand|Fit|Let|Message|Mute|Put|Reconnect or wake|Reset|Restore (?!Capri from)|Return|Scales?|Show (?!Capri (?:process|in my Discord))|Talk to|Teleport|Unmute|Wake|Zoom) Capri\b/u,
  /\b(?:(?:replies|talk|message|speaks?|interact|addressed|animations) (?:from|to|with)|animate|showing|unmuting|wake) Capri\b/u,
  /\bCapri(?:’s|'s| is) (?:avatar|default position|full sprite|game reactions|next reply|poses|reference recording|repl(?:y|ies|ying)|saved notes|speaking|spoken replies|spoken voice|subtitles|text answer|voice)\b/u,
  /\b(?:trained |multilingual |reviewed (?:English )?)Capri\b|\bCapri (?:has replied|herself|on the desktop|reads replies|reacts|to (?:react|choose where to speak|work through|save))\b/u,
];
const characterCompound =
  /^Capri (?:[Aa]vatar|colors|English|recordings|reference voice|size and position|training dataset|voice)\b/u;
const name =
  /(?<![\p{L}\p{N}_])(?:Capri|Капри|Капрі|كابري|کاپری|काप्री|काप्रि|कैप्री)(?![\p{L}\p{N}_])|卡普里|卡普莉|カプリ|카프리|แคปรี/giu;
const englishPhrases = new Map([
  ['CAPRI / COMMUNITY LINK', 'CapriCore / COMMUNITY LINK'],
  ['Help Capri grow', 'Help CapriCore grow'],
  [
    'Capri is free. If she makes your day a little brighter, you can support her development. Every contribution means a lot. Thank you for being here.',
    'CapriCore is free. If it makes your day a little brighter, you can support its development. Every contribution means a lot. Thank you for being here.',
  ],
  [
    'Select Capri Camera in Discord, Zoom or OBS to show Capri’s sprite.',
    'Select “Capri Camera” in Discord, Zoom or OBS to show the character’s sprite.',
  ],
  [
    'Recolor Capri herself. Each part keeps its shading, outlines and stars.',
    'Recolor the character. Each part keeps its shading, outlines and stars.',
  ],
  [
    "Customize Capri's character and fictional role-play preferences. Application permissions still apply. Leave empty to restore the original character. Changes apply to the next reply; existing conversation context remains.",
    'Customize the active character’s personality and role-play preferences. Application permissions still apply. Leave this empty to restore the original personality. Changes apply to the next reply and keep the existing conversation context.',
  ],
  [
    'Wake Capri and prepare her voice for reminders',
    'Wake the character and prepare their voice for reminders',
  ],
  ['Capri English', 'Character voice · English'],
  ["Capri's voice", 'Character voice'],
  ['Capri’s voice', 'Character voice'],
  ['multilingual Capri', 'Multilingual character voice'],
  ['trained Capri', 'Trained character voice'],
  [
    'The bundled Capri voice uses NVIDIA CUDA or experimental AMD ROCm on compatible Windows 11 hardware. CPU voice models for some languages and Voice API are available below.',
    'The included character voice uses NVIDIA CUDA or experimental AMD ROCm on compatible Windows 11 hardware. CPU voice models for some languages and Voice API are available below.',
  ],
  ['Sound after Capri hears her name', 'Sound after the character hears their name'],
  ['Let Capri move around on her own', 'Let the character move around independently'],
  [
    'Let Capri keep listening when she asks a question',
    'Keep listening when the character asks a question',
  ],
  ['Show Capri when she replies', 'Show the character when they reply'],
  ['Capri’s game reactions', 'Character reactions to games'],
  ['Reset Capri position and zoom', 'Reset the character’s position and zoom'],
  [
    'Let Capri occasionally start a conversation. This preview observes app names, fullscreen state, idle/return, lock and power events. It captures no screenshots, window titles, document text or camera images. Hidden Capri pauses observation.',
    'Let the character occasionally start a conversation. This preview observes app names, fullscreen state, idle/return, lock and power events. It captures no screenshots, window titles, document text or camera images. Observation pauses when the app is hidden.',
  ],
  [
    'Scales Capri in the portrait and on the desktop to keep her size consistent across displays.',
    'Scales the character in the portrait and on the desktop to keep their size consistent across displays.',
  ],
  [
    "In Wild mode, Capri reacts to known AI sites in the active Chrome or Edge tab. She gives you eight seconds to keep it open before closing it. If you stop her, she'll sulk.",
    'In Wild mode, the character reacts to known AI sites in the active Chrome or Edge tab. You have eight seconds to keep the tab open before it closes. If you intervene, the character will sulk.',
  ],
  [
    'After a voice request, a question from Capri opens Listening after she finishes speaking. Text requests never open Listening. The microphone must already be enabled.',
    'After a voice request, Listening starts when the character finishes asking a question. Text requests never open Listening. The microphone must already be enabled.',
  ],
  [
    'Visual glitches briefly split the colours of Capri and her interface borders together. Ambient bursts happen while she is visible; speech and pose changes can trigger stronger bursts. Events are spaced at least six seconds apart. Ordinary clicks do not trigger them. Zero intensity is visually off.',
    'Visual glitches briefly split the colours of the character and the interface borders. Ambient bursts happen while the character is visible, with stronger bursts during speech and pose changes. Bursts are spaced at least six seconds apart. Ordinary clicks do not trigger them. Set intensity to zero to disable the effect.',
  ],
  [
    'Retry the connection or wake Capri if she’s asleep.',
    'Retry the connection or wake the character if they’re asleep.',
  ],
  [
    'Share your selected physical microphone with the cable. Approved Capri replies are added to that same call stream only while she speaks. Ordinary replies and voice previews play locally.',
    'Share your selected physical microphone with the cable. Approved character replies are sent to the same call stream only while the character is speaking. Ordinary replies and voice previews play locally.',
  ],
  [
    'Turn on Capri’s microphone first, then include system audio. Capri can hear you and people in the call, and wake when either says her name.',
    'Turn on the CapriCore microphone first, then include system audio. Either source can wake the active character when someone says their name.',
  ],
  [
    'Add Windows playback to your active microphone. Either source can wake Capri when it hears her name. Recognized requests stay in the composer for review. Restart the microphone to restore hands-free sending.',
    'Add Windows playback to your active microphone. Either source can wake the active character by name. Recognized requests stay in the composer for review. Restart the microphone to restore hands-free sending.',
  ],
  [
    'The window disappears while Capri keeps running. Use her Windows notification-area icon to bring it back.',
    'The window disappears while CapriCore keeps running. Use its Windows notification-area icon to bring it back.',
  ],
  ['Keep Capri on top', 'Keep CapriCore on top'],
  [
    'Enable this to keep her window above normal application windows.',
    'Enable this to keep the CapriCore window above normal application windows.',
  ],
  [
    'Focus mode hides Capri and Settings. Restore Capri from her icon in the system tray.',
    'Focus mode hides CapriCore and Settings. Restore the window with the CapriCore icon in the system tray.',
  ],
  [
    'Reconnect if Capri is offline or asleep. If she asks for a model, visit Language model or API connections.',
    'Reconnect if the character is offline or asleep. To change the model, open Language model or API connections.',
  ],
  [
    'Quit stops any current reply, closes Capri and unloads her local models.',
    'Quit stops any current reply, closes CapriCore and unloads its local models.',
  ],
  [
    'While voice input is on, Capri can respond to transcribed speech or stay silent. Say her name at the start of a voice command to use a skill.',
    'While voice input is on, the character can respond to transcribed speech or stay silent. Say the active character’s name at the start of a voice command to use a skill.',
  ],
  ['Let callers wake Capri by name', 'Let callers use the wake phrase'],
  [
    'When system audio is active, callers can call Capri by name. If automatic sending is enabled, recognized wake requests can go to the selected model.',
    'When system audio is active, callers can say the active character’s name to activate voice input. If automatic sending is enabled, recognized requests can go to the selected model.',
  ],
]);
const russianPhrases = new Map([
  ['CAPRI / COMMUNITY LINK', 'CapriCore / СООБЩЕСТВО'],
  ['Help Capri grow', 'Помогите CapriCore развиваться'],
  [
    'Capri is free. If she makes your day a little brighter, you can support her development. Every contribution means a lot. Thank you for being here.',
    'CapriCore — бесплатное приложение. Если оно делает твой день светлее, ты можешь поддержать его разработку. Любой вклад важен. Спасибо, что ты с нами.',
  ],
  [
    'Choose the language of Capri’s replies. Your conversation and memory stay shared when languages change. The interface language is separate.',
    'Выбери язык ответов персонажа. При смене языка разговор и память сохраняются. Язык интерфейса настраивается отдельно.',
  ],
  ['Capri English', 'Голос персонажа · английский'],
  ["Capri's voice", 'Голос персонажа'],
  ['Capri’s voice', 'Голос персонажа'],
  ['multilingual Capri', 'Многоязычный голос персонажа'],
  ['trained Capri', 'Обученный голос персонажа'],
  ['Capri’s game reactions', 'Реакции персонажа на игру'],
  [
    'Scales Capri in the portrait and on the desktop to keep her size consistent across displays.',
    'Меняет размер персонажа в окне и на рабочем столе. Размер сохраняется при смене монитора.',
  ],
  ['Show Capri when she replies', 'Показывать персонажа во время ответа'],
  ['Sound after Capri hears her name', 'Звук при распознавании имени персонажа'],
  [
    'Let Capri keep listening when she asks a question',
    'Продолжать слушать после вопроса персонажа',
  ],
  [
    'Wake Capri and prepare her voice for reminders',
    'Разбудить персонажа и подготовить голос для напоминаний',
  ],
  ['Let Capri move around on her own', 'Разрешить персонажу перемещаться самостоятельно'],
  [
    'Let Capri move the mouse pointer while you are away',
    'Разрешить персонажу двигать указатель мыши, пока вас нет',
  ],
  [
    'Recolor Capri herself. Each part keeps its shading, outlines and stars.',
    'Измени цвета персонажа. Тени, контуры и звёзды сохранятся.',
  ],
  ['Show button in Capri’s toolbar', 'Показывать кнопку на панели CapriCore'],
  ['Start Capri at login', 'Запускать CapriCore при входе в систему'],
  [
    'Select Capri Camera in Discord, Zoom or OBS to show Capri’s sprite.',
    'Выбери «Capri Camera» в Discord, Zoom или OBS, чтобы показать спрайт персонажа.',
  ],
]);

const isCharacter = (key) =>
  characterContexts.some((pattern) => pattern.test(key)) ||
  characterCompound.test(key.slice(key.indexOf('Capri'))) ||
  /\b(?:In Wild mode, Capri|Capri hears her name|Capri and her interface borders)\b/u.test(key);
const legacyName =
  /CapriChooms\/Capri\b|capri-core\.com|Install Capri\.cmd|Capri Camera|[“«"](?:Hey, |Эй, )?(?:Capri|Капри)[”»"]/giu;

function russianCharacter(key, offset) {
  if (
    /\bCapri(?:’s|'s)\b|\bCapri (?:colors|Avatar|size and position|voice)\b|\b(?:of|from) Capri\b/u.test(
      key,
    )
  )
    return 'персонажа';
  if (/\bwith Capri\b/u.test(key)) return 'персонажем';
  if (/^(?:Let|Give|Message) Capri\b/u.test(key)) return 'персонажу';
  return offset === 0 ? 'Персонаж' : 'персонажа';
}

export function settingsCopy(key, value, locale, messages) {
  // The actual selectable character is still named Capri.
  if (key === 'Capri' || typeof value !== 'string') return value;
  if (locale === 'ru' && russianPhrases.has(key)) return russianPhrases.get(key);
  const english = locale === 'en' || value === key;
  if (english && englishPhrases.has(key)) return englishPhrases.get(key);
  if (value.search(name) === -1) return value;
  const character = isCharacter(key);
  const protectedNames = [...value.matchAll(legacyName)];
  const translatedCharacter = messages.Character ?? 'Character';
  return value.replace(name, (word, index) => {
    if (
      protectedNames.some((match) => index >= match.index && index < match.index + match[0].length)
    )
      return word;
    if (!character) return word === 'CAPRI' ? 'CAPRICORE' : 'CapriCore';
    if (english) {
      if (characterCompound.test(value.slice(index)))
        return index === 0 ? 'Character' : 'character';
      return index === 0 ? 'The character' : 'the character';
    }
    if (locale === 'ru') return russianCharacter(key, index);
    return translatedCharacter;
  });
}

const productContexts =
  /\b(?:Capri (?:Setup|installation|version|installer|application data|maintainer|Settings|releases?|process graphs|could not (?:start|initialize)|is (?:free|shutting down|still running)|(?:will )?(?:close|restarts?))|(?:install|download|update|restart|quit|run|launch|reconnect|what is) Capri|is Capri free|keep Capri (?:open|running)|open Capri (?:to reconnect|in Settings))\b/iu;
const fixedNames =
  /CapriChooms\/Capri\b|capri-core\.com|Install Capri\.cmd|Capri Camera|(?:\\|\/)Capri(?=[\\/])|Capri\s*·\s*Chatterbox/giu;
const pluralVerb = {
  asks: 'ask',
  replies: 'reply',
  speaks: 'speak',
  finishes: 'finish',
  makes: 'make',
};

/** Use the active character in owned UI copy. Keep product and integration names stable. */
export function activeCharacterCopy(key, value, locale, messages, characterName = 'Capri') {
  if (
    typeof value !== 'string' ||
    value.search(name) === -1 ||
    /^(?:Capri|Capri English|Capri Russian)$/u.test(key)
  )
    return value;
  const isProduct = productContexts.test(key) || englishPhrases.get(key)?.includes('CapriCore');
  if (isProduct) return settingsCopy(key, value, locale, messages);
  if (characterName === 'Capri') return value;
  const protectedNames = [...value.matchAll(fixedNames)];
  const english = locale === 'en' || value === key;
  const result = value.replace(name, (word, index) => {
    if (
      protectedNames.some((match) => index >= match.index && index < match.index + match[0].length)
    )
      return word;
    return word === 'CAPRI' ? characterName.toLocaleUpperCase(locale) : characterName;
  });
  return english
    ? result
        .replace(/\bher own\b/gu, 'their own')
        .replace(/\bshe(?:’s|'s)\b/gu, 'they’re')
        .replace(
          /\bshe (asks|replies|speaks|finishes|makes)\b/gu,
          (_all, verb) => 'they ' + pluralVerb[verb],
        )
    : result;
}

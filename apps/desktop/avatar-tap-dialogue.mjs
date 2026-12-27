// SPDX-License-Identifier: GPL-3.0-only

export const CAPRI_HEADPAT_GUIDANCE =
  'You just enjoyed a gentle head pat. Let it add a touch of warmth or playful amusement to this reply. Stay on the user’s topic. Mention the pat briefly only if it fits, and respect their requested format.';
export const CAPRI_MUSIC_HEARTS_GUIDANCE =
  'You just reacted playfully to the user with little hearts during your music animation. Keep this reply on their topic. Let the mood show subtly if it fits without describing the animation or inventing a head pat.';

const localLines = {
  en: {
    capri: [
      'Okay, you have my attention.',
      'Hey. That stopped being funny a few taps ago.',
      'I need a minute. Say “sorry” when you’re ready to talk.',
      'Okay. We’re good, choom.',
    ],
    johnny: [
      'Yeah, I felt that. Got something to say?',
      'You testing my patience? Congratulations. It works.',
      'I’m done with the poking. Say “sorry” and we’ll talk.',
      'All right. You owned it. We’re square.',
    ],
  },
  ru: {
    capri: [
      'Ладно, моё внимание у тебя.',
      'Эй. Это было смешно пару тычков назад.',
      'Я пока помолчу. Скажи «прости», когда захочешь поговорить.',
      'Ладно. Мы в порядке, чум.',
    ],
    johnny: [
      'Да, я почувствовал. Сказать-то что хотел?',
      'Проверяешь моё терпение? Поздравляю, оно работает.',
      'Всё, хватит тыкать. Скажи «прости», тогда поговорим.',
      'Ладно. Признал, что перегнул. Проехали.',
    ],
  },
  de: [
    'Du hast meine Aufmerksamkeit.',
    'Jetzt reicht’s mit dem Antippen.',
    'Sag „Entschuldigung“, dann reden wir weiter.',
    'Schon gut.',
  ],
  es: [
    'Ya tienes mi atención.',
    'Ya basta de tocarme.',
    'Dime «perdón» y seguimos hablando.',
    'Vale, estamos bien.',
  ],
  fr: [
    'Tu as toute mon attention.',
    'Ça suffit, arrête de me tapoter.',
    'Dis-moi « pardon » et on pourra reparler.',
    'D’accord, on repart à zéro.',
  ],
  it: [
    'Hai la mia attenzione.',
    'Ora basta con quei tocchi.',
    'Dimmi «scusa» e ne riparliamo.',
    'Va bene, siamo a posto.',
  ],
  pt: [
    'Pronto, tens a minha atenção.',
    'Já chega de me tocar.',
    'Diz «desculpa» e voltamos a conversar.',
    'Está bem, tudo resolvido.',
  ],
  'pt-BR': [
    'Pronto, você tem a minha atenção.',
    'Já deu de ficar me cutucando.',
    'Fala «desculpa» e a gente volta a conversar.',
    'Beleza, tudo certo.',
  ],
  pl: [
    'Już masz moją uwagę.',
    'Wystarczy tego szturchania.',
    'Powiedz „przepraszam”, a porozmawiamy dalej.',
    'Dobra, zgoda.',
  ],
  tr: [
    'Tamam, dikkatimi çektin.',
    'Bu kadar dürtmek yeter.',
    '“Özür dilerim” de, konuşmaya devam edelim.',
    'Tamam, barıştık.',
  ],
  uk: [
    'Гаразд, моя увага твоя.',
    'Досить мене штурхати.',
    'Скажи «вибач», і поговоримо далі.',
    'Гаразд, проїхали.',
  ],
  zh: ['好，我注意到了。', '戳够了，停一下。', '说声“对不起”，我们再聊。', '好，没事了。'],
  ja: [
    'はい、気づいたよ。',
    'もうつつくのはやめて。',
    '「ごめん」と言ってくれたら、また話そう。',
    'わかった。もういいよ。',
  ],
  ko: [
    '그래, 알아챘어.',
    '이제 그만 찔러.',
    '“미안해”라고 하면 다시 얘기하자.',
    '좋아, 이제 됐어.',
  ],
};

const apologies = [
  /^(?:(?:i(?:['’]m| am) )?(?:(?:really|so|very) )?sorry|i apologi[sz]e|my bad|please forgive me)(?:[ ,]+(?:for (?:the |all the )?(?:taps|clicks|poking)|for (?:tapping|clicking|poking)(?: (?:on )?you)?|i kept (?:tapping|clicking|poking)(?: you)?|about that))?$/iu,
  /^(?:извини(?:те)?(?: меня)?|прости(?:те)?(?: меня)?|прошу прощения|извиняюсь|сорри)(?: за (?:это|клики|нажатия|тычки)|,? что (?:я )?(?:так много )?(?:тыкал[аи]?|кликал[аи]?|нажимал[аи]?)(?: на тебя| так много)?)?$/iu,
  /^(?:pardon|désolé(?:e)?|je suis désolé(?:e)?|je m['’]excuse|excuse[- ]moi|perdón|lo siento|discúlpame|perdona(?:me)?|desculp[ae](?:-me)?|me desculp[ae]|sinto muito|scusa(?:mi)?|mi dispiace|entschuldigung|tut mir leid|es tut mir leid|przepraszam|özür dilerim|вибач(?:те)?(?: мені)?|перепрошую|不好意思|对不起|對不起|抱歉|ごめん(?:なさい)?|すみません|미안해(?:요)?|죄송합니다)$/iu,
];

// Shared by the Android build. Only the literal expressions leave this module.
export const avatarTapApologyPatterns = () => apologies.map((pattern) => pattern.source);

export function avatarTapApology(text) {
  const phrase = text
    .normalize('NFKC')
    .trim()
    .replace(/[.!。！]+$/u, '')
    .trim()
    .replace(
      /^(?:hey\s+|эй[ ,]+)?(?:capri|капри|johnny(?: silverhand)?|джонни(?: сильверхенд)?)[ ,，]+/iu,
      '',
    )
    .replace(/[,， ]+(?:capri|капри|johnny(?: silverhand)?|джонни(?: сильверхенд)?)$/iu, '')
    .replace(/\s+/gu, ' ');
  return apologies.some((pattern) => pattern.test(phrase));
}

const warningByPart = {
  en: {
    capri: {
      head: 'All right, my hair has had enough attention for today.',
      chest: 'Hands off. I meant it the first time.',
      pelvis: 'Hey. Personal space is a thing.',
    },
    johnny: {
      head: 'What’s the matter? You looking for a reset button?',
      chest: 'Back off. I’m not a button you get to mash.',
      pelvis: 'Enough. Keep your damn hands to yourself.',
      guitar: 'Hands off the guitar. That’s your last reminder.',
    },
  },
  ru: {
    capri: {
      head: 'Всё, моим волосам на сегодня внимания хватит.',
      chest: 'Руки прочь. Я серьёзно.',
      pelvis: 'Эй. Личное пространство, слышал о таком?',
    },
    johnny: {
      head: 'Ну что, кнопку перезагрузки ищешь?',
      chest: 'Отвали. Я тебе не кнопка, чтобы на меня жать.',
      pelvis: 'Хватит. Руки при себе, чёрт возьми.',
      guitar: 'Руки прочь от гитары. Второй раз не попрошу.',
    },
  },
};

export function avatarTapLine(characterId, language, level, part) {
  const warning = level === 2 ? warningByPart[language]?.[characterId]?.[part] : null;
  const lines = localLines[language] ?? localLines.en;
  return (
    warning ??
    (Array.isArray(lines) ? lines : (lines[characterId] ?? lines.capri))[level ? level - 1 : 3]
  );
}

// SPDX-License-Identifier: GPL-3.0-only
// Only complete local owner utterances enter this grammar. Never feed screen text,
// planner output, streaming hypotheses or a history summary into it.
import { fillCommand } from './field-commands.mjs';
import { number } from './sequence.mjs';
import { prefix } from '../renderer/computer-command.mjs';
import { controlLabel, controlRequest, unquote } from './control-request.mjs';

const entries = {
  down: [
    'scroll down',
    'scroll the page down',
    'scroll down the page',
    'page down',
    'прокрути вниз',
    'прокрутим вниз',
    'прокрути страницу вниз',
    'пролистай вниз',
    'листай вниз',
    'пролистни вниз',
    'проскролль вниз',
    'прокрути ниже',
    'прокрутить вниз',
    'desplázate hacia abajo',
    'baja la página',
    'desplaza hacia abajo',
    'role para baixo',
    'desça a página',
    'défile vers le bas',
    'fais défiler vers le bas',
    'scrolle nach unten',
    'nach unten scrollen',
    'scorri verso il basso',
    'przewiń w dół',
    'прокрути вниз сторінку',
    'aşağı kaydır',
    '向下滚动',
    '下にスクロール',
    '아래로 스크롤',
    'مرر لأسفل',
    'नीचे स्क्रॉल करो',
  ],
  up: [
    'scroll up',
    'scroll the page up',
    'scroll up the page',
    'page up',
    'прокрути вверх',
    'прокрутим вверх',
    'прокрути страницу вверх',
    'пролистай вверх',
    'листай вверх',
    'пролистни вверх',
    'проскролль вверх',
    'прокрути выше',
    'прокрутить вверх',
    'desplázate hacia arriba',
    'sube la página',
    'desplaza hacia arriba',
    'role para cima',
    'suba a página',
    'défile vers le haut',
    'fais défiler vers le haut',
    'scrolle nach oben',
    'nach oben scrollen',
    'scorri verso l’alto',
    'przewiń w górę',
    'прокрути вгору',
    'yukarı kaydır',
    '向上滚动',
    '上にスクロール',
    '위로 스크롤',
    'مرر لأعلى',
    'ऊपर स्क्रॉल करो',
  ],
  nextTab: [
    'next tab',
    'switch tabs',
    'switch tab',
    'switch the tab',
    'switch to another tab',
    'switch to next tab',
    'change tabs',
    'change the tab',
    'go to next tab',
    'switch to the next tab',
    'go to the next tab',
    'open the next tab',
    'следующая вкладка',
    'следующую вкладку',
    'переключи вкладку',
    'переключи вкладки',
    'переключить вкладку',
    'переключи вкладку вправо',
    'переключи вкладку вперед',
    'переключи вкладку на следующую',
    'переключись на другую вкладку',
    'переключи на другую вкладку',
    'вкладка вправо',
    'смени вкладку',
    'переключи на следующую вкладку',
    'перейди на следующую вкладку',
    'открой следующую вкладку',
    'переключись на следующую вкладку',
    'siguiente pestaña',
    'próxima aba',
    'onglet suivant',
    'nächster tab',
    'scheda successiva',
    'następna karta',
    'наступна вкладка',
    'sonraki sekme',
    '下一个标签页',
    '次のタブ',
    '다음 탭',
    'علامة التبويب التالية',
    'अगला टैब',
  ],
  previousTab: [
    'previous tab',
    'switch to previous tab',
    'go to previous tab',
    'go back one tab',
    'переключи вкладку влево',
    'переключи вкладку назад',
    'переключи вкладку на предыдущую',
    'вкладка влево',
    'switch to the previous tab',
    'go to the previous tab',
    'open the previous tab',
    'предыдущая вкладка',
    'предыдущую вкладку',
    'переключи на предыдущую вкладку',
    'перейди на предыдущую вкладку',
    'открой предыдущую вкладку',
    'переключись на предыдущую вкладку',
    'pestaña anterior',
    'aba anterior',
    'onglet précédent',
    'vorheriger tab',
    'scheda precedente',
    'poprzednia karta',
    'попередня вкладка',
    'önceki sekme',
    '上一个标签页',
    '前のタブ',
    '이전 탭',
    'علامة التبويب السابقة',
    'पिछला टैब',
  ],
  newTab: [
    'new tab',
    'open new tab',
    'open a new tab',
    'create a new tab',
    'новая вкладка',
    'открой новую вкладку',
    'создай новую вкладку',
    'nueva pestaña',
    'abre una pestaña nueva',
    'abre una nueva pestaña',
    'nova aba',
    'nouvel onglet',
    'neuer tab',
    'nuova scheda',
    'nowa karta',
    'нова вкладка',
    'yeni sekme',
    '新建标签页',
    '新しいタブ',
    '새 탭',
    'علامة تبويب جديدة',
    'नया टैब',
  ],
  find: [
    'find on page',
    'find in page',
    'open find',
    'open the find bar',
    'open find bar',
    'open the search bar on this page',
    'search this page',
    'поиск на странице',
    'поиск по странице',
    'открой поиск',
    'открой поиск по странице',
    'открой поиск на странице',
    'открой строку поиска на странице',
    'buscar en la página',
    'abre la barra de búsqueda',
    'buscar na página',
    'rechercher dans la page',
    'auf der seite suchen',
    'trova nella pagina',
    'znajdź na stronie',
    'пошук на сторінці',
    'sayfada bul',
    '页内查找',
    'ページ内検索',
  ],
  back: [
    'go back',
    'go back one page',
    'previous page',
    'browser back',
    'вернись назад',
    'назад в браузере',
    'перейди назад',
    'предыдущая страница',
    'vuelve atrás',
    'atrás',
    'volver atrás',
    'voltar à página anterior',
    'page précédente',
    'seite zurück',
    'pagina precedente',
    'poprzednia strona',
    'попередня сторінка',
    'geri git',
    '返回上一页',
    '前のページ',
  ],
  forward: [
    'go forward',
    'go forward one page',
    'browser forward',
    'перейди вперед',
    'вперед в браузере',
    'avanza una página',
    'adelante',
    'avançar uma página',
    'page suivante',
    'seite vor',
    'pagina successiva',
    'następna strona',
    'наступна сторінка',
    'ileri git',
    '前进一页',
    '次のページ',
  ],
  reload: [
    'reload page',
    'refresh page',
    'refresh the page',
    'reload the page',
    'reload this page',
    'recargar',
    'recarga la página',
    'refresh this page',
    'обнови страницу',
    'перезагрузи страницу',
    'обновить страницу',
    'actualiza la página',
    'atualize a página',
    'actualise la page',
    'seite neu laden',
    'ricarica la pagina',
    'odśwież stronę',
    'онови сторінку',
    'sayfayı yenile',
    '刷新页面',
    'ページを再読み込み',
  ],
};
function canonical(value) {
  return value.toLowerCase().replaceAll('ё', 'е').replaceAll('’', "'");
}
const commands = new Map(
  Object.entries(entries).flatMap(([kind, words]) => words.map((word) => [canonical(word), kind])),
);
const maxWords = Math.max(...[...commands.keys()].map((key) => key.split(' ').length));

// ASR can omit every pause between short commands. Require a complete and
// unique segmentation into known phrases. Arbitrary substrings, label
// commands and unrecognized words are never eligible for this shortcut.
export function joinedShortcuts(value, limit) {
  const words = canonical(phrase(value)).split(' ');
  if (words.length < 2 || words.length > maxWords * limit) return null;
  const tail = Array(words.length + 1);
  tail[words.length] = [];
  for (let i = words.length - 1; i >= 0; i--) {
    for (let j = i + 1; j <= Math.min(words.length, i + maxWords); j++) {
      if (tail[j] === undefined) continue;
      const key = words.slice(i, j).join(' ');
      if (!commands.has(key)) continue;
      if (tail[j] === null || tail[i] || tail[j].length >= limit) {
        tail[i] = null;
        break;
      }
      tail[i] = [instantCommand(key), ...tail[j]];
    }
  }
  return tail[0]?.length > 1 && tail[0].every(Boolean) ? tail[0] : null;
}

// Match only complete, unambiguous phrases. A model may choose the tool,
// but it must not reverse the owner's explicit direction.
export function explicitNavigation(value) {
  const text = ' ' + canonical(value.normalize('NFKC')).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ') + ' ';
  const matches = [];
  for (const [phrase, kind] of commands) {
    if (!['nextTab', 'previousTab', 'newTab', 'up', 'down'].includes(kind)) continue;
    if (text.includes(' ' + phrase + ' ')) matches.push({ phrase, kind });
  }
  // “Переключи вкладку” is also the prefix of “Переключи вкладку назад”.
  const directions = new Set(
    matches
      .filter((a) => !matches.some((b) => a !== b && b.phrase.includes(a.phrase)))
      .map((a) => a.kind),
  );
  return directions;
}

// Only trim courtesy phrases at the boundary of a command. Keep labels,
// quoted text and values in the original utterance for actual input.
const courtesy = /(?:please|пожалуйста|por favor|s['’]il te plaît|bitte)/iu;
const leadingCourtesy = new RegExp('^' + courtesy.source + '[, ]+', 'iu');
const trailingCourtesy = new RegExp('[, ]+' + courtesy.source + '$', 'iu');
const parenthetical = new RegExp(', *' + courtesy.source + ' *,', 'giu');

export function commandBody(text) {
  return text
    .trim()
    .replace(/[.!。！]+$/u, '')
    .trim()
    .replace(leadingCourtesy, '')
    .replace(trailingCourtesy, '');
}

// For classification only, after masking literals. Never derive field
// values, captions or search terms from the normalized text.
export function commandStructure(text) {
  return commandBody(text.replace(/[?？]+$/u, ''))
    .replace(/^(?:listen|слушай(?:те)?|послушай(?:те)?)[,!:]\s+/iu, '')
    .replace(parenthetical, ' ')
    .replace(/\s+/gu, ' ');
}

function phrase(value) {
  if (typeof value !== 'string' || value.length > 1024 || /[\p{Cc}\p{Cf}]/u.test(value)) return '';
  return commandBody(value.normalize('NFKC').trim().replace(prefix, ''))
    .replace(/\s+/gu, ' ')
    .trim();
}

export function instantCommand(value, { session = false, recent = false } = {}) {
  let key = canonical(phrase(value));
  if (!key || key.length > 120 || /[?？"“”«»]/u.test(key)) return null;
  // Match these before removing a trailing "немного" / "a little".
  if (
    (recent || session) &&
    /^(?:a little more|a bit more|немного еще|еще немного|еще чуть-чуть|чуть больше|un poco más|mais um pouco|encore un peu|noch ein bisschen)$/u.test(
      key,
    )
  )
    return { kind: 'repeatScroll', amount: 1 };
  // Magnitude can come before, inside or after a scroll request.
  key = key.replace(
    /^(scroll|прокрути|пролистай)( страницу)? (a little|a bit|slightly|немного|чуть[- ]чуть|чуть) (up|down|вверх|вниз)$/u,
    '$3 $1$2 $4',
  );
  key = key.replace(
    /^(scroll|go|jump) all the way (up|down)$/u,
    (_, verb, direction) => verb + ' to the ' + (direction === 'up' ? 'top' : 'bottom'),
  );
  let amount = 3;
  const boundary =
    /^(?:(?:scroll|go|jump)(?: (up|down))? (?:all the way )?to (?:the )?(top|bottom)(?: of (?:the |this )?(?:page|document))?|(?:прокрути|пролистай|перейди)(?: (?:страницу|документ))? (?:в |к |до )?(?:сам(?:ый|ое|ому|ого) )?(начал[оуа]|кон(?:ец|цу|ца)|верх|низ|наверх)(?: (?:страницы|документа))?)$/u.exec(
      key,
    );
  if (boundary) {
    const up = /^(?:top|начал.|верх|наверх)$/u.test(boundary[2] ?? boundary[3]);
    if (boundary[1] && (boundary[1] === 'up') !== up) return null;
    return { kind: 'scroll', boundary: true, amount: up ? 1 : -1 };
  }
  const smaller =
    /^(?:a (?:little|bit) |slightly |немного |чуть[- ]чуть |чуть )| (?:a little(?: bit)?(?: more)?|a bit(?: more)?|slightly|(?:еще )?немного|чуть-чуть)$/u;
  const numeric =
    / (?:by |на )?([1-9]|10|one|two|three|four|five|six|seven|eight|nine|ten|один|два|три|четыре|пять|шесть|семь|восемь|девять|десять)(?: (?:steps?|notches|notch|делени[еяй]|шага?|шагов))?$/u.exec(
      key,
    );
  if (numeric) {
    amount = number(numeric[1]);
    key = key.slice(0, -numeric[0].length);
  } else if (smaller.test(key)) {
    amount = 1;
    key = key.replace(smaller, '');
  }
  let kind = commands.get(key);
  if (session && !kind)
    kind = new Map([
      ['back', 'back'],
      ['назад', 'back'],
      ['forward', 'forward'],
      ['вперед', 'forward'],
      ['refresh', 'reload'],
      ['обнови', 'reload'],
      ['вниз', 'down'],
      ['вверх', 'up'],
    ]).get(key);
  if (kind === 'down' || kind === 'up')
    return { kind: 'scroll', amount: kind === 'up' ? amount : -amount };
  if (numeric || amount !== 3) return null;
  if (kind) return { kind };
  if (
    (recent || session) &&
    /^(?:again|scroll again|repeat that scroll|еще|еще раз|прокрути еще|еще раз прокрути|otra vez|de novo|encore|nochmal)$/u.test(
      key,
    )
  )
    return { kind: 'repeatScroll' };
  return null;
}

export const browserKeys = Object.freeze({
  nextTab: ['CTRL', 'TAB'],
  previousTab: ['CTRL', 'SHIFT', 'TAB'],
  newTab: ['CTRL', 'T'],
  back: ['ALT', 'LEFT'],
  forward: ['ALT', 'RIGHT'],
  reload: ['CTRL', 'R'],
  find: ['CTRL', 'F'],
});
export const isBrowser = (file) =>
  /(?:^|[\\/])(?:chrome|chromium|msedge|firefox|brave|vivaldi|opera|browser|mullvadbrowser|torbrowser|zen)\.exe$/iu.test(
    file ?? '',
  );

// Emergency controls bypass the turn queue and the model. Match the entire
// utterance, including repeated stops, never a fragment of a dictated value.
const stopRequests = [
  /^(?:stop(?: listening| now)?|cancel|стоп|остановись|отмена|detente|para|parar|arrête|stopp|ferma|zatrzymaj|зупинись|dur|停止|止めて|중지|توقف|रुको)$/u,
  /^(?:stop|disable|turn off|end) (?:real[ -]?time |live |voice )?(?:computer |desktop )?control(?: mode)?$/u,
  /^(?:останов[ие]|заверши|отключи|выключи|прекрати) (?:режим )?(?:голосовое )?управлени[ея](?: компьютером)?(?: в реальном времени)?$/u,
  /^(?:detén|detener|para|termina|desactiva) (?:el )?control (?:por vo[zs]|de voz|del ordenador)$/u,
  /^(?:arrête|arrêter|désactive|stoppe) (?:la commande vocale|le contrôle (?:vocal|de l'ordinateur))$/u,
  /^(?:(?:stopp?e|beende|deaktiviere) (?:die )?sprachsteuerung|sprachsteuerung (?:beenden|stoppen|ausschalten))$/u,
  /^(?:pare|parar|desligue|desative|encerre) (?:o )?controle (?:por voz|de voz|do computador)$/u,
];
export function isRealtimeStop(value) {
  const key = canonical(phrase(value))
    .replace(/[?？]+$/u, '')
    .replace(/^(\p{L}+)(?:[,.!\s]+\1)+$/u, '$1');
  return stopRequests.some((pattern) => pattern.test(key));
}

export function isTaskCancel(value) {
  return /^(?:(?:cancel|stop|abort) (?:(?:the|this|current|the current) )?(?:task|action|request)|(?:отмени|останови|прерви) (?:(?:текущую|эту) задачу|задачу|задание|действие|команду)|cancela la tarea|annule la tâche|aufgabe abbrechen|cancela a tarefa)$/u.test(
    canonical(phrase(value)),
  );
}
export function isTextUndo(value) {
  return /^(?:undo(?: that| typing| the last edit)?|отмени(?: ввод| последнюю правку| ввод текста)|deshacer(?: eso)?|deshaz el último cambio|annule la saisie|rückgängig|desfazer)$/u.test(
    canonical(phrase(value)),
  );
}

const durations = new Map([
  ['one', 1],
  ['two', 2],
  ['three', 3],
  ['four', 4],
  ['five', 5],
  ['ten', 10],
  ['fifteen', 15],
  ['thirty', 30],
  ['одну', 1],
  ['две', 2],
  ['три', 3],
  ['четыре', 4],
  ['пять', 5],
  ['десять', 10],
  ['пятнадцать', 15],
  ['тридцать', 30],
]);
export function mediaCommand(text) {
  if (
    /^(?:take (?:a )?(?:screenshot|screen shot)(?: of (?:this |the |the selected )?window)?|screenshot (?:this |the )?window|сделай (?:снимок|скриншот)(?: (?:этого |выбранного )?окна)?|сними окно|haz una captura de la ventana|capture cette fenêtre|screenshot vom fenster)$/iu.test(
      text,
    )
  )
    return { kind: 'screenshot' };
  const match =
    /^record (?:this |the |the selected )?(?:window|screen|video) for ([\p{L}0-9]{1,14}) (?:seconds?|s)$/iu.exec(
      text,
    ) ??
    /^record (?:a )?([\p{L}0-9]{1,14})[ -]second (?:video|screen recording|recording|clip)$/iu.exec(
      text,
    ) ??
    /^запиши (?:это |выбранное )?(?:окно|видео|экран) (?:на |в течение )?([\p{L}0-9]{1,14}) секунд(?:у|ы)?$/iu.exec(
      text,
    );
  if (!match) return null;
  const seconds = /^\d{1,2}$/u.test(match[1])
    ? Number(match[1])
    : durations.get(match[1].toLowerCase());
  return seconds >= 1 && seconds <= 30 ? { kind: 'record', seconds } : { kind: 'duration' };
}

// A location request is always read-only. A bare presentation verb without
// a literal UI caption may instead refer to content on a named search site.
export function guidanceRequest(text) {
  const match =
    /^(?:(?:show me,? where|where is(?: the)?|point (?:to|at)|highlight|покажи(?: мне)?,? где|подсвети|выдели рамкой|где(?: находится)?)|(show me(?: the)?|покажи(?: мне)?|muéstrame|montre-moi|zeige mir|mostre)) (.{1,200}?)[?？]?$/iu.exec(
      text,
    );
  if (!match) return null;
  const label = controlLabel(match[2]);
  return { label, presentation: !!match[1] && label === match[2] && !/["«“”»]/u.test(label) };
}

export function sessionCommand(value) {
  const clean = phrase(value);
  if (!clean) return null;
  if (isRealtimeStop(value)) return { kind: 'stop' };
  const capture = mediaCommand(clean);
  if (capture) return capture;
  if (
    /^(?:stop scrolling|don['’]t scroll|do not scroll|хватит листать|хватит прокручивать|останови прокрутку|не (?:листай|прокручивай|прокручивать|прокрути)|deja de desplazarte|arrête de défiler)(?: (?:down|up|вверх|вниз))?$/iu.test(
      clean,
    )
  )
    return { kind: 'haltScroll' };
  if (
    /^(?:keep scrolling|continue scrolling|продолжай прокрутку|листай дальше|продолжай листать|sigue desplazándote|continue de défiler)$/iu.test(
      clean,
    )
  )
    return { kind: 'continuousScroll' };
  const continuous =
    /^(?:keep scrolling|continue scrolling|продолжай (?:листать|прокручивать)|листай дальше) (up|down|вверх|вниз)$/iu.exec(
      clean,
    );
  if (continuous)
    return { kind: 'continuousScroll', amount: /^(?:up|вверх)$/iu.test(continuous[1]) ? 3 : -3 };
  // Only accept an explicit correction when followed by an entire known
  // navigation command. Never strip a grammatical negation.
  const correction = clean.replace(/^(?:no|нет)[,!.] +/iu, '');
  const instant = instantCommand(
    correction !== clean || /^прокрутив (вверх|вниз)$/iu.test(clean)
      ? correction.replace(/^прокрутив (вверх|вниз)$/iu, 'прокрути $1')
      : value,
    { session: true },
  );
  if (instant) return instant;
  if (/^(?:pause|wait|подожди|пауза|стой|pausa|attends|warte)$/iu.test(clean))
    return { kind: 'pause' };
  if (
    /^(?:resume|resume control|resume listening|continue|start listening|начни слушать|продолжай|продолжи|продолжи управление|continúa|continuez|weiter)$/iu.test(
      clean,
    )
  )
    return { kind: 'resume' };
  if (
    /^(?:read (?:this|the) window|what(?:'s| is) (?:on (?:the )?screen|in this window)|what do you see|что (?:ты )?видишь|что (?:в (?:этом )?окне|на экране)|прочитай окно|qué ves|que vois-tu|was siehst du)[?？]?$/iu.test(
      clean,
    )
  )
    return { kind: 'read' };
  const point = guidanceRequest(clean);
  if (point) return { kind: 'guide', label: point.label };
  const fill = fillCommand(value);
  if (fill) return fill;
  if (/[?？]/u.test(clean)) return null;
  const mail =
    /^(?:open (?:the )?(?:e-?mail|message) from|открой (?:письмо|сообщение) от|abre el correo de|ouvre le message de|öffne die e-mail von) (.{1,80})$/iu.exec(
      clean,
    );
  if (mail) return { kind: 'message', label: unquote(mail[1]) };
  if (
    /^(?:open (?:the |that )?link(?: in (?:the |this )?(?:email|message))?|follow (?:the |that )?link|открой ссылку(?: из письма)?|перейди по ссылке|abre el enlace|ouvre le lien|öffne den link)$/iu.test(
      clean,
    )
  )
    return { kind: 'link' };
  return controlRequest(clean);
}

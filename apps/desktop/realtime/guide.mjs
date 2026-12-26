// SPDX-License-Identifier: GPL-3.0-only
import { isBrowser, instantCommand } from './commands.mjs';
import { inboxGuide } from './inbox.mjs';
import {
  calculatorDisplay,
  cleanLabel,
  exactTarget,
  guideTarget,
  resolveLabel,
} from './targets.mjs';

const ru = (language) => /^ru(?:-|$)/iu.test(language);
function calculatorGuide(view, goal, language) {
  if (!['en', 'ru', 'de', 'es', 'fr'].includes(language)) return null;
  const display = calculatorDisplay(view);
  if (!display) return null;
  const button = (label) => resolveLabel(view, label, (row) => row.actions.includes('invoke'));
  if (
    /(?:which|what) (?:number|result|expression|is the answer)|(?:какой|каков) (?:результат|ответ)|что за пример|cuánto da|was (?:ergibt|steht)|quel est le résultat/iu.test(
      goal,
    )
  )
    return {
      text: display.text,
      target: view.controls.find((c) => c.readout === 'CalculatorResults'),
    };
  if (
    !/^(?:как|где|что нажать|how (?:to|can|do)|where|wie|wo |où |comment|cómo|dónde)/iu.test(goal)
  )
    return null;
  const help = (label, notes) => {
    const target = button(label);
    if (target) return { target, text: notes[language] + ' · ' + cleanLabel(target.label) };
    return null;
  };
  if (
    /(?:\badd\b|addier|добавить|прибавить|сложить|суммировать|сумму|сумма|sumar|añadir|ajouter|additionner)/iu.test(
      goal,
    )
  )
    return help('plus', {
      ru: 'Нажми плюс, введи второе число и нажми знак равенства.',
      en: 'Press plus, enter the second number, then press equals.',
      de: 'Drücke Plus, gib die zweite Zahl ein und drücke die Gleichheitstaste.',
      es: 'Pulsa más, escribe el segundo número y pulsa igual.',
      fr: 'Appuie sur plus, saisis le deuxième nombre, puis appuie sur égal.',
    });
  if (/multiply|multiplizieren|умножить|multiplicar|multiplier/iu.test(goal))
    return help('multiply by', {
      ru: 'Нажми знак умножения, введи второе число и нажми знак равенства.',
      en: 'Press multiply, enter the second number, then press equals.',
      de: 'Drücke Mal, gib die zweite Zahl ein und drücke die Gleichheitstaste.',
      es: 'Pulsa multiplicar, introduce el segundo número y pulsa igual.',
      fr: 'Appuie sur multiplier, saisis le deuxième nombre, puis appuie sur égal.',
    });
  if (
    /clear .{0,14}entry|очистить (?:последний )?ввод|effacer la saisie|borrar la entrada|eingabe löschen/iu.test(
      goal,
    )
  )
    return (
      help('clear entry', {
        ru: 'Нажми CE для очистки текущего ввода.',
        en: 'Press CE to clear the current entry.',
        de: 'Drücke CE, um die aktuelle Eingabe zu löschen.',
        es: 'Pulsa CE para borrar la entrada actual.',
        fr: 'Appuie sur CE pour effacer la saisie actuelle.',
      }) ?? {
        text: {
          ru: 'Кнопка CE сейчас недоступна. C очищает всё вычисление.',
          en: 'CE is currently unavailable. C clears the entire calculation.',
          fr: 'CE est indisponible. C efface tout le calcul.',
          de: 'CE ist zurzeit nicht verfügbar. C löscht die ganze Rechnung.',
          es: 'CE no está disponible. C borra todo el cálculo.',
        }[language],
      }
    );
  return null;
}
export function guidance(view, goal, command, language) {
  const mail = inboxGuide(view, goal, command, language);
  if (mail) return mail;
  const say = (en, russian) => (ru(language) ? russian : en);
  if (command?.kind === 'link') {
    const target = exactTarget(view, command);
    if (target)
      return {
        text:
          say('Check the link before opening it. ', 'Перед переходом проверь ссылку. ') +
          cleanLabel(target.label),
        target,
      };
  }
  if (command?.kind === 'read') {
    const calculator = calculatorDisplay(view);
    if (calculator?.text) return { text: calculator.text };
    const names = [
      ...new Set(
        view.controls
          .filter((c) => c.actions.length && c.label && !c.truncated)
          .map((c) => cleanLabel(c.label)),
      ),
    ].slice(0, 6);
    return {
      text: (
        cleanLabel(view.untrustedTitle) +
        ' · ' +
        (names.length
          ? names.join(', ')
          : say('No accessible controls.', 'Нет доступных элементов.'))
      ).slice(0, 300),
    };
  }
  const calculator = calculatorGuide(view, goal, language);
  if (calculator) return calculator;
  if (
    /(?:display|screen) resolution|resolution of (?:my |the )?(?:display|screen)|разрешени[еяю] (?:экрана|дисплея)|resolución de (?:la )?pantalla|résolution de l[’']écran|bildschirmauflösung/iu.test(
      goal,
    )
  ) {
    const row = (name) =>
      resolveLabel(view, name, (c) => c.role !== 'Text') ?? resolveLabel(view, name);
    const setting = /^(?:SystemSettings|ApplicationFrameHost)\.exe$/iu.test(view.executable);
    const resolution = setting && row('display resolution');
    if (resolution)
      return {
        target: resolution,
        text: say(
          'Open Display resolution. Choose a size and keep it only if the picture looks right.',
          'Открой «Разрешение дисплея». Выбери размер и сохрани его, только если изображение выглядит правильно.',
        ),
      };
    const display = setting && row('display');
    if (display)
      return {
        target: display,
        text: say(
          'Open Display, then look for Display resolution.',
          'Открой «Дисплей» и найди «Разрешение дисплея».',
        ),
      };
    const system = setting && row('system');
    if (system)
      return {
        target: system,
        text: say('Choose System, then Display.', 'Выбери «Система», затем «Дисплей».'),
      };
    return {
      text: say(
        'Press Win + I. Open System → Display → Display resolution. To follow the controls, select the Settings window in Guide mode.',
        'Нажми Win + I. Открой «Система» → «Дисплей» → «Разрешение дисплея». Для подсветки выбери окно параметров Windows в режиме подсказок.',
      ),
    };
  }
  const requested =
    command?.label ??
    goal
      .replace(/^(?:where(?: is| can i find) (?:the )?|где (?:находится )?|как найти )/iu, '')
      .replace(/[?？!]+$/u, '');
  const target =
    command?.kind === 'guide'
      ? guideTarget(view, requested)
      : (resolveLabel(view, requested, (c) => c.actions.length > 0) ??
        resolveLabel(view, requested));
  if (!target && command?.kind === 'guide') {
    const parts = requested.split(/\s*(?:,|\s(?:and|и|und|y|et|e)\s)\s*/iu);
    if (parts.length > 1 && parts.length <= 5) {
      const targets = parts.map((part) => guideTarget(view, part));
      if (targets.every(Boolean) && new Set(targets.map((x) => x.id)).size === parts.length)
        return {
          text: targets
            .map((c, i) => i + 1 + '. ' + cleanLabel(c.label))
            .join('  ')
            .slice(0, 320),
          target: targets[0],
          others: targets.slice(1),
        };
    }
  }
  if (target) {
    const label = cleanLabel(target.label);
    return {
      target,
      text: target.actions.includes('set')
        ? say('Enter your text in “' + label + '”.', 'Введи текст в поле «' + label + '».')
        : say(
            'Look for “' + label + '” in the highlighted area.',
            'Ищи «' + label + '» в выделенной области.',
          ),
    };
  }
  if (isBrowser(view.executable)) {
    const kind = (command ?? instantCommand(goal))?.kind;
    const hint = {
      find: 'Ctrl + F',
      newTab: 'Ctrl + T',
      nextTab: 'Ctrl + Tab',
      previousTab: 'Ctrl + Shift + Tab',
      reload: 'Ctrl + R',
      back: 'Alt + ←',
      forward: 'Alt + →',
    }[kind];
    if (hint)
      return { text: say('Use ' + hint + ' in your browser.', 'В браузере нажми ' + hint + '.') };
    if (
      /(?:find|search).{0,30}(?:page|text)|(?:найти|искать|поиск).{0,30}(?:страниц|текст)/iu.test(
        goal,
      )
    )
      return {
        text: say(
          'Press Ctrl + F, type the word and press Enter to move to the next match.',
          'Нажми Ctrl + F и введи слово. Нажимай Enter для перехода к следующему совпадению.',
        ),
      };
  }
  if (command?.kind === 'scroll' || command?.kind === 'continuousScroll')
    return {
      text:
        (command.amount ?? -3) < 0
          ? say(
              'Point at the content and scroll down.',
              'Наведи курсор на содержимое и прокрути вниз.',
            )
          : say(
              'Point at the content and scroll up.',
              'Наведи курсор на содержимое и прокрути вверх.',
            ),
    };
  return null;
}

export function marker(view, target) {
  if (!view.foreground || !target) return null;
  const x = Math.max(target.x, view.x),
    y = Math.max(target.y, view.y),
    width = Math.min(view.x + view.width, target.x + target.width) - x,
    height = Math.min(view.y + view.height, target.y + target.height) - y;
  return width > 1 && height > 1 && [x, y, width, height].every(Number.isFinite)
    ? { x, y, width, height }
    : null;
}

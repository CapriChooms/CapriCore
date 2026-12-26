// SPDX-License-Identifier: GPL-3.0-only
import { durationLabel, MobileActionDeclined, MobileReminderTimeError } from './actions.mjs';
import { pcLocalTime, readSelection, selectionRequest } from './tool-menu.mjs';

function localReminder(value, now) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))
    throw new MobileReminderTimeError();
  const date = new Date(value + ':00');
  const atMillis = date.getTime();
  const seconds = Math.ceil((atMillis - now) / 1000);
  // A nonexistent or repeated local time cannot identify one occurrence.
  if (
    !Number.isSafeInteger(atMillis) ||
    seconds < 1 ||
    seconds > 86400 ||
    pcLocalTime(date) !== value
  )
    throw new MobileReminderTimeError();
  const offset = date.getTimezoneOffset();
  for (const delta of [-86400000, 86400000]) {
    const shift = new Date(atMillis + delta).getTimezoneOffset() - offset;
    if (shift && pcLocalTime(new Date(atMillis + shift * 60000)) === value)
      throw new MobileReminderTimeError();
  }
  return { seconds, atMillis };
}

const keys = {
  timer: 'name,seconds',
  remind: 'name,seconds,title',
  remind_at: 'at,name,title',
  calculator: 'name',
  notepad: 'name',
  document: 'name',
  screen: 'name',
};

function commandFor(call, names, now) {
  const action = call.name === 'remind_at' ? 'remind' : call.name;
  if (!names.includes(action) || Object.keys(call).sort().join() !== keys[call.name])
    throw Error('Unsupported action');
  if (action !== 'timer' && action !== 'remind') return { action };
  const time = call.name === 'remind_at' ? localReminder(call.at, now) : { seconds: call.seconds };
  if (!Number.isInteger(time.seconds) || time.seconds < 1 || time.seconds > 86400)
    throw new MobileReminderTimeError();
  if (action === 'remind') {
    if (typeof call.title !== 'string' || call.title.length > 180) throw Error('Invalid reminder');
    return { action, ...time, title: call.title };
  }
  return { action, ...time };
}

// This adapter exists for exactly one paired job. Mobile's ordinary text
// channel, the isolated provider and every other transport stay separate.
export function mobileSkillRoute({ menu, id, actions, current, ru, approving, now = Date.now }) {
  const t = (r, e) => (ru ? r : e);
  const unclear = t(
    'Не удалось однозначно определить действие. Уточните запрос.',
    'I couldn’t identify a single action. Please clarify the request.',
  );
  const denied = t('Действие отменено на ПК.', 'Action canceled on the PC.');
  const clockError = t(
    'Проверьте время на ПК. Выберите однозначное время в ближайшие 24 часа.',
    'Check the PC clock. Choose an unambiguous time within the next 24 hours.',
  );
  let delivered,
    invoked = false;
  return {
    finish(text) {
      return delivered ? { text, ...delivered } : text;
    },
    async complete({ messages, signal, allowed, decide, complete }) {
      // Only a completed, separate model decision can request an action.
      if (invoked) throw Error('Selection already consumed');
      invoked = true;
      const permitted = () => current() && allowed() && !signal.aborted;
      const check = () => {
        signal.throwIfAborted();
        if (!permitted()) throw Error('Mobile session changed');
      };
      check();
      const isolated = menu.target === 'phone';
      const snapshot = isolated
        ? menu
        : {
            target: 'pc',
            names: menu.names.filter((name) => actions?.available().includes(name)),
          };
      if (!snapshot.names.length) return complete(messages, signal);
      const recent =
        !isolated && snapshot.names.includes('timer') ? actions.recentTimer?.() : undefined;
      const raw = await decide(selectionRequest(snapshot, messages, now(), recent), signal);
      check();
      let call;
      try {
        call = readSelection(raw);
      } catch {
        // A bad classifier response is not a user-facing answer. Run the
        // original conversation once, without the menu or the classifier text.
        return complete(messages, signal);
      }
      if (call.name === 'reply') return complete(messages, signal);
      if (isolated) {
        // The PC is only a provider. Android validates the exact signature
        // against the original and the current menu and enforces local consent.
        if (!menu.names.includes(call.name)) return complete(messages, signal);
        delivered = { phoneChoice: JSON.stringify(call) };
        return t('Предложение передано телефону.', 'Proposal returned to the phone.');
      }
      let request;
      if (!Object.hasOwn(keys, call.name)) return complete(messages, signal);
      try {
        request = commandFor(call, snapshot.names, now());
      } catch (error) {
        return error instanceof MobileReminderTimeError ? clockError : unclear;
      }
      const { action } = request;
      if (!actions.available().includes(action)) return denied;
      // These interactive tools use an existing screen on Android. Never put
      // screenshots or file data in a job, the model context or chat history.
      if (action === 'screen' || action === 'document') {
        delivered = { panel: action };
        return action === 'screen'
          ? t(
              'Откройте «Навыки» → «Экран» и запросите снимок. Подтвердите его на ПК.',
              'Request a snapshot in Skills → Screen, then approve it on the PC.',
            )
          : t(
              'Откройте «Навыки» → «Файлы» и запросите документ. Выберите файл на ПК.',
              'Request a document in Skills → Files, then select the file on the PC.',
            );
      }

      check();
      approving?.();
      try {
        const result = await actions.run({ id, signal, ...request, permitted });
        check();
        if (result?.ok !== true) throw Error('Unconfirmed');
      } catch (error) {
        check();
        if (error instanceof MobileActionDeclined) return denied;
        if (error instanceof MobileReminderTimeError) return clockError;
        return t(
          'Нет подтверждения действия. Проверьте ПК перед повтором.',
          'Action unconfirmed. Check the PC before trying again.',
        );
      }
      if (action === 'timer')
        return (
          t('Таймер на ПК запущен', 'PC timer started') + ' · ' + durationLabel(request.seconds)
        );
      if (action === 'remind')
        return (
          t('Напоминание на ПК создано', 'PC reminder set') +
          ' · ' +
          (request.atMillis
            ? pcLocalTime(new Date(request.atMillis)).replace('T', ' ')
            : durationLabel(request.seconds)) +
          '\n' +
          request.title
        );
      return action === 'calculator'
        ? t('На ПК открыт Калькулятор.', 'Calculator opened on the PC.')
        : t('На ПК открыт Блокнот.', 'Notepad opened on the PC.');
    },
  };
}

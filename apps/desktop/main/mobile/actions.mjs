// SPDX-License-Identifier: GPL-3.0-only
import { open } from 'node:fs/promises';
import { extname } from 'node:path';

// Only an explicit refusal before any action runs can be shown as a safe rejection.
export class MobileActionDeclined extends Error {}
export class MobileReminderTimeError extends Error {}

export function durationLabel(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}

export function mobileActions({
  current,
  enabled,
  clock,
  launch,
  dialog,
  capture,
  presence,
  ru,
  windows,
  approvedApp = () => true,
  now = Date.now,
}) {
  const t = (r, e) => (ru ? r : e);
  const skills = {
    timer: 'timers',
    remind: 'timers',
    calculator: 'applications',
    notepad: 'applications',
    document: 'files',
    screen: 'screen',
  };
  // Direct requests have no entry in the shared transcript. Keep just the
  // duration of a confirmed countdown for a follow-up in this pairing.
  let timer;
  let activity;
  let approval;
  function endPresence() {
    activity?.stop();
    activity = undefined;
    approval = undefined;
  }
  // An old in-flight heartbeat or Stop may only affect that one approved status.
  // This method cannot initiate an activity, publish text or extend the deadline.
  function presenceLease(id, keep) {
    if (!approval || approval.id !== id || !activity?.active()) return { remaining: 0 };
    if (keep !== true || !current() || !enabled('capri.discord-presence')) {
      endPresence();
      return { remaining: 0 };
    }
    const remaining = approval.until - now();
    if (remaining <= 0 || remaining > 900000) {
      endPresence();
      return { remaining: 0 };
    }
    activity.keep();
    return { remaining: activity.active() ? remaining : 0 };
  }
  function keepPresence() {
    if (activity && current() && enabled('capri.discord-presence')) activity.keep();
    else endPresence();
  }
  const available = () => {
    const names = Object.keys(skills).filter(
      (key) =>
        current() &&
        enabled('capri.' + skills[key]) &&
        (skills[key] !== 'applications' || (windows && approvedApp(key))),
    );
    if (!names.includes('timer')) timer = undefined;
    if (presence && current() && enabled('capri.discord-presence')) {
      if (activity?.active()) names.push('discordHide');
      else if (presence.available()) names.push('discordShow');
    } else endPresence();
    return names;
  };
  function recentTimer() {
    if (!available().includes('timer') || !timer) return undefined;
    const age = now() - timer.at;
    if (age < 0 || age > 5 * 60000) timer = undefined;
    return timer?.seconds;
  }
  async function run({ id, signal, action, seconds, title, atMillis, permitted = () => true }) {
    const check = () => {
      signal.throwIfAborted();
      if (!current() || !permitted() || !available().includes(action)) throw Error('Unavailable');
    };
    check();
    const clockAction = skills[action] === 'timers';
    if (
      clockAction
        ? !Number.isInteger(seconds) || seconds < 1 || seconds > 86400
        : seconds !== undefined
    )
      throw Error();
    if (
      action === 'remind'
        ? typeof title !== 'string' ||
          !title.trim() ||
          title.length > 180 ||
          /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(title)
        : title !== undefined
    )
      throw Error();
    // Absolute requests are opt-in. The timer capability only accepts a delay
    // of up to a day, so recheck it after the person on the PC has approved.
    const remaining = () => {
      if (atMillis === undefined) return seconds;
      if (action !== 'remind' || !Number.isSafeInteger(atMillis)) throw Error('Invalid reminder');
      const delay = Math.ceil((atMillis - now()) / 1000);
      if (delay < 1 || delay > 86400) throw new MobileReminderTimeError();
      return delay;
    };
    if (atMillis !== undefined && Math.abs(remaining() - seconds) > 60)
      throw new MobileReminderTimeError();
    if (action === 'discordHide') {
      endPresence();
      return { ok: true };
    }
    const timeLabel = !clockAction
      ? ''
      : atMillis === undefined
        ? durationLabel(seconds)
        : new Date(atMillis).toLocaleString(ru ? 'ru-RU' : 'en-US', {
            dateStyle: 'medium',
            timeStyle: 'short',
          }) + t(' (время ПК)', ' (PC time)');
    const label = {
      timer: t('Запустить таймер на ПК', 'Start a PC timer'),
      remind: t('Создать напоминание на ПК', 'Set a PC reminder'),
      calculator: t('Открыть Калькулятор', 'Open Calculator'),
      notepad: t('Открыть Блокнот', 'Open Notepad'),
      document: t(
        'Выбрать текстовый файл и отправить на телефон',
        'Choose a text file and send it to the phone',
      ),
      screen: t(
        'Отправить на телефон один снимок всего основного экрана',
        'Send one snapshot of the entire primary screen to the phone',
      ),
      discordShow: t(
        'Показать в Discord «Hanging out with Capri on mobile» на срок до 15 минут?',
        'Show “Hanging out with Capri on mobile” in Discord for up to 15 minutes?',
      ),
    }[action];
    const answer = await dialog.showMessageBox({
      type: 'question',
      title: 'CapriCore Mobile',
      message: label,
      detail: clockAction
        ? timeLabel + (title ? '\n' + title : '')
        : t('Запрос с подключённого телефона.', 'Request from the paired phone.'),
      buttons: [t('Отмена', 'Cancel'), t('Разрешить один раз', 'Allow once')],
      cancelId: 0,
      defaultId: 0,
      signal,
    });
    check();
    if (answer.response !== 1) throw new MobileActionDeclined('Denied');
    if (action === 'discordShow') {
      activity = presence.start();
      approval = { id, until: now() + 900000 };
      return { ok: true };
    }
    // Namespace deduplication keys independently of Desktop and Telegram command IDs.
    const requestId = 'mobile-' + id;
    if (clockAction) {
      const result = await clock(
        requestId,
        { action, seconds: remaining(), ...(title ? { title } : {}) },
        signal,
      );
      if (!result?.ok) throw Error();
    } else if (action === 'document') {
      const choice = await dialog.showOpenDialog({
        title: label,
        properties: ['openFile'],
        filters: [{ name: 'Text', extensions: ['txt', 'md', 'csv'] }],
      });
      check();
      if (choice.canceled) throw new MobileActionDeclined('Canceled');
      if (
        choice.filePaths.length !== 1 ||
        !['.txt', '.md', '.csv'].includes(extname(choice.filePaths[0]).toLowerCase())
      )
        throw Error();
      const f = await open(choice.filePaths[0], 'r');
      try {
        const stat = await f.stat();
        if (!stat.isFile() || !stat.size || stat.size > 16384) throw Error();
        const buf = Buffer.alloc(stat.size);
        const { bytesRead } = await f.read(buf, 0, buf.length, 0);
        check();
        if (bytesRead !== buf.length || buf.includes(0)) throw Error();
        return { document: new TextDecoder('utf-8', { fatal: true }).decode(buf) };
      } finally {
        await f.close();
      }
    } else if (action === 'screen') {
      const image = await capture();
      check();
      if (!image?.length || image.length > 512 * 1024) throw Error();
      return { jpeg: image.toString('base64') };
    } else {
      const result = await launch(requestId, { action: 'launch', app: action }, signal, check);
      if (!result?.ok) throw Error();
    }
    check();
    if (action === 'timer') timer = { seconds, at: now() };
    return { ok: true };
  }
  return { available, run, recentTimer, keepPresence, endPresence, presenceLease };
}

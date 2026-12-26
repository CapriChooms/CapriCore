// SPDX-License-Identifier: GPL-3.0-only
import { normalizeTimeRequest } from './requests.mjs';

const remaining =
  /^(?:(?:(?:how much time|how long) (?:is )?(?:left|remaining) (?:on|for) (?:the|my) timer)|сколько (?:ещ[её] )?(?:времени )?осталось(?: времени)? (?:по|на) таймер[уе])$/u;
const list =
  /^(?:(?:show(?: me)? (?:the )?list of |show(?: me)? |list )(?:my |the )?(?:active )?timers|(?:покажи(?: мне)?|перечисли) (?:список )?(?:активных |активные )?таймер(?:ы|ов))$/u;
const elapsed =
  /^(?:how (?:much time has passed|long has it been)|(?:what is |what's )?the (?:elapsed|stopwatch|timer) time|сколько (?:времени )?прошло|сколько на секундомере|какое время на секундомере)$/u;
const follow = /^(?:and now|what about now|now|а сейчас|и сейчас|а теперь|сейчас|теперь)$/u;
const activeClock = (object) => ['running', 'paused'].includes(object.state);
const remainingDuration = (ms) => {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
};

export function clockReadRequest(text) {
  const phrase = normalizeTimeRequest(text)?.toLowerCase();
  if (!phrase) return null;
  if (remaining.test(phrase)) return 'remaining';
  if (list.test(phrase)) return 'list';
  if (elapsed.test(phrase)) return 'elapsed';
  return follow.test(phrase) ? 'follow' : null;
}

export function formatClockText(text, values = {}) {
  return text.replace(/\{(\w+)\}/g, (key, name) => values[name] ?? key);
}

export class TimeConversation {
  constructor({ service, formatElapsed, formatClock = formatClockText, now = Date.now }) {
    Object.assign(this, { service, formatElapsed, formatClock, now });
  }
  observe(args, result) {
    const object = result?.object ?? (result?.kind ? result : null);
    if (object && ['stopwatch', 'timer'].includes(object.kind))
      this.focus = { id: object.id, kind: object.kind, at: this.now(), mode: 'elapsed' };
  }
  read(text) {
    const request = clockReadRequest(text);
    if (!request) {
      this.focus = null;
      return null;
    }
    if (request === 'follow' && (!this.focus || this.now() - this.focus.at >= 120000)) return null;
    const mode = request === 'follow' ? this.focus.mode : request;
    const clocks = this.service().snapshot().filter(activeClock);
    if (mode === 'list') return this.listTimers(clocks);
    const candidates =
      mode === 'remaining'
        ? clocks.filter((clock) => clock.kind === 'timer' && Number.isFinite(clock.remainingMs))
        : clocks.filter((clock) => ['stopwatch', 'timer'].includes(clock.kind));
    const object =
      candidates.find(({ id }) => id === this.focus?.id) ??
      (candidates.length === 1 ? candidates[0] : null);
    if (!object) {
      if (mode !== 'remaining') return null;
      return this.listTimers(candidates);
    }
    this.focus = { id: object.id, kind: object.kind, at: this.now(), mode };
    return mode === 'remaining'
      ? this.formatClock('Time remaining: {time}.', { time: remainingDuration(object.remainingMs) })
      : this.formatElapsed(object.displayElapsed);
  }
  listTimers(clocks) {
    const timers = clocks.filter(
      (clock) => clock.kind === 'timer' && Number.isFinite(clock.remainingMs),
    );
    if (!timers.length) return this.formatClock('No active timers.');
    const visible = timers.slice(0, 10);
    const lines = visible.map((timer, index) => {
      const title = timer.title || this.formatClock('Timer') + ' ' + (index + 1);
      const state = this.formatClock(timer.state === 'paused' ? 'Paused' : 'Running');
      return '- ' + title + ' · ' + remainingDuration(timer.remainingMs) + ' · ' + state;
    });
    if (timers.length > visible.length)
      lines.push(this.formatClock('And {count} more.', { count: timers.length - visible.length }));
    return [this.formatClock('Active timers:'), ...lines].join('\n');
  }
  context() {
    const object =
      this.focus &&
      this.service()
        .snapshot()
        .find((o) => o.id === this.focus.id);
    return object
      ? 'Live clock reading for THIS turn only (older receipts are stale): ' +
          JSON.stringify(object)
      : '';
  }
}

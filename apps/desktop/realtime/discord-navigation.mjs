// SPDX-License-Identifier: GPL-3.0-only
import { discordObservation } from '../discord-application.mjs';
import { equivalentLabels } from './targets.mjs';
import { positionRequest } from './control-choice.mjs';

export const channelWords = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.join(' ') ?? '';

// Match only the Discord navigation surfaces. No chat body, voice join,
// draft, screenshot, or generated point can enter this path.
export function nativeNavigation(view, goal, caption) {
  const observation = discordObservation(view, { navigation: true });
  if (
    !observation ||
    view.window.modal ||
    view.window.sensitive ||
    view.window.loading ||
    observation.quickFields.length ||
    (view.window.controlsTruncated && !view.window.discordNavigationComplete)
  )
    return;
  const spoken = ' ' + channelWords(goal) + ' ';
  const candidates = observation.targets.filter(
    (t) => t.kind && !t.editable && !t.surface && !t.truncated,
  );
  const unique = (rows) => (rows.length === 1 ? rows[0] : undefined);
  const label = channelWords(caption).replace(/^(?:the|my) /u, '');
  const server = / (?:server|сервер) /u.test(spoken);
  if (server) {
    const servers = observation.targets.filter((t) => t.kind === 'server');
    if (servers.some((t) => !candidates.includes(t))) return;
    const named = servers.filter((t) => {
      const name = channelWords(t.name);
      return (
        name &&
        spoken.includes(' ' + name + ' ') &&
        label.replace(/(?:^сервер | server$)/u, '') === name
      );
    });
    if (named.length) return unique(named);
    const position = positionRequest(label);
    if (
      !position ||
      position.index !== positionRequest(channelWords(goal))?.index ||
      !/^(?:discord )?(?:server|сервер)(?: discord)?$/u.test(position.subject)
    )
      return;
    const icons = servers.toSorted((a, b) => a.position?.y - b.position?.y);
    if (
      icons.some(
        (t, i) =>
          !Number.isFinite(t.position?.y) ||
          !Number.isFinite(t.position?.x) ||
          Math.abs(t.position.x - icons[0].position.x) > 2 ||
          (i && icons[i - 1].position.y === t.position.y),
      )
    )
      return;
    return icons.at(position.index === -1 ? -1 : position.index - 1);
  }
  const settings = (word) => equivalentLabels(word).includes('settings');
  const words = label.split(' ');
  const account = new Set(['user', 'account', 'discord', 'пользователя', 'аккаунта', 'of', 'my']);
  if (
    label &&
    !/ (?:channel|chat|канал|чат) /u.test(spoken) &&
    words.some(settings) &&
    spoken.trim().split(' ').some(settings) &&
    words.every((word) => settings(word) || account.has(word))
  )
    return unique(candidates.filter((t) => t.kind === 'settings'));
  const matches = candidates.filter((target) => {
    const name = channelWords(target.name);
    if (
      target.kind !== 'text' ||
      target.editable ||
      target.truncated ||
      !name ||
      !spoken.includes(' ' + name + ' ')
    )
      return false;
    // A workflow mentioning several UI elements is not a request to click
    // whichever sidebar word happens to occur in the transcript.
    return (
      label === name ||
      label === name + ' chat' ||
      [...String(goal).matchAll(/#([\p{L}\p{N}_-]+)/gu)].some((m) => channelWords(m[1]) === name) ||
      ['channel', 'канал', 'канале', 'каналу'].some(
        (noun) =>
          spoken.includes(' ' + noun + ' ' + name + ' ') ||
          spoken.includes(' ' + name + ' ' + noun + ' '),
      )
    );
  });
  return unique(matches);
}

export function nativeChannel(view, goal, caption) {
  const target = nativeNavigation(view, goal, caption);
  return target?.kind === 'text' ? target : undefined;
}

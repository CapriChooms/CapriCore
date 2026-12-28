// SPDX-License-Identifier: GPL-3.0-only
import { canClickTarget } from './computer-click-target.mjs';

export const pathLimit = (action) => (action === 'click' ? 5 : 6);

export function pathPointAllowed(point, action) {
  return Boolean(
    point &&
    !point.surface &&
    !point.browserAddress &&
    !point.browserDocumentAddress &&
    !point.duplicateCaption &&
    !point.notificationArea &&
    !point.windowControl &&
    (action !== 'click' ||
      (canClickTarget(point) &&
        !point.editable &&
        point.actionRole !== 'field' &&
        !point.discordMessageComposer &&
        !point.discordChatInput)),
  );
}

// The model can refer to existing observation IDs only. Native coordinates,
// identities and the window binding are never supplied by the planner.
export function pointerPath(step, lookup) {
  const { action, targetId, toTargetId, pathTargetIds = [], button = 'left' } = step;
  if (
    !['click', 'move_pointer', 'drag'].includes(action) ||
    !Array.isArray(pathTargetIds) ||
    pathTargetIds.length > pathLimit(action) ||
    (!pathTargetIds.length && action !== 'drag') ||
    (button !== 'left' && !(action === 'drag' && button === 'right')) ||
    (step.clickCount ?? 1) !== 1
  )
    throw new Error('Invalid pointer path or button.');
  const ids = [targetId, ...pathTargetIds, ...(action === 'drag' ? [toTargetId] : [])];
  if (action === 'click' && new Set(ids).size !== ids.length)
    throw new Error('Click each distinct current control at most once.');
  return ids.map((id) => {
    const point = typeof id === 'string' && lookup(id);
    if (!pathPointAllowed(point, action))
      throw new Error('Choose current targets inside one window.');
    return point;
  });
}

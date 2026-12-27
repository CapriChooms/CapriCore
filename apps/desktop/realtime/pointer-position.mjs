// SPDX-License-Identifier: GPL-3.0-only
// Geometry is a move-only capability. The planner gets normalized percentages,
// never a desktop origin or a way to turn an arbitrary point into a click.
const percent = { type: 'integer', minimum: 0, maximum: 100 };
export const pointerPositionSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['relativeTo', 'x', 'y'],
  properties: {
    relativeTo: { type: 'string', enum: ['window', 'display'] },
    x: percent,
    y: percent,
  },
};

const rect = ({ x, y, width, height } = {}) =>
  [x, y, width, height].every(Number.isSafeInteger) && width > 1 && height > 1
    ? { x, y, width, height }
    : null;
const inside = ({ x, y, width, height }, point) =>
  point.x >= x && point.x < x + width && point.y >= y && point.y < y + height;
const local = (box, point) =>
  Math.round((100 * (point.x - box.x)) / (box.width - 1)) +
  '%, ' +
  Math.round((100 * (point.y - box.y)) / (box.height - 1)) +
  '%';

export function pointerArea(view, browser) {
  const { cursor, displayBounds, untrustedControls } = view;
  if (
    !view.liveChecked ||
    view.sensitive ||
    view.modal ||
    view.pointerConfined ||
    view.loading ||
    !Number.isSafeInteger(cursor?.x) ||
    !Number.isSafeInteger(cursor?.y)
  )
    return;
  const window = rect(view);
  const display = displayBounds && rect(displayBounds);
  if (!window || !display) return;
  const documents =
    browser &&
    untrustedControls?.filter(
      (t) => t.browserDocumentAddress && t.type === 'ControlType.Document' && !t.surface,
    );
  const content = browser ? documents?.length === 1 && rect(documents[0].bounds ?? {}) : window;
  if (!content) return;
  return {
    actionRole: 'pointerArea',
    clickKind: 'text',
    label: 'Pointer position',
    ...(inside(window, cursor) &&
      inside(content, cursor) &&
      inside(display, cursor) && {
        value: 'window ' + local(window, cursor) + ' / display ' + local(display, cursor),
      }),
    window,
    display,
    content,
  };
}

export function resolvePointerPosition(target, args) {
  const area = target.targets.get(args.targetId);
  const pos = args.pointerPosition;
  const from = area?.actionRole === 'pointerArea';
  const to = target.targets.get(args.toTargetId)?.actionRole === 'pointerArea';
  if (!from && !to && pos === undefined) return;
  if (
    !from ||
    to ||
    args.action !== 'move_pointer' ||
    args.observationId !== target.observationId ||
    args.pathTargetIds !== undefined ||
    args.button !== undefined ||
    args.clickCount !== undefined ||
    !pos ||
    !['window', 'display'].includes(pos.relativeTo) ||
    Object.keys(pos).length !== 3 ||
    ![pos.x, pos.y].every((n) => Number.isInteger(n) && n >= 0 && n <= 100)
  )
    throw new Error('Use an observed pointer area only to move the pointer.');
  const box = area[pos.relativeTo];
  const point = {
    x: box.x + Math.round(((box.width - 1) * pos.x) / 100),
    y: box.y + Math.round(((box.height - 1) * pos.y) / 100),
    observedWindowBounds: area.window,
  };
  if (![area.window, area.display, area.content].every((bounds) => inside(bounds, point)))
    throw new Error('The requested pointer position is outside the active content.');
  return point;
}

// SPDX-License-Identifier: GPL-3.0-only
import { isBrowser } from './commands.mjs';
import { createHash } from 'node:crypto';
import { awaitInference } from './model-response.mjs';
import { resolveLabel, withoutAccelerator } from './targets.mjs';

// One task, one entry. Keep neither the pixels nor the control tree. A new
// frame and native identity check are still required for every observation.
export function cachedVision(describe, trace) {
  let previous;
  return async (input) => {
    input.signal.throwIfAborted();
    const key = createHash('sha256')
      .update(input.png)
      .update(
        JSON.stringify([input.windowKey, input.width, input.height, input.goal, input.steamGame]),
      )
      .digest('hex');
    if (previous?.key === key) {
      trace?.('visionUnchanged');
      return structuredClone(previous.scene);
    }
    previous = undefined;
    trace?.('visionStart');
    try {
      const scene = await awaitInference(input.signal, () => describe(input));
      input.signal.throwIfAborted();
      if (scene) previous = { key, scene: structuredClone(scene) };
      trace?.(scene ? 'visionReady' : 'visionEmpty');
      return scene;
    } catch (error) {
      trace?.('visionFailed', error.httpStatus);
      throw error;
    }
  };
}

export function liveVision(describe, trace) {
  return cachedVision((input) => describe({ ...input, live: true }), trace);
}

const caption = (text) =>
  withoutAccelerator(text.normalize('NFKC').trim().replace(/\s+/gu, ' ')).toLowerCase();

// Correct imprecise model coordinates only with a unique, complete line
// on the same frame. Two OCR languages may report the same box twice.
export function captionPoint(lines, label, width, height) {
  const wanted = caption(label);
  if (!wanted) return null;
  let found;
  for (const line of lines) {
    // Icon fonts often become a separate arrow or chevron token. A word
    // is never dropped (e.g. "Do not …" must not become a positive label).
    if (!Array.isArray(line)) continue;
    const icon = (word) => /^[«»‹›◀▶▷◁►→←↑↓]+$/u.test(word?.text);
    const row = line.slice(Number(icon(line[0])), line.length - Number(icon(line.at(-1))));
    if (
      !row.length ||
      !row.every((w) => typeof w?.text === 'string') ||
      caption(row.map((w) => w.text).join(' ')) !== wanted
    )
      continue;
    if (
      !row.every(
        (w) =>
          [w.x, w.y, w.width, w.height].every(Number.isFinite) &&
          w.width > 0 &&
          w.height > 0 &&
          w.x >= 0 &&
          w.y >= 0 &&
          w.x + w.width <= width &&
          w.y + w.height <= height,
      )
    )
      return null;
    const x = Math.floor(
      (Math.min(...row.map((w) => w.x)) + Math.max(...row.map((w) => w.x + w.width))) / 2,
    );
    const y = Math.floor(
      (Math.min(...row.map((w) => w.y)) + Math.max(...row.map((w) => w.y + w.height))) / 2,
    );
    if (found && Math.hypot(found.x - x, found.y - y) > 4) return null;
    found = { x, y };
  }
  return found ?? null;
}

// A model may translate a caption or describe an icon by function.
// The selector can confirm that interpretation but can never choose a
// different part of the window.
export async function corroborateCaption(
  { lines, width, height, target, lookup },
  select,
  signal,
  trace,
) {
  const wanted = caption(target.label);
  if (!wanted || !lookup.label) return;
  const spoken = caption(lookup.label);
  const candidates = new Map();
  for (const row of lines) {
    if (!Array.isArray(row) || !row.length) continue;
    const label = row
      .map((w) => w?.text)
      .join(' ')
      .trim();
    if (!label) continue;
    // A literal caption elsewhere or duplicates must never be overridden.
    if ([wanted, spoken].includes(caption(label))) return;
    const point = captionPoint([row], label, width, height);
    if (!point) continue;
    // A rough model point can land in the gap between rows. Compare a
    // small neighbourhood, never snap to whichever row happens to be nearest.
    const distance = Math.hypot((target.x - point.x) / width, (target.y - point.y) / height);
    if (distance > 0.1) continue;
    if (label.length > 80) return;
    candidates.set(label, { ...point, distance });
    if (candidates.size > 12) return;
  }
  // With no visible text at this point, a unique icon can still match.
  // A different caption under the pointer requires an exact translation.
  const icon = !candidates.size;
  if (icon) {
    if (target.role !== 'button') return;
    if (wanted === spoken) return target;
    candidates.set(target.label, target);
  } else if (wanted !== spoken) return;
  if (!select || lookup.position) return;
  const items = [...candidates]
    .sort((a, b) => a[1].distance - b[1].distance)
    .map(([label, point], i) => ({
      id: i + 1,
      role: target.role,
      labels: [label],
      position: [Math.round((point.x * 100) / width), Math.round((point.y * 100) / height)],
    }));
  signal.throwIfAborted();
  trace?.('captionCheck');
  const id = await select(
    { subject: lookup.description || lookup.label, items, group: false, translation: !icon },
    signal,
    trace,
  );
  signal.throwIfAborted();
  if (!Number.isInteger(id) || id < 1 || id > items.length) return;
  if (icon) return target;
  const label = items[id - 1].labels[0];
  const point = captionPoint(lines, label, width, height);
  if (point) return { label, ...point };
}

// Custom-drawn controls may expose their caption as Text rather than Button.
// Require independent agreement on the entire caption and its location.
// Only an explicit spoken press can use this; ordinary planner observations
// and browser document text never grant authority to click a text fragment.
export async function confirmedCaption(input, request, readText) {
  const { native, bounds, width, height, signal } = input;
  if (
    !request?.spoken ||
    !request.description ||
    request.entry ||
    request.channel ||
    request.launcher ||
    !readText ||
    !bounds?.width ||
    !bounds.height ||
    !native?.liveChecked ||
    native.sensitive ||
    native.modal ||
    native.loading ||
    !native.executable ||
    isBrowser(native.executable) ||
    native.applicationKind === 'discord'
  )
    return;
  const controls = (native.untrustedControls ?? [])
    .filter((t) => !t.surface)
    .map((t) => ({ ...t, label: t.untrustedName }));
  const target = resolveLabel({ controls }, request.label);
  // A bounded scan may omit another button with the same caption. For a
  // real button, require one full matching line in the entire screenshot
  // and a hit inside the native bounds. Plain text still needs a full tree.
  const button = target?.type === 'ControlType.Button' && target.clickKind === 'control';
  if (
    !target ||
    (!button &&
      (native.controlsTruncated ||
        target.type !== 'ControlType.Text' ||
        target.clickKind !== 'text')) ||
    target.truncated ||
    target.editable ||
    !target.label ||
    target.label.length >= 100
  )
    return;
  const lines = await readText(input.png, signal);
  signal.throwIfAborted();
  const point = captionPoint(lines, target.label, width, height);
  if (!point) return;
  if (button) {
    const box = target.bounds;
    if (!box) return;
    const x = bounds.x + ((point.x + 0.5) * bounds.width) / width;
    const y = bounds.y + ((point.y + 0.5) * bounds.height) / height;
    if (!(x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height)) return;
  } else if (
    !Number.isFinite(target.x) ||
    !Number.isFinite(target.y) ||
    Math.hypot(
      ((target.x - bounds.x) * width) / bounds.width - point.x,
      ((target.y - bounds.y) * height) / bounds.height - point.y,
    ) > 8
  )
    return;
  return { summary: '', targets: [{ ...point, label: target.label, role: 'button' }] };
}

// OCR and vision inspect the same frame. Keep the high-resolution pixels
// local; convert text boxes to the model's grid exactly once.
export function frameText(input, read) {
  if (!read) return;
  let pending;
  return (png, signal) =>
    (pending ??= (async () => {
      const { ocrPng, ocrWidth, ocrHeight, width, height } = input;
      if (!ocrPng || !ocrWidth || !ocrHeight) return read(png, signal);
      const lines = await read(ocrPng, signal);
      const sx = width / ocrWidth,
        sy = height / ocrHeight;
      return lines.map((line) =>
        line.map((w) => ({
          ...w,
          x: w.x * sx,
          y: w.y * sy,
          width: w.width * sx,
          height: w.height * sy,
        })),
      );
    })());
}

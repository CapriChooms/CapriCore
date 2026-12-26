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

// Custom-drawn controls may expose their caption as Text rather than Button.
// Require independent agreement on the entire caption and its location.
// Only an explicit spoken press can use this; ordinary planner observations
// and browser document text never grant authority to click a text fragment.
export async function confirmedCaption(input, request, readText) {
  const { native, bounds, width, height, signal } = input;
  if (
    !request?.spoken ||
    !request.description ||
    request.channel ||
    request.launcher ||
    !readText ||
    !bounds?.width ||
    !bounds.height ||
    !native?.liveChecked ||
    native.sensitive ||
    native.modal ||
    native.controlsTruncated ||
    !native.executable ||
    isBrowser(native.executable) ||
    native.applicationKind === 'discord'
  )
    return;
  const controls = (native.untrustedControls ?? [])
    .filter((t) => !t.surface)
    .map((t) => ({ ...t, label: t.untrustedName }));
  const target = resolveLabel({ controls }, request.label);
  if (
    !target ||
    target.type !== 'ControlType.Text' ||
    target.clickKind !== 'text' ||
    target.editable ||
    !target.label ||
    target.label.length >= 100
  )
    return;
  const lines = await readText(input.png, signal);
  signal.throwIfAborted();
  const point = captionPoint(lines, target.label, width, height);
  if (
    !point ||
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

// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { Preferences } from './preferences.mjs';

const grid = 12;
const pixelCount = grid ** 2;
const frameBytes = pixelCount * 4;
const frameLimit = 6;
const totalLimit = 24;
const screenSize = 400;
const confidence = 24;

function frameData(frame) {
  const { ratio, pixels } = frame ?? {};
  const bytes =
    typeof pixels === 'string' && pixels.length === (frameBytes * 4) / 3
      ? Buffer.from(pixels, 'base64')
      : null;
  if (!Number.isFinite(ratio) || ratio < 0.2 || ratio > 5 || bytes?.length !== frameBytes)
    throw new Error('Invalid visual reference image.');
  return bytes;
}

function samples(frame) {
  const bytes = frameData(frame);
  const pixels = [];
  for (let index = 0; index < pixelCount; index++) {
    const offset = index * 4;
    if (bytes[offset + 3] < 192) continue;
    pixels.push({
      row: Math.floor(index / grid),
      column: index % grid,
      red: bytes[offset],
      green: bytes[offset + 1],
      blue: bytes[offset + 2],
    });
  }
  // Give visually distinct parts of the example precedence over a flat backdrop.
  const mean = ['red', 'green', 'blue'].map(
    (channel) => pixels.reduce((sum, pixel) => sum + pixel[channel], 0) / pixels.length,
  );
  const contrast = (pixel) =>
    Math.abs(pixel.red - mean[0]) +
    Math.abs(pixel.green - mean[1]) +
    Math.abs(pixel.blue - mean[2]);
  const ranked = pixels.sort((a, b) => contrast(b) - contrast(a));
  if (ranked.length < 24 || contrast(ranked[Math.floor(ranked.length / 4)]) < 34)
    throw new Error('Choose a visual reference with more detail.');
  const probes = [];
  for (const point of ranked) {
    if (probes.every((p) => Math.abs(p.row - point.row) + Math.abs(p.column - point.column) >= 3))
      probes.push(point);
    if (probes.length === 9) break;
  }
  return { ratio: frame.ratio, points: ranked, probes };
}

function cleanText(value, limit) {
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u001f\u007f]/u.test(value))
    throw new Error('Invalid visual reference name or description.');
  return value.trim();
}

function validate(entries) {
  if (!Array.isArray(entries) || entries.length > totalLimit)
    throw new Error('Invalid visual reference library.');
  const ids = new Set();
  let total = 0;
  for (const entry of entries) {
    if (
      typeof entry?.id !== 'string' ||
      !/^[a-f0-9-]{36}$/u.test(entry.id) ||
      ids.has(entry.id) ||
      !cleanText(entry.name, 80) ||
      !cleanText(entry.description, 280) ||
      !Array.isArray(entry.frames) ||
      !entry.frames.length ||
      entry.frames.length > frameLimit
    )
      throw new Error('Invalid visual reference.');
    ids.add(entry.id);
    total += entry.frames.length;
    for (const frame of entry.frames) frameData(frame);
  }
  if (total > totalLimit) throw new Error('The visual reference library is full.');
  return entries;
}

function matchFrame(bitmap, width, height, template) {
  const { ratio, points, probes } = template;
  let best;
  function offsets(list, w, h) {
    return list.map(({ row, column, red, green, blue }) => ({
      offset:
        (Math.floor(((row + 0.5) * h) / grid) * width + Math.floor(((column + 0.5) * w) / grid)) *
        4,
      red,
      green,
      blue,
    }));
  }
  const maxLongSide = Math.min(width * Math.max(1, 1 / ratio), height * Math.max(1, ratio));
  for (let size = maxLongSide; size >= 18; size /= 1.095) {
    const w = Math.round(size * Math.min(1, ratio));
    const h = Math.round(size * Math.min(1, 1 / ratio));
    if (w < 10 || h < 10) break;
    const coarse = offsets(probes, w, h);
    const detail = offsets(points, w, h);
    const step = Math.max(2, Math.floor(Math.min(w, h) * 0.075));
    for (let y = 0; ; y = Math.min(y + step, height - h)) {
      for (let x = 0; ; x = Math.min(x + step, width - w)) {
        const base = (y * width + x) * 4;
        if (pixelError(bitmap, base, coarse, 35) <= 35) {
          const limit = best?.error ?? confidence;
          const error = pixelError(bitmap, base, detail, limit);
          if (error <= limit) best = { x, y, w, h, error };
        }
        if (x === width - w) break;
      }
      if (y === height - h) break;
    }
    if (best?.error < 3) break;
  }
  return best;
}

function pixelError(bitmap, base, pixels, limit) {
  let error = 0;
  const cutoff = limit * pixels.length * 3;
  for (const { offset, red, green, blue } of pixels) {
    const index = base + offset;
    error +=
      Math.abs(red - bitmap[index + 2]) +
      Math.abs(green - bitmap[index + 1]) +
      Math.abs(blue - bitmap[index]);
    if (error > cutoff) return Infinity;
  }
  return error / (pixels.length * 3);
}

function overlaps(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 && w * h >= 0.55 * Math.min(a.w * a.h, b.w * b.h);
}

function findMatches({ bitmap, width, height, entries }) {
  const candidates = entries
    .flatMap(({ name, description, templates }) => {
      let best;
      for (const template of templates) {
        const match = matchFrame(bitmap, width, height, template);
        if (match && (!best || match.error < best.error)) best = match;
      }
      return best ? [{ name, description, ...best }] : [];
    })
    .sort((a, b) => a.error - b.error);
  const matches = [];
  for (const match of candidates) {
    const competing = candidates.find((other) => other !== match && overlaps(match, other));
    if (competing && competing.error - match.error < 6) continue;
    const horizontal = Math.min(2, Math.floor((3 * (match.x + match.w / 2)) / width));
    const vertical = Math.min(2, Math.floor((3 * (match.y + match.h / 2)) / height));
    matches.push({
      name: match.name,
      description: match.description,
      location:
        ['upper', 'middle', 'lower'][vertical] + ' ' + ['left', 'center', 'right'][horizontal],
    });
    if (matches.length === 3) break;
  }
  return matches;
}

if (!isMainThread && workerData?.kind === 'brain-visual-references')
  parentPort.postMessage(findMatches(workerData));

async function findMatchesOffThread(data, signal) {
  signal?.throwIfAborted();
  const worker = new Worker(new URL(import.meta.url), {
    execArgv: [],
    workerData: { kind: 'brain-visual-references', ...data },
    resourceLimits: { maxOldGenerationSizeMb: 32 },
  });
  const stop = () => void worker.terminate();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const matches = await new Promise((resolve) => {
      worker.once('message', resolve);
      worker.once('error', () => resolve([]));
      worker.once('exit', () => resolve([]));
    });
    signal?.throwIfAborted();
    return matches;
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

export class BrainVisualReferences {
  constructor(state, decode) {
    this.decode = decode;
    this.preferences = new Preferences(
      path.join(state, 'brain-visual-references.json'),
      [],
      validate,
      80 * 1024,
    );
    this.compile();
  }

  compile() {
    this.entries = this.preferences.value.flatMap(({ id, name, description, frames }) => {
      try {
        return [{ id, name, description, templates: frames.map(samples) }];
      } catch {
        return [];
      }
    });
  }

  list() {
    return this.entries.map(({ id, name, description, templates }) => ({
      id,
      name,
      description,
      frames: templates.length,
    }));
  }

  save({ id, name, description, frames }) {
    const entries = this.preferences.value;
    const previous = id ? entries.find((entry) => entry.id === id) : null;
    if ((id && !previous) || !Array.isArray(frames) || frames.length > frameLimit)
      throw new Error('Invalid visual reference.');
    const added = frames.map(({ ratio, pixels }) => ({ ratio, pixels }));
    for (const frame of added) samples(frame);
    const next = {
      id: previous?.id ?? randomUUID(),
      name: cleanText(name, 80),
      description: cleanText(description, 280),
      frames: [...(previous?.frames ?? []), ...added],
    };
    this.preferences.set(
      previous ? entries.map((entry) => (entry === previous ? next : entry)) : [...entries, next],
    );
    this.compile();
  }

  remove(id) {
    const entries = this.preferences.value;
    if (!entries.some((entry) => entry.id === id)) throw new Error('Invalid visual reference.');
    this.preferences.set(entries.filter((entry) => entry.id !== id));
    this.compile();
  }

  async context(png, signal) {
    if (!this.entries.length || !this.decode) return '';
    const image = this.decode(png);
    if (image.isEmpty()) return '';
    const size = image.getSize();
    const scale = Math.min(1, screenSize / Math.max(size.width, size.height));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    const bitmap = image.resize({ width, height, quality: 'best' }).toBitmap();
    if (bitmap.length !== width * height * 4) return '';
    const entries = this.entries;
    const matches = await findMatchesOffThread({ bitmap, width, height, entries }, signal);
    return matches.length && entries === this.entries
      ? '\n\n[Local Brain: visual reference matches in this frame]\n' + JSON.stringify(matches)
      : '';
  }
}

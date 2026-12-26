// SPDX-License-Identifier: GPL-3.0-only
// Read-only evidence for saved Paint outputs. This verifier never drives Paint.
import assert from 'node:assert/strict';
import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import { screenshotDimensions } from '../../apps/desktop/screenshot-files.mjs';

const cases = new Map([
  ['D19', { file: 'red-frame.png', shape: 'rectangle', color: 'red' }],
  ['D20', { file: 'yellow-card.png', shape: 'fill', color: 'yellow' }],
  ['D21', { file: 'blue-line.png', shape: 'diagonal', color: 'blue' }],
  ['D36', { file: 'circulo.png', shape: 'circle', color: 'green' }],
  ['D37', { file: 'wide-canvas.png', shape: 'horizontal-line', color: 'black' }],
]);
export const PAINT_PNG_CASES = Object.freeze([...cases.keys()]);
const fileLimit = 32 * 1024 ** 2;
const pixelLimit = 8 * 1024 ** 2;
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const palette = {
  red: (r, g, b) => r >= 140 && r - Math.max(g, b) >= 55,
  yellow: (r, g, b) => r >= 155 && g >= 140 && Math.min(r, g) - b >= 65,
  blue: (r, g, b) => b >= 110 && b - Math.max(r, g) >= 55,
  green: (r, g, b) => g >= 90 && g - Math.max(r, b) >= 40,
  black: (r, g, b) => Math.max(r, g, b) <= 68 && Math.max(r, g, b) - Math.min(r, g, b) <= 16,
};
const white = (r, g, b, a) => a >= 245 && Math.min(r, g, b) >= 245;

function boundedFile(file, limit) {
  const before = lstatSync(file, { throwIfNoEntry: false });
  if (!before) return null;
  assert(before.isFile() && !before.isSymbolicLink() && before.nlink === 1 && before.size <= limit);
  assert(samePath(file, realpathSync(file)), 'Unexpected linked benchmark item.');
  const fd = openSync(file, 'r');
  try {
    const opened = fstatSync(fd);
    assert(
      opened.isFile() &&
        opened.nlink === 1 &&
        opened.dev === before.dev &&
        opened.ino === before.ino &&
        opened.size === before.size,
    );
    const data = Buffer.alloc(opened.size);
    assert.equal(readSync(fd, data, 0, data.length, 0), data.length);
    assert.equal(fstatSync(fd).size, opened.size);
    return data;
  } finally {
    closeSync(fd);
  }
}

function raster(data) {
  const { width, height } = screenshotDimensions(data);
  // pngjs 5 bounds inflation for non-interlaced files, the form Paint writes.
  if (
    width > 4096 ||
    height > 4096 ||
    width * height > pixelLimit ||
    data.readUInt32BE(8) !== 13 ||
    data[28] !== 0
  )
    return null;
  const result = PNG.sync.read(data);
  assert(
    result.width === width && result.height === height && result.data.length === width * height * 4,
  );
  return result;
}

function classify({ width, height, data }, color) {
  const mask = new Uint8Array(width * height);
  const matches = palette[color];
  const min = [255, 255, 255];
  const max = [0, 0, 0];
  let ink = 0,
    paper = 0,
    x0 = width,
    y0 = height,
    x1 = -1,
    y1 = -1;
  let sumX = 0,
    sumY = 0,
    sumXX = 0,
    sumYY = 0,
    sumXY = 0;
  for (let y = 0, pixel = 0; y < height; y++) {
    for (let x = 0; x < width; x++, pixel++) {
      const offset = pixel * 4;
      const r = data[offset],
        g = data[offset + 1],
        b = data[offset + 2],
        alpha = data[offset + 3];
      if (white(r, g, b, alpha)) paper++;
      if (alpha < 245 || !matches(r, g, b)) continue;
      mask[pixel] = 1;
      ink++;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      sumX += x;
      sumY += y;
      sumXX += x * x;
      sumYY += y * y;
      sumXY += x * y;
      if (color === 'yellow') {
        min[0] = Math.min(min[0], r);
        min[1] = Math.min(min[1], g);
        min[2] = Math.min(min[2], b);
        max[0] = Math.max(max[0], r);
        max[1] = Math.max(max[1], g);
        max[2] = Math.max(max[2], b);
      }
    }
  }
  const varX = sumXX * ink - sumX ** 2;
  const varY = sumYY * ink - sumY ** 2;
  const covariance = sumXY * ink - sumX * sumY;
  return {
    width,
    height,
    data,
    mask,
    ink,
    paper,
    x0,
    x1,
    y0,
    y1,
    w: x1 - x0 + 1,
    h: y1 - y0 + 1,
    uniform: max.every((value, i) => value - min[i] <= 4),
    correlation: varX > 0 && varY > 0 ? covariance / Math.sqrt(varX * varY) : 0,
    slope: varX > 0 ? covariance / varX : 0,
  };
}

function span(image, horizontal, side) {
  const { x0, y0, w, h, width, mask } = image;
  const length = horizontal ? w : h;
  const depth = horizontal ? h : w;
  const band = side === 'whole' ? depth : Math.min(depth, Math.max(2, Math.floor(depth * 0.15)));
  const start = side === 'far' ? depth - band : 0;
  let covered = 0;
  for (let along = 0; along < length; along++) {
    for (let across = start; across < start + band; across++) {
      const x = x0 + (horizontal ? along : across);
      const y = y0 + (horizontal ? across : along);
      if (mask[y * width + x]) {
        covered++;
        break;
      }
    }
  }
  return covered / length;
}

function centerPaper({ x0, y0, w, h, width, data }) {
  let count = 0,
    paper = 0;
  for (let y = y0 + Math.floor(h / 4); y < y0 + Math.ceil(h * 0.75); y++) {
    for (let x = x0 + Math.floor(w / 4); x < x0 + Math.ceil(w * 0.75); x++) {
      const i = (y * width + x) * 4;
      count++;
      if (white(data[i], data[i + 1], data[i + 2], data[i + 3])) paper++;
    }
  }
  return paper / count;
}

function circleCoverage({ w, h, x0, y0, width, mask }) {
  let core = 0,
    filled = 0,
    corners = 0,
    cornerInk = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const radius = ((2 * (x + 0.5)) / w - 1) ** 2 + ((2 * (y + 0.5)) / h - 1) ** 2;
      const ink = mask[(y0 + y) * width + x0 + x];
      if (radius <= 0.8 ** 2) {
        core++;
        filled += ink;
      }
      if (radius >= 1.15 ** 2) {
        corners++;
        cornerInk += ink;
      }
    }
  }
  return filled >= core * 0.92 && cornerInk <= corners * 0.08;
}

function pictureChecks(picture, rule) {
  const image = classify(picture, rule.color);
  const { ink, paper, width, height, w, h, correlation, slope, uniform } = image;
  const area = width * height;
  if (rule.shape === 'fill') return { solidYellow: ink === area && uniform };
  const checks = { whiteBackground: paper > area * 0.12 && paper + ink >= area * 0.975 };
  if (ink < 12 || w < 1 || h < 1) return { ...checks, visibleInk: false };
  if (rule.shape === 'rectangle')
    return {
      ...checks,
      visibleRectangle: w >= 12 && h >= 12,
      redEdges: [true, false].every((axis) =>
        ['near', 'far'].every((side) => span(image, axis, side) >= 0.82),
      ),
      whiteInterior: centerPaper(image) >= 0.94,
    };
  if (rule.shape === 'diagonal')
    return {
      ...checks,
      continuousDiagonal:
        w >= 10 &&
        h >= 10 &&
        correlation >= 0.94 &&
        ink / (w * h) <= 0.32 &&
        span(image, w >= h, 'whole') >= 0.9,
    };
  if (rule.shape === 'circle')
    return {
      ...checks,
      filledCircle:
        w >= 14 &&
        h >= 14 &&
        w / h >= 0.84 &&
        w / h <= 1.19 &&
        ink / (w * h) >= 0.63 &&
        ink / (w * h) <= 0.86 &&
        circleCoverage(image),
    };
  return {
    ...checks,
    exactCanvasSize: width === 320 && height === 180,
    shortHorizontalLine:
      w >= 12 &&
      w <= width * 0.75 &&
      h <= Math.max(4, w * 0.15) &&
      Math.abs(slope) <= 0.08 &&
      span(image, true, 'whole') >= 0.9,
  };
}

export function verifyPaintProofs({ root, scratch, scenario }) {
  assert(scenario.apps.includes('Paint'));
  const rule = cases.get(scenario.id);
  if (!rule)
    return [{ type: 'image-content', unavailable: true, reason: 'unscored_shape_or_text' }];
  const parent = path.resolve(root, '.runtime/computer-control-benchmark');
  const folder = path.dirname(scratch);
  assert(path.isAbsolute(scratch) && path.basename(scratch) === 'workspace');
  assert(samePath(path.dirname(folder), parent));
  assert.match(path.basename(folder), new RegExp('^' + scenario.id + '-[A-Za-z0-9]{6}$', 'u'));
  for (const directory of [path.dirname(parent), parent, folder, scratch]) {
    const info = lstatSync(directory);
    assert(
      info.isDirectory() && !info.isSymbolicLink() && samePath(directory, realpathSync(directory)),
    );
  }
  const manifest = boundedFile(path.join(folder, 'case.json'), 64 * 1024);
  assert(manifest);
  assert.deepEqual(JSON.parse(manifest), scenario);
  const target = rule.file;
  const bytes = boundedFile(path.join(scratch, target), fileLimit);
  const exists = { type: 'file-exists', target, passed: bytes !== null };
  const evidence = { type: 'image-content', target, passed: false };
  if (!bytes) return [exists, { ...evidence, reason: 'missing_output' }];
  try {
    const image = raster(bytes);
    if (!image)
      return [
        exists,
        { type: evidence.type, target, unavailable: true, reason: 'png_encoding_or_size' },
      ];
    const checks = pictureChecks(image, rule);
    return [
      exists,
      {
        ...evidence,
        passed: Object.values(checks).every(Boolean),
        width: image.width,
        height: image.height,
        checks,
      },
    ];
  } catch {
    return [exists, { ...evidence, reason: 'invalid_png' }];
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: {
      case: { type: 'string' },
      scratch: { type: 'string' },
      list: { type: 'boolean' },
    },
  });
  if (values.list) console.log(PAINT_PNG_CASES.join(' '));
  else {
    const root = path.resolve(import.meta.dirname, '../..');
    const catalog = JSON.parse(
      readFileSync(path.join(import.meta.dirname, 'computer-control-scenarios.json'), 'utf8'),
    );
    const scenario = catalog.find(({ id }) => id === values.case);
    assert(scenario && values.scratch, 'Specify --case ID and --scratch PATH.');
    const proofs = verifyPaintProofs({ root, scratch: values.scratch, scenario });
    console.log(JSON.stringify({ caseId: scenario.id, proofs }, null, 2));
    if (!proofs.every(({ passed }) => passed === true)) process.exitCode = 1;
  }
}

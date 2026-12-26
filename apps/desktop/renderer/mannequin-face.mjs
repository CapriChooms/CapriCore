// SPDX-License-Identifier: GPL-3.0-only
import {
  faceAnimations,
  faceFrames,
  tapAnimations,
  tapExpressions,
} from './avatar-face-expressions.mjs';
import { mannequinFaceLayout } from '../avatar-mannequin-geometry.mjs';
export { isMannequinArt, mannequinFaceLayout } from '../avatar-mannequin-geometry.mjs';

const visor = '#101c30';
const cyan = '#8bfff1';
const white = '#f3faff';

const lids = (value) => Math.min(1, Math.max(0, value));

export function mannequinFaceLandmarks(id) {
  const pose = mannequinFaceLayout(id);
  if (!pose) return null;
  const [x, y, angle, , scale = 1] = pose;
  return {
    face: [x, y],
    crown: y - 138 * scale * Math.cos(angle),
    mouth: [x - Math.sin(angle) * 31 * scale, y + Math.cos(angle) * 31 * scale, angle, 52 * scale],
    inverted: Math.abs(angle) > Math.PI / 2,
  };
}

export function mannequinFaceFeatures(frameId, expression, clip, age = 0, shape = 'closed') {
  const layout = mannequinFaceLayout(frameId);
  if (!layout) return null;
  const base = Object.hasOwn(tapExpressions, expression)
    ? tapExpressions[expression]
    : Object.hasOwn(faceFrames, expression)
      ? faceFrames[expression]
      : Object.hasOwn(faceFrames, frameId)
        ? faceFrames[frameId]
        : faceFrames.neutral;
  const sampled = Object.hasOwn(tapAnimations, clip)
    ? tapAnimations[clip].sample(age)
    : Object.hasOwn(faceAnimations, clip)
      ? faceAnimations[clip].sample(age)
      : null;
  const state =
    clip === 'blink' && sampled
      ? { ...base, eyelids: base.eyelids.map((value) => value + (1 - value) * sampled.closure) }
      : (sampled ?? base);
  const lock = layout[3];
  const [gx, gy] = state.gaze ?? [0, 0];
  const eyes = [-41, 41].map((x, i) => ({
    x,
    lid: lock ? 1 : lids(state.eyelids[i]),
    gazeX: lock ? 0 : Math.max(-9, Math.min(9, gx * 1.55)),
    gazeY: lock ? 0 : Math.max(-9, Math.min(9, gy * 1.55)),
  }));
  let width = 23,
    opening = 2.2,
    curve = lock ? 5 : 8;
  if (!lock) {
    const mouthX = state.mouth?.filter((_, i) => i % 2 === 0) ?? [614, 652];
    const mouthY = state.mouth?.filter((_, i) => i % 2 === 1) ?? [422, 431];
    width = Math.max(12, Math.min(33, (Math.max(...mouthX) - Math.min(...mouthX)) * 0.77));
    opening = Math.max(2, Math.min(17, (Math.max(...mouthY) - Math.min(...mouthY) - 9) * 1.05));
    if (['annoyed', 'sad', 'concerned'].includes(expression ?? frameId)) curve = -7;
    const speech = { small: [13, 9], round: [13, 16], wide: [29, 11] }[shape];
    if (speech) [width, opening] = speech;
  }
  return { layout, eyes, width, opening, curve };
}

export function mannequinFaceMarkup(features) {
  const { eyes, width, opening, curve } = features;
  const eyesSvg = eyes
    .map(({ x, lid, gazeX, gazeY }) => {
      if (lid > 0.92)
        return `<path d="M ${x - 15} -15 Q ${x} -6 ${x + 15} -15" fill="none" stroke="${cyan}" stroke-width="5.5" stroke-linecap="round"/>`;
      const height = Math.max(3, 24 * (1 - lid));
      return `<ellipse cx="${x}" cy="-14" rx="18" ry="${height}" fill="#294357"/><ellipse cx="${x + gazeX}" cy="${-14 + gazeY * (1 - lid)}" rx="11" ry="${Math.max(2, height * 0.73)}" fill="${cyan}"/><circle cx="${x + gazeX - 3}" cy="${-17 + gazeY * (1 - lid)}" r="3" fill="${white}"/>`;
    })
    .join('');
  const mouth =
    opening > 5
      ? `<ellipse cy="32" rx="${width}" ry="${opening}" fill="${white}"/>`
      : `<path d="M ${-width} 29 Q 0 ${29 + curve} ${width} 29" fill="none" stroke="${white}" stroke-width="4" stroke-linecap="round"/>`;
  return `<rect x="-91" y="-67" width="182" height="126" rx="34" fill="${visor}"/>${eyesSvg}${mouth}`;
}

export function paintMannequinFace(ctx, features, offsetX = 0, offsetY = 0, scale = 1) {
  const {
    layout: [x, y, angle, , rigScale = 1],
    eyes,
    width,
    opening,
    curve,
  } = features;
  ctx.save();
  ctx.translate(x * scale - offsetX, y * scale - offsetY);
  ctx.rotate(angle);
  ctx.scale(scale * rigScale, scale * rigScale);
  const ellipse = (x, y, radiusX, radiusY, color) => {
    ctx.beginPath();
    ctx.ellipse(x, y, radiusX, radiusY, 0, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  };
  const curvePath = (left, right, middle, y, color, weight) => {
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.quadraticCurveTo((left + right) / 2, y + middle, right, y);
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.lineCap = 'round';
    ctx.stroke();
  };
  ctx.beginPath();
  ctx.roundRect(-91, -67, 182, 126, 34);
  ctx.fillStyle = visor;
  ctx.fill();
  for (const { x, lid, gazeX, gazeY } of eyes) {
    if (lid > 0.92) curvePath(x - 15, x + 15, 9, -15, cyan, 5.5);
    else {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - 19, -38 + 48 * lid, 38, 48 * (1 - lid));
      ctx.clip();
      ellipse(x, -14, 18, 24, '#294357');
      ellipse(x + gazeX, -14 + gazeY, 11, 17.5, cyan);
      ellipse(x + gazeX - 3, -17 + gazeY, 3, 3, white);
      ctx.restore();
    }
  }
  if (opening > 5) ellipse(0, 32, width, opening, white);
  else curvePath(-width, width, curve, 29, white, 4);
  ctx.restore();
}

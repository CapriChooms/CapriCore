// SPDX-License-Identifier: GPL-3.0-only
import { ControlTaskChain } from './control-task-chain.mjs';
import { clearTeleportBolt, playTeleportBolt, teleportBoltMotion } from './teleport-lightning.mjs';
const taskChain = new ControlTaskChain(document.getElementById('control-task-chain'));
const teleportCanvas = document.getElementById('control-teleport');
const cursorLanding = document.getElementById('control-cursor-landing');
// Thin edge-only procedural effects. The central content is never tinted.
const canvas = document.getElementById('control-effects');
const ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
let settings = { enabled: true, intensity: 50, theme: 'capri', cursor: true };
let pointer = null,
  captureSuspended = false,
  previousPointer = null,
  phase = 'observing',
  pulseAt = -10000;
let width = 0,
  height = 0,
  lastFrame = 0,
  frame;
const trail = [],
  reduce = matchMedia('(prefers-reduced-motion: reduce)');
const resize = () => {
  width = innerWidth;
  height = innerHeight;
  if (document.body.hasAttribute('data-idle-cursor')) return;
  const scale = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
};
resize();
addEventListener('resize', resize);
function palette() {
  return settings.theme === 'blackwall'
    ? ['#ff2858', '#ff619c', '#af54ff']
    : ['#ff2070', '#70ff4a', '#5ae6ff'];
}
function line(points, color, alpha = 1, weight = 1) {
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}
function render(now) {
  frame = requestAnimationFrame(render);
  if (captureSuspended) return;
  if (now - lastFrame < (reduce.matches ? 250 : 33)) return;
  lastFrame = now;
  // Clear only the strips and pointer area we use, rather than every 4K pixel.
  ctx.clearRect(0, 0, width, 82);
  ctx.clearRect(0, height - 82, width, 82);
  ctx.clearRect(0, 0, 82, height);
  ctx.clearRect(width - 82, 0, 82, height);
  if (previousPointer) ctx.clearRect(previousPointer.x - 100, previousPointer.y - 100, 200, 200);
  for (const item of trail) ctx.clearRect(item.x - 30, item.y - 30, 60, 60);
  const amount = settings.enabled ? settings.intensity / 50 : 0;
  const colors = palette(),
    time = reduce.matches ? 0 : now * 0.001;
  ctx.shadowBlur = amount * 7;
  ctx.shadowColor = colors[0];
  if (amount) {
    const count = 14 + Math.round(amount * 24),
      depth = 9 + Math.min(1, amount) * 43;
    for (let i = 0; i < count; i++) {
      const seed = Math.sin(i * 91.37 + 0.17) * 43758.54,
        noise = seed - Math.floor(seed);
      const y = ((noise * height + time * (8 + noise * 20)) % (height + 100)) - 50;
      const reach = 4 + depth * (0.3 + 0.7 * Math.sin(i * 5.2 + time * 0.4) ** 2);
      const alpha = amount * (0.12 + 0.3 * Math.sin(i + time) ** 2);
      const x = i % 2 ? width - 3 : 3,
        sign = i % 2 ? -1 : 1;
      if (settings.theme === 'blackwall') {
        const column = x + sign * (3 + noise * depth);
        line(
          [
            [column, y - 45 - noise * 90],
            [column, y + 35],
            [column + sign * 9, y + 35],
            [column + sign * 9, y + 50],
          ],
          colors[i % 3],
          alpha * 1.25,
          i % 4 ? 1 : 2,
        );
        line(
          [
            [x, y],
            [x + sign * reach, y],
          ],
          colors[0],
          alpha * 0.8,
        );
      } else
        line(
          [
            [x, y - 28],
            [x + sign * reach, y - 11],
            [x + sign * reach, y + 8],
            [x + sign * 3, y + 21],
          ],
          colors[i % 3],
          alpha,
          i % 5 ? 1 : 2,
        );
      if (settings.theme === 'capri' && i % 7 === 0) {
        const eyeX = x + sign * (10 + depth * 0.4);
        line(
          [
            [eyeX - 7, y],
            [eyeX, y - 4],
            [eyeX + 7, y],
            [eyeX, y + 4],
            [eyeX - 7, y],
          ],
          colors[1],
          amount * 0.7,
        );
        ctx.globalAlpha = Math.min(1, amount * 0.8);
        ctx.fillStyle = colors[2];
        ctx.fillRect(eyeX - 1, y - 1, 2, 2);
      }
      const topX = (noise * width + time * 16) % width;
      line(
        [
          [topX, 3],
          [topX + 18, 3 + reach * 0.5],
          [topX + 33, 3 + reach * 0.5],
        ],
        colors[i % 3],
        alpha,
      );
      line(
        [
          [width - topX, height - 3],
          [width - topX - 18, height - 3 - reach * 0.5],
        ],
        colors[(i + 1) % 3],
        alpha,
      );
    }
    // Brief chromatic fractures at edges, never over the center of the image.
    const glitch = !reduce.matches && (Math.sin(time * 1.37) > 0.985 || now - pulseAt < 160);
    if (glitch)
      for (let i = 0; i < 7; i++) {
        const y = (i * 173 + now * 0.11) % height,
          side = i % 2 ? width - 70 : 0;
        ctx.fillStyle = colors[i % 3];
        ctx.globalAlpha = Math.min(1, amount * 0.65);
        ctx.fillRect(side, y, 16 + i * 5, 1 + (i % 3));
      }
    const corner = 30 + Math.min(1, amount) * 25;
    for (const [x, y, sx, sy] of [
      [8, 8, 1, 1],
      [width - 8, 8, -1, 1],
      [8, height - 8, 1, -1],
      [width - 8, height - 8, -1, -1],
    ]) {
      line(
        [
          [x, y + sy * corner],
          [x, y + sy * 9],
          [x + sx * 9, y],
          [x + sx * corner, y],
        ],
        colors[phase === 'acting' ? 1 : 0],
        0.45 + amount * 0.5,
        2,
      );
    }
  }
  ctx.shadowBlur = 0;
  while (trail.length && now - trail[0].at > 350) trail.shift();
  if (settings.cursor && pointer) {
    const color = colors[2],
      pulse = Math.max(0, 1 - (now - pulseAt) / 450);
    for (const item of trail) {
      const fade = Math.max(0, 1 - (now - item.at) / 350);
      ctx.globalAlpha = 0.35 * fade;
      ctx.fillStyle = colors[0];
      ctx.fillRect(item.x - 2, item.y - 2, 4, 4);
    }
    const { x, y } = pointer,
      r = 12 + pulse * 12;
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, r, time * 0.4, time * 0.4 + Math.PI * 1.6);
    ctx.stroke();
    line(
      [
        [x - r - 6, y],
        [x - r, y],
      ],
      colors[1],
      0.9,
      2,
    );
    line(
      [
        [x, y + r + 5],
        [x, y + r],
      ],
      colors[0],
      0.9,
      2,
    );
    line(
      [
        [x + r, y],
        [x + r + 5, y - 5],
        [x + r + 5, y + 5],
        [x + r, y],
      ],
      colors[0],
      0.9,
      1.5,
    );
    line(
      [
        [x - 5, y],
        [x, y - 4],
        [x + 5, y],
        [x, y + 4],
        [x - 5, y],
      ],
      colors[1],
      0.8,
      1,
    );
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(x - 1, y - 1, 2, 2);
    previousPointer = { x, y };
  } else previousPointer = null;
  ctx.globalAlpha = 1;
}
const guide = document.getElementById('control-guide');
const highlight = document.getElementById('guide-highlight');
const arrow = document.getElementById('guide-arrow');
const content = guide.querySelector('.guide-content');
const caption = document.querySelector('.control-label');
function sizeGuide() {
  document.body.style.setProperty('--caption-height', caption.offsetHeight + 'px');
  if (guide.hidden) return;
  guide.style.width = content.offsetWidth + 'px';
  guide.style.height = content.offsetHeight + 2 + 'px';
}
const sizeObserver = new ResizeObserver(sizeGuide);
sizeObserver.observe(content);
sizeObserver.observe(caption);
function status(value) {
  const tones = {
    busy: ['planning', 'thinking', 'observing', 'verifying', 'switching', 'starting'],
    acting: ['acting', 'running', 'scrolling'],
    done: ['completed', 'answered', 'success'],
    waiting: ['confirm', 'paused', 'guiding', 'review', 'queued'],
    ready: ['ready', 'listening', 'idle', 'spoken', 'halted'],
  };
  document.body.dataset.status =
    Object.keys(tones).find((key) => tones[key].includes(value)) ?? 'error';
}
const limit = (v, min, max) => Math.max(min, Math.min(max, Math.round(v)));
function position(node, x, y) {
  node.style.left = Math.round(x) + 'px';
  node.style.top = Math.round(y) + 'px';
}
function showGuide(value) {
  highlight.hidden = arrow.hidden = true;
  document.querySelectorAll('.guide-extra').forEach((node) => node.remove());
  delete highlight.dataset.number;
  if (!value) {
    guide.hidden = true;
    return;
  }
  status(value.phase);
  if (!value.text) return;
  guide.querySelector('strong').textContent = value.name;
  guide.querySelector('p').textContent = value.text;
  guide.dataset.action = value.phase;
  guide.hidden = false;
  sizeGuide();
  const box = value.target;
  if (!box) return;
  const x = limit(box.x - 4, 4, innerWidth - 8);
  const y = limit(box.y - 4, 4, innerHeight - 8);
  const endX = limit(box.x + box.width + 4, x + 4, innerWidth - 4);
  const endY = limit(box.y + box.height + 4, y + 4, innerHeight - 4);
  position(highlight, x, y);
  highlight.style.width = endX - x + 'px';
  highlight.style.height = endY - y + 'px';
  highlight.hidden = false;
  if (value.others?.length) {
    highlight.dataset.number = '1';
    value.others.forEach((rect, index) => {
      if (!rect) return;
      const extra = document.createElement('div');
      extra.setAttribute('aria-hidden', 'true');
      extra.className = 'guide-extra';
      extra.dataset.number = String(index + 2);
      const left = limit(rect.x - 4, 4, innerWidth - 8);
      const top = limit(rect.y - 4, 4, innerHeight - 8);
      position(extra, left, top);
      extra.style.width = limit(rect.x + rect.width + 4 - left, 4, innerWidth - left - 4) + 'px';
      extra.style.height = limit(rect.y + rect.height + 4 - top, 4, innerHeight - top - 4) + 'px';
      highlight.after(extra);
    });
  }
  const cx = (x + endX) / 2,
    cy = (y + endY) / 2;
  const [ax, ay, angle] =
    endX + 40 < innerWidth ? [endX + 22, cy, 180] : x > 40 ? [x - 22, cy, 0] : [cx, endY + 22, -90];
  position(arrow, limit(ax, 17, innerWidth - 17), limit(ay, 17, innerHeight - 17));
  arrow.style.rotate = angle + 'deg';
  arrow.hidden = false;
}
globalThis.capriControl = Object.freeze({
  guide: showGuide,
  idleMode() {
    document.body.dataset.idleCursor = '';
    cancelAnimationFrame(frame);
    canvas.width = canvas.height = 1;
  },
  async idleLightning({ from, to, effects }) {
    if (!document.body.hasAttribute('data-idle-cursor')) return false;
    const motion = teleportBoltMotion(
      from,
      to,
      { width, height },
      {
        scale: 38,
        reducedFlash: reduce.matches,
        effects,
      },
    );
    if (!motion) return false;
    cursorLanding.style.left = to.x + 'px';
    cursorLanding.style.top = to.y + 'px';
    cursorLanding.hidden = false;
    const frames = [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }];
    const landing = cursorLanding.animate(frames, 750);
    try {
      const [played] = await Promise.all([
        new Promise((onFinish) => {
          if (!playTeleportBolt(teleportCanvas, motion, { onFinish })) onFinish(false);
        }),
        landing.finished,
      ]);
      return played;
    } finally {
      cursorLanding.hidden = true;
    }
  },
  plan(value) {
    if (value?.phase) status(value.phase);
    taskChain.update(value);
  },
  configure(value) {
    settings = { ...settings, ...value };
    document.body.dataset.theme = settings.theme;
  },
  pointer(value) {
    if (pointer && !captureSuspended) trail.push({ ...pointer, at: performance.now() });
    if (trail.length > 12) trail.shift();
    pointer = value;
  },
  suspendCapture() {
    captureSuspended = true;
    document.body.dataset.captureSuspended = '';
    if (previousPointer) ctx.clearRect(previousPointer.x - 100, previousPointer.y - 100, 200, 200);
    for (const item of trail) ctx.clearRect(item.x - 30, item.y - 30, 60, 60);
    previousPointer = null;
    trail.length = 0;
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  },
  resumeCapture() {
    delete document.body.dataset.captureSuspended;
    captureSuspended = false;
  },
  pulse(action) {
    phase = action;
    pulseAt = performance.now();
  },
  phase(value) {
    status(value);
    phase = value;
  },
});
frame = requestAnimationFrame(render);
addEventListener(
  'pagehide',
  () => {
    sizeObserver.disconnect();
    cancelAnimationFrame(frame);
    clearTeleportBolt(teleportCanvas);
    taskChain.clear();
  },
  { once: true },
);

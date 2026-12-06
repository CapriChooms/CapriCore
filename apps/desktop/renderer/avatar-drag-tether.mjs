// SPDX-License-Identifier: GPL-3.0-only
import { sparkPalette, SPARK_SHAPES } from './spark-atlas.mjs';
import {
  DRAG_LIGHTNING_COLOR,
  DRAG_LIGHTNING_DEFAULTS,
  TELEPORT_LIGHTNING_DEFAULTS,
} from './teleport-effects.mjs';
import {
  REALISTIC_BRAID_CAP,
  REALISTIC_BRANCH_CAP,
  REALISTIC_FLIGHT_SPARK_CAP,
  realisticDragLightningGeometry,
} from './realistic-drag-lightning.mjs';

const svgNamespace = 'http://www.w3.org/2000/svg';
const format = ({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`;
const normalized = (value) => Math.min(1, Math.max(0, value / 100));
const mix = (a, b, t) => a + (b - a) * t;
const movingInterval = 1000 / 60;
const stationaryInterval = 1000 / 30;
const defaultGlowColor = DRAG_LIGHTNING_DEFAULTS.avatarDragTetherGlowColor;
let nextLayer = 0;

function effectOpacity(strength, level) {
  // Keep the full fade even when a slider boosts the brightness above 100%.
  return ((strength * level) / (1 + strength * Math.max(0, level - 1))).toFixed(2);
}
const realisticStrokes = [
  ['braid', '#FFFFFF', 0.9],
  ['bolt', '#FFFFFF', 1.05],
  ['filaments', '#FFFFFF', 0.72],
  ['forks', '#FFFFFF', 0.7],
  ['tips', '#FFFFFF', 0.47],
  ['tendrils', '#FFFFFF', 0.59],
  ['embers', '#85b3ff', 0.65, 0.64],
  ['sparks', '#e0f0ff', 1.05, 0.98],
];
const bloomProfiles = {
  core: [
    ['#0762df', 58, 0.028],
    ['#0a71ed', 51, 0.037],
    ['#117df4', 44, 0.046],
    ['#178bfa', 37, 0.058],
    ['#209bff', 30, 0.074],
    ['#37b0ff', 23, 0.095],
    ['#53c6ff', 17, 0.126],
    ['#71dbff', 11, 0.182],
    ['#9ae9ff', 5.5, 0.29],
  ],
  braids: [
    ['#1577f5', 37, 0.035],
    ['#209bff', 26, 0.066],
    ['#37b0ff', 18, 0.09],
    ['#71dbff', 10, 0.12],
    ['#9ae9ff', 4.5, 0.23],
  ],
  branches: [
    ['#187eff', 20, 0.053],
    ['#50c1ff', 10, 0.13],
    ['#8ee2ff', 4, 0.21],
  ],
};
const bloomSlots = { core: 1, braids: REALISTIC_BRAID_CAP, branches: REALISTIC_BRANCH_CAP };

function tint(base, color) {
  if (color === defaultGlowColor) return base;
  const channels = [1, 3, 5].map((at) => {
    const read = (hex) => Number.parseInt(hex.slice(at, at + 2), 16);
    const reference = read(defaultGlowColor);
    const original = read(base);
    const chosen = read(color);
    const shaded =
      original < reference
        ? (chosen * original) / reference
        : mix(chosen, 255, (original - reference) / Math.max(1, 255 - reference));
    return Math.round(shaded).toString(16).padStart(2, '0');
  });
  return '#' + channels.join('') + base.slice(7);
}

function registerTint(palette, node, attribute, base) {
  palette.tones.push({ node, attribute, base });
  node.setAttribute(attribute, tint(base, palette.color));
}

function tintPalette(palette, color) {
  if (palette.color === color) return;
  palette.color = color;
  for (const { node, attribute, base } of palette.tones)
    node.setAttribute(attribute, tint(base, color));
}

function createBloom(defs, prefix, palette) {
  const group = document.createElementNS(svgNamespace, 'g');
  group.setAttribute('data-lightning-bloom', '');
  group.setAttribute('display', 'none');
  return {
    defs,
    prefix,
    palette,
    group,
    slots: { core: [], braids: [], branches: [] },
    layers: [],
  };
}

function createBloomSlot(bloom, kind, index) {
  // Each strand has a single path shared by strokes that give its halo a soft edge.
  const id = `${bloom.prefix}-bloom-${kind}-${index}`;
  const path = document.createElementNS(svgNamespace, 'path');
  path.id = id;
  bloom.defs.append(path);
  const group = document.createElementNS(svgNamespace, 'g');
  group.setAttribute('data-lightning-halo', `${kind}-${index}`);
  for (const [color, width, opacity] of bloomProfiles[kind]) {
    const stroke = document.createElementNS(svgNamespace, 'use');
    stroke.setAttribute('href', `#${id}`);
    stroke.setAttribute('fill', 'none');
    registerTint(bloom.palette, stroke, 'stroke', color);
    stroke.setAttribute('stroke-linecap', 'round');
    stroke.setAttribute('stroke-linejoin', 'round');
    stroke.setAttribute('opacity', opacity);
    stroke.setAttribute('stroke-width', width * bloom.widthScale + bloom.widthExtra);
    group.append(stroke);
    bloom.layers.push({ stroke, width });
  }
  bloom.group.append(group);
  return { path, group };
}

function createFlightSparks(defs, prefix, palette) {
  const group = document.createElementNS(svgNamespace, 'g');
  group.setAttribute('data-lightning-flight', '');
  group.setAttribute('display', 'none');
  const { shard, core } = sparkPalette(defaultGlowColor);
  const pigment = document.createElementNS(svgNamespace, 'linearGradient');
  pigment.id = `${prefix}-flight-shard-color`;
  pigment.setAttribute('x1', '8%');
  pigment.setAttribute('y1', '82%');
  pigment.setAttribute('x2', '90%');
  pigment.setAttribute('y2', '14%');
  const halo = document.createElementNS(svgNamespace, 'radialGradient');
  halo.id = `${prefix}-flight-halo`;
  for (const [gradient, stops] of [
    [
      pigment,
      [
        [0, shard[0], 1],
        [0.42, shard[1], 1],
        [1, shard[2], 1],
      ],
    ],
    [
      halo,
      [
        [0, shard[1], 0.45],
        [0.42, shard[1], 0.23],
        [1, shard[1], 0],
      ],
    ],
  ]) {
    for (const [offset, color, opacity] of stops) {
      const stop = document.createElementNS(svgNamespace, 'stop');
      stop.setAttribute('offset', offset);
      registerTint(palette, stop, 'stop-color', color);
      stop.setAttribute('stop-opacity', opacity);
      gradient.append(stop);
    }
  }
  defs.append(pigment, halo);
  // Reuse the support frame silhouettes and keep each shard's halo in its template.
  for (const [index, points] of SPARK_SHAPES.entries()) {
    const glyph = document.createElementNS(svgNamespace, 'g');
    glyph.id = `${prefix}-flight-shard-${index}`;
    const glow = document.createElementNS(svgNamespace, 'circle');
    glow.setAttribute('cx', 24);
    glow.setAttribute('cy', 24);
    glow.setAttribute('r', 23);
    glow.setAttribute('fill', `url(#${halo.id})`);
    const body = document.createElementNS(svgNamespace, 'polygon');
    body.setAttribute('points', points.map(([x, y]) => `${x},${y}`).join(' '));
    body.setAttribute('fill', `url(#${pigment.id})`);
    const highlight = body.cloneNode();
    highlight.setAttribute('transform', 'translate(12 11) scale(0.52)');
    highlight.setAttribute('fill', core[1]);
    highlight.setAttribute('opacity', 0.88);
    glyph.append(glow, body, highlight);
    defs.append(glyph);
  }
  const slots = Array.from({ length: REALISTIC_FLIGHT_SPARK_CAP }, () => {
    const node = document.createElementNS(svgNamespace, 'use');
    node.setAttribute('opacity', 0);
    group.append(node);
    return { node, opacity: '0' };
  });
  return { group, slots };
}

function createGlints(defs, prefix, palette) {
  const gradient = document.createElementNS(svgNamespace, 'linearGradient');
  gradient.id = `${prefix}-glint-ray`;
  for (const [offset, color, opacity] of [
    [0, '#229cff', 0],
    [0.29, '#68cfff', 0.48],
    [0.48, '#dbfaff', 0.94],
    [0.67, '#81dfff', 0.58],
    [1, '#229cff', 0],
  ]) {
    const stop = document.createElementNS(svgNamespace, 'stop');
    stop.setAttribute('offset', offset);
    registerTint(palette, stop, 'stop-color', color);
    stop.setAttribute('stop-opacity', opacity);
    gradient.append(stop);
  }
  const shape = document.createElementNS(svgNamespace, 'g');
  shape.id = `${prefix}-glint`;
  shape.setAttribute('transform', 'rotate(-8)');
  for (const [d, fill] of [
    ['M-29 0 -4 -0.85 0 -2.1 3 -0.8 35 0 3 0.75 0 2 -4 0.9Z', `url(#${gradient.id})`],
    ['M0 -14 0.9 -2.1 13 0 1.2 0.9 0 9.5 -0.9 1.1 -10 0 -0.9 -1.6Z', '#8ee2ff'],
    ['M0 -6 0.8 -1.2 6.7 0 0.95 0.82 0 4.7 -0.8 0.9 -5.7 0 -0.78 -1Z', '#f4fcff'],
  ]) {
    const path = document.createElementNS(svgNamespace, 'path');
    path.setAttribute('d', d);
    if (fill.startsWith('#')) registerTint(palette, path, 'fill', fill);
    else path.setAttribute('fill', fill);
    shape.append(path);
  }
  defs.append(gradient, shape);
  const group = document.createElementNS(svgNamespace, 'g');
  group.setAttribute('data-lightning-glints', '');
  group.setAttribute('display', 'none');
  const slots = Array.from({ length: 2 }, () => {
    const node = document.createElementNS(svgNamespace, 'use');
    node.setAttribute('href', `#${shape.id}`);
    node.setAttribute('opacity', '0');
    group.append(node);
    return { node, opacity: '0' };
  });
  return { group, slots };
}

function paintPath(item, data) {
  if (data === item.data) return;
  item.data = data;
  item.path.setAttribute('d', data);
}

function noise(seed, index) {
  const mixed = Math.imul(seed ^ Math.imul(index, 0x9e3779b1), 0x85ebca6b);
  return ((mixed ^ (mixed >>> 13)) >>> 0) / 0x100000000;
}

function shardPath(points, center, axis, side, size) {
  const scale = size / 48;
  let path = 'M';
  for (const [x, y] of points) {
    const along = (x - 24) * scale;
    const across = (y - 24) * scale * side;
    path += `${(center.x + axis.x * along - axis.y * across).toFixed(1)},${(
      center.y +
      axis.y * along +
      axis.x * across
    ).toFixed(1)}L`;
  }
  return path.slice(0, -1) + 'Z';
}

/** Coordinates are in CSS pixels. A single clock and seed keep display slices aligned. */
export function dragLightningGeometry(
  { from, to, intensity, chaos = 55, seed = 0, effects },
  now,
  reduced,
) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance < 1 || !Number.isFinite(intensity) || intensity <= 0)
    return null;
  const density = normalized(intensity);
  const disorder = normalized(chaos);
  const time = reduced ? 0 : now / 1000;
  const pieces = Math.min(42, Math.max(4, Math.ceil(distance / 24)));
  const spread = Math.min(19, distance * 0.14) * mix(0.15, 1, disorder);
  const nx = -dy / distance;
  const ny = dx / distance;
  const point = (t, offset = 0) => ({
    x: from.x + dx * t + nx * offset,
    y: from.y + dy * t + ny * offset,
  });
  const nodes = [from];
  for (let i = 1; i < pieces; i++) {
    const t = i / pieces;
    const wobble = reduced ? 0 : 0.23 * Math.sin(time * 11 + i * 1.92);
    const bend = (noise(seed, i) * 1.6 - 0.8 + wobble) * spread * Math.sin(t * Math.PI);
    nodes.push(point(t, bend));
  }
  nodes.push(to);
  const spine = (t, offset) => {
    const i = Math.min(pieces - 1, Math.floor(t * pieces));
    const phase = t * pieces - i;
    return {
      x: mix(nodes[i].x, nodes[i + 1].x, phase) + nx * offset,
      y: mix(nodes[i].y, nodes[i + 1].y, phase) + ny * offset,
    };
  };
  const bolt = `M${nodes.map(format).join('L')}`;
  let branches = '';
  const branchScale = (effects?.avatarDragTetherBranches ?? 100) / 100;
  const branchCount = Math.min(
    24,
    Math.round(
      Math.min(19, Math.ceil((1 + distance / 115) * density * (reduced ? 1 : 2))) * branchScale,
    ),
  );
  for (let i = 0; i < branchCount; i++) {
    const offset = 100 + i * 7;
    const t = mix(0.05, 0.94, noise(seed, offset));
    const side = noise(seed, offset + 1) < 0.5 ? -1 : 1;
    const reach = Math.min((1 - t) * 0.8, mix(8, 37, noise(seed, offset + 2)) / distance);
    const width = mix(3, 20, disorder * noise(seed, offset + 3));
    const branch = [
      spine(t, 0),
      spine(t + reach * 0.38, width * side * 0.7),
      spine(t + reach * 0.65, width * side * 0.53),
      spine(t + reach, width * side),
    ];
    branches += `M${branch.map(format).join('L')}`;
  }
  const {
    avatarDragTetherClassicSparkAmount = effects?.teleportSparkAmount ??
      TELEPORT_LIGHTNING_DEFAULTS.teleportSparkAmount,
    avatarDragTetherClassicSparkTravel = effects?.teleportSparkTravel ??
      TELEPORT_LIGHTNING_DEFAULTS.teleportSparkTravel,
    avatarDragTetherReducedFlash = effects?.teleportReducedFlash ?? false,
  } = effects ?? {};
  let faintEmbers = '';
  let embers = '';
  let sparks = '';
  const quiet = reduced || avatarDragTetherReducedFlash;
  const amount = normalized(avatarDragTetherClassicSparkAmount) / 0.65;
  const travel = normalized(avatarDragTetherClassicSparkTravel) / 0.55;
  const sparkCount = Math.min(
    72,
    Math.ceil(((6 + distance / 12) * density * amount * (quiet ? 0.3 : 1)) / 2) * 2,
  );
  for (let i = 0; i < sparkCount; i++) {
    const offset = 500 + i * 11;
    const t = mix(0.045, 0.95, noise(seed, offset));
    const side = i % 2 ? 1 : -1;
    const duration = mix(0.19, 0.68, noise(seed, offset + 2));
    const life = (time / duration + noise(seed, offset + 3)) % 1;
    const drift = mix(7, 34, noise(seed, offset + 4)) * mix(0.52, 1, disorder) * travel;
    const arm = (0.16 + life * 0.84) * drift * side;
    const along = Math.min(0.97, t + life * Math.min(0.04, 11 / distance));
    const before = spine(along - 0.023, 0);
    const after = spine(along + 0.023, 0);
    const length = Math.hypot(after.x - before.x, after.y - before.y) || 1;
    const axis = { x: (after.x - before.x) / length, y: (after.y - before.y) / length };
    const at = spine(along, 0);
    const center = { x: at.x - axis.y * arm, y: at.y + axis.x * arm };
    const size = mix(3.6, 10.8, noise(seed, offset + 5)) * (1 - life * 0.59);
    const shape = SPARK_SHAPES[Math.floor(noise(seed, offset + 6) * SPARK_SHAPES.length)];
    const ember = shardPath(shape, center, axis, side, size);
    if (life > 0.6) faintEmbers += ember;
    else {
      embers += ember;
      sparks += shardPath(shape, center, axis, side, size * 0.52);
    }
  }
  return { bolt, branches, sparks, embers, faintEmbers, sparkCount, branchCount };
}

export class AvatarDragTether {
  constructor({ host = document.body, inline = false } = {}) {
    this.prefix = `avatar-drag-lightning-${++nextLayer}`;
    this.host = host;
    this.inline = inline;
    this.palette = { color: defaultGlowColor, tones: [] };
    this.svg = document.createElementNS(svgNamespace, 'svg');
    this.svg.classList.add('avatar-drag-lightning');
    this.svg.setAttribute('aria-hidden', 'true');
    Object.assign(this.svg.style, {
      position: inline ? 'absolute' : 'fixed',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '8',
      visibility: 'hidden',
    });
    const defs = document.createElementNS(svgNamespace, 'defs');
    const clip = document.createElementNS(svgNamespace, 'clipPath');
    clip.id = `${this.prefix}-clip`;
    this.clip = document.createElementNS(svgNamespace, 'path');
    this.clip.setAttribute('clip-rule', 'evenodd');
    clip.append(this.clip);
    defs.append(clip);
    this.group = document.createElementNS(svgNamespace, 'g');
    this.bloom = createBloom(defs, this.prefix, this.palette);
    this.group.append(this.bloom.group);
    this.paths = [
      ['bolt', 'halo', 8, 0.13],
      ['bolt', 'halo', 4, 0.29],
      ['branches', 'stroke', 1, 0.64],
      ['bolt', 'stroke', 2, 1],
      ['faintEmbers', 'ember', 0, 0.33],
      ['embers', 'ember', 0, 0.88],
      ['sparks', 'core', 0, 0.95],
      // The additional path is used by realistic lightning.
      [],
    ].map(([key, role, width, opacity]) => {
      const path = document.createElementNS(svgNamespace, 'path');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke-linejoin', 'bevel');
      path.setAttribute('stroke-linecap', 'round');
      this.group.append(path);
      return { key, path, role, width, opacity };
    });
    this.flight = createFlightSparks(defs, this.prefix, this.palette);
    this.group.append(this.flight.group);
    this.glints = createGlints(defs, this.prefix, this.palette);
    this.group.append(this.glints.group);
    this.svg.append(defs, this.group);
    host.append(this.svg);
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.onMotionChange = () => this.value && this.draw(this.value);
    this.motion.addEventListener('change', this.onMotionChange);
  }

  draw(value) {
    if (!value || !value.from || !value.to || value.intensity <= 0) return this.clear();
    this.value = value;
    this.dirty = true;
    this.updateClip(value.exclude);
    this.applyAppearance(value);
    if (!this.frame) this.paint();
  }

  applyAppearance({ style, intensity, effects = {} }) {
    const color = effects.teleportColor ?? DRAG_LIGHTNING_COLOR;
    const thickness =
      (effects.avatarDragTetherThickness ??
        effects.teleportThickness ??
        DRAG_LIGHTNING_DEFAULTS.avatarDragTetherThickness) / 100;
    const glow = (effects.avatarDragTetherClassicGlow ?? effects.teleportGlow ?? 0) / 45;
    const glowColor = effects.avatarDragTetherGlowColor ?? defaultGlowColor;
    const bloom = (effects.avatarDragTetherBloom ?? 100) / 100;
    const bloomWidth = (effects.avatarDragTetherBloomWidth ?? 100) / 100;
    this.glintEnergy = (effects.avatarDragTetherGlints ?? 100) / 100;
    const quiet =
      this.motion.matches ||
      (effects.avatarDragTetherReducedFlash ?? effects.teleportReducedFlash) === true;
    const realistic = style === 'realistic';
    const hasFlight = (effects.avatarDragTetherFlyingAmount ?? 100) > 0;
    const key = realistic
      ? `realistic/${intensity}/${thickness}/${quiet}/${glowColor}/${bloom}/${bloomWidth}/${this.glintEnergy}/${hasFlight}`
      : `classic/${color}/${thickness}/${glow}/${quiet}`;
    if (this.appearanceKey === key) return;
    this.appearanceKey = key;
    this.svg.dataset.style = realistic ? 'realistic' : 'classic';
    this.bloom.group.setAttribute('display', realistic && bloom ? 'inline' : 'none');
    this.glints.group.setAttribute(
      'display',
      realistic && !quiet && this.glintEnergy ? 'inline' : 'none',
    );
    this.flight.group.setAttribute('display', realistic && !quiet && hasFlight ? 'inline' : 'none');
    if (!realistic || quiet) this.paintFlight();
    if (realistic) {
      tintPalette(this.palette, glowColor);
      const energy = 0.36 + normalized(intensity) * 0.64;
      this.flight.group.setAttribute('opacity', energy);
      this.bloom.level = bloom;
      this.bloom.energy = energy * (quiet ? 0.18 : 1);
      this.bloom.widthScale = mix(0.82, 1.23, normalized(thickness * 50)) * bloomWidth;
      this.bloom.widthExtra = effects.avatarDragTetherBloomWidth === undefined ? glow * 2 : 0;
      for (const { stroke, width } of this.bloom.layers)
        stroke.setAttribute('stroke-width', width * this.bloom.widthScale + this.bloom.widthExtra);
      for (const [index, [key, color, width, opacity]] of realisticStrokes.entries()) {
        const item = this.paths[index];
        const { path } = item;
        item.paintKey = key;
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', opacity === undefined ? color : tint(color, glowColor));
        path.setAttribute('stroke-width', width * thickness);
        path.setAttribute(
          'opacity',
          opacity === undefined ? 1 : opacity * energy * (quiet ? 0.57 : 1),
        );
        if (opacity === undefined) path.dataset.lightningBody = key;
        else delete path.dataset.lightningBody;
      }
      return;
    }
    const palette = sparkPalette(color);
    this.glow = glow;
    for (const item of this.paths) {
      const { path, role, width, opacity, key } = item;
      item.paintKey = key;
      delete path.dataset.lightningBody;
      if (!key) continue;
      if (role === 'ember' || role === 'core') {
        path.setAttribute('fill', role === 'core' ? palette.core[1] : palette.shard[1]);
        path.setAttribute('stroke', 'none');
        path.setAttribute('opacity', opacity * (quiet && role === 'core' ? 0.68 : 1));
        continue;
      }
      const halo = role === 'halo';
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', width * thickness * (halo ? Math.max(0.45, glow) : 1));
      path.setAttribute('opacity', Math.min(1, opacity * (halo ? glow * (quiet ? 0.5 : 1) : 1)));
    }
  }

  paintBloom({ core, braids, branches }) {
    for (const [kind, strands] of [
      ['core', [core]],
      ['braids', braids],
      ['branches', branches],
    ]) {
      const slots = this.bloom.slots[kind];
      const count = Math.min(bloomSlots[kind], Math.max(slots.length, strands.length));
      for (let index = 0; index < count; index++) {
        const strand = strands[index];
        let slot = slots[index];
        if (!slot) {
          if (!strand) continue;
          slot = slots[index] = createBloomSlot(this.bloom, kind, index);
        }
        const opacity = effectOpacity(
          (strand?.strength ?? 0) * this.bloom.energy,
          this.bloom.level,
        );
        if (opacity !== slot.opacity) {
          slot.opacity = opacity;
          slot.group.setAttribute('opacity', opacity);
        }
        if (strand && opacity !== '0.00') paintPath(slot, strand.path);
      }
    }
  }

  paintGlints(glints = []) {
    for (const [index, slot] of this.glints.slots.entries()) {
      const glint = glints[index];
      const opacity = glint ? effectOpacity(glint.strength ** 1.45, this.glintEnergy) : '0';
      if (glint) {
        const scale = mix(0.53, 1.22, glint.strength);
        slot.node.setAttribute(
          'transform',
          `translate(${format(glint)}) scale(${scale.toFixed(2)})`,
        );
      }
      if (opacity === slot.opacity) continue;
      slot.opacity = opacity;
      slot.node.setAttribute('opacity', opacity);
    }
  }

  paintFlight(sparks = []) {
    for (const [index, slot] of this.flight.slots.entries()) {
      const spark = sparks[index];
      const opacity = spark ? spark.opacity.toFixed(2) : '0';
      if (spark && opacity !== '0.00') {
        const shape = (spark.seed >>> 7) % SPARK_SHAPES.length;
        if (shape !== slot.shape) {
          slot.shape = shape;
          slot.node.setAttribute('href', `#${this.prefix}-flight-shard-${shape}`);
        }
        const transform = `translate(${format(spark)}) rotate(${spark.rotation.toFixed(1)}) scale(${(spark.span / 48).toFixed(3)}) translate(-24 -24)`;
        if (transform !== slot.transform) {
          slot.transform = transform;
          slot.node.setAttribute('transform', transform);
        }
      }
      if (opacity === slot.opacity) continue;
      slot.opacity = opacity;
      slot.node.setAttribute('opacity', opacity);
    }
  }

  updateClip(exclude) {
    // The local preview has no exclusion zone. Keep layout reads off normal pointer moves.
    const widthPx = exclude ? (this.inline ? this.host.clientWidth : innerWidth) : 0;
    const heightPx = exclude ? (this.inline ? this.host.clientHeight : innerHeight) : 0;
    const key = exclude
      ? `${exclude.x},${exclude.y},${exclude.width},${exclude.height},${widthPx},${heightPx}`
      : '';
    if (key === this.clipKey) return;
    this.clipKey = key;
    if (!exclude) {
      this.group.removeAttribute('clip-path');
      return;
    }
    const { x, y, width, height } = exclude;
    this.clip.setAttribute(
      'd',
      `M0,0H${widthPx}V${heightPx}H0ZM${x},${y}h${width}v${height}h${-width}Z`,
    );
    this.group.setAttribute('clip-path', `url(#${this.prefix}-clip)`);
  }

  paint(time = performance.now()) {
    this.frame = 0;
    const realistic = this.value.style === 'realistic';
    const { effects } = this.value;
    const reduced =
      this.motion.matches ||
      (effects?.avatarDragTetherReducedFlash ?? effects?.teleportReducedFlash) === true;
    const interval = this.dirty ? movingInterval : stationaryInterval;
    if (reduced || time + 1 >= (this.lastPaint ?? -Infinity) + interval) {
      this.lastPaint = time;
      this.dirty = false;
      const makeGeometry = realistic ? realisticDragLightningGeometry : dragLightningGeometry;
      const geometry = makeGeometry(this.value, Date.now(), reduced);
      if (!geometry) return this.clear();
      if (realistic) {
        if (this.bloom.level) this.paintBloom(geometry.glow);
        this.paintGlints(geometry.glints);
        this.paintFlight(geometry.flightSparks);
      }
      for (const item of this.paths) {
        const next =
          !item.paintKey || (!realistic && item.role === 'halo' && !this.glow)
            ? ''
            : geometry[item.paintKey];
        paintPath(item, next);
      }
      this.svg.style.visibility = 'visible';
    }
    if (!reduced) this.frame = requestAnimationFrame((now) => this.paint(now));
  }

  clear() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.lastPaint = undefined;
    this.value = null;
    this.paintFlight();
    this.svg.style.visibility = 'hidden';
  }

  dispose() {
    this.clear();
    this.motion.removeEventListener('change', this.onMotionChange);
    this.svg.remove();
  }
}

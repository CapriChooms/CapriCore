// SPDX-License-Identifier: GPL-3.0-only

export const HOLIDAY_MODE_LABELS = Object.freeze({
  steady: 'Steady',
  twinkle: 'Twinkle',
  chase: 'Chase',
  aurora: 'Aurora',
  music: 'Music sync',
});
export const HOLIDAY_LIGHT_EFFECT_DEFAULTS = Object.freeze({
  holidayLightBloom: 40,
  holidayLightGlare: 18,
});

const modes = Object.keys(HOLIDAY_MODE_LABELS);
export const nextHolidayLightMode = (mode) => modes[(modes.indexOf(mode) + 1) % modes.length];

const colors = ['#fa4959', '#fbad50', '#62ffbd', '#65d9ff', '#be8cfa', '#fce69b'];
const pixelsPerBulb = 32;
const maxFlakes = 160;
const frameInterval = 1000 / 30;
const tau = Math.PI * 2;
const clamp = (number, low, high) => Math.min(high, Math.max(low, number));

export function holidaySnowCount(width, height, intensity) {
  return clamp(Math.round((width * height * intensity) / 86_000), 0, maxFlakes);
}

export function holidayMusicPulse(state, wallTime, hasTempo) {
  if (!state?.enabled || state.settings?.enabled === false || !state.hearingMusic) return null;
  const energy = clamp(Number.isFinite(state.energy) ? state.energy : 0, 0, 1);
  const age = wallTime - state.beatAt;
  if (!hasTempo || !Number.isFinite(age) || state.beatAt <= 0 || age < -100 || age > 4000)
    return energy * 0.6;
  const beatLength = 60_000 / state.tempo;
  const phase = (Math.max(0, age) % beatLength) / beatLength;
  return clamp(0.35 * energy + 0.65 * Math.exp(-5 * phase), 0, 1);
}

function sparkle(mode, time, index, audio) {
  switch (mode) {
    case 'steady':
      return 0.86;
    case 'chase':
      return 0.42 + 0.55 * ((1 + Math.cos(index * 0.63 - time * 3.4)) / 2) ** 3;
    case 'aurora':
      return 0.6 + 0.33 * Math.sin(index * 0.37 - time * 1.65);
    case 'music':
      if (audio !== null) return 0.46 + audio * (0.43 + 0.1 * Math.cos(index * 0.54));
      break;
  }
  const shimmer = (1 + Math.sin(time * (1.3 + (index % 5) * 0.15) + index * 2.71)) / 2;
  return 0.56 + 0.39 * shimmer ** 4;
}

/** Local coordinates along the edge and into the hanging loops. */
export function holidayWireKnots(length, depth, seed) {
  const points = [[0, 0]];
  const sections = Math.ceil(length / 55);
  let state = seed + 13;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  let start = 0;
  for (let index = 0; index < sections; index++) {
    const end =
      index === sections - 1 ? length : (length * (index + 1 + (random() - 0.5) * 0.36)) / sections;
    const span = end - start;
    const height = depth * (0.46 + random() * 0.54);
    const lowPoint = 0.32 + random() * 0.29;
    const curl = depth >= 7 && span >= 32 && (index + seed) % 3 === 1;
    const bends = [
      [0.14, 0.43],
      [lowPoint, 1],
      ...(curl
        ? [
            [0.73, 0.64],
            [0.63, 0.26],
            [0.51, 0.53],
            [0.66, 0.81],
          ]
        : []),
      [0.85, 0.52],
    ];
    for (const [at, bend] of bends) points.push([start + span * at, height * bend]);
    points.push([end, 0]);
    start = end;
  }
  return points;
}

const cubic = (a, b, c, d, t) =>
  (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;

function compileStrand(dx, dy, normalX, normalY, depth, drop, offset) {
  const length = Math.hypot(dx, dy);
  const axisX = dx / length,
    axisY = dy / length;
  const points = holidayWireKnots(length, depth, offset).map(([at, bend]) => ({
    x: axisX * at + normalX * bend,
    y: axisY * at + normalY * bend,
  }));
  const path = new Path2D(),
    stems = new Path2D(),
    samples = [{ x: 0, y: 0, distance: 0 }];
  path.moveTo(0, 0);
  let distance = 0;
  for (let index = 0; index < points.length - 1; index++) {
    const a = points[index],
      b = points[index + 1];
    const previous = points[index - 1] ?? a,
      next = points[index + 2] ?? b;
    const c1 = { x: a.x + (b.x - previous.x) / 7, y: a.y + (b.y - previous.y) / 7 };
    const c2 = { x: b.x - (next.x - a.x) / 7, y: b.y - (next.y - a.y) / 7 };
    path.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, b.x, b.y);
    for (let step = 1; step <= 7; step++) {
      const t = step / 7;
      const x = cubic(a.x, c1.x, c2.x, b.x, t),
        y = cubic(a.y, c1.y, c2.y, b.y, t);
      const last = samples.at(-1);
      distance += Math.hypot(x - last.x, y - last.y);
      samples.push({ x, y, distance });
    }
  }
  const bulbs = [],
    count = Math.min(42, Math.max(1, Math.floor(distance / pixelsPerBulb)));
  let index = 1;
  for (let bulb = 0; bulb < count; bulb++) {
    const at = ((bulb + 0.5) / count) * distance;
    while (samples[index].distance < at) index++;
    const a = samples[index - 1],
      b = samples[index];
    const t = (at - a.distance) / (b.distance - a.distance);
    const x = a.x + (b.x - a.x) * t,
      y = a.y + (b.y - a.y) * t;
    const previous = bulbs.at(-1);
    if (previous && Math.hypot(x - previous.x, y - previous.y) < 14) continue;
    const phase = (offset + bulb) * 2.39996;
    const stemLength = drop * (0.76 + 0.24 * Math.cos(phase));
    // Let the socket lean slightly while the bulb hangs towards the floor.
    const rotation = Math.sin(phase) * 0.25;
    const tipX = x - Math.sin(rotation) * stemLength,
      tipY = y + Math.cos(rotation) * stemLength;
    stems.moveTo(x, y);
    stems.quadraticCurveTo(x, y + stemLength * 0.68, tipX, tipY);
    bulbs.push({ x: tipX, y: tipY, rotation, index: offset + bulb });
  }
  path.addPath(stems);
  return { path, bulbs };
}

function strand(cache, startX, startY, endX, endY, normalX, normalY, depth, drop, offset) {
  const dx = endX - startX,
    dy = endY - startY;
  const length = Math.hypot(dx, dy);
  if (length < 24) return null;
  const key = `${offset}:${dx}:${dy}:${depth}:${drop}`;
  let artwork = cache.get(key);
  if (!artwork) {
    artwork = compileStrand(dx, dy, normalX, normalY, depth, drop, offset);
    if (cache.size === 24) cache.delete(cache.keys().next().value);
    cache.set(key, artwork);
  }
  return { x: startX, y: startY, ...artwork };
}

function lightTile(size) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = size * 2;
  const brush = tile.getContext('2d');
  brush.scale(2, 2);
  return { tile, brush };
}

function bulbSprite(color) {
  const { tile, brush } = lightTile(18);
  brush.translate(9, 6);
  brush.fillStyle = '#203b31';
  brush.fillRect(-1.5, -0.75, 3, 3.1);
  brush.fillStyle = color;
  brush.beginPath();
  brush.moveTo(0, 7.3);
  brush.bezierCurveTo(-3.9, 3.6, -1.8, 1.6, 0, 1.7);
  brush.bezierCurveTo(1.8, 1.6, 3.9, 3.6, 0, 7.3);
  brush.fill();
  brush.fillStyle = '#fff9e6';
  brush.beginPath();
  brush.ellipse(-0.55, 3.5, 0.65, 1.2, 0.18, 0, tau);
  brush.fill();
  return tile;
}

function bloomSprite(color) {
  const { tile, brush } = lightTile(32);
  const glow = brush.createRadialGradient(16, 16, 1, 16, 16, 15);
  glow.addColorStop(0, color + 'e8');
  glow.addColorStop(0.3, color + '85');
  glow.addColorStop(0.67, color + '25');
  glow.addColorStop(1, color + '00');
  brush.fillStyle = glow;
  brush.fillRect(0, 0, 32, 32);
  return tile;
}

function glareSprite(color) {
  const { tile, brush } = lightTile(32);
  brush.translate(16, 16);
  for (const [angle, length, width] of [
    [0, 15, 2],
    [Math.PI / 2, 11, 1.5],
  ]) {
    brush.save();
    brush.rotate(angle);
    const light = brush.createLinearGradient(-length, 0, length, 0);
    light.addColorStop(0, color + '00');
    light.addColorStop(0.37, color + 'af');
    light.addColorStop(0.5, '#fffdf8');
    light.addColorStop(0.63, color + 'af');
    light.addColorStop(1, color + '00');
    brush.fillStyle = light;
    brush.beginPath();
    brush.moveTo(-length, 0);
    brush.lineTo(0, -width);
    brush.lineTo(length, 0);
    brush.lineTo(0, width);
    brush.closePath();
    brush.fill();
    brush.restore();
  }
  return tile;
}

const pixel = (n) => Math.round(n * 2) / 2;
function bounds(element) {
  const { left, top, width, height, right, bottom } = element.getBoundingClientRect();
  return width >= 2 && height >= 2
    ? {
        left: pixel(left),
        top: pixel(top),
        width: pixel(width),
        height: pixel(height),
        right: pixel(right),
        bottom: pixel(bottom),
      }
    : null;
}

function garlandStrands(cache, portrait, reply, composer) {
  const left = Math.max(6, portrait.left - 6);
  const right = Math.min(innerWidth - 6, portrait.right + 6);
  const top = Math.max(3, portrait.top - 9);
  const bottom = Math.min(innerHeight - 11, portrait.bottom + 1);
  const wire = (...args) => strand(cache, ...args);
  return [
    wire(left, top, right, top, 0, 1, 8, 6, 0),
    wire(left, top, left, bottom, 1, 0, 7, 5, 23),
    wire(right, top, right, bottom, -1, 0, 7, 5, 45),
    wire(left, bottom, right, bottom, 0, -1, 5, 3, 67),
    reply && wire(reply.left + 12, reply.top - 5, reply.right - 12, reply.top - 5, 0, 1, 5, 4, 9),
    composer &&
      wire(
        composer.left + 12,
        composer.top - 4,
        composer.right - 12,
        composer.top - 4,
        0,
        1,
        7,
        6,
        31,
      ),
  ].filter(Boolean);
}

/** One high-DPI canvas with a bounded backing store. It never takes pointer input. */
export class HolidayDecor {
  constructor({ canvas, button, portrait, reply, composer, music, hasTempo }) {
    Object.assign(this, {
      canvas,
      button,
      portrait,
      reply,
      composer,
      music,
      hasTempo,
    });
    this.portraitStatus = portrait.querySelector('.portrait-status');
    this.context = canvas.getContext('2d', { alpha: true });
    this.options = {};
    this.strands = [];
    this.wireCache = new Map();
    this.particles = [];
    this.visible = false;
    this.nativeVisible = true;
    this.phase = 0;
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.onEnvironmentChange = () => this.update();
    this.motion.addEventListener('change', this.onEnvironmentChange);
    document.addEventListener('visibilitychange', this.onEnvironmentChange);
  }

  configure(options) {
    this.options = options;
    this.update();
  }

  setNativeVisible(visible) {
    if (this.nativeVisible === visible) return;
    this.nativeVisible = visible;
    this.update();
  }

  layout(visible, replyVisible) {
    const wasVisible = this.visible;
    this.visible = visible;
    const { holidayLights, holidaySnow, holidaySnowIntensity } = this.options;
    const hasDecoration = holidayLights || (holidaySnow && holidaySnowIntensity > 0);
    const portrait = visible && hasDecoration ? bounds(this.portrait) : null;
    if (!portrait && !this.signature && this.button.hidden && wasVisible === visible) return;
    this.button.hidden = !this.context || !holidayLights || !portrait || portrait.height < 50;
    if (!portrait) {
      this.clip = null;
      this.strands = [];
      this.signature = null;
      this.update();
      return;
    }
    if (!this.button.hidden) {
      this.button.style.left = `${portrait.right - 39}px`;
      this.button.style.top = `${portrait.top + 13}px`;
    }
    const reply = holidayLights && replyVisible && bounds(this.reply);
    const composer = holidayLights && bounds(this.composer);
    const status = holidayLights && this.portraitStatus && bounds(this.portraitStatus);
    const signature = JSON.stringify([
      innerWidth,
      innerHeight,
      devicePixelRatio,
      portrait,
      holidayLights,
      reply,
      composer,
      status,
    ]);
    if (signature !== this.signature) {
      this.signature = signature;
      this.clip = {
        left: portrait.left + 10,
        top: portrait.top + 11,
        width: Math.max(0, portrait.width - 20),
        height: Math.max(0, portrait.height - 23),
      };
      this.strands = holidayLights ? garlandStrands(this.wireCache, portrait, reply, composer) : [];
      this.lightsClip = null;
      if (status) {
        this.lightsClip = new Path2D();
        this.lightsClip.rect(0, 0, innerWidth, innerHeight);
        this.lightsClip.rect(status.left - 1, status.top - 1, status.width + 2, status.height + 2);
      }
      this.update();
    }
  }

  update() {
    const { holidayLights, holidayLightBrightness, holidaySnow, holidaySnowIntensity } =
      this.options;
    const lights = Boolean(holidayLights && holidayLightBrightness > 0 && this.strands.length);
    const snow = Boolean(
      holidaySnow && holidaySnowIntensity > 0 && this.clip?.width && this.clip.height,
    );
    this.active = Boolean(
      this.context && this.visible && this.nativeVisible && !document.hidden && (lights || snow),
    );
    this.animated =
      !this.motion.matches && (snow || (lights && this.options.holidayLightMode !== 'steady'));
    this.canvas.hidden = !this.active;
    this.canvas.dataset.lights = String(this.active && lights);
    this.canvas.dataset.snow = String(this.active && snow);
    if (!this.active) {
      this.cancel();
      if (
        (!holidayLights || holidayLightBrightness === 0) &&
        (!holidaySnow || holidaySnowIntensity === 0) &&
        this.canvas.width !== 1
      ) {
        this.canvas.width = this.canvas.height = 1;
        this.particles.length = 0;
      }
      return;
    }
    // At most about 4.6 MiB of RGBA pixels even on a large scaled window.
    const scale = Math.min(
      devicePixelRatio,
      1.5,
      Math.sqrt(1_200_000 / (innerWidth * innerHeight)),
    );
    const width = Math.max(1, Math.round(innerWidth * scale));
    const height = Math.max(1, Math.round(innerHeight * scale));
    const resize = this.canvas.width !== width || this.canvas.height !== height;
    if (resize) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.context.setTransform(width / innerWidth, 0, 0, height / innerHeight, 0, 0);
    }
    if (resize || !this.animated || this.paintedAt === undefined) this.paint(performance.now());
    if (!this.animated) this.cancel();
    else this.schedule();
  }

  schedule() {
    if (!this.active || !this.animated || this.timer !== undefined || this.frame !== undefined)
      return;
    const delay = Math.max(0, frameInterval - (performance.now() - this.paintedAt));
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.frame = requestAnimationFrame((now) => {
        this.frame = undefined;
        if (!this.active || !this.animated) return;
        this.paint(now);
        this.schedule();
      });
    }, delay);
  }

  cancel() {
    clearTimeout(this.timer);
    cancelAnimationFrame(this.frame);
    this.timer = this.frame = this.paintedAt = undefined;
  }

  paint(now) {
    const elapsed =
      this.paintedAt === undefined || this.motion.matches
        ? 0
        : clamp((now - this.paintedAt) / 1000, 0, 0.1);
    this.paintedAt = now;
    const brush = this.context;
    brush.clearRect(0, 0, innerWidth, innerHeight);
    if (this.options.holidaySnow && this.options.holidaySnowIntensity > 0 && this.clip)
      this.paintSnow(brush, elapsed);
    if (this.options.holidayLights && this.options.holidayLightBrightness > 0)
      this.paintLights(brush, elapsed);
  }

  paintSnow(brush, elapsed) {
    const { left, top, width, height } = this.clip;
    const count = holidaySnowCount(width, height, this.options.holidaySnowIntensity);
    const { particles } = this;
    if (particles.length > count) particles.length = count;
    while (particles.length < count) {
      const depth = Math.random();
      particles.push({
        x: Math.random(),
        y: Math.random(),
        depth,
        phase: Math.random() * tau,
        radius: 0.55 + depth * 1.35,
      });
    }
    brush.save();
    brush.beginPath();
    brush.rect(left, top, width, height);
    brush.clip();
    brush.fillStyle = '#e4faff';
    const step = (this.options.holidaySnowSpeed / 100) * elapsed;
    const size = (this.options.holidaySnowSize ?? 100) / 100;
    for (const flake of particles) {
      flake.phase += step * (0.7 + flake.depth);
      flake.y += ((14 + flake.depth * 43) * step) / height;
      if (flake.y > 1.02) {
        flake.y = -0.02;
        flake.x = Math.random();
      }
      const x = left + flake.x * width + Math.sin(flake.phase) * (4 + 8 * flake.depth);
      const y = top + flake.y * height;
      const radius = flake.radius * size;
      brush.globalAlpha = 0.23 + flake.depth * 0.57;
      brush.beginPath();
      brush.arc(x, y, radius, 0, tau);
      brush.fill();
      if (flake.depth > 0.91) {
        brush.globalAlpha *= 0.39;
        brush.fillRect(x - radius - 0.9, y - 0.4, radius * 2 + 1.8, 0.8);
        brush.fillRect(x - 0.4, y - radius - 0.9, 0.8, radius * 2 + 1.8);
      }
    }
    brush.restore();
  }

  paintLights(brush, elapsed) {
    const {
      holidayLightMode,
      holidayLightSpeed,
      holidayLightBrightness,
      holidayLightBloom = HOLIDAY_LIGHT_EFFECT_DEFAULTS.holidayLightBloom,
      holidayLightGlare = HOLIDAY_LIGHT_EFFECT_DEFAULTS.holidayLightGlare,
    } = this.options;
    this.bulbs ??= colors.map((color) => ({
      body: bulbSprite(color),
      bloom: bloomSprite(color),
      glare: glareSprite(color),
    }));
    this.phase += elapsed * (holidayLightSpeed / 100);
    const brightness = holidayLightBrightness / 100;
    const bloom = holidayLightBloom / 100;
    const glare = holidayLightGlare / 100;
    const mode = this.motion.matches ? 'steady' : holidayLightMode;
    const music = mode === 'music' ? this.music() : null;
    const audio = music ? holidayMusicPulse(music, Date.now(), this.hasTempo(music)) : null;
    brush.save();
    if (this.lightsClip) brush.clip(this.lightsClip, 'evenodd');
    for (const { path, bulbs, x: left, y: top } of this.strands) {
      brush.save();
      brush.translate(left, top);
      brush.globalAlpha = brightness * 0.92;
      brush.lineWidth = 2.1;
      brush.strokeStyle = '#172f29';
      brush.stroke(path);
      brush.lineWidth = 0.8;
      brush.strokeStyle = '#76a780';
      brush.stroke(path);
      for (const { x, y, rotation, index } of bulbs) {
        const palette =
          mode === 'aurora'
            ? 2 + ((index + Math.floor(this.phase * 0.48)) % 3)
            : index % this.bulbs.length;
        const sprite = this.bulbs[palette];
        const strength = brightness * sparkle(mode, this.phase, index, audio);
        brush.save();
        brush.translate(x, y);
        if (bloom > 0) {
          brush.globalAlpha = strength * bloom;
          brush.drawImage(sprite.bloom, -16, -12.4, 32, 32);
        }
        brush.save();
        brush.globalAlpha = strength;
        if (rotation) brush.rotate(rotation);
        brush.drawImage(sprite.body, -9, -6, 18, 18);
        brush.restore();
        if (glare > 0) {
          brush.globalAlpha = Math.min(1, 1.4 * strength ** 2 * glare);
          brush.drawImage(sprite.glare, -16, -12.4, 32, 32);
        }
        brush.restore();
      }
      brush.restore();
    }
    brush.restore();
  }

  dispose() {
    this.cancel();
    this.motion.removeEventListener('change', this.onEnvironmentChange);
    document.removeEventListener('visibilitychange', this.onEnvironmentChange);
  }
}

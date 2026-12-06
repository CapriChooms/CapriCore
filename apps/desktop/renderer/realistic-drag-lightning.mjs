// SPDX-License-Identifier: GPL-3.0-only

// The maximum sideways reach includes the widest halo and a full fork.
export const REALISTIC_TETHER_PADDING = 220;
export const REALISTIC_FLIGHT_SPARK_CAP = 24;
export const REALISTIC_BRAID_CAP = 4;
const filamentCap = 14;
export const REALISTIC_BRANCH_CAP = filamentCap + 5;

const clampPercent = (value) => Math.max(0, Math.min(1, value / 100));
const coordinates = ({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`;
const path = (points) => `M${points.map(coordinates).join('L')}`;
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

function noise(seed, index) {
  const mixed = Math.imul(seed ^ Math.imul(index, 0x9e3779b1), 0x85ebca6b);
  return ((mixed ^ (mixed >>> 13)) >>> 0) / 0x100000000;
}

function randomSource(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function strandLife(seed, now, interval, lifetimeScale, continuous = false) {
  if (now === null) return { seed, age: 0.34, strength: 0.48 };
  const clock = now + noise(seed, 17) * interval;
  const birthOffset = (slot) => interval * 0.68 * noise(seed ^ Math.imul(slot, 0x6eed0e9d), 2);
  let slot = Math.floor(clock / interval);
  if (clock < slot * interval + birthOffset(slot)) slot--;
  const born = slot * interval + birthOffset(slot);
  const next = (slot + 1) * interval + birthOffset(slot + 1);
  const discharge = seed ^ Math.imul(slot, 0x2c1b3c6d);
  const fraction = continuous ? 1 : mix(0.52, 0.91, noise(discharge, 5));
  const lifetime = (next - born) * Math.min(1, fraction * lifetimeScale);
  const age = Math.max(0, (clock - born) / lifetime);
  // A new channel starts at full energy and gives way to another at a seeded interval.
  return age < 1 || continuous
    ? { seed: discharge, age, strength: Math.max(0, 1 - age) ** 1.4 }
    : null;
}

function addBirthGlint(glints, points, life) {
  if (life.age >= 0.26 || noise(life.seed, 14) < 0.36) return;
  const at = points[Math.round((points.length - 1) * mix(0.16, 0.84, noise(life.seed, 23)))];
  glints.push({ ...at, strength: (1 - life.age / 0.26) ** 1.15 });
}

function channelShape(seed, now, period) {
  if (now === null) return (index) => noise(seed, index) * 2 - 1;
  const step = Math.floor(now / period);
  const blend = smooth(now / period - step);
  const from = seed ^ Math.imul(step, 0x517cc1b7);
  const to = seed ^ Math.imul(step + 1, 0x517cc1b7);
  return (index) => {
    const base = noise(seed, index);
    const jitter = mix(noise(from, index), noise(to, index), blend);
    return mix(base, jitter, 0.79) * 2 - 1;
  };
}

function subdivide(from, to, depth, roughness, shape, bend = 0) {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const nx = (from.y - to.y) / length;
  const ny = (to.x - from.x) / length;
  const segments = 2 ** depth;
  const points = new Array(segments + 1);
  points[0] = from;
  points[segments] = to;
  let spread = roughness;
  // Both endpoints stay fixed while new channel shapes replace the interior.
  for (let stride = segments; stride > 1; stride /= 2) {
    for (let index = 0; index < segments; index += stride) {
      const a = points[index];
      const b = points[index + stride];
      const middle = index + stride / 2;
      const offset = shape(middle) * spread + (stride === segments ? bend : 0);
      points[middle] = {
        x: (a.x + b.x) / 2 + nx * offset,
        y: (a.y + b.y) / 2 + ny * offset,
      };
    }
    spread *= 0.6;
  }
  return points;
}

function braidedChannels(
  { from, to, seed = 0 },
  length,
  steps,
  density,
  roughness,
  time,
  glints,
  { branchScale, rate, lifetime },
) {
  const stride = steps > 64 ? 2 : 1;
  const baseCount = Math.min(3, Math.round(1 + density * 1.6 + length / 350));
  const count = Math.min(REALISTIC_BRAID_CAP, Math.round(baseCount * branchScale));
  const width = Math.min(length * 0.076, 24) * mix(0.44, 1, roughness);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const nx = -dy / length;
  const ny = dx / length;
  const braids = Array(count).fill(null);
  for (let index = 0; index < count; index++) {
    const strand = seed ^ Math.imul(index + 1, 0x7feb352d);
    const life = strandLife(strand, time, (465 + index * 47) / rate, lifetime);
    if (!life) continue;
    const shape = channelShape(life.seed, time, 76 + index * 13);
    const drift = time === null ? 0 : channelShape(strand ^ 0x1654d7a3, time, 320 + index * 137)(1);
    const phase = (noise(life.seed, 1) + index / count) * Math.PI * 2 + drift * 1.5;
    const cycles = mix(2.4, 5.2, noise(life.seed, 2));
    const radius = width * mix(0.68, 1.06, noise(life.seed, 3));
    const points = [from];
    for (let step = stride; step < steps; step += stride) {
      const progress = step / steps;
      const wave = Math.sin(progress * Math.PI * cycles + phase);
      const across = (wave * 0.58 + shape(step) * 0.56) * radius * Math.sin(progress * Math.PI);
      points.push({
        x: from.x + dx * progress + nx * across,
        y: from.y + dy * progress + ny * across,
      });
    }
    points.push(to);
    braids[index] = { path: path(points), strength: life.strength };
    if (time !== null && glints) addBirthGlint(glints, points, life);
  }
  return braids;
}

function sparksAlong(spine, length, nx, ny, seed, density, roughness, now, amount, travel) {
  const count = Math.min(
    28,
    Math.ceil(Math.min(20, Math.ceil((3 + length / 55) * density)) * amount),
  );
  let sparks = '';
  let embers = '';
  for (let index = 0; index < count; index++) {
    const emitter = seed ^ Math.imul(index + 1, 0x165667b1);
    const period = 160 + noise(emitter, 1) * 210;
    const clock = now / period + noise(emitter, 2);
    const birth = Math.floor(clock);
    const age = (clock - birth) / 0.57;
    if (age >= 1) continue;
    const random = randomSource(emitter ^ Math.imul(birth, 0x27d4eb2d));
    const at = spine[Math.round((0.05 + random() * 0.9) * (spine.length - 1))];
    const side = random() < 0.5 ? -1 : 1;
    const jump = side * mix(7, 37, random()) * mix(0.55, 1.1, roughness);
    const drift = (random() - 0.5) * 16;
    const tail = Math.max(0, age - mix(0.09, 0.26, random()) * (1 - age));
    const point = (t) => ({
      x: at.x + (nx * jump + ny * drift) * t * travel,
      y: at.y + ((ny * jump - nx * drift) * t + 7 * t * t) * travel,
    });
    const streak = `M${coordinates(point(tail))}L${coordinates(point(age))}`;
    if (age < 0.56) sparks += streak;
    else embers += streak;
  }
  return { sparks, embers };
}

function flyingSparks({ from, to, seed }, length, nx, ny, density, roughness, now, flight) {
  const count = Math.min(
    REALISTIC_FLIGHT_SPARK_CAP,
    Math.round(2 * Math.round(3 + (length / 110) * (0.32 + density * 0.9)) * flight.amount),
  );
  const launchMs = 38;
  const arrivalMs = 44;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const sparks = [];

  for (let index = 0; index < count; index++) {
    const emitter = seed ^ Math.imul(index + 1, 0x7f4a7c15);
    const cadence = Math.min(630, 405 + length * 0.12) * mix(0.94, 1.12, noise(emitter, 1));
    const period = (cadence * 1.4) / flight.speed + (launchMs + arrivalMs) * (1 - 1 / flight.speed);
    // Distribute emitters along the clock instead of drawing a separate timer for each spark.
    const clock = now + period * ((index + 0.5 * noise(emitter, 2)) / count);
    const birthOffset = (slot) => period * 0.12 * noise(emitter ^ Math.imul(slot, 0x1654d7a3), 3);
    let cycle = Math.floor(clock / period);
    if (clock < cycle * period + birthOffset(cycle)) cycle--;
    const travelledMs = clock - cycle * period - birthOffset(cycle) - launchMs;
    const particleSeed = emitter ^ Math.imul(cycle, 0x6eed0e9d);
    const random = randomSource(particleSeed);
    const duration = (cadence * mix(0.615, 0.915, random())) / flight.speed;
    if (travelledMs >= duration + arrivalMs) continue;

    const phase = random() * Math.PI * 2;
    const bends = mix(1.05, 2.45, random()) * Math.PI * 2;
    const amplitude =
      Math.min(86, length * 0.27) * mix(0.39, 1.15, roughness) * mix(0.54, 1.03, random());
    const point = (t) => {
      if (t <= 0) return from;
      if (t >= 1) return to;
      const weave = Math.sin(phase + bends * t) * 0.72;
      const jitter = Math.sin(phase * 1.67 + bends * 2.37 * t) * 0.28;
      const across = (weave + jitter) * Math.sin(Math.PI * t) * amplitude;
      return { x: from.x + dx * t + nx * across, y: from.y + dy * t + ny * across };
    };
    // Keep an exposure at each endpoint even when intermediate frames are skipped.
    const progress = Math.max(0, Math.min(1, travelledMs / duration));
    const arrival = Math.max(0, (travelledMs - duration) / arrivalMs);
    // Like frame embers, each shard cools and shrinks as it travels.
    sparks.push({
      ...point(progress),
      span: mix(5.9, 9.6, random()) * (1 - 0.46 * progress) * flight.size,
      opacity: (1 - 0.58 * progress) ** 1.35 * (1 - arrival) ** 0.55,
      rotation: random() * 360 + (random() - 0.5) * 112 * progress,
      seed: particleSeed,
    });
  }

  return sparks;
}

export function realisticDragLightningGeometry(
  { from, to, intensity, chaos = 55, seed = 0, effects = {} },
  now,
  quiet,
) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (!Number.isFinite(length) || length < 1 || !Number.isFinite(intensity) || intensity <= 0)
    return null;

  const time = quiet ? null : now;
  const depth = Math.max(2, Math.min(7, Math.round(Math.log2(length / 6))));
  const roughness = clampPercent(chaos);
  const spread = Math.min(25, length * 0.062) * (0.25 + roughness * 0.75);
  const {
    avatarDragTetherBranches = 100,
    avatarDragTetherDischargeRate = 100,
    avatarDragTetherLifetime = 100,
    avatarDragTetherGlints = 100,
    avatarDragTetherSparkAmount = 100,
    avatarDragTetherSparkTravel = 100,
    avatarDragTetherFlyingAmount = 100,
    avatarDragTetherFlyingSpeed = 100,
    avatarDragTetherFlyingSize = 100,
  } = effects;
  const timing = {
    branchScale: avatarDragTetherBranches / 100,
    rate: avatarDragTetherDischargeRate / 100,
    lifetime: avatarDragTetherLifetime / 100,
  };
  const core = strandLife(seed, time, 392 / timing.rate, timing.lifetime, true);
  const spine = subdivide(from, to, depth, spread, channelShape(core.seed, time, 84));
  const segments = spine.length - 1;
  const density = clampPercent(intensity);
  const glints = [];
  if (!quiet && avatarDragTetherGlints) addBirthGlint(glints, spine, core);
  const braids = braidedChannels(
    { from, to, seed },
    length,
    segments,
    density,
    roughness,
    time,
    avatarDragTetherGlints ? glints : null,
    timing,
  );
  const branches = Array(REALISTIC_BRANCH_CAP).fill(null);
  const bolt = path(spine);
  const baseCount = Math.min(11, Math.ceil((1 + length / 110) * density * 2.6));
  const count = Math.min(filamentCap, Math.round(baseCount * timing.branchScale));
  const nx = (from.y - to.y) / length;
  const ny = (to.x - from.x) / length;
  let filaments = '';
  let forks = '';
  let tips = '';
  let tendrils = '';

  for (let index = 0; index < count; index++) {
    const filament = seed ^ Math.imul(index + 1, 0x4f1bbcdc);
    const life = strandLife(
      filament,
      time,
      (248 + noise(filament, 1) * 153) / timing.rate,
      timing.lifetime,
    );
    if (!life) continue;
    const { seed: branchSeed, age, strength } = life;
    const random = randomSource(branchSeed);
    const fraction = 0.04 + random() * 0.84;
    const start = Math.floor(fraction * segments);
    const reach = 0.065 + random() * 0.26;
    const end = Math.min(segments, start + Math.max(1, Math.round(reach * segments)));
    const side = random() < 0.5 ? -1 : 1;
    const wander = Math.min(37, length * (0.027 + random() * 0.067)) * (0.4 + roughness * 0.6);
    const offset = side * wander;
    const joins = index % 3 !== 2;
    const target = spine[end];
    const tip = joins ? target : { x: target.x + nx * offset, y: target.y + ny * offset };
    const branch = subdivide(
      spine[start],
      tip,
      Math.max(2, depth - 2),
      wander * 0.42,
      channelShape(branchSeed, time, 62),
      joins ? offset : 0,
    );
    const visible = Math.min(branch.length, Math.ceil(1 + ((branch.length - 1) * age) / 0.22));
    const body = path(branch.slice(0, visible));
    branches[index] = { path: body, strength };
    const taper = joins ? visible : Math.min(visible, Math.ceil(branch.length * 0.62));
    if (joins) filaments += body;
    else {
      forks += path(branch.slice(0, taper));
      if (visible > taper) tips += path(branch.slice(taper - 1, visible));
    }
    const tendrilBirth = mix(0.09, 0.34, noise(branchSeed, 9));
    const tendrilAge = (age - tendrilBirth) / mix(0.23, 0.58, noise(branchSeed, 10));
    if (index % 3 === 1 && tendrilAge >= 0 && tendrilAge < 1) {
      const origin = branch[Math.min(visible - 1, Math.round(branch.length * 0.44))];
      const reach = side * wander * mix(0.48, 0.88, random());
      const end = {
        x: origin.x + nx * reach + ny * reach * 0.73,
        y: origin.y + ny * reach - nx * reach * 0.73,
      };
      const tipPath = path(
        subdivide(origin, end, 3, wander * 0.31, channelShape(branchSeed ^ 0x6bb18f43, time, 71)),
      );
      tendrils += tipPath;
      branches[filamentCap + Math.floor(index / 3)] = {
        path: tipPath,
        strength: (1 - tendrilAge) ** 1.4,
      };
    }
  }

  const particles =
    quiet || !avatarDragTetherSparkTravel
      ? { sparks: '', embers: '' }
      : sparksAlong(
          spine,
          length,
          nx,
          ny,
          seed,
          density,
          roughness,
          now,
          avatarDragTetherSparkAmount / 100,
          avatarDragTetherSparkTravel / 100,
        );
  return {
    bolt,
    braid: braids.map((braid) => braid?.path ?? '').join(''),
    filaments,
    forks,
    tips,
    tendrils,
    ...particles,
    flightSparks: quiet
      ? []
      : flyingSparks({ from, to, seed }, length, nx, ny, density, roughness, now, {
          amount: avatarDragTetherFlyingAmount / 100,
          speed: avatarDragTetherFlyingSpeed / 100,
          size: avatarDragTetherFlyingSize / 100,
        }),
    glow: { core: { path: bolt, strength: core.strength }, braids, branches },
    glints: glints.sort((a, b) => b.strength - a.strength).slice(0, 2),
  };
}

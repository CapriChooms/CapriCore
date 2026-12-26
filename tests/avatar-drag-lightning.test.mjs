// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { validateCompanionSettings } from '../apps/desktop/companion-settings.mjs';
import { AvatarDetach } from '../apps/desktop/main/avatar-detach.mjs';
import { dragLightningGeometry } from '../apps/desktop/renderer/avatar-drag-tether.mjs';
import {
  REALISTIC_FLIGHT_SPARK_CAP,
  REALISTIC_TETHER_PADDING,
  realisticDragLightningGeometry,
} from '../apps/desktop/renderer/realistic-drag-lightning.mjs';
import { DRAG_LIGHTNING_COLOR } from '../apps/desktop/renderer/teleport-effects.mjs';

const command = {
  from: { x: 25, y: 70 },
  to: { x: 630, y: 260 },
  intensity: 70,
  chaos: 80,
  seed: 123,
};

test('intensity changes the density of red trail effects while the main bolt stays locked to both endpoints', () => {
  const quiet = dragLightningGeometry({ ...command, intensity: 10 }, 5512, false);
  const dense = dragLightningGeometry(command, 5512, false);
  assert.equal(quiet.bolt, dense.bolt);
  assert.match(dense.bolt, /^M25\.0,70\.0L/);
  assert.match(dense.bolt, /L630\.0,260\.0$/);
  assert.ok(quiet.sparkCount < dense.sparkCount && quiet.branchCount < dense.branchCount);
  assert.notEqual(dense.sparks, dragLightningGeometry(command, 5573, false).sparks);
  assert.notEqual(dense.bolt, dragLightningGeometry({ ...command, chaos: 5 }, 5512, false).bolt);
  assert.equal(dragLightningGeometry({ ...command, intensity: 0 }, 5512, false), null);
});

test('adjacent monitors share the same seeded geometry and reduced motion stays still', () => {
  const shift = ({ x, y }) => ({ x: x - 800, y: y + 300 });
  const original = dragLightningGeometry(command, 5512, false);
  const translated = dragLightningGeometry(
    { ...command, from: shift(command.from), to: shift(command.to) },
    5512,
    false,
  );
  for (const key of ['bolt', 'branches', 'sparks', 'embers', 'faintEmbers']) {
    const shifted = original[key].replace(
      /([-\d.]+),([-\d.]+)/g,
      (_point, x, y) => `${(Number(x) - 800).toFixed(1)},${(Number(y) + 300).toFixed(1)}`,
    );
    assert.equal(translated[key], shifted);
  }
  const reduced = dragLightningGeometry(command, 5512, true);
  assert.deepEqual(reduced, dragLightningGeometry(command, 5900, true));
  assert.ok(reduced.sparkCount < original.sparkCount);
});

test('realistic lightning changes its live channel, branches, sparks and local glow at rest', () => {
  const samples = Array.from({ length: 60 }, (_, index) =>
    realisticDragLightningGeometry(command, 5512 + 33 * index, false),
  );
  for (const { bolt } of samples) assert.match(bolt, /^M25\.0,70\.0L.*L630\.0,260\.0$/);
  assert.ok(new Set(samples.map(({ bolt }) => bolt)).size >= 55);
  for (const { braid } of samples) {
    for (const strand of braid.split('M').slice(1))
      assert.match(strand, /^25\.0,70\.0L.*L630\.0,260\.0$/);
  }
  assert.ok(new Set(samples.map(({ braid }) => braid)).size >= 55);
  assert.ok(samples.some(({ tendrils }) => tendrils));
  const branches = samples.map(
    ({ filaments, forks, tips, tendrils }) =>
      (filaments + forks + tips + tendrils).split('M').length - 1,
  );
  assert.ok(new Set(branches).size > 2);
  assert.ok(new Set(samples.map(({ sparks, embers }) => `${sparks}/${embers}`)).size >= 40);
  assert.ok(samples.some(({ sparks }) => sparks) && samples.some(({ embers }) => embers));
  const intensities = samples.map(({ glow }) => glow.core.strength);
  assert.ok(Math.max(...intensities) - Math.min(...intensities) > 0.18);

  const quiet = realisticDragLightningGeometry(command, 5512, true);
  assert.deepEqual(quiet, realisticDragLightningGeometry(command, 7000, true));
  assert.equal(quiet.sparks + quiet.embers, '');
  assert.deepEqual(quiet.flightSparks, []);
  assert.deepEqual(quiet.glints, []);
  assert.equal(realisticDragLightningGeometry({ ...command, intensity: 0 }, 5512, false), null);
});

test('small flying shards cool down along distinct paths from one anchor to the other', () => {
  const horizontal = { ...command, from: { x: 20, y: 120 }, to: { x: 860, y: 120 } };
  for (const [from, to] of [
    [horizontal.from, horizontal.to],
    [horizontal.to, horizontal.from],
  ]) {
    const direction = Math.sign(to.x - from.x);
    const launches = new Map();
    const arrivals = new Map();
    const tracks = new Map();
    let above = false;
    let below = false;
    let peak = 0;
    for (let frame = 0; frame < 60; frame++) {
      const now = 8000 + frame * 33.333;
      const { flightSparks } = realisticDragLightningGeometry(
        { ...horizontal, from, to },
        now,
        false,
      );
      assert.ok(flightSparks.length <= REALISTIC_FLIGHT_SPARK_CAP);
      peak = Math.max(peak, flightSparks.length);
      for (const spark of flightSparks) {
        const { x, y, seed, span, opacity } = spark;
        assert.ok(span >= 3.18 && span <= 9.6);
        assert.ok(opacity > 0 && opacity <= 1);
        assert.ok(Math.min(from.x, to.x) <= x && x <= Math.max(from.x, to.x));
        above ||= y > from.y + 24;
        below ||= y < from.y - 24;
        const previous = tracks.get(seed);
        if (previous) {
          assert.ok(direction * (x - previous.x) >= 0);
          assert.ok(span <= previous.span && opacity <= previous.opacity);
        }
        tracks.set(seed, spark);
        if (x === from.x && y === from.y && !launches.has(seed)) launches.set(seed, now);
        if (x === to.x && y === to.y && !arrivals.has(seed)) arrivals.set(seed, now);
      }
    }
    const completed = [...arrivals].filter(([seed]) => launches.has(seed));
    assert.ok(completed.length >= 8, 'The launch and arrival should both survive 30 Hz sampling');
    assert.ok(completed.every(([seed, arrived]) => arrived - launches.get(seed) > 250));
    assert.ok(peak >= 12, 'A long drag should show the denser stream of sparks');
    assert.ok(above && below, 'The sparks should chart different routes around the lightning');
  }
});

test('realistic channels move independently between their shared endpoints', () => {
  const horizontal = { ...command, from: { x: 0, y: 100 }, to: { x: 620, y: 100 } };
  const ordinate = (points) => [...points.matchAll(/,(-?[\d.]+)/gu)].map(([, y]) => Number(y));
  const vectors = [];
  let previous;
  for (let frame = 0; frame < 110; frame++) {
    const { glow } = realisticDragLightningGeometry(horizontal, 7300 + frame * 22, false);
    const current = [glow.core, ...glow.braids].map(
      (line) => line && { y: ordinate(line.path), strength: line.strength },
    );
    if (previous && current[0].strength <= previous[0].strength) {
      for (const [index, strand] of current.slice(1).entries()) {
        const old = previous[index + 1];
        if (!strand || !old || strand.strength > old.strength) continue;
        const stride = (current[0].y.length - 1) / (strand.y.length - 1);
        for (let at = 1; at < strand.y.length - 1; at++) {
          const core = current[0].y[at * stride] - previous[0].y[at * stride];
          vectors.push([core, strand.y[at] - old.y[at]]);
        }
      }
    }
    previous = current;
  }
  assert.ok(vectors.length > 1000);
  const xx = vectors.reduce((sum, [x]) => sum + x * x, 0);
  const yy = vectors.reduce((sum, [, y]) => sum + y * y, 0);
  const xy = vectors.reduce((sum, [x, y]) => sum + x * y, 0);
  assert.ok(
    Math.abs(xy / Math.sqrt(xx * yy)) < 0.35,
    'The braided paths follow the central channel',
  );
});

test('realistic strands vary their lifetimes and gaps while their own glow only decays', () => {
  const lifetimes = [];
  const gaps = [];
  let born;
  let ended;
  let independent = false;
  let glintFrames = 0;
  let previous;
  for (let now = 4000; now <= 8900; now += 9) {
    const { glow, glints } = realisticDragLightningGeometry(command, now, false);
    const strand = glow.braids[0];
    if (strand && born === undefined) {
      if (ended !== undefined) {
        gaps.push(now - ended);
        assert.ok(strand.strength > 0.84, 'A newborn strand should glow near full strength');
      }
      born = now;
    } else if (strand && previous?.braids[0]) {
      assert.ok(strand.strength < previous.braids[0].strength, 'A live strand should only cool');
      if (glow.core.strength > previous.core.strength) independent = true;
    } else if (!strand && born !== undefined) {
      lifetimes.push(now - born);
      ended = now;
      born = undefined;
    }
    if (glints.length) glintFrames++;
    assert.ok(glints.length <= 2);
    for (const { strength, x, y } of glints) {
      assert.ok(
        Math.max(glow.core.strength, ...glow.braids.map((braid) => braid?.strength ?? 0)) > 0.65,
      );
      assert.ok(strength > 0 && strength <= 1);
      assert.ok(Number.isFinite(x) && Number.isFinite(y));
    }
    previous = glow;
  }
  assert.ok(independent);
  assert.ok(glintFrames > 10);
  assert.ok(new Set(lifetimes).size >= 5);
  assert.ok(new Set(gaps).size >= 5);
});

test('drag settings independently control branch, flash and particle density', () => {
  const sample = (effects) =>
    Array.from({ length: 60 }, (_, frame) =>
      realisticDragLightningGeometry({ ...command, effects }, 5000 + frame * 22, false),
    );
  const normal = sample({});
  const noBranches = sample({ avatarDragTetherBranches: 0 });
  const noParticles = sample({ avatarDragTetherSparkAmount: 0, avatarDragTetherFlyingAmount: 0 });
  const noGlints = sample({ avatarDragTetherGlints: 0 });
  assert.ok(normal.some(({ braid, filaments }) => braid && filaments));
  assert.ok(normal.some(({ sparks, flightSparks }) => sparks && flightSparks.length));
  assert.ok(normal.some(({ glints }) => glints.length));
  for (const [index, frame] of normal.entries()) {
    assert.equal(noBranches[index].braid + noBranches[index].filaments, '');
    assert.equal(noParticles[index].sparks + noParticles[index].embers, '');
    assert.deepEqual(noParticles[index].flightSparks, []);
    assert.deepEqual(noGlints[index].glints, []);
    assert.equal(noBranches[index].bolt, frame.bolt);
    assert.equal(noParticles[index].bolt, frame.bolt);
    assert.equal(noGlints[index].bolt, frame.bolt);
    assert.deepEqual(noGlints[index].glow, frame.glow);
  }
});

test('strand lifetime extends glow while spark size and speed change their own flight', () => {
  const sample = (effects, now) =>
    realisticDragLightningGeometry({ ...command, effects }, now, false);
  const normal = sample({}, 5512);
  const larger = sample({ avatarDragTetherFlyingSize: 200 }, 5512);
  assert.ok(normal.flightSparks.length);
  assert.deepEqual(
    larger.flightSparks,
    normal.flightSparks.map((spark) => ({ ...spark, span: spark.span * 2 })),
  );
  assert.notDeepEqual(
    sample({ avatarDragTetherFlyingSpeed: 175 }, 5512).flightSparks,
    normal.flightSparks,
  );

  let lingering = 0;
  for (let now = 4000; now <= 6500; now += 11) {
    const short = sample({ avatarDragTetherLifetime: 50 }, now);
    const long = sample({ avatarDragTetherLifetime: 200 }, now);
    assert.equal(short.bolt, long.bolt);
    assert.ok(short.glow.core.strength <= long.glow.core.strength);
    lingering += long.glow.braids.filter(Boolean).length - short.glow.braids.filter(Boolean).length;
  }
  assert.ok(lingering > 100);
});

test('realistic tether stays aligned across monitors and bounds work on a long drag', () => {
  const coords = (value) =>
    [...value.matchAll(/([-\d.]+),([-\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
  const shift = ({ x, y }) => ({ x: x - 1920, y: y + 540 });
  const wide = {
    ...command,
    from: { x: 70, y: 120 },
    to: { x: 7680, y: 120 },
    intensity: 100,
    chaos: 100,
  };
  const original = realisticDragLightningGeometry(wide, 5512, false);
  const translated = realisticDragLightningGeometry(
    { ...wide, from: shift(wide.from), to: shift(wide.to) },
    5512,
    false,
  );
  let vertices = 0;
  const strengths = (glow) =>
    [glow.core, ...glow.braids, ...glow.branches].map((line) => line?.strength);
  assert.deepEqual(strengths(original.glow), strengths(translated.glow));
  assert.equal(original.glints.length, translated.glints.length);
  for (const [index, glint] of original.glints.entries()) {
    const moved = translated.glints[index];
    assert.equal(moved.strength, glint.strength);
    assert.ok(Math.abs(moved.x - glint.x + 1920) < 0.01);
    assert.ok(Math.abs(moved.y - glint.y - 540) < 0.01);
  }
  assert.equal(original.flightSparks.length, translated.flightSparks.length);
  for (const [index, { x, y, ...appearance }] of original.flightSparks.entries()) {
    const {
      x: translatedX,
      y: translatedY,
      ...translatedAppearance
    } = translated.flightSparks[index];
    assert.deepEqual(translatedAppearance, appearance);
    assert.ok(Math.abs(translatedX - x + 1920) < 0.01);
    assert.ok(Math.abs(translatedY - y - 540) < 0.01);
  }
  for (const key of [
    'bolt',
    'braid',
    'filaments',
    'forks',
    'tips',
    'tendrils',
    'sparks',
    'embers',
  ]) {
    const points = coords(original[key]);
    const moved = coords(translated[key]);
    vertices += points.length;
    assert.equal(points.length, moved.length);
    for (const [index, [x, y]] of points.entries()) {
      // Separate SVG viewports can round a midpoint in opposite directions by one tenth of a pixel.
      assert.ok(Math.abs(moved[index][0] - x + 1920) < 0.11);
      assert.ok(Math.abs(moved[index][1] - y - 540) < 0.11);
      assert.ok(Math.abs(y - wide.from.y) < REALISTIC_TETHER_PADDING - 16);
    }
  }
  assert.ok(vertices <= 800);
});

test('Chess shards fly to both sides of the tether with independent amount and travel controls', () => {
  const horizontal = { ...command, from: { x: 10, y: 100 }, to: { x: 610, y: 100 }, chaos: 0 };
  const sample = (amount, travel) =>
    dragLightningGeometry(
      { ...horizontal, effects: { teleportSparkAmount: amount, teleportSparkTravel: travel } },
      5512,
      false,
    );
  const noSparks = sample(0, 100);
  const fixedSparks = sample(100, 0);
  const spreadSparks = sample(100, 100);
  assert.equal(noSparks.bolt, spreadSparks.bolt);
  assert.equal(noSparks.sparkCount, 0);
  assert.equal(noSparks.embers + noSparks.faintEmbers + noSparks.sparks, '');
  assert.equal(fixedSparks.sparkCount, spreadSparks.sparkCount);
  assert.ok(spreadSparks.sparkCount <= 72);
  assert.match(spreadSparks.sparks, /Z/);
  const coordinates = ({ embers, faintEmbers }) =>
    [...(embers + faintEmbers).matchAll(/([-\d.]+),([-\d.]+)/g)].map((match) => Number(match[2]));
  assert.ok(Math.min(...coordinates(spreadSparks)) < Math.min(...coordinates(fixedSparks)) - 10);
  assert.ok(Math.max(...coordinates(spreadSparks)) > Math.max(...coordinates(fixedSparks)) + 10);
});

test('the attached tether forwards the saved lightning style to the desktop overlay', () => {
  const settings = validateCompanionSettings({
    avatarDragTether: true,
    avatarDragTetherStyle: 'realistic',
    avatarDragTetherIntensity: 92,
    avatarDragTetherChaos: 37,
    avatarDragTetherColor: '#3eff90',
    avatarDragTetherThickness: 85,
    avatarDragTetherGlowColor: '#b04dff',
    avatarDragTetherBloom: 165,
    avatarDragTetherGlints: 0,
    avatarDragTetherFlyingSpeed: 145,
    avatarDragTetherFlyingSize: 85,
    avatarDragTetherReducedFlash: false,
    teleportColor: '#80fcff',
    teleportThickness: 175,
    teleportGlow: 12,
    teleportSparkAmount: 23,
    teleportSparkTravel: 100,
    teleportReducedFlash: true,
  });
  let command;
  AvatarDetach.prototype.trackAttachedTether.call(
    {
      phase: 'attached',
      getEffects: () => settings,
      getCharacterId: () => 'capri',
      drawDesktopTether: (value) => (command = value),
    },
    { point: { x: 20, y: 30 }, at: 200 },
    { x: 370, y: 152 },
    { x: 0, y: 0, width: 300, height: 500 },
    500,
  );
  assert.equal(command.intensity, 92);
  assert.equal(command.style, 'realistic');
  assert.equal(command.chaos, 37);
  assert.equal(command.effects.teleportColor, '#3eff90');
  assert.equal(settings.teleportColor, '#80fcff');
  for (const key of [
    'Thickness',
    'GlowColor',
    'Bloom',
    'Glints',
    'FlyingSpeed',
    'FlyingSize',
    'ReducedFlash',
  ]) {
    assert.equal(command.effects[`avatarDragTether${key}`], settings[`avatarDragTether${key}`]);
  }
  for (const key of ['Thickness', 'Glow', 'SparkAmount', 'SparkTravel']) {
    assert.equal(command.effects[`teleport${key}`], settings[`teleport${key}`]);
  }
});

test('stored older settings acquire a 30-pixel dead zone and both new controls are validated', () => {
  const previous = validateCompanionSettings({ avatarDragTetherIntensity: 72 });
  assert.equal(previous.avatarDragTetherIntensity, 72);
  assert.equal(previous.avatarDragTetherColor, DRAG_LIGHTNING_COLOR);
  assert.equal(previous.avatarDragTetherDeadZone, 30);
  assert.equal(previous.avatarDragTetherChaos, 55);
  assert.equal(previous.avatarTapGapSeconds, 10);
  assert.equal(validateCompanionSettings({ avatarTapGapSeconds: 5 }).avatarTapGapSeconds, 5);
  assert.equal(
    validateCompanionSettings({ avatarDragTetherDeadZone: 0 }).avatarDragTetherDeadZone,
    0,
  );
  assert.throws(() => validateCompanionSettings({ avatarDragTetherDeadZone: 121 }));
  assert.throws(() => validateCompanionSettings({ avatarDragTetherChaos: -1 }));
  assert.throws(() => validateCompanionSettings({ avatarDragTetherColor: 'red' }));
});

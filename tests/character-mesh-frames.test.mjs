// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { prepareCharacterMesh } from '../apps/desktop/renderer/character-mesh-payload.mjs';
import {
  decodeFloorGuitar,
  decodeSeatedPoses,
} from '../apps/desktop/renderer/character-seated-poses.mjs';
import {
  alignStandingGuitarNods,
  loadWideStrum,
} from '../apps/desktop/renderer/character-wide-strum.mjs';
import { CharacterMesh } from '../apps/desktop/renderer/character-mesh.mjs';
import { meshOptions, resolutions } from '../apps/desktop/renderer/character-mesh-options.mjs';
import {
  lightingPresets,
  normalizeLighting,
} from '../apps/desktop/renderer/character-mesh-lighting.mjs';
import {
  createNamedPreset,
  normalizeNamedPresets,
} from '../apps/desktop/renderer/named-presets.mjs';
import { resolvePlateVisibility } from '../apps/desktop/renderer/character-mesh-projection.mjs';
import {
  decodeMeshFrames,
  deltaFrameEncoding,
  meshPositionFingerprint,
} from '../apps/desktop/renderer/character-mesh-frames.mjs';
import {
  MeshMotionPlayback,
  johnnyGestures,
  meshClips,
  meshFrameSample,
  meshFrameWindow,
  meshGuitarOpacity,
  meshIdleAccent,
  requestedJohnnyGesture,
  requestedMeshMotion,
} from '../apps/desktop/renderer/character-mesh-motions.mjs';

test('packed mesh reads a bounded declared extent and rejects truncation and trailing bytes', async () => {
  const loops = ['idle', 'listen', 'think', 'talk', 'guitar'];
  const clip = { frames: 2, rate: 2 };
  const header = {
    format: 1,
    camera: [0, 0, 1],
    vertices: 3,
    indices: 3,
    groups: { body: 3, glasses: 0, guitar: 0 },
    clips: Object.fromEntries(loops.map((name) => [name, clip])),
  };
  const prefix = (input) => {
    const json = Buffer.from(JSON.stringify(input));
    const data = Buffer.alloc(4 + Math.ceil(json.length / 4) * 4, 32);
    data.writeUInt32LE(data.length - 4);
    json.copy(data, 4);
    return data;
  };
  const data = Buffer.concat([prefix(header), Buffer.alloc(3 * 32 + 3 * 2 + 10 * 3 * 6)]);
  const stream = (bytes) => new Blob([gzipSync(bytes)]).stream();
  const result = await prepareCharacterMesh(stream(data));
  assert.equal(result.frames, 10);
  assert.deepEqual(Buffer.from(result.data), data);
  await assert.rejects(prepareCharacterMesh(stream(data.subarray(0, -1))), /Incomplete/);
  await assert.rejects(
    prepareCharacterMesh(stream(Buffer.concat([data, Buffer.of(0)]))),
    /declared size/,
  );
  await assert.rejects(
    prepareCharacterMesh(
      stream(
        prefix({
          ...header,
          vertices: 65535,
          clips: Object.fromEntries(loops.map((name) => [name, { ...clip, frames: 120 }])),
        }),
      ),
    ),
    /exceeds budget/,
  );
});

test('seated overlays contain a fixed floor pose and a bounded repeating window animation', async () => {
  const neutral = new Uint8Array(Int16Array.of(10, -5, 20, 0, 0, 0, 0, 0, 0).buffer);
  const data = Buffer.alloc(12 + 14 * neutral.byteLength);
  data.writeUInt32LE(3, 0);
  data.writeUInt32LE(meshPositionFingerprint(neutral), 4);
  data.writeUInt16LE(13, 8);
  data.writeUInt16LE(2, 10);
  // The floor key is [12, -7, 20]; the first window key is [10, -6, 23].
  data.set([24, 13, 40], 12);
  data.set([3, 2, 6], 12 + neutral.byteLength);
  data.set([4], 12 + 2 * neutral.byteLength);
  data.set([3], 12 + 13 * neutral.byteLength);
  const stream = (bytes) => new Blob([gzipSync(bytes)]).stream();
  const [floor, window] = await decodeSeatedPoses(stream(data), neutral);
  const positions = (clip, frame = 0) => {
    const offset = clip.position.byteOffset + frame * neutral.byteLength;
    return new Int16Array(clip.position.buffer, offset, 3);
  };
  assert.equal(floor.name, 'sit-floor');
  assert.deepEqual(positions(floor), Int16Array.of(12, -7, 20));
  assert.deepEqual(meshFrameWindow(floor, 9000), {
    before: 0,
    lower: 0,
    upper: 0,
    after: 0,
    fraction: 0,
  });
  assert.equal(window.name, 'sit-edge');
  assert.equal(window.duration, 6000);
  assert.equal(window.repeat, true);
  assert.deepEqual(positions(window), Int16Array.of(10, -6, 23));
  assert.deepEqual(positions(window, 1), Int16Array.of(12, -6, 23));
  assert.deepEqual(positions(window, 12), positions(window));
  assert.deepEqual(meshFrameWindow(window, 6500), meshFrameWindow(window, 500));
  const otherModel = neutral.slice();
  otherModel[4] ^= 16;
  assert.deepEqual(await decodeSeatedPoses(stream(data), otherModel), []);
  const otherRate = Buffer.from(data);
  otherRate.writeUInt16LE(30, 10);
  assert.deepEqual(await decodeSeatedPoses(stream(otherRate), neutral), []);
  await assert.rejects(decodeSeatedPoses(stream(data.subarray(0, -1)), neutral), /Incomplete/u);
  await assert.rejects(
    decodeSeatedPoses(stream(Buffer.concat([data, Buffer.of(0)])), neutral),
    /exceeds/u,
  );
});

test('floor guitar decodes two independent loops for the matching Johnny rig', async () => {
  const neutral = new Uint8Array(Int16Array.of(10, -5, 20, 0, 0, 0, 0, 0, 0).buffer);
  const frames = 17;
  const data = Buffer.alloc(12 + 2 * frames * neutral.byteLength);
  data.writeUInt32LE(3, 0);
  data.writeUInt32LE(meshPositionFingerprint(neutral), 4);
  data.writeUInt16LE(frames, 8);
  data.writeUInt16LE(8, 10);
  const firstComponent = (frame, zigzag) => {
    data[12 + frame * neutral.byteLength] = zigzag;
  };
  firstComponent(0, 24); // Wrist loop starts at 12.
  firstComponent(1, 4);
  firstComponent(16, 3);
  firstComponent(17, 16); // Broad loop starts at 20.
  firstComponent(18, 7);
  firstComponent(33, 8);
  const stream = (bytes) => new Blob([gzipSync(bytes)]).stream();
  const clips = await decodeFloorGuitar(stream(data), neutral);
  assert.deepEqual(
    clips.map(({ name, duration, repeat }) => [name, duration, repeat]),
    [
      ['guitarFloor', 2000, true],
      ['guitarFloorWide', 2000, true],
    ],
  );
  const x = (clip, frame) =>
    new DataView(clip.position.buffer, clip.position.byteOffset).getInt16(
      frame * neutral.byteLength,
      true,
    );
  assert.deepEqual(
    clips.map((clip) => [x(clip, 0), x(clip, 1), x(clip, 16)]),
    [
      [12, 14, 12],
      [20, 16, 20],
    ],
  );
  const otherModel = neutral.slice();
  otherModel[4] ^= 16;
  assert.deepEqual(await decodeFloorGuitar(stream(data), otherModel), []);
  await assert.rejects(decodeFloorGuitar(stream(data.subarray(0, -1)), neutral), /Incomplete/u);
  await assert.rejects(
    decodeFloorGuitar(stream(Buffer.concat([data, Buffer.of(0)])), neutral),
    /exceeds/u,
  );
});

test('floor guitar uses the selected playing style without taking over other poses or previews', () => {
  const clips = Object.fromEntries(
    [
      'idle',
      'listen',
      'sit-floor',
      'sit-edge',
      'guitar',
      'guitarWide',
      'guitarFloor',
      'guitarFloorWide',
    ].map((id) => [id, {}]),
  );
  const floor = { seated: 'sit-floor', mode: 'idle' };
  const wrist = { guitar: true, guitarStyle: 'guitar' };
  const wide = { guitar: true, guitarStyle: 'guitarWide' };
  assert.equal(requestedMeshMotion(floor, wrist, clips, false), 'guitarFloor');
  assert.equal(requestedMeshMotion(floor, wide, clips, false), 'guitarFloorWide');
  assert.equal(requestedMeshMotion(floor, { ...wide, guitar: false }, clips, false), 'sit-floor');
  assert.equal(
    requestedMeshMotion({ ...floor, music: true }, { ...wide, guitar: false }, clips, false),
    'guitarFloorWide',
  );
  assert.equal(
    requestedMeshMotion({ ...floor, music: true }, { ...wide, guitar: false }, clips, true),
    'sit-floor',
  );
  assert.equal(
    requestedMeshMotion({ ...floor, music: { musicMood: 'active' } }, wrist, clips, false),
    'guitarFloorWide',
  );
  assert.equal(
    requestedMeshMotion({ ...floor, music: { musicMood: 'calm' } }, wide, clips, false),
    'guitarFloor',
  );
  assert.equal(
    requestedMeshMotion({ mode: 'idle', music: { musicMood: 'active' } }, wrist, clips, false),
    'guitarWide',
  );
  assert.equal(
    requestedMeshMotion({ mode: 'idle', music: { musicMood: 'calm' } }, wide, clips, false),
    'guitar',
  );
  assert.equal(
    requestedMeshMotion({ ...floor, music: { musicMood: 'active' } }, wrist, clips, true),
    'guitarFloor',
  );
  assert.equal(
    requestedMeshMotion({ seated: 'sit-edge', music: true }, wide, clips, false),
    'sit-edge',
  );
  assert.equal(requestedMeshMotion({ preview: { mode: 'listen' } }, wide, clips, false), 'listen');
  assert.equal(requestedMeshMotion({ mode: 'idle' }, wide, clips, false), 'guitarWide');
  assert.equal(meshGuitarOpacity('guitarFloorWide', 'guitarFloor', 0.5), 1);
  assert.equal(meshGuitarOpacity('guitarFloor', 'sit-floor', 1), 1);
  delete clips.guitarFloorWide;
  assert.equal(requestedMeshMotion(floor, wide, clips, false), 'guitarFloor');
  delete clips.guitarFloor;
  assert.equal(requestedMeshMotion(floor, wide, clips, false), 'sit-floor');
});

test('one detected beat advances one authored guitar stroke in every pose and style', () => {
  const clips = {
    guitar: { duration: 5400, repeat: true },
    guitarWide: { duration: 2000, repeat: true },
    guitarFloor: { duration: 2000, repeat: true },
    guitarFloorWide: { duration: 2000, repeat: true },
  };
  for (const [name, strokes] of Object.entries({
    guitar: 8,
    guitarWide: 2,
    guitarFloor: 2,
    guitarFloorWide: 2,
  })) {
    const playback = new MeshMotionPlayback();
    const durationPerStroke = clips[name].duration / strokes;
    const start = playback.sample(name, 0, { clips, beats: 0.25 });
    const next = playback.sample(name, 400, { clips, beats: 1.25 });
    assert.equal(start.elapsed, durationPerStroke / 4);
    assert.equal(next.elapsed - start.elapsed, durationPerStroke);
    assert.equal(playback.sample(name, 500, { clips, beats: null }).elapsed, next.elapsed + 100);
    assert.equal(playback.sample(name, 510, { clips, beats: 1.5, sampleAt: 0 }).elapsed, 0);
  }

  const playback = new MeshMotionPlayback();
  playback.sample('guitarFloor', 0, { clips, beats: 0 });
  const switching = playback.sample('guitarFloorWide', 600, { clips, beats: 1.5 });
  assert.equal(switching.current, 'guitarFloorWide');
  assert.equal(switching.previous, 'guitarFloor');
  assert.equal(switching.elapsed, switching.oldElapsed);
});

test('framed and detached Johnny keep measured phase and cadence between frame updates', () => {
  const clips = {
    guitar: { duration: 5400, repeat: true },
    guitarWide: { duration: 2000, repeat: true },
    guitarFloor: { duration: 2000, repeat: true },
    guitarFloorWide: { duration: 2000, repeat: true },
  };
  const epoch = 1_800_000_000_000;
  for (const [name, strokes] of Object.entries({
    guitar: 8,
    guitarWide: 2,
    guitarFloor: 2,
    guitarFloorWide: 2,
  })) {
    for (const bpm of [73, 128, 196]) {
      const period = 60000 / bpm;
      const clipCycle = clips[name].duration / strokes;
      const observation = { tempo: bpm, tempoConfidence: 0.9, beatAt: epoch - 125 };
      for (const music of [
        { ...observation, settings: { autoBpm: true } },
        { ...observation, autoBpm: true },
      ]) {
        const playback = new MeshMotionPlayback();
        for (const elapsed of [0, 17, 83, 370, 1600, 2300]) {
          const sample = playback.sample(name, elapsed, {
            clips,
            music,
            wallTime: epoch + elapsed,
          });
          assert.equal(sample.beatSynced, true);
          assert.ok(Math.abs(sample.elapsed - ((elapsed + 125) / period) * clipCycle) < 1e-9);
        }
      }
    }
  }
  for (const preference of [{ settings: { autoBpm: false } }, { autoBpm: false }]) {
    const playback = new MeshMotionPlayback();
    const music = { tempo: 180, tempoConfidence: 1, beatAt: epoch - 100, ...preference };
    playback.sample('guitarFloor', 0, { clips, music, wallTime: epoch });
    const next = playback.sample('guitarFloorWide', 600, { clips, music, wallTime: epoch + 600 });
    assert.equal(next.elapsed, 1100);
    assert.equal(next.oldElapsed, 1100);
    const preview = playback.sample('guitarFloorWide', 630, {
      clips,
      music,
      wallTime: epoch + 630,
      sampleAt: 50,
      snap: true,
    });
    assert.equal(preview.elapsed, 50);
    assert.equal(preview.beatSynced, false);
  }
});

test('the guitar assembles without holding music-driven strokes or advancing a manual pose', () => {
  const pose = ['guitar', 'guitar', 650, 650, 1];
  const effects = {};
  for (const beatSynced of [false, true]) {
    const requests = [];
    const mesh = { startGuitarArrival: (...args) => requests.push(args) };
    const motion = { current: 'guitar', previous: 'idle', blend: 1, beatSynced };
    CharacterMesh.prototype.hideGuitarWhileAssembling.call(mesh, motion, pose, effects, false);
    assert.deepEqual(requests, [[pose, effects, !beatSynced]]);
  }
});

test('one head pitch follows each authored stroke in both standing performances', () => {
  const frames = 65;
  const vertices = 3;
  const bytesPerFrame = vertices * 6;
  const geometryBytes = vertices * 32;
  const data = new Uint8Array(geometryBytes + frames * bytesPerFrame * 2);
  const attrs = new Float32Array(data.buffer, 0, 8 * vertices);
  attrs[7] = 1; // Face
  attrs[8 + 6] = 4; // Glasses
  attrs[16 + 6] = 6; // Guitar
  const header = {
    vertices,
    hitRegions: 1,
    clips: { guitar: { source: 'CapriCore articulated fret-hand guitar' } },
  };
  const clips = {
    guitar: { offset: 0, frames, repeat: true },
    guitarWide: { offset: frames, frames, repeat: true },
  };
  const expected = [8, 2];
  const neckY = 150;
  const neckZ = 14250;
  const keys = expected.map(
    (_, i) =>
      new Int16Array(
        data.buffer,
        geometryBytes + i * frames * bytesPerFrame,
        frames * vertices * 3,
      ),
  );
  for (const values of keys) {
    for (let frame = 0; frame < frames; frame++) {
      const angle = 0.034 * Math.sin((8 * Math.PI * frame) / (frames - 1));
      const y = Math.round(neckY - 2200 * Math.sin(angle));
      const z = Math.round(neckZ + 2200 * Math.cos(angle));
      values.set([100, y, z, 102, y, z, 201, 202, 203], frame * vertices * 3);
    }
  }
  alignStandingGuitarNods({
    data,
    header,
    geometryOffset: 0,
    animationOffset: geometryBytes,
    bytesPerFrame,
    clips,
  });
  for (const [i, values] of keys.entries()) {
    for (let frame = 0; frame < frames; frame++) {
      const offset = frame * vertices * 3;
      const angle =
        (-0.076 * (1 - Math.cos((expected[i] * 2 * Math.PI * frame) / (frames - 1)))) / 2;
      const measured = Math.atan2(neckY - values[offset + 1], values[offset + 2] - neckZ);
      assert.ok(Math.abs(measured - angle) < 0.0006);
      assert.deepEqual(
        values.subarray(offset + 1, offset + 3),
        values.subarray(offset + 4, offset + 6),
      );
      assert.deepEqual([...values.subarray(offset + 6, offset + 9)], [201, 202, 203]);
    }
    assert.deepEqual(values.subarray(0, 9), values.subarray(-9));
  }
});

test('the forearm strum replaces only the compatible repeating wide clip', async () => {
  const positions = new Int16Array(20 * 9).fill(42);
  const data = new Uint8Array(positions.buffer);
  const bytesPerFrame = 18;
  const original = data.slice();
  const mesh = {
    data,
    animationOffset: 0,
    bytesPerFrame,
    clips: { guitar: { offset: 1 }, guitarWide: { offset: 2, frames: 17, rate: 8, repeat: true } },
  };
  const block = Buffer.alloc(12 + 17 * bytesPerFrame);
  block.writeUInt32LE(3, 0);
  block.writeUInt32LE(meshPositionFingerprint(data.subarray(18, 36)), 4);
  block.writeUInt16LE(17, 8);
  block.writeUInt16LE(8, 10);
  for (let frame = 0; frame < 17; frame++) {
    const start = 12 + frame * bytesPerFrame;
    block[start + 3] = 3; // Signed zigzag delta −2.
    block[start + 13] = 1; // High plane delta +128.
  }
  const response = (bytes) => new Response(gzipSync(bytes));
  const wrongTopology = Buffer.from(block);
  wrongTopology.writeUInt32LE(0, 4);
  assert.equal(await loadWideStrum(response(wrongTopology), mesh), null);
  await assert.rejects(loadWideStrum(response(block.subarray(0, -1)), mesh), /Incomplete/u);
  assert.deepEqual(data, original);
  const loaded = await loadWideStrum(response(block), mesh);
  assert.equal(loaded.source, 'forearm');
  assert.equal(loaded.strokes, 2);
  assert.deepEqual(data, original);
  const frames = new Int16Array(
    loaded.position.buffer,
    loaded.position.byteOffset,
    loaded.position.byteLength / 2,
  );
  for (let frame = 0; frame < 17; frame++)
    assert.deepEqual(
      frames.slice(frame * 9, (frame + 1) * 9),
      Int16Array.of(42, 42, 42, 40, 170, 42, 42, 42, 42),
    );
});

test('eight-stroke overlays retain the two-stroke picking cycle and repeat cleanly', async () => {
  const base = new Uint8Array(18);
  const frames = 65;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(3, 0);
  header.writeUInt32LE(meshPositionFingerprint(base), 4);
  header.writeUInt16LE(frames, 8);
  header.writeUInt16LE(8, 10);
  const makeClip = (lift) => {
    const keys = Array.from({ length: frames }, (_, frame) => [
      lift + (frame % 16),
      Math.floor((frame % 64) / 16) * 9,
    ]);
    const data = Buffer.alloc(frames * base.byteLength);
    for (const [frame, components] of keys.entries()) {
      const reference = keys[frame - (frame >= 16 ? 16 : 1)] ?? [0, 0];
      for (const [i, value] of components.entries()) {
        const delta = value - reference[i];
        data[frame * base.byteLength + i] = ((delta << 1) ^ (delta >> 15)) & 255;
      }
    }
    return data;
  };
  const encoded = (data) => gzipSync(Buffer.concat([header, ...data]));
  const [floor, floorWide] = await decodeFloorGuitar(
    new Blob([encoded([makeClip(20), makeClip(50)])]).stream(),
    base,
  );
  const wide = await loadWideStrum(new Response(encoded([makeClip(60)])), {
    data: base,
    animationOffset: 0,
    bytesPerFrame: base.byteLength,
    clips: { guitar: { offset: 0 }, guitarWide: { frames: 17, rate: 8, repeat: true } },
  });
  for (const [clip, lift] of [
    [floor, 20],
    [floorWide, 50],
    [wide, 60],
  ]) {
    assert.equal(clip.strokes, 8);
    assert.equal(clip.duration, 8000);
    const values = new DataView(clip.position.buffer, clip.position.byteOffset);
    for (let frame = 0; frame < frames; frame++) {
      const at = frame * base.byteLength;
      assert.equal(values.getInt16(at, true), lift + (frame % 16));
      assert.equal(values.getInt16(at + 2, true), Math.floor((frame % 64) / 16) * 9);
    }
    const clips = { [clip.name]: clip };
    const playback = new MeshMotionPlayback();
    assert.equal(playback.sample(clip.name, 0, { clips, beats: 1 }).elapsed, 1000);
    assert.equal(playback.sample(clip.name, 500, { clips, beats: 2 }).elapsed, 2000);
    assert.deepEqual(meshFrameWindow(clip, 8000), meshFrameWindow(clip, 0));
  }
});

test('new 3D settings default to the full atlas; saved LOD and an explicit off switch persist', () => {
  const from = (value) => meshOptions({ getItem: () => JSON.stringify(value) });
  assert.equal(from(null).quality, 'high');
  assert.equal(from(null).glasses, true);
  assert.equal(from({ quality: 'low' }).glasses, true);
  assert.equal(from({ glasses: false }).glasses, false);
  assert.equal(from(null).edgeSmoothing, true);
  assert.equal(from(null).guitarStyle, 'guitar');
  assert.equal(from({ guitarStyle: 'guitarWide' }).guitarStyle, 'guitarWide');
  assert.equal(from({ guitarStyle: 'unknown' }).guitarStyle, 'guitar');
  for (const quality of Object.keys(resolutions)) {
    assert.equal(from({ quality }).quality, quality);
    assert.equal(from({ quality }).edgeSmoothing, true);
    assert.equal(from({ quality, edgeSmoothing: false }).edgeSmoothing, false);
  }
  assert.equal(from({ quality: 'future', edgeSmoothing: 'no' }).quality, 'high');
  assert.equal(from({ edgeSmoothing: 'no' }).edgeSmoothing, true);
});

test('compatible 3D caps rendering costs while preserving Johnny’s saved hardware preferences', () => {
  const saved = JSON.stringify({ quality: 'high', fps: 60, edgeSmoothing: true, glasses: true });
  const storage = { getItem: () => saved };
  const hardware = meshOptions(storage);
  assert.deepEqual(meshOptions(storage, { software: true }), {
    ...hardware,
    quality: 'low',
    fps: 12,
    edgeSmoothing: false,
  });
  assert.deepEqual(meshOptions(storage), hardware);
});

test('scene presets preserve legacy lighting and keep a draft alongside named snapshots', () => {
  const from = (value) => meshOptions({ getItem: () => JSON.stringify(value) });
  const draft = { ambient: 0.63, lights: [] };
  const expectedDraft = { ...draft, ambientEnabled: true, ambientColor: '#ffffff' };
  const legacy = from({ lighting: draft });
  assert.equal(legacy.lightingPreset, 'custom');
  assert.deepEqual(legacy.customLighting, expectedDraft);
  assert.equal(from({ lighting: lightingPresets.neon }).lightingPreset, 'neon');
  const snapshot = {
    ambient: 0.1,
    ambientEnabled: false,
    ambientColor: '#6238db',
    lights: [lightingPresets.neon.lights[0]],
  };
  const library = createNamedPreset([], ' Late   night ', snapshot, ['Neon']);
  const selected = from({ ...legacy, lightingPresets: library, lightingPreset: library[0].id });
  assert.equal(selected.lightingPresets[0].name, 'Late night');
  assert.deepEqual(selected.lighting, snapshot);
  assert.deepEqual(selected.customLighting, expectedDraft);
  assert.deepEqual(
    from({ ...selected, lightingPreset: 'sunset' }).lighting,
    normalizeLighting(lightingPresets.sunset),
  );
  const removed = from({ ...selected, lightingPresets: [] });
  assert.equal(removed.lightingPreset, 'custom');
  assert.deepEqual(removed.lighting, expectedDraft);
  assert.equal(createNamedPreset(library, 'late night', draft), library);
  assert.equal(createNamedPreset(library, ' NeON ', draft, ['Neon']), library);
});

test('scene lighting accepts a black or colored fill and retains explicit zero brightness', () => {
  const dark = normalizeLighting({ ambient: 0, ambientEnabled: false, ambientColor: '#000000' });
  assert.deepEqual(dark, {
    ambient: 0,
    ambientEnabled: false,
    ambientColor: '#000000',
    lights: [],
  });
  assert.equal(normalizeLighting({ ambientColor: '#AABBCC' }).ambientColor, '#aabbcc');
  assert.equal(normalizeLighting({ ambientColor: 'red' }).ambientColor, '#ffffff');
});

test('a malformed named preset cannot override a built-in value or block a valid entry', () => {
  const [entry] = createNamedPreset([], 'Tailored', { ambient: 0.2 });
  const result = normalizeNamedPresets(
    [{ ...entry, id: 'neon' }, { ...entry, value: { malformed: true } }, entry],
    (value) => {
      if (value.malformed) throw new Error('Malformed preset');
      return value;
    },
  );
  assert.deepEqual(result, [entry]);
});

test('Johnny supports 60 FPS without changing the 24 FPS default or existing frame limits', () => {
  const from = (fps) => meshOptions({ getItem: () => JSON.stringify({ fps }) }).fps;
  assert.equal(from(undefined), 24);
  for (const fps of [12, 18, 24, 30, 60]) assert.equal(from(fps), fps);
  assert.equal(from(120), 24);
});

test('opposed head surfaces sharing the same UV projection keep the visible photograph', () => {
  const attributes = new Float32Array(7 * 8);
  const neutral = new Int16Array(7 * 3);
  for (let i = 0; i < 6; i++) {
    attributes.set(
      [
        [0, 0],
        [1, 0],
        [0, 1],
      ][i % 3],
      i * 8,
    );
    attributes[i * 8 + 4] = i < 3 ? 1 : 0; // Inward normals on a hair card.
    neutral[i * 3 + 1] = i < 3 ? 300 : -300;
  }
  attributes.set([0, 0, 0, 0, 0.5, 0, 6, 0], 6 * 8); // The prop has its own UV layout.
  resolvePlateVisibility(attributes, Uint16Array.of(0, 1, 2, 3, 4, 5), neutral);
  assert.deepEqual(
    Array.from({ length: 7 }, (_, i) => attributes[i * 8 + 4]),
    [0, 0, 0, 1, 1, 1, 0.5],
  );
});

test('only the recessed mouth receives cavity shadow without changing its head hit zone', () => {
  const attributes = new Float32Array(5 * 8);
  const neutral = Int16Array.of(
    -918,
    1720,
    15442, // lip facing the front camera
    -918,
    1510,
    15442, // mouth interior sharing its UV
    -918,
    -620,
    15442, // back of the head
    -310,
    1490,
    15442, // cheek
    -918,
    1490,
    15710, // above the upper lip
  );
  for (let i = 0; i < 5; i++)
    attributes.set([i < 3 ? 0 : 1, i < 4 ? 0 : 1, 0, 0, 0, 0, 0, 1], i * 8);
  resolvePlateVisibility(attributes, new Uint16Array(), neutral);
  assert.deepEqual(
    Array.from({ length: 5 }, (_, i) => attributes[i * 8 + 7]),
    [1, 1.5, 1, 1, 1],
  );
});

test('legacy loops and optional game gestures have bounded, fixed frame offsets', () => {
  const loops = ['idle', 'listen', 'think', 'talk', 'guitar'];
  const clip = { frames: 3, rate: 2 };
  const legacy = Object.fromEntries(loops.map((name) => [name, clip]));
  const old = meshClips(legacy);
  assert.equal(old.frames, 15);
  assert.equal(meshFrameSample(old.clips.listen, 1500), 1);
  const stage = meshClips({ ...legacy, guitar: { ...clip, playback: 'repeat' } }).clips.guitar;
  assert.equal(meshFrameSample(stage, 1000), 0);
  assert.equal(meshFrameSample(stage, 1250), 0.5);
  assert.equal(meshFrameSample(old.clips.guitar, 1250), 1.5);
  const extended = meshClips({ bow: clip, ...legacy, point: clip });
  assert.equal(extended.clips.point.offset, 15);
  assert.equal(extended.clips.bow.offset, 18);
  assert.equal(extended.clips.bow.duration, 1000);
  assert.equal(meshFrameSample(extended.clips.bow, 1500), 2);
  assert.equal(meshFrameSample(extended.clips.bow, 125), 0.25);
  const styles = meshClips({ guitarWide: { ...clip, playback: 'repeat' }, ...legacy, bow: clip });
  assert.equal(styles.clips.guitarWide.offset, 18);
  assert.equal(styles.clips.guitarWide.repeat, true);
  assert.equal(styles.clips.guitarWide.oneShot, false);
  assert.throws(() => meshClips({ ...legacy, talk: undefined }));
  assert.throws(() => meshClips({ ...legacy, random: clip }));
  assert.throws(() => meshClips({ ...legacy, bow: { frames: 512, rate: '2' } }));
  assert.throws(() =>
    meshClips(
      Object.fromEntries(
        [...loops, ...Object.keys(johnnyGestures)].map((name) => [name, { frames: 512, rate: 30 }]),
      ),
    ),
  );
});

test('Johnny responds to direct gesture requests without intercepting discussion or roleplay', () => {
  for (const [gesture, examples] of Object.entries({
    shrug: ['Johnny, can you shrug your shoulders?', 'Джонни, можешь пожать плечами?'],
    point: [
      'Point at me, please!',
      'Покажи пальцем на меня.',
      'Джонни, можешь показать на меня пальцем?',
    ],
    fingerSnap: ['Hey Johnny, snap your fingers.', 'Джонни, можешь щёлкнуть пальцами?'],
    bow: ['Johnny, take a bow!', 'Джонни, можешь поклониться?'],
    middleFinger: [
      'Johnny, flip the bird!',
      'Show the middle finger',
      'Джонни, можешь показать мне средний палец?',
    ],
    guitarWide: [
      'Johnny, play guitar with broad strokes!',
      'Джонни, можешь сыграть на гитаре размашисто?',
    ],
  }))
    for (const text of examples) assert.equal(requestedJohnnyGesture(text), gesture);
  for (const text of [
    'I watched Johnny shrug.',
    'What does Take a bow mean?',
    'Bow and arrow',
    'Скажи «поклонись»',
    'Don’t point at me',
    'Take a bow and tell me about Samurai',
    null,
  ])
    assert.equal(requestedJohnnyGesture(text), null);
});

test('motion windows preserve authored keys and give stops and reversals a zero tangent', () => {
  const clip = { frames: 5, rate: 10 };
  const first = { before: 0, lower: 0, upper: 1, after: 2, fraction: 0 };
  const last = { before: 2, lower: 3, upper: 4, after: 4, fraction: 1 };
  assert.deepEqual(meshFrameWindow(clip, 0), first);
  assert.deepEqual(meshFrameWindow(clip, 400), last);
  assert.deepEqual(meshFrameWindow({ ...clip, oneShot: true }, 4000), last);
  assert.deepEqual(meshFrameWindow(clip, 800), first);
  assert.deepEqual(meshFrameWindow(clip, 350), meshFrameWindow(clip, 450));
  assert.deepEqual(meshFrameWindow(clip, 200), {
    before: 1,
    lower: 2,
    upper: 3,
    after: 4,
    fraction: 0,
  });
  const repeat = { ...clip, repeat: true };
  assert.deepEqual(meshFrameWindow(repeat, 0), { ...first, before: 3 });
  assert.deepEqual(meshFrameWindow(repeat, 400), { ...first, before: 3 });
  assert.deepEqual(meshFrameWindow(repeat, 350), { ...last, after: 1, fraction: 0.5 });
});

test('the guitar fades only while the hands remain close to the playing pose', () => {
  assert.equal(meshGuitarOpacity('guitar', 'guitar', 0), 1);
  assert.equal(meshGuitarOpacity('guitar', 'talk', 0.7), 0);
  assert.equal(meshGuitarOpacity('guitar', 'talk', 1), 1);
  assert.equal(meshGuitarOpacity('talk', 'guitar', 0), 1);
  assert.equal(meshGuitarOpacity('talk', 'guitar', 0.3), 0);
  assert.equal(meshGuitarOpacity('listen', 'idle', 0.8), 0);
  assert.equal(meshGuitarOpacity('guitarWide', 'guitar', 0.2), 1);
  assert.equal(meshGuitarOpacity('guitarWide', 'talk', 1), 1);
  assert.ok(Math.abs(meshGuitarOpacity('guitar', 'talk', 0.86) - 0.5) < 1e-12);
  assert.ok(Math.abs(meshGuitarOpacity('talk', 'guitar', 0.14) - 0.5) < 1e-12);
});

test('idle poses shift slightly and ease between distinct glances with a bounded range', () => {
  const standing = meshIdleAccent(0, 1);
  assert.equal(Math.hypot(...standing), 0);
  const first = meshIdleAccent(5400, 1),
    second = meshIdleAccent(16400, 1);
  assert.ok(first[1] > 0.1 && second[1] < -0.1);
  assert.equal(Math.hypot(...meshIdleAccent(5400, 0)), 0);
  for (const t of [3799, 7001, 10999, 11001]) {
    const [shift, yaw, pitch] = meshIdleAccent(t, 1);
    assert.ok(Math.abs(shift) <= 0.018 && yaw === 0 && pitch === 0);
  }
});

test('changing pose preserves the outgoing motion and waits to replace an unfinished blend', () => {
  const playback = new MeshMotionPlayback();
  assert.deepEqual(playback.sample('idle', 50), {
    entered: true,
    current: 'idle',
    previous: 'idle',
    elapsed: 0,
    oldElapsed: 0,
    blend: 1,
    beatSynced: false,
  });
  const start = playback.sample('think', 450);
  assert.deepEqual(start, {
    entered: true,
    current: 'think',
    previous: 'idle',
    elapsed: 0,
    oldElapsed: 400,
    blend: 0,
    beatSynced: false,
  });
  const early = playback.sample('talk', 486);
  assert.ok(early.blend < 0.01);
  assert.equal(early.current, 'think');
  assert.equal(early.oldElapsed, 436);
  assert.equal(playback.sample('talk', 630).blend, 0.5);
  assert.deepEqual(playback.sample('talk', 810), {
    entered: true,
    current: 'talk',
    previous: 'think',
    elapsed: 0,
    oldElapsed: 360,
    blend: 0,
    beatSynced: false,
  });
  const continued = playback.sample('talk', 1170);
  assert.equal(continued.blend, 1);
  assert.equal(continued.elapsed, 360);
});

test('timeline keeps exact previews, waits before restarting a gesture, and pauses when hidden', () => {
  const playback = new MeshMotionPlayback();
  playback.sample('idle', 100);
  playback.sample('listen', 350);
  assert.equal(playback.sample('fingerSnap', 450, { restart: true }).entered, false);
  assert.equal(playback.sample('fingerSnap', 610, { restart: true }).entered, true);
  const live = playback.sample('fingerSnap', 710);
  playback.shift(290);
  assert.deepEqual(playback.sample('fingerSnap', 1000), live);
  assert.deepEqual(playback.sample('bow', 1010, { snap: true, sampleAt: 340 }), {
    entered: true,
    current: 'bow',
    previous: 'bow',
    elapsed: 340,
    oldElapsed: 340,
    blend: 1,
    beatSynced: false,
  });
  assert.equal(playback.sample('bow', 1020, { snap: true, sampleAt: 510 }).elapsed, 510);
  playback.reset();
  assert.equal(playback.sample('idle', 1050).previous, 'idle');
});

test('mesh frame deltas round-trip signed positions across clip boundaries at unaligned offsets', () => {
  const components = 9;
  const expected = [
    [2, -4, 3, -3, 0, -32768, 32767, 0, 1],
    [1, -2, -1, 8, -9, 32767, -32768, 3, 1],
  ];
  const bytes = 2 * components;
  const envelope = new Uint8Array(5 + bytes * 2 + 1).fill(0x42);
  const view = envelope.subarray(2, -1);
  const offset = 3;
  // First plane holds the low byte of each ZigZag difference, then all high bytes.
  view.set([4, 7, 6, 5, 0, 255, 254, 0, 2, 0, 0, 0, 0, 0, 255, 255, 0, 0], offset);
  view.set([1, 4, 7, 22, 17, 1, 2, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], offset + bytes);
  decodeMeshFrames(view, { vertices: 3, frameEncoding: deltaFrameEncoding }, offset, 2);
  const samples = new DataView(view.buffer, view.byteOffset + offset, 2 * bytes);
  assert.deepEqual(
    expected.flat(),
    Array.from({ length: 18 }, (_, i) => samples.getInt16(i * 2, true)),
  );
  assert.ok(envelope.subarray(0, 5).every((byte) => byte === 0x42));
  assert.equal(envelope.at(-1), 0x42);
});

test('1.0.3 absolute frames are retained, malformed or unknown compressed frames are rejected', () => {
  const bytes = new Uint8Array(18).fill(7);
  const header = { vertices: 3, frameEncoding: deltaFrameEncoding };
  decodeMeshFrames(bytes, { vertices: 3 }, 0, 1);
  assert.ok(bytes.every((b) => b === 7));
  assert.throws(() => decodeMeshFrames(bytes, { ...header, frameEncoding: 'future' }, 0, 1));
  for (const [vertices, offset, frames] of [
    [3, 1, 1],
    [3, 0, -1],
    [65536, 0, 1],
    [3, 0, 2561],
  ])
    assert.throws(() => decodeMeshFrames(bytes, { ...header, vertices }, offset, frames));
});

test('a seated Johnny never draws the dock pose at a standing teleport destination', () => {
  for (const pose of ['sit-floor', 'sit-edge', 'guitarFloor', 'guitarFloorWide']) {
    const playback = new MeshMotionPlayback();
    playback.sample('idle', 0);
    playback.sample(pose, 200, { snap: true });
    const arrival = playback.sample('idle', 500);
    assert.equal(arrival.current, 'idle', pose);
    assert.equal(arrival.previous, 'idle', pose);
    assert.equal(arrival.blend, 1, pose);
    assert.equal(playback.sample('idle', 533).previous, 'idle', pose);
  }
});

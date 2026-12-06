// SPDX-License-Identifier: GPL-3.0-only
// Authoring only. Pass a directory with meshoptimizer@1.0.1 and sharp@0.34.5 installed.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  decodeMeshFrames,
  deltaFrameEncoding,
} from '../../apps/desktop/renderer/character-mesh-frames.mjs';
import {
  characterMeshByteLimit,
  describeCharacterMesh,
} from '../../apps/desktop/renderer/character-mesh-payload.mjs';

const [rigDirectory, dependencies] = process.argv.slice(2);
if (!rigDirectory || !dependencies)
  throw Error('Usage: node build-mesh-levels.mjs <Rig directory> <authoring dependency directory>');
const require = createRequire(path.resolve(dependencies, 'package.json'));
const { MeshoptSimplifier } = await import(pathToFileURL(require.resolve('meshoptimizer')));
const sharp = require('sharp');
await MeshoptSimplifier.ready;

const rig = path.resolve(rigDirectory);
const mesh = gunzipSync(readFileSync(path.join(rig, 'character.meshbin')), {
  maxOutputLength: characterMeshByteLimit,
});
if (describeCharacterMesh(mesh).size !== mesh.length) throw Error('Invalid source mesh extent');
const headerEnd = 4 + mesh.readUInt32LE();
const header = JSON.parse(mesh.toString('utf8', 4, headerEnd));
const attributeCount = 8;
const attributes = new Float32Array(
  mesh.buffer,
  mesh.byteOffset + headerEnd,
  header.vertices * attributeCount,
);
const indicesStart = headerEnd + attributes.byteLength;
const indices = new Uint16Array(mesh.buffer, mesh.byteOffset + indicesStart, header.indices);
const animationStart = indicesStart + indices.byteLength;
const frameStride = header.vertices * 6;
const clipStarts = {};
let frameCount = 0;
for (const [clip, { frames }] of Object.entries(header.clips)) {
  clipStarts[clip] = frameCount;
  frameCount += frames;
}
if (header.format !== 1 || mesh.length !== animationStart + frameStride * frameCount)
  throw Error('Invalid source mesh or clip frame range');
decodeMeshFrames(mesh, header, animationStart, frameCount);
const positions = (frame) =>
  Float32Array.from(
    new Int16Array(
      mesh.buffer,
      mesh.byteOffset + animationStart + frame * frameStride,
      header.vertices * 3,
    ),
    (v) => v / 10000,
  );
const idle = positions(clipStarts.idle);
const guitar = positions(clipStarts.guitar);

// Error from the atlas coordinates, material, mouth mask and two distinct poses guides edge
// collapses. The surviving vertices retain their exact position in every sampled animation.
const poseSamples = [positions(clipStarts.think), guitar];
const weightedStride = attributeCount + poseSamples.length * 3;
const weighted = new Float32Array(header.vertices * weightedStride);
for (let v = 0; v < header.vertices; v++) {
  const offset = v * weightedStride;
  weighted.set(attributes.subarray(v * attributeCount, (v + 1) * attributeCount), offset);
  for (let p = 0; p < poseSamples.length; p++)
    for (let axis = 0; axis < 3; axis++)
      weighted[offset + attributeCount + p * 3 + axis] =
        poseSamples[p][v * 3 + axis] - idle[v * 3 + axis];
}
const weights = [1, 1, 1, 1, 0.5, 2, 2, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
const referenceAtlas = path.join(rig, 'materials.webp');
const atlas = await sharp(referenceAtlas).metadata();
// Byte-plane separation lets gzip exploit small frame-to-frame motion. Each difference is
// wrapped in int16 before ZigZag encoding, including jumps between unrelated clips.
function writeMesh(file, h, geometry, frames) {
  const json = Buffer.from(JSON.stringify({ ...h, frameEncoding: deltaFrameEncoding }));
  const padded = Math.ceil(json.length / 4) * 4;
  const out = Buffer.alloc(4 + padded + geometry.length + frames.length);
  out.writeUInt32LE(padded);
  out.fill(32, 4, 4 + padded);
  json.copy(out, 4);
  if (describeCharacterMesh(out).size !== out.length) throw Error('Invalid output mesh extent');
  geometry.copy(out, 4 + padded);
  const offset = 4 + padded + geometry.length;
  const components = h.vertices * 3;
  for (let frame = 0; frame < frameCount; frame++) {
    const start = frame * components * 2;
    for (let i = 0; i < components; i++) {
      const at = start + i * 2;
      const previous = frame ? frames.readInt16LE(at - components * 2) : 0;
      const delta = ((frames.readInt16LE(at) - previous) << 16) >> 16;
      const zigzag = (delta << 1) ^ (delta >> 15);
      out[offset + start + i] = zigzag;
      out[offset + start + components + i] = zigzag >> 8;
    }
  }
  const encoded = gzipSync(out, { level: 9 });
  decodeMeshFrames(out, { ...h, frameEncoding: deltaFrameEncoding }, offset, frameCount);
  if (!out.subarray(offset).equals(frames)) throw Error('Animation frame round-trip failed');
  writeFileSync(path.join(rig, file), encoded);
}
for (const [level, divisor] of [
  ['half', 2],
  ['quarter', 4],
]) {
  const groups = {};
  let start = 0;
  const groupIndices = [];
  for (const [name, count] of Object.entries(header.groups)) {
    const target = 3 * Math.max(1, Math.round(count / (3 * divisor)));
    const [reduced] = MeshoptSimplifier.simplifyWithAttributes(
      indices.subarray(start, start + count),
      name === 'guitar' ? guitar : idle,
      3,
      weighted,
      weightedStride,
      weights,
      null,
      target,
      1,
      ['Permissive', 'Prune'],
    );
    if (!reduced.length || Math.abs(reduced.length - target) > Math.max(12, target * 0.01))
      throw Error(
        `Could not reach triangle budget for ${name} (${reduced.length}/${target} indices)`,
      );
    groups[name] = reduced.length;
    groupIndices.push(...reduced);
    start += count;
  }
  const originalIds = [...new Set(groupIndices)];
  const remap = new Uint16Array(header.vertices);
  originalIds.forEach((old, id) => {
    remap[old] = id;
  });
  const compactIndices = Uint16Array.from(groupIndices, (old) => remap[old]);
  const h = { ...header, vertices: originalIds.length, groups, indices: compactIndices.length };
  const geometryBytes = h.vertices * 32 + compactIndices.byteLength;
  const out = Buffer.alloc(geometryBytes + h.vertices * 6 * frameCount);
  let cursor = 0;
  function copyVertices(sourceOffset, stride) {
    for (const old of originalIds) {
      mesh.copy(out, cursor, sourceOffset + old * stride, sourceOffset + (old + 1) * stride);
      cursor += stride;
    }
  }
  copyVertices(headerEnd, 32);
  Buffer.from(compactIndices.buffer).copy(out, cursor);
  cursor += compactIndices.byteLength;
  for (let frame = 0; frame < frameCount; frame++)
    copyVertices(animationStart + frameStride * frame, 6);
  if (cursor !== out.length) throw Error('Incomplete compact mesh');
  writeMesh(
    `character-${level}.meshbin`,
    h,
    out.subarray(0, geometryBytes),
    out.subarray(geometryBytes),
  );
  await sharp(referenceAtlas)
    .resize(atlas.width / divisor, atlas.height / divisor)
    .webp({ quality: 92, alphaQuality: 100, effort: 6 })
    .toFile(path.join(rig, `materials-${level}.webp`));
  console.log(
    `${level}: ${h.vertices} vertices, ${h.indices / 3} triangles, ${frameCount} frames, ${atlas.width / divisor}px atlas`,
  );
}
writeMesh(
  'character.meshbin',
  header,
  mesh.subarray(headerEnd, animationStart),
  mesh.subarray(animationStart),
);

// SPDX-License-Identifier: GPL-3.0-only
import { decodeMeshFrames } from './character-mesh-frames.mjs';
import { meshClips } from './character-mesh-motions.mjs';
import { hasJohnnyPlates, resolvePlateVisibility } from './character-mesh-projection.mjs';

export const characterMeshByteLimit = 48 * 1024 ** 2;
const headerLimit = 8192;

function headerEnd(bytes) {
  if (bytes.length < 4) throw Error('Incomplete 3D header');
  const length = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  if (!length || length > headerLimit || length % 4) throw Error('Invalid 3D header');
  return 4 + length;
}

export function describeCharacterMesh(bytes) {
  const geometryOffset = headerEnd(bytes);
  if (bytes.length < geometryOffset) throw Error('Incomplete 3D header');
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, geometryOffset)));
  if (
    header?.format !== 1 ||
    !Number.isInteger(header.vertices) ||
    header.vertices < 3 ||
    header.vertices > 65535 ||
    !Number.isInteger(header.indices) ||
    header.indices < 3 ||
    header.indices > 250000 ||
    !Array.isArray(header.camera) ||
    header.camera.length !== 3 ||
    !header.camera.every(Number.isFinite) ||
    header.camera[2] <= 0
  )
    throw Error('Invalid character mesh');
  if (header.speechMorph !== undefined && header.speechMorph !== 'lips-v1')
    throw Error('Invalid character speech morph');
  const { groups } = header;
  for (const group of ['body', 'glasses', 'guitar'])
    if (!Number.isInteger(groups?.[group]) || groups[group] < 0 || groups[group] % 3)
      throw Error('Invalid 3D draw range');
  if (groups.body + groups.glasses + groups.guitar !== header.indices)
    throw Error('Invalid 3D index count');
  const bytesPerFrame = header.vertices * 6;
  const { clips, frames } = meshClips(header.clips);
  const indexOffset = geometryOffset + header.vertices * 32;
  const animationOffset = indexOffset + header.indices * 2;
  const size = animationOffset + bytesPerFrame * frames;
  if (size > characterMeshByteLimit) throw Error('3D mesh exceeds budget');
  return {
    header,
    geometryOffset,
    indexOffset,
    animationOffset,
    bytesPerFrame,
    clips,
    frames,
    size,
  };
}

export async function prepareCharacterMesh(body) {
  const prefix = new Uint8Array(4 + headerLimit);
  let required = 4,
    offset = 0,
    data,
    layout;
  for await (let chunk of body.pipeThrough(new DecompressionStream('gzip'))) {
    while (!data && chunk.length) {
      const count = Math.min(required - offset, chunk.length);
      prefix.set(chunk.subarray(0, count), offset);
      chunk = chunk.subarray(count);
      offset += count;
      if (offset !== required) continue;
      if (required === 4) {
        required = headerEnd(prefix);
      } else {
        layout = describeCharacterMesh(prefix.subarray(0, offset));
        data = new Uint8Array(layout.size);
        data.set(prefix.subarray(0, offset));
      }
    }
    if (!data) continue;
    if (offset + chunk.length > data.length) throw Error('3D mesh exceeds declared size');
    data.set(chunk, offset);
    offset += chunk.length;
  }
  if (!data || offset !== data.length) throw Error('Incomplete character mesh');

  const { header, geometryOffset, indexOffset, animationOffset, frames } = layout;
  decodeMeshFrames(data, header, animationOffset, frames);
  const attributes = new Float32Array(data.buffer, geometryOffset, header.vertices * 8);
  const calibratedPlates = hasJohnnyPlates(attributes);
  if (calibratedPlates)
    resolvePlateVisibility(
      attributes,
      new Uint16Array(data.buffer, indexOffset, header.groups.body),
      new Int16Array(data.buffer, animationOffset, header.vertices * 3),
    );
  return { ...layout, data, calibratedPlates };
}

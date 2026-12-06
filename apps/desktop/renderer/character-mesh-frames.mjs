// SPDX-License-Identifier: GPL-3.0-only
export const deltaFrameEncoding = 'delta16-planar-v1';

export function meshPositionFingerprint(bytes) {
  let value = 2166136261;
  for (const byte of bytes) value = Math.imul(value ^ byte, 16777619);
  return value >>> 0;
}

export async function readMeshOverlay(body, length, label) {
  const data = new Uint8Array(length);
  let size = 0;
  for await (const chunk of body.pipeThrough(new DecompressionStream('gzip'))) {
    if (chunk.length > data.byteLength - size) throw Error(`${label} exceeds mesh size`);
    data.set(chunk, size);
    size += chunk.length;
  }
  if (size !== data.byteLength) throw Error(`Incomplete ${label.toLowerCase()}`);
  return data;
}

// Restore absolute little-endian int16 positions in place. Only one packed frame
// needs scratch space; no second copy of the animation is allocated.
export function decodeMeshFrames(data, header, offset, frames) {
  if (header.frameEncoding === undefined) return;
  if (header.frameEncoding !== deltaFrameEncoding) throw Error('Unsupported 3D frame encoding');
  const components = header.vertices * 3;
  const bytes = components * 2;
  if (
    !Number.isInteger(header.vertices) ||
    header.vertices < 3 ||
    header.vertices > 65535 ||
    !Number.isInteger(frames) ||
    frames < 1 ||
    frames > 2560 ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset + bytes * frames !== data.length ||
    data.length > 48 * 1024 ** 2
  )
    throw Error('Invalid 3D frame extent');
  const scratch = new Uint8Array(bytes);
  for (let frame = 0; frame < frames; frame++) {
    const start = offset + frame * bytes;
    scratch.set(data.subarray(start, start + bytes));
    for (let i = 0, pos = start; i < components; i++, pos += 2) {
      const zigzag = scratch[i] | (scratch[components + i] << 8);
      const previous = frame ? data[pos - bytes] | (data[pos - bytes + 1] << 8) : 0;
      const value = previous + ((zigzag >>> 1) ^ -(zigzag & 1));
      data[pos] = value;
      data[pos + 1] = value >> 8;
    }
  }
}

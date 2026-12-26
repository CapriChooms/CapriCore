// SPDX-License-Identifier: GPL-3.0-only
export const deltaFrameEncoding = 'delta16-planar-v1';

export function meshPositionFingerprint(bytes) {
  let value = 2166136261;
  for (const byte of bytes) value = Math.imul(value ^ byte, 16777619);
  return value >>> 0;
}

export async function readMeshOverlay(body, length, label) {
  const header = typeof length === 'function' ? new Uint8Array(12) : null;
  let data = header ? null : new Uint8Array(length);
  let size = 0;
  for await (let chunk of body.pipeThrough(new DecompressionStream('gzip'))) {
    if (!data) {
      const count = Math.min(header.length - size, chunk.length);
      header.set(chunk.subarray(0, count), size);
      size += count;
      if (size < header.length) continue;
      const bytes = length(new DataView(header.buffer));
      if (!bytes) return null;
      if (bytes > 48 * 1024 ** 2) throw Error(label + ' exceeds mesh size');
      data = new Uint8Array(bytes);
      data.set(header);
      chunk = chunk.subarray(count);
    }
    if (chunk.length > data.byteLength - size) throw Error(`${label} exceeds mesh size`);
    data.set(chunk, size);
    size += chunk.length;
  }
  if (!data || size !== data.byteLength) throw Error(`Incomplete ${label.toLowerCase()}`);
  return data;
}

// Restore absolute little-endian int16 positions in place. Only one packed frame
// needs scratch space; no second copy of the animation is allocated.
export function decodeMeshFrames(
  data,
  header,
  offset,
  frames,
  { clipFrames = frames, repeatFrames = 1 } = {},
) {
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
    !Number.isInteger(clipFrames) ||
    clipFrames < 1 ||
    frames % clipFrames !== 0 ||
    !Number.isInteger(repeatFrames) ||
    repeatFrames < 1 ||
    repeatFrames > clipFrames ||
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
    const localFrame = frame % clipFrames;
    const stride = localFrame >= repeatFrames ? repeatFrames * bytes : bytes;
    for (let i = 0, pos = start; i < components; i++, pos += 2) {
      const zigzag = scratch[i] | (scratch[components + i] << 8);
      const previous = localFrame ? data[pos - stride] | (data[pos - stride + 1] << 8) : 0;
      const value = previous + ((zigzag >>> 1) ^ -(zigzag & 1));
      data[pos] = value;
      data[pos + 1] = value >> 8;
    }
  }
}

export async function readStrumOverlay(body, reference, count, label) {
  const data = await readMeshOverlay(
    body,
    (header) => {
      const frames = header.getUint16(8, true);
      if (
        header.getUint32(0, true) !== reference.byteLength / 6 ||
        header.getUint32(4, true) !== meshPositionFingerprint(reference) ||
        ![17, 65].includes(frames) ||
        header.getUint16(10, true) !== 8
      )
        return null;
      return 12 + count * frames * reference.byteLength;
    },
    label,
  );
  if (!data) return null;
  const frames = new DataView(data.buffer).getUint16(8, true);
  const strokes = (frames - 1) / 8;
  return { data, frames, rate: 8, duration: strokes * 1000, strokes, repeat: true };
}

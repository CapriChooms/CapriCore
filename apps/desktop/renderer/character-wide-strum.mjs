// SPDX-License-Identifier: GPL-3.0-only
import {
  decodeMeshFrames,
  deltaFrameEncoding,
  readStrumOverlay,
} from './character-mesh-frames.mjs';
import { guitarStrokes } from './character-mesh-motions.mjs';

const headerBytes = 12;
const strumFrames = 17;
const strumRate = 8;
const fullTurn = 2 * Math.PI;
const neckY = 150;
const neckZ = 14250;

/** Align the installed rig's standing nods with the authored picking strokes. */
export function alignStandingGuitarNods(mesh, wide) {
  const { data, header, geometryOffset, animationOffset, bytesPerFrame, clips } = mesh;
  if (
    header.clips.guitar?.source !== 'CapriCore articulated fret-hand guitar' ||
    header.hitRegions !== 1
  )
    return;
  const attributes = new Float32Array(
    data.buffer,
    data.byteOffset + geometryOffset,
    header.vertices * 8,
  );
  const head = [];
  for (let vertex = 0; vertex < header.vertices; vertex++) {
    const material = attributes[vertex * 8 + 6];
    const region = Math.floor(attributes[vertex * 8 + 7]);
    if ((material < 4 && (region === 1 || region === 2)) || (material >= 4 && material < 6))
      head.push(vertex * 3);
  }
  for (const name of ['guitar', 'guitarWide']) {
    const clip = name === 'guitarWide' && wide ? wide : clips[name];
    if (!clip?.repeat) continue;
    const end = clip.frames - 1;
    const position = clip.position ?? data.subarray(animationOffset + clip.offset * bytesPerFrame);
    const keys = new Int16Array(
      position.buffer,
      position.byteOffset,
      (clip.frames * bytesPerFrame) / 2,
    );
    const strokes = clip.strokes ?? guitarStrokes[name];
    const repeats = name === 'guitarWide' ? strokes / 2 : 1;
    // Remove the old pitch of each authored body cycle and add one dip per stroke.
    for (let frame = 1; frame < end; frame++) {
      const time = (fullTurn * frame) / end;
      const oldPitch = 0.034 * Math.sin(4 * repeats * time);
      const dip = (-0.076 * (1 - Math.cos(strokes * time))) / 2;
      const pitch = dip - oldPitch;
      const cos = Math.cos(pitch);
      const sin = Math.sin(pitch);
      const offset = frame * header.vertices * 3;
      for (const vertex of head) {
        const index = offset + vertex;
        const y = keys[index + 1] - neckY;
        const z = keys[index + 2] - neckZ;
        keys[index + 1] = Math.round(neckY + cos * y - sin * z);
        keys[index + 2] = Math.round(neckZ + sin * y + cos * z);
      }
    }
  }
}

/** Decode the authored forearm keys; the base rig still provides a fallback. */
export async function loadWideStrum(response, mesh) {
  const { data, animationOffset, bytesPerFrame, clips } = mesh;
  const wide = clips.guitarWide;
  if (
    !response?.ok ||
    !response.body ||
    wide?.frames !== strumFrames ||
    wide.rate !== strumRate ||
    !wide.repeat
  )
    return null;
  const referenceAt = animationOffset + clips.guitar.offset * bytesPerFrame;
  const reference = data.subarray(referenceAt, referenceAt + bytesPerFrame);
  const overlay = await readStrumOverlay(response.body, reference, 1, 'Wide strum');
  if (!overlay) return null;
  const { data: bytes, ...clip } = overlay;
  let position = bytes.subarray(headerBytes);
  if (clip.frames !== strumFrames) {
    decodeMeshFrames(
      bytes,
      { vertices: bytesPerFrame / 6, frameEncoding: deltaFrameEncoding },
      headerBytes,
      clip.frames,
      { repeatFrames: strumFrames - 1 },
    );
  } else {
    // The older sidecar stored each frame relative to the first wrist key.
    const components = bytesPerFrame / 2;
    const base = new Int16Array(reference.buffer, reference.byteOffset, components);
    const frames = new Int16Array(strumFrames * components);
    for (let frame = 0; frame < strumFrames; frame++) {
      const low = headerBytes + frame * bytesPerFrame;
      const high = low + components;
      for (let index = 0; index < components; index++) {
        const word = bytes[low + index] | (bytes[high + index] << 8);
        frames[frame * components + index] = base[index] + ((word >>> 1) ^ -(word & 1));
      }
    }
    position = new Uint8Array(frames.buffer);
  }
  return { ...clip, position, name: 'guitarWide', source: 'forearm' };
}

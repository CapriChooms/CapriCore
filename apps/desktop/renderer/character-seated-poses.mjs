// SPDX-License-Identifier: GPL-3.0-only
import {
  decodeMeshFrames,
  deltaFrameEncoding,
  meshPositionFingerprint,
  readMeshOverlay,
} from './character-mesh-frames.mjs';
import { floorGuitarClips } from './character-mesh-motions.mjs';

export const seatedMeshClips = Object.freeze(['sit-floor', 'sit-edge']);
const headerBytes = 12;
const edgeFrames = 13;
const edgeRate = 2;
const strumFrames = 17;
const strumRate = 8;

async function decodePoseOverlay(body, neutral, frames, clipFrames, rate, label) {
  const data = await readMeshOverlay(body, headerBytes + frames * neutral.byteLength, label);
  const header = new DataView(data.buffer);
  const vertices = neutral.byteLength / 6;
  if (
    header.getUint32(0, true) !== vertices ||
    header.getUint32(4, true) !== meshPositionFingerprint(neutral) ||
    header.getUint16(8, true) !== clipFrames ||
    header.getUint16(10, true) !== rate
  ) return null;
  decodeMeshFrames(data, { vertices, frameEncoding: deltaFrameEncoding }, headerBytes, frames);
  return data.subarray(headerBytes);
}

export async function decodeSeatedPoses(body, neutral) {
  const data = await decodePoseOverlay(body, neutral, 1 + edgeFrames, edgeFrames, edgeRate, 'Seated pose');
  if (!data) return [];
  const windowStart = neutral.byteLength;
  return [
    { name: 'sit-floor', position: data.subarray(0, windowStart), frames: 1, rate: 1, duration: 0 },
    {
      name: 'sit-edge',
      position: data.subarray(windowStart),
      frames: edgeFrames,
      rate: edgeRate,
      duration: 1000 * (edgeFrames - 1) / edgeRate,
      repeat: true,
    },
  ];
}

export async function decodeFloorGuitar(body, neutral) {
  const data = await decodePoseOverlay(body, neutral, 2 * strumFrames, strumFrames, strumRate, 'Floor guitar');
  if (!data) return [];
  const wideStart = strumFrames * neutral.byteLength;
  return Object.values(floorGuitarClips).map((name, index) => ({
    name,
    position: data.subarray(index * wideStart, (index + 1) * wideStart),
    frames: strumFrames,
    rate: strumRate,
    duration: 1000 * (strumFrames - 1) / strumRate,
    repeat: true,
  }));
}

function loadPoseOverlay(response, mesh, decode) {
  if (!response?.ok || !response.body) return [];
  const { data, animationOffset, bytesPerFrame } = mesh;
  return decode(response.body, data.subarray(animationOffset, animationOffset + bytesPerFrame));
}

export async function loadSeatedPoses(response, mesh) {
  return loadPoseOverlay(response, mesh, decodeSeatedPoses);
}

export async function loadFloorGuitar(response, mesh) {
  return loadPoseOverlay(response, mesh, decodeFloorGuitar);
}

// SPDX-License-Identifier: GPL-3.0-only
// Identify this particular layout across its three LODs and earlier releases.
// A future character may assign the same material slots to entirely different UVs.
export function hasJohnnyPlates(attributes) {
  const mirroredSum = [1184, 1646, 2243, 1037];
  let found = 0;
  for (let j = 0; j < attributes.length; j += 8) {
    const material = attributes[j + 6];
    if (!Number.isInteger(material) || material < 0 || material > 3) continue;
    const bit = 1 << material;
    if (found & bit) continue;
    const pixelSum = (attributes[j] + attributes[j + 2]) * 2048;
    if (!Number.isFinite(pixelSum) || Math.abs(pixelSum - mirroredSum[material]) > 0.5)
      return false;
    found |= bit;
    if (found === 15) return true;
  }
  return false;
}

function smoothRange(min, max, value) {
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

function mouthCavity(x, y, z, lipDepth) {
  // Calibrated against the neutral lip seam in 0.1 mm model units. Reject
  // the outer lip in front of it and any back-of-head geometry in this band.
  return (
    (1 - smoothRange(200, 320, Math.abs(x + 918))) *
    smoothRange(900, 1180, y) *
    smoothRange(15240, 15355, z) *
    (1 - smoothRange(15505, 15620, z)) *
    smoothRange(32, 145, lipDepth - y)
  );
}

// The desktop atlas contains two orthographic photographs per material. Normals
// alone cannot tell which camera actually saw a folded hair card or an arm.
// Recover visibility once in the calibrated UV space, before uploading the rig.
export function resolvePlateVisibility(attributes, indices, neutral) {
  const size = 128;
  const tiles = Array.from({ length: 4 }, () => ({
    u0: Infinity,
    u1: -Infinity,
    v0: Infinity,
    v1: -Infinity,
    front: new Int16Array(size * size).fill(-32768),
    rear: new Int16Array(size * size).fill(32767),
  }));
  const count = attributes.length / 8;
  const x = new Float32Array(count),
    y = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const j = i * 8,
      tile = tiles[attributes[j + 6]];
    if (!tile) continue;
    const u = attributes[j],
      v = attributes[j + 1];
    tile.u0 = Math.min(tile.u0, u);
    tile.u1 = Math.max(tile.u1, u);
    tile.v0 = Math.min(tile.v0, v);
    tile.v1 = Math.max(tile.v1, v);
  }
  for (let i = 0; i < count; i++) {
    const j = i * 8,
      tile = tiles[attributes[j + 6]];
    if (!tile) continue;
    x[i] = 1 + ((size - 3) * (attributes[j] - tile.u0)) / (tile.u1 - tile.u0 || 1);
    y[i] = 1 + ((size - 3) * (attributes[j + 1] - tile.v0)) / (tile.v1 - tile.v0 || 1);
    const cell = Math.round(x[i]) + size * Math.round(y[i]),
      z = neutral[i * 3 + 1];
    tile.front[cell] = Math.max(tile.front[cell], z);
    tile.rear[cell] = Math.min(tile.rear[cell], z);
  }
  // Vertex depth samples remain usable if unusual overlapping triangles exceed
  // the one-time raster budget. The cost is independent of monitor resolution.
  let remaining = 2000000;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    const tile = tiles[attributes[a * 8 + 6]];
    if (!tile || tile !== tiles[attributes[b * 8 + 6]] || tile !== tiles[attributes[c * 8 + 6]])
      continue;
    const abx = x[b] - x[a],
      aby = y[b] - y[a],
      acx = x[c] - x[a],
      acy = y[c] - y[a];
    const area = abx * acy - aby * acx;
    if (Math.abs(area) < 1e-6) continue;
    const z = neutral[a * 3 + 1],
      dzb = neutral[b * 3 + 1] - z,
      dzc = neutral[c * 3 + 1] - z;
    const left = Math.ceil(Math.min(x[a], x[b], x[c])),
      right = Math.floor(Math.max(x[a], x[b], x[c]));
    const top = Math.ceil(Math.min(y[a], y[b], y[c])),
      bottom = Math.floor(Math.max(y[a], y[b], y[c]));
    remaining -= Math.max(0, right - left + 1) * Math.max(0, bottom - top + 1);
    if (remaining < 0) break;
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const dx = col - x[a],
          dy = row - y[a];
        const wb = (dx * acy - dy * acx) / area,
          wc = (abx * dy - aby * dx) / area;
        if (wb < 0 || wc < 0 || wb + wc > 1) continue;
        const cell = row * size + col,
          depth = Math.round(z + wb * dzb + wc * dzc);
        tile.front[cell] = Math.max(tile.front[cell], depth);
        tile.rear[cell] = Math.min(tile.rear[cell], depth);
      }
    }
  }
  for (let i = 0; i < count; i++) {
    const j = i * 8,
      tile = tiles[attributes[j + 6]];
    if (!tile) continue;
    const cell = Math.round(x[i]) + size * Math.round(y[i]);
    let near = tile.front[cell],
      far = tile.rear[cell];
    for (const neighbor of [cell - 1, cell + 1, cell - size, cell + size]) {
      near = Math.max(near, tile.front[neighbor]);
      far = Math.min(far, tile.rear[neighbor]);
    }
    if (attributes[j + 6] === 0 && attributes[j + 7] === 1) {
      // Reuse the fractional part of the head's hit-zone attribute for cavity
      // occlusion. The integer zone stays intact, including in the pick pass.
      attributes[j + 7] +=
        0.5 * mouthCavity(neutral[i * 3], neutral[i * 3 + 1], neutral[i * 3 + 2], near);
    }
    const thickness = near - far;
    // Neutral coordinates are in 0.1 mm units. Keep the artist's normal blend
    // on thin/edge-on surfaces when the two depth samples cannot separate them.
    if (thickness < 50) continue;
    const depth = (near - neutral[i * 3 + 1]) / thickness;
    const t = Math.max(0, Math.min(1, (depth - 0.28) / 0.44));
    const visibility = t * t * (3 - 2 * t);
    const confidence = Math.min(1, (thickness - 50) / 180);
    attributes[j + 4] += confidence * (visibility - attributes[j + 4]);
  }
}

// SPDX-License-Identifier: GPL-3.0-only
// A QR reader can accept a dark cross inside the payload as the third corner,
// especially on a small, pixelated monitor. Prefer a standard mask without
// these crosses. Never modify the invitation, modules or error correction bits.
function misleadingCrosses({ size, data: pixels }) {
  // Keep the white border while inspecting runs near an edge. A horizontal
  // sample must not wrap into the next row of the encoded matrix.
  const stride = size + 8;
  const data = new Uint8Array(stride * stride);
  for (let y = 0; y < size; y++)
    data.set(pixels.subarray(y * size, (y + 1) * size), (y + 4) * stride + 4);

  // On each side of a dark centre, look for a light gap and a narrow dark rim.
  // A single cell in each ring most closely matches a real finder pattern.
  function rim(start, step) {
    let light = 1;
    let dark = 1;
    while (light < 3 && !data[start + step * light]) light++;
    while (dark < 3 && data[start + step * (light + dark)]) dark++;
    if (light > 2 || dark > 2) return 0;
    return light === 1 && dark === 1 ? 10 : 1;
  }
  function axis(center, step) {
    let left = 1;
    let right = 1;
    while (left <= 3 && data[center - step * left]) left++;
    while (right <= 3 && data[center + step * right]) right++;
    if (Math.abs(left - right) > 1 || left + right < 3 || left + right > 6) return 0;
    return rim(center - step * left, -step) * rim(center + step * right, step);
  }

  let sum = 0;
  for (let y = 3; y < size - 3; y++) {
    for (let x = 3; x < size - 3; x++) {
      if ((y <= 7 && (x <= 7 || x >= size - 8)) || (x <= 7 && y >= size - 8)) continue;
      const i = (y + 4) * stride + x + 4;
      if (!data[i]) continue;
      const horizontal = axis(i, 1);
      if (horizontal) sum += horizontal * axis(i, stride);
    }
  }
  return sum;
}

export function pairingQrOptions(qr, invitation) {
  // Version 10 is 57 modules wide. The four-module quiet zone at each edge
  // gives exactly 4/5/6 pixels per module at 100/125/150 percent UI scaling.
  const options = { type: 'png', version: 10, errorCorrectionLevel: 'M', margin: 4, scale: 8 };
  const initial = qr.create(invitation, options);
  let mask = initial.maskPattern;
  let min = misleadingCrosses(initial.modules);
  for (const maskPattern of [3, 0, 1, 4, 7, 5, 6, 2]) {
    if (!min) break;
    if (initial.maskPattern === maskPattern) continue;
    const candidate = qr.create(invitation, { ...options, maskPattern });
    const score = misleadingCrosses(candidate.modules);
    if (score < min) {
      min = score;
      mask = maskPattern;
    }
  }
  return { ...options, maskPattern: mask };
}

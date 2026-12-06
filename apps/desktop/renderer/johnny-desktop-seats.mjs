// SPDX-License-Identifier: GPL-3.0-only
// Landmarks and motion envelopes measured on the square desktop projection.
export const johnnySeatCanvas = 1254;
// Floor docking reserves room for the guitar across both playing styles.
export const johnnyFloorGuitarBounds = Object.freeze({ x: 408, y: 622, width: 720, height: 545 });
export const johnnyDesktopSeats = Object.freeze({
  'pose-sit-floor': {
    clip: 'sit-floor',
    pose: 'sit_floor',
    label: 'Sitting on the floor',
    anchor: { name: 'ground', x: 695, y: 1167 },
    visibleBounds: { x: 447, y: 626, width: 496, height: 541 },
    head: { x: 727, y: 728, crown: 626 },
  },
  'pose-sit-edge': {
    clip: 'sit-edge',
    pose: 'sit_edge',
    label: 'Lying on a window edge',
    anchor: { name: 'seat', x: 633, y: 795 },
    visibleBounds: { x: 79, y: 468, width: 1107, height: 328 },
    head: { x: 1075, y: 660, crown: 615 },
  },
});

export function johnnyDesktopSeat(frameId) {
  return Object.hasOwn(johnnyDesktopSeats, frameId) ? johnnyDesktopSeats[frameId] : null;
}

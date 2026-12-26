// SPDX-License-Identifier: GPL-3.0-only
import { avatarPoseSegments, avatarPoseSwing } from '../avatar-pose-motion.mjs';

const spriteSize = 1254;

/** Paint the original silhouette and its articulated cuts with one shared pose clock. */
export function drawAvatarSway(ctx, source, pose, time, size, rig = 'capri', geometry) {
  const segments = avatarPoseSegments(pose, rig, geometry);
  if (!segments.length) {
    ctx.drawImage(source, 0, 0, size, size);
    return;
  }
  ctx.save();
  ctx.scale(size / spriteSize, size / spriteSize);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, spriteSize, spriteSize);
  for (const {
    bounds: [left, top, right, bottom],
  } of segments)
    ctx.rect(left, top, right - left, bottom - top);
  ctx.clip('evenodd');
  ctx.drawImage(source, 0, 0);
  ctx.restore();
  for (const segment of segments) {
    const {
      pivot: [x, y],
      bounds: [left, top, right, bottom],
    } = segment;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((avatarPoseSwing(time, segment) * Math.PI) / 180);
    ctx.translate(-x, -y);
    ctx.drawImage(
      source,
      left,
      top - 5,
      right - left,
      bottom - top + 5,
      left,
      top - 5,
      right - left,
      bottom - top + 5,
    );
    ctx.restore();
  }
  ctx.restore();
}

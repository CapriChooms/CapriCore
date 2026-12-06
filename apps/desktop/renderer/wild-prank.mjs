// SPDX-License-Identifier: GPL-3.0-only
import { withArtKey } from './avatar-colors.mjs';

export function playWildPrankEffect(prank, { anchorX, anchorY, dx, dy, variant, duration }) {
  for (const [name, value] of Object.entries({ x: anchorX, y: anchorY, dx, dy }))
    prank.style.setProperty('--' + name, value + 'px');
  prank.style.setProperty('--flip', dx > 0 ? -1 : 1);
  prank.style.setProperty('--duration', duration + 'ms');
  prank.dataset.variant = variant;
  return true;
}

const desktopPrank = globalThis.document?.getElementById('prank');
if (desktopPrank)
  globalThis.playWildPrank = async (options) => {
    const avatar = desktopPrank.querySelector('.avatar');
    avatar.hidden = options.cursorOnly === true;
    if (!avatar.hidden) {
      const image = avatar.querySelector('img');
      image.src = withArtKey('/sprite.png', options.artKey);
      await image.decode();
    }
    return playWildPrankEffect(desktopPrank, options);
  };

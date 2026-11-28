// SPDX-License-Identifier: GPL-3.0-only
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import { parentPort } from 'node:worker_threads';
import { artKeyColors, recolorAtlas, recolorSprite } from '../renderer/avatar-colors.mjs';

const celEntries = Array.from({ length: 6 }, (_, index) => [
  (index % 3) * 512,
  Math.floor(index / 3) * 512,
  0,
  0,
  512,
  512,
]);

// Registered interior points of matte hair islands that a raised arm or an
// altered intro silhouette separates from the textured hair. These use the
// body ink and need their own registration, independently of the palette.
const celHairSeeds = {
  'hang-pullup': {
    1: [[330, 93]],
    2: [
      [169, 131],
      [212, 159],
    ],
    3: [
      [266, 95],
      [336, 58],
    ],
    4: [
      [339, 87],
      [209, 173],
    ],
  },
  'hang-pullup-breakdowns': {
    0: [[230, 69]],
    1: [[340, 90]],
    2: [[162, 153]],
    3: [
      [269, 104],
      [199, 91],
    ],
    4: [[204, 176]],
  },
  'hang-catch-breakdowns': { 0: [[335, 74]] },
  'hang-wrist-scan': { 2: [[290, 128]] },
  'ledge-keytar': { 2: [[321, 99]] },
};
const introHairSeeds = {
  '/intro/03-arrival.png': [
    [1061, 99],
    [951, 453],
    [1028, 418],
  ],
  '/intro/04-landing.png': [[980, 810]],
  '/intro/05-greeting.png': [[991, 465]],
};
let queue = Promise.resolve();
parentPort.on('message', ({ id, file, pathname, key }) => {
  queue = queue.then(async () => {
    try {
      const source = await loadImage(await readFile(file));
      const { width, height } = source;
      if (!width || !height || width * height > 6_000_000) throw Error('Invalid avatar dimensions');
      const canvas = createCanvas(width, height);
      const context = canvas.getContext('2d');
      context.drawImage(source, 0, 0);
      const pixels = context.getImageData(0, 0, width, height);
      const colors = artKeyColors(key);
      if (pathname.startsWith('/avatar-face-')) {
        const entries = JSON.parse(await readFile(file.replace(/\.png$/, '.json'), 'utf8'));
        recolorAtlas(pixels.data, width, height, entries, colors);
      } else if (pathname.startsWith('/hanging-cels/')) {
        const id = pathname.slice('/hanging-cels/'.length, -'.webp'.length);
        recolorAtlas(pixels.data, width, height, celEntries, colors, {
          cropEdges: false,
          hairSeeds: celHairSeeds[id],
        });
      } else {
        recolorSprite(pixels.data, width, height, colors, { hairSeeds: introHairSeeds[pathname] });
      }
      context.putImageData(pixels, 0, 0);
      const bytes = Uint8Array.from(await canvas.encode('png'));
      parentPort.postMessage({ id, bytes }, [bytes.buffer]);
    } catch {
      parentPort.postMessage({ id });
    }
  });
});

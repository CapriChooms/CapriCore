// SPDX-License-Identifier: GPL-3.0-only
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { AvatarRecolor } from '../apps/desktop/main/avatar-recolor.mjs';
import { resourceResponse } from '../apps/desktop/main/protocol.mjs';
import { withArtKey } from '../apps/desktop/renderer/avatar-colors.mjs';
import { root } from '../packages/runtime/src/host/paths.mjs';
import { needsArtwork } from './artwork.mjs';

test(
  'avatar resource requests isolate concurrent palettes and preserve the default WebP',
  { skip: needsArtwork('assets/default/hanging-cels/hang-catch.webp') },
  async () => {
    const avatarRecolor = new AvatarRecolor();
    const pathname = '/hanging-cels/hang-catch.webp';
    const file = path.join(root, 'assets/default', pathname.slice(1));
    const resources = new Map([[pathname, { file, type: 'image/webp', asyncRead: true }]]);
    const first = '27e6e8ffc44ce253ff';
    const second = 'e8f254f16f27d852fd';
    const url = 'capri://desktop' + pathname;
    const request = (value) => resourceResponse(new Request(value), resources, { avatarRecolor });
    const [a, b, same] = await Promise.all([
      avatarRecolor.image(file, pathname, first),
      avatarRecolor.image(file, pathname, second),
      avatarRecolor.image(file, pathname, first),
    ]);
    assert.equal(a, same);
    assert.notDeepEqual(a, b);
    const tinted = await request(withArtKey(url, second));
    assert.equal(tinted.headers.get('content-type'), 'image/png');
    assert.deepEqual(new Uint8Array(await tinted.arrayBuffer()), b);
    assert.equal((await request(url)).headers.get('content-type'), 'image/webp');
    assert.equal((await request(url + '?c=' + first + '&other=1')).status, 404);
    assert.equal((await request('capri://desktop/index.html?c=' + first)).status, 404);
  },
);

test(
  'recolored atlas output obeys the encoded cache byte limit',
  { skip: needsArtwork('assets/default/capri-face-poses.png') },
  async () => {
    const avatarRecolor = new AvatarRecolor({ maximumBytes: 1024 });
    const file = path.join(root, 'assets/default/capri-face-poses.png');
    const tinted = await avatarRecolor.image(file, '/avatar-face-poses.png', '27e6e8ffc44ce253ff');
    assert(tinted.byteLength > 1024);
    assert.equal(avatarRecolor.cache.size, 0);
    assert.equal(avatarRecolor.bytes, 0);
  },
);

test(
  'matte hair exposed by the ledge animation uses the hair color',
  { skip: needsArtwork('assets/default/hanging-cels/hang-pullup-breakdowns.webp') },
  async () => {
    const avatarRecolor = new AvatarRecolor();
    const pathname = '/hanging-cels/hang-pullup-breakdowns.webp';
    const file = path.join(root, 'assets/default', pathname.slice(1));
    const png = await avatarRecolor.image(file, pathname, '27e6e8ffc44ce253ff');
    const image = await loadImage(Buffer.from(png));
    const canvas = createCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const [red, green, blue, alpha] = context.getImageData(230, 69, 1, 1).data;
    assert(alpha > 230 && blue > red && red > 2 * green);
  },
);

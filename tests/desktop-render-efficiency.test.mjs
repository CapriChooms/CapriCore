// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { AvatarMouthLayer } from '../apps/desktop/renderer/avatar-mouth.mjs';
import { CRTScreen } from '../apps/desktop/renderer/crt-screen.mjs';
import { SignalFX } from '../apps/desktop/renderer/signal-fx.mjs';
import { MemoryHUD } from '../apps/desktop/renderer/memory-hud.mjs';

function canvas() {
  const context = { clearRect() {}, drawImage() {} };
  return { dataset: {}, style: {}, getContext: () => context, setAttribute() {} };
}

test('held facial poses keep the texture, while eyes, speech and pose changes invalidate it', (t) => {
  globalThis.document = { createElement: canvas };
  t.after(() => delete globalThis.document);
  const sprite = { complete: true, naturalWidth: 1254, currentSrc: 'neutral.png', after() {} };
  const layer = new AvatarMouthLayer(sprite);
  const patch = { bounds: [20, 40, 100, 120], paint: t.mock.fn() };
  layer.rigKey = '';
  layer.rig = () => patch;
  const sample = (ms, shape = 'closed', id = 'neutral') => {
    layer.update(sprite, shape, id, 'neutral', { id: 'blink', start: 0 }, ms);
    return layer.image(sprite).avatarTextureRegion;
  };
  const first = sample(0);
  assert.deepEqual(first, { x: 20, y: 40, width: 100, height: 120 });
  assert.equal(sample(150), first);
  assert.equal(patch.paint.mock.callCount(), 1);
  assert.equal(sample(500), first);
  assert.equal(sample(500, 'wide'), first);
  assert.equal(patch.paint.mock.callCount(), 3);
  const next = sample(500, 'wide', 'happy');
  assert.notEqual(next, first);
  sprite.currentSrc = 'other.png';
  assert.notEqual(sample(500, 'wide', 'happy'), next);
  assert.equal(patch.paint.mock.callCount(), 5);
  layer.dispose();
});

test('CRT patches only a matching base and recovers a rejected patch on the same frame', (t) => {
  globalThis.document = { createElement: canvas };
  t.after(() => delete globalThis.document);
  const gl = {
    NO_ERROR: 0,
    getError: t.mock.fn(() => 0),
    texImage2D: t.mock.fn(),
    texSubImage2D: t.mock.fn(),
  };
  const image = { avatarTextureRegion: { x: 12, y: 34, width: 80, height: 60 } };
  const crt = Object.assign(Object.create(CRTScreen.prototype), {
    gl,
    sprite: { src: 'avatar' },
    partialUploads: true,
  });
  crt.upload(image);
  assert.equal(gl.texImage2D.mock.callCount(), 1);
  crt.textureImage = image;
  crt.source = crt.sprite.src;
  crt.upload(image);
  const args = gl.texSubImage2D.mock.calls[0].arguments;
  assert.deepEqual(args.slice(2, 4), [12, 34]);
  assert.equal(args.at(-1).width, 80);
  assert.equal(args.at(-1).height, 60);
  image.avatarTextureRegion = { ...image.avatarTextureRegion };
  crt.upload(image);
  assert.equal(gl.texImage2D.mock.callCount(), 2);
  gl.getError.mock.mockImplementationOnce(() => 1282);
  assert.equal(crt.upload(image), 0);
  assert.equal(gl.texImage2D.mock.callCount(), 3);
  crt.upload(image);
  assert.equal(gl.texSubImage2D.mock.callCount(), 2);
  assert.equal(gl.texImage2D.mock.callCount(), 4);
});

test('effect layers release idle pixels once and resume with the current size and transform', (t) => {
  globalThis.innerWidth = 480;
  globalThis.innerHeight = 660;
  t.after(() => {
    delete globalThis.innerWidth;
    delete globalThis.innerHeight;
  });
  const fx = Object.create(SignalFX.prototype);
  const ctx = {
    canvas: {},
    clearRect: t.mock.fn(),
    resetTransform() {},
    setTransform: t.mock.fn(),
  };
  const origin = { x: 4, y: -2 };
  fx.prepareLayer(ctx, true, origin, 1);
  fx.prepareLayer(ctx, true, origin, 1);
  assert.equal(ctx.clearRect.mock.callCount(), 1);
  fx.prepareLayer(ctx, false, null, 1);
  fx.prepareLayer(ctx, false, null, 1);
  assert.deepEqual(ctx.canvas, { width: 1, height: 1 });
  assert.equal(ctx.clearRect.mock.callCount(), 1);
  globalThis.innerWidth = 400;
  fx.prepareLayer(ctx, true, origin, 1.25);
  assert.deepEqual(ctx.canvas, { width: 500, height: 825 });
  assert.deepEqual(ctx.setTransform.mock.calls.at(-1).arguments, [1.25, 0, 0, 1.25, -5, 2.5]);
});

test('graph mode skips compact cards but keeps the last-request context indicator live', (t) => {
  const label = {};
  const hud = Object.assign(Object.create(MemoryHUD.prototype), {
    ui: { language: 'en', text: (s) => s },
    display: { graphs: ['cpu'], meters: [] },
    contextButton: { dataset: {}, setAttribute() {}, querySelector: () => label },
    drawMeters: t.mock.fn(),
  });
  const sample = { context: { source: 'last-request', usedTokens: 26, totalTokens: 100 } };
  hud.draw(sample, {});
  assert.equal(label.textContent, '26%');
  assert.equal(hud.drawMeters.mock.callCount(), 0);
  hud.display = { graphs: [], meters: ['cpu'] };
  hud.draw(sample, {});
  assert.equal(hud.drawMeters.mock.callCount(), 1);
});

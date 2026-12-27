// SPDX-License-Identifier: GPL-3.0-only
import { CAMERA_BACKGROUND_COLOR, CAMERA_HEIGHT, CAMERA_WIDTH } from '../call-camera-protocol.mjs';

export function cameraBackgroundDraftFor(saved, next) {
  const { color = CAMERA_BACKGROUND_COLOR, imageRevision = null } = saved ?? {};
  // On restart the first restored image has revision zero.
  return imageRevision === null && !next.image && next.color === color ? undefined : next;
}

async function bitmap(bytes) {
  if (!bytes) return null;
  try {
    return await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  } catch {
    return null;
  }
}

// Compose drafts in Settings. No uncommitted background ever travels to the
// companion, the detached renderer or the virtual camera device.
export class CameraPreview {
  active = false;
  generation = 0;
  sequence = 0;

  constructor(canvas, api) {
    canvas.width = CAMERA_WIDTH;
    canvas.height = CAMERA_HEIGHT;
    this.context = canvas.getContext('2d');
    this.api = api;
  }

  update(visible, selection = {}) {
    if (this.active !== visible) {
      this.active = visible;
      this.sequence++;
      this.generation++;
      this.ready = this.api.setCameraPreview(visible).catch(() => false);
      if (!visible) {
        this.image?.close();
        this.sprite?.close();
        this.sprite = this.image = this.source = null;
        this.context?.clearRect(0, 0, CAMERA_WIDTH, CAMERA_HEIGHT);
      }
    }
    if (!visible) return;
    this.color = selection.color ?? CAMERA_BACKGROUND_COLOR;
    const source = selection.image ?? selection.imageRevision ?? null;
    if (this.source !== source) {
      this.source = source;
      this.image?.close();
      this.image = null;
      this.generation++;
      if (source !== null) void this.load(source, this.generation);
    }
    this.draw();
  }

  async load(source, generation) {
    let bytes = source;
    if (typeof source === 'number') {
      if (!(await this.ready) || generation !== this.generation) return;
      bytes = await this.api.callCameraBackgroundImage(source).catch(() => null);
    }
    const image = await bitmap(bytes);
    if (!image) return;
    if (generation !== this.generation) return image.close();
    this.image = image;
    this.draw();
  }

  async frame(bytes) {
    if (!this.active) return;
    const sequence = ++this.sequence;
    const sprite = await bitmap(bytes);
    if (!sprite) return;
    if (sequence !== this.sequence) return sprite.close();
    this.sprite?.close();
    this.sprite = sprite;
    this.draw();
  }

  draw() {
    const context = this.context;
    if (!context || !this.active || !this.sprite) return;
    context.fillStyle = this.color;
    context.fillRect(0, 0, CAMERA_WIDTH, CAMERA_HEIGHT);
    if (this.image) context.drawImage(this.image, 0, 0);
    context.drawImage(this.sprite, 0, 0);
  }
}

export async function cameraBackgroundPng(file) {
  const invalid = 'Choose a valid PNG or JPEG image up to 12 MB.';
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 12 * 1024 * 1024)
    throw new Error(invalid);
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = CAMERA_WIDTH;
    canvas.height = CAMERA_HEIGHT;
    const scale = Math.max(CAMERA_WIDTH / bitmap.width, CAMERA_HEIGHT / bitmap.height);
    const width = bitmap.width * scale;
    const height = bitmap.height * scale;
    canvas
      .getContext('2d')
      .drawImage(bitmap, (CAMERA_WIDTH - width) / 2, (CAMERA_HEIGHT - height) / 2, width, height);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    return new Uint8Array(await png.arrayBuffer());
  } catch {
    throw new Error(invalid);
  } finally {
    bitmap?.close();
  }
}

// SPDX-License-Identifier: GPL-3.0-only
import { drawSantaHat } from './new-year/santa.mjs';
import { loadAvatarGestureFaces } from './avatar-face-rig.mjs';

const waveAsset = 'capri://desktop/capri-wave.webp';
const mannequinWaveAsset = 'capri://desktop/mannequin-wave.webp';
const canvasSize = 627;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function recolorFrame(worker, frame, key, signal) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.onmessage = worker.onerror = null;
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => {
      cleanup();
      if (data) resolve(data);
      else reject(new Error('Wave frame could not be recolored'));
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error('Wave color worker stopped'));
    };
    try {
      worker.postMessage({ frame, key, size: canvasSize }, [frame]);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export class AvatarWave {
  constructor(
    parent,
    { canPlay, getArtKey = () => '', isMannequin = () => false, onChange = () => {} },
  ) {
    Object.assign(this, { parent, canPlay, getArtKey, isMannequin, onChange });
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'avatar-wave';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.width = this.canvas.height = 1;
    this.canvas.hidden = true;
    parent.append(this.canvas);
    const stopIfHidden = () => {
      if (document.hidden || this.motion.matches) this.stop();
    };
    document.addEventListener('visibilitychange', stopIfHidden);
    this.motion.addEventListener('change', stopIfHidden);
  }

  get image() {
    return this.canvas.hidden ? null : this.canvas;
  }

  available() {
    return !this.motion.matches && !document.hidden && this.canPlay();
  }

  stop() {
    const run = this.run;
    if (!run) return;
    this.run = null;
    run.controller.abort();
    run.decoder?.close();
    run.worker?.terminate();
    if (!this.image) return;
    this.canvas.hidden = true;
    this.canvas.width = this.canvas.height = 1;
    delete this.parent.dataset.avatarWaving;
    this.onChange();
  }

  async play({ shouldLoop = () => false } = {}) {
    if (this.run || !this.available() || !globalThis.ImageDecoder) return false;
    const run = (this.run = { controller: new AbortController() });
    const current = () => this.run === run && this.available();
    const mannequin = this.isMannequin();
    const key = mannequin ? '' : this.getArtKey();
    try {
      const [response, drawFace] = await Promise.all([
        fetch(mannequin ? mannequinWaveAsset : waveAsset, { signal: run.controller.signal }),
        mannequin ? null : loadAvatarGestureFaces(key).catch(() => null),
      ]);
      if (!response.ok) throw new Error('Wave artwork unavailable');
      const data = await response.arrayBuffer();
      if (!current()) return false;
      const decoder = (run.decoder = new ImageDecoder({
        type: 'image/webp',
        data,
        preferAnimation: true,
      }));
      await decoder.tracks.ready;
      const count = decoder.tracks.selectedTrack?.frameCount;
      if (!count) return false;
      const context = this.canvas.getContext('2d');
      this.canvas.width = this.canvas.height = canvasSize;
      let started, end;
      do {
        for (let frameIndex = 0; frameIndex < count && current(); frameIndex++) {
          const { image } = await decoder.decode({ frameIndex });
          let bitmap;
          try {
            const timestamp = image.timestamp / 1000;
            const duration = image.duration / 1000;
            if (started !== undefined) {
              end = started + timestamp + duration;
              // Skip expired frames before sending them to the recoloring worker.
              // This keeps late work from blocking the next visible part of the wave.
              if (frameIndex < count - 1 && performance.now() >= end) continue;
            }
            if (key) {
              run.worker ??= new Worker(
                new URL('./avatar-wave-color-worker.mjs', import.meta.url),
                {
                  type: 'module',
                },
              );
              bitmap = await recolorFrame(run.worker, image, key, run.controller.signal);
            } else bitmap = image;
            started ??= performance.now();
            end = started + timestamp + duration;
            const delay = started + timestamp - performance.now();
            if (delay > 0) await wait(delay);
            if (!current()) return false;
            context.clearRect(0, 0, this.canvas.width, this.canvas.height);
            context.drawImage(bitmap, 0, 0, this.canvas.width, this.canvas.height);
            drawFace?.(context, 'wave:' + frameIndex, canvasSize);
            if (!mannequin) drawSantaHat(context, 'wave:' + frameIndex, canvasSize);
            this.canvas.avatarTextureRevision = frameIndex;
            if (this.canvas.hidden) {
              this.canvas.hidden = false;
              this.parent.dataset.avatarWaving = 'true';
              this.onChange();
            }
          } finally {
            if (bitmap && bitmap !== image) bitmap.close();
            image.close();
          }
        }
        if (current() && end > performance.now()) await wait(end - performance.now());
        started = end;
      } while (current() && shouldLoop());
      return current();
    } catch (error) {
      if (!run.controller.signal.aborted) console.warn('Capri wave could not play:', error);
      return false;
    } finally {
      if (this.run === run) this.stop();
    }
  }
}

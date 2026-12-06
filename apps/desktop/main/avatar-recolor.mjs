// SPDX-License-Identifier: GPL-3.0-only
import { Worker } from 'node:worker_threads';

export class AvatarRecolor {
  constructor({ maximumBytes = 32 * 1024 ** 2 } = {}) {
    this.maximumBytes = maximumBytes;
    this.bytes = 0;
    this.cache = new Map();
    this.pending = new Map();
  }

  async clear() {
    clearTimeout(this.idleTimer);
    const worker = this.worker;
    this.worker = null;
    for (const request of this.pending.values())
      request.reject(new Error('Avatar artwork changed'));
    this.pending.clear();
    this.cache.clear();
    this.bytes = 0;
    if (worker) await worker.terminate().catch(() => {});
  }

  start() {
    const worker = new Worker(new URL('./avatar-recolor-worker.mjs', import.meta.url));
    this.worker = worker;
    worker.on('message', ({ id, bytes }) => {
      const request = this.pending.get(id);
      if (!request) return;
      this.pending.delete(id);
      this.releaseWhenIdle(worker);
      if (!bytes) {
        request.reject(new Error('Could not recolor avatar artwork'));
        return;
      }
      if (bytes.byteLength <= this.maximumBytes) {
        this.cache.set(id, bytes);
        this.bytes += bytes.byteLength;
        while (this.bytes > this.maximumBytes || this.cache.size > 96) {
          const first = this.cache.keys().next().value;
          this.bytes -= this.cache.get(first).byteLength;
          this.cache.delete(first);
        }
      }
      request.resolve(bytes);
    });
    const stop = () => {
      if (this.worker !== worker) return;
      clearTimeout(this.idleTimer);
      this.worker = null;
      for (const request of this.pending.values())
        request.reject(new Error('Avatar worker stopped'));
      this.pending.clear();
    };
    worker.on('error', stop);
    worker.on('exit', stop);
    return worker;
  }

  releaseWhenIdle(worker) {
    if (this.pending.size) return;
    worker.unref();
    this.idleTimer = setTimeout(() => {
      if (this.worker !== worker || this.pending.size) return;
      this.worker = null;
      void worker.terminate().catch(() => {});
    }, 15000).unref();
  }

  async image(file, pathname, key) {
    const id = pathname + '?' + key;
    const cached = this.cache.get(id);
    if (cached) {
      this.cache.delete(id);
      this.cache.set(id, cached);
      return cached;
    }
    const waiting = this.pending.get(id);
    if (waiting) return waiting.promise;
    if (this.pending.size >= 128) throw new Error('Avatar worker is busy');
    const worker = this.worker ?? this.start();
    const request = Promise.withResolvers();
    clearTimeout(this.idleTimer);
    this.pending.set(id, request);
    worker.ref();
    try {
      worker.postMessage({ id, file, pathname, key });
    } catch (error) {
      this.pending.delete(id);
      this.releaseWhenIdle(worker);
      request.reject(error);
    }
    return request.promise;
  }
}

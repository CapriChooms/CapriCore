// SPDX-License-Identifier: GPL-3.0-only
import { sameWindow, realtimeError } from './instant.mjs';
import { pageId } from './surfaces.mjs';
import { awaitRead } from './model-response.mjs';

const columns = 12,
  rows = 8;
const whole = () => Array.from({ length: columns * rows }, (_, i) => i);
export function changedTiles(a, b) {
  if (
    !a?.bgra ||
    !b?.bgra ||
    a.width !== b.width ||
    a.height !== b.height ||
    ['x', 'y', 'width', 'height'].some((k) => a.bounds[k] !== b.bounds[k])
  )
    return whole();
  const { width: w, height: h } = a,
    changed = [];
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < columns; tx++) {
      let different = 0;
      const endX = Math.floor(((tx + 1) * w) / columns),
        endY = Math.floor(((ty + 1) * h) / rows);
      for (let y = Math.floor((ty * h) / rows); y < endY && different < 5; y += 2) {
        for (let x = Math.floor((tx * w) / columns); x < endX && different < 5; x += 2) {
          const i = (y * w + x) * 4;
          if (
            Math.abs(a.bgra[i] - b.bgra[i]) +
              Math.abs(a.bgra[i + 1] - b.bgra[i + 1]) +
              Math.abs(a.bgra[i + 2] - b.bgra[i + 2]) >
            54
          )
            different++;
        }
      }
      if (different >= 5) changed.push(ty * columns + tx);
    }
  }
  return changed;
}

export function changedControls(frame, tiles, controls) {
  if (!frame || !tiles.length) return [];
  const { x, y, width, height } = frame.bounds;
  const w = width / columns,
    h = height / rows;
  return controls
    .filter((control) =>
      tiles.some((tile) => {
        const left = x + (tile % columns) * w,
          top = y + Math.floor(tile / columns) * h;
        return (
          control.x < left + w &&
          control.x + control.width > left &&
          control.y < top + h &&
          control.y + control.height > top
        );
      }),
    )
    .map((c) => c.id);
}

// A single sampler, no queued frame backlog. Native reads continue during
// inference. A post-input check never consumes a sample started before input.
export class WindowObserver {
  constructor({
    binding,
    reader,
    capture,
    preview = () => true,
    turnSignal,
    signal,
    checkForeground,
    onFault,
    onChange = () => {},
    now = Date.now,
  }) {
    Object.assign(this, {
      binding,
      reader,
      capture,
      preview,
      turnSignal,
      signal,
      checkForeground,
      onFault,
      onChange,
      now,
    });
    this.sequence = 0;
    this.revision = 0;
    this.idle = 0;
    this.counts = { samples: 0, redraws: 0, skipped: 0, missing: 0, targeted: 0 };
    this.abort = () => this.close();
    signal.addEventListener('abort', this.abort, { once: true });
  }
  check() {
    this.signal.throwIfAborted();
    if (this.closed) throw realtimeError('COMPUTER_TARGET_STALE');
  }
  // An observer can outlive a spoken turn (guidance, pending reviews).
  // Bind each read to the turn that requested it, never a later one.
  readSignal() {
    const turn = this.turnSignal?.();
    return turn ? AbortSignal.any([this.signal, turn]) : this.signal;
  }
  async start() {
    const first = await this.read({ force: true });
    this.schedule();
    return first;
  }
  schedule() {
    if (this.closed || this.writing) return;
    clearTimeout(this.timer);
    const interval = this.idle > 8 ? 1200 : this.idle > 2 ? 540 : 180;
    this.timer = setTimeout(async () => {
      try {
        await this.read({ poll: true });
        this.schedule();
      } catch (error) {
        if (!this.closed && !this.turnSignal?.()?.aborted) this.onFault(error);
      }
    }, interval);
    this.timer.unref?.();
  }
  // The writer performs a fresh native preflight. Do not start a speculative
  // UIA traversal between that check and the result read.
  beginWrite() {
    this.writing = true;
    clearTimeout(this.timer);
  }
  endWrite() {
    this.writing = false;
    this.schedule();
  }
  async read({ force = false, poll = false, invoked } = {}) {
    this.check();
    if (this.pending) {
      const inFlight = this.pending;
      const result = await awaitRead(this.readSignal(), () => inFlight);
      this.check();
      if (!force && !result?.targeted) return result;
      return this.read({ force, poll, invoked });
    }
    const last = this.current;
    if (!poll && !force && last && !last.used && this.now() - last.at < 380) return last;
    const pending = this.sample(force, this.readSignal(), invoked);
    this.pending = pending;
    try {
      return await pending;
    } finally {
      if (this.pending === pending) this.pending = null;
    }
  }
  // A probe is a single-use answer about an already resolved field. It
  // never replaces the sampler's tree, supplies a frame or discovers targets.
  async readTarget(field) {
    this.check();
    if (
      !this.reader.target ||
      !field?.probe ||
      !['Button', 'Edit'].includes(field.role) ||
      this.pending ||
      !this.current?.foreground ||
      this.current.sensitive ||
      this.current.truncated ||
      !this.current.controls.some((c) => c.probe && c.id === field.id && c.role === field.role)
    )
      return this.read({ force: true });
    const pending = this.probe(field, this.readSignal());
    this.pending = pending;
    try {
      return await pending;
    } finally {
      if (this.pending === pending) this.pending = null;
    }
  }
  async probe(field, signal) {
    const view = await awaitRead(signal, () => this.reader.target(field));
    if (this.checkForeground) await awaitRead(signal, this.checkForeground);
    this.check();
    if (
      !sameWindow(view, this.binding) ||
      view.stamp !== this.current.stamp ||
      !view.foreground ||
      view.sensitive ||
      view.truncated ||
      (view.targeted &&
        (view.controls.length !== 1 ||
          view.controls[0].id !== field.id ||
          view.controls[0].role !== field.role ||
          view.controls[0].truncated))
    )
      throw realtimeError('COMPUTER_TARGET_STALE');
    if (view.targeted) this.counts.targeted++;
    // Never let an overlapping poll consume even the full fallback sample.
    return { ...view, targeted: true };
  }
  async sample(force, signal, invoked) {
    const previous = this.current;
    const preview = this.capture && this.preview();
    // A forced native verification always needs the tree. The preliminary
    // metadata sample is useful only for polling or binding a preview.
    const metadata = previous && !previous.sensitive && (!force || preview);
    const read = (detail) => awaitRead(signal, () => this.reader.read(detail, invoked));
    let view = await read(metadata ? 'metadata' : 'snapshot');
    this.check();
    if (!sameWindow(view, this.binding)) throw realtimeError('COMPUTER_TARGET_STALE');
    let frame = null;
    if (!view.sensitive && preview) {
      try {
        frame = await awaitRead(signal, () => this.capture(view, signal));
      } catch {
        signal.throwIfAborted();
        this.check();
        this.counts.missing++;
      }
    }
    this.check();
    const tiles = !frame && !previous?.frame ? [] : changedTiles(previous?.frame, frame);
    const changed =
      !previous ||
      previous.stamp !== view.stamp ||
      previous.foreground !== view.foreground ||
      previous.sensitive !== view.sensitive ||
      previous.focusId !== view.focusId ||
      tiles.length > 0;
    const refresh = force || changed || !(this.now() - this.fullAt < 1800);
    if (metadata && refresh && !view.sensitive) {
      const fresh = await read('snapshot');
      this.check();
      if (!sameWindow(fresh, this.binding)) throw realtimeError('COMPUTER_TARGET_STALE');
      if (fresh.stamp !== view.stamp || fresh.sensitive) frame = null;
      view = fresh;
    } else if (metadata && !refresh) {
      // A metadata-only poll carries neither UIA rows nor their document
      // identity. Reuse them as one snapshot, never just the controls.
      for (const key of [
        'controls',
        'documentId',
        'documentKey',
        'loading',
        'truncated',
        'tabStripIncomplete',
      ]) {
        if (Object.hasOwn(previous, key)) view[key] = previous[key];
      }
      this.counts.skipped++;
    }
    if (this.checkForeground) await awaitRead(signal, this.checkForeground);
    this.check();
    if (view.sensitive) {
      view.controls = [];
      frame = null;
    }
    if (refresh) this.fullAt = this.now();
    const samePage = previous && pageId(previous) === pageId(view);
    const mutated =
      changed || !samePage || JSON.stringify(previous?.controls) !== JSON.stringify(view.controls);
    if (mutated) {
      this.revision++;
      this.idle = 0;
      this.counts.redraws++;
    } else this.idle++;
    this.counts.samples++;
    const sample = {
      ...view,
      frame,
      revision: this.revision,
      sequence: ++this.sequence,
      changedIds: changedControls(frame, tiles, view.controls),
    };
    this.previous = !sameWindow(previous, sample) || !samePage || view.sensitive ? null : previous;
    this.current = sample;
    if (mutated) this.onChange(sample);
    return sample;
  }
  // Keep the idle sampler small. Take one detailed frame for a visual question
  // only. Re-read accessibility data after capture, before exposing any pixels.
  async forQuestion(signal, vision, basis) {
    this.check();
    signal.throwIfAborted();
    const current =
      basis &&
      basis === this.current &&
      !this.pending &&
      !basis.used &&
      this.now() >= basis.at &&
      this.now() - basis.at < 380;
    const view = current ? basis : await this.read({ force: true });
    signal.throwIfAborted();
    if (view.sensitive || !vision || !this.capture) return view;
    let frame;
    try {
      frame = await awaitRead(signal, () =>
        this.capture(view, signal, { format: 'png', width: 1536, height: 864 }),
      );
    } catch {
      signal.throwIfAborted();
    }
    this.check();
    signal.throwIfAborted();
    const after = await this.read({ force: true });
    signal.throwIfAborted();
    if (
      pageId(after) !== pageId(view) ||
      after.foreground !== view.foreground ||
      after.sensitive ||
      after.untrustedTitle !== view.untrustedTitle
    )
      throw realtimeError('COMPUTER_TARGET_STALE');
    return frame?.png ? { ...after, frame } : after;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.signal.removeEventListener('abort', this.abort);
    this.reader.close();
    this.current = this.previous = null;
  }
}

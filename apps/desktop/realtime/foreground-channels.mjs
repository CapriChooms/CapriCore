// SPDX-License-Identifier: GPL-3.0-only
import { identity, sameWindow } from './instant.mjs';
import { maxNavigationSteps } from './navigation.mjs';
import { awaitRead } from './model-response.mjs';

// DesktopActions.Input closes after 80 messages. Leave room for a full
// itinerary, including steps that open Find and then enter the query.
const lastReusableWrite = 80 - 2 * maxNavigationSteps;

// Keep the fixed-window Windows helpers briefly between live desktop turns.
// No cached screenshot, focus, control, title, intent, or active permission.
// There is no polling while the user is silent. Only a read may fall back
// to fresh foreground discovery. Never retry a write on a different pipe.
export class ForegroundChannels {
  constructor({ reader, input, signal, valid, now = Date.now, idleMs = 15000 }) {
    Object.assign(this, { reader, input, signal, valid, now, idleMs });
  }
  // Start the window-bound helpers during speech. Discard the discovery
  // result except for its identity. Only acquire() can supply a live view.
  warm(discover) {
    if (this.active || this.starting || this.signal.aborted || !this.valid()) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, this.signal]);
    const pending = Promise.resolve()
      .then(() => {
        if (this.starting === controller && this.valid())
          return awaitRead(signal, () => discover(signal));
      })
      .then((view) => {
        if (
          this.starting !== controller ||
          !view?.foreground ||
          view.sensitive ||
          this.signal.aborted ||
          !this.valid()
        )
          return;
        this.starting = null;
        this.bind(view);
        this.park();
      })
      .catch(() => {
        // Discovery is optional. The command still performs its own read.
      })
      .finally(() => {
        if (this.starting === controller) this.starting = null;
      });
    this.starting = controller;
    return pending;
  }
  // Overlap an in-flight UIA traversal with recognition. Do not retain
  // completed snapshots between commands, even on a very slow decoder.
  prepareRead(observation) {
    const active = this.active;
    if (!active || active.leased || active.pending || !this.valid() || active.reader.closed) return;
    active.pending = Promise.resolve()
      .then(async () => {
        const check = observation && (await observation.pin(this.signal));
        if (this.active !== active || !this.valid()) return null;
        const view = await active.reader.read('instant');
        if (check) await check();
        return view;
      })
      .catch((error) => (error?.code === 'COMPUTER_FOREGROUND_CHANGED' ? { fault: error } : null))
      .finally(() => {
        active.pending = null;
      });
  }
  async acquire(discover, signal, detail = 'instant') {
    signal.throwIfAborted();
    // A speculative identity check cannot supply the actual view. Once
    // the command arrives, a pending warmup would only delay the fresh read.
    this.starting?.abort();
    this.starting = null;
    clearTimeout(this.idle);
    if (!this.valid()) {
      this.close();
      throw new Error('Stopped');
    }
    const active = this.active;
    if (!active) return awaitRead(signal, discover);
    if (
      !active.reader.closed &&
      !active.writer.closed &&
      active.writes <= lastReusableWrite &&
      this.now() - active.started < 540000
    ) {
      try {
        const view = await this.sample(
          active,
          signal,
          () => active.pending ?? active.reader.read(detail),
        );
        if (view?.fault) throw view.fault;
        if (view?.foreground && sameWindow(view, active.binding) && this.valid()) return view;
      } catch (error) {
        signal.throwIfAborted();
        if (error?.code === 'COMPUTER_FOREGROUND_CHANGED') {
          this.close();
          throw error;
        }
      }
    }
    this.close();
    if (!this.valid()) throw new Error('Stopped');
    return awaitRead(signal, discover);
  }
  // The resident pipe belongs to the session, not a single turn. If an
  // utterance interrupts a read, retire the pipe before accepting new work.
  async sample(active, signal, request) {
    try {
      return await awaitRead(signal, request);
    } finally {
      if (signal.aborted && this.active === active) this.close();
    }
  }
  bind(view) {
    if (!this.valid() || !view.foreground || view.sensitive) throw new Error('Target changed');
    if (this.active && sameWindow(view, this.active.binding)) return;
    this.close();
    const options = {
      binding: identity(view),
      signal: this.signal,
      valid: this.valid,
      foregroundOnly: true,
    };
    const reader = this.reader(options);
    try {
      const writer = this.input({ ...options, mode: 'live' });
      this.active = { reader, writer, binding: options.binding, started: this.now(), writes: 0 };
    } catch (error) {
      reader.close();
      throw error;
    }
  }
  async read(detail = 'instant', check, signal = this.signal) {
    const active = this.active;
    if (check && active.shortcut === check) {
      active.shortcut = null;
      await check({ beforeShortcutResult: true });
    }
    const view = await this.sample(active, signal, () => active.reader.read(detail));
    if (check) await check();
    if (active !== this.active || !this.valid() || !sameWindow(view, active.binding))
      throw new Error('Target changed');
    return view;
  }
  // An observer may borrow the resident reader, never its previous sample.
  // A cancelled read must retire the pipe before a new turn can use it.
  borrow(binding) {
    const active = this.active;
    if (!active || active.leased || !sameWindow(binding, active.binding))
      throw new Error('Target changed');
    clearTimeout(this.idle);
    active.leased = true;
    let closed = false;
    const use = (method, ...args) => {
      if (closed || active !== this.active || !this.valid()) throw new Error('Target changed');
      return active.reader[method](...args);
    };
    return {
      read: (detail, invoked) => use('read', detail, invoked),
      ...(active.reader.target && { target: (field) => use('target', field) }),
      close: () => {
        if (closed || this.active !== active) return;
        closed = true;
        active.leased = false;
        if (active.reader.pending || active.writer.pending) this.close();
        else this.park();
      },
    };
  }
  dispatch(command, options, check) {
    const active = this.active;
    if (!active || !this.valid() || !sameWindow(command, active.binding))
      throw new Error('Target changed');
    active.writes++;
    const result = active.writer.dispatch(command, options);
    if (!check || command.action !== 'computer_keys') return result;
    return result.then((reply) => {
      if (active === this.active && reply?.ok) active.shortcut = check;
      return reply;
    });
  }
  park() {
    clearTimeout(this.idle);
    if (!this.active || this.active.leased) return;
    this.active.shortcut = null;
    if (!this.valid() || this.active.reader.closed || this.active.writer.closed)
      return this.close();
    this.idle = setTimeout(() => this.close(), this.idleMs);
    this.idle.unref?.();
  }
  close() {
    this.starting?.abort();
    this.starting = null;
    clearTimeout(this.idle);
    const active = this.active;
    this.active = null;
    active?.reader.close();
    active?.writer.close();
  }
}

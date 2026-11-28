// SPDX-License-Identifier: GPL-3.0-only

function defaultSleep(ms, signal) {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    timer.unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const abortedOutcome = () => ({
  moved: false,
  aborted: true,
  code: 'CAPRI_IDLE_CURSOR_ABORTED',
});

/** Coordinates a single-flight cursor prank preview with a cancellable countdown. */
export class CursorPrankPreview {
  constructor({ sleep = defaultSleep, countdownMs = 3000 } = {}) {
    this.sleep = sleep;
    this.countdownMs = countdownMs;
    this.active = null;
  }

  get running() {
    return Boolean(this.active);
  }

  stop() {
    this.active?.controller.abort();
  }

  async run({
    allowed = () => true,
    registerEscape = () => {},
    unregisterEscape = () => {},
    onCountdown = () => {},
    execute,
  }) {
    if (this.running) return { moved: false, code: 'CAPRI_IDLE_CURSOR_BUSY' };
    const controller = new AbortController();
    const { signal } = controller;
    const run = { controller };
    this.active = run;
    try {
      if (signal.aborted || !allowed()) return abortedOutcome();
      const cancel = () => this.stop();
      try {
        await registerEscape(cancel);
        let remainingMs = Math.max(0, this.countdownMs);
        while (remainingMs > 0) {
          if (signal.aborted || !allowed()) return abortedOutcome();
          onCountdown(Math.ceil(remainingMs / 1000));
          if (signal.aborted || !allowed()) return abortedOutcome();
          const stepMs = Math.min(1000, remainingMs);
          try {
            await this.sleep(stepMs, signal);
          } catch {
            // Abortable sleep implementations may reject when the signal aborts.
          }
          if (signal.aborted || !allowed()) return abortedOutcome();
          remainingMs -= stepMs;
        }
      } finally {
        try {
          unregisterEscape();
        } catch {}
      }
      if (signal.aborted || !allowed()) return abortedOutcome();
      onCountdown(0);
      if (signal.aborted || !allowed()) return abortedOutcome();
      try {
        const outcome = await execute({ signal });
        if (
          signal.aborted ||
          !outcome ||
          typeof outcome !== 'object' ||
          outcome.aborted === true ||
          outcome.code === 'CAPRI_IDLE_CURSOR_CANCELLED'
        )
          return abortedOutcome();
        return outcome;
      } catch {
        return abortedOutcome();
      }
    } finally {
      if (this.active === run) this.active = null;
    }
  }
}

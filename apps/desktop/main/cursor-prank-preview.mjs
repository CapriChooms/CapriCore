// SPDX-License-Identifier: GPL-3.0-only

function defaultSleep(ms, signal) {
  if (ms <= 0) return Promise.resolve(!signal?.aborted);
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(false);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(!signal?.aborted);
    }, ms);
    timer.unref?.();
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class CursorPrankPreview {
  constructor({ sleep, countdownMs = 3000 } = {}) {
    this.sleep = typeof sleep === 'function' ? sleep : defaultSleep;
    this.countdownMs = countdownMs;
    this.controller = null;
  }

  get running() {
    return this.controller !== null;
  }

  stop() {
    this.controller?.abort(new Error('Cursor prank preview stopped.'));
  }

  async run({
    allowed = () => true,
    registerEscape = () => {},
    unregisterEscape = () => {},
    onCountdown = () => {},
    execute,
  } = {}) {
    if (this.running) return { ok: false, code: 'CAPRI_CURSOR_PRANK_BUSY' };
    const controller = new AbortController();
    this.controller = controller;
    let escapeRegistered = false;
    const releaseEscape = () => {
      if (!escapeRegistered) return;
      escapeRegistered = false;
      unregisterEscape();
    };
    const aborted = () => ({ ok: false, aborted: true, code: 'CAPRI_CURSOR_PRANK_ABORTED' });

    try {
      if (controller.signal.aborted || !allowed()) return aborted();
      registerEscape(() => {
        if (this.controller === controller) this.stop();
      });
      escapeRegistered = true;

      const totalSeconds = Math.max(0, Math.ceil(this.countdownMs / 1000));
      for (let remaining = totalSeconds; remaining >= 1; remaining--) {
        if (controller.signal.aborted || !allowed()) return aborted();
        onCountdown(remaining);
        if (controller.signal.aborted || !allowed()) return aborted();
        const stepMs =
          remaining === totalSeconds
            ? Math.max(0, this.countdownMs - (totalSeconds - 1) * 1000)
            : 1000;
        let slept;
        try {
          slept = await this.sleep(stepMs, controller.signal);
        } catch {
          return aborted();
        }
        if (slept === false || controller.signal.aborted || !allowed()) return aborted();
      }

      onCountdown(0);
      if (controller.signal.aborted || !allowed()) return aborted();

      releaseEscape();
      try {
        return await execute({ signal: controller.signal });
      } catch (error) {
        if (controller.signal.aborted) return aborted();
        throw error;
      }
    } finally {
      releaseEscape();
      if (this.controller === controller) this.controller = null;
    }
  }
}

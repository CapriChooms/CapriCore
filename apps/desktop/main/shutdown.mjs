// SPDX-License-Identifier: GPL-3.0-only

/** Deduplicate shutdown prep before the final Electron quit event. */
export class DesktopShutdown {
  constructor({ installerBusy, begin, stop, failed }) {
    Object.assign(this, { installerBusy, begin, stop, failed });
    this.ready = false;
  }

  prepare(intent) {
    if (this.pending) return this.pending;
    if (this.installerBusy())
      return Promise.reject(
        new Error('Wait for VB-CABLE setup to finish before closing or restarting Capri.'),
      );
    this.ready = false;
    const started = Promise.withResolvers();
    const task = started.promise
      .then(() => this.stop(intent))
      .then(() => {
        this.ready = true;
      })
      .catch((error) => {
        this.failed(error, intent);
        throw error;
      })
      .finally(() => {
        if (this.pending === task) this.pending = null;
      });
    this.pending = task;
    try {
      this.begin(intent);
      started.resolve();
    } catch (error) {
      started.reject(error);
    }
    return task;
  }
}

export async function awaitDesktopStop(tasks, milliseconds = 30000) {
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('Desktop background operations did not finish in time.')),
        milliseconds,
      );
    });
    return await Promise.race([Promise.allSettled(tasks), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export async function awaitTranscriptShutdown(journal, { allowUnsavedTranscript = false } = {}) {
  if (journal.restoreFailed || allowUnsavedTranscript) return;
  const [saved] = await awaitDesktopStop([journal.flush()]).catch(() => []);
  if (saved?.status === 'fulfilled' && saved.value) return;
  throw Object.assign(
    new Error('The latest conversation could not be saved. Try quitting again.'),
    {
      code: 'CAPRI_TRANSCRIPT_FLUSH_FAILED',
    },
  );
}

/**
 * SIGTERM and SIGINT start the managed shutdown, but an external stop (logout,
 * an installer, `kill`) cannot wait for every service to drain. After the grace
 * period, or on a second signal, the remaining service shutdown is handed to a
 * detached stopper and the desktop exits.
 */
export function signalShutdown({ quit, handOff, exit, graceMs = 10000, timers = globalThis }) {
  let timer = null;
  let forced = false;
  const force = () => {
    if (forced) return;
    forced = true;
    timers.clearTimeout(timer);
    try {
      handOff();
    } catch (error) {
      console.error('Could not hand off service shutdown:', error.message);
    }
    exit();
  };
  return () => {
    if (timer) return force();
    timer = timers.setTimeout(force, graceMs);
    quit();
  };
}

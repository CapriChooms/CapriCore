// SPDX-License-Identifier: GPL-3.0-only

/** One native navigation owner, with a different frame receipt for each attempt. */
export class CompanionRendererLifecycle {
  constructor(url) {
    this.url = url;
    this.sequence = 0;
  }

  idle() {
    return this.operation?.task.catch(() => {});
  }

  run(view, work) {
    if (this.operation) throw new Error('The companion renderer is already changing.');
    const operation = { view, closed: false, phase: null };
    this.operation = operation;
    operation.task = Promise.resolve()
      .then(() => !operation.closed && work(operation))
      .finally(() => {
        if (this.operation === operation) this.operation = null;
      });
    return operation.task;
  }

  attempt(view, epoch) {
    const operation = this.operation;
    return operation?.view === view && operation.phase && operation.phase.epoch === epoch
      ? operation.phase.id
      : undefined;
  }

  acknowledge(view, epoch, attempt) {
    const phase = this.operation?.phase;
    if (this.attempt(view, epoch) === attempt && phase && attempt !== undefined) {
      phase.frame.resolve(true);
      return true;
    }
    return false;
  }

  crashed(view) {
    const operation = this.operation;
    if (!operation || operation.view !== view) return false;
    operation.phase?.interrupt.resolve(false);
    return true;
  }

  close(view) {
    const operation = this.operation;
    if (!operation || operation.view !== view) return;
    operation.closed = true;
    operation.phase?.interrupt.resolve(false);
  }

  async phase(operation, { epoch, notify, reload = false, timeout }) {
    if (operation.closed || operation.view.isDestroyed()) return false;
    const contents = operation.view.webContents;
    const phase = {
      epoch,
      id: ++this.sequence,
      frame: Promise.withResolvers(),
      interrupt: Promise.withResolvers(),
    };
    operation.phase = phase;
    const timer = setTimeout(() => phase.interrupt.resolve(false), timeout);
    let loading = false;
    const work = (async () => {
      if (reload) {
        loading = true;
        try {
          await contents.loadURL(this.url);
        } finally {
          loading = false;
        }
        if (contents.isDestroyed() || contents.isCrashed()) return false;
      } else notify(phase.id);
      return epoch === undefined ? true : phase.frame.promise;
    })();
    try {
      const completed = await Promise.race([work, phase.interrupt.promise]);
      if (!completed && loading && !contents.isDestroyed()) contents.stop();
      return completed;
    } finally {
      clearTimeout(timer);
      phase.frame.resolve(false);
      operation.phase = null;
    }
  }

  restore(view, timeout = 20000) {
    return this.run(view, (operation) => this.phase(operation, { reload: true, timeout }));
  }

  activate(view, { epoch, notify, beforeReload, inPlaceMs, fallbackMs }) {
    return this.run(view, async (operation) => {
      const contents = view.webContents;
      const throttled = contents.getBackgroundThrottling();
      contents.setBackgroundThrottling(false);
      try {
        if (notify && (await this.phase(operation, { epoch, notify, timeout: inPlaceMs })))
          return true;
        beforeReload();
        const loaded = await this.phase(operation, { epoch, reload: true, timeout: fallbackMs });
        if (loaded) contents.navigationHistory.clear();
        return loaded;
      } finally {
        if (!contents.isDestroyed()) contents.setBackgroundThrottling(throttled);
      }
    });
  }
}

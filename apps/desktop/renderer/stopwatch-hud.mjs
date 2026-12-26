// SPDX-License-Identifier: GPL-3.0-only
export function stopwatchText(ms) {
  return clockText(Math.max(0, Math.floor(ms / 1000)));
}

function clockText(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}
/** Visual interpolation only; the service remains authoritative across pause/restart. */
export class TimeHUD {
  timers = [];
  hasTimer = false;
  revision = 0;

  constructor({
    element,
    countdown,
    api,
    ui = { text: (value) => value },
    now = () => performance.now(),
    onChange = () => {},
    onError = () => {},
    confirm,
  }) {
    Object.assign(this, { element, countdown, api, ui, now, onChange, onError, confirm });
    this.value = countdown.querySelector('.timer-value');
    this.more = countdown.querySelector('.timer-more');
    countdown.onclick = async () => {
      try {
        await api.openSettings('time');
      } catch (error) {
        onError(error.message);
      }
    };
    try {
      this.selected = localStorage.getItem('capri.stopwatch.selected');
    } catch {
      /* Optional preference. */
    }
    this.controls = document.getElementById('stopwatch-controls');
    element.setAttribute('aria-controls', 'stopwatch-controls');
    element.onclick = () => this.open(this.controls.hidden);
    document.getElementById('stopwatch-close').onclick = () => this.open(false);
    document.getElementById('stopwatch-all').onclick = () => {
      this.open(false);
      void api.openSettings('time');
    };
    document.getElementById('stopwatch-toggle').onclick = () =>
      this.action(this.object?.state === 'running' ? 'pause' : 'resume');
    document.getElementById('stopwatch-stop').onclick = () => this.action('cancel');
    document.getElementById('stopwatch-reset').onclick = async () => {
      if (
        (await this.confirm?.({
          title: 'Reset stopwatch?',
          detail: 'Elapsed time will return to zero.',
          confirmLabel: 'Reset',
          danger: true,
        })) === 'confirm'
      )
        await this.action('reset');
    };
    document.addEventListener('pointerdown', (event) => {
      if (
        !this.controls.hidden &&
        !document.querySelector('dialog[open]') &&
        !this.controls.contains(event.target) &&
        !element.contains(event.target)
      )
        this.open(false);
    });
    document.addEventListener(
      'keydown',
      (event) => {
        if (
          event.key === 'Escape' &&
          !this.controls.hidden &&
          !document.querySelector('dialog[open]')
        ) {
          event.stopPropagation();
          this.open(false);
        }
      },
      { capture: true },
    );
    this.timer = setInterval(() => {
      if (!document.hidden) this.draw();
    }, 250);
    this.sync = setInterval(() => {
      if (!document.hidden) this.refresh();
    }, 10000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.refresh();
    });
  }
  open(open) {
    this.controls.hidden = !open;
    this.element.setAttribute('aria-expanded', String(open));
    this.draw();
    this.onChange();
  }
  async action(action) {
    if (!this.object || this.acting) return;
    this.acting = true;
    const id = this.object.id;
    for (const button of this.controls.querySelectorAll('button')) button.disabled = true;
    try {
      await this.api.timeAction({ action, id });
      await this.refresh();
      if (action === 'cancel') this.open(false);
    } catch (error) {
      this.onError(error.message);
    } finally {
      this.acting = false;
      for (const button of this.controls.querySelectorAll('button')) button.disabled = false;
    }
  }
  async refresh() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const revision = this.revision;
      const objects = await this.api.timeStatus();
      // A newer change event may have paused or cancelled a timer during IPC.
      if (revision === this.revision) this.show(objects);
    } catch {
      /* Next visibility/sync retries. */
    } finally {
      this.refreshing = false;
    }
  }
  show(objects) {
    this.revision++;
    this.timers = objects
      .filter(
        (o) =>
          o.kind === 'timer' &&
          (o.state === 'running' || o.state === 'paused') &&
          Number.isFinite(o.remainingMs) &&
          o.remainingMs > 0,
      )
      .sort(
        (a, b) =>
          Number(a.state === 'paused') - Number(b.state === 'paused') ||
          a.remainingMs - b.remainingMs,
      );
    const clocks = objects.filter(
      (o) => o.kind === 'stopwatch' && ['running', 'paused'].includes(o.state),
    );
    this.object = clocks.find((o) => o.id === this.selected) ?? clocks[0];
    this.selected = this.object?.id;
    this.received = this.now();
    this.count = clocks.length;
    this.persistSelection();
    this.draw();
  }
  drawCountdown() {
    // All running timers share the same sample, so their order stays fixed.
    const delta = Math.max(0, this.now() - this.received);
    const index = this.timers.findIndex(
      (timer) => timer.state === 'paused' || timer.remainingMs > delta,
    );
    const timer = this.timers[index];
    if (this.hasTimer !== Boolean(timer)) {
      this.hasTimer = Boolean(timer);
      this.onChange();
    }
    if (!timer) return;
    const paused = timer.state === 'paused';
    const remaining = timer.remainingMs - (paused ? 0 : delta);
    const digits = clockText(Math.ceil(remaining / 1000)).replace(/^00:/, '');
    const others = this.timers.length - index - 1;
    const more = others ? '+' + others : '';
    const title = [
      timer.title || this.ui.text('Timer'),
      this.ui.text(paused ? 'Paused' : 'Running'),
      this.ui.text('Timers and reminders'),
    ].join(' · ');
    if (
      this.value.textContent === digits &&
      this.more.textContent === more &&
      this.countdown.title === title &&
      this.countdown.hasAttribute('data-paused') === paused
    )
      return;
    this.value.textContent = digits;
    this.more.textContent = more;
    this.more.hidden = !others;
    this.countdown.toggleAttribute('data-paused', paused);
    this.countdown.title = title;
    this.countdown.setAttribute('aria-label', [title, digits, more].filter(Boolean).join(' '));
  }
  layout(visible, portrait, lightsVisible) {
    const rect = visible && this.hasTimer ? portrait.getBoundingClientRect() : null;
    const button = this.countdown;
    button.hidden = !rect || rect.height < 20;
    if (button.hidden) return;
    // The light switch occupies the first 39px at the right edge. Stack
    // the two controls in narrow landscape portraits, never over the chat.
    const compact = rect.width < 200 || rect.height < 48;
    const stack = lightsVisible && rect.width < 165;
    button.toggleAttribute('data-compact', compact);
    button.toggleAttribute('data-narrow', rect.width < 120);
    const top = stack ? 37 : Math.min(13, rect.height - 20);
    const right = lightsVisible && !stack ? 45 : compact ? 4 : 13;
    // Keep every digit inside the smallest supported window at high UI zoom.
    const scale = Math.min(
      1,
      (rect.width - right - 2) / button.offsetWidth,
      (rect.height - top) / button.offsetHeight,
    );
    button.style.scale = String(Math.max(0, scale));
    button.style.top = Math.round(rect.top + top) + 'px';
    button.style.right = Math.round(innerWidth - rect.right + right) + 'px';
  }
  draw() {
    if (this.hasTimer || this.timers.length) this.drawCountdown();
    const o = this.object;
    const visibilityChanged = this.element.hidden !== !o;
    this.element.hidden = !o;
    if (!o) {
      const wasOpen = !this.controls.hidden;
      this.controls.hidden = true;
      this.element.setAttribute('aria-expanded', 'false');
      if (wasOpen || visibilityChanged) this.onChange();
      return;
    }
    const ms = o.elapsedMs + (o.state === 'running' ? Math.max(0, this.now() - this.received) : 0);
    this.element.textContent = stopwatchText(ms);
    this.element.dataset.running = String(o.state === 'running');
    this.element.title =
      (o.title || this.ui.text('Stopwatch')) +
      ' · ' +
      this.ui.text(o.state === 'running' ? 'Running' : 'Paused') +
      (this.count > 1 ? ' +' + (this.count - 1) : '');
    this.element.setAttribute('aria-label', this.ui.text('Stopwatch controls'));
    if (!this.controls.hidden) {
      document.getElementById('stopwatch-controls-title').textContent =
        o.title || this.ui.text('Stopwatch');
      document.getElementById('stopwatch-toggle').textContent = this.ui.text(
        o.state === 'running' ? 'Pause' : 'Resume',
      );
    }
    if (visibilityChanged) this.onChange();
  }
  select(id) {
    this.selected = id;
    this.persistSelection();
    void this.refresh();
  }
  persistSelection() {
    try {
      if (this.selected) localStorage.setItem('capri.stopwatch.selected', this.selected);
      else localStorage.removeItem('capri.stopwatch.selected');
    } catch {
      /* Optional preference. */
    }
  }
  destroy() {
    clearInterval(this.timer);
    clearInterval(this.sync);
  }
}

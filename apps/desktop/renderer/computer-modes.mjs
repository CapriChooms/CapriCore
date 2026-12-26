// SPDX-License-Identifier: GPL-3.0-only
// This is navigation between two existing tools, never a microphone grant.
// Remember only the visible page. Reopening Settings cannot start a session.
const key = 'capri.computer.page';
export class ComputerModes {
  constructor({ realtime, task, ui, stopTask, onError }) {
    Object.assign(this, { realtime, task, ui, stopTask, onError });
    this.selected = 'live';
    try {
      if (localStorage.getItem(key) === 'legacy') this.selected = 'legacy';
    } catch {
      /* Session-only when storage is disabled. */
    }
    const bar = (this.bar = document.createElement('div'));
    bar.setAttribute('role', 'group');
    bar.id = 'computer-modes';
    bar.setAttribute('data-untranslated', '');
    task.id = 'computer-legacy';
    this.buttons = {};
    for (const mode of ['legacy', 'live']) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'computer-mode-' + mode;
      button.setAttribute('aria-controls', mode === 'live' ? realtime.card.id : task.id);
      button.onclick = () => this.select(mode);
      bar.append(button);
      this.buttons[mode] = button;
    }
    // A task can outlive a status refresh. Keep its stop action available
    // without enabling a classic task form on an unconfirmed host.
    const stop = (this.buttons.stop = document.createElement('button'));
    stop.type = 'button';
    stop.className = 'danger-action';
    stop.onclick = () => this.select('stop');
    bar.append(stop);
    realtime.card.before(bar);
    realtime.onRender = () => this.render();
    this.render();
  }
  async select(mode) {
    if (this.busy || this.buttons[mode].disabled || mode === this.visible) return;
    this.busy = true;
    this.render();
    try {
      if (mode === 'stop') {
        await this.stopTask();
        return;
      }
      if (mode === 'legacy' && this.realtime.state?.active) {
        const stopped = await this.realtime.act('stop');
        if (!stopped || this.realtime.state.active) return;
      }
      if (mode === 'live' && this.taskActive) await this.stopTask();
      this.selected = mode;
      try {
        localStorage.setItem(key, mode);
      } catch {
        /* In-memory selection still works. */
      }
    } catch (error) {
      this.onError(error.message);
    } finally {
      this.busy = false;
      this.render();
    }
  }
  render() {
    const { state, card, loading } = this.realtime;
    const { live, legacy, stop } = this.buttons;
    this.bar.setAttribute('aria-label', this.ui.text('Computer control mode'));
    legacy.textContent = this.ui.text('Classic (Legacy)');
    live.textContent = this.ui.text('Realtime voice');
    stop.textContent = this.ui.text('Stop computer control (Esc)');
    const help = this.task.querySelector('.settings-help');
    const run = this.task.querySelector('#computer-task-run');
    if (this.language !== this.ui.language) {
      this.language = this.ui.language;
      help.setAttribute('data-untranslated', '');
      run.setAttribute('data-untranslated', '');
      help.textContent = this.ui.text(
        'Describe one task. CapriCore works through it step by step using window controls and screenshots. An external model with image support may receive screenshots. Press Esc to stop.',
      );
      run.textContent = this.ui.text('Start task');
    }
    const known = typeof state?.available === 'boolean' && typeof state?.active === 'boolean';
    const canUseLegacy = known && !state.portable;
    const canUseLive = known && state.available;
    const showLive =
      canUseLive &&
      (state.active || !canUseLegacy || (!this.taskActive && this.selected === 'live'));
    const showLegacy = canUseLegacy && !showLive;
    this.visible = showLive ? 'live' : showLegacy ? 'legacy' : null;
    live.disabled = !!(this.busy || loading || !canUseLive);
    legacy.hidden = !canUseLegacy;
    legacy.disabled = !!(this.busy || loading || !canUseLegacy);
    stop.hidden = !this.taskActive || showLegacy || !!state?.active;
    stop.disabled = !!(this.busy || stop.hidden);
    legacy.setAttribute('aria-pressed', String(showLegacy));
    live.setAttribute('aria-pressed', String(showLive));
    card.hidden = !showLive;
    this.task.hidden = !showLegacy;
  }
}

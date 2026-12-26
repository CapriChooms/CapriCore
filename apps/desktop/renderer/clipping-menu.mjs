// SPDX-License-Identifier: GPL-3.0-only
import { clipDefaults } from '../../../packages/skills/src/clipping/settings.mjs';
import { clippingMessage } from './clipping-copy.mjs';
import { ToolbarHoverMenu } from './toolbar-hover-menu.mjs';

export class ClippingMenu extends ToolbarHoverMenu {
  constructor({ button, api, ui, onLayout }) {
    super({
      button,
      menu: document.getElementById('clipping-menu'),
      slider: document.getElementById('clipping-length'),
      onLayout,
    });
    this.api = api;
    this.ui = ui;
    this.label = document.getElementById('clipping-length-label');
    this.output = document.getElementById('clipping-length-value');
    this.saveButton = document.getElementById('clipping-menu-save');
    this.settingsButton = document.getElementById('clipping-menu-settings');
    this.status = document.getElementById('clipping-menu-status');
    this.state = {};
    const steps = document.getElementById('clipping-length-steps');
    for (let seconds = 15; seconds <= 600; seconds += 15) {
      const option = document.createElement('option');
      option.value = seconds;
      steps.append(option);
    }

    button.addEventListener('click', () => void this.toggleBuffer());
    this.slider.addEventListener('input', () => {
      this.preview = this.slider.valueAsNumber;
      this.error = undefined;
      this.render();
    });
    this.slider.addEventListener('change', () => void this.commitDuration());
    this.saveButton.onclick = () => this.save();
    this.settingsButton.onclick = () => {
      this.close();
      void this.api.openSettings('clipping').catch(() => {
        this.error = 'options';
        this.open(true);
      });
    };
  }

  show(state) {
    if (state?.phase !== this.state.phase || state?.enabled !== this.state.enabled)
      this.error = undefined;
    this.state = state ?? {};
    const capturing =
      state?.phase === 'recording' || (state?.mode === 'replay' && state.phase === 'saving');
    this.button.toggleAttribute('data-recording', state?.enabled === true && capturing);
    if (!state?.enabled) this.close();
    this.render();
    this.position();
  }

  render() {
    const value = this.preview ?? this.state.clipLength ?? clipDefaults.seconds;
    this.label.textContent = this.ui.text('Clip length');
    this.output.value = new Intl.NumberFormat(this.ui.language, {
      style: 'unit',
      unit: 'second',
      unitDisplay: 'short',
    }).format(value);
    if (this.slider.valueAsNumber !== value) this.slider.value = value;
    this.slider.setAttribute('aria-valuetext', this.output.value);
    this.saveButton.textContent = this.ui.text('Save clip');
    this.settingsButton.textContent = this.ui.text('Settings');
    this.menu.setAttribute('aria-label', this.ui.text('Clipping'));
    const { phase, mode } = this.state;
    const recording = mode === 'replay' && phase === 'recording';
    const pending = this.toggling || phase === 'starting';
    this.button.setAttribute(
      'aria-pressed',
      String(recording || (mode === 'replay' && phase === 'saving')),
    );
    this.slider.disabled = pending || phase === 'saving';
    this.saveButton.disabled = this.changingDuration || this.saving || pending || !recording;
    let hint = '';
    if (this.error) hint = clippingMessage({ problem: this.error }, this.ui);
    else if (mode === 'manual') hint = clippingMessage({ problem: 'manual' }, this.ui);
    else if (pending) hint = this.ui.text('Please wait…');
    else if (phase === 'off') hint = clippingMessage({ problem: 'inactive' }, this.ui);
    else if (recording) hint = this.ui.text('Click Clipping to stop buffering.');
    this.status.textContent = hint;
    this.status.hidden = !this.status.textContent;
  }

  async toggleBuffer() {
    if (
      !this.available ||
      !this.state.enabled ||
      this.toggling ||
      this.changingDuration ||
      this.saving
    )
      return;
    const { phase, mode } = this.state;
    if (mode === 'manual') return this.open(true);
    if (phase !== 'off' && !(phase === 'recording' && mode === 'replay')) return;
    this.toggling = true;
    this.error = undefined;
    this.render();
    try {
      const result = await this.api.clippingToolbar(phase === 'off' ? 'start' : 'stop');
      this.show(result);
      this.error = result.error ?? result.problem;
    } catch {
      this.error = 'capture';
    } finally {
      this.toggling = false;
      this.render();
      if (this.error) this.open(true);
      this.position();
    }
  }

  async commitDuration() {
    this.queuedLength = this.preview;
    if (this.queuedLength === undefined || this.changingDuration) return;
    this.changingDuration = true;
    this.render();
    while (this.queuedLength !== undefined) {
      const seconds = this.queuedLength;
      this.queuedLength = undefined;
      try {
        const result = await this.api.clippingToolbar('duration', seconds);
        this.error = result.error;
        this.state = { ...this.state, clipLength: result.clipLength };
      } catch {
        this.error = 'options';
      }
      if (this.preview === seconds) this.preview = undefined;
    }
    this.changingDuration = false;
    this.render();
    this.position();
  }

  async save() {
    if (this.saveButton.disabled) return;
    this.saving = true;
    this.error = undefined;
    this.render();
    try {
      const result = await this.api.clippingToolbar('save');
      this.error = result.error;
    } catch {
      this.error = 'save';
    } finally {
      this.saving = false;
      this.render();
      this.position();
    }
  }
}

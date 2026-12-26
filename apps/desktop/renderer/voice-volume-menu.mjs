// SPDX-License-Identifier: GPL-3.0-only
import { VOICE_VOLUME_DEFAULT } from './voice-volume.mjs';
import { ToolbarHoverMenu } from './toolbar-hover-menu.mjs';

export class VoiceVolumeMenu extends ToolbarHoverMenu {
  constructor({ button, api, ui, player, onError, onLayout }) {
    super({
      button,
      menu: document.getElementById('voice-volume-menu'),
      slider: document.getElementById('voice-volume'),
      onLayout,
    });
    Object.assign(this, { api, ui, player, onError });
    this.output = document.getElementById('voice-volume-value');
    this.settings = { enabled: false, volume: VOICE_VOLUME_DEFAULT };
    this.write = Promise.resolve();
    this.slider.addEventListener('input', () => {
      this.pending = Number(this.slider.value);
      if (this.pending > 0 && !this.settings.enabled) void this.player.unlock().catch(() => {});
      this.player.setSpeakerVolume(this.pending);
      this.render();
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.flush(), 140);
    });
    this.slider.addEventListener('change', () => this.flush());
  }

  show(settings) {
    this.settings = settings;
    if (this.pending === undefined && this.saving === undefined)
      this.player.setSpeakerVolume(settings.volume ?? VOICE_VOLUME_DEFAULT);
    this.render();
    if (this.button.disabled) this.close();
  }

  render() {
    const volume =
      this.pending ??
      this.saving ??
      (this.settings.enabled ? (this.settings.volume ?? VOICE_VOLUME_DEFAULT) : 0);
    this.slider.value = volume;
    this.output.value = new Intl.NumberFormat(this.ui.language, { style: 'percent' }).format(
      volume / 100,
    );
  }

  flush() {
    clearTimeout(this.saveTimer);
    if (this.pending === undefined || this.saving !== undefined) return this.write;
    const volume = this.pending;
    this.pending = undefined;
    this.saving = volume;
    this.write = this.api
      .setVoiceVolume(volume)
      .then((settings) => this.show(settings))
      .catch((error) => this.onError(error.message || 'Voice settings could not be saved.'))
      .finally(() => {
        this.saving = undefined;
        if (this.pending === undefined) this.show(this.settings);
        else return this.flush();
      });
    return this.write;
  }
}

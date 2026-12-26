// SPDX-License-Identifier: GPL-3.0-only
import { readInterfaceSoundVolume, saveInterfaceSoundVolume } from './interface-sounds.mjs';

const routeNames = ['microphone', 'speaker', 'music', 'system', 'call'];

function audioOption(value, label) {
  const option = new Option(label, value);
  option.dir = 'auto';
  option.dataset.untranslated = '';
  return option;
}

export class AudioRoutingPanel {
  constructor({ api, ui, onError, onOpenSettings, interfaceSounds }) {
    Object.assign(this, { api, ui, onError, onOpenSettings, interfaceSounds });
    this.routeDrafts = new Map();
    this.voiceVolumeDraft = undefined;
    this.interfaceVolumeSaved = readInterfaceSoundVolume();
    this.panel = document.createElement('section');
    this.panel.id = 'audio-routing-panel';
    this.panel.className = 'preferences-panel';
    this.panel.dataset.panelCut = '12';
    this.panel.hidden = true;
    this.panel.innerHTML = `
      <h2>Audio</h2>
      <div class="preferences-content">
        <div class="settings-actions">
          <button type="button" id="audio-routing-refresh">Refresh devices</button>
          <p id="audio-routing-status" role="status" data-untranslated></p>
        </div>
        <section class="settings-card">
          <div class="call-voice-volume">
            <label for="interface-sound-volume">Interface sound volume</label>
            <output for="interface-sound-volume" id="interface-sound-volume-value" data-untranslated></output>
            <input type="range" id="interface-sound-volume" min="0" max="100" step="1">
          </div>
        </section>
        <section class="settings-card">
          <h3>Microphone</h3>
          <label for="audio-route-microphone">Microphone input</label>
          <select id="audio-route-microphone"></select>
          <div class="settings-actions"><button type="button" data-audio-settings="microphone">Microphone settings</button></div>
        </section>
        <section class="settings-card">
          <h3>Spoken voice</h3>
          <label for="audio-route-speaker">Playback device</label>
          <select id="audio-route-speaker"></select>
          <div class="call-voice-volume" id="audio-route-volume-control" hidden>
            <label for="audio-route-volume">Capri’s voice volume</label>
            <output for="audio-route-volume" id="audio-route-volume-value"></output>
            <input type="range" id="audio-route-volume" min="0" max="100" step="1">
          </div>
          <div class="settings-actions"><button type="button" data-audio-settings="voice">Voice effects</button></div>
        </section>
        <section class="settings-card">
          <h3>Music listening</h3>
          <label for="audio-route-music">Source</label>
          <select id="audio-route-music"></select>
          <div class="settings-actions"><button type="button" data-audio-settings="music">Music animations</button></div>
        </section>
        <section class="settings-card">
          <h3>Voice calls</h3>
          <label for="audio-route-system">Listen to mic and system audio</label>
          <select id="audio-route-system"></select>
          <label for="audio-route-call">Call output device</label>
          <select id="audio-route-call"></select>
          <p id="audio-route-call-status" role="status" data-untranslated></p>
          <div class="settings-actions"><button type="button" data-audio-settings="calls">Set up virtual microphone</button></div>
        </section>
      </div>`;
    this.selects = Object.fromEntries(
      routeNames.map((route) => [route, this.panel.querySelector(`#audio-route-${route}`)]),
    );
    this.refresh = this.panel.querySelector('#audio-routing-refresh');
    this.status = this.panel.querySelector('#audio-routing-status');
    this.callStatus = this.panel.querySelector('#audio-route-call-status');
    this.volumeControl = this.panel.querySelector('#audio-route-volume-control');
    this.volume = this.panel.querySelector('#audio-route-volume');
    this.volumeValue = this.panel.querySelector('#audio-route-volume-value');
    this.volume.oninput = () => {
      const value = this.volume.valueAsNumber;
      this.voiceVolumeDraft = value === this.value?.voiceVolume ? undefined : value;
      this.renderVolumeValue();
    };
    this.interfaceVolume = this.panel.querySelector('#interface-sound-volume');
    this.interfaceVolumeValue = this.panel.querySelector('#interface-sound-volume-value');
    this.interfaceVolume.value = this.interfaceVolumeSaved;
    this.interfaceVolume.oninput = () => {
      interfaceSounds.setVolume(this.interfaceVolume.valueAsNumber);
      this.renderVolumeValue();
    };
    this.interfaceVolume.onchange = () => {
      const value = this.interfaceVolume.valueAsNumber;
      interfaceSounds.setVolume(value);
      void interfaceSounds.play('button-press');
    };
    this.refresh.onclick = () => void this.open();
    for (const [route, select] of Object.entries(this.selects))
      select.onchange = () => {
        const saved = this.savedRoute(route);
        if (select.value === saved) this.routeDrafts.delete(route);
        else this.routeDrafts.set(route, select.value);
      };
    for (const button of this.panel.querySelectorAll('[data-audio-settings]'))
      button.onclick = () => void this.onOpenSettings(button.dataset.audioSettings);
    this.render();
  }

  show(value) {
    this.value = { ...this.value, ...value };
    this.render();
  }

  render() {
    const {
      devices = {},
      routes = {},
      routeLabels = {},
      microphone = {},
      callOutput,
      voiceVolume,
    } = this.value ?? {};
    const endpoints = devices.endpoints ?? [];
    const callOutputs = devices.callOutputs ?? devices.outputs ?? [];
    for (const [route, select] of Object.entries(this.selects)) {
      const microphoneRoute = route === 'microphone';
      const isSource = route === 'music' || route === 'system';
      const selection =
        this.routeDrafts.get(route) ?? (microphoneRoute ? microphone.deviceId : routes[route]);
      const label = microphoneRoute ? microphone.deviceLabel : routeLabels[route];
      select.replaceChildren(
        audioOption('', this.ui.text(route === 'call' ? 'Automatic' : 'System default')),
      );
      if (isSource) {
        for (const [kind, title] of [
          ['input', 'Input devices'],
          ['output', 'Playback devices (loopback)'],
        ]) {
          const choices = endpoints.filter((device) => device.kind === kind);
          if (!choices.length) continue;
          const group = document.createElement('optgroup');
          group.label = this.ui.text(title);
          group.append(...choices.map(({ id, label }) => audioOption(id, label)));
          select.append(group);
        }
      } else {
        const choices =
          route === 'call'
            ? callOutputs
            : ((microphoneRoute ? devices.inputs : devices.outputs) ?? []);
        select.append(...choices.map(({ id, label }) => audioOption(id, label)));
      }
      if (selection && !Array.from(select.options).some(({ value }) => value === selection)) {
        const unavailable = label
          ? this.ui.text('Unavailable — {device}', { device: label })
          : this.ui.text('Unavailable');
        const option = audioOption(selection, unavailable);
        option.disabled = true;
        select.append(option);
      }
      select.value = selection || '';
    }
    const readiness = callOutput?.ready ? 'Call output is ready.' : 'Call output is off.';
    const callDevice =
      callOutput?.deviceLabel || callOutputs.find(({ id }) => id === callOutput?.deviceId)?.label;
    this.callStatus.textContent = callOutput
      ? [this.ui.text(readiness), callOutput.ready && callDevice].filter(Boolean).join(' · ')
      : '';
    this.volumeControl.hidden = !Number.isFinite(voiceVolume) || !this.api.setVoiceVolume;
    if (!this.volumeControl.hidden) this.volume.value = this.voiceVolumeDraft ?? voiceVolume;
    this.renderVolumeValue();
    this.renderPending();
  }

  renderVolumeValue() {
    const percent = new Intl.NumberFormat(this.ui.language, { style: 'percent' });
    this.volumeValue.value = percent.format(this.volume.valueAsNumber / 100);
    this.interfaceVolumeValue.value = percent.format(this.interfaceVolume.valueAsNumber / 100);
  }

  renderPending() {
    this.panel.setAttribute('aria-busy', String(Boolean(this.pending)));
    this.refresh.disabled = Boolean(this.pending);
    this.volume.disabled = Boolean(this.pending);
    this.status.textContent = this.ui.text(
      this.pending === 'refresh'
        ? 'Checking available devices...'
        : this.error || this.value?.error || '',
    );
    for (const [route, select] of Object.entries(this.selects))
      select.disabled =
        !this.value ||
        Boolean(this.pending) ||
        (this.value.supported === false && ['system', 'music', 'call'].includes(route));
  }

  open() {
    return this.request('refresh', () => this.api.audioRouting());
  }

  savedRoute(route) {
    return (
      (route === 'microphone' ? this.value?.microphone?.deviceId : this.value?.routes?.[route]) ??
      ''
    );
  }

  draft() {
    const interfaceVolume = this.interfaceVolume.valueAsNumber;
    return {
      routes: Object.fromEntries(this.routeDrafts),
      voiceVolume: this.voiceVolumeDraft,
      interfaceVolume: interfaceVolume === this.interfaceVolumeSaved ? undefined : interfaceVolume,
    };
  }

  async applyDraft() {
    for (const [route, deviceId] of this.routeDrafts) {
      const value = await (route === 'microphone'
        ? this.api.setAudioMicrophone(deviceId)
        : this.api.setAudioRoute({ route, deviceId }));
      this.routeDrafts.delete(route);
      this.show(value?.routes ? value : await this.api.audioRouting());
    }
    if (this.voiceVolumeDraft !== undefined) {
      const result = await this.api.setVoiceVolume(this.voiceVolumeDraft);
      this.show({ voiceVolume: result?.volume ?? this.voiceVolumeDraft });
      this.voiceVolumeDraft = undefined;
    }
    if (this.interfaceVolume.valueAsNumber !== this.interfaceVolumeSaved) {
      this.interfaceVolumeSaved = this.interfaceVolume.valueAsNumber;
      saveInterfaceSoundVolume(this.interfaceVolumeSaved);
    }
    this.render();
  }

  discardDraft() {
    this.routeDrafts.clear();
    this.voiceVolumeDraft = undefined;
    this.interfaceVolume.value = this.interfaceVolumeSaved;
    this.interfaceSounds.setVolume(this.interfaceVolumeSaved);
    this.render();
  }

  async request(kind, update) {
    if (this.pending) return;
    this.pending = kind;
    this.error = '';
    this.renderPending();
    try {
      const value = await update();
      this.value = value?.routes ? value : await this.api.audioRouting();
    } catch (error) {
      this.error = kind === 'refresh' ? 'Audio devices could not be listed.' : '';
      this.onError(error.message);
    } finally {
      this.pending = null;
      this.render();
    }
  }
}

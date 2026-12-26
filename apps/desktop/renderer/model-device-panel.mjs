// SPDX-License-Identifier: GPL-3.0-only
export class ModelDevicePanel {
  constructor({ api, ui, host, onError, voiceOnly = false }) {
    Object.assign(this, { api, ui, onError, voiceOnly });
    this.roles = voiceOnly ? ['voice'] : ['language', 'voice'];
    const prefix = voiceOnly ? 'spoken-device-' : 'model-device-';
    this.panel = document.createElement('section');
    this.panel.className = 'settings-stack';
    this.panel.innerHTML = `<section class="settings-card model-device-card">
      ${
        voiceOnly
          ? ''
          : `<h3>Model devices</h3>
      <label for="${prefix}language">Language model device</label><select id="${prefix}language" aria-describedby="${prefix}language-reason"></select>
      <p id="${prefix}language-reason" class="settings-help" role="status"></p>`
      }
      <label for="${prefix}voice">Voice model device</label><select id="${prefix}voice" aria-describedby="${prefix}voice-reason ${prefix}voice-active"></select>
      <p id="${prefix}voice-reason" class="settings-help" role="status"></p>
      <p id="${prefix}voice-active" class="settings-help" role="status" hidden></p>
      <p id="${prefix}voice-setup" class="settings-help" role="status" aria-live="polite" hidden></p>
      ${voiceOnly ? '' : `<p class="settings-help">Choose independently for language and voice. CPU uses system RAM and can be slower. An external API runs on the provider's hardware.</p>`}
      <div class="settings-actions"><button type="button" id="${prefix}refresh">Refresh devices</button><button type="button" id="${prefix}apply">Save and restart Capri</button>${voiceOnly ? '' : `<button type="button" id="${prefix}npu-guide" hidden>Open NPU installation guide</button>`}</div>
      <p id="${prefix}status" class="settings-help" role="status" aria-live="polite"></p>
      </section>
      ${voiceOnly ? '' : `<details class="settings-disclosure" id="${prefix}npu-advanced"><summary>Advanced NPU setup</summary></details>`}`;
    host.append(this.panel);
    this.get = (id) => this.panel.querySelector('#' + prefix + id);
    for (const role of this.roles) this.get(role).onchange = () => this.deviceChanged(role);
    this.get('refresh').onclick = () => this.refresh();
    if (!voiceOnly)
      this.get('npu-guide').onclick = async () => {
        const backend = this.selected('language')?.npuSetup;
        if (!backend) return;
        try {
          await api.nativeNpu({ op: 'install-guide', backend });
        } catch (error) {
          onError(error.message);
        }
      };
    this.get('apply').onclick = async () => {
      const voiceSetup = this.selected('voice')?.voiceSetup;
      const npu = !voiceSetup && this.usesNpuSetup();
      this.busy = true;
      this.details();
      if (npu) this.updateNpuStatus({ stage: 'runtime' });
      const poll = npu
        ? setInterval(() => {
            void api
              .nativeNpu({ op: 'setup-status' })
              .then((status) => {
                if (this.busy && status) this.updateNpuStatus(status);
              })
              .catch(() => {});
          }, 750)
        : null;
      try {
        const selection = voiceSetup
          ? { voice: this.get('voice').value }
          : Object.fromEntries(
              this.roles
                .filter(
                  (role) =>
                    this.get(role).value !== this.value.current[role] ||
                    (role === 'language' && npu),
                )
                .map((role) => [role, this.get(role).value]),
            );
        const applied = await api.applyModelDevices(selection);
        if (npu) this.get('status').textContent = applied ? ui.text('Restarting Capri...') : '';
      } catch (error) {
        if (npu) this.get('status').textContent = '';
        onError(error.message);
      } finally {
        clearInterval(poll);
        this.busy = false;
        this.details();
      }
    };
    this.details();
  }
  selected(role) {
    const select = this.get(role);
    return select && this.value?.options[role].find((device) => device.id === select.value);
  }
  shareDraftWith(other) {
    const group = { panels: [this, other], selected: {} };
    for (const panel of group.panels) {
      panel.draftGroup = group;
      panel.details();
    }
  }
  deviceChanged(role) {
    const group = this.draftGroup;
    if (group && this.value) {
      const selected = this.get(role).value;
      const voiceSetup = role === 'voice' && this.selected(role)?.voiceSetup;
      if (voiceSetup || selected === this.value.current[role]) delete group.selected[role];
      else group.selected[role] = selected;
      for (const panel of group.panels) {
        if (panel === this || !panel.roles.includes(role) || !panel.value) continue;
        panel.selectDevice(role, group.selected[role] ?? panel.value.current[role]);
        panel.details();
      }
    }
    this.details();
  }
  selectDevice(role, id) {
    const select = this.get(role);
    if (!Array.from(select.options).some(({ value }) => value === id)) {
      const option = new Option(this.ui.text('Selected GPU is unavailable'), id);
      option.dataset.untranslated = '';
      select.append(option);
    }
    select.value = id;
  }
  draft() {
    return { ...this.draftGroup?.selected };
  }
  discardDraft() {
    if (!this.draftGroup) return;
    this.draftGroup.selected = {};
    for (const panel of this.draftGroup.panels) {
      if (panel.value) panel.show(panel.value);
    }
  }
  usesNpuSetup() {
    const selected = this.selected('language');
    return (
      selected?.backend === 'npu' &&
      (selected.id !== this.value.current.language || this.value.external)
    );
  }
  updateNpuStatus({ stage, percent }) {
    const label =
      stage === 'download'
        ? this.ui.text('Downloading the NPU model…') + ' ' + percent + '%'
        : stage === 'test'
          ? this.ui.text('Testing generation on the NPU…')
          : this.ui.text('Preparing the NPU runtime…');
    const status = this.get('status');
    if (status.textContent !== label) status.textContent = label;
  }
  show(value, { preserveLanguage = false } = {}) {
    const language =
      preserveLanguage && this.get('language')?.value !== this.value?.current.language
        ? this.get('language')?.value
        : null;
    this.value = value;
    this.setup = value.voiceDeviceSetup;
    this.voiceRuntime(value.voiceCompute);
    for (const role of this.roles) {
      this.get(role).replaceChildren(
        ...value.options[role].map((device) => {
          const label =
            device.id === 'auto'
              ? this.ui.text('Automatic')
              : device.id === 'cpu'
                ? 'CPU'
                : `${this.ui.text(device.name)}${device.backend && device.backend !== 'npu' ? ' · ' + device.backend.toUpperCase() : ''}${device.available || device.voiceSetup ? '' : ' · ' + this.ui.text('Unavailable')}`;
          const option = new Option(label, device.id);
          option.dataset.untranslated = '';
          return option;
        }),
      );
      const pending = this.draftGroup?.selected[role];
      const preserved =
        role === 'language' && value.options.language.some(({ id }) => id === language)
          ? language
          : undefined;
      this.selectDevice(role, pending ?? preserved ?? value.current[role]);
    }
    this.details();
  }
  details() {
    let valid = Boolean(this.value),
      changed = false;
    const npu = this.usesNpuSetup();
    const voiceSetup = this.selected('voice')?.voiceSetup;
    const settingUpVoice = this.setup?.phase === 'installing';
    for (const role of this.roles) {
      const selected = this.selected(role);
      const available = selected?.available === true || Boolean(selected?.voiceSetup);
      const modified = this.get(role).value !== this.value?.current[role];
      if (modified || (role === 'language' && npu)) valid &&= available;
      changed ||= modified;
      this.get(role).disabled = this.busy || !this.value || (role === 'voice' && settingUpVoice);
      this.get(role + '-reason').textContent =
        this.value && !available
          ? this.ui.text(selected?.reason ?? 'Selected GPU is unavailable') +
            (role === 'voice' && !modified && this.value.voiceFallback
              ? ' · ' + this.ui.text('Automatic')
              : '')
          : selected?.voiceSetup
            ? this.ui.text(selected.reason) +
              ' ' +
              this.ui.text(
                'Optional NVIDIA acceleration needs a GPU with BF16 support and 12 GiB of free disk space.',
              )
            : role === 'language' && selected?.npuSetup
              ? this.ui.text('Capri will prepare and test this model automatically.') +
                ` ${selected.model} · ≈ ${(selected.bytes / 1024 ** 3).toFixed(1)} GiB`
              : '';
      this.get(role + '-reason').classList.toggle(
        'model-device-error',
        Boolean(this.value && !available),
      );
    }
    this.get('apply').disabled =
      this.busy || settingUpVoice || (!voiceSetup && (!valid || !(changed || npu)));
    this.get('apply').hidden = Boolean(this.draftGroup && !voiceSetup);
    this.get('apply').textContent = this.ui.text(
      voiceSetup
        ? 'Install NVIDIA acceleration'
        : npu
          ? 'Set up NPU and restart'
          : 'Save and restart Capri',
    );
    const setupStatus = this.get('voice-setup');
    const setupMessage = settingUpVoice
      ? 'Keep Capri open during installation. You can close this panel and return to view progress.'
      : this.setup?.phase === 'ready'
        ? 'NVIDIA acceleration is installed.'
        : this.setup?.error;
    setupStatus.hidden = !setupMessage;
    setupStatus.textContent = this.ui.text(setupMessage ?? '');
    setupStatus.classList.toggle('model-device-error', this.setup?.phase === 'error');
    if (!this.voiceOnly) {
      this.get('npu-advanced').querySelector('summary').textContent =
        this.ui.text('Advanced NPU setup');
      this.get('npu-guide').hidden = !this.selected('language')?.installLink;
      this.get('npu-guide').disabled = Boolean(this.busy);
    }
    this.get('refresh').disabled = Boolean(this.busy);
  }
  voiceRuntime(device) {
    const status = this.get('voice-active');
    status.hidden = !device;
    status.textContent = device
      ? this.ui.text('Local') + ' · ' + (device === 'cpu' ? 'CPU' : 'GPU')
      : '';
  }
  voiceSetupStatus(value, active) {
    this.setup = value;
    this.details();
    if (active && value.phase === 'ready') void this.refresh({ preserveLanguage: true });
  }
  async refresh(options) {
    if (!this.api.modelDevices) return;
    this.busy = true;
    this.details();
    this.get('status').textContent = this.ui.text('Checking available devices...');
    try {
      this.show(await this.api.modelDevices(), options);
      this.get('status').textContent = '';
    } catch (error) {
      this.get('status').textContent = this.ui.text('Device discovery failed. Try refreshing.');
      this.onError(error.message);
    } finally {
      this.busy = false;
      this.details();
    }
  }
}

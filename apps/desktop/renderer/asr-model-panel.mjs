// SPDX-License-Identifier: GPL-3.0-only
import { recognitionInstallStatus, speechInstallProgress } from './language-settings.mjs';

export class AsrModelPanel {
  constructor({ panel, api, ui, onError }) {
    Object.assign(this, { panel, api, ui, onError });
    const control = (id) => panel.querySelector('#asr-model-' + id);
    this.select = control('choice');
    this.status = control('status');
    this.installation = control('installation');
    this.transfer = control('transfer');
    this.progress = control('progress');
    this.apply = control('apply');
    this.cancel = control('cancel');
    this.select.addEventListener('change', () => {
      this.choice = this.select.value;
      this.render();
    });
    this.apply.addEventListener(
      'click',
      () => void this.request(() => this.api.setAsrModel(this.choice)),
    );
    this.cancel.addEventListener(
      'click',
      () => void this.request(() => this.api.cancelAsrModelInstall()),
    );
    this.render();
  }

  async refresh() {
    const snapshot = this.snapshot;
    try {
      const current = await this.api.asrModels();
      if (this.snapshot === snapshot) this.show(current);
    } catch (error) {
      this.onError(error.message);
    }
  }

  show(snapshot) {
    if (!Array.isArray(snapshot?.models)) return;
    if (
      !this.choice ||
      this.choice === this.snapshot?.selected ||
      !snapshot.models.some(({ id }) => id === this.choice)
    )
      this.choice = snapshot.selected;
    this.snapshot = snapshot;
    this.render();
  }

  async request(command) {
    if (this.pending) return;
    const snapshot = this.snapshot;
    this.pending = true;
    this.render();
    try {
      const result = await command();
      if (this.snapshot === snapshot) this.show(result);
    } catch (error) {
      this.onError(error.message);
    } finally {
      this.pending = false;
      this.render();
    }
  }

  installStatus(model) {
    if (model.installed) return this.ui.text('Installed');
    if (model.installable === false)
      return this.ui.text('This model requires a compatible local speech runtime.');
    if (!(model.bytes > 0)) return this.ui.text('Not installed');
    const gib = model.bytes >= 1024 ** 3;
    const size = new Intl.NumberFormat(this.ui.language, { maximumFractionDigits: 2 }).format(
      model.bytes / (gib ? 1024 ** 3 : 1024 ** 2),
    );
    return this.ui.text('Not installed. Model download is {size}.', {
      size: size + ' ' + this.ui.text(gib ? 'GiB' : 'MiB'),
    });
  }

  modelStatus(model) {
    const { selected, active, activeName, language } = this.snapshot;
    const activeModel = this.snapshot.models.find(({ id }) => id === active);
    const activeLabel =
      active && active !== 'off' ? this.ui.text(activeName ?? activeModel?.name ?? active) : '';
    const status = model.id !== selected || !model.installed ? this.installStatus(model) : '';
    let behavior;
    if (language === 'off') behavior = this.ui.text('Speech recognition is off.');
    else if (model.compatible === false && model.id !== selected)
      behavior = this.ui.text('This model applies only to its supported languages.');
    else if (model.id === selected && !activeLabel)
      behavior = this.ui.text('Speech recognition is currently unavailable.');
    else if (model.compatible === false)
      behavior = this.ui.text('For this microphone language, CapriCore uses {model}.', {
        model: activeLabel,
      });
    else if (model.id === selected)
      behavior = this.ui.text('Using {model} for speech recognition.', {
        model: activeLabel,
      });
    return [status, behavior].filter(Boolean).join(' ');
  }

  render() {
    const snapshot = this.snapshot;
    const operation = snapshot?.operation;
    const installing = operation?.phase === 'installing';
    const model = snapshot?.models.find(({ id }) => id === this.choice);
    const choices = snapshot?.models.map(({ id, name, installed }) => [
      id,
      this.ui.text(name) +
        (id === 'auto' ? '' : ' · ' + this.ui.text(installed ? 'Installed' : 'Not installed')),
    ]);
    const signature = JSON.stringify(choices);
    if (choices && signature !== this.choiceSignature) {
      this.select.replaceChildren(...choices.map(([id, label]) => new Option(label, id)));
      this.choiceSignature = signature;
    }
    if (model) {
      this.select.value = model.id;
      this.select.title = this.select.selectedOptions[0]?.text ?? '';
    }
    this.select.disabled = !model || installing || this.pending;
    this.status.textContent = model
      ? this.modelStatus(model)
      : this.ui.text('Loading speech recognition models…');
    this.apply.textContent = this.ui.text(model && !model.installed ? 'Install and use' : 'Apply');
    this.apply.disabled =
      !model ||
      installing ||
      this.pending ||
      (model.installed ? model.id === snapshot.selected : model.installable === false);
    this.cancel.hidden = !installing;
    this.cancel.disabled = this.pending;
    this.progress.hidden = !installing;
    const progress = installing
      ? speechInstallProgress(operation.progress ?? operation, this.ui.language)
      : null;
    if (progress) this.progress.value = progress.value;
    else this.progress.removeAttribute('value');
    const installingModel = installing
      ? snapshot.models.find(({ id }) => id === operation.id)
      : null;
    const message = installing
      ? recognitionInstallStatus(operation, this.ui, installingModel?.name)
      : operation && operation.id === this.choice
        ? this.ui.text(
            ({
              error: operation.error || 'Speech recognition model installation failed.',
              cancelled: 'Speech recognition model installation cancelled.',
            })[operation.phase] ?? '',
          )
        : '';
    this.installation.hidden = !message;
    const status = [message, progress?.text].filter(Boolean).join(' · ');
    if (this.transfer.textContent !== status) this.transfer.textContent = status;
  }
}

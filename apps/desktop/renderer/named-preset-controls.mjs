// SPDX-License-Identifier: GPL-3.0-only
import {
  namedPresetLimit,
  namedPresetName,
  namedPresetNameLimit,
  namedPresetNameTaken,
} from './named-presets.mjs';

export function namedPresetControls(text, { save, remove }, namespace, reservedNames = []) {
  const element = document.createElement('div');
  element.className = 'named-preset-controls';
  element.dataset.namedPresets = namespace;
  const label = document.createElement('label');
  const title = document.createElement('span');
  title.textContent = text('Preset name');
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = namedPresetNameLimit;
  input.dataset.presetAction = 'name';
  input.autocomplete = 'off';
  label.append(title, input);
  const actions = document.createElement('div');
  actions.className = 'settings-actions';
  const saveButton = document.createElement('button');
  saveButton.type = 'button';
  saveButton.dataset.presetAction = 'save';
  saveButton.textContent = text('Save preset');
  const removeButton = document.createElement('button');
  removeButton.type = 'button';
  removeButton.className = 'danger-action';
  removeButton.dataset.presetAction = 'remove';
  removeButton.textContent = text('Delete preset');
  const status = document.createElement('p');
  status.className = 'settings-help';
  status.setAttribute('role', 'status');
  status.hidden = true;
  actions.append(saveButton, removeButton);
  element.append(label, actions, status);
  let presets = [];

  function updateName() {
    const name = namedPresetName(input.value);
    const reserved = typeof reservedNames === 'function' ? reservedNames() : reservedNames;
    const statusKey =
      presets.length >= namedPresetLimit
        ? 'Preset limit reached.'
        : name && namedPresetNameTaken(presets, name, reserved)
          ? 'A preset with this name already exists.'
          : '';
    saveButton.disabled = !name || Boolean(statusKey);
    status.hidden = !statusKey;
    const message = statusKey ? text(statusKey) : '';
    if (status.textContent !== message) status.textContent = message;
  }

  function submit() {
    if (saveButton.disabled || save(namedPresetName(input.value)) === false) return;
    input.value = '';
    updateName();
    input.focus({ preventScroll: true });
  }

  input.oninput = updateName;
  input.onkeydown = (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    submit();
  };
  saveButton.onclick = submit;
  removeButton.onclick = () => remove();
  return {
    element,
    render(nextPresets, selectedId) {
      presets = nextPresets;
      removeButton.disabled = !presets.some((preset) => preset.id === selectedId);
      updateName();
    },
  };
}

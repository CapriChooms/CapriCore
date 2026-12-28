// SPDX-License-Identifier: GPL-3.0-only
import { captureLevels, readCaptureSounds, saveCaptureSounds } from './capture-sounds.mjs';

// Audio and the two skill panels edit one draft. These controls are not
// encoder inputs: changing them must never stop or reconfigure a capture.
export function captureSoundControls({ ui, preview }) {
  const rows = [];
  let saved = readCaptureSounds();
  let draft = structuredClone(saved);

  function render() {
    const percent = new Intl.NumberFormat(ui.language, { style: 'percent' });
    for (const { kind, title, enabled, slider, label, value, button } of rows) {
      const current = draft[kind];
      title.textContent = ui.text(kind === 'video' ? 'Clip saved sound' : 'Screenshot saved sound');
      label.textContent = ui.text('Notification volume');
      button.textContent = ui.text('Preview sound');
      enabled.checked = current.enabled;
      slider.value = current.volume;
      slider.disabled = !current.enabled;
      value.value = percent.format(current.volume / 100);
      slider.setAttribute('aria-valuetext', value.value);
      button.disabled = !current.enabled || !current.volume;
    }
  }

  function mount(panel, kind, after) {
    const id = panel.id + '-' + kind + '-cue';
    const card = document.createElement('section');
    card.id = id + '-card';
    card.className = 'settings-card capture-sound-card';
    card.dataset.untranslated = '';
    card.setAttribute('aria-labelledby', id + '-title');
    card.innerHTML = `
      <label><input id="${id}" type="checkbox"><span id="${id}-title"></span></label>
      <div class="call-voice-volume">
        <label for="${id}-volume"></label>
        <output for="${id}-volume"></output>
        <input id="${id}-volume" type="range" min="0" max="100" step="1">
      </div>
      <button type="button" class="capture-sound-preview"></button>`;
    const enabled = card.querySelector('input[type="checkbox"]');
    const slider = card.querySelector('input[type="range"]');
    const button = card.querySelector('button');
    rows.push({
      kind,
      enabled,
      slider,
      button,
      title: card.querySelector('span'),
      label: card.querySelector('label[for]'),
      value: card.querySelector('output'),
    });
    enabled.onchange = slider.oninput = () => {
      draft[kind] = { enabled: enabled.checked, volume: slider.valueAsNumber };
      render();
    };
    button.onclick = () => preview(kind);
    if (after) after.after(card);
    else panel.querySelector('.preferences-content').append(card);
    render();
    return card;
  }

  return {
    mount,
    render,
    read: () => JSON.stringify(draft),
    preview: () => ({ captureLevels: captureLevels(draft) }),
    apply() {
      saveCaptureSounds(draft);
      saved = structuredClone(draft);
    },
    discard() {
      draft = structuredClone(saved);
      render();
    },
  };
}

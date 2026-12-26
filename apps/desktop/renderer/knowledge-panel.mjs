// SPDX-License-Identifier: GPL-3.0-only
import { PrivateMemoryPanel } from './private-memory-panel.mjs';
import { checkImageHeader } from './attachment-composer.mjs';

async function referenceFrame(file) {
  const extension = file.name.split('.').at(-1).toLowerCase();
  if (!['png', 'jpg', 'jpeg', 'webp'].includes(extension) || file.size > 12 * 1024 * 1024)
    throw new Error('Choose a PNG, JPEG or WebP under 12 MB.');
  await checkImageHeader(file, extension);
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 12;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, 12, 12);
    const pixels = context.getImageData(0, 0, 12, 12).data;
    return { ratio: image.width / image.height, pixels: btoa(String.fromCharCode(...pixels)) };
  } finally {
    image.close();
  }
}

export class KnowledgePanel {
  constructor({ api, ui, onError }) {
    Object.assign(this, { api, ui, onError });
    this.panel = document.createElement('section');
    this.panel.id = 'knowledge-panel';
    this.panel.className = 'preferences-panel';
    this.panel.hidden = true;
    this.panel.innerHTML = `
      <h2>Brain and private memory</h2>
      <div class="preferences-content">
        <section class="settings-card">
          <h3>Local Brain folder</h3>
          <label><input id="brain-enabled" type="checkbox">Use local knowledge</label>
          <label><input id="brain-api" type="checkbox">Allow relevant Brain excerpts to be sent to an external API</label>
          <div class="settings-actions"><button id="brain-folder" type="button">Open Brain folder</button><button id="brain-refresh" type="button">Refresh index</button></div>
          <p id="brain-status" role="status"></p>
        </section>
        <section class="settings-card">
          <label for="brain-query">Test knowledge search</label><input id="brain-query" type="search" maxlength="500">
          <div class="settings-actions"><button id="brain-search" type="button">Search Brain</button></div>
          <div id="brain-results" data-untranslated></div>
        </section>
        <section class="settings-card" id="brain-visual-references">
          <h3>Screen references</h3>
          <p>Teach your companion what to call something it sees. Add close crops of the same subject in different poses or views. A transparent background also works.</p>
          <p>Reference images stay on this device. When Brain sharing is enabled, an external API can receive the matched name and description.</p>
          <label for="brain-reference-name">Name</label>
          <input id="brain-reference-name" type="text" maxlength="80">
          <label for="brain-reference-description">Description</label>
          <input id="brain-reference-description" type="text" maxlength="280">
          <label for="brain-reference-files">Reference images</label>
          <input id="brain-reference-files" type="file" accept=".png,.jpg,.jpeg,.webp" multiple>
          <p>You can save up to six images per subject and 24 in total.</p>
          <div class="settings-actions">
            <button id="brain-reference-save" type="button">Save reference</button>
            <button id="brain-reference-cancel" type="button" hidden>Cancel</button>
          </div>
          <div id="brain-reference-list"></div>
        </section>
        <div id="private-memory-controls"></div>
      </div>`;
    document.getElementById('companion').append(this.panel);
    this.panel.dataset.panelCut = '12';
    this.privateMemory = new PrivateMemoryPanel({
      element: this.panel.querySelector('#private-memory-controls'),
      api,
      ui,
      onError,
    });
    const $ = (id) => this.panel.querySelector('#' + id);
    this.referenceEditor = {
      name: $('brain-reference-name'),
      description: $('brain-reference-description'),
      files: $('brain-reference-files'),
      save: $('brain-reference-save'),
      cancel: $('brain-reference-cancel'),
      list: $('brain-reference-list'),
    };
    this.referenceRevision = 0;
    this.referenceEditor.cancel.onclick = () => this.editReference();
    this.referenceEditor.save.onclick = () => this.run(() => this.saveReference());
    for (const id of ['brain-enabled', 'brain-api'])
      $(id).onchange = () =>
        this.run(async () =>
          this.show(
            await api.brainAction({
              action: 'configure',
              enabled: $('brain-enabled').checked,
              shareWithApi: $('brain-api').checked,
            }),
          ),
        );
    $('brain-folder').onclick = () => this.run(() => api.brainAction({ action: 'open' }));
    $('brain-refresh').onclick = () =>
      this.run(async () => this.show(await api.brainAction({ action: 'refresh' })));
    $('brain-search').onclick = () =>
      this.run(async () => {
        const rows = await api.brainAction({ action: 'search', query: $('brain-query').value });
        const list = $('brain-results');
        list.replaceChildren();
        for (const row of rows) {
          const item = document.createElement('article'),
            source = document.createElement('strong'),
            text = document.createElement('p');
          source.textContent = row.source + ' · ' + row.page;
          text.textContent = row.content;
          item.className = 'saved-memory-note';
          item.append(source, text);
          list.append(item);
        }
        if (!rows.length) list.textContent = ui.text('No matching knowledge found.');
      });
  }
  async run(work) {
    try {
      return await work();
    } catch (error) {
      this.onError(error.message);
    }
  }
  editReference(entry) {
    const { name, description, files, cancel } = this.referenceEditor;
    this.referenceRevision++;
    this.editingReference = entry?.id;
    name.value = entry?.name ?? '';
    description.value = entry?.description ?? '';
    files.value = '';
    cancel.hidden = !entry;
    if (entry) name.focus();
  }
  async saveReference() {
    const { name, description, files, save } = this.referenceEditor;
    const revision = this.referenceRevision;
    const reference = {
      id: this.editingReference,
      name: name.value.trim(),
      description: description.value.trim(),
      frames: [],
    };
    const chosen = Array.from(files.files);
    if (!reference.name || !reference.description || (!reference.id && !chosen.length))
      throw new Error(this.ui.text('Enter a name and description and choose at least one image.'));
    if (chosen.length > 6)
      throw new Error(this.ui.text('You can save up to six images per subject and 24 in total.'));
    save.disabled = true;
    try {
      for (const file of chosen) reference.frames.push(await referenceFrame(file));
      if (revision !== this.referenceRevision) return;
      const state = await this.api.brainAction({ action: 'save-reference', reference });
      if (revision !== this.referenceRevision) return;
      this.editReference();
      this.show(state);
    } finally {
      save.disabled = false;
    }
  }
  showReferences(entries) {
    const signature = JSON.stringify(entries);
    if (signature === this.referenceListSignature) return;
    this.referenceListSignature = signature;
    const { list } = this.referenceEditor;
    list.replaceChildren();
    for (const entry of entries) {
      const card = document.createElement('article');
      const title = document.createElement('strong');
      const description = document.createElement('p');
      const actions = document.createElement('div');
      const edit = document.createElement('button');
      const remove = document.createElement('button');
      card.className = 'saved-memory-note';
      title.dataset.untranslated = description.dataset.untranslated = '';
      title.textContent = entry.name + ' · ' + entry.frames;
      description.textContent = entry.description;
      actions.className = 'settings-actions';
      edit.type = remove.type = 'button';
      edit.textContent = this.ui.text('Edit');
      remove.textContent = this.ui.text('Remove');
      edit.onclick = () => this.editReference(entry);
      remove.onclick = () =>
        this.run(async () => {
          const state = await this.api.brainAction({ action: 'remove-reference', id: entry.id });
          if (entry.id === this.editingReference) this.editReference();
          this.show(state);
        });
      actions.append(edit, remove);
      card.append(title, description, actions);
      list.append(card);
    }
  }
  async open({ privateMemory = true } = {}) {
    this.show(await this.api.brainAction({ action: 'status' }));
    if (privateMemory) await this.privateMemory.open();
  }
  clear() {
    this.panel.querySelector('#brain-query').value = '';
    this.panel.querySelector('#brain-results').replaceChildren();
    this.panel.querySelector('#brain-status').textContent = '';
    this.editReference();
    this.showReferences([]);
    this.privateMemory.clear();
  }
  show(value) {
    this.showReferences(value.visualReferences ?? []);
    this.panel.querySelector('#brain-enabled').checked = value.enabled;
    this.panel.querySelector('#brain-api').checked = value.shareWithApi;
    this.panel.querySelector('#brain-refresh').disabled = value.busy;
    this.panel.querySelector('#brain-search').disabled = value.busy;
    this.panel.querySelector('#brain-status').textContent =
      this.ui.text(value.busy ? 'Indexing documents…' : 'Documents indexed') +
      ': ' +
      value.indexed +
      ' · ' +
      this.ui.text('Skipped') +
      ': ' +
      value.skipped;
  }
}

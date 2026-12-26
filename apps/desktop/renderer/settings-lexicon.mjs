// SPDX-License-Identifier: GPL-3.0-only
import {
  ABBREVIATION_LIMIT,
  ABBREVIATION_MEANING_LIMIT,
  ABBREVIATION_TERM_LIMIT,
  NIGHT_CITY_SLANG,
  abbreviationLanguage,
  normalizedAbbreviationTerm,
  validateAbbreviationEntry,
  validateAbbreviations,
} from '../language-lexicon.mjs';
import { LANGUAGE_PACKS } from './language-settings.mjs';

export const lexiconSettingsMarkup = `
  <section class="settings-card conversation-lexicon" data-companion-group="Personality dictionary">
    <h3>Abbreviations and slang</h3>
    <p class="settings-help">All characters share this dictionary. Abbreviations apply to the selected conversation language. Replies use full words.</p>
    <label for="abbreviation-language">Dictionary language</label>
    <select id="abbreviation-language" data-untranslated></select>
    <label for="abbreviation-term">Abbreviation</label>
    <input id="abbreviation-term" type="text" dir="auto" maxlength="${ABBREVIATION_TERM_LIMIT}" spellcheck="false" autocomplete="off">
    <label for="abbreviation-meaning">Full wording</label>
    <input id="abbreviation-meaning" type="text" dir="auto" maxlength="${ABBREVIATION_MEANING_LIMIT}" autocomplete="off">
    <div class="settings-actions">
      <button id="abbreviation-add" type="button" disabled>Add abbreviation</button>
      <button id="abbreviation-cancel" type="button" hidden>Cancel edit</button>
    </div>
    <p id="abbreviation-error" class="settings-help" role="status" hidden></p>
    <ul id="abbreviation-entries" class="abbreviation-entries"></ul>
    <details>
      <summary>Built-in Night City slang</summary>
      <dl id="abbreviation-slang"></dl>
    </details>
  </section>`;

export class SettingsLexicon {
  constructor(root, ui) {
    this.root = root;
    this.ui = ui;
    this.dictionary = {};
    this.currentLanguage = 'en';
    this.language = this.get('language');
    this.term = this.get('term');
    this.meaning = this.get('meaning');
    this.get('slang').replaceChildren(
      ...NIGHT_CITY_SLANG.flatMap(({ term, meaning: [description] }) => {
        const key = document.createElement('dt');
        const value = document.createElement('dd');
        key.dataset.untranslated = '';
        key.textContent = term;
        value.textContent = description;
        return [key, value];
      }),
    );
    this.language.onchange = () => {
      this.resetEditor();
      this.renderEntries();
    };
    for (const field of [this.term, this.meaning]) {
      field.oninput = () => this.updateButton();
      field.onkeydown = (event) => {
        if (event.key === 'Enter' && !event.isComposing && !this.get('add').disabled) {
          event.preventDefault();
          this.get('add').click();
        }
      };
    }
    this.get('add').onclick = () => this.saveEntry();
    this.get('cancel').onclick = () => this.resetEditor();
  }

  get(suffix) {
    return this.root.querySelector('#abbreviation-' + suffix);
  }

  show(dictionary, { visible = true } = {}) {
    this.dictionary = dictionary ?? {};
    if (visible) {
      this.resetEditor();
      this.refreshLocale();
    }
  }

  setConversation(languages) {
    const next = abbreviationLanguage(languages);
    if (next === this.currentLanguage) return;
    this.currentLanguage = next;
    this.refreshLocale(next);
    this.resetEditor();
  }

  refreshLocale(selected = this.language.value) {
    const choices = [
      ...LANGUAGE_PACKS.map(({ id }) => [id, this.ui.languageName(id)]),
      ...[...new Set([this.currentLanguage, ...Object.keys(this.dictionary)])]
        .filter((id) => id.startsWith('custom:'))
        .map((id) => [id, id.slice('custom:'.length)]),
    ];
    choices.sort((a, b) => a[1].localeCompare(b[1], this.ui.language));
    this.language.replaceChildren(...choices.map(([id, label]) => new Option(label, id)));
    this.language.value = choices.some(([id]) => id === selected) ? selected : this.currentLanguage;
    this.renderEntries();
    this.updateButton();
  }

  renderEntries() {
    const entries = this.dictionary[this.language.value] ?? [];
    this.get('entries').replaceChildren(
      ...entries.map((entry, index) => {
        const row = document.createElement('li');
        const definition = document.createElement('span');
        const term = document.createElement('strong');
        term.textContent = entry.term;
        definition.append(term, ' — ' + entry.meaning);
        definition.dir = 'auto';
        definition.dataset.untranslated = '';
        const actions = document.createElement('div');
        const edit = this.button('Edit', () => {
          this.editIndex = index;
          this.term.value = entry.term;
          this.meaning.value = entry.meaning;
          this.updateButton();
          this.term.focus();
        });
        const remove = this.button('Remove', () => {
          this.updateEntries(entries.filter((_, n) => n !== index));
          this.term.focus();
        });
        actions.append(edit, remove);
        row.append(definition, actions);
        return row;
      }),
    );
  }

  button(text, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = this.ui.text(text);
    button.onclick = onClick;
    return button;
  }

  updateButton() {
    const editing = this.editIndex !== undefined;
    const button = this.get('add');
    const full = (this.dictionary[this.language.value]?.length ?? 0) >= ABBREVIATION_LIMIT;
    button.textContent = this.ui.text(editing ? 'Update abbreviation' : 'Add abbreviation');
    button.disabled = !this.term.value.trim() || !this.meaning.value.trim() || (!editing && full);
    this.get('cancel').hidden = !editing;
  }

  saveEntry() {
    const language = this.language.value;
    const entries = [...(this.dictionary[language] ?? [])];
    try {
      const entry = validateAbbreviationEntry({
        term: this.term.value,
        meaning: this.meaning.value,
      });
      const normalized = normalizedAbbreviationTerm(entry.term, language);
      if (
        entries.some(
          ({ term }, i) =>
            i !== this.editIndex && normalizedAbbreviationTerm(term, language) === normalized,
        )
      )
        throw new Error('This abbreviation already exists.');
      entries[this.editIndex ?? entries.length] = entry;
      this.updateEntries(entries);
      this.term.focus();
    } catch (error) {
      const status = this.get('error');
      status.textContent = this.ui.text(error.message);
      status.hidden = false;
    }
  }

  updateEntries(entries) {
    this.dictionary = validateAbbreviations({ ...this.dictionary, [this.language.value]: entries });
    this.resetEditor();
    this.renderEntries();
    this.get('entries').dispatchEvent(new Event('input', { bubbles: true }));
  }

  resetEditor() {
    this.editIndex = undefined;
    this.term.value = '';
    this.meaning.value = '';
    this.get('error').hidden = true;
    this.updateButton();
  }
}

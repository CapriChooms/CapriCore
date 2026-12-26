// SPDX-License-Identifier: GPL-3.0-only
import catalog from '../../shared/report-categories.json' with { type: 'json' };

export function reportSelection(get, ui) {
  const section = get('bug-category');
  const item = get('bug-item');
  const label = get('bug-item-label');
  const text = (entry) => entry[ui.language] ?? ui.text(entry.en);
  function populate(field, prompt, entries, value) {
    const placeholder = new Option(text(prompt), '');
    placeholder.disabled = true;
    field.replaceChildren(placeholder, ...entries.map((e) => new Option(text(e), e.id)));
    field.value = entries.some((e) => e.id === value) ? value : '';
  }
  function showItems(value) {
    const selected = catalog.sections.find((s) => s.id === section.value);
    item.hidden = label.hidden = item.disabled = !selected;
    label.textContent = text(catalog.itemLabel);
    populate(item, catalog.itemPrompt, selected?.items ?? [], value);
  }
  section.addEventListener('change', () => showItems(''));
  function refresh() {
    populate(section, catalog.sectionPrompt, catalog.sections, section.value);
    showItems(item.value);
  }
  refresh();
  return {
    refresh,
    read() {
      if (!section.reportValidity() || !item.reportValidity()) return null;
      return { sectionId: section.value, itemId: item.value };
    },
  };
}

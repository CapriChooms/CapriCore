// SPDX-License-Identifier: GPL-3.0-only
import { nativeTabs, selectableBrowserTabs, pageId, tabTitle, sameWindow } from './surfaces.mjs';
import { tabTarget, titleWords } from './navigation.mjs';

const tokens = (phrase) =>
  phrase
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

// Limit the translator to a single candidate inflection, without sending
// unrelated tabs, a URL, or the rest of the window. A prefix alone is
// insufficient: both words must have an ending, neither may be a number.
function possibleForm(name, word) {
  if (name === word) return true;
  if (/\p{N}/u.test(name + word)) return false;
  const a = Array.from(titleWords(name));
  const b = Array.from(titleWords(word));
  let i = 0;
  while (a[i] && a[i] === b[i]) i++;
  return i >= 3 && i < a.length && i < b.length && Math.max(a.length, b.length) - i <= 2;
}

function candidate(view, requested) {
  if (!view.foreground || view.sensitive || view.loading || view.modal) return;
  const browser = selectableBrowserTabs(view);
  const tabs = browser.length ? browser : nativeTabs(view);
  const found = [];
  for (const tab of tabs) {
    const words = tokens(tabTitle(tab));
    for (let i = 0; i + requested.length <= words.length; i++) {
      if (!requested.every((name, j) => possibleForm(name, words[i + j]))) continue;
      const name = words.slice(i, i + requested.length).join(' ');
      if (found.length) return;
      found.push({ id: tab.id, name });
    }
  }
  return found[0];
}

// Only a single reversible tab change is eligible. A different page must
// never inherit a follow-up instruction, read request, or form write.
export async function tabVariant(command, view, { model, match, read, signal, valid }) {
  const [step] = command.steps ?? [];
  if (
    !model ||
    !match ||
    !valid() ||
    command.kind !== 'navigation' ||
    command.steps?.length !== 1 ||
    command.query ||
    command.follow ||
    step?.kind !== 'tab' ||
    step.offset ||
    step.index ||
    step.origin ||
    !step.name ||
    step.name.length > 100 ||
    tabTarget(view, step)
  )
    return;
  const requested = tokens(step.name);
  if (!requested.length || requested.length > 8) return;
  const option = candidate(view, requested);
  if (!option || option.name.length > 100 || option.name === requested.join(' ')) return;
  // Compare under the same normalization as exact tab lookup. Speech
  // recognition often omits accents. Keep the actual caption for revalidation.
  const ids = await match({
    model,
    signal,
    labels: [titleWords(step.name)],
    choices: [titleWords(option.name)],
    inflection: true,
  });
  signal.throwIfAborted();
  if (!valid() || ids?.length !== 1 || ids[0] !== 0) return;
  const fresh = await read();
  signal.throwIfAborted();
  if (!valid() || !sameWindow(view, fresh) || pageId(fresh) !== pageId(view)) return;
  const checked = candidate(fresh, requested);
  if (
    checked?.id !== option.id ||
    checked.name !== option.name ||
    tabTarget(fresh, { name: option.name })?.id !== option.id
  )
    return;
  return { view: fresh, steps: [{ kind: 'tab', name: option.name }] };
}

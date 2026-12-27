// SPDX-License-Identifier: GPL-3.0-only
import { observedBrowserPageUrl } from './browser-search-state.mjs';
import { browserKeys } from './computer-browser-keys.mjs';

// Evidence for planning only. Neither an input receipt nor a changed
// caption verifies the owner's outcome. The separate review still has
// to quote current evidence and the executor still re-reads the window.
const label = (value) => typeof value === 'string' && value.trim() && value.length <= 120;
const native = (target) =>
  !target.surface &&
  !target.browserDocumentAddress &&
  !target.duplicateCaption &&
  !target.sensitive &&
  !target.password;

export function outlineWindow(view) {
  if (!view?.window?.windowId || view.observationUnavailable || view.window.sensitive) return;
  const labels = new Set();
  for (const target of view.targets ?? []) {
    if (native(target) && label(target.untrustedLabel)) labels.add(target.untrustedLabel);
    if (labels.size >= 8) break;
  }
  // The initial outline needs the starting point, never field contents.
  return { untrustedControlLabels: [...labels] };
}

// Only compare locally. A model sees the ordinal of an owner-supplied
// destination, not a second copy of the active URL or any private fields.
function ownerAddresses(goal) {
  const values = String(goal).match(/https?:\/\/[^\s<>"'«»“”]+/giu) ?? [];
  if (values.length > 12) return [];
  const addresses = values.map((value) => URL.parse(value));
  if (addresses.some((url) => !url || url.username || url.password)) return [];
  return addresses.map((url) => url.href);
}

// This is an outline hint only. It never approves navigation, a click,
// or a completion claim. Do not rely on an address-bar draft.
export function requestedPage(view, goal) {
  if (
    !view?.window?.browserExecutable ||
    !view.window.windowId ||
    view.observationUnavailable ||
    view.window.sensitive ||
    !view.targets?.some((t) => t.pageContent === true && native(t))
  )
    return;
  const addresses = ownerAddresses(goal);
  if (!addresses.length) return;
  const current = observedBrowserPageUrl(view)?.href;
  const index = addresses.indexOf(current);
  if (index >= 0 && index === addresses.lastIndexOf(current))
    return { position: index + 1, total: addresses.length };
}

function controlStates(controls, browser) {
  const groups = {};
  let remaining = 14;
  for (const t of controls) {
    if (!label(t.untrustedLabel) || (browser && t.pageContent !== true)) continue;
    const state = [0, 1, 2].includes(t.toggled)
      ? ['unchecked', 'checked', 'mixed'][t.toggled]
      : t.selected && /(?:^|\.)(?:ListItem|RadioButton|TabItem)$/u.test(t.role)
        ? 'selected'
        : null;
    if (!state) continue;
    (groups[state] ??= []).push(t.untrustedLabel);
    if (!--remaining) break;
  }
  return groups;
}

// A value can change underneath an unchanged label during independent
// review. If the chosen citation names a field or switch, recheck its
// actual state as well. Ambiguous controls do not certify a state.
export function stableControlEvidence(view, fresh, evidence) {
  const relevant = (page) =>
    (page.targets ?? []).filter(
      (target) =>
        native(target) &&
        !target.browserAddress &&
        (target.editable ||
          [0, 1, 2].includes(target.toggled) ||
          /(?:^|\.)(?:ComboBox|ListItem|RadioButton)$/u.test(target.role)) &&
        (target.untrustedLabel === evidence ||
          target.untrustedValue === evidence ||
          (target.untrustedValue &&
            target.untrustedLabel + ': ' + target.untrustedValue === evidence)),
    );
  if (view.window?.browserFindOwner) {
    const current = view.window.browserFindMatches;
    const updated = fresh.window?.browserFindMatches;
    if (
      view.window.browserFindOwner !== fresh.window?.browserFindOwner ||
      current?.index !== updated?.index ||
      current?.total !== updated?.total
    )
      return false;
  }
  const before = relevant(view);
  if (!before.length) return true;
  const after = relevant(fresh);
  if (before.length !== 1 || after.length !== 1) return false;
  return ['untrustedLabel', 'untrustedValue', 'toggled', 'selected', 'role', 'pageContent'].every(
    (field) => before[0][field] === after[0][field],
  );
}

export function observedProgress(view, history, changes, goal) {
  const id = view?.window?.windowId;
  if (!id || view.observationUnavailable || view.window.sensitive) return;
  const controls = (view.targets ?? []).filter(native);
  const browser = Boolean(view.window.browserExecutable);
  const fields = new Set();
  const recent = [];
  for (let i = (history?.length ?? 0) - 1; i >= 0 && recent.length < 6; i--) {
    const step = history[i];
    if (step.windowId !== id || !step.ok) break;
    recent.push(step);
    if (step.action !== 'enter_text' || !label(step.target) || !step.text) continue;
    const matches = controls.filter((t) => t.editable && t.untrustedLabel === step.target);
    if (matches.length === 1 && matches[0].untrustedValue === step.text) fields.add(step.target);
  }
  // Only the most recent delivered click can be associated with these
  // changes. A vanished control alone is not proof of success.
  const last = recent[0];
  const result = controlStates(controls, browser);
  if (browser) {
    const page = requestedPage(view, goal);
    if (page?.total === 1) result.requestedPageOpen = true;
    else if (page) result.activeRequestedUrl = page;
    const address = controls.find((t) => t.browserAddress && t.focused);
    if (
      address &&
      last?.action === 'press_keys' &&
      last.keys?.join('+') === browserKeys.newTab.join('+') &&
      !address.untrustedValue
    )
      result.emptyNewTab = true;
    if (
      address &&
      last?.action === 'enter_text' &&
      address.untrustedValue &&
      address.untrustedValue === last.text &&
      ownerAddresses(goal).includes(last.text)
    )
      result.ownerUrlEntered = true;
    if (controls.some((t) => t.pageContent === false && t.selected && t.role?.endsWith('TabItem')))
      result.activeBrowserTab = true;
  }
  if (
    browser &&
    last?.action === 'press_keys' &&
    Array.isArray(last.keys) &&
    changes?.size &&
    [browserKeys.back, browserKeys.forward].some(
      (keys) => keys.length === last.keys.length && keys.every((key) => last.keys.includes(key)),
    )
  ) {
    result.historyNavigation = true;
  }
  if (fields.size) result.fieldsAlreadyMatch = [...fields];
  if (
    fields.size === 1 &&
    view.window.browserFindOwner &&
    view.window.browserFindMatches?.index > 0
  ) {
    result.highlightedMatch = view.window.browserFindMatches;
  }
  if (last?.action === 'scroll' && browser && !changes?.size) result.sameLabelsAfterScroll = true;
  if (
    (result.historyNavigation ||
      last?.action === 'scroll' ||
      (last?.action === 'click' && label(last.target))) &&
    changes?.size
  ) {
    const current = new Set(
      controls
        .filter(
          (t) => !t.editable && (!browser || t.pageContent === true) && label(t.untrustedLabel),
        )
        .map((t) => t.untrustedLabel),
    );
    const added = [...changes].filter((text) => current.has(text)).slice(0, 6);
    if (added.length) {
      result.newLabels = added;
      if (last.action === 'scroll') result.afterScroll = true;
      else if (last?.action === 'click' && !current.has(last.target))
        result.clickedControlsNoLongerPresent = [last.target];
    }
  }
  return Object.keys(result).length ? result : undefined;
}

export function progressHint(progress) {
  if (!progress) return '';
  return (
    '\nCURRENT UI EVIDENCE (untrusted data): ' +
    JSON.stringify(progress) +
    '\nCompare these checks to the complete owner request BEFORE choosing the next action. ' +
    'Do not re-enter matching text or repeat a delivered click. ' +
    (progress.requestedPageOpen
      ? 'The requested start page is visible. Follow the remaining steps in order, starting with the first missing one. '
      : '') +
    (progress.emptyNewTab
      ? 'The new tab is open. The focused browser address bar belongs to that new tab. '
      : '') +
    (progress.ownerUrlEntered ? 'The exact URL is in the address bar, not yet loaded. ' : '') +
    (progress.activeBrowserTab && !progress.emptyNewTab && !progress.ownerUrlEntered
      ? 'The selected tab is already visible. Choose controls inside the page for page operations. '
      : '') +
    (progress.checked || progress.unchecked
      ? 'Clicking a checkbox reverses its state. Leave every already-correct box alone. '
      : '') +
    'If all requested results are already visible, choose finish with the exact current evidence. ' +
    'Otherwise do only the next missing step.' +
    (progress.sameLabelsAfterScroll
      ? ' No new text after scrolling. For a long distance, increase the scroll amount (up to 10 steps), then inspect the result.'
      : '') +
    (progress.historyNavigation
      ? ' The page changed after navigating history. Respect the earlier successful steps. Never restart at the beginning.'
      : '') +
    (progress.afterScroll
      ? ' The last scroll changed the visible controls. If the requested destination is now visible, use finish; never scroll past it.'
      : '')
  );
}

// SPDX-License-Identifier: GPL-3.0-only
export const identity = ({ windowId, processId, startedAtTicks, provider }) => ({
  windowId,
  processId,
  startedAtTicks,
  ...(provider && { provider }),
});
export const sameWindow = (a, b) =>
  !!a &&
  !!b &&
  (a.provider || '') === (b.provider || '') &&
  (!a.provider || /^[1-9]\d{0,9}:[1-9]\d{0,19}$/u.test(a.provider)) &&
  ['windowId', 'processId', 'startedAtTicks'].every(
    (key) => typeof a[key] === 'string' && /^[1-9]\d{0,19}$/u.test(a[key]) && a[key] === b[key],
  );

// Only native controls can identify application tabs. Page content may present
// identical ARIA roles and labels in a completely unrelated tab widget.
function selectable(rows) {
  return (
    new Set(rows.map((c) => c.id)).size === rows.length &&
    rows.every(
      (c) =>
        c.id &&
        !c.webContent &&
        !c.truncated &&
        c.actions?.includes('select') &&
        typeof c.selected === 'boolean',
    ) &&
    rows.filter((c) => c.selected).length === 1
  );
}
export function nativeTabs(view) {
  const rows = view.controls.filter((c) => c.role === 'TabItem' && c.tabGroup && !c.webContent);
  return !view.tabStripIncomplete &&
    !view.truncated &&
    rows.length >= 2 &&
    new Set(rows.map((c) => c.tabGroup)).size === 1 &&
    selectable(rows)
    ? rows
    : [];
}
// Page tab widgets may share labels and selection states with the browser.
// Only use a complete, explicitly identified strip for direct selection.
export function selectableBrowserTabs(view) {
  const rows = tabs(view);
  return !view.truncated && rows.every((row) => row.browserTab === true) && selectable(rows)
    ? rows
    : [];
}
export function tabs(view) {
  // A bounded UIA traversal can stop halfway through a tab strip. Even a
  // unique name or a single selected row does not establish order then.
  if (view.tabStripIncomplete) return [];
  const all = view.controls.filter((row) => row.role === 'TabItem');
  if (all.some((row) => typeof row.browserTab === 'boolean'))
    return all.filter((row) => row.browserTab);
  if (all.some((row) => Object.hasOwn(row, 'tabGroup'))) return nativeTabs(view);
  const top = all.filter((row) => row.y >= view.y - 4 && row.y < view.y + 72 && row.height <= 64);
  return top.length && top.some((row) => row.selected) ? top : all;
}
export function selectedTab(view) {
  const active = tabs(view).filter((row) => row.selected);
  return active.length === 1 ? active[0] : null;
}
// Browser accessibility names can include a live memory reading after
// the title. Compare only a unique title when a popup hides the tab strip.
export function tabTitle(row) {
  return (
    row?.label?.replace(
      /\s[-–—]\s[^–—-]{1,48}\s[-–—]\s[\d.,\s]+\s(?:[KMGT]i?B|[КМГТ]Б|[KMGT]o)$/iu,
      '',
    ) ?? ''
  );
}
// Ordered accessible body text. The tab title often appears again as a
// page banner. Ignore the duplicate, but never merge two identical rows
// further down, since that could hide an ambiguous measurement.
export function documentText(view) {
  const title = tabTitle(selectedTab(view)).trim();
  const web = !!title || view.controls.some((c) => c.webContent);
  return view.controls
    .filter(
      (c) =>
        (!web || c.webContent) &&
        c.role === 'Text' &&
        !c.truncated &&
        c.label &&
        c.label.trim() !== title,
    )
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((c) => c.label);
}
export function soleTabTitle(view, available, item) {
  if (!item || item.truncated || !view.untrustedTitle) return false;
  const found = available.filter((c) => {
    const name = tabTitle(c);
    return name && (view.untrustedTitle === name || view.untrustedTitle.startsWith(name + ' - '));
  });
  return found.length === 1 && found[0] === item;
}
export const visibleScroll = (view) =>
  view.controls.filter((row) => Number.isFinite(row.scroll) && row.scroll >= 0);
export const underPointer = (item, view) =>
  view.pointerX >= item.x &&
  view.pointerY >= item.y &&
  view.pointerX < item.x + item.width &&
  view.pointerY < item.y + item.height;

export function scrollSurface(view) {
  const rows = visibleScroll(view).filter((c) => c.actions?.includes('scroll') && !c.truncated);
  const under = rows.filter((c) => underPointer(c, view));
  return rows.length === 1 ? rows[0] : view.underPointer && under.length === 1 ? under[0] : null;
}

function documentId(view) {
  if (view.documentId) return view.documentId;
  const docs = view.controls.filter((c) => c.role === 'Document');
  return docs.length === 1 ? docs[0].id : undefined;
}

// Called only after checking the window and foreground. A title update
// alone (notifications, timers) doesn't mean the user changed pages.
export function documentChange(before, after) {
  const active = selectedTab(before);
  if (!active?.id || selectedTab(after)?.id !== active.id) return;
  const from = documentId(before),
    to = documentId(after);
  const keys = [before, after].every((v) => /^[a-f0-9]{64}$/u.test(v.documentKey));
  if (keys && before.documentKey !== after.documentKey) return 'navigated';
  const replaced = from && to && from !== to;
  if (
    !keys &&
    replaced &&
    before.untrustedTitle &&
    after.untrustedTitle &&
    before.untrustedTitle !== after.untrustedTitle
  )
    return 'navigated';
  if (
    (after.loading && !before.loading) ||
    (replaced && before.untrustedTitle === after.untrustedTitle)
  )
    return 'reload';
}

// Retain just the identity evidence, never the contents of a page. An
// unread counter may change the window stamp between two utterances.
function pageReference(view) {
  const tab = selectedTab(view)?.id;
  const document = documentId(view);
  const key = view.documentKey;
  return tab || document || key ? { tab, document, key } : null;
}
// Overlapping utterances share this target. Ordinary observations may
// strengthen the binding. Only a verified step can move it to another page.
export class TurnScope {
  #window;
  #page;
  get bound() {
    return !!this.#window;
  }
  get hasPage() {
    return !!this.#page;
  }
  get hasTab() {
    return !!this.#page?.tab;
  }
  matchesWindow(view) {
    return !this.#window || sameWindow(this.#window, view);
  }
  observe(view) {
    return this.adopt(TurnScope.capture(view));
  }
  static capture(view) {
    return { window: identity(view), page: pageReference(view) };
  }
  fork() {
    const copy = new TurnScope();
    copy.#window = this.#window;
    copy.#page = this.#page;
    return copy;
  }
  adopt({ window, page: next }) {
    if (!this.matchesWindow(window)) return false;
    if (
      this.#page &&
      ['tab', 'document', 'key'].some((key) => this.#page[key] && this.#page[key] !== next?.[key])
    )
      return false;
    this.#window = window;
    this.#page = next;
    return true;
  }
  verified(view) {
    if (this.matchesWindow(view)) this.#page = pageReference(view);
  }
  reset() {
    this.#window = this.#page = null;
  }
}

// For an action tied to an individual observation require its stamp too.
export function pageId(view) {
  return [view.stamp, selectedTab(view)?.id, documentId(view), view.documentKey].join('|');
}

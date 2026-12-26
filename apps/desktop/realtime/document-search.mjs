// SPDX-License-Identifier: GPL-3.0-only
import { isBrowser } from './commands.mjs';
import { unquote } from './control-request.mjs';
import { selectedTab } from './surfaces.mjs';
import { actionSeparator, maskLiterals } from './sequence.mjs';
import { matchesFieldValue } from './targets.mjs';

const verb =
  /^(?:(?:please|пожалуйста|por favor|bitte)[, ]+)?(?:find|search for|look for|найди|поищи|отыщи|busca|recherche|trouve|suche|procure)\s+/iu;
const scope =
  /(?:on (?:this |the |the current )?page|in (?:this |the |the current )?(?:page|document|tab)|на (?:этой |текущей )?странице|в (?:этом |текущем )?документе|на (?:этой |текущей )?вкладке|en (?:esta|la) página|sur (?:cette|la) page|auf (?:dieser|der) seite|nesta página)/iu;
const start = new RegExp('^' + scope.source + '[, :]+', 'iu');
const end = new RegExp(' ' + scope.source + '$', 'iu');
const description =
  /^(?:(?:the|a|la|le|das) )?(?:word|phrase|string|text|слово|фразу|строку|текст|palabra|mot|wort|palavra)[: ]+/iu;

// Only an explicit in-document search. The text always comes from the
// owner. A browser address bar and a page's own search box are not targets.
export function documentSearch(part) {
  if (typeof part !== 'string' || /[\p{Cf}\p{Cc}]/u.test(part)) return null;
  const clean = part.trim().replace(/[.!。！]+$/u, '');
  const body = clean.replace(start, '');
  if (!verb.test(body)) return null;
  const needle = body.replace(verb, '');
  const term = needle.replace(start, '').replace(end, '');
  if (clean === body && term === needle) return null;
  const raw = term.replace(description, '').trim();
  const masked = maskLiterals(raw);
  if (actionSeparator.test(masked) || /[\p{Cf}\p{Cc}?"«»“”]/u.test(masked)) return null;
  const text = unquote(raw);
  return text.trim() && text.length <= 160 ? { kind: 'find', needle: text } : null;
}

export function searchField(view) {
  if (
    !view?.foreground ||
    !isBrowser(view.executable) ||
    view.sensitive ||
    view.loading ||
    !view.findFocused ||
    !view.focusId
  )
    return null;
  const fields = view.controls.filter((c) => c.id === view.focusId);
  const field = fields[0];
  return fields.length === 1 &&
    field.browserFind === true &&
    !field.webContent &&
    field.role === 'Edit' &&
    !field.truncated &&
    field.actions?.includes('set') &&
    /^[0-9a-f]{64}$/u.test(field.version)
    ? field
    : null;
}

// Some Chromium builds expose only the popup while Find is active.
// Require an unchanged native stamp (including title) and, when exposed,
// an unchanged tab and document. Never transfer text to a new focus.
export function sameSearchPage(a, b) {
  if (!a?.stamp || a.stamp !== b?.stamp || !b.foreground || b.sensitive || b.loading) return false;
  const left = selectedTab(a),
    right = selectedTab(b);
  if (left && right && left.id !== right.id) return false;
  if (a.documentKey && b.documentKey && a.documentKey !== b.documentKey) return false;
  const doc = (v) => v.documentId ?? v.controls.find((c) => c.role === 'Document')?.id;
  return !doc(a) || !doc(b) || doc(a) === doc(b);
}

export async function fillSearch({ before, view, text, read, valid, write, wait, signal }) {
  let sent = false;
  try {
    signal.throwIfAborted();
    if (!valid(view) || !sameSearchPage(before, view)) return { reason: 'changed' };
    const field = searchField(view);
    if (!field) return { reason: 'searchUnavailable' };
    if (matchesFieldValue(field, text)) return { reason: 'searched', view };
    sent = true;
    const result = await write({
      action: 'uia',
      operation: 'set',
      controlId: field.id,
      text,
      browserFind: true,
    });
    signal.throwIfAborted();
    if (!result?.undisturbed || !result.ok) return { reason: 'uncertain', sent };
    for (const ms of [40, 160, 280]) {
      await wait(ms, undefined, { signal });
      const after = await read();
      signal.throwIfAborted();
      if (!valid(after) || !sameSearchPage(view, after)) break;
      const updated = searchField(after);
      if (!updated || updated.id !== field.id) break;
      if (matchesFieldValue(updated, text)) return { reason: 'searched', view: after, sent };
    }
    return { reason: 'uncertain', sent };
  } catch (error) {
    signal.throwIfAborted();
    if (error?.inputPerformed === false) sent = false;
    return { reason: sent ? 'uncertain' : 'searchUnavailable', sent };
  }
}

// SPDX-License-Identifier: GPL-3.0-only
import { browserKeys } from './computer-browser-keys.mjs';
import { matchesPlannerSchema } from './planner-json.mjs';

// Give the model semantic choices. These names exist only on the wire;
// the agent, scope, preflight and history see the same validated key chords
// as before. No page text or owner-language matching is needed here.
const commands = new Map([
  ['find_in_page', browserKeys.find],
  ['go_back', browserKeys.back],
  ['go_forward', browserKeys.forward],
  ['new_tab', browserKeys.newTab],
]);

const browserActionGuide =
  '\nIn a browser use find_in_page to open browser Find and highlight text in this document, then enter_text on the Find field. browser_search leaves this page for results on the web. go_back returns to the preceding page, go_forward revisits, new_tab opens a tab. Use links to visit destinations inside the page.';
const browserActionHint =
  '\nPage operations when requested: find_in_page opens browser Find, go_back or go_forward traverses history, new_tab opens a blank tab. browser_search leaves this page.';

const findHint =
  '\nThe Find field is OPEN for the current browser page. Type the exact requested term with enter_text. Find updates automatically while typing. Do not open it again. A visible value in this field verifies entry only, not a match in the page.';
const findActions = new Set(['enter_text', 'press_keys', 'observe', 'wait', 'finish', 'ask_user']);
export function browserPlan(schema, view) {
  if (
    !view.window?.browserExecutable ||
    view.webAllowed !== true ||
    view.observationUnavailable ||
    view.keyboardOnly ||
    view.fileChooser ||
    view.pageSearchRequired ||
    (view.siteSearch?.phase && view.siteSearch.phase !== 'complete')
  )
    return;
  if (view.window.browserFindOwner) {
    // The popup is not a standalone document. A second Find shortcut
    // would steal the field focus instead of entering the requested text.
    const options = schema.anyOf.filter((s) => findActions.has(s.properties.action.const));
    const matches = view.window.browserFindMatches;
    const hint = matches?.index
      ? '\nThe Find field is already open and the browser is highlighting match ' +
        matches.index +
        ' of ' +
        matches.total +
        '. Check the visible value against the request. Enter moves to the next match.'
      : findHint;
    return { schema: { ...schema, anyOf: options }, hint, guide: '' };
  }
  const branch = schema.anyOf.find((s) => s.properties.action.const === 'press_keys');
  if (!branch?.properties.keys) return;
  const { keys, holdMs, ...rest } = branch.properties;
  const required = branch.required.filter((k) => k !== 'keys');
  const alternatives = [];
  for (const [command, chord] of commands) {
    // All four actions must be allowed for this guide. A constrained
    // workflow (e.g. Enter or F11 only) keeps its original contract.
    if (!matchesPlannerSchema(chord, keys)) return;
    alternatives.push({
      ...branch,
      properties: { ...rest, action: { const: command } },
      required,
    });
  }
  return {
    schema: { ...schema, anyOf: [...schema.anyOf, ...alternatives] },
    hint: browserActionHint,
    guide: browserActionGuide,
  };
}

export function asKeyPress(step) {
  const keys = commands.get(step?.action);
  return keys ? { ...step, action: 'press_keys', keys: [...keys] } : step;
}

// Distinguish the address of the active page from unopened links and
// history. This identifies missing evidence only. A link can answer a
// question, but does not prove that the owner-requested page was opened.
export function pageEvidenceHint(view, goal, progress) {
  if (
    !view.window?.browserExecutable ||
    view.window.sensitive ||
    view.observationUnavailable ||
    view.window.browserFindOwner
  )
    return '';
  const targets = view.targets ?? [];
  if (progress?.emptyNewTab || progress?.ownerUrlEntered) {
    // When the real address bar has focus, new-tab recommendations and
    // search boxes in the document are unrelated to direct navigation.
    if (progress.ownerUrlEntered)
      return '\nOnly a URL draft is visible. To navigate to this owner-provided address use press_keys ENTER before switching tabs. Respect requests to leave a draft unsubmitted.';
    const bar = targets.find(
      (t) => t.browserAddress && t.focused && !t.pageContent && !t.sensitive && !t.password,
    );
    if (bar && bar.targetId && /https?:\/\//iu.test(goal))
      return (
        '\nA blank tab is active. For a requested web address use enter_text with the focused browserAddress targetId ' +
        JSON.stringify(bar.targetId) +
        '. Do not use page search boxes or shortcuts for direct navigation.'
      );
    return '';
  }
  const page = progress?.activeRequestedUrl;
  const tabs = targets.filter(
    (t) =>
      t.pageContent === false &&
      t.role === 'TabItem' &&
      !t.sensitive &&
      !t.password &&
      !t.surface &&
      !t.duplicateCaption,
  );
  const labelKey = (text) =>
    String(text).normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
  const request = labelKey(goal);
  const links = targets.filter(
    (t) =>
      t.pageContent &&
      t.role === 'Hyperlink' &&
      t.untrustedLabel?.trim().length > 2 &&
      request.includes(labelKey(t.untrustedLabel)),
  );
  const hints = [];
  if (page && tabs.length && tabs.filter((t) => t.selected).length === 1) {
    hints.push(
      'Browser tab count: ' +
        tabs.length +
        '. Selected URL ' +
        page.position +
        ' of ' +
        page.total +
        '.',
    );
    if (tabs.length < page.total)
      hints.push(
        'Use {"action":"new_tab","summary":"Keep the current page open."} when more tabs are needed. Do not claim that URL history or the address bar are separate tabs.',
      );
    else
      hints.push(
        'Switch by selecting the required existing tab. Verify all requested pages and which tab is active.',
      );
  }
  if (tabs.length > 1 && tabs.filter((t) => t.selected).length === 1) {
    // Match a complete title or the part before a browser-added status suffix.
    // A name in a URL, a link or the body does not imply tab selection.
    const named = tabs.flatMap((t) => {
      const title = t.untrustedLabel?.trim();
      if (!title || title.length > 180) return [];
      const match = [title, title.split(/\s+[-–—]\s+/u)[0]].find(
        (part) => part.length >= 3 && request.includes(labelKey(part)),
      );
      return match ? [{ name: match, active: !!t.selected }] : [];
    });
    if (named.length === 1 && !named[0].active) {
      hints.push(
        'One tab named by the owner is open but NOT active (untrusted tab title): ' +
          JSON.stringify(named[0].name) +
          '. Verify the last instruction separately. If the owner wants it active, select that tab before finishing.',
      );
    }
  }
  if (links.length && !progress?.historyNavigation)
    hints.push(
      'A named hyperlink is visible. Its presence does NOT mean its destination has been visited. For navigation follow the requested link and confirm the resulting page. For a question, answer from evidence without unrequested input.',
    );
  return hints.length ? '\n' + hints.join(' ') : '';
}

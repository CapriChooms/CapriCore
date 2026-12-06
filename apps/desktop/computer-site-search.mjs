// SPDX-License-Identifier: GPL-3.0-only
import { DEFAULT_BROWSER } from './browser-identity.mjs';
import { exactApplications } from './application-target.mjs';
import { YOUTUBE_HOME_URL, youtubeSearchControlState } from './browser-search-state.mjs';

const noInput = new Set(['observe', 'wait', 'ask_user']);
const leftClickOn = (step, id) =>
  Boolean(id) &&
  step.action === 'click' &&
  step.targetId === id &&
  (step.button ?? 'left') === 'left' &&
  (step.clickCount ?? 1) === 1;
const isYouTubeUrl = (value) => {
  const url = URL.parse(value ?? '');
  return (
    url?.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    !url.password &&
    ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)
  );
};

/** Recompute the next missing site-search operation from the current observation. */
export function youtubeSearchProgress(view, request, evidence, allowNavigation) {
  const base = {
    site: 'youtube',
    query: request.query,
    ...(request.browser && { browser: request.browser }),
    ...(request.recommendation && { recommendation: request.recommendation }),
  };
  const {
    page,
    results,
    field,
    fieldHasQuery,
    reveal,
    submit,
    optionalCookiesBlocked,
    rejectCookies,
  } = youtubeSearchControlState(view, request);
  const browserMatches =
    !request.browser ||
    exactApplications([{ name: '', executable: view.window?.browserExecutable }], request.browser)
      .length === 1;
  if (
    !page ||
    !browserMatches ||
    (evidence.windowId && view.window?.windowId !== evidence.windowId)
  )
    return {
      ...base,
      ...(allowNavigation && !evidence.windowId
        ? { phase: 'open', url: YOUTUBE_HOME_URL }
        : { phase: 'verify', pageMissing: true }),
    };
  if (!evidence.windowId) evidence.windowId = view.window.windowId;
  if (results) evidence.verified = true;
  if (evidence.verified && request.recommendation && !results)
    return { ...base, phase: 'verify', pageMissing: true };
  if (evidence.verified) return { ...base, phase: 'complete' };
  if (optionalCookiesBlocked)
    return {
      ...base,
      phase: 'find_control',
      optionalCookiesBlocked,
      ...(rejectCookies && { revealId: rejectCookies.targetId }),
    };
  if (evidence.submitted) return { ...base, phase: 'verify' };
  if (!field)
    return { ...base, phase: 'find_control', ...(reveal && { revealId: reveal.targetId }) };
  if (!fieldHasQuery) return { ...base, phase: 'type', fieldId: field.targetId };
  const focused = view.targets.filter((target) => target.focused);
  const enterKey = focused.length === 1 && focused[0].targetId === field.targetId;
  if (!enterKey && !submit) return { ...base, phase: 'find_control', revealId: field.targetId };
  return {
    ...base,
    phase: 'submit',
    fieldId: field.targetId,
    enterKey,
    ...(submit && { submitId: submit.targetId }),
  };
}

export function siteSearchStepAllowed(state, step, view) {
  if (noInput.has(step.action)) return true;
  if (state.phase === 'open')
    return (
      step.action === 'open_url' &&
      step.url === state.url &&
      (state.browser
        ? exactApplications([{ name: state.browser }], step.query).length === 1
        : [DEFAULT_BROWSER, 'Google Chrome', 'Microsoft Edge', 'Opera', 'Opera GX'].includes(
            step.query,
          ))
    );
  if (state.phase === 'find_control') return leftClickOn(step, state.revealId);
  if (state.phase === 'type')
    return (
      step.action === 'enter_text' &&
      step.targetId === state.fieldId &&
      step.text === state.query &&
      (step.mode ?? 'replace') === 'replace'
    );
  if (state.phase === 'submit')
    return (
      leftClickOn(step, state.submitId) ||
      (state.enterKey &&
        step.action === 'press_keys' &&
        step.keys?.length === 1 &&
        step.keys[0] === 'ENTER' &&
        (step.holdMs ?? 0) === 0)
    );
  if (state.phase === 'complete') {
    if (state.recommendation === 'creator') return step.action === 'scroll';
    const toolbarTarget = view.targets.some(
      (target) =>
        target.browserAddress && [step.targetId, step.toTargetId].includes(target.targetId),
    );
    const toolbarKeys =
      step.action === 'press_keys' &&
      (view.targets.some((target) => target.browserAddress && target.focused) ||
        step.keys?.includes('F6') ||
        (step.keys?.includes('CTRL') && step.keys.some((key) => ['L', 'K', 'E'].includes(key))) ||
        (step.keys?.includes('ALT') && step.keys.includes('D')));
    return (
      !toolbarTarget &&
      !toolbarKeys &&
      !['browser_input', 'browser_search', 'launch', 'launch_executable'].includes(step.action) &&
      (step.action !== 'open_url' ||
        (isYouTubeUrl(step.url) &&
          (!state.browser ||
            exactApplications([{ name: state.browser }], step.query).length === 1)))
    );
  }
  return false;
}

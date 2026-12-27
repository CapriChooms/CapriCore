// SPDX-License-Identifier: GPL-3.0-only
import {
  addressFocus,
  nativeAddress,
  chooseVisible,
  groundedChoice,
  positionRequest,
} from './control-choice.mjs';
import { canClickTarget, hasVisualEvidence } from '../computer-click-target.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { channelWords, nativeNavigation } from './discord-navigation.mjs';
export { nativeChannel, nativeNavigation } from './discord-navigation.mjs';
import { discordObservation } from '../discord-application.mjs';
import { randomUUID } from 'node:crypto';
import { cyberpunkLauncherTarget, isCyberpunkLauncherWindow } from '../steam-game-launch.mjs';
import { inputFailure, receipt, sameWindow } from './instant.mjs';
import { liveInputPolicy } from './turns.mjs';
import { directVoiceInput, equivalentLabels, resolveLabel } from './targets.mjs';

export const launcherPlay = (view, label) =>
  /(?:^|[\\/])REDlauncher\.exe$/iu.test(view.executable) &&
  equivalentLabels(label).includes('play');

export function visibleButton(view, identity, request) {
  if (
    !sameWindow(request.binding, identity) ||
    identity.sensitive ||
    identity.modal ||
    view.window?.windowId !== identity.windowId ||
    view.window.modal ||
    view.visualPeerCount ||
    (!view.screenAvailable && (request.launcher || !request.spoken)) ||
    identity.applicationKind === 'discord'
  )
    return;
  if (request.launcher) {
    if (!launcherPlay(identity, request.label)) return;
    const target = cyberpunkLauncherTarget(view, identity);
    return hasVisualEvidence(target) ? target : undefined;
  }
  if (!request.approved && !request.spoken) return;
  const controls = view.targets
    .filter((target) => !target.duplicateCaption && target.clickKind !== 'text')
    .map((target) => ({ ...target, label: target.untrustedLabel }));
  const target = resolveLabel({ controls }, request.label);
  // A non-visual model can still operate a real UIA button. Never apply
  // this to a guessed caption, a text fragment or a model-supplied point.
  const nativeButton =
    request.spoken &&
    !view.screenAvailable &&
    !target?.source &&
    target?.role === 'ControlType.Button' &&
    target.clickKind === 'control' &&
    target.position &&
    !view.window.controlsTruncated;
  if (
    !target ||
    target.surface ||
    target.editable ||
    target.browserAddress ||
    (view.window.browserExecutable && target.pageContent !== true) ||
    !(nativeButton || (view.screenAvailable && hasVisualEvidence(target))) ||
    !canClickTarget(target) ||
    ![target.role, target.actionRole].some((role) => /^(?:ControlType\.)?button$/iu.test(role))
  )
    return;
  if (
    !request.approved &&
    !directVoiceInput(
      { operation: 'invoke' },
      { label: target.label, role: 'Button' },
      { ...identity, foreground: true },
    )
  )
    return;
  return target;
}

// One observed control, one foreground window, one input. The selector can
// identify a group, but cannot supply coordinates or generate actions.
export async function activateVisible(
  control,
  request,
  capability,
  signal,
  language,
  applications,
  beforeInput,
  select,
  trace,
) {
  await control.begin(request.label, { signal });
  const session = control.session;
  session.liveInput = liveInputPolicy(control, session, {
    waitForSpeech: capability.waitForSpeech,
    beforeInput,
  });
  session.spokenCaption = request.spoken && !request.channel && !!request.description;
  session.nativeOnlyApplications = ['discord'];
  if (request.launcher) session.steamGame = { name: 'Cyberpunk 2077', play: true };
  const toolbar = addressFocus(request);
  const observe = {
    action: 'observe',
    vision: !request.channel && !toolbar,
    visualWindow: request.binding,
  };
  let view = await control.execute(observe, signal, {
    windowOnly: true,
    preferNative: !!request.description && !request.entry,
  });
  signal.throwIfAborted();
  const channel = request.channel === true;
  const choose = async () => {
    if (
      view.window?.windowId !== request.binding.windowId ||
      !acceptsObservation(request, session.target)
    )
      return;
    if (channel) return request.spoken && nativeNavigation(view, request.label, request.caption);
    if (toolbar) {
      const field = nativeAddress(view);
      trace?.(field ? 'nativeAddressMatched' : 'nativeAddressMissing');
      return field;
    }
    if (view.window.controlsTruncated && !view.screenAvailable) trace?.('nativeTreePartial');
    // A matched native edit must retain its identity as an edit. A
    // similarly named button or a different suggestion is not equivalent.
    if (request.fieldOnly || view.uniqueVisualMatch) {
      const target = groundedChoice(view, request);
      if (view.uniqueVisualMatch) trace?.(target ? 'visualChoice' : 'visualFiltered');
      return target;
    }
    const hit =
      (request.entry ? undefined : visibleButton(view, session.target, request)) ??
      groundedChoice(view, request);
    if (hit || view.visualPeerCount) return hit;
    // Never ask the selector to recount a partial visual group. A bare
    // number can also be part of a title missing from the native tree.
    if (
      !request.entry &&
      positionRequest(request.description) &&
      (view.screenAvailable || /(?:^|\s)\d+(?:\s|$)/u.test(request.description))
    )
      return;
    try {
      return await chooseVisible(view, request, select, signal, trace);
    } catch (error) {
      signal.throwIfAborted();
      if (
        view.visionStatus !== 'native' ||
        !['COMPUTER_PLAN_JSON', 'COMPUTER_PLAN_SCHEMA'].includes(error?.code)
      )
        throw error;
      trace?.('choiceInvalid');
    }
  };
  let target = await choose();
  // Retry only the read, before any input. Never reinterpret an uncertain
  // or failed dispatch as a request to click a second time.
  if (
    !target &&
    !toolbar &&
    !channel &&
    request.description &&
    view.visionStatus === 'native' &&
    view.window?.windowId === request.binding.windowId &&
    acceptsObservation(request, session.target)
  ) {
    trace?.('visualFallback');
    view = await control.execute(observe, signal, { windowOnly: true });
    signal.throwIfAborted();
    if (view.screenAvailable) target = await choose();
  }
  if (view.screenAvailable) trace?.(target ? 'visualMatched' : 'visualMiss');
  if (!target && view.visionStatus === 'failed') return receipt('visionFailed', language);
  if (!target)
    return receipt(
      channel ? 'channelMissing' : request.entry ? 'missingField' : 'missingButton',
      language,
    );
  const selected = (current) => {
    const state = discordObservation(current);
    if (target.kind === 'server')
      return state?.activeServer && channelWords(state.activeServer) === channelWords(target.name);
    if (target.kind === 'settings') return false;
    return state?.activeChannel && channelWords(state.activeChannel) === channelWords(target.name);
  };
  if (channel && selected(view)) return receipt('success', language, 0, true);
  await capability.waitForSpeech(signal);
  signal.throwIfAborted();
  const action = {
    targetId: target.targetId,
    observationId: view.observationId,
    ...(request.entry
      ? { action: 'enter_text', mode: 'replace', text: request.entry }
      : { action: 'click', button: 'left', clickCount: 1 }),
  };
  try {
    const result = await applications.operation(
      randomUUID(),
      action,
      async () => {
        signal.throwIfAborted();
        capability.phase?.('acting');
        const observed = await control.execute(
          action,
          signal,
          request.entry
            ? { spokenEntry: request.entry }
            : { exactClickLabel: target.untrustedLabel?.trim() },
        );
        return {
          ok:
            observed?.ok === true &&
            (!request.entry || (observed.typed === true && observed.submitted === false)),
        };
      },
      signal,
    );
    signal.throwIfAborted();
    if (!result?.ok) return receipt('uncertain', language, 1);
    if (channel && target.kind !== 'settings') {
      capability.phase?.('verifying');
      for (const ms of [100, 250, 450]) {
        await delay(ms, undefined, { signal });
        const current = await control.execute({ action: 'observe', vision: false }, signal, {
          windowOnly: true,
        });
        if (!acceptsObservation(request, session.target)) break;
        if (selected(current)) return receipt('success', language, 1, true);
      }
      return receipt('uncertain', language, 1);
    }
    const outcome = request.entry
      ? 'written'
      : target.editable || target.actionRole === 'field'
        ? 'fieldClicked'
        : 'pressed';
    return { ...receipt(outcome, language, 1, true), reason: 'completed' };
  } catch (error) {
    signal.throwIfAborted();
    if (error.inputPerformed === false)
      trace?.(/^COMPUTER_[A-Z_]{1,48}$/u.test(error.code) ? error.code : 'inputPreflightRejected');
    return inputFailure(error, language, true);
  }
}

export function acceptsObservation(request, native) {
  return (
    sameWindow(request.binding, native) &&
    !native.modal &&
    !native.sensitive &&
    (!request.channel || native.applicationKind === 'discord') &&
    (!request.launcher || isCyberpunkLauncherWindow(native))
  );
}

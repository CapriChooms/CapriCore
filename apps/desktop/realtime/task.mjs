// SPDX-License-Identifier: GPL-3.0-only
import { ComputerControl } from '../computer-control.mjs';
import { ComputerAgent } from '../computer-agent.mjs';
import { sameObservedPage, sameProcess } from '../computer-task-scope.mjs';
import { awaitInference } from './model-response.mjs';
import { confirmedCaption, liveVision, frameText } from './live-vision.mjs';
import { acceptsObservation, activateVisible } from './visible-control.mjs';
import { positionRequest } from './control-choice.mjs';

// Providers can leave a stream pending after cancellation. Detach only
// inference, never the input writer or the release of held keys.
function cancellablePlan(plan, trace) {
  const wrap = (fn) =>
    typeof fn === 'function'
      ? Object.assign(
          (state, options) =>
            awaitInference(options.signal, () => fn(state, { ...options, live: true, trace })),
          fn,
        )
      : fn;
  const result = wrap(plan);
  if (result?.inWindow) result.inWindow = wrap(plan.inWindow);
  if (result?.outline) result.outline = wrap(plan.outline);
  return result;
}

// Each spoken goal gets a short-lived ordinary task with its own cancellation,
// target, verification and key cleanup. The parent keeps the actual Escape
// registration and indicator continuously, including between commands.
export async function desktopTask(
  parent,
  capability,
  goal,
  signal,
  agentOptions,
  previousTask,
  {
    withinWindow = false,
    tabGuard,
    beforeInput,
    applicationName,
    visible,
    traceActions,
    trace,
    voiceAuthority,
    requestedLabel,
  } = {},
) {
  const owner = parent.requireSession();
  if (
    owner.realtime !== capability ||
    !capability.desktop ||
    capability.mode !== 'live' ||
    owner.maxSteps <= owner.steps
  )
    throw Error('No desktop session');
  const bound = AbortSignal.any([signal, owner.controller.signal]);
  // Long procedures can legitimately take several model round trips. Only
  // progress observed after a real action renews the stall timeout. The
  // original session's deadline, step limit and Escape binding never change.
  const remaining = Math.max(0, Math.floor(owner.deadline - parent.now()));
  const deadline = AbortSignal.timeout(remaining);
  const stalled = new AbortController();
  const changed = new AbortController();
  const taskSignal = AbortSignal.any([bound, deadline, stalled.signal, changed.signal]);
  const valid = () =>
    !taskSignal.aborted &&
    parent.session === owner &&
    owner.ready &&
    parent.allowed() &&
    capability.valid() &&
    parent.now() < owner.deadline;
  bound.throwIfAborted();
  const guard = async (operation, monitor = false) => {
    try {
      return await operation();
    } catch (error) {
      if (
        !bound.aborted &&
        !changed.signal.aborted &&
        (monitor || error?.code === 'COMPUTER_FOREGROUND_CHANGED')
      ) {
        trace?.(
          error?.code === 'COMPUTER_FOREGROUND_CHANGED'
            ? 'foregroundChanged'
            : 'foregroundCheckFailed',
        );
        changed.abort();
      }
      throw error;
    }
  };
  const checkTab =
    tabGuard &&
    (() =>
      guard(async () => {
        if (!(await tabGuard())) throw Error('The active tab changed.');
      }, true));
  const control = new ComputerControl({
    ...parent,
    liveObservation: true,
    // Check the page for every planned input. A successful click can
    // legitimately navigate, so compare against the latest observation.
    checkSurface: (target, signal) =>
      guard(async () => {
        const command = { action: 'computer_state', liveObservation: 'controls', windowOnly: true };
        const observer = capability.observation;
        const fresh = observer
          ? await observer.readState({ ...command, verifySurface: true }, { signal })
          : await parent.bridge(command, { signal });
        if (
          !fresh?.ok ||
          fresh.sensitive ||
          !target.windowId ||
          fresh.windowId !== target.windowId ||
          !sameProcess(target, fresh) ||
          !sameObservedPage(target, fresh, target.untrustedTitle, fresh.untrustedTitle)
        )
          throw Object.assign(Error('The active document changed.'), {
            code: 'COMPUTER_FOREGROUND_CHANGED',
            inputPerformed: false,
          });
      }, true),
    ...(capability.observation && {
      // Pin each observation separately. A verified launch can legitimately
      // switch applications before the next step takes a new observation.
      pinObservation: async (signal) => {
        const check = await guard(() => capability.observation.pin(signal), true);
        return () => guard(check, true);
      },
    }),
    observationTrace: trace,
    describe: liveVision(async (original) => {
      const focus = visible?.description && !visible.launcher && parent.focusFrame?.(original);
      if (focus) trace?.('visionWindow');
      const input = focus?.frame ?? original;
      const readText = frameText(input, parent.readSteamText);
      const confirmed = await confirmedCaption(input, visible, readText);
      if (confirmed) {
        trace?.('captionConfirmed');
        return focus ? focus.project(confirmed) : confirmed;
      }
      const { native, bounds, ocrPng, ocrWidth, ocrHeight, ...frame } = input;
      const scene = await parent.describe({
        ...frame,
        trace,
        ...(visible &&
          !visible.launcher &&
          (visible.description
            ? {
                locateControl: {
                  label: visible.label,
                  ...(!visible.entry &&
                    visible.description !== visible.label && {
                      description: visible.description,
                    }),
                  ...(visible.entry
                    ? { field: true }
                    : { position: positionRequest(visible.description) }),
                  ...(visible.buttonOnly && { buttonOnly: true }),
                },
              }
            : { locateButton: visible.label })),
        readText,
        selectCaption: agentOptions.plan?.selectVisible,
      });
      if (visible && scene) trace?.(scene.targets?.length ? 'visionHasTargets' : 'visionNoTargets');
      return focus ? focus.project(scene) : scene;
    }, trace),
    ...((tabGuard || visible || capability.observation) && {
      bridge: async (command, options) => {
        // Cleanup must be possible even if the owner changed app mid-step.
        if (command.action !== 'computer_release') {
          taskSignal.throwIfAborted();
          // Reads can check the tab here. For writes all asynchronous checks
          // must finish inside the speech gate, before its final revision check.
          if (checkTab && command.action === 'computer_state') await checkTab();
          taskSignal.throwIfAborted();
        }
        const result =
          capability.observation && command.action === 'computer_state' && command.liveObservation
            ? await guard(() =>
                capability.observation.readState(
                  visible?.channel ? { ...command, navigationOnly: true } : command,
                  options,
                ),
              )
            : await parent.bridge(command, options);
        if (
          visible &&
          command.action === 'computer_state' &&
          !acceptsObservation(visible, result)
        ) {
          changed.abort();
          taskSignal.throwIfAborted();
        }
        return result;
      },
    }),
    allowed: valid,
    canStart: valid,
    currentTurn: () => owner.id,
    maxSteps: owner.maxSteps - owner.steps,
    timeoutMs: remaining,
    registerEscape: valid,
    unregisterEscape: () => {},
    showBorder: () => {
      if (!valid()) throw Error('Stopped');
    },
    hideBorder: () => {},
    emit: (event) => {
      if (valid() && event.type === 'computer.input') parent.emit(event);
    },
  });
  const agent = new ComputerAgent({
    ...agentOptions,
    control,
    instant: undefined,
    plan: cancellablePlan(agentOptions.plan, trace),
    emit(event) {
      if (!valid()) return;
      agentOptions.emit?.(event);
      if (event.type === 'computer.task') capability.phase?.(event.phase);
    },
  });
  const watchdog = setTimeout(() => stalled.abort(), 90000);
  watchdog.unref?.();
  let steps = 0;
  const checkInput =
    (beforeInput || checkTab) &&
    (async (signal) => {
      const commit = beforeInput && (await guard(() => beforeInput(signal), true));
      if (checkTab) await checkTab();
      return commit;
    });
  try {
    if (visible) {
      const result = await activateVisible(
        control,
        visible,
        capability,
        taskSignal,
        agent.language(),
        agentOptions.applications,
        checkInput,
        agentOptions.plan?.selectVisible,
        trace,
      );
      steps = result.steps;
      return result;
    }
    const result = await agent.run(goal, {
      signal: taskSignal,
      previousTask,
      withinWindow,
      applicationName,
      lockedWindow: !!tabGuard,
      requestedLabel,
      realtime: true,
      voiceAuthority,
      waitForSpeech: capability.waitForSpeech,
      beforeInput: checkInput,
      onProgress: () => {
        if (!taskSignal.aborted) watchdog.refresh();
      },
    });
    steps = result.steps ?? 0;
    taskSignal.throwIfAborted();
    return { ...result, reason: agent.lastOutcome?.reason, failure: agent.lastFailure };
  } catch (error) {
    bound.throwIfAborted();
    if (changed.signal.aborted)
      return { ok: false, steps, reason: 'changed', summary: agent.message('foreground') };
    if (deadline.aborted || stalled.signal.aborted)
      throw Object.assign(new Error('Task deadline reached'), { code: 'COMPUTER_TASK_TIMEOUT' });
    throw error;
  } finally {
    clearTimeout(watchdog);
    traceActions?.(agent.trace);
    if (control.session || control.stopping) await control.stop({ blockTurn: false });
    owner.steps += Math.max(1, steps, agent.snapshot().steps ?? 0);
  }
}

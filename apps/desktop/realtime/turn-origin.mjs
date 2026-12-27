// SPDX-License-Identifier: GPL-3.0-only
import { completeTabView, realtimeError } from './instant.mjs';
import { identity, sameWindow, TurnScope } from './surfaces.mjs';
import { isBrowser } from './commands.mjs';
import { awaitRead } from './model-response.mjs';

const changed = () => realtimeError('COMPUTER_FOREGROUND_CHANGED');

async function foregroundIdentity(s, signal) {
  signal.throwIfAborted();
  const current = await s.observation.readState(
    { action: 'computer_state', liveObservation: 'identity' },
    { signal },
  );
  await s.turn.checkForeground();
  signal.throwIfAborted();
  if (
    !current?.ok ||
    !current.foreground ||
    current.sensitive ||
    current.modal ||
    current.loading ||
    !sameWindow(current, current) ||
    !s.capability.valid()
  )
    throw changed();
  return current;
}

// Only recover a failed observation, never replay a dispatched input. A
// relative wheel request can use the surface under the pointer. Absolute
// positions, repeats and sequences still require the original document.
export async function recoverScrollView(s, command, signal) {
  if (
    command?.kind !== 'scroll' ||
    command.boundary ||
    command.restorePercent !== undefined ||
    command.document ||
    command.sourcePage ||
    command.steps ||
    !s.voiceAuthority?.() ||
    !s.turn?.checkForeground ||
    !s.observation?.readState
  )
    return;
  const current = await foregroundIdentity(s, signal);
  if (!current.executable || !s.scope.matchesWindow(current)) throw changed();
  const browser = isBrowser(current.executable);
  const view = await s.instant.view(identity(current), signal, browser ? 'snapshot' : 'wheel');
  await s.turn.checkForeground();
  signal.throwIfAborted();
  if (
    !s.voiceAuthority() ||
    !sameWindow(current, view) ||
    !view.foreground ||
    view.sensitive ||
    view.modal ||
    view.loading ||
    view.tabStripIncomplete ||
    (browser ? current.untrustedTitle !== view.untrustedTitle : !view.wheelOnly)
  )
    throw changed();
  s.ticket?.stage('scrollViewRecovered');
  return view;
}

// Keep only native identity evidence while the interpreter runs. No page
// content, text or screenshots are sent to the intent model.
async function reference(s, signal, failedRead, discovered) {
  const discover = () => s.instant.view(null, signal);
  let view;
  try {
    view = s.channels
      ? await s.channels.acquire(discover, signal)
      : await awaitRead(signal, discover);
  } catch (error) {
    signal.throwIfAborted();
    if (['COMPUTER_TARGET_STALE', 'COMPUTER_APPLICATION_UNAVAILABLE'].includes(error?.code))
      failedRead?.(error.code);
    throw error;
  }
  if (!view.foreground || view.sensitive || !s.capability.valid()) throw changed();
  discovered?.();
  // A bounded scan of a native window can expire without ever seeing
  // a tab. Do not demand proof of a tab strip that need not exist.
  const requiresTabs =
    isBrowser(view.executable) || view.controls.some((row) => row.browserTab || row.tabGroup);
  const complete = !requiresTabs
    ? view
    : await completeTabView(view, {
        signal,
        snapshot: () => s.instant.view(view, signal, 'snapshot'),
        capability: { valid: s.capability.valid, matches: (other) => sameWindow(view, other) },
      });
  signal.throwIfAborted();
  return {
    ...TurnScope.capture(complete),
    executable: complete.executable,
    nativeSurface:
      !requiresTabs &&
      !complete.modal &&
      !complete.loading &&
      (complete.tabStripIncomplete || complete.controls.length === 0),
  };
}

// Foreground epochs catch A -> B -> A, but two tabs in the same window
// share an epoch. Start the page read in parallel with classification.
export function prepareOrigin(s, signal, restricted) {
  if (!restricted && (!s.observation || s.scope.bound)) return;
  const controller = new AbortController();
  const nativeBudget = AbortSignal.timeout(1800);
  let discovering = true;
  let unavailable;
  const reading = reference(
    s,
    AbortSignal.any([signal, controller.signal]),
    (code) => {
      unavailable = code;
    },
    () => {
      discovering = false;
    },
  )
    .catch((error) => {
      if (!controller.signal.aborted && !signal.aborted)
        s.ticket?.stage(
          unavailable ??
            (error?.code === 'COMPUTER_FOREGROUND_CHANGED' ? 'originChanged' : 'originUnavailable'),
        );
      return null;
    })
    .finally(() => {
      discovering = false;
    });
  return {
    // A reply, cancellation or explicit launch never waits for a page.
    [Symbol.dispose]: () => controller.abort(),
    // A failed UIA tree is not evidence that the foreground changed. Use
    // the independent identity reader only for supported single-window routes.
    // Never recover from a failed tab, sensitive field, or foreground epoch check.
    async nativeTarget(single, allowTimeout = single) {
      if (restricted || !s.turn?.checkForeground || !s.observation?.readState) return;
      // Classification and discovery share a budget. A stuck native tree
      // must not delay a fresh, pinned screenshot by a full UIA timeout.
      // Never abandon an in-progress page check or a browser tab binding.
      if (allowTimeout && discovering) {
        try {
          await awaitRead(AbortSignal.any([signal, nativeBudget]), () => reading);
        } catch (error) {
          signal.throwIfAborted();
          if (!nativeBudget.aborted) throw error;
          const current = await foregroundIdentity(s, signal);
          if (
            discovering &&
            current.executable &&
            !isBrowser(current.executable) &&
            current.applicationKind !== 'discord' &&
            s.scope.matchesWindow(current)
          ) {
            controller.abort();
            s.ticket?.stage('originReadTimeout');
            return { binding: identity(current), executable: current.executable, kind: 'surface' };
          }
        }
      }
      const source = await reading;
      // Resolve the target against a fresh view of the same application.
      if (source?.nativeSurface && !source.page?.tab && s.scope.matchesWindow(source.window)) {
        await s.turn.checkForeground();
        signal.throwIfAborted();
        return { binding: source.window, executable: source.executable, kind: 'surface' };
      }
      if (source && single) {
        if (!s.scope.adopt(source)) throw changed();
        return { binding: source.window, executable: source.executable, kind: 'point' };
      }
      if (source || !unavailable) return;
      const current = await foregroundIdentity(s, signal);
      const binding = identity(current);
      if (current.applicationKind === 'discord') return { binding, kind: 'discord' };
      if (current.executable && !isBrowser(current.executable))
        return { binding, executable: current.executable, kind: 'surface' };
    },
    async adopt(command) {
      const source = await reading;
      signal.throwIfAborted();
      if (!source && unavailable) {
        await s.turn?.checkForeground?.();
        signal.throwIfAborted();
        const view = !restricted && (await recoverScrollView(s, command, signal));
        if (view) return { scrollView: view };
        throw realtimeError('COMPUTER_APPLICATION_UNAVAILABLE');
      }
      if (!source || (restricted && !source.page?.tab) || !s.scope.adopt(source)) throw changed();
      if (restricted) {
        return async () => {
          const current = await reference(s, signal);
          await s.turn?.checkForeground?.();
          return sameWindow(source.window, current.window) && source.page.tab === current.page?.tab;
        };
      }
    },
  };
}

// A free-form task starts in the context in which it was spoken. After
// its first input the agent may legitimately move to another page or app.
export function taskOrigin(s, visible) {
  const check = s.turn?.checkForeground;
  const source = s.scope.fork();
  if (!source.bound && !check) return;
  return async (signal) => {
    signal.throwIfAborted();
    // For a single pinned control the observation bridge already validates
    // the whole process identity on every read. Only a page binding needs
    // another tab/document read in addition to the foreground epoch.
    if (visible && check && !source.hasPage) {
      if (!source.matchesWindow(visible.binding)) throw changed();
    } else if (source.bound && !source.adopt(await reference(s, signal))) throw changed();
    if (check) await check();
    signal.throwIfAborted();
  };
}

export function firstInput(check) {
  let pending = true;
  return async (signal) => {
    if (!pending) return;
    await check(signal);
    // A native preflight can still refuse the target. Keep the original
    // context until the writer confirms that an input was delivered.
    return () => {
      pending = false;
    };
  };
}

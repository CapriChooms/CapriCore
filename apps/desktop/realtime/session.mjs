// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import {
  calculate,
  ownerCalculatorCalculation,
} from '../../../integrations/desktop-actions/calculator.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { positionRequest } from './control-choice.mjs';
import { clauses } from './sequence.mjs';
import { browserKeys, isBrowser, sessionCommand, commandBody } from './commands.mjs';
import { unboundStateChange, pressedLabel, controlRequest } from './control-request.mjs';
import { SpeechGate, TurnQueue, turnContext, localRecall } from './turns.mjs';
import { awaitInference } from './model-response.mjs';
import { launcherPlay } from './visible-control.mjs';
import { manageWindow, windowRequest, recoverTabView } from './window-command.mjs';
import { portableOperations, portableRequest } from './portable-windows.mjs';
import { tabVariant } from './tab-variant.mjs';
import { documentChange, pageId, selectedTab, TurnScope } from './surfaces.mjs';
import { directReading, sameReading, textPage } from './reading.mjs';
import { collectTabs, excerpt } from './tab-survey.mjs';
import { needsLookup, locateInteraction, previewForm, runForm, unchangedForm } from './forms.mjs';
import { appQueries } from './model-actions.mjs';
import {
  arithmeticQuestion,
  desktopCommand,
  guardedRequest,
  modelRoute,
  shortEndpoint,
  spokenSearch,
  tabRestricted,
} from './routing.mjs';
import {
  desktopDestination,
  launchDestination,
  spokenRequest,
  startDesktopRequest,
  uncertainSite,
} from './desktop.mjs';
import { guidance, marker } from './guide.mjs';
import { openedMessage } from './inbox.mjs';
import { captureLabel, isMedia } from './media.mjs';
import {
  canNavigateWindow,
  completeTabView,
  requiresTabStrip,
  identity,
  inputFailure,
  InstantControl,
  receipt,
  sameWindow,
} from './instant.mjs';
import { message } from './messages.mjs';
import { readingFollowUp, returnTrip } from './navigation.mjs';
import { WindowObserver } from './observer.mjs';
import { ForegroundChannels } from './foreground-channels.mjs';
import { firstInput, prepareOrigin, recoverScrollView, taskOrigin } from './turn-origin.mjs';
import {
  addressLabel,
  buttonCaption,
  directVoiceInput,
  fieldMatches,
  calculatorDisplay,
  cleanLabel,
  exactTarget,
  needsConfirmation,
  operationFor,
  resolveLabel,
  sameTarget,
  spokenSelections,
  supportedInBackground,
  verifiedPattern,
} from './targets.mjs';

function picturedEntry(command, view) {
  if (
    command.kind !== 'set' ||
    !command.label ||
    !command.text ||
    command.variants ||
    command.draft ||
    command.steps ||
    addressLabel(command.label) ||
    !directVoiceInput({ operation: 'set' }, { label: command.label, empty: true }, view)
  )
    return;
  return { label: command.label, description: command.label, spoken: true, entry: command.text };
}

// Intent classifiers can describe a single selection either as an activation
// or a task. Keep the operand grounded in speech and use the same policy.
async function spokenTarget(origin, route, goal, vision) {
  if (!origin || route.lockTab || route.applicationName || guardedRequest(goal)) return;
  if (route.kind === 'set' && vision) {
    const request = picturedEntry(route, { foreground: true });
    if (!request) return;
    // On a normal surface use the established native field path first.
    const fallback = await origin.nativeTarget(false, true);
    if (fallback?.kind === 'surface') return { ...request, binding: fallback.binding };
    return;
  }
  const invoke = route.kind === 'invoke';
  const clarify = route.kind === 'clarify';
  if (!invoke && !clarify && route.kind !== 'task') return;
  const body = commandBody(spokenRequest(goal));
  const control = controlRequest(body);
  // The intent classifier has no screen. A complete press instruction
  // can be resolved against the actual controls before asking for a name.
  if (clarify && (!pressedLabel(body) || /[?？]/u.test(body))) return;
  const description =
    (control?.kind === 'select' ? control.label : pressedLabel(body)) ||
    (invoke && route.semantic && route.label);
  const label = invoke ? route.label : description;
  const positional = description && positionRequest(description);
  if (!invoke && !clarify && !route.withinWindow && !positional) return;
  if (description && clauses(description).length !== 1) return;
  const single =
    !!description &&
    (!invoke ||
      !!positional ||
      control?.role === 'Button' ||
      (addressLabel(description) && addressLabel(label)));
  const native = await origin.nativeTarget(single, !!description);
  if (!native) return;
  const { binding } = native;
  if (clarify && native.kind === 'discord') return;
  if (native.kind === 'discord')
    return {
      binding,
      label: goal,
      channel: true,
      spoken: true,
      caption: route.label ?? description,
    };
  if (
    !label ||
    !directVoiceInput({ operation: 'invoke' }, { role: 'Button', label }, { foreground: true })
  )
    return;
  const caption = buttonCaption(label);
  return {
    binding,
    label: caption,
    spoken: true,
    ...(control?.role === 'Button' && { buttonOnly: true }),
    ...(launcherPlay(native, caption) ? { launcher: true } : { description }),
  };
}

const fresh = (then, now, ttl) => now >= then && now - then < ttl;
const modeNames = new Set(['guide', 'background', 'live']);
const launchIssues = ['missingApp', 'chooseApp', 'launchRequested', 'notFocused', 'notMaximized'];
const readOnlyCommand = (command) => ['read', 'guide', 'screen'].includes(command?.kind);
const fieldFor = (view, target) => view.controls.find((c) => c.id === target?.id);
const sameSelection = (view, other) =>
  sameWindow(view, other) &&
  view.executable === other.executable &&
  view.untrustedTitle === other.untrustedTitle;
const safeSummary = ({ ok, steps, reason, summary, verified }) => ({
  ok,
  steps,
  reason,
  summary,
  verified,
});

// One local, revocable session inside ComputerControl. The renderer gets opaque
// window and confirmation tickets, never a native handle, an image or an action
// object. This instance is not a tool, a chat history or a remote control port.
export class RealtimeComputer {
  constructor({
    control,
    allowed,
    available = () => true,
    idle = () => true,
    language = () => 'en',
    reader,
    input,
    observation,
    capture,
    media,
    bindVoice,
    bindDesktopVoice,
    portable,
    commandTrace,
    auditSession,
    fullAccess = () => false,
    interpret,
    matchFields,
    matchCondition,
    speak,
    applications,
    task,
    microphoneReady = () => false,
    model = () => null,
    advise,
    indicate = () => {},
    emit = () => {},
    now = Date.now,
    wait = delay,
  }) {
    Object.assign(this, {
      control,
      allowed,
      available,
      idle,
      language,
      reader,
      input,
      observation,
      capture,
      media,
      bindVoice,
      bindDesktopVoice,
      portable,
      commandTrace,
      auditSession,
      fullAccess,
      interpret,
      matchFields,
      matchCondition,
      speak,
      applications,
      task,
      microphoneReady,
      model,
      advise,
      indicate,
      emit,
      now,
      wait,
    });
    this.choices = new Map();
    this.serial = 0;
    this.listVersion = 0;
    this.endCode = '';
    this.events = [];
    this.liveCounts = {};
  }
  // Only internal event names and numbers, never goal text, desktop labels,
  // microphone samples, screenshots, native exceptions or model replies.
  trace(event, status) {
    if (
      ![
        'command',
        'speech',
        'decode',
        'echo',
        'empty',
        'queued',
        'freeform',
        'asr_recovered',
        'asr_retry_empty',
      ].includes(event)
    )
      this.session?.ticket?.stage(event, status);
    if (event === 'desktop_start') {
      this.liveCounts = {};
      this.lastIntentMs = undefined;
      this.visionTimings = undefined;
      this.visionAt = undefined;
    }
    if (event === 'visionStart') this.visionAt = this.now();
    if (
      ['visionReady', 'visionFailed', 'visionEmpty'].includes(event) &&
      this.visionAt !== undefined
    ) {
      const duration = Math.max(0, Math.round(this.now() - this.visionAt));
      const timings = (this.visionTimings ??= { samples: 0, totalMs: 0, maxMs: 0 });
      timings.samples++;
      timings.totalMs += duration;
      timings.maxMs = Math.max(timings.maxMs, duration);
      this.visionAt = undefined;
    }
    if (
      [
        'command',
        'empty',
        'echo',
        'asr_recovered',
        'asr_retry_empty',
        'ignored',
        'planner',
        'launch',
        ...launchIssues,
        'intent',
        'intent_timeout',
        'intent_invalid',
        'intentTruncated',
        'intentEmpty',
        'intentInvalidFormat',
        'intentUnsafeDraft',
        'intentEcho',
        'document_text',
        'document_vision',
        'visionStart',
        'visionEmpty',
        'visionReady',
        'visionFailed',
        'visionUnchanged',
        'planInvalidSchema',
        'planInvalidJson',
        'planTruncated',
        'voice_interrupt',
        'completed',
        'review',
        'confirm',
      ].includes(event)
    )
      this.liveCounts[event] = (this.liveCounts[event] ?? 0) + 1;
    this.events.push({
      at: this.now(),
      code: 'COMPUTER_RT_' + event.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase(),
      ...(Number.isInteger(status) && { httpStatus: status }),
    });
    if (this.events.length > 32) this.events.shift();
  }
  diagnostics() {
    const s = this.session;
    return {
      active: !!s,
      desktop: !!s?.desktop,
      realtimeMode: s?.mode,
      voice: !!s?.voice,
      ready: !!s?.ready,
      phase: s?.phase ?? 'idle',
      paused: !!s?.paused,
      steps: s ? this.control.session?.steps : undefined,
      events: this.events.slice(),
      counts: { ...this.liveCounts },
      lastIntentMs: this.lastIntentMs,
      ...(this.visionTimings && { visionTimings: { ...this.visionTimings } }),
    };
  }
  get desktop() {
    return this.session?.desktop === true;
  }
  get active() {
    return !!this.session;
  }
  get liveVoice() {
    return this.session?.voice === true;
  }
  get eligible() {
    return this.available() && this.allowed();
  }
  checkModel(session) {
    if (!session.useModel) return true;
    const model = this.model();
    // Keep local controls available during an outage. A provider change
    // still revokes the session. Never start a model request while offline.
    if (session.desktop && !model && !session.planning && session.phase !== 'thinking') return true;
    return session.modelKey != null && session.modelKey === model?.key;
  }
  desktopModel(session) {
    const model = this.model();
    // The core can still be warming up when the microphone was started.
    // Bind once, including when the first request is a local screen shortcut.
    if (model && session.desktop && !session.useModel) {
      session.modelKey = model.key;
      session.useModel = true;
    }
    return model;
  }
  snapshot() {
    const s = this.session;
    const model = this.portable ? null : this.model();
    const available = this.available();
    return {
      active: !!s,
      available,
      ...(this.portable && { portable: process.platform, operations: portableOperations }),
      enabled: this.eligible,
      serial: this.serial,
      microphoneReady: this.microphoneReady(),
      model:
        model && this.advise
          ? { name: cleanLabel(model.name), remote: !!model.remote, vision: !!model.vision }
          : null,
      ...(!s
        ? { phase: 'idle', summary: this.endCode ? message(this.endCode, this.language()) : '' }
        : {
            sessionId: s.id,
            mode: s.mode,
            desktop: s.desktop,
            voice: s.voice,
            useModel: s.useModel,
            paused: s.paused,
            phase: s.phase,
            summary: s.summary,
            ready: s.ready,
            target: s.name,
            steps: this.control.session?.steps ?? 0,
            deadline: this.control.session?.deadline,
            ...(s.observer && { counts: { ...s.observer.counts } }),
            ...(s.result && { result: safeSummary(s.result) }),
            ...(s.pending && {
              confirmation: {
                id: s.pending.id,
                operation: s.pending.op.operation,
                label: s.pending.media
                  ? captureLabel(s.pending.media, this.language())
                  : cleanLabel(s.pending.field.label),
                expires: s.pending.expires,
                proposed: s.pending.proposed,
                ...(s.pending.form && { fields: previewForm(s.pending.form) }),
                ...(s.pending.op.operation === 'set' && { text: s.pending.op.text }),
              },
            }),
          }),
    };
  }
  publish() {
    this.serial++;
    const state = this.snapshot();
    this.emit(state);
    return state;
  }
  notice(code) {
    this.trace(code);
    return { ...this.snapshot(), summary: message(code, this.language()), error: code };
  }
  show(s, phase, summary = message(phase, this.language()), target = null, others = []) {
    if (this.session !== s) return;
    if (s.phase !== phase) this.trace(phase);
    s.phase = phase;
    s.summary = summary;
    s.hintTarget = target;
    s.otherTargets = others;
    this.paint(s, s.observer?.current);
    this.publish();
    if (
      s.desktop &&
      this.speak &&
      (phase === 'answered' ||
        phase === 'guiding' ||
        (phase === 'completed' &&
          (s.result?.reason === 'completed' || s.result?.requestedAnswer))) &&
      summary
    ) {
      // Connecting a local voice may outlive the turn. Keep a cancellable
      // reference until the next turn so a late preview cannot speak over it.
      s.reply?.abort();
      s.reply = new AbortController();
      const signal = AbortSignal.any([
        s.signal,
        s.reply.signal,
        ...(s.turn ? [s.turn.signal] : []),
      ]);
      void Promise.resolve()
        .then(() => {
          if (this.session === s && !signal.aborted && s.summary === summary)
            return this.speak(summary, signal);
        })
        .catch(() => {
          if (this.session === s && !signal.aborted) this.trace('speech_output_failed');
        });
    }
  }
  paint(s, view) {
    if (this.session !== s) return;
    if (s.desktop && s.speech.pending && !s.paused) {
      this.indicate({ text: message('listening', this.language()), phase: 'listening' });
      return;
    }
    if (!view) {
      if (s.desktop) this.indicate({ text: s.summary, phase: s.phase });
      return;
    }
    const { hintTarget: hint } = s;
    const field = hint?.id ? fieldFor(view, hint) : hint;
    const show =
      field &&
      !view.sensitive &&
      (!hint.id || (field.label === hint.label && field.role === hint.role));
    const others = show
      ? (s.otherTargets ?? []).map((prior) => {
          const current = fieldFor(view, prior);
          return current?.label === prior.label && current.role === prior.role
            ? marker(view, current)
            : null;
        })
      : [];
    this.indicate({
      text: s.phase === 'guiding' && (!view.foreground || view.sensitive) ? '' : s.summary,
      phase: s.phase,
      marker: show ? marker(view, field) : null,
      others,
      anchor: { x: view.x + Math.round(view.width / 2), y: view.y + Math.round(view.height / 2) },
    });
  }
  changed(s, view) {
    if (s !== this.session || !s.ready || s.paused) return;
    if (
      s.pending &&
      (view.sensitive ||
        s.pending.page !== pageId(view) ||
        (s.pending.form && !unchangedForm(s.pending.form, view)) ||
        (s.pending.visual && s.pending.visual.stamp !== view.stamp) ||
        (!s.pending.visual &&
          !s.pending.media &&
          !sameTarget(s.pending.field, fieldFor(view, s.pending.field))))
    ) {
      this.dropConfirmation(s);
      this.show(s, 'changed');
    }
    if (!s.hintTarget && !s.recipe && s.phase !== 'guiding') return;
    if (s.recipe && !view.sensitive) {
      const step = guidance(view, s.recipe, null, this.language());
      if (step && (step.text !== s.summary || step.target?.id !== s.hintTarget?.id)) {
        this.show(s, 'guiding', step.text, step.target);
        return;
      }
    }
    // A coordinate-only model hint is tied to one frame and is never clicked.
    if (s.hintTarget && !s.hintTarget.id) s.hintTarget = null;
    this.paint(s, view);
  }
  async windows(signal) {
    if (!this.eligible) return this.notice(this.available() ? 'disabled' : 'unavailable');
    if (this.session) return this.snapshot();
    const version = ++this.listVersion;
    this.choices.clear();
    try {
      const data = await this.control.bridge(
        { action: 'computer_realtime_list' },
        {
          signal,
          stillAllowed: () => this.eligible && !this.session && version === this.listVersion,
        },
      );
      signal?.throwIfAborted();
      if (this.session || !this.eligible || version !== this.listVersion) return this.snapshot();
      if (!data?.ok || !Array.isArray(data.windows)) return this.notice('list');
      const windows = [];
      for (const row of data.windows.slice(0, 64)) {
        if (!sameWindow(row, row) || !cleanLabel(row.executable)) continue;
        const id = randomUUID();
        const name = cleanLabel(row.executable) + ' · ' + cleanLabel(row.untrustedTitle);
        this.choices.set(id, { row, at: this.now(), name, modelKey: this.model()?.key });
        windows.push({ id, name });
      }
      return { ...this.snapshot(), windows };
    } catch {
      return this.notice('list');
    }
  }
  observe(s) {
    const options = { binding: s.binding, signal: s.signal, valid: s.capability.valid };
    const shared = s.channels?.active && sameWindow(s.binding, s.channels.active.binding);
    if (!shared && this.input && s.mode !== 'guide')
      s.input = this.input({ ...options, mode: s.mode });
    const reader = shared ? s.channels.borrow(s.binding) : this.reader(options);
    const observer = new WindowObserver({
      binding: s.binding,
      reader,
      checkForeground: s.turn?.checkForeground,
      capture: this.capture,
      preview: () => !s.desktop || s.phase === 'guiding' || !!s.pending,
      turnSignal: () => (s.desktop ? s.turn?.signal : undefined),
      signal: s.signal,
      now: this.now,
      onChange: (view) => this.changed(s, view),
      onFault: (error) => {
        if (this.session !== s || s.observer !== observer) return;
        if (!s.desktop || !s.capability.valid()) void this.stop(this.lost(s));
        else {
          const drift = error?.code === 'COMPUTER_FOREGROUND_CHANGED';
          if (drift) {
            s.turn?.abort(error);
            s.channels?.close();
          }
          this.dropConfirmation(s);
          this.unbindWindow(s);
          this.show(s, drift ? 'changed' : 'needWindow');
        }
      },
    });
    return observer;
  }
  unbindWindow(s) {
    s.observer?.close();
    s.input?.close();
    s.observer = s.input = s.binding = s.lastStep = null;
    s.name = message('desktop', this.language());
  }
  lost(s) {
    if (!this.eligible) return 'revoked';
    if (!this.checkModel(s)) return 'advisorChanged';
    return s.capability.valid() ? 'windowClosed' : 'hidden';
  }
  async start({ mode, windowId, voice = false, useModel = false, op }, signal) {
    signal?.throwIfAborted();
    const desktop = op === 'desktop';
    if (!this.eligible) return this.notice(this.available() ? 'disabled' : 'unavailable');
    if (this.session || !this.idle() || this.control.session) return this.notice('busy');
    this.trace(desktop ? 'desktop_start' : 'window_start');
    if (desktop) {
      mode = 'live';
      voice = true;
      useModel = !this.portable && !!this.model();
    }
    const chosen = desktop
      ? { at: this.now(), name: message('desktop', this.language()), modelKey: this.model()?.key }
      : this.choices.get(windowId);
    if (!modeNames.has(mode) || !chosen || !fresh(chosen.at, this.now(), 120000))
      return this.notice('stale');
    if (voice && !desktop && (!this.bindVoice || !this.microphoneReady()))
      return this.notice('mic');
    if (
      useModel &&
      ((!desktop && !this.advise) ||
        chosen.modelKey == null ||
        chosen.modelKey !== this.model()?.key)
    )
      return this.notice('advisorChanged');
    this.choices.clear();
    this.listVersion++;
    const ac = new AbortController();
    const s = {
      id: randomUUID(),
      started: performance.now(),
      desktop,
      mode,
      voice,
      useModel,
      modelKey: chosen.modelKey,
      ac,
      signal: ac.signal,
      binding: desktop ? null : identity(chosen.row),
      name: chosen.name,
      paused: false,
      ready: false,
      phase: 'starting',
      summary: message(desktop ? 'connecting' : 'starting', this.language()),
      instant: new InstantControl({
        control: this.control,
        capture: this.capture,
        language: this.language,
        wait: this.wait,
        now: this.now,
      }),
    };
    s.speech = new SpeechGate();
    s.queue = new TurnQueue({
      now: this.now,
      snapshot: () => this.snapshot(),
      trace: (code) => this.trace(code),
      expire: () => {
        s.scrolling = false;
        s.turn?.abort();
        s.queue.clear();
        this.dropConfirmation(s);
        this.show(s, 'queueExpired');
        return this.snapshot();
      },
    });
    s.capability = Object.freeze({
      id: s.id,
      desktop,
      mode,
      voice,
      matches: (view) => sameWindow(view, s.binding),
      waitForSpeech: (signal) => s.speech.wait(signal),
      beforeInput: async (signal) => {
        signal.throwIfAborted();
        try {
          if (s.turn?.checkForeground) await s.turn.checkForeground();
        } catch (error) {
          signal.throwIfAborted();
          throw Object.assign(error, { inputPerformed: false });
        }
      },
      phase: (value) => {
        if (!s.planning || s.turn?.signal.aborted || this.session !== s) return;
        if (value === 'acting') s.preparing = null;
        const phase = value === 'planning' ? 'thinking' : value;
        if (['observing', 'acting', 'thinking', 'verifying'].includes(phase) && s.phase !== phase)
          this.show(s, phase);
      },
      ...(this.input &&
        mode !== 'guide' && {
          dispatch: async (command, options) => {
            options.signal.throwIfAborted();
            if (!sameWindow(s.binding, command)) throw Error('Target changed.');
            const channel = s.input ?? (s.channels?.active && s.channels);
            return channel
              ? channel.dispatch(command, options, s.turn?.checkForeground)
              : this.control.bridge(command, options);
          },
        }),
      get observation() {
        return s.observation;
      },
      valid: () =>
        this.session === s &&
        !s.signal.aborted &&
        this.eligible &&
        this.idle() &&
        this.checkModel(s),
    });
    if (desktop && !this.portable && this.input && this.reader) {
      s.observation = this.observation?.({ signal: s.signal, valid: s.capability.valid });
      s.channels = new ForegroundChannels({
        reader: this.reader,
        input: this.input,
        signal: s.signal,
        valid: s.capability.valid,
        now: this.now,
      });
    }
    this.session = s;
    this.endCode = '';
    const lose = () => {
      if (this.session === s) void this.stop(this.eligible ? 'hidden' : 'revoked');
    };
    s.detach = () => signal?.removeEventListener('abort', lose);
    signal?.addEventListener('abort', lose, { once: true });
    this.publish();
    let failure = 'escape';
    try {
      await this.control.beginRealtime(s.capability, s.signal);
      s.signal.throwIfAborted();
      const session = this.control.requireSession();
      if (session.realtime !== s.capability) throw Error('Control session changed.');
      session.controller.signal.addEventListener('abort', lose, { once: true });
      if (!desktop) {
        failure = 'stale';
        s.observer = this.observe(s);
        const view = await s.observer.start();
        if (!sameSelection(view, chosen.row)) throw Error('Selected window changed.');
      }
      if (voice) {
        failure = desktop ? 'micUnavailable' : 'mic';
        s.releaseVoice = await (desktop ? this.bindDesktopVoice : this.bindVoice)({
          signal: s.signal,
          onEvent: (code, utterance, recognition) => {
            if (this.session !== s) return;
            if (Number.isInteger(utterance)) {
              s.speech.finish(utterance);
              if (s.turn && code !== 'command') this.paint(s, s.observer?.current);
            }
            this.trace(code);
            if (code === 'empty')
              this.commandTrace?.begin('', '', true, 'asr', recognition)?.finish('empty');
            if (code === 'empty' && s.phase === 'listening') this.show(s, 'noSpeech');
            if (code === 'echo' && s.phase === 'listening')
              this.show(s, 'ready', message('spoken', this.language()));
          },
          onLost: (reason) => {
            if (this.session === s) void this.stop(reason === 'micStalled' ? reason : 'micLost');
          },
          ...(desktop && {
            shortEndpoint: (text) =>
              shortEndpoint(text) || !!returnTrip(text, s.tabStart, this.now()),
            onDecode: () => {
              if (this.session === s) this.trace('decode');
              if (s.ready && !s.turn && !s.pending && !s.paused && this.session === s)
                s.channels?.prepareRead(s.observation);
            },
          }),
          onSpeech: (utterance) => {
            if (s.desktop && s.turn && !s.turn.signal.aborted) {
              s.speech.start(utterance);
              this.paint(s, s.observer?.current);
            }
            this.trace('speech');
            this.interrupt(s);
            if (s.ready && !s.turn && !s.pending && !s.paused && this.session === s) {
              s.observation?.warm?.();
              s.channels?.warm((signal) => s.instant.view(null, signal, 'metadata'));
            }
          },
          onText: (text, recognition) => {
            s.speech.finish(undefined);
            return this.command(s, text, true, undefined, undefined, recognition);
          },
        });
      }
      s.signal.throwIfAborted();
      this.control.requireSession();
      s.ready = true;
      this.show(
        s,
        'ready',
        message(voice ? 'spoken' : mode === 'guide' ? 'guide' : 'ready', this.language()),
      );
      return this.snapshot();
    } catch (error) {
      if (this.session === s) await this.stop(error?.code === 'MIXED' ? 'mixed' : failure);
      return this.snapshot();
    }
  }
  dropConfirmation(s) {
    clearTimeout(s.confirmationTimer);
    s.pending = null;
  }
  interrupt(s) {
    if (s !== this.session || !s.ready || s.paused) return;
    // A speech onset can be noise or our own playback. Stop a continuous
    // motion promptly, but don't lose a finalized command to an empty onset.
    if (s.scrolling) {
      s.scrolling = false;
      s.turn?.abort();
    }
    if (!s.turn && !s.pending) this.show(s, 'listening');
  }
  async stop(reason = 'stopped') {
    this.listVersion++;
    this.choices.clear();
    const s = this.session;
    if (!s) return this.snapshot();
    this.session = null;
    this.endCode = reason;
    this.trace(reason);
    if (s.desktop && this.auditSession) {
      try {
        this.auditSession(
          { traceId: s.id, source: 'desktop', started: s.started },
          { ...this.liveCounts, ready: s.ready },
        );
      } catch {
        // Diagnostics must never delay releasing desktop input.
      }
    }
    s.queue.clear();
    this.dropConfirmation(s);
    s.detach();
    s.turn?.abort();
    s.instant.clear();
    s.observation?.close();
    s.channels?.close();
    s.input?.close();
    s.observer?.close();
    s.ac.abort();
    s.releaseVoice?.();
    this.publish();
    if (this.control.session?.realtime === s.capability || this.control.stopping)
      await this.control.stop({ blockTurn: false });
    return this.snapshot();
  }
  async invoke(input, signal) {
    signal?.throwIfAborted();
    if (this.portable && !portableOperations.includes(input.op)) return this.notice('unavailable');
    if (input.op === 'status') return this.snapshot();
    if (input.op === 'windows') return this.windows(signal);
    if (input.op === 'start' || input.op === 'desktop') return this.start(input, signal);
    const s = this.session;
    if (!s || s.id !== input.sessionId) return this.snapshot();
    if (input.op === 'stop') return this.stop();
    if (input.op === 'pause' || input.op === 'resume') {
      if (s.paused === (input.op === 'pause')) return this.snapshot();
      return this.command(s, input.op, false, undefined, { kind: input.op });
    }
    if (input.op === 'confirm' || input.op === 'cancel') {
      const pending = s.pending;
      if (!pending || pending.id !== input.id) return this.snapshot();
      this.dropConfirmation(s);
      if (input.op === 'cancel') {
        this.show(s, 'cancelled');
        return this.snapshot();
      }
      return this.command(s, '', false, pending);
    }
    if (input.op === 'command') return this.command(s, input.text, false);
    return this.snapshot();
  }
  async command(s, goal, voice = false, confirmed, sessionControl, recognition) {
    if (
      this.session !== s ||
      !s.ready ||
      typeof goal !== 'string' ||
      goal.length > (s.desktop ? 8000 : 1024) ||
      /[\p{Cc}\p{Cf}]/u.test(goal) ||
      (!goal.trim() && !confirmed)
    )
      return this.snapshot();
    const utterance = goal.trim();
    if (s.desktop && voice) goal = spokenRequest(goal);
    if (
      s.desktop &&
      voice &&
      !confirmed &&
      !s.pending &&
      (!goal || /^(?:yeah|uh huh|uh-huh|mm hmm|ага|угу)$/iu.test(goal))
    ) {
      this.commandTrace?.begin(utterance, goal, voice, 'freeform', recognition)?.finish('ignored');
      if (!s.turn && !s.paused) this.show(s, 'ready', message('spoken', this.language()));
      return this.snapshot();
    }
    if (!goal && !confirmed) return this.snapshot();
    if (s.desktop && voice && /^(?:confirm action|подтверждаю действие)$/iu.test(goal)) {
      const pending = s.pending;
      if (!pending || this.now() >= pending.expires || s.turn) return this.snapshot();
      this.dropConfirmation(s);
      confirmed = pending;
    }
    const command =
      sessionControl ??
      (confirmed ? null : s.desktop ? desktopCommand(goal) : sessionCommand(goal));
    const initial = confirmed ? 'approved' : (command?.kind ?? 'freeform');
    const ticket = this.commandTrace?.begin(utterance, goal, voice, initial, recognition);
    if (command?.kind === 'stop' || !s.capability.valid()) {
      const reason = command?.kind === 'stop' ? 'stopped' : this.lost(s);
      if (command?.kind === 'stop') this.trace('stop');
      ticket?.finish(reason);
      return this.stop(reason);
    }
    if (s.paused && command?.kind !== 'resume') {
      ticket?.finish('paused');
      return this.snapshot();
    }
    // Repeating the same utterance while the first classification is still
    // pending must not reset its latency. Never debounce input or navigation.
    if (
      voice &&
      !confirmed &&
      s.desktop &&
      (s.pendingInterpretation === utterance || s.preparing === utterance) &&
      s.turn &&
      !s.turn.signal.aborted &&
      !s.queue.waiting.length
    ) {
      ticket?.finish(s.preparing ? 'alreadyPlanning' : 'alreadyInterpreting');
      this.paint(s, s.observer?.current);
      return this.snapshot();
    }
    // A confirmed new utterance may interrupt speech, even if a writer
    // is still releasing its keys. An onset alone can be playback or noise.
    s.reply?.abort();
    s.reply = null;
    const cancel = command?.kind === 'cancelTask';
    // Decide by the work blocking us, never by the vocabulary of the new
    // utterance. Preserve short bursts of native input in order. Don't throw
    // away another command submitted while the previous writer releases keys.
    const takeover =
      s.desktop &&
      !confirmed &&
      s.turn &&
      !s.turn.signal.aborted &&
      (s.turn.readOnly ||
        s.planning ||
        s.phase === 'thinking' ||
        this.now() - s.turnStarted >= 1000);
    if (cancel || takeover) this.replaceTurn(s, { cancel });
    if (cancel) {
      ticket?.finish('cancelled');
      return this.snapshot();
    }
    const immediate = ['pause', 'haltScroll'].includes(command?.kind);
    if (immediate || s.scrolling) {
      s.scrolling = false;
      s.turn?.abort();
      s.queue.clear();
    }
    const run = (scope) =>
      this.runTurn(s, { goal, utterance, voice, confirmed, command, scope, ticket, initial });
    try {
      return await (immediate ? run(new TurnScope()) : s.queue.submit(run));
    } finally {
      ticket?.finish('notRun');
    }
  }
  replaceTurn(s, { cancel = false, keepWaiting = false }) {
    s.queue.supersede({ keepWaiting });
    s.turn?.abort();
    s.scrolling = false;
    this.dropConfirmation(s);
    s.previous = s.reading = s.tabStart = s.recall = undefined;
    s.instant.clear();
    s.result = null;
    this.trace(cancel ? 'task_cancel' : 'voice_interrupt');
    this.show(s, cancel ? 'cancelled' : 'switching');
  }
  requireLatest(s, signal) {
    signal.throwIfAborted();
    // A newer utterance may already be queued while a previous writer
    // releases its keys. Do not start stale observation or inference.
    if (s.desktop && s.queue.waiting.length) {
      this.replaceTurn(s, { keepWaiting: true });
      signal.throwIfAborted();
    }
  }
  beginThinking(s, signal) {
    this.requireLatest(s, signal);
    this.show(s, 'thinking');
  }
  async runTurn(s, { goal, utterance, voice, confirmed, command, scope, ticket, initial }) {
    if (this.session !== s || !s.ready || (s.paused && command?.kind !== 'resume'))
      return this.snapshot();
    if (!s.capability.valid()) return this.stop(this.lost(s));
    s.scope = scope;
    s.reply?.abort();
    s.reply = null;
    if (s.desktop && !confirmed) {
      command ??= readingFollowUp(goal, s.reading, this.now());
      if (voice) command ??= returnTrip(goal, s.tabStart, this.now());
    }
    const scrollOnly = (step) => ['scroll', 'repeatScroll'].includes(step?.kind);
    if (
      !scrollOnly(command) &&
      !(
        command?.kind === 'navigation' &&
        !command.query &&
        !command.follow &&
        command.steps.every(scrollOnly)
      )
    )
      s.tabStart = undefined;
    s.reading = undefined;
    s.turn?.abort();
    this.dropConfirmation(s);
    s.recipe = null;
    s.result = null;
    const turn = (s.turn = new AbortController());
    // Only the native microphone entry point sets voice. Never carry the
    // authority of one spoken turn into a queued or typed request.
    s.voiceAuthority =
      voice && s.desktop && s.mode === 'live' && this.fullAccess()
        ? () => s.turn === turn && !turn.signal.aborted && s.capability.valid() && this.fullAccess()
        : undefined;
    s.ticket = ticket;
    this.trace(initial);
    s.turnStarted = this.now();
    const signal = AbortSignal.any([s.signal, turn.signal]);
    try {
      if (command?.kind === 'haltScroll') {
        s.instant.clear();
        this.show(s, 'halted');
        return this.snapshot();
      }
      if (command?.kind === 'pause') return this.pause(s);
      if (
        command?.kind === 'resume' ||
        (s.desktop && voice && !s.paused && startDesktopRequest(goal))
      ) {
        if (s.paused) {
          if (!s.desktop) {
            s.observer = this.observe(s);
            await s.observer.start();
          }
          signal.throwIfAborted();
          s.paused = false;
        }
        this.show(s, 'ready', message(s.voice ? 'spoken' : 'ready', this.language()));
        return this.snapshot();
      }
      if (s.desktop && !this.portable && readOnlyCommand(command)) {
        turn.readOnly = true;
        this.requireLatest(s, signal);
      }
      if (s.observation) {
        turn.checkForeground = await s.observation.pin(signal);
        signal.throwIfAborted();
      }
      await this.dispatch(s, { goal, utterance, voice, confirmed, command, signal });
    } catch (error) {
      if (!signal.aborted) {
        if (/^COMPUTER_[A-Z_]{1,48}$/.test(error?.code ?? '')) this.trace(error.code.slice(9));
        if (!s.capability.valid() || (!s.desktop && s.observer?.closed) || s.paused)
          await this.stop(this.lost(s));
        else if (error?.code === 'COMPUTER_FOREGROUND_CHANGED') {
          s.channels?.close();
          this.show(s, 'changed');
        } else if (error?.code === 'COMPUTER_APPLICATION_UNAVAILABLE' && s.desktop && !s.observer) {
          this.show(s, 'needWindow');
        } else if (error?.code === 'COMPUTER_TASK_TIMEOUT') {
          s.queue.clear();
          this.show(s, 'taskTimeout');
        } else if (s.desktop && !s.observer && s.phase === 'observing') this.show(s, 'needWindow');
        else this.show(s, s.phase === 'thinking' ? 'advisor' : 'changed');
      }
    } finally {
      ticket?.finish(
        signal.aborted ? (this.session === s ? 'interrupted' : this.endCode) : s.phase,
        signal.aborted ? undefined : s.result,
      );
      if (s.turn === turn) {
        s.voiceAuthority = undefined;
        s.ticket = null;
        s.turn = null;
        s.channels?.park();
        if (s.desktop && !s.pending && s.phase !== 'guiding') this.unbindWindow(s);
      }
    }
    return this.snapshot();
  }
  pause(s) {
    s.paused = true;
    s.observation?.close();
    s.recall = undefined;
    s.previous = undefined;
    s.instant.clear();
    s.channels?.close();
    this.show(s, 'paused');
    s.input?.close();
    s.observer?.close();
    s.queue.clear();
    return this.snapshot();
  }
  async dispatch(s, { goal, utterance, voice, confirmed, command, signal, scrollView }) {
    signal.throwIfAborted();
    if (this.portable) {
      const valid = s.voiceAuthority;
      if (!voice || !valid?.()) return this.notice('unavailable');
      const request = portableRequest(goal, s.lastLaunch, command, this.now());
      if (!request) return this.done(s, receipt('unsupported', this.language()));
      const session = this.control.requireSession();
      if (session.steps >= session.maxSteps) return this.stop('limit');
      this.show(s, 'acting');
      await s.capability.waitForSpeech(signal);
      signal.throwIfAborted();
      if (!valid()) return this.stop('revoked');
      if (request.operation === 'launch') s.lastLaunch = null;
      const before = session.steps;
      const { outcome, identity } = await this.portable(request, {
        signal,
        valid,
        onAction: () => {
          if (this.control.requireSession() !== session || session.steps >= session.maxSteps)
            throw Error('Control session changed.');
          session.steps++;
        },
        onEvent: (code) => s.ticket?.stage(code),
      });
      signal.throwIfAborted();
      if (!valid()) return this.stop('revoked');
      if (request.operation === 'launch' && outcome === 'success' && identity)
        s.lastLaunch = { name: request.name, identity, until: this.now() + 45000 };
      this.done(
        s,
        receipt(outcome, this.language(), session.steps - before, outcome === 'success'),
      );
      return this.snapshot();
    }
    this.show(s, 'observing');
    if (s.desktop && !confirmed) {
      // The interpreter may also return a read-only command mid-turn.
      if (readOnlyCommand(command)) s.turn.readOnly = true;
      this.unbindWindow(s);
      // Only a free-form follow-up may refer to a previous turn. An explicit
      // shortcut, even a read-only one, ends that context.
      const navigation =
        Object.hasOwn(browserKeys, command?.kind) ||
        ['scroll', 'repeatScroll', 'navigation', 'survey', 'undoText'].includes(command?.kind);
      if (command && !['invoke', 'set'].includes(command.kind)) s.previous = undefined;
      const session = this.control.requireSession();
      if (session.steps >= session.maxSteps) return this.stop('limit');
      const guarded = readOnlyCommand(command) || guardedRequest(goal);
      const request = voice && !command && !guarded && s.voiceAuthority?.() && windowRequest(goal);
      if (request?.panel) {
        s.ticket?.stage('dismissPanel');
        await this.desktopAction(s, goal, null, signal, { withinWindow: true });
        return this.snapshot();
      }
      if (request) {
        s.ticket?.stage('windowAction');
        this.show(s, 'acting');
        this.done(
          s,
          await manageWindow(s, this.control, request, signal, this.language(), this.now()),
        );
        return this.snapshot();
      }
      const catalog =
        !command || (s.voiceAuthority && command.kind === 'invoke' && !command.review)
          ? this.applications
          : undefined;
      let destination;
      if (!guarded && !command?.semantic) {
        destination = desktopDestination(goal, catalog);
        if (!destination && voice && !command && s.voiceAuthority?.())
          destination = spokenSearch(goal);
      }
      if (voice && !destination && uncertainSite(goal, command)) {
        s.previous = undefined;
        s.ticket?.stage('siteClarify');
        s.queue.clear();
        return this.show(s, 'answered', message('siteClarify', this.language()));
      }
      if (command || destination) s.recall = localRecall(this.now(), utterance, command);
      if (!command && this.control.calculateInWindowAllowed?.()) {
        const expression = arithmeticQuestion(goal);
        if (expression) {
          s.recall = undefined;
          this.show(s, 'thinking');
          this.trace('calculation');
          s.previous = undefined;
          try {
            const result = await calculate(
              { action: 'calculate', app: 'calculator', expression, showWindow: false },
              { signal },
            );
            signal.throwIfAborted();
            if (!s.capability.valid() || !this.control.calculateInWindowAllowed())
              return this.stop('revoked');
            const reply = result.displayResult;
            s.previous = turnContext(this.now(), goal, 'verified', reply);
            return this.show(s, 'answered', reply);
          } catch {
            signal.throwIfAborted();
            return this.show(s, 'calculationFailed');
          }
        }
      }
      if (
        destination ||
        (!guarded && ownerCalculatorCalculation(goal) && this.task && this.desktopModel(s))
      ) {
        await this.desktopAction(s, utterance, destination, signal);
        return this.snapshot();
      }
      // Every non-local request goes to the selected model, regardless
      // of its first word, language, or whether the owner typed it.
      // An apparent control label can actually name an application, a site
      // or a whole task. Resolve the meaning before requesting a window tree.
      const ambiguous =
        command &&
        !command.semantic &&
        (!command.role ||
          (command.role === 'Button' &&
            voice &&
            s.voiceAuthority?.() &&
            s.observation?.readState &&
            this.task)) &&
        !command.review &&
        (command.kind === 'invoke' ||
          command.kind === 'set' ||
          (command.kind === 'select' &&
            voice &&
            s.voiceAuthority?.() &&
            s.observation?.readState &&
            this.task &&
            positionRequest(command.label))) &&
        !/["«“]/u.test(utterance);
      if (!command || (ambiguous && this.interpret && this.desktopModel(s))) {
        await this.modelRequest(s, utterance, voice, signal);
        return this.snapshot();
      }
      s.previous = undefined;
      let view;
      try {
        // A non-navigation action will read a full tree through the bound
        // observer. Skip the redundant tab scan unless a page must be matched.
        const detail =
          s.observation && !navigation && !command.sourcePage && !s.scope.hasPage
            ? 'metadata'
            : 'instant';
        const discover = () => s.instant.view(null, signal, detail);
        view =
          scrollView ??
          (s.channels ? await s.channels.acquire(discover, signal, detail) : await discover());
      } catch (error) {
        signal.throwIfAborted();
        if (error?.code === 'COMPUTER_FOREGROUND_CHANGED') throw error;
        if (guarded || !s.capability.valid()) throw error;
        if (command.kind === 'invoke' && !command.semantic) {
          // A request to launch an app may arrive while only the desktop
          // is visible. Do not require a source window for the interpreter.
          await this.modelRequest(s, utterance, voice, signal);
          return this.snapshot();
        }
        if (
          voice &&
          ['COMPUTER_TARGET_STALE', 'COMPUTER_APPLICATION_UNAVAILABLE'].includes(error?.code)
        ) {
          if (command.kind === 'scroll') {
            scrollView = await recoverScrollView(s, command, signal);
            view = scrollView;
          } else view = await recoverTabView(s, this.control, command, signal);
        }
        if (!view) throw error;
      }
      signal.throwIfAborted();
      if (s.turn?.checkForeground) await s.turn.checkForeground();
      if (!view.foreground || view.sensitive) {
        this.show(s, view.sensitive ? 'sensitive' : 'needWindow');
        return this.snapshot();
      }
      if (!s.scope.matchesWindow(view)) {
        this.show(s, 'changed');
        return;
      }
      s.binding = identity(view);
      if (view.wheelOnly) {
        // A wheel-only view must never open the general control or input pipes.
        s.channels?.close();
        this.trace('scrollPointerRecovered');
      } else {
        s.channels?.bind(view);
        if (scrollView) this.trace('scrollPageRecovered');
      }
      const read = (detail) =>
        s.channels
          ? s.channels.read(detail, s.turn?.checkForeground, signal)
          : s.instant.view(s.binding, signal, detail);
      if (
        view.tabStripIncomplete &&
        (s.scope.hasTab || command.sourcePage || requiresTabStrip(command))
      )
        view = await completeTabView(view, {
          signal,
          capability: s.capability,
          snapshot: () => read('snapshot'),
        });
      if (!s.scope.observe(view) || (command.sourcePage && command.sourcePage !== pageId(view))) {
        this.show(s, 'changed');
        return;
      }
      if (voice && command.kind === 'invoke' && command.label && !exactTarget(view, command))
        command = { ...command, label: buttonCaption(command.label) };
      if (
        command.kind === 'invoke' &&
        launcherPlay(view, command.label) &&
        !view.modal &&
        this.task &&
        this.desktopModel(s)
      ) {
        return this.visibleAction(s, utterance, signal, {
          binding: s.binding,
          label: command.label,
          launcher: true,
        });
      }
      // Outside browsers, navigate a single identified native tab strip via
      // SelectionItem. Other app-specific workflows need the full planner.
      if (!canNavigateWindow(view, command)) {
        if (command.steps?.some((step) => step.kind === 'condition'))
          return this.done(s, receipt('conditionUnknown', this.language()));
        if (!this.task || !this.desktopModel(s))
          return this.done(s, receipt('browser', this.language()));
        await this.desktopAction(s, utterance, null, signal);
        return this.snapshot();
      }
      if (navigation) {
        if (command.kind === 'navigation' || command.kind === 'survey')
          return this.navigate(s, command, view, voice, signal);
        const result = await s.instant.run(command, {
          signal,
          view,
          capability: s.capability,
          snapshot: () => read('snapshot'),
          read: () =>
            view.wheelOnly ? s.instant.view(s.binding, signal, 'wheel') : read('instant'),
          onVerified: (before, after) => {
            s.scope.verified(after);
            if (!voice || !['nextTab', 'previousTab'].includes(command.kind)) return;
            const id = selectedTab(before)?.id;
            const next = selectedTab(after)?.id;
            if (id && next && id !== next) s.tabStart = { id, page: pageId(after), at: this.now() };
          },
          phase: (key) => this.show(s, key),
        });
        signal.throwIfAborted();
        this.done(s, result);
        return this.snapshot();
      }
      s.observer = this.observe(s);
      const first = await awaitInference(signal, () => s.observer.start());
      signal.throwIfAborted();
      if (!first.foreground || first.sensitive) {
        this.show(s, first.sensitive ? 'sensitive' : 'needWindow');
        return this.snapshot();
      }
      if (!s.scope.observe(first)) return this.show(s, 'changed');
    }
    if (command?.kind === 'continuousScroll' && s.mode !== 'guide') {
      await this.scroll(s, command, voice, signal);
    } else {
      if (!['scroll', 'repeatScroll'].includes(command?.kind)) s.instant.clear();
      await this.perform(s, {
        goal: s.desktop ? utterance : goal,
        command,
        voice,
        confirmed,
        signal,
      });
    }
  }
  async navigate(s, command, view, voice, signal) {
    const follow = command.follow;
    if (follow?.desktop && !follow.destination && (!this.desktopModel(s) || !this.task))
      return this.show(s, 'plannerUnavailable');
    if (command.query && (!this.desktopModel(s) || !this.advise))
      return this.show(s, 'plannerUnavailable');
    const reader =
      s.channels ?? this.reader({ binding: s.binding, signal, valid: s.capability.valid });
    const read = (detail) =>
      s.channels ? reader.read(detail, s.turn?.checkForeground, signal) : reader.read(detail);
    let outcome;
    try {
      const options = {
        view,
        signal,
        capability: s.capability,
        read: () => read('instant'),
        snapshot: () => read('snapshot'),
        match: this.matchCondition,
        model:
          command.topic?.rank || command.steps?.some((step) => step.kind === 'condition')
            ? this.desktopModel(s)
            : null,
        phase: (key) => this.show(s, key),
      };
      if (command.kind === 'survey') {
        const session = this.control.requireSession();
        outcome = await collectTabs({
          ...options,
          topic: command.topic,
          expected: command.expected,
          remaining: session.maxSteps - session.steps,
          language: this.language(),
          valid: (current) => s.capability.valid() && s.capability.matches(current),
          visit: (current, index) =>
            s.instant.sequence([{ kind: 'tab', index }], { ...options, view: current }),
          scroll: (current, step) => s.instant.sequence([step], { ...options, view: current }),
        });
      } else {
        const variant =
          voice && s.voiceAuthority?.() && command.steps?.[0]?.name
            ? await tabVariant(command, view, {
                match: this.matchFields,
                model: this.desktopModel(s),
                signal,
                read: options.read,
                valid: s.voiceAuthority,
              })
            : undefined;
        outcome = await s.instant.sequence(variant?.steps ?? command.steps, {
          ...options,
          view: variant?.view ?? view,
          origin: command.origin,
        });
      }
    } finally {
      if (!s.channels) reader.close();
    }
    signal.throwIfAborted();
    if (outcome.result.verified) s.scope.verified(outcome.view);
    if (!outcome.result.verified || !(command.query || follow)) return this.done(s, outcome.result);
    s.channels?.close();
    if (follow?.desktop) return this.desktopAction(s, follow.goal, follow.destination, signal);
    if (outcome.reading) outcome.pages = [excerpt(outcome.reading, 0)];
    // The question belongs to the resulting document, not whichever
    // application happens to be in front when inference finishes.
    const expected = pageId(outcome.view);
    s.observer = this.observe(s);
    const current = await s.observer.start();
    signal.throwIfAborted();
    if (!current.foreground || current.sensitive || pageId(current) !== expected)
      return this.show(s, 'changed');
    return this.perform(s, {
      goal: follow?.goal ?? command.query,
      command: follow?.command ?? { kind: 'screen', pages: outcome.pages },
      voice,
      signal,
      expected,
    });
  }
  async modelRequest(s, goal, voice, signal) {
    const model = this.desktopModel(s);
    if (!model || !this.interpret) {
      this.show(s, s.useModel ? 'plannerUnavailable' : 'plannerOnly');
      return;
    }
    if (!s.capability.valid()) {
      await this.stop('advisorChanged');
      return;
    }
    this.beginThinking(s, signal);
    this.trace('intent');
    const onEvent = (code, status) => {
      if (this.session === s && !signal.aborted) this.trace(code, status);
    };
    using origin = prepareOrigin(s, signal, tabRestricted(goal));
    let route;
    const started = performance.now();
    const previous =
      s.previous && fresh(s.previous.at, this.now(), 45000) ? s.previous.turn : undefined;
    const ticket = s.ticket;
    ticket?.input(goal, model, previous);
    if (voice) s.pendingInterpretation = goal;
    try {
      route = await awaitInference(signal, () =>
        modelRoute({
          goal,
          applications: this.applications,
          interpret: this.interpret,
          valid: s.capability.valid,
          model,
          language: this.language(),
          signal,
          onEvent,
          onDecision: ticket?.decision,
          trace: onEvent,
          previous,
        }),
      );
    } catch (error) {
      signal.throwIfAborted();
      onEvent(error?.name === 'TimeoutError' ? 'intent_timeout' : 'intent_unavailable');
      this.modelFailure(s, error.httpStatus);
      return;
    } finally {
      if (voice && s.pendingInterpretation === goal) s.pendingInterpretation = undefined;
      const ms = Math.round(performance.now() - started);
      ticket?.route(route, ms);
      if (this.session === s && !signal.aborted) this.lastIntentMs = ms;
    }
    signal.throwIfAborted();
    if (!s.capability.valid()) {
      await this.stop('advisorChanged');
      return;
    }
    await s.speech.wait(signal);
    signal.throwIfAborted();
    if (!route) return this.show(s, 'modelInvalid');
    const { kind, reply } = route;
    if (kind === 'ignore') return this.show(s, 'ready', message('spoken', this.language()));
    if (kind === 'recall') {
      const recent = s.recall && fresh(s.recall.at, this.now(), 45000) ? s.recall.text : null;
      const verified = previous?.outcome === 'verified' ? previous.reply : null;
      return this.show(
        s,
        'answered',
        recent ? '«' + recent + '»' : verified || message('noRecall', this.language()),
      );
    }
    s.recall = undefined;
    s.previous = undefined;
    if (voice && s.voiceAuthority?.() && this.task) {
      const visible = await spokenTarget(origin, route, goal, model.vision);
      if (visible) {
        ticket?.stage(
          visible.entry
            ? 'fieldVisualFallback'
            : visible.channel
              ? 'nativeChannel'
              : 'nativeButton',
        );
        return this.visibleAction(s, goal, signal, visible);
      }
    }
    switch (kind) {
      case 'answer':
      case 'clarify':
        s.previous = turnContext(this.now(), goal, kind, reply);
        if (kind === 'clarify') s.queue.clear();
        return this.show(s, 'answered', reply);
      case 'notice':
        s.queue.clear();
        return this.show(s, 'answered', message(route.key, this.language()));
      case 'stop':
        return this.stop();
      case 'pause':
        return this.pause(s);
      case 'destination':
        return this.desktopAction(s, goal, route.destination, signal);
      case 'task':
        return this.desktopAction(
          s,
          goal,
          route.applicationName
            ? { queries: appQueries(route.applicationName, this.applications) }
            : null,
          signal,
          {
            previous,
            withinWindow: route.withinWindow,
            tabGuard: route.applicationName ? undefined : await origin?.adopt(),
            applicationName: route.applicationName,
          },
        );
      default: {
        const adopted = await origin?.adopt(route);
        return this.dispatch(s, {
          goal,
          utterance: goal,
          voice,
          signal,
          command: route,
          scrollView: adopted?.scrollView,
        });
      }
    }
  }
  modelFailure(s, status) {
    const key = [401, 403].includes(status)
      ? 'modelAccess'
      : status === 404
        ? 'modelMissing'
        : status === 429
          ? 'modelBusy'
          : 'plannerUnavailable';
    return this.show(s, 'plannerUnavailable', message(key, this.language()));
  }
  visibleAction(s, goal, signal, visible) {
    return this.desktopAction(s, goal, null, signal, { visible });
  }
  async desktopAction(
    s,
    goal,
    destination,
    signal,
    { previous, withinWindow, tabGuard, applicationName, visible, requestedLabel } = {},
  ) {
    const checkOrigin = !destination && taskOrigin(s, visible);
    if (checkOrigin) await checkOrigin(signal);
    s.recall = undefined;
    const language = this.language();
    s.instant.clear();
    const session = this.control.requireSession();
    if (session.realtime !== s.capability || session.steps >= session.maxSteps)
      return this.stop('limit');
    if (!destination && (!s.useModel || !this.task)) return this.show(s, 'plannerOnly');
    if (!destination && !this.model()) return this.show(s, 'plannerUnavailable');
    const validate = () => {
      if (this.control.requireSession() !== session || !s.capability.valid())
        throw Error('Stopped.');
    };
    s.scope.reset();
    s.previous = turnContext(this.now(), goal, 'unverified');
    if (destination) this.show(s, 'acting');
    else this.beginThinking(s, signal);
    s.planning = true;
    s.ticket?.stage(
      visible
        ? 'visibleControl'
        : destination?.url
          ? 'openUrl'
          : destination?.mail
            ? 'openInbox'
            : destination
              ? 'openApplication'
              : withinWindow
                ? 'windowTask'
                : 'desktopTask',
    );
    this.trace(
      visible?.entry
        ? 'fieldLookup'
        : visible
          ? 'button_lookup'
          : destination
            ? 'launch'
            : 'planner',
    );
    if (destination) s.lastLaunch = null;
    try {
      signal.throwIfAborted();
      validate();
      let result = destination
        ? await launchDestination(destination, {
            applications: this.applications,
            onAction: () => {
              session.steps++;
            },
            onWindow: ({ windowId, processId, startedAtTicks, provider }) => {
              s.lastLaunch = {
                windowId,
                processId: String(processId),
                startedAtTicks,
                provider,
                until: this.now() + 45000,
              };
            },
            signal,
            validate,
            waitForSpeech: s.capability.waitForSpeech,
            language,
          })
        : null;
      // No input was sent for a missing exact match. The full agent can
      // still resolve a launcher. Keep the lookup outcome even on fallback.
      if (destination && launchIssues.includes(result?.reason)) this.trace(result.reason);
      if (result?.missing && applicationName && this.task) {
        s.ticket?.stage('applicationNotFound');
        validate();
        signal.throwIfAborted();
        this.beginThinking(s, signal);
        this.trace('planner');
        result = null;
      }
      if (!result) {
        // Do not restart the same read-only analysis on a repeated utterance.
        // First input releases this marker, so deliberate repeats still work.
        if (!destination && !visible) s.preparing = goal;
        result = await this.task(
          goal,
          s.capability,
          signal,
          previous?.request && {
            goal: previous.request,
            ...(previous.outcome === 'clarify' && { clarificationQuestion: previous.reply }),
          },
          {
            ...(s.ticket && { traceActions: s.ticket.actions }),
            ...(s.voiceAuthority && { voiceAuthority: s.voiceAuthority }),
            trace: (name, status) => {
              if (!signal.aborted && this.session === s) this.trace(name, status);
            },
            withinWindow: withinWindow === true,
            ...(visible && { visible }),
            ...(checkOrigin && { beforeInput: firstInput(checkOrigin) }),
            ...(tabGuard && { tabGuard }),
            ...(requestedLabel && { requestedLabel }),
            ...(applicationName && { applicationName }),
          },
        );
      }
      signal.throwIfAborted();
      validate();
      if (visible)
        this.trace(
          visible.entry
            ? result.ok
              ? 'fieldWritten'
              : 'fieldUnverified'
            : result.ok
              ? 'button_pressed'
              : 'button_unverified',
        );
      if (result.failure?.code) s.ticket?.stage(result.failure.code);
      if (result.failure?.code === 'COMPUTER_PROTECTED_INPUT') {
        this.trace('protected_input');
        return this.show(s, 'sensitive');
      }
      if (result.failure?.httpStatus) {
        this.trace('planner_http', result.failure.httpStatus);
        return this.modelFailure(s, result.failure.httpStatus);
      }
      if (result.ok && result.verified) {
        s.previous = turnContext(this.now(), goal, 'verified', result.summary);
      }
      this.done(s, result);
    } finally {
      s.preparing = null;
      s.planning = false;
    }
  }
  async scroll(s, command, voice, signal) {
    // Keep going only after verified movement, on the same document. Voice
    // onset, not the end of ASR, cancels the loop. Never run indefinitely.
    const first = await s.observer.read({ force: true });
    signal.throwIfAborted();
    if (first.sensitive) return this.show(s, 'sensitive');
    let next = command.amount
      ? { kind: 'scroll', amount: command.amount }
      : s.instant.recent()
        ? { kind: 'repeatScroll' }
        : { kind: 'scroll', amount: -3 };
    s.scrolling = true;
    try {
      for (let i = 0; i < 8; i++) {
        if (i) {
          this.show(s, 'scrolling');
          await this.wait(320, undefined, { signal });
        }
        signal.throwIfAborted();
        if (!s.scrolling || !s.capability.valid()) return;
        const view = await s.observer.read();
        signal.throwIfAborted();
        if (
          pageId(view) !== pageId(first) ||
          view.sensitive ||
          (i &&
            s.mode === 'live' &&
            (!view.foreground ||
              Math.abs(view.pointerX - first.pointerX) > 5 ||
              Math.abs(view.pointerY - first.pointerY) > 5))
        )
          return this.show(s, 'changed');
        s.result = null;
        await this.perform(s, { goal: '', command: next, voice, signal });
        signal.throwIfAborted();
        if (!s.scrolling || !s.result?.verified || !s.instant.recent()) return;
        next = { kind: 'repeatScroll' };
      }
    } finally {
      if (!signal.aborted) s.scrolling = false;
    }
  }
  reportReading(s, view, goal, answer) {
    if (s.desktop && view.foreground && selectedTab(view) && goal.length <= 1024)
      s.reading = { query: goal, page: pageId(view), at: this.now() };
    return this.show(s, 'guiding', answer.text, answer.target);
  }
  async perform(s, { goal, command, voice, confirmed, signal, expected }) {
    const language = this.language();
    const probe =
      confirmed &&
      voice &&
      s.desktop &&
      !confirmed.form &&
      !confirmed.visual &&
      !confirmed.media &&
      !confirmed.proposed &&
      ['set', 'invoke'].includes(confirmed.op?.operation);
    let view = probe
      ? await s.observer.readTarget(confirmed.field)
      : await s.observer.read({ force: !!confirmed });
    signal.throwIfAborted();
    if (view.sensitive) return this.show(s, 'sensitive');
    if (expected && (!view.foreground || expected !== pageId(view))) return this.show(s, 'changed');
    if (s.desktop && !s.scope.observe(view)) return this.show(s, 'changed');
    if (command?.kind === 'duration') return this.show(s, 'duration');
    const media = confirmed?.media ?? (isMedia(command?.kind) ? command : null);
    if (media) {
      s.instant.clear();
      if (s.mode !== 'live') return this.show(s, 'captureMode');
      if (!this.media?.available(media.kind))
        return this.show(s, media.kind === 'screenshot' ? 'needScreen' : 'needClip');
      if (!confirmed)
        return this.requestApproval(s, view, {
          media,
          op: { operation: media.kind },
          proposed: false,
        });
    }
    const readonly = s.mode === 'guide' || readOnlyCommand(command);
    let field,
      op,
      proposed = false;
    let form = confirmed?.form;
    if (command?.semantic && addressLabel(command.label)) {
      const address = exactTarget(view, command);
      if (!isBrowser(view.executable) || !address || address.webContent)
        return this.show(s, 'ambiguous');
    }
    if (s.desktop && confirmed?.visual) {
      const request = confirmed.visual;
      if (
        this.now() >= confirmed.expires ||
        !view.foreground ||
        view.modal ||
        !sameWindow(request.binding, view) ||
        pageId(view) !== confirmed.page ||
        request.stamp !== view.stamp
      )
        return this.show(s, 'changed');
      return this.visibleAction(s, request.label, signal, { ...request, approved: true });
    }
    if (
      s.desktop &&
      voice &&
      !confirmed &&
      !expected &&
      this.interpret &&
      this.desktopModel(s) &&
      unboundStateChange(goal, command, view)
    ) {
      this.unbindWindow(s);
      return this.modelRequest(s, goal, voice, signal);
    }
    if (s.desktop && !confirmed && needsLookup(command, view)) {
      // Let the native form settle and resolve translated labels first.
      // Never replay an interaction once lookup has attempted an input.
      let attempted = false;
      let latest = view;
      const identified = await locateInteraction(view, command, {
        voice,
        signal,
        model: this.desktopModel(s),
        match: this.matchFields,
        apply: (op, field, current) => {
          attempted = true;
          return this.apply(s, op, field, current, signal);
        },
        read: async () => {
          latest = await s.observer.read({ force: true });
          return latest;
        },
        valid: (current) => s.capability.valid() && s.capability.matches(current),
      });
      signal.throwIfAborted();
      if (!s.capability.valid()) return this.stop('advisorChanged');
      if (identified.proposal) {
        s.ticket?.stage('matchedButton');
        return this.requestApproval(s, identified.view, identified.proposal);
      }
      const inspect =
        identified.reason === 'ambiguous' &&
        !attempted &&
        voice &&
        !expected &&
        s.voiceAuthority?.() &&
        this.task &&
        this.desktopModel(s)?.vision &&
        !guardedRequest(goal) &&
        ['set', 'invoke'].includes(command.kind) &&
        command.label &&
        !fieldMatches(latest, command).length;
      const entry = inspect && picturedEntry(command, latest);
      if (entry) {
        this.trace('fieldVisualFallback');
        return this.visibleAction(s, goal, signal, { binding: identity(latest), ...entry });
      }
      // Edit controls often support SetValue but not Invoke. A spoken
      // press should focus the observed field without issuing a write.
      if (inspect && command.kind === 'invoke' && command.semantic && !command.role) {
        const description = pressedLabel(commandBody(spokenRequest(goal)));
        const field = description && resolveLabel(latest, command.label);
        if (
          field &&
          field.actions.includes('set') &&
          !field.truncated &&
          directVoiceInput({ operation: 'invoke' }, { role: 'Button', label: field.label }, latest)
        )
          return this.visibleAction(s, goal, signal, {
            binding: identity(latest),
            label: field.label,
            spoken: true,
            description,
            fieldOnly: true,
          });
      }
      if (
        inspect &&
        command.kind === 'invoke' &&
        command.role === 'Button' &&
        command.semantic &&
        directVoiceInput({ operation: 'invoke' }, { role: 'Button', label: command.label }, latest)
      )
        return this.visibleAction(s, goal, signal, {
          binding: identity(latest),
          label: command.label,
          spoken: true,
          description: command.label,
          buttonOnly: true,
        });
      if (
        identified.reason === 'ambiguous' &&
        !expected &&
        command.kind === 'invoke' &&
        command.semantic &&
        view.foreground &&
        !view.modal &&
        !command.role &&
        !view.controls.some((c) => c.label?.toLowerCase() === command.label.toLowerCase()) &&
        this.task &&
        this.desktopModel(s)?.vision
      ) {
        // A description of a page item isn't necessarily a button caption.
        // Give the original request to the page agent, bound to this tab.
        const tab = selectedTab(view);
        if (
          s.voiceAuthority?.() &&
          tab?.browserTab &&
          /\s/u.test(command.label) &&
          !view.loading &&
          view.controls.some((c) => c.webContent && c.role === 'Hyperlink')
        ) {
          this.unbindWindow(s);
          const tabGuard = async () => {
            const current = await s.instant.view(identity(view), signal);
            return (
              current.foreground &&
              !current.sensitive &&
              sameWindow(view, current) &&
              selectedTab(current)?.id === tab.id
            );
          };
          return this.desktopAction(s, goal, null, signal, {
            withinWindow: true,
            tabGuard,
            requestedLabel: command.label,
          });
        }
        if (
          voice &&
          directVoiceInput({ operation: 'invoke' }, { role: 'Button', label: command.label }, view)
        ) {
          return this.visibleAction(s, goal, signal, {
            binding: identity(view),
            label: command.label,
            spoken: true,
            description: pressedLabel(commandBody(spokenRequest(goal))),
          });
        }
        s.ticket?.stage('visualReview');
        return this.requestApproval(s, view, {
          visual: { binding: identity(view), stamp: view.stamp, label: command.label },
          field: { label: command.label },
          op: { operation: 'invoke' },
          proposed: true,
        });
      }
      if (identified.reason) return this.show(s, identified.reason);
      ({ view, form } = identified);
      if (form?.review)
        return this.requestApproval(s, view, {
          ...form.actions[0],
          form,
          proposed: form.proposed,
        });
    }
    if (command?.variants) {
      const candidates = command.variants.filter((item) => exactTarget(view, item));
      if (candidates.length !== 1) return this.show(s, 'ambiguous');
      command = candidates[0];
    }
    const scrolling = ['scroll', 'repeatScroll'].includes(command?.kind);
    const instant = command && (Object.hasOwn(browserKeys, command.kind) || scrolling);
    if (confirmed) {
      if (this.now() >= confirmed.expires) return this.show(s, 'expired');
      op = confirmed.op;
      field = fieldFor(view, confirmed.field);
      if (pageId(view) !== confirmed.page || (!media && !sameTarget(field, confirmed.field)))
        return this.show(s, 'changed');
    } else if (form) {
      field = form.actions[0].field;
    } else if (readonly || !command) {
      if (s.desktop && readonly && view.foreground && !command?.pages) {
        const line = directReading(view, goal);
        if (line) return this.reportReading(s, view, goal, line);
      }
      const readWithModel =
        s.desktop &&
        command?.kind === 'read' &&
        this.desktopModel(s) &&
        this.advise &&
        !calculatorDisplay(view);
      const advice =
        command?.kind === 'screen' || readWithModel
          ? null
          : guidance(view, goal, command, language);
      if (advice) {
        if (!command && /(?:resolution|разрешени|resolución|résolution|auflösung)/iu.test(goal))
          s.recipe = goal;
        return this.show(s, 'guiding', advice.text, advice.target, advice.others);
      }
      // Missing evidence never broadens the operation the owner requested.
      // An unresolved guide may ask the read-only advisor, never the action planner.
      if (!s.useModel || !this.advise) return this.show(s, readonly ? 'ambiguous' : 'unknown');
      if (s.desktop && !this.model()) return this.show(s, 'plannerUnavailable');
      if (!s.capability.valid()) return this.stop('advisorChanged');
      const allowProposal = !readonly && s.mode === 'live';
      const nativeText = s.desktop && readonly && !command?.pages && textPage(view, goal);
      if (!nativeText)
        view = await s.observer.forQuestion(signal, !command?.pages && this.model()?.vision, view);
      else {
        view = { ...view, frame: null };
        this.trace('document_text');
      }
      signal.throwIfAborted();
      if (view.sensitive) return this.show(s, 'sensitive');
      if (s.desktop && (!view.foreground || (expected && pageId(view) !== expected)))
        return this.show(s, 'changed');
      if (!s.capability.valid()) return this.stop('advisorChanged');
      if (s.desktop && !this.model()) return this.show(s, 'plannerUnavailable');
      this.beginThinking(s, signal);
      const ask = () =>
        awaitInference(signal, () =>
          this.advise({
            selected: this.model()?.name,
            pages: command?.pages,
            goal,
            view,
            language,
            signal,
            allowProposal,
            previous: s.lastStep,
            followLanguage: s.desktop,
          }),
        );
      let answer = await ask();
      if (nativeText && !answer?.evidence && this.model()?.vision) {
        signal.throwIfAborted();
        const detailed = await s.observer.forQuestion(signal, true);
        signal.throwIfAborted();
        if (!detailed.foreground || detailed.sensitive || pageId(detailed) !== pageId(view))
          return this.show(s, 'changed');
        if (!s.capability.valid()) return this.stop('advisorChanged');
        if (detailed.frame) {
          view = detailed;
          this.trace('document_vision');
          answer = await ask();
        }
      }
      signal.throwIfAborted();
      await s.speech.wait(signal);
      signal.throwIfAborted();
      if (!answer?.text) return this.show(s, command?.pages ? 'noTabEvidence' : 'advisor');
      const freshView = await s.observer.read({ force: true });
      signal.throwIfAborted();
      if (!s.capability.valid()) return this.stop('advisorChanged');
      field = answer.target;
      if (
        freshView.sensitive ||
        (s.desktop && !freshView.foreground) ||
        pageId(freshView) !== pageId(view) ||
        (readonly && !sameReading(view, freshView, goal, answer.text, answer.evidence)) ||
        (field?.id
          ? !sameTarget(field, fieldFor(freshView, field))
          : field && freshView.revision !== view.revision)
      )
        return this.show(s, 'changed');
      view = freshView;
      s.lastStep = answer.text;
      if (command?.pages) return this.show(s, 'guiding', answer.text);
      if (readonly) return this.reportReading(s, view, goal, answer);
      if (!allowProposal || !answer.proposal || !field?.id)
        return this.show(s, 'guiding', answer.text, field);
      field = fieldFor(view, field);
      op = operationFor({ kind: answer.proposal }, field);
      proposed = true;
    } else if (!(instant && s.mode === 'live')) {
      if (s.mode === 'background' && instant && !['scroll', 'repeatScroll'].includes(command.kind))
        return this.show(s, 'background');
      if (command.kind === 'repeatScroll') {
        const last = s.instant.last;
        if (!s.instant.recent() || last.page !== pageId(view))
          return this.done(s, receipt('previous', language));
        command = {
          kind: 'scroll',
          amount: Math.sign(last.amount) * (command.amount ?? Math.abs(last.amount)),
        };
      }
      field = exactTarget(view, command, voice);
      op = operationFor(command, field);
      if (op?.operation === 'scroll' && field.scroll === (op.amount > 0 ? 0 : 100))
        return this.done(s, receipt('edge', language));
    }
    if (s.mode === 'guide') return this.show(s, 'unknown');
    if (!media && !form && (!instant || s.mode !== 'live')) {
      s.instant.clear();
      if (!op || !field) {
        if (voice && command?.kind === 'select' && spokenSelections(view, command).length > 1)
          return this.show(s, 'ambiguous');
        if (
          ['invoke', 'double'].includes(command?.kind) &&
          resolveLabel(
            view,
            command.label,
            (c) => c.role === 'Hyperlink' && !c.actions.includes('invoke'),
          )
        )
          return this.done(s, receipt('unverifiedLink', language));
        if (
          s.desktop &&
          !confirmed &&
          !expected &&
          !command?.semantic &&
          ['invoke', 'double', 'select', 'toggle'].includes(command?.kind) &&
          !view.controls.some((c) => c.label === command.label)
        ) {
          this.unbindWindow(s);
          // No native action ran. A loose verb match such as "Open X
          // then do Y" may describe a whole task rather than a UI label.
          return this.modelRequest(s, goal, voice, signal);
        }
        return this.show(s, 'ambiguous');
      }
      if (s.mode === 'background' && !supportedInBackground(op, field))
        return this.show(s, 'background');
      if (op.operation === 'toggle' && op.desired !== undefined) {
        if (![0, 1].includes(field.toggled)) return this.show(s, 'ambiguous');
        if (field.toggled === op.desired)
          return this.done(s, {
            ...receipt('success', language, 0, true),
            summary: message('alreadySet', language),
          });
      }
      if (op.operation === 'openItem' && openedMessage(field, view))
        return this.done(s, {
          ...receipt('success', language, 0, true),
          summary: message('opened', language),
        });
      const direct =
        s.desktop && voice && !proposed && !command?.draft && directVoiceInput(op, field, view);
      if (
        !confirmed &&
        !direct &&
        (command?.review || needsConfirmation(op, field, proposed, voice, view))
      ) {
        return this.requestApproval(s, view, { op, field, proposed });
      }
    }
    if (s.mode === 'live' && !view.foreground) {
      // A click in Settings can give focus back only to the owner's explicitly
      // selected window. Voice never brings a different application forward.
      if (voice) return this.show(s, 'focus');
      let result;
      try {
        result = await this.control.bridge(
          { action: 'computer_realtime_focus', ...s.binding, realtimeStamp: view.stamp },
          { signal, stillAllowed: s.capability.valid },
        );
      } catch (error) {
        signal.throwIfAborted();
        if (error?.code === 'COMPUTER_TARGET_STALE') return this.show(s, 'changed');
        return this.show(s, 'focus');
      }
      signal.throwIfAborted();
      if (!result?.ok) return this.show(s, 'focus');
      const next = await s.observer.read({ force: true });
      signal.throwIfAborted();
      if (
        !next.foreground ||
        next.sensitive ||
        pageId(next) !== pageId(view) ||
        (field && !sameTarget(field, fieldFor(next, field)))
      )
        return this.show(s, 'changed');
      view = next;
    }
    const session = this.control.requireSession();
    if (session.realtime !== s.capability || session.steps >= session.maxSteps)
      return this.stop('limit');
    signal.throwIfAborted();
    if (form) {
      if (form.actions.length > session.maxSteps - session.steps) return this.stop('limit');
      const result = await runForm(form, {
        view,
        signal,
        language,
        read: () => s.observer.read({ force: true }),
        valid: (current) =>
          s.capability.valid() &&
          s.capability.matches(current) &&
          this.control.requireSession() === session,
        apply: (action, target, observed) => this.apply(s, action, target, observed, signal),
      });
      signal.throwIfAborted();
      if (result.verified && form.guide) {
        const current = await s.observer.read({ force: true });
        signal.throwIfAborted();
        const { target, command: guide } = form.guide;
        if (
          !s.capability.valid() ||
          !current.foreground ||
          current.sensitive ||
          pageId(current) !== form.page ||
          !sameTarget(target, fieldFor(current, target))
        )
          return this.show(s, 'changed');
        const advice = guidance(current, guide.label, guide, language);
        if (advice?.target?.id !== target.id) return this.show(s, 'ambiguous');
        s.result = result;
        return this.show(s, 'guiding', result.summary + ' ' + advice.text, advice.target);
      }
      return this.done(s, result);
    }
    if (media) {
      session.steps++;
      const picture = media.kind === 'screenshot';
      this.show(s, picture ? 'capture' : 'recording');
      const validate = () =>
        s.capability.valid() &&
        !signal.aborted &&
        this.control.session === session &&
        this.now() < session.deadline;
      try {
        const file = await this.media.run({
          command: media,
          view,
          session: s,
          signal,
          validate,
          reader: this.reader,
        });
        signal.throwIfAborted();
        if (!file?.name || !file.bytes) throw Error('capture');
        return this.done(s, {
          ...receipt('success', language, 1, true),
          summary:
            message(picture ? 'screenshotSaved' : 'recordingSaved', language) +
            ' ' +
            cleanLabel(file.name),
        });
      } catch {
        signal.throwIfAborted();
        return this.show(s, 'captureFailed');
      }
    }
    const result =
      instant && s.mode === 'live'
        ? await s.instant.run(command, {
            signal,
            view,
            capability: s.capability,
            read: () => s.observer.read({ force: true }),
            phase: (key) => this.show(s, key),
          })
        : await this.apply(s, op, field, view, signal);
    signal.throwIfAborted();
    if (result.reason === 'interrupted' && !s.desktop) return this.stop('interrupted');
    this.done(s, result);
  }
  requestApproval(s, view, details) {
    const pending = {
      id: randomUUID(),
      ...details,
      page: pageId(view),
      expires: this.now() + 20000,
    };
    if (s.voiceAuthority?.()) {
      if (!view.foreground || view.sensitive || view.loading) return this.show(s, 'changed');
      // Refresh exactly the same field/page as the manual path. No approval
      // ticket, no background focus transfer and no waiting in Settings.
      s.ticket?.stage('voiceAuthorized');
      return this.perform(s, {
        goal: '',
        voice: true,
        confirmed: pending,
        signal: AbortSignal.any([s.signal, s.turn.signal]),
      });
    }
    s.pending = pending;
    s.confirmationTimer = setTimeout(() => {
      if (this.session !== s || s.pending !== pending) return;
      this.dropConfirmation(s);
      this.show(s, 'expired');
    }, 20000);
    s.confirmationTimer.unref?.();
    const text =
      s.desktop && s.voice
        ? [
            pending.media
              ? captureLabel(pending.media, this.language())
              : pending.form
                ? pending.form.actions.map((a) => cleanLabel(a.field.label)).join(', ')
                : cleanLabel(pending.field?.label),
            message('voiceConfirm', this.language()),
          ]
            .filter(Boolean)
            .join(' · ')
        : message('confirm', this.language());
    this.show(s, 'confirm', text, pending.visual ? null : pending.field);
  }
  done(s, result) {
    if (
      [
        'pointer',
        'browser',
        'busy',
        'changed',
        'focus',
        'uncertain',
        'unsupported',
        'edge',
        'previous',
        'interrupted',
        'conditionFalse',
        'conditionUnknown',
      ].includes(result.reason)
    )
      this.trace(result.reason);
    s.result = result;
    const delivered = [
      'navigationRequested',
      'mailRequested',
      'launchRequested',
      'notFocused',
      'notMaximized',
    ].includes(result.reason);
    this.show(s, result.ok ? 'completed' : delivered ? 'answered' : 'review', result.summary);
  }
  async apply(s, op, field, view, signal) {
    const language = this.language();
    this.show(s, 'acting');
    const observer = s.observer;
    observer.beginWrite();
    let sent = false;
    try {
      signal.throwIfAborted();
      sent = true;
      const result = await this.control.execute(
        { ...op, observationId: view.observationId },
        signal,
        { realtimeView: view, capability: s.capability },
      );
      if (!result?.undisturbed) {
        if (
          s.mode === 'live' &&
          ['invoke', 'double'].includes(op.operation) &&
          result?.ok &&
          result.windowId === view.windowId
        )
          return {
            ...receipt('interrupted', language, 1),
            reason: 'focusChanged',
            summary: message('focusChanged', language),
          };
        return receipt('interrupted', language, 1);
      }
      this.show(s, 'verifying');
      for (const ms of [0, 100, 160, 280]) {
        signal.throwIfAborted();
        if (ms) await this.wait(ms, undefined, { signal });
        const after =
          s.desktop && op.operation === 'set'
            ? await observer.readTarget(field)
            : await observer.read({
                force: true,
                invoked:
                  op.operation === 'invoke' && field.role === 'Button' ? field.id : undefined,
              });
        signal.throwIfAborted();
        if (!sameWindow(view, after) || after.sensitive || (s.mode === 'live' && !after.foreground))
          break;
        if (verifiedPattern(op, field, after, result, view)) {
          if (s.desktop) s.scope.verified(after);
          if (op.operation === 'scroll' && !op.revealField)
            s.instant.last = {
              ...identity(after),
              stamp: after.stamp,
              page: pageId(after),
              at: this.now(),
              amount: op.amount,
            };
          return {
            ...receipt('success', language, 1, true),
            summary: calculatorDisplay(after)?.text || message('checked', language),
          };
        }
        if (
          op.operation === 'invoke' &&
          field.webContent &&
          documentChange(view, after) === 'navigated'
        )
          return receipt('navigated', language, 1, true);
        if (op.operation === 'invoke' && !calculatorDisplay(view) && ms === 280)
          return {
            ...receipt('uncertain', language, 1),
            reason: 'invoked',
            summary: message('invoked', language),
          };
      }
      return receipt('uncertain', language, 1);
    } catch (error) {
      signal.throwIfAborted();
      return inputFailure(error, language, sent);
    } finally {
      observer.endWrite();
    }
  }
}

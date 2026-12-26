// SPDX-License-Identifier: GPL-3.0-only
import { awaitInference } from './model-response.mjs';
import { TurnScope } from './surfaces.mjs';

// Hold a proposed action while the owner is still talking. An empty final
// or an echo releases it. A real command aborts the old turn synchronously
// before any waiting continuation can run. Never block key release.
export class SpeechGate {
  #revision = 0;
  start(id) {
    this.#revision++;
    this.pending ??= Promise.withResolvers();
    this.id = id;
  }
  finish(id) {
    if (this.id !== id) return;
    this.pending?.resolve();
    this.pending = null;
  }
  async wait(signal) {
    signal.throwIfAborted();
    if (!this.pending) return this.#revision;
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
    while (this.pending) await awaitInference(deadline, () => this.pending.promise);
    signal.throwIfAborted();
    return this.#revision;
  }
}

// All live writers pass this gate immediately before dispatch. A complete
// utterance can start and finish during an async check, leaving no pending
// speech. Revalidate only the read-only evidence, never repeat an input.
export function liveInputPolicy(control, session, { waitForSpeech, beforeInput }) {
  return {
    realtime: true,
    async beforeInput(signal, preflight) {
      signal.throwIfAborted();
      let revision = waitForSpeech && (await waitForSpeech(signal));
      for (;;) {
        signal.throwIfAborted();
        if (preflight) await preflight();
        signal.throwIfAborted();
        const commit = beforeInput && (await beforeInput(signal));
        if (waitForSpeech && (preflight || beforeInput)) {
          const current = await waitForSpeech(signal);
          if (current !== revision) {
            revision = current;
            continue;
          }
        }
        signal.throwIfAborted();
        control.requireSession();
        if (control.session !== session) throw Error('Session changed');
        return commit;
      }
    },
  };
}
// Keep a single short-lived reference, never a guess about an action.
// A stale, denied or partial request is not a result or permission to retry.
export function turnContext(now, request, outcome, reply) {
  const turn = { outcome };
  if (outcome !== 'unverified') turn.request = request.slice(0, 480);
  if (reply && outcome !== 'unverified') turn.reply = reply.slice(0, 400);
  return { at: now, turn };
}

// Keep the last navigation/reading request in this session only. It can
// be quoted to its owner, never replayed or sent as planning context.
// In particular exclude typed values, search operands and page data.
export function localRecall(now, text, command) {
  if (
    !command ||
    command.follow ||
    command.needle ||
    command.steps?.some((step) => step.needle) ||
    ![
      'navigation',
      'survey',
      'scroll',
      'repeatScroll',
      'previousTab',
      'nextTab',
      'newTab',
      'reload',
      'screen',
      'back',
      'forward',
    ].includes(command.kind) ||
    !text ||
    text.length > 320 ||
    /[\p{Cf}\p{Cc}]/u.test(text)
  )
    return;
  return { at: now, text };
}

// One session, one writer. The scope lasts only while utterances overlap.
// A queued action must never spill into an unrelated window or a later session.
export class TurnQueue {
  constructor({ now, snapshot, trace, expire }) {
    Object.assign(this, { now, snapshot, trace, expire });
    this.waiting = [];
    this.running = false;
    this.generation = 0;
  }
  // Discard the abandoned burst, but keep one writer until its native
  // input and cleanup have settled. The interrupt starts with fresh focus.
  supersede({ keepWaiting = false } = {}) {
    this.generation++;
    if (!keepWaiting) this.clear();
  }
  clear() {
    if (this.waiting.length) this.trace('queue_discarded');
    for (const entry of this.waiting.splice(0)) entry.resolve(this.snapshot());
  }
  submit(run) {
    if (this.waiting.length >= 12) {
      this.trace('queue_full');
      return this.expire();
    }
    const job = Promise.withResolvers();
    this.waiting.push({ ...job, at: this.now(), run });
    if (this.running) this.trace('queued');
    else void this.drain();
    return job.promise;
  }
  async drain() {
    this.running = true;
    let scope = new TurnScope();
    try {
      while (this.waiting.length) {
        const entry = this.waiting.shift();
        const generation = this.generation;
        try {
          const age = this.now() - entry.at;
          if (age < 0 || age > 30000) {
            this.trace('queue_expired');
            entry.resolve(this.expire());
            this.clear();
            break;
          }
          const result = await entry.run(scope);
          entry.resolve(result);
          if (generation !== this.generation) {
            scope = new TurnScope();
            continue;
          }
          // No follow-on action after a partial operation, a question
          // requiring clarification, a confirmation prompt or a stop.
          if (
            !result.active ||
            result.paused ||
            result.confirmation ||
            (result.phase === 'answered' && result.result?.verified === false) ||
            !(
              (result.phase === 'completed' && result.result?.verified) ||
              ['answered', 'guiding', 'ready'].includes(result.phase)
            )
          )
            this.clear();
        } catch (e) {
          if (generation === this.generation) this.clear();
          else scope = new TurnScope();
          entry.reject(e);
        }
      }
    } finally {
      this.running = false;
    }
  }
}

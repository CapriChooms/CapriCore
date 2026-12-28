// SPDX-License-Identifier: GPL-3.0-only
import { redactor } from './redact.mjs';

const clean = redactor();
const privateText =
  /password|passphrase|passcode|passwd|secret|bearer|token|api[ _-]?key|парол|секрет|токен|ключ.{0,6}api|код (?:из|подтверждения)|\b(?:otp|pin)\b|(?:\d[ -]?){12}/iu;
const sanitize = (text) =>
  privateText.test(text)
    ? '[PRIVATE]'
    : clean
        .text(text.replace(/https?:\/\/\S+/giu, '[URL]').replace(/[\p{Cc}\p{Cf}]/gu, ' '))
        .slice(0, 480);
const code = (v) => (typeof v === 'string' && /^[a-z][a-z0-9_]{0,63}$/iu.test(v) ? v : undefined);

// Never use the normal log sink. Each callback belongs to one entry and
// becomes inert when the entry expires, including across off/on toggles.
export class CommandTrace {
  #entries = [];
  #enabled = false;
  #generation = 0;
  setEnabled(enabled) {
    this.#enabled = enabled === true;
    if (!this.#enabled) {
      this.#entries.length = 0;
      this.#generation++;
    }
    return this.snapshot();
  }
  snapshot() {
    return { enabled: this.#enabled, entries: structuredClone(this.#entries) };
  }
  // Only entries visible when the report was requested can be shared.
  // Clearing the log invalidates pending exports, even after re-enabling.
  captureForReport() {
    if (!this.#enabled || !this.#entries.length) return;
    const generation = this.#generation;
    const captured = this.snapshot();
    return { snapshot: () => (generation === this.#generation ? captured : undefined) };
  }
  begin(raw, normalized, voice, initial, recognition) {
    if (!this.#enabled) return;
    const start = performance.now();
    const entry = {
      at: new Date().toISOString(),
      source: voice ? 'voice' : 'typed',
      recognized: sanitize(raw),
      initial: code(initial),
      stages: [],
    };
    if (voice && recognition) {
      const { audioSeconds, recognitionMs, retry } = recognition;
      if (Number.isFinite(audioSeconds) && audioSeconds >= 0 && audioSeconds <= 61)
        entry.audioMs = Math.round(audioSeconds * 1000);
      if (Number.isFinite(recognitionMs) && recognitionMs >= 0 && recognitionMs <= 600000)
        entry.asrMs = Math.round(recognitionMs);
      if (retry === true) entry.asrRetry = true;
    }
    if (normalized !== raw && entry.recognized !== '[PRIVATE]')
      entry.normalized = sanitize(normalized);
    this.#entries.push(entry);
    if (this.#entries.length > 48) this.#entries.shift();
    const active = () => this.#entries.includes(entry) && entry.durationMs === undefined;
    const elapsed = () => Math.round(performance.now() - start);
    const detail = (s) => (entry.recognized === '[PRIVATE]' ? '[PRIVATE]' : sanitize(s));
    return {
      stage: (name, status) => {
        if (!active() || !code(name)) return;
        const stage = { ms: elapsed(), name };
        if (Number.isInteger(status) && status >= 100 && status <= 599) stage.http = status;
        if (entry.stages.length >= 32) entry.stages.splice(1, 1);
        entry.stages.push(stage);
      },
      input: (text, model, prior) => {
        if (!active()) return;
        entry.model = detail(model.name ?? '');
        entry.input =
          text === raw ? 'recognized' : text === normalized ? 'normalized' : detail(text);
        if (prior) entry.context = code(prior.outcome);
      },
      decision: ({ intent, target, reply }) => {
        if (!active()) return;
        entry.intent = code(intent);
        if (target) entry.target = detail(target);
        if (intent === 'clarify' && reply) entry.clarification = detail(reply);
      },
      route: (route, ms) => {
        if (!active()) return;
        entry.intentMs = ms;
        entry.route = code(route?.kind);
        if (route?.key) entry.notice = code(route.key);
      },
      actions: (trace) => {
        if (!active() || !Array.isArray(trace)) return;
        entry.actions = trace.slice(-10).map(({ action, outcome, code: reason }) => ({
          action: code(action),
          outcome: code(outcome),
          ...(typeof reason === 'string' &&
            /^COMPUTER_[A-Z_]{1,54}$/u.test(reason) && { code: reason }),
        }));
      },
      finish: (phase, result) => {
        if (!active()) return;
        entry.phase = code(phase);
        entry.durationMs = elapsed();
        if (result) {
          entry.resultCode = code(result.failure?.code ?? result.reason);
          entry.verified = result.verified === true;
          if (Number.isInteger(result.steps)) entry.steps = result.steps;
        }
      },
    };
  }
}

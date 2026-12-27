// SPDX-License-Identifier: GPL-3.0-only
const MEASURED = new Set(['gateway-usage', 'gateway-estimate']);
export const MIN_MEASURED_PROMPT_TOKENS = 2048;
function measuredPrompt(source, tokens) {
  return (
    MEASURED.has(source) && Number.isSafeInteger(tokens) && tokens >= MIN_MEASURED_PROMPT_TOKENS
  );
}
// When a deadline is missed before the prompt size is known, plan for the size
// of a typical tool turn (13 tools and the system prompt).
export const UNKNOWN_PROMPT_TOKENS = 8192;

/**
 * Prompt-processing speed observed on this machine. A fixed first-text deadline
 * cannot fit CPU-only computers, which can need minutes for a tool turn's prompt.
 */
export class PrefillRate {
  constructor() {
    this.tokensPerSecond = null;
  }
  /** Records the time from dispatch to the first reply text. */
  observe({ promptTokens, source, elapsedMs } = {}) {
    if (!measuredPrompt(source, promptTokens) || !Number.isFinite(elapsedMs) || elapsedMs <= 0)
      return;
    const rate = promptTokens / (elapsedMs / 1000);
    this.tokensPerSecond = this.tokensPerSecond ? (this.tokensPerSecond + rate) / 2 : rate;
  }
  /** A missed deadline shows the prompt was processed more slowly than planned. */
  missed({ promptTokens, source, deadlineMs } = {}) {
    if (!Number.isFinite(deadlineMs) || deadlineMs <= 0) return;
    const tokens = measuredPrompt(source, promptTokens) ? promptTokens : UNKNOWN_PROMPT_TOKENS;
    const bound = (tokens / (deadlineMs / 1000)) * 0.8;
    this.tokensPerSecond = Math.min(this.tokensPerSecond ?? Infinity, bound);
  }
}

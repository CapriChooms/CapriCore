// SPDX-License-Identifier: GPL-3.0-only
// This state belongs to one live task. No screenshots, text or handles
// survive the task. Re-observing identical data cannot prove a click.
export class LiveFeedback {
  // Count proposals that never made it through preflight. A different
  // rejected action is still no progress. Passive waits do not erase it.
  rejected = 0;
  proposed(step, steps) {
    if (!['ask_user', 'finish', 'wait', 'observe', 'continue'].includes(step.action))
      this.attempt = steps;
  }
  stalled(steps) {
    if (this.lastSteps !== steps) this.rejected = 0;
    this.lastSteps = steps;
    if (this.attempt !== undefined) {
      this.rejected = this.attempt === steps ? this.rejected + 1 : 0;
      this.attempt = undefined;
    }
    return this.rejected >= 3;
  }
  observe(signature, outcome, last) {
    if (signature !== this.stationary) this.clear();
    if (
      outcome?.ok &&
      outcome.before === signature &&
      (last?.action === 'click' || (last?.action === 'press_keys' && last.keys?.includes('ENTER')))
    ) {
      this.stationary = signature;
      this.action = last.action;
      this.label = last.target;
    }
  }
  clear() {
    this.stationary = this.action = this.label = undefined;
  }
  get hint() {
    if (this.stationary)
      return 'No visible change after the last click or Enter. Do not claim completion or repeat that input. Check focus, wait for a result, choose a different verified control or ask the owner.';
  }
  rejects(step, view) {
    if (!this.stationary) return false;
    if (step.action === 'finish') return true;
    if (step.action !== this.action) return false;
    if (step.action === 'press_keys') return step.keys?.includes('ENTER');
    return view.targets.find((t) => t.targetId === step.targetId)?.untrustedLabel === this.label;
  }
}

// Free-form plans have no durable confirmation ticket for a native key
// chord. Hand off that step, never synthesize an approval or send it again.
const affirmative =
  /^(?:ok|ок|yes|да|confirm|подтвердить|accept|принять|sí|oui|ja|sim|продолжить|continue)$/iu;
const submit =
  /^(?:send|submit|publish|post|отправить|опубликовать|enviar|envoyer|senden|invia|送信|发送)(?:$|[\s…])/iu;
export function needsManualInput(step, view, fileChooser) {
  if (step.action === 'press_keys') {
    const keys = new Set(step.keys);
    if (
      (keys.has('CTRL') && ['W', 'Q', 'F4'].some((k) => keys.has(k))) ||
      (keys.has('ALT') && keys.has('F4')) ||
      (keys.has('WIN') && (keys.has('L') || keys.has('R')))
    )
      return true;
    if (!keys.has('ENTER') || fileChooser?.ready) return false;
    return (
      !!view.window?.modal ||
      view.targets.some((t) => t.focused && t.editable && !t.browserAddress && !t.browserSearch)
    );
  }
  if (
    step.action !== 'click' ||
    (fileChooser?.ready && step.targetId === fileChooser.confirmTargetId)
  )
    return false;
  const target = view.targets.find((t) => t.targetId === step.targetId);
  if (!target || target.editable) return false;
  const label = target.untrustedLabel?.trim();
  return submit.test(label) || (!!view.window?.modal && affirmative.test(label));
}

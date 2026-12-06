// SPDX-License-Identifier: GPL-3.0-only

const MAX_PENDING_TEXT = 65536;
const voiceReleaseEvents = new Set([
  'voice.audio',
  'voice.generated',
  'voice.cancelled',
  'voice.error',
]);

/** Delays renderer delivery while the host saves and synthesizes a completed reply. */
export class VoiceReplyPresentation {
  constructor(emit) {
    this.emit = emit;
    this.pending = null;
  }

  get turnId() {
    return this.pending?.turnId ?? null;
  }

  begin(turnId, mode) {
    this.release();
    if (mode === 'synchronized') this.pending = { turnId, text: '', complete: null };
  }

  hold(event) {
    const pending = this.pending;
    if (!pending || event.turnId !== pending.turnId) return false;
    if (event.type === 'turn.delta') {
      if (pending.text.length + event.text.length > MAX_PENDING_TEXT) {
        this.release();
        return false;
      }
      pending.text += event.text;
      return true;
    }
    if (event.type === 'turn.completed') {
      pending.complete = event;
      return true;
    }
    if (event.type === 'turn.cancelled' || event.type === 'turn.failed') this.release();
    return false;
  }

  voice(event) {
    if (event.turnId === this.turnId && voiceReleaseEvents.has(event.type)) this.release();
  }

  release() {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    if (pending.text) this.emit({ type: 'turn.delta', turnId: pending.turnId, text: pending.text });
    if (pending.complete) this.emit(pending.complete);
  }

  messages(messages) {
    const id = this.turnId;
    return id
      ? messages.map((message) =>
          message.turnId === id && message.role === 'assistant'
            ? { ...message, text: '', status: 'streaming' }
            : message,
        )
      : messages;
  }
}

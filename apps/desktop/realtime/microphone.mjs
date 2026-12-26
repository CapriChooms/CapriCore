// SPDX-License-Identifier: GPL-3.0-only
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { MicrophoneService } from '../microphone-service.mjs';

// Keep the normal recognizer and its wake language intact. Only one
// recognizer receives PCM at a time. Never download a language pack here.
export function liveLanguage({ language, engine, installed }) {
  if (language === 'off' || language === 'auto' || engine === 'parakeet-tdt-0.6b-v3') return null;
  if (language === 'en' && engine === 'parakeet-tdt-0.6b-v2' && installed('auto-europe'))
    return 'auto-europe';
  return installed('auto') ? 'auto' : null;
}

// Automatic detection only covers the languages supported by that engine.
// Prefer an installed multilingual decoder that covers the conversation.
// This choice lives for one voice-control session and never edits ASR settings.
export function liveDecoder({ language, engine, preferred, supports, baseline, installed }) {
  if (language === 'off') return null;
  // Language detection on a one- or two-word command has very little
  // evidence. Respect a fixed recognition language when it also matches
  // the conversation. Keep multilingual sessions and coverage fallback.
  if (preferred?.id === language && supports(engine, language)) return null;
  const wantsGlobal = preferred?.recognizer === 'whisper';
  const uncovered = preferred && !supports(engine, preferred.id);
  if (uncovered) {
    if (!wantsGlobal && baseline('auto-europe'))
      return { language: 'auto-europe', useDefault: true };
    if (baseline('auto')) return { language: 'auto', useDefault: true };
  }
  const next = liveLanguage({ language, engine, installed });
  return next ? { language: next, useDefault: false } : null;
}

async function prepareDecoder(mic, worker, options) {
  const { signal, onEvent } = options;
  // A separate recognition session also isolates utterance IDs and queued
  // transcripts. It owns no audio device or chat connection.
  const decoder = new MicrophoneService({
    worker,
    config: {
      ...mic.config,
      language: worker.language,
      autoSend: false,
      wakeWord: { ...mic.config.wakeWord, enabled: false },
    },
    emit: () => {},
    interrupt: () => {},
    submit: async () => {},
  });
  decoder.echo = mic.echo;
  decoder.routes = mic.routes;
  decoder.recognitionTimings = mic.recognitionTimings;
  const cancel = () => decoder.close();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const state = await decoder.start();
    signal.throwIfAborted();
    await worker.send({ type: 'warm-model' });
    signal.throwIfAborted();
    decoder.confirm(state.sessionId);
    const release = await decoder.bindRealtime(options);
    signal.throwIfAborted();
    onEvent?.(worker.language === 'auto' ? 'asr_auto' : 'asr_europe');
    let sequence = 0;
    return {
      language: worker.language,
      audio: (pcm) => decoder.audio({ sessionId: state.sessionId, pcm, sequence: sequence++ }),
      close() {
        release();
        decoder.close();
      },
    };
  } catch (error) {
    decoder.close();
    signal.throwIfAborted();
    onEvent?.('asr_fallback');
    return null;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

// Capture stays in the companion renderer. An expiring ticket prevents a
// delayed renderer start from turning on a microphone after Escape.
export class DesktopMicrophone {
  constructor({ mic, emit, available, multilingual, timeout = 75000 }) {
    Object.assign(this, { mic, emit, available, multilingual, timeout });
  }
  async start(ticket, start) {
    if (ticket === undefined) return start();
    const pending = this.pending;
    if (
      !pending ||
      pending.id !== ticket ||
      pending.claimed ||
      pending.signal.aborted ||
      this.mic.capture ||
      !this.available()
    )
      throw Error('Voice control start expired.');
    pending.claimed = true;
    try {
      const capture = await start();
      if (capture.failure) {
        pending.failed = true;
        return capture;
      }
      pending.capture = capture.sessionId;
      // Load the recognizer before asking the renderer for live audio.
      // Otherwise two short consecutive commands may get joined while
      // the first cold decode is still waiting for its model.
      if (pending === this.pending && !pending.signal.aborted && !pending.alternate) {
        pending.onEvent?.('mic_warming');
        await this.mic.worker.send({ type: 'warm-model' });
      }
      if (pending !== this.pending || pending.signal.aborted) {
        if (pending.capture) this.mic.stop(pending.capture);
        throw Error('Cancelled.');
      }
      return capture;
    } catch (error) {
      pending.failed = true;
      throw error;
    }
  }
  async bind(options) {
    const { signal } = options;
    const mic = this.mic;
    signal.throwIfAborted();
    if (!this.available() || this.pending) throw Error('Voice input unavailable.');
    if (mic.capture?.systemAudioReview)
      throw Object.assign(Error('Microphone only'), { code: 'MIXED' });
    const request = {
      id: randomUUID(),
      onEvent: options.onEvent,
      wasLoaded: mic.snapshot().modelLoaded,
      alternate: this.multilingual?.(),
      signal: AbortSignal.any([signal, AbortSignal.timeout(this.timeout)]),
    };
    this.pending = request;
    const cleanup = () => {
      signal.removeEventListener('abort', cleanup);
      if (request.capture && mic.capture?.id === request.capture) {
        mic.stop(request.capture);
        if (!request.wasLoaded) {
          mic.worker.close();
          mic.publish();
        }
      }
    };
    signal.addEventListener('abort', cleanup, { once: true });
    try {
      if (!mic.capture) {
        options.onEvent?.('mic_start');
        this.emit({ type: 'microphone.start-request', ticket: request.id });
      } else options.onEvent?.('mic_reuse');
      while (mic.status !== 'listening' || (request.claimed && !request.capture)) {
        if (
          request.failed ||
          (request.capture && mic.capture?.id !== request.capture) ||
          !this.available()
        )
          throw Error('Voice input stopped.');
        await delay(25, undefined, { signal: request.signal });
      }
      request.signal.throwIfAborted();
      if (mic.capture.systemAudioReview || !this.available()) throw Error('Need microphone input.');
      const release = await mic.bindRealtime({
        ...options,
        ...(request.alternate && {
          prepareDecoder: () => prepareDecoder(mic, request.alternate, options),
        }),
      });
      signal.throwIfAborted();
      return () => {
        release();
        cleanup();
      };
    } catch (error) {
      cleanup();
      throw error;
    } finally {
      if (this.pending === request) this.pending = null;
    }
  }
}

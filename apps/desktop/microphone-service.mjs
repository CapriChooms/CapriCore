import { randomUUID } from 'node:crypto';
import { findWakePhrase, wakePhraseLabel, WakePhraseGate } from './wake-phrase.mjs';
import { MAX_SPEECH_SENTENCE } from './renderer/speech-text.mjs';
import { validateSpeechSettings, SPEECH_DEFAULTS } from './renderer/speech-settings.mjs';
import { LANGUAGE_PACKS } from './renderer/language-settings.mjs';
import { asrStartupStage } from './asr-worker.mjs';

// Keep a natural sentence pause for multi-clause instructions. Only the
// live controller can request an earlier endpoint for a complete command.
const realtimePauseSeconds = 0.7;
const words = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const interruption = (text) =>
  /[\p{L}\p{N}]{3}/u.test(text) || /^(no|go|hi|ok)$/i.test(text.trim());
const commandText = (text) =>
  text
    .trim()
    .replace(/[.!?,;:]+$/g, '')
    .trim();
const stopSpeaking = (text, address) => {
  const command = commandText(text);
  if (/^(stop|stop talking|be quiet|стоп|хватит|замолчи)$/iu.test(command)) return true;
  const after = /^(?:stop|quiet|стоп|замолчи)[ ,]+(.+)$/iu.exec(command)?.[1];
  if (!after) return false;
  const name = findWakePhrase(after, false, address);
  return Boolean(name && name.start === 0 && !name.body);
};
const microphoneOff = (text) =>
  /^(stop listening|microphone off|turn off (?:the )?microphone|не слушай|выключи микрофон|прекрати слушать)$/i.test(
    commandText(text),
  );
const startupMessages = Object.freeze({
  ASR_START_INSTALLING: 'Wait for speech installation to finish, or cancel it in Languages.',
  ASR_START_CORE_NOT_READY: 'The local core is not ready yet.',
  ASR_START_PACK_MISSING: 'Install the selected recognition pack first.',
  ASR_START_PYTHON: 'Install the selected recognition pack first.',
  ASR_START_MODEL: 'Install the selected recognition pack first.',
  ASR_START_DETECTOR: 'Install the selected recognition pack first.',
  ASR_START_DEPENDENCIES:
    'Your saved data has been preserved. Repair Capri with the installer and try again.',
  ASR_START_NATIVE_DLL:
    'Your saved data has been preserved. Repair Capri with the installer and try again.',
  ASR_START_TIMEOUT: 'Recognition worker startup timed out',
});
const workerStopped = 'The local speech recognizer stopped. Restart the microphone.';
const canAutoSend = (config, capture) =>
  Boolean(config.autoSend && (!capture?.systemAudioReview || capture.systemAudioWake));

/** AEC is primary. This only rejects obvious transcripts of Capri's own output. */
export class EchoGuard {
  constructor({ now = () => performance.now(), tailMs = 1100 } = {}) {
    this.now = now;
    this.tailMs = tailMs;
    this.current = '';
    this.history = [];
  }
  playback({ speaking, text = '' }) {
    if (this.current && (!speaking || this.current !== text))
      this.history.push({ text: this.current, until: this.now() + this.tailMs });
    this.current = speaking ? text : '';
    this.history = this.history.filter((item) => item.until > this.now()).slice(-2);
  }
  reference() {
    return [
      ...this.history.filter((item) => item.until > this.now()).map((item) => item.text),
      this.current,
    ]
      .filter(Boolean)
      .join(' ');
  }
  matches(text, address, atOnset) {
    if (stopSpeaking(text, address) || /^(wait|no|stop listening)$/i.test(commandText(text)))
      return false;
    const heard = words(text);
    if (!heard.length) return false;
    const spoken = words(atOnset ?? this.reference());
    if (!spoken.length) return false;
    if (` ${spoken.join(' ')} `.includes(` ${heard.join(' ')} `)) return true;
    return (
      heard.length >= 4 &&
      heard.filter((word) => spoken.includes(word)).length / heard.length >= 0.85
    );
  }
}

/** Session generations prevent late PCM/results from reviving a stopped mic. */
export class MicrophoneService {
  constructor({
    worker,
    config,
    emit,
    interrupt,
    submit,
    localControl,
    conversationMode = false,
    now = () => performance.now(),
  }) {
    Object.assign(this, { worker, config, emit, interrupt, submit, conversationMode, now });
    this.localControl = localControl;
    this.routes = [];
    this.echoOptions = {
      now,
      tailMs: Math.max(
        1100,
        (config.trailingSilenceSeconds ?? SPEECH_DEFAULTS.trailingSilenceSeconds) * 1000 + 1500,
      ),
    };
    this.capture = null;
    this.generation = 0;
    this.status = 'off';
    this.recognitionTimings = [];
    this.lastFailure = null;
    this.echo = new EchoGuard(this.echoOptions);
    this.tail = Promise.resolve();
    worker.on('transcript', (event) => this.transcript(event));
    worker.on('endpoint', ({ sessionId, utterance, revision, text }) => {
      const capture = this.capture;
      const live = capture?.realtime;
      if (
        !live?.ready ||
        capture.id !== sessionId ||
        !live.onsets.has(utterance) ||
        capture.finalized.has(utterance) ||
        utterance <= capture.discardedThrough ||
        this.status !== 'listening' ||
        !live.shortEndpoint?.(text)
      )
        return;
      // Only a hint about the pause. The worker must still finalize this
      // exact revision, and all normal transcript and echo checks still run.
      worker.send({ type: 'short-endpoint', sessionId, utterance, revision }).catch(() => {});
    });
    worker.on('reset', (event) => this.recognitionReset(event));
    worker.on('activity', (event) => {
      const capture = this.capture;
      if (
        !capture ||
        event.sessionId !== capture.id ||
        this.status !== 'listening' ||
        event.utterance <= capture.discardedThrough
      )
        return;
      capture.latestUtterance = Math.max(capture.latestUtterance, event.utterance);
      capture.recognitionPhase = event.phase;
      const live = capture.realtime;
      if (
        live?.ready &&
        event.phase === 'speech' &&
        event.utterance > live.floor &&
        !live.onsets.has(event.utterance) &&
        !capture.finalized.has(event.utterance)
      ) {
        // Decoding may outlast playback and its echo tail. Match the sound
        // playing when speech started, not an unrelated later reply. Store
        // only our own playback reference, never a partial transcript.
        live.onsets.set(event.utterance, this.echo.reference());
        if (live.onsets.size > 16) live.onsets.delete(live.onsets.keys().next().value);
        live.onSpeech(event.utterance);
      }
      if (live?.ready && event.phase === 'processing' && live.onsets.has(event.utterance))
        live.onDecode?.();
      const whisper =
        this.config.language === 'auto' ||
        LANGUAGE_PACKS.find((p) => p.id === this.config.language)?.recognizer === 'whisper';
      if (capture.wake.state === 'command')
        capture.wake.armTimeout(true, event.phase === 'processing' && whisper ? 90000 : 20000);
      this.publish();
      this.emit({ type: 'microphone.activity' });
    });
    worker.on('failure', (error) => {
      if (this.capture) this.recognizerFailed(error, this.status === 'starting');
    });
  }
  snapshot() {
    return {
      status: this.status,
      enabled: Boolean(this.capture),
      modelLoaded: Boolean(this.worker.child),
      sessionId: this.capture?.id ?? null,
      language: this.config.language ?? 'en',
      autoSend: canAutoSend(this.config, this.capture),
      sampleRate: 16000,
      trailingSilenceSeconds:
        this.config.trailingSilenceSeconds ?? SPEECH_DEFAULTS.trailingSilenceSeconds,
      recognitionPhase: this.capture?.recognitionPhase ?? 'idle',
      systemAudioReview: Boolean(this.capture?.systemAudioReview),
      systemAudioWake: Boolean(this.capture?.systemAudioWake),
      ...(this.config.wakeWord?.address && { wakeName: this.config.wakeWord.address.name }),
      ...(this.capture?.realtime ||
      this.capture?.conversationMode ||
      (this.capture?.systemAudioReview && !this.capture.systemAudioWake)
        ? { wakeState: 'disabled', wakePhrase: null }
        : (this.capture?.wake.snapshot() ?? {
            wakeState: this.config.wakeWord?.enabled ? 'waiting' : 'disabled',
            wakePhrase: this.config.wakeWord?.enabled
              ? wakePhraseLabel(this.config.wakeWord.address)
              : null,
          })),
    };
  }
  setWakeAddress(address) {
    if (
      this.config.wakeWord?.address?.id === address.id &&
      this.config.wakeWord?.address?.name === address.name
    )
      return;
    this.stop();
    this.echo = new EchoGuard(this.echoOptions);
    this.config.wakeWord = { ...this.config.wakeWord, address };
    this.publish();
  }
  setConversationMode(enabled) {
    if (this.conversationMode === enabled) return false;
    this.conversationMode = enabled;
    const capture = this.capture;
    if (!capture || capture.systemAudioReview) return true;
    if (capture.realtime) capture.realtime.onLost();
    capture.inputGeneration++;
    capture.discardedThrough = Math.max(capture.discardedThrough, capture.latestUtterance);
    capture.conversationMode = enabled;
    capture.followUps = 0;
    capture.wake.close();
    capture.wake.enabled = !enabled && this.config.wakeWord?.enabled === true;
    if (capture.wake.enabled) capture.wake.rearm(capture.latestUtterance, 'conversation-mode');
    else {
      capture.wake.state = 'disabled';
      this.worker.send({ type: 'attention', sessionId: capture.id, active: true }).catch(() => {});
      this.publish();
    }
    this.emit({
      type: 'microphone.partial',
      sessionId: capture.id,
      text: '',
      final: false,
      utterance: capture.latestUtterance,
      autoSend: canAutoSend(this.config, capture),
    });
    return true;
  }
  diagnostics() {
    const rows = this.recognitionTimings;
    return {
      language: this.capture?.realtime?.decoder?.language ?? this.config.language,
      wakeState: this.capture?.realtime ? 'realtime' : (this.capture?.wake.state ?? 'off'),
      routes: this.routes.slice(),
      recognitionPhase: this.capture?.recognitionPhase ?? 'idle',
      samples: rows.length,
      lastRecognitionMs: rows.at(-1)?.recognitionMs ?? null,
      meanRecognitionMs: rows.length
        ? Math.round(rows.reduce((sum, row) => sum + row.recognitionMs, 0) / rows.length)
        : null,
      lastAudioSeconds: rows.at(-1)?.audioSeconds ?? null,
      trailingSilenceSeconds: this.capture?.realtime
        ? realtimePauseSeconds
        : this.config.trailingSilenceSeconds,
      lastFailure: this.lastFailure,
    };
  }
  publish(extra = {}) {
    this.emit({ type: 'microphone.settings', ...this.snapshot(), ...extra });
  }
  route(stage) {
    this.routes.push({ at: Date.now(), code: 'ASR_ROUTE_' + stage.toUpperCase() });
    if (this.routes.length > 16) this.routes.shift();
  }
  recognitionReset(event) {
    const capture = this.capture;
    if (
      !capture ||
      event.sessionId !== capture.id ||
      this.status !== 'listening' ||
      event.reason !== 'utterance_limit' ||
      !Number.isSafeInteger(event.utterance) ||
      event.utterance < 0 ||
      event.nextUtterance !== event.utterance + 1 ||
      event.utterance < capture.latestUtterance ||
      event.utterance <= capture.discardedThrough
    )
      return;
    capture.discardedThrough = event.utterance;
    capture.latestUtterance = event.utterance;
    capture.recognitionPhase = 'idle';
    capture.followUps = 0;
    capture.wake.rearm(event.utterance, 'utterance-limit');
    if (capture.realtime?.onsets.delete(event.utterance)) {
      capture.realtime.held.length = 0;
      capture.realtime.onEvent?.('utterance_limit', event.utterance);
    }
    if (
      capture.realtime ||
      capture.conversationMode ||
      (capture.systemAudioReview && !capture.systemAudioWake)
    )
      this.worker
        .send({ type: 'attention', sessionId: capture.id, active: true })
        .catch((error) => {
          if (this.capture === capture) this.recognizerFailed(error, false);
        });
    this.publish();
    this.emit({
      type: 'microphone.partial',
      sessionId: capture.id,
      text: '',
      final: false,
      utterance: event.utterance,
      autoSend: canAutoSend(this.config, capture),
    });
  }
  async configurePause(seconds) {
    const { trailingSilenceSeconds } = validateSpeechSettings({ trailingSilenceSeconds: seconds });
    this.config.trailingSilenceSeconds = trailingSilenceSeconds;
    this.echoOptions.tailMs = Math.max(1100, trailingSilenceSeconds * 1000 + 1500);
    this.echo.tailMs = this.echoOptions.tailMs;
    const capture = this.capture;
    if (capture && !capture.realtime) {
      try {
        await this.worker.send({
          type: 'configure',
          sessionId: capture.id,
          trailingSilenceSeconds,
        });
      } catch {
        if (this.capture === capture)
          this.fail('The pause was saved. Enable the microphone again to apply it.');
      }
    }
    this.publish();
  }
  startBlocked(code) {
    const message = startupMessages[code];
    this.lastFailure = { at: new Date().toISOString(), code, message };
    return { failure: { code, message } };
  }
  async start() {
    if (this.capture) return { ...this.snapshot(), sessionId: this.capture.id };
    const generation = ++this.generation,
      id = randomUUID();
    const capture = {
      id,
      generation,
      sequence: 0,
      interrupted: new Set(),
      finalized: new Set(),
      waiting: 0,
      latestUtterance: -1,
      discardedThrough: -1,
      recognitionPhase: 'idle',
      inputGeneration: 0,
      conversationMode: this.conversationMode,
    };
    capture.wake = new WakePhraseGate(
      {
        ...this.config.wakeWord,
        ...(capture.conversationMode ? { enabled: false } : {}),
      },
      {
        onWake: (event) => {
          if (this.capture !== capture) return;
          capture.followUps = 0;
          this.worker
            .send({
              type: 'attention',
              sessionId: id,
              active: true,
              ...(Number.isSafeInteger(event.wakeEndSample)
                ? { wakeEndSample: event.wakeEndSample, utterance: event.utterance }
                : {}),
            })
            .catch(() => {});
          this.publish();
          this.emit({ type: 'microphone.wake', sessionId: id, utterance: event.utterance });
          if (
            !capture.systemAudioReview &&
            this.config.bargeIn &&
            !capture.interrupted.has(event.utterance)
          ) {
            capture.interrupted.add(event.utterance);
            this.interrupt();
            this.emit({ type: 'microphone.interrupt' });
          }
        },
        onReady: (event) => this.transcript(event),
        onSleep: (reason) => {
          if (this.capture !== capture) return;
          this.worker.send({ type: 'attention', sessionId: id, active: false }).catch(() => {});
          this.publish();
          if (reason === 'timeout')
            this.emit({
              type: 'microphone.partial',
              sessionId: id,
              text: '',
              final: false,
              utterance: capture.latestUtterance,
              autoSend: canAutoSend(this.config, capture),
            });
        },
      },
    );
    this.capture = capture;
    this.status = 'starting';
    this.publish();
    try {
      await this.worker.send({
        type: 'start',
        sessionId: id,
        attention: !capture.wake.enabled,
        ...(capture.wake.address.id === 'johnny' && { wakeCharacter: 'johnny' }),
        trailingSilenceSeconds:
          this.config.trailingSilenceSeconds ?? SPEECH_DEFAULTS.trailingSilenceSeconds,
      });
      if (this.capture?.generation !== generation) throw new Error('Microphone start cancelled');
      this.lastFailure = null;
      this.status = 'arming';
      this.publish();
      return { ...this.snapshot(), sessionId: id };
    } catch (error) {
      if (this.capture?.generation === generation) this.recognizerFailed(error, true);
      throw error;
    }
  }
  confirm(id) {
    if (this.capture?.id !== id || this.status !== 'arming') throw new Error('Inactive microphone');
    this.status = 'listening';
    this.publish();
    return this.snapshot();
  }
  enableSystemAudioReview(id, wake = false) {
    const capture = this.capture;
    if (!capture || capture.id !== id || this.status !== 'listening' || capture.realtime)
      return false;
    // Keep the mixed-input policy for its late recognition tail. Changing
    // that policy also revokes submissions queued under the previous mode.
    capture.inputGeneration++;
    capture.conversationMode = false;
    capture.systemAudioReview = true;
    capture.systemAudioWake = wake === true;
    capture.followUps = 0;
    capture.wake.close();
    if (capture.systemAudioWake) {
      capture.wake.enabled = true;
      capture.wake.rearm(capture.latestUtterance, 'mixed-audio');
    } else {
      this.worker.send({ type: 'attention', sessionId: id, active: true }).catch(() => {});
    }
    this.publish();
    return true;
  }
  stop(id) {
    if (id && id !== this.capture?.id) return false;
    const stoppedSessionId = this.capture?.id ?? null;
    const live = this.capture?.realtime;
    this.capture?.wake.close();
    this.capture = null;
    live?.onLost();
    this.generation++;
    this.status = 'off';
    this.echo = new EchoGuard(this.echoOptions);
    this.publish({ stoppedSessionId });
    if (stoppedSessionId && (this.worker.child || this.worker.ready))
      this.worker.send({ type: 'stop', sessionId: stoppedSessionId }).catch(() => {});
    return true;
  }
  fail(message) {
    this.stop();
    this.emit({ type: 'microphone.error', message });
  }
  // A local, explicit handoff of the existing microphone. No system mix,
  // provisional text, wake probes or pre-session audio can become commands.
  async bindRealtime({
    onSpeech,
    onText,
    onLost,
    signal,
    onEvent,
    prepareDecoder,
    shortEndpoint,
    onDecode,
  }) {
    signal.throwIfAborted();
    const capture = this.capture;
    if (!capture || this.status !== 'listening' || capture.systemAudioReview || capture.realtime)
      throw new Error('Enable a microphone first.');
    const live = {
      onSpeech,
      onText,
      onLost,
      onEvent,
      shortEndpoint,
      onDecode,
      ready: false,
      onsets: new Map(),
      held: [],
    };
    capture.realtime = live;
    capture.inputGeneration++;
    capture.followUps = 0;
    capture.wake.close();
    const sessionId = capture.id;
    const release = () => {
      signal.removeEventListener('abort', release);
      clearTimeout(live.audioDeadline);
      live.decoder?.close();
      live.decoder = null;
      live.held.length = 0;
      if (this.capture !== capture || capture.realtime !== live) return;
      delete capture.realtime;
      capture.inputGeneration++;
      capture.discardedThrough = Math.max(capture.discardedThrough, capture.latestUtterance);
      capture.recognitionPhase = 'idle';
      if (capture.wake.enabled) capture.wake.rearm(capture.latestUtterance, 'realtime-ended');
      this.worker
        .send({
          type: 'configure',
          sessionId,
          resetTurn: true,
          trailingSilenceSeconds:
            this.config.trailingSilenceSeconds ?? SPEECH_DEFAULTS.trailingSilenceSeconds,
        })
        .catch(() => {
          if (this.capture === capture) this.fail('Restart the microphone to resume voice input.');
        });
      this.publish();
    };
    signal.addEventListener('abort', release, { once: true });
    try {
      if (prepareDecoder) {
        live.arming = true;
        const decoder = await prepareDecoder();
        if (signal.aborted || this.capture !== capture || capture.realtime !== live) {
          decoder?.close();
          throw new Error('Microphone changed.');
        }
        live.decoder = decoder;
        live.arming = false;
        if (decoder) {
          this.publish();
          return release;
        }
      }
      await this.worker.send({
        type: 'configure',
        sessionId,
        trailingSilenceSeconds: realtimePauseSeconds,
        realtime: true,
        ...(shortEndpoint && { adaptiveEndpoint: true }),
      });
      signal.throwIfAborted();
      await this.worker.send({ type: 'attention', sessionId, active: true });
      signal.throwIfAborted();
      if (this.capture !== capture || capture.realtime !== live)
        throw new Error('Microphone changed.');
      live.floor = capture.latestUtterance;
      live.ready = true;
      // Valid PCM, even a packet of silence, proves the input stream is alive.
      // With a separate decoder only that decoder monitors the delivered PCM.
      live.lastAudio = this.now();
      const checkAudio = () => {
        if (this.capture !== capture || capture.realtime !== live || signal.aborted) return;
        const remaining = 8000 - (this.now() - live.lastAudio);
        if (remaining <= 0) return onLost('micStalled');
        live.audioDeadline = setTimeout(checkAudio, Math.ceil(remaining));
        live.audioDeadline.unref?.();
      };
      checkAudio();
      this.publish();
      return release;
    } catch (error) {
      release();
      throw error;
    }
  }
  recognizerFailed(error, startup) {
    const code = /^ASR_(?:START|WORKER)_[A-Z_]{1,40}$/.test(error?.code ?? '')
      ? error.code
      : startup
        ? 'ASR_START_SESSION'
        : 'ASR_WORKER_EXIT';
    const message = startup
      ? Object.hasOwn(startupMessages, code)
        ? startupMessages[code]
        : 'The microphone could not start.'
      : workerStopped;
    this.lastFailure = {
      at: new Date().toISOString(),
      code,
      message,
      ...(startup && code.startsWith('ASR_START_') && asrStartupStage(error?.startupStage)
        ? { startupStage: error.startupStage }
        : {}),
    };
    this.fail(message);
  }
  async audio(value) {
    const capture = this.capture;
    if (!capture || value?.sessionId !== capture.id || this.status !== 'listening')
      // Stop/language changes can race an already queued renderer packet.
      // Reject it quietly; it must neither reach ASR nor fault a newer capture.
      return { accepted: false };
    if (
      !Number.isSafeInteger(value.sequence) ||
      value.sequence !== capture.sequence ||
      !(value.pcm instanceof Uint8Array) ||
      !value.pcm.byteLength ||
      value.pcm.byteLength > 12800 ||
      value.pcm.byteLength % 4 ||
      capture.waiting >= 2
    ) {
      this.fail('Microphone audio could not be delivered reliably. Restart the microphone.');
      throw new Error('Invalid microphone packet');
    }
    capture.sequence++;
    capture.waiting++;
    const live = capture.realtime;
    try {
      if (live?.arming) return { accepted: true };
      if (live?.ready) live.lastAudio = this.now();
      if (live?.decoder) {
        await live.decoder.audio(value.pcm);
        return { accepted: this.capture === capture };
      }
      await this.worker.send({
        type: 'pcm',
        sessionId: capture.id,
        pcm: Buffer.from(value.pcm).toString('base64'),
      });
    } catch (error) {
      if (this.capture !== capture) return { accepted: false };
      // Releasing an alternate decoder can reject its last in-flight packet.
      // The microphone has already consumed this sequence in the old mode.
      if (live !== capture.realtime) return { accepted: true };
      this.lastFailure = {
        at: new Date().toISOString(),
        code: error.code ?? 'ASR_TRANSPORT',
        message: String(error.message).slice(0, 300),
      };
      this.fail(
        error.code ? error.message : 'Recognition could not keep up. Restart the microphone.',
      );
      throw error;
    } finally {
      capture.waiting--;
    }
    return { accepted: this.capture === capture };
  }
  playback(value) {
    if (value?.sessionId !== this.capture?.id) return false;
    if (
      typeof value.speaking !== 'boolean' ||
      typeof value.text !== 'string' ||
      value.text.length > MAX_SPEECH_SENTENCE
    )
      throw new Error('Invalid playback state');
    this.echo.playback(value);
    return true;
  }
  transcript(event) {
    const capture = this.capture;
    if (
      !capture ||
      event.sessionId !== capture.id ||
      this.status !== 'listening' ||
      event.utterance <= capture.discardedThrough
    )
      return;
    // The only nonfinal text is an internal wake probe from the same Parakeet.
    // No provisional words may enter either the UI or the conversation.
    if (!event.final && !event.wakeOnly) return;
    let text = event.text.trim();
    const echo = this.echo.matches(
      text,
      capture.wake.address,
      capture.realtime?.onsets.get(event.utterance),
    );
    if (echo) capture.wake.cancelCandidate();
    if (capture.finalized.has(event.utterance)) return;
    if (event.final) {
      if (
        Number.isFinite(event.recognitionMs) &&
        event.recognitionMs >= 0 &&
        event.recognitionMs <= 600000 &&
        Number.isFinite(event.audioSeconds) &&
        event.audioSeconds >= 0 &&
        event.audioSeconds <= 60
      ) {
        this.recognitionTimings.push({
          recognitionMs: event.recognitionMs,
          audioSeconds: event.audioSeconds,
        });
        if (this.recognitionTimings.length > 20) this.recognitionTimings.shift();
      }
      if (event.utterance >= capture.latestUtterance) {
        capture.recognitionPhase = 'idle';
        this.publish();
      }
    }
    capture.latestUtterance = Math.max(capture.latestUtterance, event.utterance);
    if (capture.systemAudioReview && !capture.systemAudioWake) {
      if (event.final) {
        capture.finalized.add(event.utterance);
        while (capture.finalized.size > 64)
          capture.finalized.delete(capture.finalized.values().next().value);
        if (text && !echo) {
          this.emit({ type: 'microphone.activity' });
          this.emit({
            type: 'microphone.partial',
            sessionId: capture.id,
            text,
            final: true,
            utterance: event.utterance,
            autoSend: false,
          });
        }
      }
      return;
    }
    const live = capture.realtime;
    const currentVoice =
      !live || (live.ready && event.utterance > live.floor && live.onsets.has(event.utterance));
    if (!capture.systemAudioReview && event.final && !echo && currentVoice && microphoneOff(text)) {
      this.stop(capture.id);
      this.emit({ type: 'microphone.stop-request' });
      return;
    }
    if (live) {
      if (!event.final || event.wakeOnly) return;
      capture.finalized.add(event.utterance);
      while (capture.finalized.size > 64)
        capture.finalized.delete(capture.finalized.values().next().value);
      const began = live.onsets.delete(event.utterance);
      const stage = !live.ready
        ? 'arming'
        : event.liveBacklog
          ? 'backlog'
          : echo
            ? 'echo'
            : !text
              ? 'empty'
              : event.utterance <= live.floor
                ? 'stale'
                : !began
                  ? 'no_onset'
                  : 'command';
      this.route(stage);
      if (event.liveRetry === true) live.onEvent?.(text ? 'asr_recovered' : 'asr_retry_empty');
      // Keep timing attached to this final even when another utterance
      // holds it in the queue. Do not retain the worker packet.
      const recognition = {
        audioSeconds: event.audioSeconds,
        recognitionMs: event.recognitionMs,
        retry: event.liveRetry === true,
      };
      live.onEvent?.(stage, event.utterance, recognition);
      if (stage === 'command') {
        // A late final must not replay an action after a newer command.
        live.floor = event.utterance;
        for (const id of live.onsets.keys()) if (id <= live.floor) live.onsets.delete(id);
        this.emit({ type: 'microphone.activity' });
        live.held.push({ text, recognition });
        if (live.held.length > 12) {
          live.held.shift();
          this.route('backlog');
        }
      }
      // A late A may arrive during B even before a controller turn exists.
      // Allow B to resolve (including echo, cancellation or empty speech)
      // before releasing any input. Keep the original order in one tick.
      if (!live.onsets.size)
        for (const command of live.held.splice(0)) {
          if (this.capture !== capture || capture.realtime !== live) break;
          void Promise.resolve(live.onText(command.text, command.recognition)).catch(() => {
            if (this.capture === capture && capture.realtime === live) live.onLost();
          });
        }
      return;
    }
    if (!echo && text) this.emit({ type: 'microphone.activity' });
    // Unaddressed speech never reaches preview, interruption, or the chat queue.
    const attention =
      !echo && (capture.wake.state !== 'waiting' || event.utterance === capture.latestUtterance)
        ? capture.wake.observe(event)
        : { accepted: false };
    if (!attention.accepted) {
      if (event.final) this.route(echo ? 'echo' : 'wake_wait');
      if (event.final && !attention.pending) capture.finalized.add(event.utterance);
      while (capture.finalized.size > 64)
        capture.finalized.delete(capture.finalized.values().next().value);
      return;
    }
    text = attention.text;
    if (event.wakeOnly) return;
    const address = capture.conversationMode && findWakePhrase(text, false, capture.wake.address);
    const addressed = address?.exact && !text.slice(0, address.start).trim();
    const handsFree = capture.conversationMode && !addressed;
    if (addressed) text = address.body;
    const stoppingSpeech = stopSpeaking(text, capture.wake.address);
    if (
      !capture.systemAudioReview &&
      this.config.bargeIn &&
      (!handsFree || stoppingSpeech) &&
      !echo &&
      interruption(text) &&
      !capture.interrupted.has(event.utterance)
    ) {
      capture.interrupted.add(event.utterance);
      this.interrupt();
      this.emit({ type: 'microphone.interrupt' });
    }
    if (!event.final || capture.finalized.has(event.utterance)) return;
    capture.finalized.add(event.utterance);
    while (capture.finalized.size > 64)
      capture.finalized.delete(capture.finalized.values().next().value);
    while (capture.interrupted.size > 64)
      capture.interrupted.delete(capture.interrupted.values().next().value);
    if (echo) return;
    if (!capture.systemAudioReview && text && this.localControl?.(text)) {
      this.route('desktop_start');
      capture.wake.rearm(event.utterance);
      this.emit({ type: 'microphone.sent', localCommand: true, utterance: event.utterance });
      return;
    }
    this.route(
      !text
        ? 'empty'
        : !canAutoSend(this.config, capture)
          ? 'preview'
          : handsFree
            ? 'conversation'
            : 'chat',
    );
    if (!handsFree || !canAutoSend(this.config, capture))
      this.emit({
        type: 'microphone.partial',
        sessionId: capture.id,
        text,
        final: true,
        utterance: event.utterance,
        autoSend: canAutoSend(this.config, capture),
      });
    if (!text) return;
    if (capture.systemAudioReview) {
      capture.wake.rearm(event.utterance);
      if (!capture.systemAudioWake) return;
    } else {
      const local = commandText(text);
      if (microphoneOff(local)) {
        this.stop(capture.id);
        this.emit({ type: 'microphone.stop-request' });
        return;
      }
      if (stoppingSpeech) {
        capture.wake.rearm(event.utterance);
        this.emit({ type: 'microphone.sent', localCommand: true });
        return;
      }
      capture.wake.rearm(event.utterance);
    }
    if (!canAutoSend(this.config, capture)) return;
    capture.followUps = 0;
    if (handsFree) capture.latestHandsFreeUtterance = event.utterance;
    const inputGeneration = capture.inputGeneration;
    const current = () =>
      this.capture === capture &&
      capture.inputGeneration === inputGeneration &&
      canAutoSend(this.config, capture);
    this.tail = this.tail
      .catch(() => {})
      .then(async () => {
        if (!current() || (handsFree && capture.latestHandsFreeUtterance !== event.utterance))
          return;
        await this.submit({ id: randomUUID(), text }, current, { handsFree });
        if (current()) this.emit({ type: 'microphone.sent', utterance: event.utterance });
      })
      .catch(() => {
        if (current())
          this.fail('The spoken phrase could not be sent. Its text is shown above the input.');
      });
  }
  close() {
    const live = this.capture?.realtime;
    this.capture?.wake.close();
    this.capture = null;
    live?.onLost();
    this.generation++;
    this.status = 'off';
    this.worker.close();
  }
  continueListening(milliseconds, sessionId) {
    const capture = this.capture;
    if (
      !capture ||
      capture.id !== sessionId ||
      this.status !== 'listening' ||
      capture.realtime ||
      capture.systemAudioReview ||
      capture.conversationMode ||
      (capture.followUps ?? 0) >= 3 ||
      !capture.wake.continueListening(milliseconds)
    )
      return false;
    capture.followUps = (capture.followUps ?? 0) + 1;
    this.worker.send({ type: 'attention', sessionId: capture.id, active: true }).catch(() => {});
    this.publish();
    this.emit({ type: 'microphone.wake', sessionId: capture.id, followUp: true });
    return true;
  }
  cancelContinuation() {
    const capture = this.capture;
    if (!capture?.followUps) return;
    capture.wake.rearm(capture.latestUtterance, 'typed-input');
    capture.followUps = 0;
  }
  listenNow() {
    const capture = this.capture;
    if (!capture || this.status !== 'listening' || capture.systemAudioReview || capture.realtime)
      return false;
    if (capture.wake.enabled && capture.wake.state === 'command') {
      capture.wake.rearm(capture.latestUtterance, 'manual');
      return true;
    }
    capture.followUps = 0;
    if (capture.wake.enabled && !capture.wake.continueListening(30000)) return false;
    this.worker.send({ type: 'attention', sessionId: capture.id, active: true }).catch(() => {});
    this.publish();
    this.emit({ type: 'microphone.wake', sessionId: capture.id, manual: true });
    return true;
  }
}

export function audioPermission({
  armed,
  listingDevices = false,
  owner,
  contents,
  permission,
  origin,
  details,
  request = false,
  url = 'capri://desktop/index.html',
}) {
  if (
    (!armed && (!listingDevices || request)) ||
    !owner ||
    contents !== owner ||
    permission !== 'media'
  )
    return false;
  if (owner.getURL() !== url || details?.isMainFrame === false) return false;
  if (origin && origin !== 'capri://desktop' && origin !== 'capri://desktop/') return false;
  if (details?.requestingUrl && details.requestingUrl !== url) return false;
  return request
    ? Array.isArray(details?.mediaTypes) &&
        details.mediaTypes.length === 1 &&
        details.mediaTypes[0] === 'audio'
    : details?.mediaType === 'audio';
}

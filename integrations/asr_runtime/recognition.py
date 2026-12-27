"""Utterance recognition: VAD boundaries, one accurate decoder, no text drafts."""
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from . import VAD_FRAME_SAMPLES
from .alignment import remove_wake_prefix
from .live_repair import recover_collapsed


PRE_ROLL_SAMPLES = 12800  # 800 ms at the fixed 16 kHz capture rate.
MAX_LIVE_FINALS = 4  # One decoder, bounded backlog of completed live commands.


def live_command_audio(pcm):
    """Keep enough context, but give speech a repeatable frame alignment.

    A VAD boundary can move in 32 ms increments on identical audio. Greedy
    transducers can then lose whole words. Use the first audible sample as
    anchor only when the preceding interval is quiet. Do not normalize
    volume, gate words inside the command or cut the 800 ms history itself.
    """
    if len(pcm) < 8000:
        return pcm, 0
    amplitude = np.abs(pcm)
    peak = amplitude.max()
    # A quiet, distinct utterance will be amplified for decoding. Anchor
    # it on the same frame as a louder take, before calculating timestamps.
    if peak < 0.04 and live_speech_gain(pcm) is None:
        return pcm, 0
    audible = np.flatnonzero(amplitude >= min(0.015, peak * 0.05))
    if not len(audible) or audible[0] > PRE_ROLL_SAMPLES + 3200:
        return pcm, 0
    duration = audible[-1] - audible[0]
    if duration < 3200:  # no reliable anchor in a transient
        return pcm, 0
    # Short commands ending near a frame boundary lose syllables more
    # easily. Centre their onset half a transducer frame earlier (40 ms).
    context = 4480 if duration < 32000 else 5120
    offset = int(audible[0]) - context
    if offset <= 0 or amplitude[:offset].max() > min(0.002, peak * 0.01):
        return pcm, 0
    return pcm[offset:], offset


def live_speech_gain(pcm):
    """Bounded gain for short, VAD-confirmed commands with a distinct signal."""
    if not 8000 <= len(pcm) <= 8 * 16000:
        return None
    peak = float(np.max(np.abs(pcm)))
    if not .003 <= peak <= 1.1:
        return None
    # Reject flat noise and transients before amplifying.
    # The decoder's zero padding isn't a measurement of ambient noise.
    size = len(pcm) - 3200 if not np.any(pcm[-3200:]) else len(pcm)
    frames = pcm[:size // 320 * 320].reshape(-1, 320)
    levels = np.sqrt(np.mean(frames * frames, axis=1))
    floor = max(.0005, float(np.percentile(levels, 20)))
    if np.count_nonzero(levels > floor * 3) < 8:
        return None
    return min(20., max(1., .35 / peak))


def retry_live_audio(pcm, gain=None):
    """Reframe a short VAD-confirmed utterance once after a blank TDT decode."""
    if gain is None:
        gain = live_speech_gain(pcm)
    if gain is None:
        return None
    # Long quiet tails can suppress a whole short command. Only reframe a
    # blank decode, preserving internal pauses and quiet leading syllables.
    scaled = pcm * gain
    edges = np.flatnonzero(np.abs(scaled) > .001)
    if not len(edges):
        return None
    start = max(0, int(edges[0]) - 3840)
    end = min(len(pcm), int(edges[-1]) + 1 + 3200)
    # A noisy pre-roll can leave start at zero. Change the frame phase
    # rather than asking the transducer to decode identical samples twice.
    lead = 640 if start % 1280 == 0 else 0
    return np.pad(scaled[start:end], (lead, 3200))


def live_prefix(audio, end, *, syllable=False):
    """Isolate a quiet onset without changing VAD history or word timings."""
    if not 5120 <= end <= len(audio):
        return None
    start = max(0, end - 16000)
    prefix = audio[start:end]
    frames = prefix[:len(prefix) // 320 * 320].reshape(-1, 320)
    levels = np.sqrt(np.mean(frames * frames, axis=1))
    # 20 ms frames. A faint initial syllable can be shorter than a word.
    # Reject flat noise, transients and speech separated by a long pause.
    active = np.flatnonzero(levels > max(.0002 if syllable else .0004, 4 * np.percentile(levels, 20)))
    minimum = 3 if syllable else 6
    if (len(active) < minimum or active[0] > len(levels) - 2 * minimum or
            active[-1] < len(levels) - 12 or np.any(np.diff(active) > 12)):
        return None
    # Apply bounded gain to the candidate prefix only, never the source audio.
    gain = min(16., .35 / float(np.max(np.abs(prefix))))
    if gain <= 1:
        return audio
    retry = audio.copy()
    retry[start:end] *= gain
    return retry


def balance_live_onset(audio):
    """Preserve weak first syllables before multilingual frame alignment."""
    if not 8000 <= len(audio) <= 64000:
        return audio
    # Only a strong level change early in the command warrants gain. Never
    # boost the ordinary attack of a loud word or silence between commands.
    loud = np.flatnonzero(np.abs(audio[:PRE_ROLL_SAMPLES + 16000]) >= .015)
    if not len(loud) or loud[0] < 5120 or np.max(np.abs(audio[:loud[0]])) > .003:
        return audio
    balanced = live_prefix(audio, int(loud[0]), syllable=True)
    return audio if balanced is None else balanced


def recover_live_gap(audio, result, decode, current):
    """Recheck a short command only if word timing skips audible speech.

    Two different frame offsets must agree on a single insertion inside
    the gap. Never replace, remove or reorder the original words.
    """
    words = result['text'].casefold().split()
    bounds = result.get('boundaries') or []
    if len(audio) > 64000 or not 1 <= len(words) <= 10 or len(bounds) != len(words):
        return result
    gaps = [(i, left['endSample'], right['startSample'])
            for i, (left, right) in enumerate(zip(bounds, bounds[1:]), 1)
            if 5120 <= right['startSample'] - left['endSample'] <= 16000]
    if not gaps:
        index, end = 0, bounds[0]['startSample']
        start = max(0, end - 16000)
        # Leave 40 ms for imprecise word boundaries.
        audio = live_prefix(audio, end - 640)
        if audio is None:
            return result
    elif len(gaps) == 1:
        index, start, end = gaps[0]
        frames = audio[start:end]
        frames = frames[:len(frames) // 320 * 320].reshape(-1, 320)
        levels = np.sqrt(np.mean(frames * frames, axis=1))
        if np.count_nonzero(levels > max(.002, .025 * np.max(np.abs(audio)))) < 6:
            return result
    else:
        return result
    consensus = None
    for offset in (640, 1280):
        if not current():
            return result
        alternative = decode(np.pad(audio, (offset, 0)))
        tokens = alternative['text'].split()
        extra = len(tokens) - len(words)
        timing = alternative.get('boundaries') or []
        if (not 1 <= extra <= 3 or len(timing) != len(tokens) or
                [word.casefold() for word in tokens[:index] + tokens[index+extra:]] != words or
                (consensus is not None and tokens != consensus)):
            return result
        if index == 0 and abs(timing[extra]['startSample'] - offset - end) > 2560:
            return result
        for item in timing[index:index+extra]:
            center = (item['startSample'] + item['endSample']) // 2 - offset
            if not start - 1280 <= center <= end + 1280:
                return result
        consensus = tokens
    return dict(text=' '.join(consensus), boundaries=[], liveRetry=True) if current() else result


class RecognitionSession:
    def __init__(self, vad, session_id, config, queue, emit):
        self.vad, self.session_id, self.queue, self.emit = vad, session_id, queue, emit
        self.prefetch = getattr(queue, 'prefetch', None)
        self.lock = threading.RLock()
        self.alive = True
        self.active = False
        self.wake_enabled = config.get('wakeWord', {}).get('enabled', False)
        self.wake_character = config.get('wakeCharacter', 'capri')
        self.attention = not self.wake_enabled
        self.max_seconds = config['maxUtteranceSeconds']
        self.max_samples = int((self.max_seconds + max(4, config.get('trailingSilenceSeconds', 1.0) + 2)) * 16000)
        self.probe_step = int(config['vad']['wakeProbeSeconds'] * 16000)
        self.utterance, self.revision, self.probes, self.last_probe = 0, 0, 0, 0
        self.pcm = None
        self.start = 0
        self.turn_start = None
        self.current_speech_end = self.recognized_speech_end = 0
        self.received_samples, self.next_activity = 0, 0
        self.history = deque()
        self.vad_offset, self.pending_vad = 0, None
        self.realtime = False
        self.endpoint_delay = self.release_at = self.fast_at = 0
        # Allow one VAD minimum and two 32 ms Silero windows for an onset
        # crossing the release boundary. Never extend the same pause twice.
        self.onset_grace = int(config['vad'].get('minSpeechSeconds', .12) * 16000) + 2 * VAD_FRAME_SAMPLES
        self.onset_until = None
        self.deferred = None
        self.sealed = {}  # Ordered (utterance, revision) keys, no duplicate PCM.
        self.greedy_v3 = config.get('engine') == 'parakeet-tdt-0.6b-v3'
        self.wake_end_sample = None

    @property
    def live_parakeet(self):
        return self.realtime and self.greedy_v3

    def configure_pause(self, vad, seconds, *, realtime=False, decode_pause=None, reset_turn=False):
        with self.lock:
            if not self.alive:
                raise ValueError('Inactive recognition session')
            self.pending_vad = (vad, seconds, realtime, decode_pause)
            if self.realtime != realtime or reset_turn:
                # The same microphone can be handed to/from live control.
                # Never join across that boundary or reuse a queued command.
                self.sealed.clear()
                self.history.clear()
                if self.active or self.pcm is not None or self.turn_start is not None:
                    self.discard_turn(handoff=True)
            self.apply_pending_pause()

    def apply_pending_pause(self):
        # Keep the old detector through an active utterance and its decode.
        # A replacement starts its own sample clock, mapped to capture history.
        if self.pending_vad and not self.active and self.pcm is None:
            self.vad, seconds, self.realtime, early = self.pending_vad
            self.decode_pause = round(early * 16000) if self.realtime and early else 0
            self.endpoint_delay = round(seconds * 16000) - self.decode_pause if self.decode_pause else 0
            self.fast_delay = max(0, round(.45 * 16000) - self.decode_pause) if self.endpoint_delay else 0
            self.vad_offset = self.received_samples
            self.max_samples = int((self.max_seconds + max(4, seconds + 2)) * 16000)
            self.pending_vad = None

    def audio_start(self, start):
        # A soft address before a pause can precede VAD detection by most of a
        # second. A prior completed utterance must never reenter this turn.
        return max(self.vad_offset, self.recognized_speech_end, start - PRE_ROLL_SAMPLES)

    def restart_detector(self, pcm):
        """Do not let the detector learn repeated commands as background noise.

        Called only at a completed live boundary. A packet may already
        contain the next onset. Replay its post-speech portion and map the
        new detector's relative sample clock back into capture history.
        """
        tail = min(len(pcm), max(0, self.received_samples - self.current_speech_end))
        self.vad.reset()
        self.vad_offset = self.received_samples - tail
        if tail:
            self._feed_detector(pcm[-tail:])

    def audio(self, start, end):
        start = self.audio_start(start)
        end = min(self.received_samples, end + 2400)
        parts = [chunk[max(0, start - offset):min(len(chunk), end - offset)]
                 for offset, chunk in self.history if offset < end and offset + len(chunk) > start]
        if not parts:
            raise ValueError('Speech audio is outside the bounded history')
        return start, np.concatenate(parts)

    def state(self, phase):
        self.emit(dict(type='recognition-state', sessionId=self.session_id,
                       utterance=self.utterance, phase=phase))

    def discard_turn(self, *, handoff=False):
        """Drop one unfinished turn, not the capture or the loaded recognizer.

        A VAD can split continuous game/music audio without finding real silence.
        Never send a cropped instruction or permit a stale decode/wake candidate
        from that overlong turn to become a new command after this reset.
        """
        discarded = self.utterance
        self.utterance += 1
        self.revision += 1
        self.active = False
        if not handoff:
            self.attention = not self.wake_enabled
        self.pcm = None
        self.turn_start = None
        self.start = self.received_samples
        self.current_speech_end = self.received_samples
        self.probes, self.last_probe, self.next_activity = 0, 0, 0
        self.wake_end_sample = None
        self.deferred = None
        self.history.clear()
        self.vad.reset()
        self.vad_offset = self.received_samples
        self.apply_pending_pause()
        if handoff:
            return
        self.emit(dict(type='recognition-reset', sessionId=self.session_id,
                       utterance=discarded, nextUtterance=self.utterance,
                       reason='utterance_limit'))

    def accept(self, samples, finish=False):
        pcm = np.asarray(samples, dtype=np.float32)
        if pcm.ndim != 1 or len(pcm) > 3200 or not np.isfinite(pcm).all():
            raise ValueError('Expected at most 200ms of finite mono PCM')
        with self.lock:
            if not self.alive:
                raise ValueError('Inactive recognition session')
            self.apply_pending_pause()
            pcm = np.clip(pcm, -1, 1)
            # Act on the audio up to the deadline first. A capture packet
            # can also contain the first words of the following command.
            remaining = self.release_at - self.received_samples
            if self.endpoint_delay and not self.active and not finish and 0 < remaining < len(pcm):
                self._consume(pcm[:remaining], False)
                pcm = pcm[remaining:]
            self._consume(pcm, finish)

    def _feed_detector(self, pcm):
        if not self.endpoint_delay or not len(pcm):
            self.vad.accept_waveform(pcm)
            return
        # The detector timestamps transitions within its own sample clock.
        # Avoid smearing an endpoint across a 100–200 ms transport packet.
        offset = self.received_samples - len(pcm) - self.vad_offset
        first = VAD_FRAME_SAMPLES - offset % VAD_FRAME_SAMPLES
        self.vad.accept_waveform(pcm[:first])
        for pos in range(first, len(pcm), VAD_FRAME_SAMPLES):
            self.vad.accept_waveform(pcm[pos:pos + VAD_FRAME_SAMPLES])

    def _consume(self, pcm, finish):
        # Decide with the previous packet's capture clock, before the next
        # onset can invalidate a slow final. A short pause still permits
        # continuation, even if the decoder has already returned a prefix.
        if (self.realtime and self.pcm is not None and not self.active and
                self.deferred is None and self.endpoint_ready()):
            self.seal_live_turn()
        if len(pcm):
            self.history.append((self.received_samples, pcm.copy()))
        self.received_samples += len(pcm)
        while self.history and self.history[0][0] + len(self.history[0][1]) <= self.received_samples - self.max_samples:
            self.history.popleft()
        self._feed_detector(pcm)
        if finish:
            self.vad.flush()
        active = self.vad.is_speech_detected() and not finish
        if active and self.turn_start is None:
            self.turn_start = self.audio_start(self.received_samples - len(pcm))
        if (self.turn_start is not None and (active or not self.vad.empty()) and
                self.received_samples - self.turn_start > self.max_samples):
            self.discard_turn()
            return
        if active and not self.active:
            # Overlap a deferred decoder load with real speech. Do not send
            # any audio, even a draft, until the regular endpoint rules allow it.
            if self.prefetch:
                self.prefetch()
            # Invalidate an endpoint still being decoded if the speaker resumed.
            # The next decode includes the original audio and its continuation.
            self.deferred = None
            self.revision += 1
        if active and (not self.active or self.received_samples >= self.next_activity):
            self.state('speech')
            self.next_activity = self.received_samples + 16000
        self.active = active
        completed = False
        while not self.vad.empty():
            segment = self.vad.front
            start = segment.start + self.vad_offset
            if (len(segment.samples) > self.max_samples or
                    (self.history and self.audio_start(start) < self.history[0][0])):
                self.discard_turn()
                return
            end = start + len(segment.samples)
            start, audio = self.audio(start, end)
            self.vad.pop()
            if not len(audio):
                continue
            self.current_speech_end = max(self.current_speech_end, end)
            if self.pcm is None:
                self.start, self.pcm = start, audio
                self.turn_start = start
            else:
                gap = start - (self.start + len(self.pcm))
                size = len(self.pcm) + max(0, gap) + max(0, len(audio) + min(0, gap))
                if size > self.max_samples:
                    self.discard_turn()
                    return
                self.pcm = np.concatenate((self.pcm, np.zeros(max(0, gap), dtype=np.float32), audio[max(0, -gap):]))
            if len(self.pcm) > self.max_samples:
                self.discard_turn()
                return
            completed = True
        if finish:
            self.release_at = 0
        if completed and not active:
            self.deferred = None
            self.onset_until = None
            origin = self.received_samples
            if self.endpoint_delay and not finish:
                origin -= self.silent_padding()
            self.release_at = origin + self.endpoint_delay if not finish else 0
            self.fast_at = origin + self.fast_delay if self.endpoint_delay else 0
            if self.realtime and not finish:
                self.restart_detector(pcm)
            self.revision += 1
            self.state('processing')
            # A short padded tail protects the final phoneme after VAD trimming.
            audio, offset = self.pcm, 0
            if self.live_parakeet and self.attention and self.wake_end_sample is None:
                audio, offset = live_command_audio(balance_live_onset(audio))
            self.queue.submit(self, ('final', self.utterance, self.revision,
                                     np.concatenate((audio, np.zeros(3200, dtype=np.float32))), self.start + offset))
        elif self.deferred and not active:
            self.flush_endpoint()
        elif active and not self.attention and self.pcm is None and self.probes < 3:
            segment = self.vad.current_segment
            size = len(segment.samples)
            if size >= self.probe_step and size - self.last_probe >= self.probe_step:
                start = segment.start + self.vad_offset
                audio_start, audio = self.audio(start, start + size)
                if size <= 4 * 16000 and self.queue.submit(self, ('wake', self.utterance, self.revision, audio, audio_start)):
                    self.probes += 1
                    self.last_probe = size

    def silent_padding(self):
        """Credit silence already captured beyond the detector's pause.

        After a detector-confirmed endpoint, count packet overrun even
        with steady background noise. Only a contiguous, very quiet tail
        can discount padding inside the segment. Never trim captured PCM.
        """
        limit = self.decode_pause + self.onset_grace
        quiet = 0
        for offset, chunk in reversed(self.history):
            start = max(offset, self.received_samples - limit, self.start)
            if start >= offset + len(chunk):
                break
            audio = chunk[start - offset:]
            audible = np.flatnonzero(np.abs(audio) > .002)
            if len(audible):
                quiet += len(audio) - int(audible[-1]) - 1
                break
            quiet += len(audio)
            if quiet >= limit:
                break
        detected = self.received_samples - self.current_speech_end
        return min(self.onset_grace, max(0, max(quiet, detected) - self.decode_pause))

    def short_endpoint(self, utterance, revision):
        # A late reply cannot finalize a newer clause or another utterance.
        with self.lock:
            if (self.alive and self.deferred and not self.active and
                    (utterance, revision) == (self.utterance, self.revision)):
                self.release_at = min(self.release_at, self.fast_at)
                self.flush_endpoint()

    def endpoint_ready(self):
        if not self.release_at:
            return True
        if self.received_samples < self.release_at:
            return False
        if self.endpoint_delay and self.onset_until is None:
            # Like OpenSky's pause check, listen for a returning voice before
            # committing a local decode. Only the VAD can join two clauses.
            self.onset_until = self.received_samples
            if self.recent_onset():
                self.onset_until += self.onset_grace
        return self.onset_until is None or self.received_samples >= self.onset_until

    def recent_onset(self):
        # Compare the newest 120 ms with the quiet parts of the last 400 ms
        # after speech. Use capture samples, independent of packet boundaries.
        start = max(self.current_speech_end, self.received_samples - 6400)
        parts = []
        for offset, chunk in reversed(self.history):
            if offset + len(chunk) <= start:
                break
            parts.append(chunk[max(0, start - offset):])
        if not parts:
            return False
        pcm = np.concatenate(parts[::-1])
        blocks = pcm[len(pcm) % 320:].reshape(-1, 320)
        if not len(blocks):
            return False
        floor = np.min(np.sqrt(np.mean(blocks * blocks, axis=1)))
        # A lone click or a few clipped samples must not stall a command.
        return np.count_nonzero(np.abs(pcm[-1920:]) > max(.003, 3 * floor)) >= 64

    def flush_endpoint(self):
        if self.deferred and self.endpoint_ready():
            pending, self.deferred = self.deferred, None
            self.deliver(*pending)

    def advance_turn(self):
        self.pcm = None
        self.turn_start = None
        self.recognized_speech_end = self.current_speech_end
        self.wake_end_sample = None
        self.utterance += 1
        self.revision += 1
        self.probes, self.last_probe = 0, 0

    def seal_live_turn(self):
        # A confirmed full pause is independent of decoder latency. Keep
        # exactly this final eligible, without letting it alter the new turn.
        if len(self.sealed) >= MAX_LIVE_FINALS:
            stale = next(iter(self.sealed))
            del self.sealed[stale]
            self.emit(dict(type='transcript', sessionId=self.session_id, utterance=stale[0],
                           final=True, text='', liveBacklog=True))
        self.sealed[self.utterance, self.revision] = None
        self.advance_turn()

    def deliver(self, job, result, elapsed):
        kind, utterance, revision, pcm, audio_start = job
        text = result['text']
        with self.lock:
            if not self.alive:
                return
            if kind == 'final' and (utterance, revision) in self.sealed:
                del self.sealed[utterance, revision]
                self.publish_final(utterance, pcm, result, elapsed)
                return
            if utterance != self.utterance or revision != self.revision:
                return
            if kind == 'wake':
                if self.active and not self.attention and text:
                    # Internal wake matching only; never preview or submit these words.
                    self.emit(dict(type='wake-candidate', sessionId=self.session_id,
                                   utterance=utterance, text=text,
                                   boundaries=[{**word, 'startSample': audio_start + word['startSample'], 'endSample': audio_start + word['endSample']}
                                               for word in result.get('boundaries', [])][:64]))
                return
            if self.active:
                return
            if not self.endpoint_ready():
                self.deferred = (job, result, elapsed)
                self.emit(dict(type='endpoint', sessionId=self.session_id, utterance=utterance,
                               revision=revision, text=text))
                return
            if self.wake_end_sample is not None:
                result = remove_wake_prefix(result, self.wake_end_sample - audio_start)
            self.advance_turn()
            self.publish_final(utterance, pcm, result, elapsed)

    def publish_final(self, utterance, pcm, result, elapsed):
        self.emit(dict(type='transcript', sessionId=self.session_id, utterance=utterance,
                       final=True, text=result['text'], audioSeconds=round(len(pcm) / 16000, 3),
                       prefixRemoved=bool(result.get('prefixRemoved')),
                       recognitionMs=round(elapsed, 2),
                       **({'liveRetry': True} if result.get('liveRetry') else {})))

    def set_attention(self, active, *, utterance=None, wake_end_sample=None):
        if type(active) is not bool:
            raise ValueError('Invalid attention state')
        with self.lock:
            self.attention = active
            if not active:
                self.wake_end_sample = None
            elif utterance == self.utterance and wake_end_sample is not None:
                if type(wake_end_sample) is not int or not 0 < wake_end_sample <= self.received_samples:
                    raise ValueError('Invalid wake audio boundary')
                self.wake_end_sample = wake_end_sample

    def stop(self):
        with self.lock:
            self.alive = False
            self.sealed.clear()
            self.pcm = None
            self.deferred = None
            self.history.clear()
            self.pending_vad = None
            self.vad.reset()


class RecognitionQueue:
    """One decode at a time; finals supersede pending wake probes."""
    def __init__(self, recognizer, emit, *, reload_recognizer=None, idle_seconds=45):
        self.recognizer, self.emit = recognizer, emit
        self.reload_recognizer = reload_recognizer
        self.idle_seconds = idle_seconds
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='capri-asr')
        self.lock = threading.RLock()
        self.model_lock = threading.Lock()
        self.warming = False
        self.futures = {}
        self.closed = False
        self.idle_timer = None
        self.schedule_idle()

    def cancel_idle(self):
        if self.idle_timer is not None:
            self.idle_timer.cancel()
            self.idle_timer = None

    def schedule_idle(self):
        # Called under the queue lock, or before the queue is exposed to the worker.
        if self.closed or self.futures or self.recognizer is None or not self.reload_recognizer or self.idle_seconds <= 0:
            return
        self.cancel_idle()

        def release():
            with self.lock:
                if self.idle_timer is timer and not self.futures and not self.closed:
                    self.executor.submit(self._release_decoder, timer)

        timer = self.idle_timer = threading.Timer(self.idle_seconds, release)
        timer.daemon = True
        timer.start()

    def _release_decoder(self, timer=None):
        # Load, run and release native models in order. Never free a busy
        # decoder, or hold the audio capture lock while releasing GPU memory.
        with self.lock:
            if timer and (self.idle_timer is not timer or self.futures or self.closed):
                return
            self.idle_timer = None
            decoder, self.recognizer = self.recognizer, None
        close = getattr(decoder, 'close', None)
        if close:
            close()

    def set_idle_unload(self, enabled, seconds=45):
        if type(seconds) is not int or not 1 <= seconds <= 3600:
            raise ValueError('Invalid idle timeout')
        with self.lock:
            self.idle_seconds = seconds if enabled else 0
            self.cancel_idle()
            self.schedule_idle()

    def get_recognizer(self):
        with self.model_lock:
            if self.recognizer is None:
                self.recognizer = self.reload_recognizer()
            return self.recognizer

    def warm(self):
        with self.lock:
            if self.closed:
                return
            self.cancel_idle()
        try:
            self.get_recognizer()
        finally:
            with self.lock:
                self.schedule_idle()

    def prefetch(self):
        """One speculative load on the existing serial decoder, never on the VAD thread."""
        with self.lock:
            if self.closed or not self.reload_recognizer or self.warming or self.futures:
                return
            if self.recognizer is not None:
                self.schedule_idle()
                return
            self.warming = True
            self.executor.submit(self._prefetch)

    def _prefetch(self):
        try:
            self.warm()
        except Exception:
            # A real decode retries loading and reports errors only if the
            # utterance is still current. Never log recognizer paths here.
            pass
        finally:
            with self.lock:
                self.warming = False

    def submit(self, session, job):
        kind = job[0]
        key = job[1:3]

        def valid():
            return session.alive and (key == (session.utterance, session.revision) or
                                      key in session.sealed)

        def decode():
            with session.lock:
                if not valid():
                    return
                audio = job[3]
                addressed = session.attention
                voice_command = (kind == 'final' and addressed and getattr(session, 'realtime', False)
                                 and session.wake_end_sample is None)
                live = kind == 'final' and session.live_parakeet and addressed and session.wake_end_sample is None
            started = time.perf_counter()
            if len(audio):
                options = {'wake': kind == 'wake', 'addressed': addressed}
                if session.wake_character == 'johnny':
                    options['wake_character'] = 'johnny'
                recognizer = self.get_recognizer()
                live_decode = getattr(recognizer, 'recognize_live', None) if voice_command else None
                recognize = live_decode or recognizer.recognize
                gain = live_speech_gain(audio) if live else None
                # Normalize only the decoder input, never the VAD history,
                # wake probes or timing. Preserve every soft leading word.
                samples = audio * gain if gain and gain > 1 else audio
                result = recognize(samples, **options)
                # Both live TDT decoders supply timing for skipped speech.
                blank = not result['text'].strip()
                if (live or live_decode) and (blank or result.get('boundaries')):
                    def current():
                        with session.lock:
                            return (valid() and session.attention and
                                    (not session.active or key in session.sealed) and
                                    session.wake_end_sample is None)
                    if live and result.get('alignmentHole'):
                        result = recover_collapsed(samples, result, lambda pcm: recognize(pcm, **options),
                                                   lambda: current() and key == (session.utterance, session.revision))
                    elif result['text'].strip() and current():
                        result = recover_live_gap(samples, result,
                                                  lambda pcm: recognize(pcm, **options), current)
                    retry = retry_live_audio(audio, gain) if blank and current() else None
                    if retry is not None:
                        candidate = recognize(retry, **options)
                        # A short TDT utterance can be blank at two closely
                        # spaced alignments. Try one independent half-frame
                        # shift only for speech that still has no transcript.
                        # Do not delay a newer utterance or vote over real words.
                        if (not candidate['text'].strip() and len(audio) <= 64000 and
                                current()):
                            with session.lock:
                                latest = key == (session.utterance, session.revision)
                            if latest:
                                shifted = np.pad(retry, (640, 0))
                                candidate = recognize(shifted, **options)
                        # Reframing invalidates word offsets. Live commands never
                        # strip a wake prefix and only consume the final text.
                        result = dict(text=candidate['text'], boundaries=[], liveRetry=True)
            else:
                result = {'text': ''}
            session.deliver(job, result, (time.perf_counter() - started) * 1000)

        with self.lock:
            if self.closed or (kind == 'wake' and self.futures):
                return False
            # Only superseded revisions may be cancelled. Sealed commands
            # still decode in capture order on this single worker.
            for future, (owner, previous) in list(self.futures.items()):
                if owner is session and previous in session.sealed:
                    continue
                if future.cancel() or future.done():
                    self.futures.pop(future, None)
            if len(self.futures) >= MAX_LIVE_FINALS + 2:
                raise ValueError('Recognition queue is full')
            self.cancel_idle()
            future = self.executor.submit(decode)
            self.futures[future] = (session, key)

        def completed(done):
            with self.lock:
                self.futures.pop(done, None)
                self.schedule_idle()
            if done.cancelled():
                return
            try:
                done.result()
            except Exception:
                with session.lock:
                    if valid():
                        self.emit(dict(type='recognition-error', sessionId=session.session_id,
                                       code='recognition_failed'))
        future.add_done_callback(completed)
        return True

    def stop(self, session):
        if session is None:
            return
        session.stop()
        with self.lock:
            queued = [future for future, (owner, _) in self.futures.items() if owner is session]
        for future in queued:
            future.cancel()

    def close(self):
        with self.lock:
            if self.closed:
                return
            self.closed = True
            self.cancel_idle()
            sessions = [owner for owner, _ in self.futures.values()]
        for session in sessions:
            self.stop(session)
        # stop() cancelled queued speech. Drain a running load/decode first.
        self.executor.submit(self._release_decoder)
        self.executor.shutdown(wait=False)

"""Private, bounded streaming rhythm estimation using NumPy only.

Positive spectral flux and onset correlation are standard beat-tracking
building blocks (https://librosa.org/doc/0.11.0/generated/librosa.beat.beat_track.html).
This independent implementation retains scalar novelty, not an audio recording.
Tempo is an estimate, not musical metre: genuinely ambiguous rhythms stay unknown.
"""

from collections import deque

import numpy as np


UNKNOWN = {"tempo": 0.0, "tempoConfidence": 0.0, "beatPhase": 0.0}
SOFT_ATTACK_SMOOTHING = np.hanning(11) / 5
PULSE_GRID_SMOOTHING = np.hanning(7) / 3


class TempoTracker:
    SAMPLE_RATE = 16000
    FFT_SIZE = 512
    HOP = 160
    HISTORY_FRAMES = 1200

    def __init__(self):
        self.window = np.hanning(self.FFT_SIZE).astype(np.float32)
        self.reset()

    def reset(self):
        self.samples = np.empty(0, dtype=np.float32)
        self.onsets = deque(maxlen=self.HISTORY_FRAMES)
        self.bass_onsets = deque(maxlen=self.HISTORY_FRAMES)
        self.soft_onsets = deque(maxlen=self.HISTORY_FRAMES)
        self.times = deque(maxlen=self.HISTORY_FRAMES)
        self.previous = None
        self.sample_count = 0
        self.nonmusic = 0
        self.locked = None
        self.candidate = None
        self.candidate_count = 0
        self.soft_candidate = None
        self.soft_candidate_count = 0

    def accept(self, samples):
        """Consume one contiguous PCM block; the caller resets on sequence gaps."""
        value = np.asarray(samples, dtype=np.float32)
        if value.ndim != 1 or not 0 < value.size <= self.SAMPLE_RATE:
            raise ValueError("Invalid tempo samples")
        if not np.isfinite(value).all():
            raise ValueError("Invalid tempo samples")
        start = self.sample_count - self.samples.size
        self.sample_count += value.size
        audio = np.concatenate((self.samples, np.clip(value, -1.0, 1.0)))
        if audio.size < self.FFT_SIZE:
            self.samples = audio
            return
        frames = np.lib.stride_tricks.sliding_window_view(audio, self.FFT_SIZE)[
            :: self.HOP
        ]
        # Preserve attack amplitude: heavy logarithmic compression makes quiet
        # offbeats indistinguishable from the beat and creates octave ambiguity.
        spectra = np.abs(np.fft.rfft(frames * self.window, axis=-1))[:, 1:241]
        previous = np.vstack(
            (spectra[0] if self.previous is None else self.previous, spectra[:-1])
        )
        difference = np.maximum(spectra - previous, 0.0)
        # Average frequency bands separately: otherwise a broadband backbeat
        # snare overwhelms a narrow bass kick and every second beat wins.
        novelty = (
            0.45 * difference[:, :8].mean(axis=1)
            + 0.35 * difference[:, 8:64].mean(axis=1)
            + 0.20 * difference[:, 64:].mean(axis=1)
        )
        self.bass_onsets.extend(difference[:, :5].mean(axis=1))
        # Compress amplitude in a separate envelope so piano note changes and
        # quiet attacks are visible without sacrificing accents in the main path.
        soft_difference = np.log1p(difference / (0.125 + previous))
        self.soft_onsets.extend(
            0.45 * soft_difference[:, :8].mean(axis=1)
            + 0.35 * soft_difference[:, 8:64].mean(axis=1)
            + 0.20 * soft_difference[:, 64:].mean(axis=1)
        )
        self.previous = spectra[-1].copy()
        for index, flux in enumerate(novelty):
            self.onsets.append(float(flux))
            # FFT centres locate attacks; phase below is advanced to packet END.
            self.times.append((start + index * self.HOP + 256) / self.SAMPLE_RATE)
        self.samples = audio[len(frames) * self.HOP :].copy()

    @staticmethod
    def _correlation(envelope, lag):
        shift = int(round(lag))
        if shift < 1 or shift * 3 >= envelope.size:
            return 0.0
        left, right = envelope[:-shift], envelope[shift:]
        denominator = float(np.linalg.norm(left) * np.linalg.norm(right))
        return float(np.dot(left, right) / denominator) if denominator > 1e-12 else 0.0

    @staticmethod
    def _phase(times, weights, period):
        # A first-harmonic vector cancels valid beats against equally strong
        # offbeats. Locate a supported pulse grid instead; no synthetic beat is
        # inserted into a gap in the observed onset envelope.
        phases = (times / period) % 1.0
        grid = np.arange(64, dtype=np.float64) / 64
        distance = (phases[None, :] - grid[:, None] + 0.5) % 1.0 - 0.5
        kernels = np.exp(-0.5 * (distance / 0.075) ** 2)
        support = kernels @ weights / np.sum(weights)
        best = int(np.argmax(support))
        local_weights = kernels[best] * weights
        vector = np.sum(np.exp(2j * np.pi * phases) * local_weights)
        offset = float(np.angle(vector) / (2 * np.pi))
        return offset, float(support[best])

    @staticmethod
    def _envelope(raw):
        baseline = np.convolve(
            np.pad(raw, (10, 10), mode="edge"), np.ones(21) / 21, "valid"
        )
        return np.maximum(raw - baseline, 0.0)

    def _soft_tempo(self):
        """A slow pulse can be supported by note entrances even without drums."""
        raw = np.asarray(self.soft_onsets, dtype=np.float64)
        times = np.asarray(self.times, dtype=np.float64)
        envelope = np.convolve(self._envelope(raw), SOFT_ATTACK_SMOOTHING, "same")
        peak = float(np.max(envelope))
        peaks = np.flatnonzero(
            (envelope[1:-1] >= envelope[:-2])
            & (envelope[1:-1] > envelope[2:])
            & (envelope[1:-1] >= peak * 0.17)
        ) + 1
        best = None
        if peak >= 0.005 and peaks.size >= 5:
            centred = envelope - float(np.mean(envelope))
            end = self.sample_count / self.SAMPLE_RATE
            weights = envelope[peaks]
            for lag in range(55, 151):
                direct = self._correlation(centred, lag)
                period = lag / 100
                if direct < 0.135 or end - times[peaks[-1]] > 2.2 * period:
                    continue
                offset, coherence = self._phase(times[peaks], weights, period)
                if coherence < 0.50:
                    continue
                score = 0.63 * direct + 0.37 * coherence
                if best is None or score > best[0]:
                    best = score, period, offset
        if best is None:
            self.soft_candidate = None
            self.soft_candidate_count = 0
            return dict(UNKNOWN)
        score, period, offset = best
        faster_offset = self._soft_octave(period, offset)
        if faster_offset is not None:
            period /= 2
            offset = faster_offset
        bpm = 60 / period
        if self.soft_candidate is not None and abs(bpm / self.soft_candidate - 1) < 0.035:
            self.soft_candidate_count += 1
        else:
            self.soft_candidate_count = 1
        self.soft_candidate = bpm
        if self.soft_candidate_count < 3:
            return dict(UNKNOWN)
        self.locked = bpm
        # Correlation is weaker on legato recordings. Require phase support
        # in each window and agreement on tempo across three windows.
        return {
            "tempo": round(bpm, 3),
            "tempoConfidence": round(min(1.0, 0.45 + score - 0.27), 6),
            "beatPhase": min(0.999999, round((end / period - offset) % 1.0, 6)),
        }

    def estimate(self, music=True, retain_history=False):
        """Return bounded BPM/confidence and beat phase at the latest packet end.

        The classifier owns music-vs-speech gating. Three rejected classification
        windows clear prewarming so earlier tracks cannot animate later speech.
        """
        if not music:
            if retain_history:
                self.nonmusic = 0
                self.soft_candidate = None
                self.soft_candidate_count = 0
                return dict(UNKNOWN)
            self.nonmusic += 1
            if self.nonmusic >= 3:
                self.reset()
                self.nonmusic = 3
            return dict(UNKNOWN)
        self.nonmusic = 0
        # Do not impose a 5.5-second delay on every tempo. The correlation
        # already requires at least three periods, five attacks, sufficient
        # confidence and two agreeing estimates. Slow/ambiguous music still
        # waits for evidence; a clear faster beat can lock earlier.
        if len(self.onsets) < 300:
            return dict(UNKNOWN)
        pulse = self._percussive_pulse(self.onsets)
        if pulse is None:
            # A steady kick may survive vocals or other loud transients.
            pulse = self._percussive_pulse(self.bass_onsets, bass_only=True)
        elif pulse[0] <= 120.5:
            faster = self._percussive_pulse(
                self.bass_onsets, bass_only=True, expected_bpm=min(240.0, pulse[0] * 2)
            )
            if faster is not None and self._supports_faster_beat(pulse, faster):
                pulse = faster
        result = self._lock_pulse(*pulse) if pulse else dict(UNKNOWN)
        if result["tempo"]:
            self.soft_candidate = None
            self.soft_candidate_count = 0
            return result
        return self._soft_tempo() if len(self.onsets) >= 500 else result

    @staticmethod
    def _pulse_grids_align(slow_period, slow_offset, period, fast_offset, stamps):
        midpoint = float(np.mean(stamps))
        slow_beat = slow_period * (round(midpoint / slow_period - slow_offset) + slow_offset)
        return abs((slow_beat / period - fast_offset + 0.5) % 1 - 0.5) <= 0.22

    @staticmethod
    def _balanced_pulse(stamps, weights, period, offset, balance):
        positions = stamps / period - offset
        nearest = np.rint(positions).astype(np.int64)
        on_grid = np.abs(positions - nearest) <= 0.15
        grid = np.zeros(int(nearest.max() - nearest.min()) + 1)
        np.maximum.at(grid, nearest[on_grid] - nearest.min(), weights[on_grid])
        even, odd = grid[::2], grid[1::2]
        if min(np.count_nonzero(even), np.count_nonzero(odd)) < 3:
            return False
        even_power, odd_power = float(np.mean(even)), float(np.mean(odd))
        return min(even_power, odd_power) >= balance * max(even_power, odd_power)

    def _soft_octave(self, slow_period, slow_offset):
        # A long accent cycle can dominate autocorrelation even when quieter
        # note changes fill in both halves. Measure the faster grid on the
        # amplitude-compressed envelope and require sustained phase support.
        period = slow_period / 2
        raw = np.asarray(self.soft_onsets, dtype=np.float64)
        stamps = np.asarray(self.times, dtype=np.float64)
        envelope = np.convolve(self._envelope(raw), PULSE_GRID_SMOOTHING, "same")
        peak = float(np.max(envelope))
        if peak < 0.005 or self._correlation(envelope - np.mean(envelope), period * 100) < 0.29:
            return None
        peaks = np.flatnonzero(
            (envelope[1:-1] >= envelope[:-2])
            & (envelope[1:-1] > envelope[2:])
            & (envelope[1:-1] >= peak * 0.16)
        ) + 1
        if peaks.size < 10:
            return None
        times, weights = stamps[peaks], envelope[peaks]
        offset, coherence = self._phase(times, weights, period)
        _, slow_coherence = self._phase(times, weights, slow_period)
        if (
            coherence >= max(0.65, slow_coherence + 0.16)
            and self._pulse_grids_align(slow_period, slow_offset, period, offset, times)
            and self._balanced_pulse(times, weights, period, offset, 0.48)
        ):
            # Only correct a pulse hidden by large raw accents here. Comparable
            # uncompressed attacks can be evenly played subdivisions (such as
            # alternating guitar strums), which do not establish a faster beat.
            accents = np.convolve(
                self._envelope(np.asarray(self.onsets, dtype=np.float64)),
                PULSE_GRID_SMOOTHING,
                "same",
            )
            if not self._balanced_pulse(stamps, accents, period, offset, 0.39):
                return offset
        return None

    def _supports_faster_beat(self, slower, faster):
        slow_bpm, _, slow_times, slow_weights = slower
        fast_bpm, confidence, fast_times, fast_weights = faster
        if confidence < 0.72 or abs(fast_bpm / (2 * slow_bpm) - 1) > 0.035:
            return False
        period = 60 / fast_bpm
        fast_offset, _ = self._phase(fast_times, fast_weights, period)
        slow_period = 60 / slow_bpm
        slow_offset, _ = self._phase(slow_times, slow_weights, slow_period)
        # A single loud offbeat or a subdividing hi-hat is insufficient. The
        # bass envelope must repeatedly land on both halves of the slower grid.
        return self._pulse_grids_align(slow_period, slow_offset, period, fast_offset, fast_times) and (
            self._balanced_pulse(fast_times, fast_weights, period, fast_offset, 0.55)
        )

    def _percussive_pulse(self, onsets, *, bass_only=False, expected_bpm=None):
        # Eight seconds responds to track changes; the soft path uses up to
        # twelve seconds to estimate longer periods from sparse note entrances.
        raw = np.asarray(onsets, dtype=np.float64)[-800:]
        times = np.asarray(self.times, dtype=np.float64)[-800:]
        envelope = self._envelope(raw)
        envelope = np.convolve(envelope, [0.25, 0.5, 0.25], "same")
        peak = float(np.max(envelope))
        if peak < 0.005:
            return None
        peaks = np.flatnonzero(
            (envelope[1:-1] >= envelope[:-2])
            & (envelope[1:-1] > envelope[2:])
            & (envelope[1:-1] >= peak * 0.18)
        ) + 1
        if peaks.size < 5:
            return None
        centred = envelope - float(np.mean(envelope))
        first, last = 25, 150
        if expected_bpm is not None:
            expected_lag = 6000 / expected_bpm
            width = max(2, round(expected_lag * 0.035) + 1)
            first = max(first, round(expected_lag) - width)
            last = min(last, round(expected_lag) + width)
        correlations = np.array([self._correlation(centred, lag) for lag in range(first, last + 1)])
        candidates = []
        for index, direct in enumerate(correlations):
            if direct < 0.35:
                continue
            if index and direct < correlations[index - 1]:
                continue
            if index + 1 < len(correlations) and direct < correlations[index + 1]:
                continue
            lag = float(index + first)
            if 0 < index < len(correlations) - 1:
                a, b, c = correlations[index - 1 : index + 2]
                denominator = a - 2 * b + c
                if denominator < -1e-9:
                    lag += float(np.clip(0.5 * (a - c) / denominator, -0.5, 0.5))
            support = 0.0
            weight = 0.0
            for multiplier, strength in [(1, 0.6), (2, 0.25), (3, 0.15)]:
                if lag * multiplier * 3 < centred.size:
                    support += (
                        max(0, self._correlation(centred, lag * multiplier)) * strength
                    )
                    weight += strength
            _, phase_support = self._phase(
                times[peaks], envelope[peaks], lag / 100.0
            )
            # Long-lag correlations can win by chance under small timing jitter.
            # A real beat also places attacks on one grid; a spurious third-time
            # candidate spreads the same attacks over three phase positions.
            score = (
                support / max(weight, 1e-9)
                - 0.065 * lag / 150
                + 0.4 * phase_support
            )
            candidates.append((score, lag, float(direct)))
        if not candidates:
            return None
        candidates.sort(reverse=True)
        score, lag, direct = candidates[0]
        # A period with the same evidence but twice the length is not an extra
        # beat. Prefer the primitive period, while preserving alternating accents.
        for option in candidates[1:]:
            ratio = lag / option[1]
            if abs(ratio - round(ratio)) < 0.045 and 1.8 < ratio < 4.2:
                if option[0] >= score - 0.08 and option[2] >= direct * 0.86:
                    score, lag, direct = option
        bpm = float(np.clip(6000.0 / lag, 40.0, 240.0))
        if self.locked is not None and expected_bpm is None:
            ratio = bpm / self.locked
            if abs(ratio - 2) < 0.06 or abs(ratio - 0.5) < 0.025:
                old_lag = 6000 / self.locked
                old = self._correlation(centred, old_lag)
                _, old_phase = self._phase(
                    times[peaks], envelope[peaks], old_lag / 100.0
                )
                _, new_phase = self._phase(
                    times[peaks], envelope[peaks], lag / 100.0
                )
                if old >= direct * 0.88 and old_phase >= max(0.35, new_phase * 0.85):
                    bpm, lag, direct = self.locked, old_lag, old
        period = lag / 100.0
        weights = envelope[peaks]
        _, coherence = self._phase(times[peaks], weights, period)
        confidence = float(np.clip(0.65 * direct + 0.35 * coherence, 0.0, 1.0))
        if coherence < (0.50 if bass_only else 0.35) or confidence < (
            0.60 if bass_only else 0.53
        ):
            return None
        if self.sample_count / self.SAMPLE_RATE - times[peaks[-1]] > period * 2.2:
            return None
        return bpm, confidence, times[peaks], weights

    def _lock_pulse(self, bpm, confidence, times, weights):
        if self.candidate is not None and abs(bpm / self.candidate - 1) < 0.035:
            self.candidate_count += 1
        else:
            self.candidate_count = 1
        self.candidate = bpm
        if self.candidate_count < 2:
            return dict(UNKNOWN)
        if self.locked is not None and abs(bpm / self.locked - 1) < 0.025:
            bpm = self.locked * 0.6 + bpm * 0.4
        self.locked = bpm
        # Recompute phase after any small tempo smoothing, avoiding a phase jump
        # caused solely by expressing the old period with the smoothed BPM.
        period = 60.0 / bpm
        beat_offset, _ = self._phase(times, weights, period)
        phase = (self.sample_count / self.SAMPLE_RATE / period - beat_offset) % 1.0
        return {
            "tempo": round(bpm, 3),
            "tempoConfidence": round(confidence, 6),
            "beatPhase": min(0.999999, round(phase, 6)),
        }

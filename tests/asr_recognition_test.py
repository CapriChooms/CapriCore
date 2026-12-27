import threading
import time
import unittest
from types import SimpleNamespace

import numpy as np

from integrations.asr_runtime.recognition import RecognitionSession, RecognitionQueue, live_command_audio
from integrations.asr_runtime.model import SpeechDetector, settings, validate_pause
from integrations.asr_runtime.alignment import word_boundaries, remove_wake_prefix


class VAD:
    def __init__(self):
        self.active, self.segments = False, []
        self.current_segment = SimpleNamespace(start=0, samples=np.ones(16000, dtype=np.float32))
    def accept_waveform(self, pcm):
        pass
    def is_speech_detected(self):
        return self.active
    def empty(self):
        return not self.segments
    @property
    def front(self):
        return self.segments[0]
    def pop(self):
        self.segments.pop(0)
    def flush(self):
        self.active = False
    def reset(self):
        self.active = False
        self.segments.clear()


class RecognitionTests(unittest.TestCase):
    def test_quiet_first_syllable_is_balanced_without_boosting_background_or_later_words(self):
        from integrations.asr_runtime.recognition import balance_live_onset
        audio = np.zeros(30000, dtype=np.float32)
        audio[19200:27000] = .2
        self.assertIs(balance_live_onset(audio), audio)
        audio[:19200] = .001
        self.assertIs(balance_live_onset(audio), audio)
        audio[:19200] = 0
        audio[15040:16320] = .0006
        original = audio.copy()
        balanced = balance_live_onset(audio)
        self.assertGreater(balanced[15500], audio[15500])
        np.testing.assert_array_equal(balanced[19200:], audio[19200:])
        np.testing.assert_array_equal(audio, original)
        audio[15040:16320] = .012
        self.assertIs(balance_live_onset(audio), audio)

    def test_quiet_prefix_requires_signal_and_consistent_aligned_decodes(self):
        from integrations.asr_runtime.recognition import recover_live_gap
        audio = np.zeros(30000, dtype=np.float32)
        audio[17000:24000] = .12
        first = dict(text='Editor.', boundaries=[dict(startSample=16640, endSample=24000)])
        alt = dict(text='Close editor.', boundaries=[dict(startSample=6000, endSample=15000),
                                                     dict(startSample=17920, endSample=25000)])
        def run(*candidates):
            replies = iter(candidates)
            return recover_live_gap(audio, first, lambda _: next(replies), lambda: True)
        self.assertIs(run(), first)
        audio[:16000] = .002
        self.assertIs(run(), first)
        audio[:16000] = 0
        audio[2000:5500] = .05
        self.assertIs(run(), first)
        audio[:16000] = 0
        audio[10000:13600] = .0007
        original = audio.copy()
        self.assertIs(run(alt, dict(alt, text='Open editor.')), first)
        self.assertIs(run(dict(alt, text='Close browser.')), first)
        self.assertIs(run(dict(alt, boundaries=[alt['boundaries'][0],
                                               dict(startSample=21000, endSample=25000)])), first)
        self.assertEqual(run(alt, alt)['text'], alt['text'])
        np.testing.assert_array_equal(audio, original)
        self.assertIs(recover_live_gap(audio, first, self.fail, lambda: False), first)

    def test_only_confirmed_missing_words_inside_a_voiced_gap_are_recovered(self):
        from integrations.asr_runtime.recognition import recover_live_gap
        audio = np.zeros(30000, dtype=np.float32)
        def result(text, spans):
            return dict(text=text, boundaries=[dict(startSample=a, endSample=b) for a,b in spans])
        first = result('Click button.', [(0, 10240), (16640, 26880)])
        alt = result('Click the play button.', [(0, 8960), (8960, 11520), (11520, 17920), (17920, 29440)])
        def run(*candidates):
            replies = iter(candidates)
            return recover_live_gap(audio, first, lambda _: next(replies), lambda: True)
        self.assertIs(run(), first)
        audio[11000:16000] = .12
        self.assertIs(run(alt, first), first)
        self.assertIs(run(dict(alt, text='Delete the play button.')), first)
        self.assertEqual(run(alt, alt)['text'], alt['text'])
        self.assertIs(recover_live_gap(audio, first, self.fail, lambda: False), first)

    def test_only_blank_live_tdt_speech_retries_once_and_emits_one_final(self):
        for live, v3, first, retries in ((True, True, '', 1), (False, True, '', 0),
                                        (True, False, '', 0), (True, True, 'first', 0)):
            calls = []

            def decode(pcm):
                calls.append(pcm)
                return first if len(calls) == 1 else 'recovered'

            session, vad, queue, events = self.fixture(decode)
            session.greedy_v3 = v3
            session.configure_pause(vad, .7, realtime=live)
            self.endpoint(session, vad, start=8000, value=.01)
            queue.executor.submit(lambda: None).result(timeout=2)
            final = [event for event in events if event['type'] == 'transcript']
            self.assertEqual(len(calls), 1 + retries)
            self.assertEqual(len(final), 1)
            self.assertEqual(final[0].get('liveRetry', False), bool(retries))
            self.assertEqual(final[0]['text'], 'recovered' if retries else first)

    def test_live_empty_retry_can_change_frame_phase_once_without_repeating_the_command(self):
        for recovered in ('Open the window', ''):
            calls = []

            def decode(pcm):
                calls.append(pcm)
                return recovered if len(calls) == 3 else ''

            session, vad, queue, events = self.fixture(decode)
            session.greedy_v3 = True
            session.configure_pause(vad, .7, realtime=True)
            self.endpoint(session, vad, start=8000, value=.01)
            queue.executor.submit(lambda: None).result(timeout=2)
            self.assertEqual(len(calls), 3)
            np.testing.assert_array_equal(calls[2][640:], calls[1])
            final = [event for event in events if event['type'] == 'transcript']
            self.assertEqual([event['text'] for event in final], [recovered])

    def test_blank_retry_keeps_quiet_onset_and_internal_pauses_but_trims_external_silence(self):
        from integrations.asr_runtime.recognition import retry_live_audio
        pcm = np.zeros(64000, dtype=np.float32)
        pcm[12000:12500] = .002
        pcm[16500:22000] = .4
        pcm[30000:33000] = .45
        retry = retry_live_audio(pcm)
        self.assertEqual(len(retry), 3840 + 21000 + 6400)
        np.testing.assert_array_equal(retry[3840:3840+21000], pcm[12000:33000])

    def test_live_retry_rejects_flat_noise_and_transients(self):
        from integrations.asr_runtime.recognition import retry_live_audio
        pcm = np.full(16000, .01, dtype=np.float32)
        self.assertIsNone(retry_live_audio(pcm))
        pcm[:160] = .2
        self.assertIsNone(retry_live_audio(pcm))

    def test_quiet_live_command_has_gain_before_first_decode_without_touching_history(self):
        calls = []
        def decode(pcm):
            calls.append(pcm.copy())
            return 'test'
        session, vad, queue, events = self.fixture(decode)
        session.greedy_v3 = True
        session.configure_pause(vad, .7, realtime=True)
        self.endpoint(session, vad, start=8000, value=.01)
        queue.executor.submit(lambda: None).result(timeout=2)
        self.assertEqual(len(calls), 1)
        self.assertAlmostEqual(float(np.max(calls[0])), .2)
        self.assertEqual(len(calls[0]), 8000 + 3200 + 3200)
        self.assertEqual([e['text'] for e in events if e['type'] == 'transcript'], ['test'])

    def test_decoder_padding_never_qualifies_flat_noise_for_gain_or_retry(self):
        from integrations.asr_runtime.recognition import live_speech_gain, retry_live_audio
        pcm = np.pad(np.full(10000, .01, dtype=np.float32), (0, 3200))
        self.assertIsNone(live_speech_gain(pcm))
        self.assertIsNone(retry_live_audio(pcm))
        pcm[3000:6000] = .4
        retry = retry_live_audio(pcm)
        np.testing.assert_array_equal(retry[640:640+10000], pcm[:10000])

    def test_a_new_revision_suppresses_a_late_live_recovery(self):
        started, release = threading.Event(), threading.Event()
        calls = []

        def decode(pcm):
            calls.append(pcm)
            if len(calls) == 1:
                return ''
            started.set()
            release.wait(2)
            return 'old command'

        session, vad, queue, events = self.fixture(decode)
        session.greedy_v3 = True
        session.configure_pause(vad, .7, realtime=True)
        self.endpoint(session, vad, start=8000)
        self.assertTrue(started.wait(2))
        with session.lock:
            session.revision += 1
        release.set()
        queue.executor.submit(lambda: None).result(timeout=2)
        self.assertFalse(any(event['type'] == 'transcript' for event in events))

    def test_only_current_live_endpoint_can_finalize_early_and_only_once(self):
        events, jobs = [], []
        vad = VAD()
        session = RecognitionSession(vad, 'mic', dict(maxUtteranceSeconds=30, vad=dict(wakeProbeSeconds=.8)),
                                     SimpleNamespace(submit=lambda _, job: jobs.append(job)), events.append)
        session.configure_pause(vad, .9, realtime=True, decode_pause=SpeechDetector.live_decode_pause)
        chunk = np.ones(1600, dtype=np.float32)
        quiet = np.zeros_like(chunk)

        def segment(text):
            vad.active = True
            session.accept(chunk)
            vad.active = False
            vad.segments.append(SimpleNamespace(start=session.received_samples - session.vad_offset - len(chunk),
                                                samples=chunk))
            session.accept(quiet)
            job = jobs.pop()
            session.deliver(job, {'text': text}, 60)
            return job[1:3]

        first = segment('Open')
        self.assertEqual(events[-1]['type'], 'endpoint')
        second = segment('Open mail')
        session.short_endpoint(*first)
        session.accept(quiet)
        self.assertFalse(any(e['type'] == 'transcript' for e in events))
        session.short_endpoint(*second)
        self.assertEqual(events[-1]['type'], 'endpoint')
        session.accept(quiet)
        session.short_endpoint(*second)
        segment('Review the totals and explain the changes')
        for _ in range(7):
            session.accept(quiet)
        segment('A final phrase')
        session.accept(quiet, finish=True)
        self.assertEqual([e['text'] for e in events if e['type'] == 'transcript'],
                         ['Open mail', 'Review the totals and explain the changes', 'A final phrase'])

    def adaptive_boundary(self, prefix, *, fast=True, late=False):
        events, jobs, vad = [], [], VAD()
        session = RecognitionSession(vad, 'mic', dict(maxUtteranceSeconds=30,
                                     vad=dict(wakeProbeSeconds=.8, minSpeechSeconds=.12)),
                                     SimpleNamespace(submit=lambda _, job: jobs.append(job)),
                                     events.append)
        session.configure_pause(vad, .7, realtime=True, decode_pause=SpeechDetector.live_decode_pause)
        self.endpoint(session, vad)
        job = jobs.pop()
        if not late:
            session.deliver(job, {'text': prefix}, 60)
            if fast:
                session.short_endpoint(*job[1:3])
        # Leave one 100 ms packet straddling the fast or normal deadline.
        for _ in range(1 if fast else 4):
            session.accept(np.zeros(1600))
        return session, vad, events, jobs, job

    def test_capture_silence_already_seen_counts_towards_the_endpoint(self):
        for fast, pause in ((True, .45), (False, .7)):
            for packet in (320, 800, 1600, 3200):
                with self.subTest(fast=fast, packet=packet):
                    vad, jobs, events = VAD(), [], []
                    session = RecognitionSession(vad, 'mic', dict(maxUtteranceSeconds=30,
                        vad=dict(wakeProbeSeconds=.8)), SimpleNamespace(submit=lambda _, job: jobs.append(job)),
                        events.append)
                    session.configure_pause(vad, .7, realtime=True, decode_pause=.28)
                    vad.active = True
                    speech = np.full(3200, .1, dtype=np.float32)
                    session.accept(speech)
                    # The detector includes 100 ms of silence in the confirmed
                    # segment and returns it after another 300 ms of silence.
                    session.accept(np.zeros(3200))
                    vad.active = False
                    vad.segments.append(SimpleNamespace(start=0, samples=np.pad(speech, (0, 1600))))
                    session.accept(np.zeros(3200))
                    job = jobs.pop()
                    session.deliver(job, {'text': 'label'}, 25)
                    if fast:
                        session.short_endpoint(*job[1:3])
                    deadline = len(speech) + int(pause * 16000)
                    for _ in range(30):
                        if any(e['type'] == 'transcript' for e in events):
                            break
                        session.accept(np.zeros(packet))
                    self.assertGreaterEqual(session.received_samples, deadline)
                    self.assertLess(session.received_samples, deadline + packet)
                    self.assertEqual([e['text'] for e in events if e['type']=='transcript'], ['label'])

    def test_endpoint_inside_a_noisy_packet_keeps_later_speech_separate(self):
        for fast, pause in ((True, .45), (False, .7)):
            for onset in (-320, 320):
                with self.subTest(fast=fast, onset=onset):
                    vad, jobs, events, fed = VAD(), [], [], []
                    vad.accept_waveform = lambda block: fed.append(block.copy())
                    session = RecognitionSession(vad, 'mic', dict(maxUtteranceSeconds=30,
                        vad=dict(wakeProbeSeconds=.8)), SimpleNamespace(submit=lambda _, job: jobs.append(job)),
                        events.append)
                    session.configure_pause(vad, .7, realtime=True, decode_pause=.28)
                    speech = np.full(3200, .1, dtype=np.float32)
                    noise = np.full(3200, .004, dtype=np.float32)
                    vad.active = True
                    session.accept(speech)
                    session.accept(noise)
                    # The detector timestamps the end of voice before the packet
                    # in which its trailing-silence requirement is satisfied.
                    vad.active = False
                    vad.segments.append(SimpleNamespace(start=0, samples=speech))
                    session.accept(noise)
                    job = jobs.pop()
                    session.deliver(job, {'text': 'one'}, 40)
                    if fast:
                        session.short_endpoint(*job[1:3])
                    deadline = len(speech) + round(pause * 16000)
                    while session.received_samples + len(noise) < deadline:
                        session.accept(noise)
                    mixed = noise.copy()
                    mixed[deadline + onset - session.received_samples:] = .08
                    session.accept(mixed)
                    finals = [e['text'] for e in events if e['type'] == 'transcript']
                    self.assertEqual(finals, ['one'] if onset > 0 else [])
                    self.assertEqual(max(map(len, fed)), 512)
                    self.assertEqual(session.received_samples, 12800 if fast else 16000)

    def test_adaptive_pause_holds_a_prefix_until_vad_confirms_continuation(self):
        for prefix, full, fast, late in (
                ('Open mail', 'Open mail and find the invoice', True, False),
                ('Открой почту', 'Открой почту и найди счёт', False, False),
                ('Открой почту', 'Открой почту и найди счёт', False, True)):
            with self.subTest(prefix=prefix, late=late):
                session, vad, events, jobs, job = self.adaptive_boundary(prefix, fast=fast, late=late)
                onset = session.received_samples
                voice = .05 * np.sin(.12 * np.arange(1600))
                session.accept(voice)  # 100 ms, below the 120 ms detector threshold
                if late:
                    session.deliver(job, {'text': prefix}, 500)
                self.assertFalse(any(e['type'] == 'transcript' for e in events))
                vad.active = True
                session.accept(voice)
                vad.active = False
                vad.segments.append(SimpleNamespace(start=onset - session.vad_offset, samples=np.tile(voice, 2)))
                session.accept(np.zeros(1600))
                session.short_endpoint(*job[1:3])
                self.assertEqual(len(jobs), 1)
                continuation = jobs.pop()
                self.assertEqual(continuation[1], job[1])
                self.assertGreater(continuation[2], job[2])
                self.assertTrue(np.allclose(continuation[3][:3200], .1))
                offset = onset - continuation[4]
                self.assertTrue(np.allclose(continuation[3][offset:offset+3200], np.tile(voice, 2)))
                session.deliver(continuation, {'text': full}, 90)
                session.accept([], finish=True)
                self.assertEqual([e['text'] for e in events if e['type'] == 'transcript'], [full])

    def test_adaptive_pause_does_not_delay_silence_or_a_click(self):
        for fast in (True, False):
            for peak in (0., .9):
                session, _, events, jobs, _ = self.adaptive_boundary('Next tab', fast=fast)
                packet = np.zeros(1600)
                packet[-10] = peak
                session.accept(packet)
                self.assertEqual([e['text'] for e in events if e['type'] == 'transcript'], ['Next tab'])
                self.assertFalse(jobs)

    def test_unconfirmed_sound_cannot_extend_a_pause_twice_or_survive_stop(self):
        for stop in (True, False):
            session, _, events, jobs, job = self.adaptive_boundary('Переключи вкладку')
            noise = np.full(1600, .04)
            session.accept(noise)
            session.short_endpoint(*job[1:3])
            self.assertFalse(any(e['type'] == 'transcript' for e in events))
            if stop:
                session.stop()
                session.deliver(job, {'text': 'Переключи вкладку'}, 600)
            else:
                for _ in range(2):
                    session.accept(noise)
            self.assertEqual(sum(e['type'] == 'transcript' for e in events), 0 if stop else 1)
            self.assertEqual(sum(e['type'] == 'endpoint' for e in events), 1)
            self.assertFalse(jobs)

    def live_phrase(self, session, vad, value):
        pcm = np.full(1600, value, dtype=np.float32)
        start = session.received_samples - session.vad_offset
        vad.active = True
        session.accept(pcm)
        vad.active = False
        vad.segments.append(SimpleNamespace(start=start, samples=pcm))
        for _ in range(7):
            session.accept(np.zeros_like(pcm))

    def test_live_silence_separates_commands_while_first_decode_is_busy(self):
        started, release = threading.Event(), threading.Event()
        phrases = ['Открой почту', 'Next tab', 'Назад']
        decoded = []

        def decode(pcm):
            decoded.append(pcm)
            started.set()
            release.wait(3)
            return phrases[len(decoded) - 1]

        session, vad, queue, events = self.fixture(decode)
        session.configure_pause(vad, .7, realtime=True, decode_pause=.28)
        try:
            self.live_phrase(session, vad, .1)
            self.assertTrue(started.wait(2))
            self.live_phrase(session, vad, .2)
            self.live_phrase(session, vad, .3)
        finally:
            release.set()
        queue.executor.submit(lambda: None).result(timeout=3)
        self.assertEqual([(e['utterance'], e['text']) for e in events if e['type'] == 'transcript'],
                         list(enumerate(phrases)))
        for i, audio in enumerate(decoded, 1):
            np.testing.assert_allclose(audio[audio != 0], np.full(1600, i / 10))

    def test_live_mode_handoff_discards_previous_audio_and_all_late_finals(self):
        for live in (True, False):
            for pending in ('active', 'decode'):
                with self.subTest(live=live, pending=pending):
                    events, jobs, vad = [], [], VAD()
                    session = RecognitionSession(vad, 'mic', dict(maxUtteranceSeconds=30,
                        vad=dict(wakeProbeSeconds=.8)), SimpleNamespace(submit=lambda _, j: jobs.append(j)), events.append)
                    session.configure_pause(vad, .7, realtime=live, decode_pause=.28 if live else None)
                    if pending == 'active':
                        vad.active = True
                        session.accept(np.full(1600, .1))
                    else:
                        self.live_phrase(session, vad, .1)
                    replacement = VAD()
                    session.configure_pause(replacement, .7, realtime=not live, decode_pause=None if live else .28)
                    for job in jobs:
                        session.deliver(job, {'text': 'Old command'}, 900)
                    jobs.clear()
                    self.live_phrase(session, replacement, .2)
                    self.assertEqual(len(jobs), 1)
                    self.assertEqual(jobs[0][1], 1)
                    self.assertFalse(np.any(np.isclose(jobs[0][3], .1)))
                    session.deliver(jobs[0], {'text': 'Новая команда'}, 100)
                    self.assertEqual([e['text'] for e in events if e['type'] == 'transcript'], ['Новая команда'])

    def test_live_backlog_is_bounded_and_only_recent_finals_may_run_once(self):
        events, jobs, vad = [], [], VAD()
        session = RecognitionSession(vad, 'mic', dict(maxUtteranceSeconds=30, vad=dict(wakeProbeSeconds=.8)),
                                     SimpleNamespace(submit=lambda _, j: jobs.append(j)), events.append)
        session.configure_pause(vad, .7, realtime=True, decode_pause=.28)
        for i in range(6):
            self.live_phrase(session, vad, .1)
        self.assertEqual(len(session.sealed), 4)
        for job in jobs:
            for _ in range(2):
                session.deliver(job, {'text': str(job[1])}, 2000)
        self.assertEqual([e['text'] for e in events if e['type'] == 'transcript'],
                         ['', '', '2', '3', '4', '5'])
        self.assertEqual(sum(bool(e.get('liveBacklog')) for e in events), 2)

    def test_releasing_a_separate_live_decoder_discards_suspended_chat_speech(self):
        session, vad, _, events = self.fixture(lambda _: 'late words')
        vad.active = True
        session.accept(np.full(1600, .1))
        replacement = VAD()
        session.configure_pause(replacement, 1, reset_turn=True)
        self.assertIs(session.vad, replacement)
        self.assertEqual(session.utterance, 1)
        self.assertFalse(session.history)
        self.assertFalse(any(e['type'] == 'recognition-reset' for e in events))

    def test_only_live_boundaries_reset_vad_and_preserve_next_onset_on_capture_clock(self):
        for live in (True, False):
            events, jobs, accepted = [], [], []
            vad = VAD()
            vad.accept_waveform = lambda samples: accepted.append(samples.copy())
            session = RecognitionSession(vad, 'mic', dict(maxUtteranceSeconds=30,
                                         vad=dict(wakeProbeSeconds=.8)),
                                         SimpleNamespace(submit=lambda _, job: jobs.append(job)),
                                         events.append)
            session.configure_pause(vad, .5, realtime=live)
            first = np.full(1600, .35, dtype=np.float32)
            next_onset = np.full(1600, -.07, dtype=np.float32)
            vad.active = True
            session.accept(first)
            self.assertEqual(session.vad_offset, 0)
            vad.active = False
            vad.segments.append(SimpleNamespace(start=0, samples=first))
            session.accept(next_onset)
            self.assertEqual(len(jobs), 1)
            self.assertEqual(len(accepted), 3 if live else 2)
            self.assertEqual(session.vad_offset, 1600 if live else 0)
            np.testing.assert_array_equal(accepted[-1], next_onset)
            session.deliver(jobs.pop(), {'text': 'one'}, 50)
            vad.segments.append(SimpleNamespace(start=0 if live else 1600, samples=next_onset))
            session.accept(np.zeros(1600, dtype=np.float32))
            self.assertEqual(len(jobs), 1)
            self.assertEqual(jobs[0][4], 1600)
            np.testing.assert_array_equal(jobs[0][3][:1600], next_onset)
            session.deliver(jobs.pop(), {'text': 'two'}, 50)
            self.assertEqual([e['text'] for e in events if e['type'] == 'transcript'], ['one', 'two'])

    def test_live_command_retains_soft_words_and_stabilizes_only_quiet_leading_audio(self):
        phrase = np.zeros(54000, dtype=np.float32)
        phrase[500:1500] = .2
        phrase[-1000:] = .04
        for pad in (9000, 12000, 12736):
            audio = np.pad(phrase, (pad, 0))
            stable, offset = live_command_audio(audio)
            self.assertEqual(pad + 500 - offset, 5120)
            np.testing.assert_array_equal(stable, audio[offset:])
            audio[300:900] = .006  # a soft first word, e.g. a negation
            self.assertEqual(live_command_audio(audio)[1], 0)
        for audio in (phrase[:24000], np.pad(phrase[:24000], (12800, 0)), phrase * .03, np.zeros(48000, dtype=np.float32)):
            self.assertEqual(live_command_audio(audio)[1], 0)

    def test_live_alignment_is_stable_across_mic_levels_and_keeps_quiet_prefixes(self):
        for level in (.01, .03, .2):
            audio = np.zeros(21000, dtype=np.float32)
            audio[9500:17500] = level
            stable, offset = live_command_audio(audio)
            self.assertEqual(9500 - offset, 4480)
            np.testing.assert_array_equal(stable, audio[offset:])
            audio[400:1800] = level * .02
            self.assertEqual(live_command_audio(audio)[1], 0)

    def test_short_live_commands_keep_the_same_context_across_packet_offsets(self):
        phrase = np.zeros(15000, dtype=np.float32)
        phrase[500:12500] = .2
        for pad in (7970, 9171, 12000, 12736):
            audio = np.pad(phrase, (pad, 0))
            stable, offset = live_command_audio(audio)
            self.assertEqual(pad + 500 - offset, 4480)
            np.testing.assert_array_equal(stable, audio[offset:])
            audio[500:3500] = .006
            self.assertEqual(live_command_audio(audio)[1], 0)

    def test_live_alignment_is_limited_to_the_multilingual_command_decoder(self):
        for engine in ('parakeet-tdt-0.6b-v3', 'parakeet-tdt-0.6b-v2', 'whisper-large-v3-turbo'):
            session = RecognitionSession(None, 'mic', dict(engine=engine, maxUtteranceSeconds=30,
                                         vad=dict(wakeProbeSeconds=1)), None, self.fail)
            session.configure_pause(object(), .5, realtime=True)
            self.assertEqual(session.live_parakeet, engine == 'parakeet-tdt-0.6b-v3')
            session.configure_pause(object(), 1.5)
            self.assertFalse(session.live_parakeet)

    def test_live_commands_do_not_inherit_chat_hotwords(self):
        from integrations.asr_runtime.model import ParakeetRecognizer
        recognizer = object.__new__(ParakeetRecognizer)
        recognizer.phrases = {'wake': 'Wake', 'commands': 'Chat'}
        seen = []
        def capture(_, phrases):
            seen.append(phrases)
            return {'text': 'heard'}
        recognizer._decode = capture
        queue = RecognitionQueue(recognizer, self.fail)
        self.addCleanup(queue.close)
        for realtime in (False, True, False):
            done = threading.Event()
            session = SimpleNamespace(lock=threading.Lock(), alive=True, utterance=1, revision=0,
                                      attention=True, wake_character='capri', live_parakeet=False,
                                      realtime=realtime, wake_end_sample=None, deliver=lambda *_: done.set())
            queue.submit(session, ('final', 1, 0, np.zeros(16000, dtype=np.float32), 0))
            self.assertTrue(done.wait(2))
        self.assertEqual(seen, ['Chat', None, 'Chat'])

    def test_blank_live_beam_decode_reframes_speech_without_replaying_a_success(self):
        heard = []
        done = threading.Event()
        def decode(pcm, **_):
            heard.append(len(pcm))
            return {'text': 'heard' if len(heard) == 2 else ''}
        queue = RecognitionQueue(SimpleNamespace(recognize=self.fail, recognize_live=decode), self.fail)
        self.addCleanup(queue.close)
        session = SimpleNamespace(lock=threading.Lock(), alive=True, utterance=1, revision=0,
                                  attention=True, wake_character='capri', live_parakeet=False,
                                  realtime=True, active=False, wake_end_sample=None,
                                  deliver=lambda *args: done.set())
        audio = np.zeros(24000, dtype=np.float32)
        audio[8000:16000] = .2
        queue.submit(session, ('final', 1, 0, audio, 0))
        self.assertTrue(done.wait(2))
        self.assertEqual(len(heard), 2)
        self.assertLess(heard[1], heard[0])

    def test_first_speech_loads_once_in_parallel_without_submitting_silent_or_partial_audio(self):
        started, release = threading.Event(), threading.Event()
        loads, heard, events = [], [], []

        def reload():
            loads.append(1)
            started.set()
            if not release.wait(2):
                raise TimeoutError('capture thread was blocked')
            return SimpleNamespace(recognize=lambda pcm, **_: heard.append(len(pcm)) or {'text': 'go'})

        queue = RecognitionQueue(None, events.append, reload_recognizer=reload, idle_seconds=0)
        vad = VAD()
        session = RecognitionSession(vad, 'cold', dict(maxUtteranceSeconds=30, vad=dict(wakeProbeSeconds=.8)),
                                     queue, events.append)
        self.addCleanup(queue.close)
        self.addCleanup(queue.stop, session)
        self.addCleanup(release.set)
        for _ in range(5):
            session.accept(np.zeros(1600))
        self.assertFalse(started.is_set())
        vad.active = True
        session.accept(np.ones(1600))
        self.assertTrue(started.wait(1), 'start loading on speech, before the final packet')
        for _ in range(3):
            session.accept(np.ones(1600))
        self.assertEqual(0, len(queue.futures))
        self.assertFalse(heard)
        for _ in range(5):
            queue.prefetch()
        self.assertEqual(loads, [1])
        vad.active = False
        vad.segments = [SimpleNamespace(start=8000, samples=np.ones(6400, dtype=np.float32))]
        session.accept(np.zeros(1600))
        self.assertTrue(queue.futures)
        release.set()
        queue.executor.submit(lambda: None).result(timeout=2)
        self.assertEqual(loads, [1])
        self.assertEqual(len(heard), 1)
        self.assertFalse(any(e['type'] == 'recognition-error' for e in events))

    def test_prefetch_does_not_decode_or_publish_errors_for_cancelled_speech_and_is_recoverable(self):
        loads, events = [], []
        def reload():
            loads.append(1)
            if len(loads) == 1:
                raise RuntimeError('transient failure at private path')
            return SimpleNamespace(recognize=self.fail)

        queue = RecognitionQueue(None, events.append, reload_recognizer=reload, idle_seconds=0)
        self.addCleanup(queue.close)
        queue.prefetch()
        queue.executor.submit(lambda: None).result(timeout=2)
        self.assertIsNone(queue.recognizer)
        queue.prefetch()
        queue.executor.submit(lambda: None).result(timeout=2)
        self.assertIsNotNone(queue.recognizer)
        queue.prefetch()
        self.assertEqual(loads, [1, 1])
        self.assertEqual(events, [])
        queue.close()
        queue.prefetch()

    def test_close_releases_a_decoder_still_loading_exactly_once(self):
        started, allow_load, disposed = threading.Event(), threading.Event(), threading.Event()
        events, closures = [], []

        def dispose():
            closures.append(threading.current_thread())
            disposed.set()

        def load():
            started.set()
            if not allow_load.wait(2):
                raise TimeoutError('close waited for the loader')
            return SimpleNamespace(close=dispose)

        queue = RecognitionQueue(None, events.append, reload_recognizer=load)
        self.addCleanup(queue.close)
        self.addCleanup(allow_load.set)
        queue.prefetch()
        self.assertTrue(started.wait(1))
        queue.close()
        queue.close()
        self.assertFalse(disposed.is_set())
        allow_load.set()
        self.assertTrue(disposed.wait(1))
        self.assertIsNone(queue.recognizer)
        self.assertIsNone(queue.idle_timer)
        self.assertEqual(len(closures), 1)
        self.assertEqual(events, [])

    def test_shutdown_cannot_release_audio_model_mid_decode(self):
        started, finish, disposed = threading.Event(), threading.Event(), threading.Event()
        events = []

        def recognize(*args, **kwargs):
            started.set()
            if not finish.wait(2):
                raise TimeoutError('decoder blocked')
            return dict(text='no late transcript')

        queue = RecognitionQueue(SimpleNamespace(recognize=recognize, close=disposed.set), events.append)
        session = RecognitionSession(VAD(), 'shutting-down', dict(maxUtteranceSeconds=30, vad=dict(wakeProbeSeconds=.8)),
                                     queue, events.append)
        self.addCleanup(queue.close)
        self.addCleanup(finish.set)
        job = ('final', session.utterance, session.revision, np.ones(512))
        self.assertTrue(queue.submit(session, job))
        self.assertTrue(started.wait(1))
        queue.close()
        self.assertFalse(disposed.is_set())
        finish.set()
        self.assertTrue(disposed.wait(1))
        self.assertFalse(queue.submit(session, job))
        self.assertFalse(any(event.get('text') for event in events))

    def test_idle_queue_releases_decoder_and_reloads_for_live_capture(self):
        delivered = threading.Event()
        decoding = threading.Event()
        finish = threading.Event()
        released = threading.Event()
        reloads = []

        def recognize(*_args, **_kwargs):
            decoding.set()
            if not finish.wait(1):
                raise RuntimeError('decode stalled')
            return {'text': 'ready'}

        def reload():
            reloads.append(True)
            return SimpleNamespace(recognize=recognize)

        queue = RecognitionQueue(SimpleNamespace(recognize=recognize, close=released.set), self.fail,
                                 reload_recognizer=reload, idle_seconds=.02)
        self.addCleanup(queue.close)
        until = time.monotonic() + 1
        while queue.recognizer is not None and time.monotonic() < until:
            threading.Event().wait(.01)
        self.assertIsNone(queue.recognizer)
        self.assertTrue(released.wait(1))
        session = SimpleNamespace(lock=threading.Lock(), alive=True, utterance=1, revision=0,
                                  attention=True, wake_character='capri', live_parakeet=False,
                                  deliver=lambda *_: delivered.set(), stop=lambda: None)
        self.assertTrue(queue.submit(session, ('final', 1, 0, np.ones(16))))
        self.assertTrue(decoding.wait(1))
        threading.Event().wait(.04)
        self.assertIsNotNone(queue.recognizer)
        finish.set()
        self.assertTrue(delivered.wait(1))
        self.assertEqual(reloads, [True])

    def test_timed_address_removal_does_not_depend_on_its_final_spelling(self):
        result = {'text': 'Copy, leave that.', 'boundaries': [
            {'start': 0, 'end': 5, 'startSample': 1600, 'endSample': 9600},
            {'start': 6, 'end': 11, 'startSample': 12000, 'endSample': 16000},
            {'start': 12, 'end': 17, 'startSample': 16800, 'endSample': 21000}]}
        clean = remove_wake_prefix(result, 9600)
        self.assertEqual(clean['text'], 'leave that.')
        self.assertTrue(clean['prefixRemoved'])
        # If the model already omitted the address, keep the whole command.
        command = {'text': 'Copy that file.', 'boundaries': [
            {'start': 0, 'end': 4, 'startSample': 12000, 'endSample': 16000}]}
        self.assertEqual(remove_wake_prefix(command, 9600)['text'], 'Copy that file.')
        # A name alone opens attention without generating a greeting turn.
        name = {'text': 'Capri.', 'boundaries': [
            {'start': 0, 'end': 6, 'startSample': 1600, 'endSample': 9600}]}
        self.assertEqual(remove_wake_prefix(name, 9600)['text'], '')

    def test_word_alignment_keeps_real_token_times_and_rejects_unaligned_text(self):
        tokens, times, durations = [' C', 'ap', 'ri,', ' clip', ' that.'], [.08, .24, .4, .9, 1.2], [.16, .16, .24, .3, .2]
        boundaries = word_boundaries('Capri, clip that.', tokens, times, durations, 32000)
        self.assertEqual(boundaries[0], {'start': 0, 'end': 6, 'startSample': 1280, 'endSample': 10240})
        self.assertEqual(boundaries[1]['startSample'], 14400)
        self.assertEqual(word_boundaries('Different text.', tokens, times, durations, 32000), [])

    def fixture(self, transcribe, wake=False):
        events, vad = [], VAD()
        queue = RecognitionQueue(SimpleNamespace(recognize=lambda pcm, **_: {'text': transcribe(pcm), 'boundaries': []}), events.append)
        session = RecognitionSession(vad, 'capture', {'maxUtteranceSeconds': 30,
            'vad': {'wakeProbeSeconds': .8}, 'wakeWord': {'enabled': wake}}, queue, events.append)
        self.addCleanup(queue.close)
        self.addCleanup(queue.stop, session)
        return session, vad, queue, events

    def endpoint(self, session, vad, start=0, value=.1):
        vad.active = False
        while session.received_samples < start:
            session.accept(np.zeros(min(1600, start - session.received_samples), dtype=np.float32))
        vad.segments.append(SimpleNamespace(start=start, samples=np.full(3200, value, dtype=np.float32)))
        session.accept(np.full(start + 3200 - session.received_samples, value, dtype=np.float32))

    def test_silence_does_not_decode_and_invalid_packets_are_rejected(self):
        session, vad, queue, events = self.fixture(lambda pcm: self.fail('Silence was decoded'))
        for _ in range(30):
            session.accept(np.zeros(1600, dtype=np.float32))
        self.assertEqual(events, [])
        for bad in ([np.nan], [np.inf], np.zeros(3201), np.zeros((2, 10))):
            with self.assertRaises(ValueError):
                session.accept(bad)

    def test_pre_roll_keeps_a_quiet_address_without_repeating_the_previous_utterance(self):
        captured = []

        def transcribe(pcm):
            captured.append(pcm.copy())
            return 'Complete.'

        session, vad, queue, _ = self.fixture(transcribe)
        for _ in range(4):
            session.accept(np.zeros(1600, dtype=np.float32))
        session.accept(np.full(1600, .03, dtype=np.float32))
        self.endpoint(session, vad, start=14400, value=.1)
        queue.executor.submit(lambda: None).result(timeout=1)
        np.testing.assert_array_equal(captured[0][4800:6400], np.full(1600, .03, dtype=np.float32))

        self.endpoint(session, vad, start=20800, value=.2)
        queue.executor.submit(lambda: None).result(timeout=1)
        self.assertEqual(len(captured), 2)
        self.assertFalse(np.any(np.isclose(captured[1], .1)))
        np.testing.assert_array_equal(captured[1][3200:6400], np.full(3200, .2, dtype=np.float32))

    def test_pause_changes_wait_for_current_phrase_and_rebase_sample_positions(self):
        session, vad, queue, events = self.fixture(lambda pcm: 'A complete phrase.')
        vad.active = True
        session.accept(np.full(1600, .1, dtype=np.float32))
        replacement = VAD()
        session.configure_pause(replacement, 4.5)
        self.assertIs(session.vad, vad)
        self.endpoint(session, vad)
        queue.executor.submit(lambda: None).result(timeout=3)
        session.accept(np.zeros(1600, dtype=np.float32))
        self.assertIs(session.vad, replacement)
        self.assertEqual(session.vad_offset, 3200)
        self.assertEqual(session.max_samples, int(36.5 * 16000))

    def test_real_vad_uses_the_selected_pause(self):
        detector = SpeechDetector(settings())
        for seconds in (.5, 1.8, 5):
            vad = detector.session(seconds)
            self.assertAlmostEqual(vad.config.silero_vad.min_silence_duration, seconds, places=5)
            self.assertAlmostEqual(vad.config.silero_vad.max_speech_duration,
                settings()['maxUtteranceSeconds'] + max(4, seconds + 2) + 1, places=5)
        for bad in (True, None, float('nan'), float('inf'), .4, 5.1, '1.8', 1.85):
            with self.assertRaises(ValueError):
                validate_pause(bad)

    def test_only_complete_recognition_is_a_transcript(self):
        session, vad, queue, events = self.fixture(lambda pcm: 'Accurate whole phrase.')
        self.endpoint(session, vad)
        queue.executor.submit(lambda: None).result(timeout=3)
        transcripts = [e for e in events if e['type'] == 'transcript']
        self.assertEqual(len(transcripts), 1)
        self.assertTrue(transcripts[0]['final'])
        self.assertEqual(transcripts[0]['text'], 'Accurate whole phrase.')
        self.assertFalse(any(e.get('final') is False for e in events))

    def test_wake_probe_never_becomes_a_transcript_or_command(self):
        session, vad, queue, events = self.fixture(lambda pcm: 'Hey Capri, incomplete words', wake=True)
        vad.active = True
        session.accept(np.ones(1600, dtype=np.float32))
        queue.executor.submit(lambda: None).result(timeout=3)
        self.assertEqual([e['type'] for e in events], ['recognition-state', 'wake-candidate'])

    def test_resumed_speech_discards_early_result_and_decodes_the_combined_audio(self):
        entered, release = threading.Event(), threading.Event()
        decoded = []
        def transcribe(pcm):
            decoded.append(pcm.copy())
            if len(decoded) == 1:
                entered.set()
                release.wait(3)
                return 'Must not be sent.'
            return 'The complete sentence with its continuation.'
        session, vad, queue, events = self.fixture(transcribe)
        try:
            self.endpoint(session, vad)
            self.assertTrue(entered.wait(2))
            session.accept(np.zeros(1600, dtype=np.float32))
            session.accept(np.zeros(1600, dtype=np.float32))
            vad.active = True
            session.accept(np.full(1600, .2, dtype=np.float32))
            self.endpoint(session, vad, start=6400, value=.2)
            release.set()
            queue.executor.submit(lambda: None).result(timeout=3)
            transcripts = [e for e in events if e['type'] == 'transcript']
            self.assertEqual([e['text'] for e in transcripts], ['The complete sentence with its continuation.'])
            self.assertEqual(len(decoded), 2)
            np.testing.assert_allclose(decoded[1][:3200], .1)
            np.testing.assert_allclose(decoded[1][3200:6400], 0)
            np.testing.assert_allclose(decoded[1][6400:9600], .2)
        finally:
            release.set()

    def test_stopping_suppresses_late_decode(self):
        entered, release = threading.Event(), threading.Event()
        def transcribe(pcm):
            entered.set(); release.wait(3)
            return 'Late words.'
        session, vad, queue, events = self.fixture(transcribe)
        try:
            self.endpoint(session, vad)
            self.assertTrue(entered.wait(2))
            queue.stop(session)
            release.set()
            queue.executor.submit(lambda: None).result(timeout=3)
            self.assertFalse(any(e['type'] == 'transcript' for e in events))
        finally:
            release.set()

    def test_decoder_failure_has_no_weaker_fallback(self):
        def transcribe(pcm):
            raise ValueError('Fixture failure')
        session, vad, queue, events = self.fixture(transcribe)
        self.endpoint(session, vad)
        queue.executor.submit(lambda: None).result(timeout=3)
        self.assertEqual(events[-1]['type'], 'recognition-error')
        self.assertFalse(any(e['type'] == 'transcript' for e in events))

    def test_35_second_continuous_audio_is_dropped_without_stopping_capture(self):
        events, jobs, vad = [], [], VAD()
        queue = SimpleNamespace(submit=lambda session, job: jobs.append(job) or True)
        session = RecognitionSession(vad, 'capture', {'maxUtteranceSeconds': 30,
            'vad': {'wakeProbeSeconds': .8}, 'wakeWord': {'enabled': True}}, queue, events.append)
        # No wake probes in this fixture: a persistent background segment, not a
        # recognized owner address. Earlier code failed at exactly 35 seconds.
        vad.current_segment = SimpleNamespace(start=0, samples=np.zeros(0, dtype=np.float32))
        for packet in range(350):
            vad.active = True
            if packet == 199:
                vad.segments.append(SimpleNamespace(start=0, samples=np.full(320000, .1, dtype=np.float32)))
            session.accept(np.full(1600, .1, dtype=np.float32))
        self.assertTrue(session.alive)
        self.assertEqual(session.session_id, 'capture')
        self.assertEqual(session.utterance, 1)
        self.assertEqual([e['type'] for e in events].count('recognition-reset'), 1)
        self.assertEqual(jobs, [])
        self.assertLessEqual(sum(len(p) for _, p in session.history), session.max_samples + 3200)
        self.assertIsNone(session.pcm)
        self.assertFalse(session.attention)

    def test_repeated_long_noise_stays_bounded_and_a_normal_wake_phrase_still_works(self):
        events, jobs, vad = [], [], VAD()
        queue = SimpleNamespace(submit=lambda session, job: jobs.append(job) or True)
        session = RecognitionSession(vad, 'capture', {'maxUtteranceSeconds': 30,
            'vad': {'wakeProbeSeconds': .8}, 'wakeWord': {'enabled': True}}, queue, events.append)
        vad.current_segment = SimpleNamespace(start=0, samples=np.zeros(0, dtype=np.float32))
        for _ in range(35 * 10 * 4):
            vad.active = True
            session.accept(np.full(1600, .1, dtype=np.float32))
            self.assertLessEqual(sum(len(p) for _, p in session.history), session.max_samples + 3200)
        resets = [e for e in events if e['type'] == 'recognition-reset']
        self.assertEqual([e['utterance'] for e in resets], [0, 1, 2, 3])
        self.assertEqual(jobs, [])
        # End the old background segment without yielding any transcript.
        vad.active = False
        session.accept(np.zeros(1600, dtype=np.float32))
        start = session.received_samples - session.vad_offset
        vad.active = True
        vad.current_segment = SimpleNamespace(start=start, samples=np.full(16000, .1, dtype=np.float32))
        session.accept(np.full(1600, .1, dtype=np.float32))
        wake = jobs.pop()
        self.assertEqual(wake[0], 'wake')
        session.deliver(wake, {'text': 'Hey Capri', 'boundaries': []}, 1)
        candidate = [e for e in events if e['type'] == 'wake-candidate'][-1]
        self.assertEqual(candidate['utterance'], 4)
        self.assertEqual(candidate['text'], 'Hey Capri')
        session.set_attention(True)
        vad.active = False
        vad.segments.append(SimpleNamespace(start=start, samples=np.full(3200, .1, dtype=np.float32)))
        session.accept(np.full(1600, .1, dtype=np.float32))
        final = jobs.pop()
        self.assertEqual(final[0], 'final')
        session.deliver(final, {'text': 'Hey Capri, hello.', 'boundaries': []}, 1)
        self.assertEqual([e['text'] for e in events if e['type'] == 'transcript'], ['Hey Capri, hello.'])
        self.assertTrue(session.alive)

    def test_discarded_turn_cannot_deliver_stale_decode_or_wake_and_applies_pending_pause(self):
        events, jobs, vad = [], [], VAD()
        queue = SimpleNamespace(submit=lambda session, job: jobs.append(job) or True)
        session = RecognitionSession(vad, 'capture', {'maxUtteranceSeconds': 30,
            'vad': {'wakeProbeSeconds': .8}, 'wakeWord': {'enabled': True}}, queue, events.append)
        vad.active = True
        session.accept(np.full(1600, .1, dtype=np.float32))
        wake = jobs.pop()
        self.endpoint(session, vad)
        final = jobs.pop()
        replacement = VAD()
        session.configure_pause(replacement, 4.5)
        session.set_attention(True, utterance=session.utterance, wake_end_sample=1000)
        session.discard_turn()
        session.deliver(final, {'text': 'Never execute this partial instruction.', 'boundaries': []}, 1)
        session.active = True
        session.deliver(wake, {'text': 'Hey Capri', 'boundaries': []}, 1)
        self.assertFalse(any(e['type'] in {'transcript', 'wake-candidate'} for e in events))
        self.assertIs(session.vad, replacement)
        self.assertEqual(session.vad_offset, session.received_samples)
        self.assertEqual(session.max_samples, int(36.5 * 16000))
        self.assertIsNone(session.wake_end_sample)
        self.assertEqual(list(session.history), [])
        self.assertFalse(session.attention)

    def test_slow_complete_decode_is_not_discarded_by_later_silence(self):
        entered, release = threading.Event(), threading.Event()
        def transcribe(pcm):
            entered.set(); release.wait(3)
            return 'A complete genuine request.'
        session, vad, queue, events = self.fixture(transcribe)
        try:
            self.endpoint(session, vad)
            self.assertTrue(entered.wait(2))
            for _ in range(400):
                session.accept(np.zeros(1600, dtype=np.float32))
            release.set()
            queue.executor.submit(lambda: None).result(timeout=3)
            self.assertEqual([e['text'] for e in events if e['type'] == 'transcript'], ['A complete genuine request.'])
            self.assertFalse(any(e['type'] == 'recognition-reset' for e in events))
        finally:
            release.set()

    def test_a_vad_endpoint_at_the_bounded_limit_cannot_send_a_partial_command(self):
        events, jobs, vad = [], [], VAD()
        queue = SimpleNamespace(submit=lambda session, job: jobs.append(job) or True)
        session = RecognitionSession(vad, 'capture', {'maxUtteranceSeconds': 30,
            'vad': {'wakeProbeSeconds': .8}, 'wakeWord': {'enabled': True}}, queue, events.append)
        session.set_attention(True)
        vad.current_segment = SimpleNamespace(start=0, samples=np.zeros(0, dtype=np.float32))
        for _ in range(340):
            vad.active = True
            session.accept(np.full(1600, .1, dtype=np.float32))
        # Even if a detector endpoint changes active to false at this boundary,
        # discard the entire turn before scheduling a truncated ASR command.
        vad.active = False
        vad.segments.append(SimpleNamespace(start=0, samples=np.full(544000, .1, dtype=np.float32)))
        session.accept(np.full(1600, .1, dtype=np.float32))
        self.assertEqual(jobs, [])
        self.assertEqual(events[-1]['type'], 'recognition-reset')
        self.assertFalse(session.attention)
        self.assertTrue(session.alive)

    def test_a_genuine_twenty_second_phrase_remains_one_complete_transcript(self):
        events, jobs, vad = [], [], VAD()
        queue = SimpleNamespace(submit=lambda session, job: jobs.append(job) or True)
        session = RecognitionSession(vad, 'capture', {'maxUtteranceSeconds': 30,
            'vad': {'wakeProbeSeconds': .8}, 'wakeWord': {'enabled': True}}, queue, events.append)
        session.set_attention(True)
        for _ in range(200):
            vad.active = True
            session.accept(np.full(1600, .1, dtype=np.float32))
        vad.active = False
        vad.segments.append(SimpleNamespace(start=0, samples=np.full(320000, .1, dtype=np.float32)))
        session.accept(np.zeros(1600, dtype=np.float32))
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0][0], 'final')
        session.deliver(jobs[0], {'text': 'The whole twenty second instruction.', 'boundaries': []}, 1)
        self.assertEqual([e['text'] for e in events if e['type'] == 'transcript'], ['The whole twenty second instruction.'])
        self.assertFalse(any(e['type'] == 'recognition-reset' for e in events))


if __name__ == '__main__':
    unittest.main()

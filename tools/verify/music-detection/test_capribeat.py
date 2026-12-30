"""Run after building the optional library. No devices or user audio."""
import os
from pathlib import Path
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from integrations.music_runtime import capribeat_backend as cb
from test_tempo import rhythm
from test_detector import MODEL, MODEL_AVAILABLE, packet


class FallbackTests(unittest.TestCase):
    def test_missing_or_incompatible_library(self):
        for error in (OSError, AttributeError, MemoryError):
            with patch.object(cb, "load_library", side_effect=error):
                self.assertIsInstance(cb.create_tracker(), cb.TempoTracker)


class NativeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.library = cb.load_library()
        except OSError:
            if os.environ.get("CAPRI_REQUIRE_NATIVE_TEST") == "1":
                raise
            raise unittest.SkipTest("Build the optional CapriBeat library first")

    def tracker(self):
        return cb.CapriBeat(self.library)

    def test_timing_and_partition_invariance(self):
        for bpm in (90, 120, 150):
            pcm = rhythm(bpm)
            results = []
            for size in (127, 8000, 16000):
                t = self.tracker()
                for start in range(0, len(pcm), size):
                    t.accept(pcm[start:start + size])
                result = t.estimate()
                self.assertAlmostEqual(result["tempo"], bpm, delta=1)
                self.assertGreaterEqual(result["tempoConfidence"], 0.45)
                self.assertTrue(0 <= result["beatPhase"] < 1)
                age = result["beatPhase"] * 60 / result["tempo"]
                self.assertAlmostEqual((16 - 0.173) % (60 / bpm), age, delta=0.035)
                results.append((result, list(t.beats)))
            self.assertEqual(results, [results[0]] * 3)

    def test_gate_and_fresh_history(self):
        t = self.tracker()
        for block in np.split(rhythm(120), 16):
            t.accept(block)
        self.assertEqual(t.estimate(False, True), cb.UNKNOWN)
        self.assertGreater(t.estimate()["tempo"], 0)
        for _ in range(3):
            t.accept(np.zeros(16000))
            self.assertEqual(t.estimate(False), cb.UNKNOWN)
        self.assertEqual(t.sample_count, 0)
        self.assertEqual(t.estimate(), cb.UNKNOWN)
        for sample in ([], [np.nan], [np.inf], [[0]], np.zeros(16001)):
            with self.assertRaises(ValueError):
                t.accept(sample)

    @unittest.skipUnless(MODEL_AVAILABLE, "requires verified music model")
    def test_native_failure_discards_block_and_falls_back(self):
        from integrations.music_runtime.worker import MusicClassifier

        with patch.dict(os.environ, CAPRI_MUSIC_TEMPO="capribeat"):
            worker = MusicClassifier(MODEL)
            worker.process(packet(0))
            native = worker.tempo
            with patch.object(native.lib, "capri_feed", return_value=-1):
                result = worker.process(packet(1))
            self.assertEqual(result["type"], "tempo-reset")
            self.assertFalse(native.close.alive)
            self.assertIsInstance(worker.tempo, cb.TempoTracker)
            self.assertEqual(worker.tempo.sample_count, 0)
            self.assertEqual(worker.samples.size, 0)
            self.assertIsNone(worker.process(packet(2)))
            self.assertEqual(worker.tempo.sample_count, 8000)
            self.assertEqual(worker.process(packet(3))["tempo"], 0)

    @unittest.skipUnless(MODEL_AVAILABLE, "requires verified music model")
    def test_worker_session_reset(self):
        from integrations.music_runtime.worker import MusicClassifier

        with patch.dict(os.environ, CAPRI_MUSIC_TEMPO="capribeat"):
            worker = MusicClassifier(MODEL)
            self.assertIsInstance(worker.tempo, cb.CapriBeat)
            # Deterministic music decision: do not require a synthetic drum
            # to be recognized as music by a particular classifier version.
            logits = np.full((1, 521), -100, dtype=np.float32)
            logits[0, worker.config["classes"]["music"]] = 100
            worker.session = SimpleNamespace(run=lambda *_: [logits])
            for i, block in enumerate(np.split(rhythm(120), 32)):
                result = worker.process(packet(i, block))
            self.assertAlmostEqual(result["tempo"], 120, delta=1)
            self.assertGreater(result["tempoConfidence"], 0.45)
            self.assertTrue(0 <= result["beatPhase"] < 1)
            worker.process(packet(32))
            self.assertEqual(worker.process(packet(33))["tempo"], 0)
            self.assertEqual(result["sequence"], 31)
            self.assertIsNone(worker.process(packet(35)))
            self.assertEqual(worker.tempo.sample_count, 8000)
            self.assertEqual(worker.process(packet(36))["tempo"], 0)
            self.assertIsNone(worker.process(packet(37, session="other")))
            self.assertEqual(worker.tempo.estimate(), cb.UNKNOWN)


if __name__ == "__main__":
    unittest.main()

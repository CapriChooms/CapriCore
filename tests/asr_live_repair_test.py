"""A sparse TDT alignment must not turn a single word into an unverified command."""
import unittest
from types import SimpleNamespace
import numpy as np
from integrations.asr_runtime.live_repair import evidence, recover_collapsed


class CollapsedAlignmentTests(unittest.TestCase):
    def setUp(self):
        self.pcm = np.zeros(21600, dtype=np.float32)
        self.pcm[4000:15000] = .12
        self.original = self.make_result([' Pl', 'ay', 's', '.'],
                                         [.16, .96, 1.04, 1.2], [.4, .08, .08, .08], -.65)
        self.strong = self.make_result([' Pl', 'ease', ' press', ' Pl', 'ay', '.'],
                                       [.16, .4, .64, .88, 1.04, 1.12], [.24, .24, .24, .16, .08, .08], -.08)

    @staticmethod
    def make_result(tokens, times, durations, score):
        data = SimpleNamespace(tokens=tokens, timestamps=times, durations=durations,
                               ys_log_probs=[score] * len(tokens))
        text = ''.join(tokens).strip()
        return dict(text=text, boundaries=[], **evidence(text, data))

    def try_repair(self, *answers, current=lambda: True, original=None):
        replies = iter(answers)
        return recover_collapsed(self.pcm, original or self.original,
                                 lambda _: next(replies), current)

    def test_only_a_supported_gap_and_two_better_aligned_decodes_may_expand_one_word(self):
        original = self.pcm.copy()
        repaired = self.try_repair(self.strong, self.strong)
        self.assertEqual(repaired, dict(text='Please press Play.', boundaries=[], liveRetry=True))
        np.testing.assert_array_equal(original, self.pcm)
        self.assertIs(self.try_repair(self.strong, self.original), self.original)
        other = dict(self.strong, text='Please press Stay.')
        self.assertIs(self.try_repair(self.strong, other), self.original)
        for text in ['Please Play.', 'Please place this.', 'Press play now.', 'Do not play.', 'Play.']:
            candidate = dict(self.strong, text=text)
            self.assertIs(self.try_repair(candidate, candidate), self.original)
        self.assertIs(self.try_repair(current=lambda: False), self.original)
        self.pcm[8960:15360] = 0
        self.assertIs(self.try_repair(), self.original)

    def test_clean_words_low_confidence_only_and_missing_scores_do_not_trigger_extra_decodes(self):
        for result in (
            self.make_result([' Pl', 'ay', 's', '.'], [.16, .96, 1.04, 1.2], [.4, .08, .08, .08], -.02),
            self.make_result([' Pl', 'ay', 's', '.'], [.16, .56, .64, .8], [.4, .08, .08, .08], -.65),
            self.strong,
            dict(text='Plays.', boundaries=[]),
        ):
            self.assertIs(self.try_repair(original=result), result)
        self.assertEqual(evidence('Voice', SimpleNamespace()), {})

    def test_a_real_multiword_request_and_a_late_result_cannot_be_replaced(self):
        self.assertIs(self.try_repair(original=self.strong), self.strong)
        live = iter([True, False])
        self.assertIs(self.try_repair(self.strong, current=lambda: next(live)), self.original)

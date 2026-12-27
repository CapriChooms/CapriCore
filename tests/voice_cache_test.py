import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from integrations.voice_runtime import startup_cache

try:
    import torch
    import safetensors.torch
except ImportError:
    torch = None


class KernelCacheTests(unittest.TestCase):
    def test_cache_survives_environment_replacement_and_changes_with_runtime(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ):
            root = Path(folder)
            with patch.object(startup_cache, 'runtime_key', return_value='first'):
                self.assertTrue(startup_cache.configure_numba(root))
                first = Path(os.environ['NUMBA_CACHE_DIR'])
                self.assertEqual(first.parent, root / '.runtime/voice-cache')
                marker = first / 'test'
                marker.touch()
                self.assertTrue(startup_cache.configure_numba(root))
                self.assertTrue((Path(os.environ['NUMBA_CACHE_DIR']) / 'test').exists())
            with patch.object(startup_cache, 'runtime_key', return_value='second'):
                self.assertTrue(startup_cache.configure_numba(root))
                self.assertNotEqual(first, Path(os.environ['NUMBA_CACHE_DIR']))

    def test_unavailable_directory_does_not_break_startup(self):
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ):
            root = Path(folder)
            (root / '.runtime').touch()
            before = os.environ.get('NUMBA_CACHE_DIR')
            self.assertFalse(startup_cache.configure_numba(root))
            self.assertEqual(os.environ.get('NUMBA_CACHE_DIR'), before)


@unittest.skipIf(torch is None, 'Requires the voice environment')
class ReferenceCacheTests(unittest.TestCase):
    def setUp(self):
        from integrations.voice_runtime.reference_cache import ReferenceCache
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.options = dict(root=self.root, character='capri', backend='turbo',
                            profile={'reference': 'sample'}, model='pinned', options={})
        self.cache = ReferenceCache(**self.options)
        self.conds = SimpleNamespace(
            t3=SimpleNamespace(speaker_emb=torch.zeros(1, 256), emotion_adv=torch.full((1, 1, 1), .5),
                               cond_prompt_speech_tokens=torch.ones(1, 3, dtype=torch.long)),
            gen=dict(prompt_token=torch.ones(1, 2, dtype=torch.long), prompt_token_len=torch.tensor([2]),
                     prompt_feat=torch.zeros(1, 4, 80), prompt_feat_len=None, embedding=torch.ones(1, 192)))

    def test_invalid_shapes_tokens_and_nonfinite_data_do_not_replace_valid_cache(self):
        self.cache.store(self.conds)
        original = self.cache.path.read_bytes()
        for field, value in [('prompt_token_len', torch.tensor([3])), ('prompt_feat', torch.zeros(1, 2, 80)),
                             ('prompt_token', torch.tensor([[2, 99999]])),
                             ('embedding', torch.full((1, 192), float('nan')))]:
            with patch.dict(self.conds.gen, {field: value}), self.assertRaises(ValueError):
                self.cache.store(self.conds)
        self.assertEqual(self.cache.path.read_bytes(), original)

    def test_key_and_integrity_checks_precede_deserialization(self):
        from integrations.voice_runtime.reference_cache import ReferenceCache
        self.cache.store(self.conds)
        with patch.dict('sys.modules', self._native_types()):
            engine = SimpleNamespace()
            self.assertTrue(self.cache.restore(engine))
            self.assertTrue(torch.equal(engine.conds.t3.speaker_emb, self.conds.t3.speaker_emb))
            self.assertTrue(torch.equal(engine.conds.gen['embedding'], self.conds.gen['embedding']))
            for change in (dict(model='updated'), dict(profile={'reference': 'new'}), dict(options={'gain': 1})):
                self.assertFalse(ReferenceCache(**(self.options | change)).restore(engine))
            for change in (dict(character='johnny'), dict(backend='multilingual')):
                self.assertNotEqual(self.cache.path, ReferenceCache(**(self.options | change)).path)
            self.cache.path.write_bytes(self.cache.path.read_bytes()[:-1])
            self.assertFalse(self.cache.restore(engine))

    @staticmethod
    def _native_types():
        return {
            'chatterbox.models.t3.modules.cond_enc': SimpleNamespace(T3Cond=SimpleNamespace),
            'chatterbox.tts_turbo': SimpleNamespace(
                Conditionals=lambda t3, gen: SimpleNamespace(t3=t3, gen=gen)),
        }

    def test_corruption_recomputes_reference_then_next_turn_hits(self):
        from integrations.voice_runtime.reference_cache import prepare_cached_reference
        engine = SimpleNamespace(conds=self.conds)
        self.cache.path.write_bytes(b'broken')
        with patch.dict('sys.modules', self._native_types()), patch(
                'integrations.voice_runtime.reference_memory.prepare_reference', return_value={}) as prepare:
            args = {k: v for k, v in self.options.items() if k != 'options'}
            first = prepare_cached_reference(engine, 'reference.wav', **args)
            self.assertFalse(first['referenceCacheHit'])
            prepare.assert_called_with(engine, 'reference.wav')
            second = prepare_cached_reference(engine, 'reference.wav', **args)
            self.assertTrue(second['referenceCacheHit'])
            prepare.assert_called_with(engine, None)

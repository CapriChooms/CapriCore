"""Cohere uses a verified local model and keeps the fast Parakeet wake gate."""
from contextlib import nullcontext
import hashlib
import os
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from integrations.asr_runtime.cohere import (
    COHERE_MODELS, CohereRecognizer, aligned_boundaries, verified_cohere_folder, inference_device,
)
from integrations.asr_runtime.alignment import remove_wake_prefix
from integrations.asr_runtime.model import english_wake_model, settings


class CohereTests(unittest.TestCase):
    def test_device_selection_rechecks_visibility_before_mixed_precision(self):
        torch = SimpleNamespace(cuda=Mock(), float32=32, float16=16, bfloat16='bf16')
        cuda = torch.cuda
        self.assertEqual(inference_device(torch, True), ('cpu', 32))
        cuda.is_available.assert_not_called()
        cuda.is_available.return_value = True
        cuda.device_count.return_value = 0
        self.assertEqual(inference_device(torch, False), ('cpu', 32))
        cuda.is_bf16_supported.assert_not_called()
        cuda.device_count.return_value = 1
        cuda.is_bf16_supported.side_effect = [True, False, AssertionError('Invalid device id')]
        for expected in [('cuda', 'bf16'), ('cuda', 16), ('cpu', 32)]:
            self.assertEqual(inference_device(torch, False), expected)

    def test_selects_optional_model_only_for_its_languages(self):
        for selected in COHERE_MODELS:
            spec = {'id': selected, 'languages': ['en', 'fr', 'pt']}
            with patch('integrations.asr_runtime.model.cohere_spec', return_value=spec):
                for language, engine, code in (
                    ('en', selected, 'en'), ('fr', selected, 'fr'), ('pt-BR', selected, 'pt'),
                    ('auto', selected, None), ('ru', 'parakeet-tdt-0.6b-v3', None),
                    ('auto-europe', 'parakeet-tdt-0.6b-v3', None),
                ):
                    with (self.subTest(language=language, selected=selected),
                          patch.dict(os.environ, {'CAPRI_ASR_MODEL': selected, 'CAPRI_ASR_LANGUAGE': language})):
                        config = settings()
                        self.assertEqual(config['engine'], engine)
                        self.assertEqual(config.get('cohereLanguage'), code)
        with patch.dict(os.environ, {'CAPRI_ASR_MODEL': '../../private', 'CAPRI_ASR_LANGUAGE': 'en'}):
            with self.assertRaisesRegex(ValueError, 'Unsupported recognition model'):
                settings()

    def test_standard_and_safe_wake_decoder_settings_are_preserved(self):
        choice = {'cpuThreads': 4, 'decodingMethod': 'greedy_search', 'maxActivePaths': 1}
        with patch('integrations.asr_runtime.model.ParakeetRecognizer') as build:
            with patch.dict(os.environ, {'CAPRI_ASR_SAFE_STARTUP': '0'}):
                english_wake_model(choice)
                config = build.call_args.args[0]
                self.assertEqual(config['engine'], 'parakeet-tdt-0.6b-v2')
                self.assertEqual(config['language'], 'en')
                self.assertEqual(config['decodingMethod'], 'modified_beam_search')
            with patch.dict(os.environ, {'CAPRI_ASR_SAFE_STARTUP': '1'}):
                english_wake_model(choice)
                self.assertEqual(build.call_args.args[0]['decodingMethod'], 'greedy_search')

    def test_checks_nested_model_files_and_refuses_corruption_or_escaping_paths(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary).resolve()
            folder = root / 'data/speech/nano'
            nested = folder / 'alignment_tokenizer'
            nested.mkdir(parents=True)
            path = nested / 'tokenizer.json'
            path.write_bytes(b'123')
            file = dict(file='alignment_tokenizer/tokenizer.json', bytes=3,
                        sha256=hashlib.sha256(b'123').hexdigest())
            spec = dict(directory='data/speech/nano', files=[file])
            self.assertEqual(verified_cohere_folder(root, spec), folder)
            path.write_bytes(b'321')
            with self.assertRaisesRegex(ValueError, 'checksum mismatch'):
                verified_cohere_folder(root, spec)
            with self.assertRaisesRegex(ValueError, 'Invalid Cohere model filename'):
                verified_cohere_folder(root, dict(spec, files=[dict(file, file='../tokenizer.json')]))

    def test_wake_probe_is_lazy_and_never_uses_cohere(self):
        recognizer = object.__new__(CohereRecognizer)
        recognizer.wake_engine = None
        recognizer.wake_engine_factory = Mock(return_value=Mock())
        recognizer.model = Mock()
        recognizer.recognize([0.0], wake=True, wake_character='johnny')
        recognizer.recognize([0.0], wake=True, wake_character='johnny')
        recognizer.wake_engine_factory.assert_called_once_with()
        recognizer.wake_engine.recognize.assert_called_with([0.0], wake=True, wake_character='johnny')
        recognizer.model.generate.assert_not_called()

    def test_final_returns_whole_transcript_with_offsets_mapped_to_capture(self):
        pcm = [0.0] * 32000
        model = Mock()
        model.generate.return_value = SimpleNamespace(sequences='tokens', alignment_logits='alignment')
        processor = Mock()
        processor.apply_transcription_request.return_value.to.return_value = {
            'audio_chunk_index': None, 'attention_mask': 'mask',
        }
        processor.decode.side_effect = [['Hey Johnny, call Alex.'], ['Hey Johnny, call Alex.']]
        processor.align_word_timestamps.return_value = [{'chunks': [
            {'text': 'Hey', 'timestamp': (0., .2)}, {'text': 'Johnny,', 'timestamp': (.2, .5)},
            {'text': 'call', 'timestamp': (.6, .9)}, {'text': 'Alex.', 'timestamp': (.9, 1.1)},
        ]}]
        recognizer = object.__new__(CohereRecognizer)
        recognizer.__dict__.update(model=model, processor=processor, language='en',
                                   provider='cpu', dtype='fp32', torch=SimpleNamespace(inference_mode=nullcontext))
        result = recognizer.recognize(pcm)
        self.assertEqual(result['text'], 'Hey Johnny, call Alex.')
        self.assertEqual(result['boundaries'][2]['startSample'], 9600)
        self.assertEqual(remove_wake_prefix(result, 8000)['text'], 'call Alex.')
        self.assertEqual(aligned_boundaries(result['text'], [
            {'text': 'Hey', 'timestamp': (0., .2)}, {'text': 'Johnny,', 'timestamp': (.2, .5)},
        ], len(pcm)), [])


if __name__ == '__main__':
    unittest.main()

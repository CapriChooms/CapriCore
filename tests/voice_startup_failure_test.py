import unittest
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from integrations.voice_runtime.startup_failure import VoiceStartupStatus, startup_failure, memory_status
from integrations.asr_runtime.protocol import rejection_code
from integrations.voice_runtime.failure import inference_failure

class StartupFailureTests(unittest.TestCase):
    def test_startup_status_is_replaced_with_the_failed_stage_and_safe_code(self):
        with TemporaryDirectory() as folder:
            status = VoiceStartupStatus(Path(folder))
            status.record('voice-imports')
            self.assertEqual(json.loads(status.file.read_text())['startupStage'], 'voice-imports')
            status.record('voice-warmup')
            status.record(error=RuntimeError('CUDA out of memory at private model path'))
            payload = status.file.read_text()
            result = json.loads(payload)
            self.assertEqual(result['startupStage'], 'voice-warmup')
            self.assertEqual(result['code'], 'CAPRI_VOICE_CUDA_OOM')
            self.assertNotIn('private model path', payload)
            self.assertNotIn('voice-imports', payload)

    def test_runtime_diagnostics_contain_only_bounded_codes_not_exception_or_speech_text(self):
        class Limit(RuntimeError): code='CAPRI_VOICE_SPEECH_LIMIT'
        for error,code in [(Limit('private speech and token'), 'CAPRI_VOICE_SPEECH_LIMIT'),(RuntimeError('private speech and token'),'CAPRI_VOICE_INFERENCE_FAILED')]:
            result=inference_failure(error)
            self.assertEqual(result['code'],code)
            self.assertNotIn('private',str(result))
            self.assertNotIn('token',str(result))
            self.assertGreater(result['at'],0)
    def test_commit_limit_classification_does_not_export_exception_text(self):
        with patch('integrations.voice_runtime.startup_failure.memory_status', return_value={'availableCommit': 32}):
            result = startup_failure(OSError('private path: os error 1455'))
        self.assertEqual(result['code'], 'CAPRI_VOICE_COMMIT_LIMIT')
        self.assertEqual(result['memory']['availableCommit'], 32)
        self.assertNotIn('private', str(result))
        self.assertEqual(startup_failure(ValueError('other'))['code'], 'CAPRI_VOICE_STARTUP_FAILED')
        self.assertEqual(startup_failure(FileNotFoundError('C:/1455/missing.wav'))['code'], 'CAPRI_VOICE_STARTUP_FAILED')

    def test_device_unavailability_is_reported_as_a_voice_startup_error(self):
        result = startup_failure(RuntimeError('GPU compute is unavailable. private path'))
        self.assertEqual(result['code'], 'CAPRI_VOICE_GPU_UNAVAILABLE')
        self.assertEqual(result['errorClass'], 'RuntimeError')
        self.assertNotIn('private path', str(result))

    def test_native_loader_diagnostics_without_a_winerror_attribute(self):
        samples = [
            FileNotFoundError(
                "Could not find module 'C:/private/voice.dll' (or one of its dependencies). "
                "Try using the full path with constructor syntax."
            ),
            RuntimeError('[WinError 126] Failed while loading C:/private/voice.pyd'),
        ]
        for error in samples:
            with self.subTest(error_class=type(error).__name__):
                result = startup_failure(error)
                self.assertEqual(result['code'], 'CAPRI_VOICE_NATIVE_LIBRARY')
                self.assertNotIn('private', str(result))

        result = startup_failure(FileNotFoundError('C:/private/voice-profile.json'))
        self.assertEqual(result['code'], 'CAPRI_VOICE_STARTUP_FAILED')

    def test_asr_rejections_are_bounded_codes_and_never_echo_private_content(self):
        self.assertEqual(rejection_code(ValueError('Recognition queue is full')), 'ASR_QUEUE_FULL')
        self.assertEqual(rejection_code(ValueError('private spoken words')), 'ASR_PACKET_REJECTED')
    def test_native_memory_status_has_consistent_commit_values(self):
        value = memory_status()
        if value is not None:
            self.assertGreater(value['commitLimit'], 0)
            self.assertLessEqual(value['availableCommit'], value['commitLimit'])

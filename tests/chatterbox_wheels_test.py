import io
import json
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

from integrations.voice_runtime import chatterbox_wheels, qwen_gpu_setup


class ChatterboxWheelsTests(unittest.TestCase):
    def test_cuda_profiles_preserve_verified_pins_and_emit_individual_progress(self):
        for name, with_overrides in [('legacy', False), ('blackwell', False), ('blackwell', True)]:
            with self.subTest(profile=name, overrides=with_overrides), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                shutil.copytree(chatterbox_wheels.ROOT / 'config', root / 'config')
                venv = root / '.runtime/voice-training-venv'
                venv.mkdir(parents=True)
                requirements = venv / ('chatterbox-requirements-' + 'a' * 32 + '.txt')
                overrides = venv / ('chatterbox-overrides-' + 'a' * 32 + '.txt') if with_overrides else None
                requests = []
                output = io.StringIO()

                def download(url, file, spec, *, fallback_urls, progress, **_):
                    if name == 'blackwell':
                        # Independent pins for the same Windows CPython 3.11 CUDA wheels.
                        package = file.name.split('-', 1)[0]
                        filename, size, digest = qwen_gpu_setup.CUDA[package]
                        self.assertEqual(file.name, filename)
                        self.assertEqual(spec, {'bytes': size, 'sha256': digest})
                    requests.append(url)
                    self.assertEqual(fallback_urls[0], url.replace('download-r2.', 'download.'))
                    self.assertEqual(fallback_urls[1], url.replace(
                        'https://download-r2.pytorch.org', 'https://mirror.nju.edu.cn/pytorch'
                    ))
                    self.assertEqual(len(spec['sha256']), 64)
                    progress('download', spec['bytes'] // 2)
                    return file

                with patch.object(chatterbox_wheels, 'installed', return_value=False), patch.dict(
                    os.environ, {'CAPRI_INSTALL_FILE_PROGRESS': '1'}
                ):
                    chatterbox_wheels.prepare(root, name, requirements, overrides, download=download,
                                             emit=lambda value, **_: print(value, file=output))
                self.assertEqual(len(requests), 2)
                self.assertNotIn('0.00 GB', output.getvalue())
                events = [json.loads(line) for line in output.getvalue().splitlines() if line.startswith('{')]
                # Observed Content-Length on both official PyTorch hosts.
                sizes = (2532350702, 4163304) if name == 'legacy' else (2867372330, 1950314)
                self.assertEqual([line['total'] for line in events],
                                 [size for size in sizes for _ in range(2)])
                self.assertEqual(events[-1]['stageFraction'], 1)
                self.assertAlmostEqual(events[0]['received'] / events[0]['total'], 0.5, places=6)
                self.assertTrue(all(line['capriFileTransfer'].endswith('.whl') for line in events))
                for file in [requirements, *([overrides] if overrides else [])]:
                    lock = file.read_text(encoding='utf-8')
                    self.assertIn('torch @ file:', lock)
                    self.assertIn('torchaudio @ file:', lock)
                    self.assertEqual(lock.count('#sha256='), 2)

    def test_unknown_wheel_cannot_inherit_the_size_of_an_older_profile(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree(chatterbox_wheels.ROOT / 'config', root / 'config')
            config = root / 'config/voice-runtime.json'
            spec = json.loads(config.read_text(encoding='utf-8'))
            spec['profiles']['blackwell']['torchaudio'] = '9.9.9+cu128'
            config.write_text(json.dumps(spec), encoding='utf-8')
            lock = root / '.runtime/voice-training-venv' / ('chatterbox-requirements-' + 'b' * 32 + '.txt')
            with patch.object(chatterbox_wheels, 'installed', return_value=False):
                with self.assertRaisesRegex(ValueError, 'wheel size'):
                    chatterbox_wheels.prepare(root, 'blackwell', lock,
                                             download=lambda *a, **k: self.fail('unexpected download'))
            self.assertFalse(lock.exists())

    def test_matching_installed_pytorch_does_not_need_more_downloads(self):
        with patch.object(chatterbox_wheels, 'installed', return_value=True):
            chatterbox_wheels.prepare(chatterbox_wheels.ROOT, 'blackwell', None,
                                     download=lambda *_a, **_k: self.fail('Requested cached packages'))

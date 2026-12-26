"""The isolated ASR entrypoint must load its own venv on every desktop platform."""
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
BOOTSTRAP = ROOT / 'integrations' / 'asr_runtime' / 'bootstrap.py'


class BootstrapTests(unittest.TestCase):
    def test_worker_uses_the_managed_interpreter_site_packages(self):
        venv = ROOT / '.runtime' / 'asr-venv'
        version = f'python{sys.version_info.major}.{sys.version_info.minor}'
        for platform in ('win32', 'linux', 'darwin'):
            with self.subTest(platform=platform):
                executable = venv / ('Scripts/python.exe' if platform == 'win32' else 'bin/python')
                packages = (venv / 'Lib' / 'site-packages' if platform == 'win32'
                            else venv / 'lib' / version / 'site-packages')

                def start_worker(module, *, run_name):
                    self.assertEqual(module, 'integrations.asr_runtime.worker')
                    self.assertEqual(run_name, '__main__')
                    self.assertEqual(sys.path[-2:], [str(ROOT), str(packages)])

                with patch.object(sys, 'platform', platform), \
                        patch.object(sys, 'executable', str(executable)), \
                        patch.object(sys, 'path', sys.path.copy()), \
                        patch.object(sys, 'argv', [str(BOOTSTRAP)]), \
                        patch.object(runpy, 'run_module', side_effect=start_worker) as start:
                    runpy.run_path(str(BOOTSTRAP), run_name='__main__')
                    start.assert_called_once()

    def test_reviewed_recording_transcription_keeps_its_existing_entrypoint(self):
        with patch.object(sys, 'path', sys.path.copy()), \
                patch.object(sys, 'argv', [str(BOOTSTRAP), '--transcribe-recordings']), \
                patch.object(runpy, 'run_module') as start:
            runpy.run_path(str(BOOTSTRAP), run_name='__main__')
            start.assert_called_once_with('integrations.voice_training.review_recordings',
                                          run_name='__main__')


if __name__ == '__main__':
    unittest.main()

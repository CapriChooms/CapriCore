"""Installation-local caches that survive replacement of the voice virtualenv."""
import hashlib
import os
import stat
import sys
from functools import lru_cache
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path


@lru_cache(maxsize=1)
def runtime_key():
    # Numba also checks the CPU, source stamp and compiled function signature.
    packages = ('numba', 'llvmlite', 'numpy', 'librosa', 'scipy', 'soxr', 'soundfile',
                'torch', 'torchaudio', 'safetensors', 'chatterbox-tts')
    versions = [sys.implementation.cache_tag, sys.platform]
    for package in packages:
        try:
            versions.append(version(package))
        except PackageNotFoundError:
            versions.append('-')
    return hashlib.sha256('|'.join(versions).encode()).hexdigest()[:24]


def cache_dir(root, name):
    """Never follow a redirected cache directory or put generated files in a voice pack."""
    directory = root
    for part in ('.runtime', 'voice-cache', name):
        directory = directory / part
        directory.mkdir(mode=0o700, exist_ok=True)
        info = directory.lstat()
        if not stat.S_ISDIR(info.st_mode) or getattr(info, 'st_file_attributes', 0) & 0x400:
            raise OSError('Invalid voice cache directory')
    return directory


def configure_numba(root):
    # Called before importing Chatterbox, which imports librosa through Perth.
    try:
        directory = cache_dir(root, 'numba-' + runtime_key())
    except OSError:
        return False
    os.environ['NUMBA_CACHE_DIR'] = str(directory)
    return True


def precompile(root):
    if not configure_numba(root):
        return False
    # Import the modules that compile audio kernels eagerly. No model, reference
    # recording, GPU context or network access is needed for this step.
    import librosa.core.audio
    import librosa.util.utils
    import librosa.core.pitch
    return True


if __name__ == '__main__':
    try:
        ready = precompile(Path(__file__).resolve().parents[2])
    except Exception as error:
        print(f'Voice cache deferred ({type(error).__name__}).')
    else:
        print('Voice audio kernels ready.' if ready else 'Voice cache deferred.')

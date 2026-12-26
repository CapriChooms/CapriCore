"""Bounded startup status for native exits that precede the authenticated server."""
import os
import time
import ctypes
import errno
import re


def memory_status():
    if os.name != 'nt':
        return None
    class MemoryStatus(ctypes.Structure):
        _fields_ = [('length', ctypes.c_ulong), ('load', ctypes.c_ulong)] + [(name, ctypes.c_ulonglong) for name in ('totalPhysical', 'availablePhysical', 'commitLimit', 'availableCommit', 'totalVirtual', 'availableVirtual', 'extendedVirtual')]
    value = MemoryStatus(); value.length = ctypes.sizeof(value)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(value)):
        return None
    return {name: getattr(value, name) for name in ('totalPhysical', 'availablePhysical', 'commitLimit', 'availableCommit')}


def startup_failure(error):
    name = type(error).__name__
    detail = str(error)
    native = getattr(error, 'winerror', None)
    if native == 1455 or re.search(r'(?:os error|winerror)\s*1455\b', detail, re.I):
        code = 'CAPRI_VOICE_COMMIT_LIMIT'
    elif native in (126, 127, 1114) or re.search(
        r'DLL load failed|cannot open shared object file|\bWinError\s*(?:126|127|1114)\b'
        r'|^Could not find module .+\.(?:dll|pyd)[\'"] \(or one of its dependencies\)',
        detail,
        re.I,
    ):
        code = 'CAPRI_VOICE_NATIVE_LIBRARY'
    elif re.search(r'no kernel image|not compatible with the current PyTorch', detail, re.I):
        code = 'CAPRI_VOICE_GPU_ARCH'
    elif re.search(r'GPU compute is unavailable', detail, re.I):
        code = 'CAPRI_VOICE_GPU_UNAVAILABLE'
    elif name == 'OutOfMemoryError' or re.search(r'(?:CUDA|HIP) out of memory', detail, re.I):
        code = 'CAPRI_VOICE_CUDA_OOM'
    elif name == 'MissingSpeechModel':
        code = 'CAPRI_VOICE_MODEL_MISSING'
    elif isinstance(error, ModuleNotFoundError):
        code = 'CAPRI_VOICE_DEPENDENCIES'
    elif isinstance(error, PermissionError):
        code = 'CAPRI_VOICE_ACCESS_DENIED'
    elif native == 10048 or getattr(error, 'errno', None) in (errno.EADDRINUSE, 10048):
        code = 'CAPRI_VOICE_PORT_BUSY'
    else:
        code = 'CAPRI_VOICE_STARTUP_FAILED'
    return dict(code=code, errorClass=name, memory=memory_status())


class VoiceStartupStatus:
    """Replace one small private record as bootstrap progresses, including before Torch imports."""

    def __init__(self, root):
        self.file = root / 'data/run/voice-startup-status.json'
        self.stage = 'voice-imports'
        self.started = time.perf_counter()

    def record(self, stage=None, error=None):
        from integrations.voice_training.dataset import write_json
        if stage is not None:
            self.stage = stage
        try:
            value = dict(schemaVersion=1, pid=os.getpid(), at=int(time.time() * 1000),
                         startupStage=self.stage, elapsedMs=round((time.perf_counter() - self.started) * 1000))
            if error is not None:
                value.update(startup_failure(error))
            write_json(self.file, value)
        except Exception:
            pass  # A diagnostic write must never prevent speech from starting.

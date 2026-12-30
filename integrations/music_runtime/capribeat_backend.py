"""Optional CapriBeat backend for the existing 16 kHz music worker."""
import ctypes as ct
import os
from pathlib import Path
import sys
import weakref

import numpy as np

if __package__:
    from .tempo import UNKNOWN, TempoTracker
else:
    from tempo import UNKNOWN, TempoTracker


class NativeTrackerError(Exception):
    """The native tracker rejected a validated block or failed to initialize."""


def load_library():
    name = "capribeat.dll" if os.name == "nt" else (
        "libcapribeat.dylib" if sys.platform == "darwin" else "libcapribeat.so"
    )
    lib = ct.CDLL(str(Path(__file__).resolve().parent / "capribeat" / name))
    lib.capri_create.argtypes = []
    lib.capri_create.restype = ct.c_void_p
    lib.capri_destroy.argtypes = [ct.c_void_p]
    lib.capri_destroy.restype = None
    lib.capri_feed.argtypes = [
        ct.c_void_p, np.ctypeslib.ndpointer(np.float32, ndim=1, flags="C_CONTIGUOUS"),
        ct.c_uint, ct.POINTER(ct.c_uint64),
    ]
    lib.capri_feed.restype = ct.c_int
    return lib


class CapriBeat:
    def __init__(self, library):
        self.lib = library
        self.reset()

    def reset(self):
        if hasattr(self, "close"):
            self.close()
        self.handle = self.lib.capri_create()
        if not self.handle:
            raise NativeTrackerError("CapriBeat initialization failed")
        self.close = weakref.finalize(self, self.lib.capri_destroy, self.handle)
        self.sample_count = self.period = self.nonmusic = 0
        self.beats = (ct.c_uint64 * 2)()

    def accept(self, samples):
        pcm = np.asarray(samples, dtype=np.float32)
        if pcm.ndim != 1 or not 0 < pcm.size <= 16000 or not np.isfinite(pcm).all():
            raise ValueError("Invalid tempo samples")
        if not self.close.alive:
            raise RuntimeError("Closed tracker")
        self.period = self.lib.capri_feed(
            self.handle, np.ascontiguousarray(np.clip(pcm, -1, 1)), pcm.size, self.beats
        )
        if self.period < 0:
            raise NativeTrackerError("Invalid CapriBeat block")
        self.sample_count += pcm.size

    def estimate(self, music=True, retain_history=False):
        if not music:
            self.nonmusic = 0 if retain_history else self.nonmusic + 1
            if self.nonmusic == 3:
                # A fresh instance also clears STFT history, unlike btt_clear.
                self.reset()
            return dict(UNKNOWN)
        self.nonmusic = 0
        previous, stamp = self.beats
        if not self.period or not previous or stamp <= previous:
            return dict(UNKNOWN)
        # Compare the predicted beat position with the input packet end,
        # not wall time. The FIR waits for right context, but starts at t=0.
        elapsed = self.sample_count * 441 / 160 - stamp
        if elapsed > 2 * self.period:
            return dict(UNKNOWN)
        # Interval agreement is a quality indicator, not a probability.
        error = abs((stamp - previous) / self.period - 1)
        if error >= 0.1:
            return dict(UNKNOWN)
        return {
            "tempo": round(60 * 44100 / self.period, 3),
            "tempoConfidence": round(1 - error / 0.1, 6),
            "beatPhase": min(0.999999, round((elapsed / self.period) % 1, 6)),
        }


def create_tracker():
    try:
        return CapriBeat(load_library())
    except (OSError, AttributeError, MemoryError, NativeTrackerError):
        print("CapriBeat unavailable; using built-in tempo tracker", file=sys.stderr)
        return TempoTracker()

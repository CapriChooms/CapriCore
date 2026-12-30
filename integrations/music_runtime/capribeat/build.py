"""Build the optional library locally. Never invoked by the worker."""
import os
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parent
output = root / ("capribeat.dll" if os.name == "nt" else
                 "libcapribeat.dylib" if sys.platform == "darwin" else "libcapribeat.so")
flags = ["-Drandom=rand", "-static-libgcc"] if os.name == "nt" else ["-fPIC"]
subprocess.run(
    [os.environ.get("CC", "gcc"), "-O3", "-std=gnu11", "-shared", *flags,
     "bridge.c", *sorted(str(p.relative_to(root)) for p in (root / "src").glob("*.c")),
     "-lm", "-o", str(output)], cwd=root, check=True,
)

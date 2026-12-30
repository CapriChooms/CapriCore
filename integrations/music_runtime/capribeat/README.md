# CapriBeat: optional tempo backend

The default is still the NumPy tracker. The optional native backend runs inside
the existing music worker, not in the capture thread. It uses the same capture
permissions, model, music/speech decision and desktop event schema. It does not
start capture, download a library or save PCM.

## A/B on Windows x64

From a trusted source checkout with Python and MinGW-w64 GCC on PATH, run in
PowerShell before starting the desktop app:

    python -B integrations/music_runtime/capribeat/build.py
    $env:CAPRI_MUSIC_TEMPO = 'capribeat'
    .\capri.cmd

Use the usual music listening and automatic BPM controls. Fully exit before
changing backends. Remove the override and relaunch for the original tracker:

    Remove-Item Env:CAPRI_MUSIC_TEMPO
    .\capri.cmd

The build produces a local, ignored library next to build.py. Build it for
the worker architecture. No binary is shipped. Missing library or exports,
or initialization failure, selects the original tracker. No custom library
path is accepted. If the running library reports a processing failure, the
worker drops that packet, clears the desktop beat anchor, and uses a fresh
built-in tracker for the rest of the worker session. Do not build over a library in use.

## Contract

- Mono float32 at 16 kHz. A causal FIR produces 44.1 kHz samples with 32
  input frames of right context. The first output is centered at input zero.
  Keep incomplete 128-sample hops across packets; do not zero-pad a tail.
- A session change, sequence gap or explicit reset creates fresh state.
  Non-music produces an unknown estimate; three consecutive rejected windows
  without history retention clear the tracker. The desktop's existing tempo
  hold and music gate still apply.
- Phase is measured at packet end from the last predicted beat timestamp,
  not from the time the callback arrived. The backend requires two beats
  and a recent timestamp. Confidence is a heuristic: 1 at exact interval
  agreement, falling linearly to 0 at 10% discrepancy. This is not a
  calibrated probability. The period alone is not evidence of music.
- This integration uses existing classification snapshots (500 ms packets,
  1 s inference hop). It does not provide a low-latency beat event channel
  or change the animation cadence. Real device latency is not established.

## Verify

    $env:CAPRI_REQUIRE_NATIVE_TEST = '1'
    python -B tools/verify/music-detection/test_capribeat.py
    node --test tests/music-listening-service.test.mjs

For an end-to-end check with the real desktop service, Python subprocess and
verified ONNX fixture (no device access), pass the absolute path to the
worker Python executable and the model directory:

    node tools/verify/music-detection/capribeat-smoke.mjs <python> <model-directory>

This checks synthetic 120 BPM, phase at packet end and a sequence gap.
The worker test also needs the existing verified detector fixture and ONNX
Runtime; other native tests need NumPy only. Use the repository Node version.
The C sources adapt BTT under the adjacent MIT license; see the root
THIRD_PARTY_NOTICES.md. This is the V89 source configuration with the wide
refractory-counter fix. Do not enable fast-math or STFT resynthesis.

# Dependency security and compatibility

OpenClaw runs under the Node distribution selected by Capri. Its optional
Bun path expects a bundled copy of npm. Instead of shipping a second package
manager and its own dependency tree, the npm dependency resolves to the local
[@capri/node-cli](../packages/runtime/node-cli/bin/npm-cli.js) adapter.
It uses only the npm bundled with the executing Node distribution. The
adapter exposes no PATH binary. Bun is unsupported. Review the Node
distribution separately when updating the runtime. An application lockfile
audit does not audit tools bundled with Node.

The [security manifest](../config/dependency-security-patches.json) pins
the upstream ESM and CommonJS entry points of minimatch 11.0.28. Both must
match before startup. The [OpenClaw compatibility manifest](../integrations/openclaw-compat/patches.json)
also checks the systemd reader, which used to assume that every wildcard
was a RegExp. Version 11 uses matcher objects with a test method.
Keep the literal, pattern expansion and systemd regressions when updating.
Run a clean npm ci before testing a checkout with the new lock.

## Maintenance after 1.5.0

- Pin domutils 4.1.2 for both HTML parsers, Hono 4.13.28 for the MCP SDK
  and semver 7.8.6 for OpenClaw. The DOM regression test covers the nested
  HTML parser used by linkedom on the supported Node 24 runtime.
- Keep the Chatterbox workers headless, omit orjson and use the same
  Transformers 5.27.0 and Hub 2.6.0 stack as Cohere. Pin setuptools 84.2.1
  for Qwen and for Cohere on Python 3.12. The Qwen CPU profile uses PyTorch
  2.16.0 and TorchAudio 2.11.0 using the [stable ABI](https://docs.pytorch.org/audio/stable/installation.html).
  Both CUDA 12.8 voice profiles use the matching 2.10.0 wheels.

## Qwen speech inference

The Qwen 0.1.1 inference environment overrides Accelerate and Transformers
with 1.16.0 and 5.27.1. See the [override file](../config/qwen-inference-overrides.txt).
After syncing the locked wheels, Setup [adapts the two reviewed Qwen modules](../integrations/voice_runtime/qwen_compat.py)
for the new attention mask API, rotary embeddings and Mimi weight layout.
The adapter verifies input and output hashes and rejects unrecognized files.
The worker loads local weights with remote code and external kernels disabled.
Rebuild the environment when changing these pins. Check both speech encoding
and synthesis, including missing weights, before accepting any new hashes.

### Remaining audit findings

The legacy CUDA, Blackwell and ROCm builds have different binary constraints.
The GPU PyTorch pins and
the Chatterbox Pillow dependency still need upstream or compatibility work.
Only use verified model files and keep remote code disabled. Speech workers
also require weights-only checkpoint loads and block Pillow ImageMath,
which audio inference does not use. These controls reduce exposure but do
not clear upstream advisories.

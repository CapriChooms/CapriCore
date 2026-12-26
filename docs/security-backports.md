# Reviewed dependency security backports

Capri applies hash-pinned upstream fixes to the installed JavaScript files during
postinstall and checks them again before starting OpenClaw. The manifest is
[dependency-security-patches.json](../config/dependency-security-patches.json),
and the implementation is
[dependency-security.mjs](../packages/runtime/src/providers/dependency-security.mjs).
Unknown package versions or source hashes stop the patch operation before any
file is overwritten. Reapplying a completed patch is a no-op.

The original reviewed fixes cover the following advisories.

- **minimatch 10.2.6 and npm's bundled 10.2.5**: backport
  [upstream commit 77a0f5c](https://github.com/isaacs/minimatch/commit/77a0f5c4b80bdc641c3c930a1d9edf5ad2db57f8)
  for [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249).
  Bound optimization expansion by the configured brace limit and skip optional
  quadratic deduplication for large sets. Preserve the v10 matcher API used by
  OpenClaw.
- **npm's bundled glob 13.0.6**: backport the missing cancellation returns
  described in [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4).
  Include both raw walker modules and the actual public CommonJS/ESM bundles.
  Those bundles contain independent inlined minimatch copies, so both fixes
  apply there as well.

The original fixes cover eight executed files. Upstream package versions, copyright notices
and license files remain unchanged. The source manifest contains the exact
edits and before/after checksums; these are modified dependencies, not newly
released upstream versions. npm bundles these dependencies and ignores normal
root overrides for them. A blanket minimatch-major override also changes APIs
used by OpenClaw, so it is not a substitute for this reviewed integration.

`npm audit` is primarily version based and can still report these original
versions and their dependency cascades. Capri does not relabel versions or hide
those results. The mitigation claim is specific to the documented changes and
the verified file hashes, not a claim that the dependency graph has no possible
vulnerabilities.

Regression fixtures cover amplification limits, ordinary matches, retained v10
APIs, inlined bundle copies, cancellation after the first filesystem read,
idempotence and rejection of unknown source. Independent bounded before/after
checks reduced the amplification fixture from 256 to 64 patterns at a limit of
64, and aborted traversal from 40 directory reads to one, with no new reads
after rejection. These fixtures contain no user files or model requests.

## Dependency updates in 1.4.0

The OpenClaw dependency graph uses `cross-spawn` 7.1.0, `ws` 8.23.0 and `tar`
8.0.2. The versions are pinned in the npm lock and verified in the installed
graph. The `tar` copy bundled with npm 12.2.2 remains at 7.5.22. The registry
also lists npm 12.2.3 with the 7.5.x tar range. Keep the bundled copy visible in
the advisory results until a compatible npm release contains a verified fix.

## Maintenance after 1.5.0

- Pin domutils 4.1.2 for both HTML parsers, Hono 4.13.28 for the MCP SDK
  and semver 7.8.6 for OpenClaw. The DOM regression test covers the nested
  HTML parser used by linkedom on the supported Node 24 runtime.
- Escape leading comment and negation markers in minimatch and the two
  inlined glob bundles ([GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)).
  Apply the brace expansion limit to ignore patterns as well
  ([GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c)).
  The patcher accepts the original bundle or its exact previously patched
  digest and verifies the final result in both cases.
- Restrict promzard template parameter names to simple identifiers
  ([GHSA-fc4x-77cm-c82f](https://github.com/advisories/GHSA-fc4x-77cm-c82f)).
  Route npm's query parser to the pinned postcss-selector-parser 7.2.1
  ([GHSA-67xj-gfww-g738](https://github.com/advisories/GHSA-67xj-gfww-g738)).
  These changes only apply to the project-local npm dependency after
  postinstall. They do not update a system npm or the CLI shipped with Node.
- The Qwen worker uses the inference API. Exclude the standalone Gradio demo
  when resolving the lock with uv. This also removes its web server, Pillow
  and orjson. Upstream declares Gradio unconditionally, so a generic pip check
  reports a missing demo dependency. The separate demo command is unsupported
  in this environment. Verify the actual model import and speech generation.
  Preserve the extra ROCm hashes when regenerating the lock.
- Keep the Chatterbox workers headless, omit orjson and use the same
  Transformers 5.27.0 and Hub 2.6.0 stack as Cohere. Pin setuptools 84.2.1
  for Qwen and for Cohere on Python 3.12. The Qwen CPU profile uses PyTorch
  2.16.0 and TorchAudio 2.11.0 using the [stable ABI](https://docs.pytorch.org/audio/stable/installation.html).
  Both CUDA 12.8 voice profiles use the matching 2.10.0 wheels.

### Remaining audit findings

Keep version-based audits enabled. The npm CLI still includes tar 7.5.22.
The checked backport of [the 7.5.24 PAX size validation](https://github.com/isaacs/node-tar/releases/tag/v7.5.24)
covers GHSA-ph3c-p786-j4rp in the raw modules and both bundles. Other tar
advisories remain open. A direct substitution with tar 8 breaks pacote archive extraction because
the stream APIs changed. The separately pinned root tar does not fix that
copy. Keep the offline extraction regression when upgrading npm.

The legacy CUDA, Blackwell and ROCm builds have different binary constraints.
Qwen 0.1.1 pins Transformers 4.57.3 and Accelerate 1.12.0. These pins and
the Chatterbox Pillow dependency still need upstream or compatibility work.
Run only the verified model files and keep remote code disabled. These
controls reduce exposure but do not clear upstream advisories.

# CapriCore technical reference

[← CapriCore](../../README.md) · [Installation](../installation.md) · [All guides](../README.md)

[Requirements](#system-requirements) · [Choose a model](#hardware-profiles) · [Disk space](#free-disk-space) · [Architecture](#inside-capricore) · [Build from source](#start-from-source) · [Character Studio](#3d-character-studio)

<details>
<summary><strong>Installer scripts, character packs and voice recognition</strong></summary>

Follow the [Linux](../LINUX-PREVIEW.md) or [macOS](../macos.md) guide. These commands download the release for your desktop. Run the matching command from the source checkout.

```sh
bash scripts/install/install-capri.sh        # Linux x86-64
bash scripts/install/install-capri-macos.sh  # Apple Silicon or Intel
```

On Windows, the source package also includes **Install Capri.cmd**. For manual setup, maintenance and troubleshooting, see the [Windows commands](../../scripts/windows/README.md). Finish the wizard before starting **Capri.exe**. The Windows installer is unsigned. It bundles both characters and their English and Russian voice packs. Other builds can fetch verified character packs or use matching archives placed beside the installer. Missing runtimes and models still require downloads. [Character assets](../character-assets.md) · [Voice installation](../voice-installation.md) · [Voice packaging](../voice-distribution.md)

Windows Setup and **Settings → Voice input** let you choose the speech recognizer. **Automatic** uses language-specific defaults, including Parakeet TDT 0.6B v2 for English. Cohere Transcribe 2 and Nano download separately and run offline. Unsupported languages, including Russian, use the automatic recognizer.

</details>

## Companion controls

Drag the header to move the window or drag the character onto the desktop. Use the diamond for a compact view. In **Initiative**, choose [where and how often the character moves](../desktop-roaming.md). Open **Characters** to switch, repair or remove a character and its voices.

Change [communication style](../communication-styles.md) for the next reply while keeping your edited personality. Switch between a [local model](../models.md) and [an API connection](../external-api.md) without clearing the conversation. [More companion controls](../companion-controls.md)

## Privacy and safety

Local inference keeps model requests on the PC. Selecting a cloud API sends the
request context, relevant memory and enabled tool results to that provider.
Screen images are shared when vision is enabled and used. Optional downloads still
contact their hosting services. Review permissions before enabling desktop tools.

API credentials are encrypted for the Windows account. Conversation history,
attachments and ordinary memory are stored locally **without full encryption**.
The separately password-protected private memory has its own protection. Diagnostic
exports are saved for review and are not uploaded automatically. See [Security](../SECURITY.md)
and [diagnostic reports](../diagnostic-reports.md).

The File access skill treats the installation folder as read-only. You can revoke [folder permissions](../file-actions.md) in **Settings → File access**. Review each additional folder, microphone and screen grant. **Esc** stops computer control. Stop **Clipping** separately to end video capture. Review [desktop permissions](../computer-control.md) and [Telegram access](../telegram-development.md) before sharing access.

## Inside CapriCore

<details>
<summary><strong>Follow a message through the runtime</strong></summary>

A text message enters through a sandboxed Electron renderer. The main process accepts IPC from the current local main frame and hands the conversation to OpenClaw. OpenClaw uses the active character’s session and workspace. Switching from Capri to Johnny selects a different session key and state directory.

For local inference, the loopback bridge accepts both Ollama-style `/api/chat` requests and OpenAI-style `/v1/chat/completions`, and forwards generation to a managed llama.cpp worker. In API mode the desktop main process holds the provider key. OpenClaw talks to a local adapter using a separate credential. Embeddings for semantic memory run locally on the CPU.

```mermaid
flowchart TD
    UI["Desktop UI"] --> Main["Electron main"]
    Main --> Session["OpenClaw session"]
    Session --> Bridge["Local bridge"]
    Bridge --> Local["llama.cpp"]
    Session --> Adapter["External API adapter"]
    Adapter --> Provider["Configured provider"]
    Session --> Memory["Character memory"]
```

[Architecture](../architecture.md) · [Desktop permissions](../computer-control.md) · [Contributing](../CONTRIBUTING.md)
</details>

<details>
<summary><strong>How the avatars move</strong></summary>

**Capri, 2D.** Her window position selects the base pose. A ledge gesture can play in that pose, while facial animation and music reactions give the same character a different response to conversation or audio. The window pull-up uses the original community animation. The sleeping pose breathes, and the headphone pose moves to the beat.

**Johnny, 3D.** A Web Worker prepares the mesh and transfers its backing buffer back to the renderer. The renderer draws with WebGL 2. While a text reply appears, the mouth follows its reveal. With voice playback, the speech level also drives mouth motion. The camera angle carries over when Johnny moves between the chat frame and the desktop.

[Mesh preparation worker](../../apps/desktop/renderer/character-mesh-worker.mjs) · [WebGL renderer](../../apps/desktop/renderer/character-mesh.mjs) · [Character profile selection](../../apps/desktop/main/character-profile.mjs)

</details>

<details>
<summary><strong>How the Windows model load target works</strong></summary>

The default target for managed local runners is **85%**, adjustable from **10–100%** during a reply. Windows enforces the CPU budget with a Job Object. Every 500 ms a helper samples GPU engine counters and adjusts how much CPU time the runner has to submit GPU work. A long-running GPU kernel can therefore overshoot the target briefly.

Lowering the slider can slow generation while the weights and context cache still occupy memory. To release their allocation, unload the model or configure idle unloading. The monitor above helps distinguish model residency from other processes.

[Feedback controller](../../apps/desktop/local-model-load-policy.mjs) · [Model residency](../../packages/runtime/src/providers/model-residency.mjs) · [Load-control guide](../local-model-load.md)

</details>

<details>
<summary><strong>What survives a model unload or restart?</strong></summary>

Character history belongs to the active profile. Timers, reminders and stopwatches belong to a separate desktop time service. The service records clocks and pending notifications in SQLite, so unloading the language model leaves a countdown running. Closing the app pauses live delivery. At the next launch, the service restores active clocks and surfaces missed reminders.

[Time service and delivery outbox](../../packages/runtime/src/time/service.mjs) · [Time-service tests](../../tests/time-service.test.mjs)

</details>

## System requirements

**Windows 10 22H2 or Windows 11, x64.** Plan for at least
**8 GiB system RAM**. Requirements above that depend on where the language model
runs and which speech components you enable.

| Inference mode                     | System RAM                                      | Dedicated GPU / VRAM                                         | Model storage                               |
| ---------------------------------- | ----------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------- |
| Cloud API (BETA)                   | 8 GiB planning minimum. Local speech needs more | No dedicated GPU required for text chat                      | No local conversation-model weights         |
| Bundled local LLM                  | See the hardware profiles below                 | Optional for CPU inference. Enough free VRAM for GPU offload | Selected model weights plus runtimes        |
| Hugging Face local GGUF (BETA)     | Depends on model, quantization and context      | Depends on model and offload. CPU execution is possible      | Selected files and temporary download space |
| Local API, such as Lemonade (BETA) | Capri plus the local server's requirements      | Depends on the server's CPU/GPU/NPU backend                  | Models managed by that server               |

**RAM, VRAM and free disk space are separate resources.** GPU-offloaded weights
use VRAM. CPU inference uses RAM, and partial offload uses both. Shared GPU memory
borrows system RAM. Leave room for Windows, games and other applications.

### API connections (BETA)

Choose **Online API** during Windows installation, or open **Settings → API connections**
to add, test and switch between saved connections.

| Provider preset                     | API base URL                                               |
| ----------------------------------- | ---------------------------------------------------------- |
| OpenRouter                          | `https://openrouter.ai/api/v1`                             |
| ProxyAPI                            | `https://api.proxyapi.ru/v1`                               |
| DeepSeek                            | `https://api.deepseek.com`                                 |
| Google Gemini                       | `https://generativelanguage.googleapis.com/v1beta/openai/` |
| Hugging Face Inference Providers    | `https://router.huggingface.co/v1`                         |
| airub                               | `https://api.airub.ru/v1`                                  |
| AI API (aiapi.network)              | `https://api.aiapi.network/v1`                             |
| Lemonade (local CPU/GPU/NPU server) | `http://127.0.0.1:13305/api/v1`                            |
| Custom                              | Your OpenAI-compatible Chat Completions endpoint           |

For cloud providers, use a key and model ID issued by the chosen provider.
For Lemonade or another loopback server, leave the key blank unless the server
requires authentication. Tool calls and images must
be supported by that exact model. Enable their switches accordingly. Cloud APIs
need an internet connection and an available provider account. Usage charges and
provider data policies apply. Messages, relevant memory and tool results are sent
to the provider. Selected screen images are sent when vision is enabled and used.

API mode skips downloading the local conversation LLM and skips loading it by
default. Keep **Skip local language model when using an API** enabled to retain
that startup behavior. Turning it off can warm an already installed local model.
The interface, semantic memory embeddings and CPU request classifier use local resources.
API chat can run if the local inference runtime or embedding weights are unavailable.
Recognition remains local. TTS is local by default, and **Settings → Spoken replies → Voice API** can independently
offload speech to an external provider and unload the local voice model.
See [external voice](../external-tts.md) for setup and privacy details. A model
served by Lemonade on the same PC still consumes that PC's resources.

### Hugging Face models (BETA)

For **local language models**, choose Hugging Face in the installer, then select
a model in **Settings → Language model**. Capri downloads a selected **GGUF**
quantization, including all parts of split GGUF models, and imports it into the
managed llama.cpp runtime. The model architecture must be supported by that runtime.
Vision also needs compatible model/projector files. Tool and image support are
checked separately. Arbitrary Transformers/Safetensors repositories are not
automatically compatible.

Memory use depends on the chosen weights, quantization, context and GPU offload.
Until you select a model, RAM and VRAM requirements are **unknown**. Check the selected model's estimates and available
memory before downloading. Local models need no cloud API account. Gated Hub
repositories may require accepting their license and providing an HF token.

For **voice**, the supported adapters include Chatterbox Turbo (English),
Chatterbox Multilingual and **Qwen3-TTS 0.6B Base (CPU, BETA)**. Qwen3-TTS adds an
estimated **4–8 GiB RAM**, needs no dedicated VRAM for synthesis and may run slower
than real time. Language availability depends on the adapter. Downloading an
arbitrary Hub TTS model does not make it compatible or guarantee Capri's voice.

### Hardware profiles

These planning figures cover one conversation with **32K context** and the
bundled quantizations. VRAM figures describe model consumption, while system RAM
targets describe total PC capacity. They do not include optional speech.

| Text model            | Estimated model VRAM in use | System RAM target with a suitable GPU | Conservative CPU-fallback RAM target |
| --------------------- | --------------------------- | ------------------------------------- | ------------------------------------ |
| Qwen3.5 0.8B          | 1.3–2.2 GiB                 | 8 GiB                                 | 8 GiB                                |
| Qwen3.5 2B            | 2.8–4 GiB                   | 8 GiB                                 | 16 GiB                               |
| Qwen3.5 4B            | 4–6 GiB                     | 12 GiB                                | 24 GiB                               |
| Qwen3.5 9B            | 7–10 GiB                    | 16 GiB                                | 32 GiB                               |
| Ministral 3 3B (BETA) | 3.5–6 GiB                   | 12 GiB                                | 16 GiB                               |
| Gemma 4 E2B (BETA)    | 8–12 GiB                    | 16 GiB                                | 24 GiB                               |

GPU acceleration uses the installed llama.cpp Vulkan backend and a compatible driver. A card
needs additional headroom for the display, other applications and any GPU voice.
CPU execution and partial offload can be slower and consume more system RAM.

**Leave room for the rest of the system when choosing a 9B model.**
The 16 GiB RAM target assumes text-only use and a working GPU backend. Windows, the browser, Capri's core,
CPU speech recognition and optional TTS still need system RAM. Loading peaks,
longer context and driver-managed shared memory can increase it further. On a
16 GiB PC, start with 2B/4B and speech off, or use an external API. Check how much of the model actually runs on the GPU. Diagnostic reports include
`resources.json` with the local model's resident CPU/GPU allocation counters and
Capri's process working sets, separately from total system usage.

### Optional speech and local components

| Enabled component                       | Additional RAM estimate | Additional VRAM estimate |
| --------------------------------------- | ----------------------- | ------------------------ |
| English Chatterbox voice                | 2–4 GiB                 | 2.5–4 GiB                |
| Multilingual Chatterbox voice (BETA)    | 3–6 GiB                 | 3–6 GiB                  |
| Hugging Face Qwen3-TTS CPU voice (BETA) | 4–8 GiB                 | 0 GiB                    |
| English recognition on CPU              | 1–3 GiB                 | 0 GiB                    |
| Multilingual recognition on CPU         | 2–5 GiB                 | 0 GiB                    |
| CPU request classifier                  | 0.1–0.5 GiB             | 0 GiB                    |

The app/core and transient memory retrieval have a separate planning allowance of
**2–4 GiB RAM** and approximately **0.2–1.2 GiB graphics memory**. A discrete GPU
is not required for the interface. Larger context, images and model loading can
increase peaks. Actual usage varies. Chatterbox voice uses NVIDIA CUDA or experimental support for selected
AMD ROCm GPUs on Windows 11. Qwen3-TTS provides the separate CPU voice option.
See [AMD voice requirements](../amd-voice.md) and [hardware policy](../hardware.md).

**Settings → API connections → AI apps and ChatGPT plan** can discover installed
AI apps and local model servers. Add a detected local server or authorize a
separate ChatGPT plan connection through the official sign-in flow. Claude and
Gemini use their API-key connections. App logins and conversations are not
imported. See [AI app connections](../desktop-ai-providers.md).

### Free disk space

For reference, the current **API text-only** clean-install estimate is roughly
**3 GiB of downloads and 8 GiB free disk space**, including runtimes and local
helpers, with recognition and voice deselected. Local LLMs, speech packs and
their dependencies add to this. Hugging Face imports use the verified downloaded weights directly.

The installer recalculates downloads and required free space for the selected
components and checks the destination drive before installation. Keep extra room
for updates and personal data. RAM/VRAM estimates update with component choices.
Hugging Face estimates appear after you choose a file. Older installers
can have different estimates and component choices.

## Start from source

For manual local-model development on Windows 10/11 x64, install Node.js 24.22.3
(or a compatible later 24.x), npm and the [llama.cpp Windows x64 Vulkan runtime](https://github.com/ggml-org/llama.cpp/releases/tag/b13030). Set `CAPRI_LLAMA_PATH` to the full path of `llama-server.exe` before starting Capri. Open the
extracted or cloned folder containing **package.json** and run the following commands.

```powershell
node --version
npm --version
npm ci
npm run doctor
npm run setup
npm run models:pull
npm run desktop
```

`node --version` should show `v24.22.3` or a newer 24.x version. `npm ci` installs
the JavaScript libraries from the lockfile. Wait for it to finish successfully
before continuing. If startup reports `Cannot find module` or
`ERR_MODULE_NOT_FOUND`, repeat `npm ci` in this folder. If `node` or `npm` is not
recognized, install Node.js with npm and reopen PowerShell, or use the [Windows Setup wizard](../installation-wizard.md). [Detailed setup and repair](../installation.md).

Setup explains hardware profiles and saves an ignored local override. The model command downloads the selected text model and memory embedding model. Allow several GB of disk space. Capri manages `llama-server` locally and can reuse compatible weights from an existing model store. `npm stop` releases managed resources.

Use Setup to install the character pack when starting from a source-only checkout. Recordings and trained voice weights remain separate optional packs. Missing speech packs leave text chat available. [Installation](../installation.md).

## 3D character studio

The desktop app can also display **Johnny Silverhand · 3D**. In **Settings → Characters**, select him and choose **Install and enable**. CapriCore uses a verified local copy when available or downloads the matching model from the public GitHub release. The character model and optional voice packs are installed separately. After installation, Johnny’s card includes quality, frame rate, aviators, and guitar controls. [Desktop model and performance check](../johnny-desktop-3d.md).

On Windows, open [Character Studio 3D](<../../scripts/windows/Character Studio 3D.cmd>) to inspect a character model, combine body and facial animations, and edit poses in Blender 5. The studio opens Johnny Silverhand when his local scene is available. [Studio controls and supported files](../../tools/character-studio/README.md).

## Use and development

Build the Windows launcher with `tools/setup/create-local-launcher.ps1 -DesktopShortcut` or use `capri.cmd` from the terminal. See [desktop controls](../desktop.md), [native NPU and editor integration](../native-npu-and-coding.md) and [contributing](../CONTRIBUTING.md).

```powershell
npm run check
npm test
npm run format:check
npm run verify:dimming
npm run verify:languages
npm run release:check
npm run release:source
```

Default Node tests use fixtures. `npm run test:assets` qualifies the separately supplied full sprite pack. Python 3.11 is needed for Python checks and speech development. Source exports go into ignored `release/capri-source-*` with SHA-256 manifests and exclude private data, models and original archives. No command publishes to GitHub automatically.

See [CONTRIBUTING](../CONTRIBUTING.md), [SECURITY](../SECURITY.md), [architecture](../architecture.md) and [third-party notices](../../THIRD_PARTY_NOTICES.md). Existing installations preserve local model choices, memory and trained voice data.

## Maintaining the README

Edit the English [README](../../README.md) and its translations in this folder directly. Keep the platform buttons, Android package link and QR code together when changing releases.

Run `node tools/release/update-readme-links.mjs` from the repository root to compare the buttons with the public GitHub release. The command uses the GitHub CLI. Before publication, use `node tools/release/update-readme-links.mjs --draft=v1.5.1` with the candidate tag and an account that can read drafts. This read-only check verifies the uploaded assets and fails if a button or the QR code needs updating. Add `--private` to check the desktop and Android test builds with an authorized account after installing the workspace dependencies. Add `--write` to update the local links and QR code. Review the diff and platform table before publishing.

## Platform icons

The Windows and Apple marks use [Font Awesome Free 7.2.0](https://github.com/FortAwesome/Font-Awesome/tree/7.2.0/svgs/brands) by Fonticons, Inc. under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The Intel button adds a label. [Tux](https://commons.wikimedia.org/wiki/File:Tux.png) was created by Larry Ewing using GIMP. The Android robot is adapted from work created and shared by Google under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

The archived language icons use [flag-icons v7.3.2](https://github.com/lipis/flag-icons/tree/v7.3.2) by Panayiotis Lipiridis under the [MIT license](flags/LICENSE).

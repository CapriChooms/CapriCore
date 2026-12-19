# Install CapriCore 1.4.3

[Overview](../../README.md) · [Release notes](https://github.com/CapriChooms/CapriCore/releases/tag/v1.4.3) · [Checksums](https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/SHA256SUMS.txt) · [Skills](skills.md)

The first setup needs a connection to download the runtime, character assets and any selected models.

## Windows

1. On Windows 10 22H2 or Windows 11 x64, download [CapriSetup-1.4.3.exe](https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/CapriSetup-1.4.3.exe). The installer is unsigned. From the download folder, run `Get-FileHash .\CapriSetup-1.4.3.exe -Algorithm SHA256` in PowerShell and compare the result with the matching filename in **Checksums** above. If it differs, stop.
2. Run Setup, choose a character and language, then select a local model or **Use API**. Check the estimated download size and remaining disk space before confirming.
3. Start with a text message. If you want voice later, [install a voice](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/voice-installation.md) for your conversation language.

## Linux

The experimental Linux x86-64 build uses X11 or XWayland. From the root of the extracted [v1.4.3 source](https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-source.zip), run the installer as your regular user.

```bash
bash scripts/install/install-capri.sh
```

If you already downloaded the archive, keep its [matching checksum](https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-linux-x86_64.tar.gz.sha256) beside it. See the [Linux guide](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/LINUX-PREVIEW.md) for local installs and migration.

## macOS

The experimental macOS build targets Apple Silicon. The bundle is ad hoc signed. From the extracted [v1.4.3 source](https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-source.zip) run the following command.

```bash
bash scripts/install/install-capri-macos.sh
```

The installer places the app in `~/Applications`. If installing from a downloaded archive, keep its [matching checksum](https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-macOS-arm64.zip.sha256) beside it. See the [macOS guide](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/macos.md) for first launch and recovery.

## Hardware profiles

| Windows system RAM | Where to start                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8 GiB              | Try text chat through an [API connection](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/external-api.md). Check the provider's costs and privacy terms. |
| 16 GiB             | Try a local Qwen3.5 2B or 4B model with speech off. Leave room for other apps.                                                                                      |
| 32 GiB or more     | Consider a larger model after checking available VRAM, context length and speech requirements.                                                                      |

These are starting points. **Settings → Resource monitoring** separates RAM and VRAM use. [Compare models](https://capri-core.com/#install/configurator) or review [memory estimates](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/README.md#hardware-profiles).

## Characters

Open **Settings → Characters**. Select Capri or Johnny Silverhand and choose **Install and enable**. You can install voices separately. If the character files are damaged, use **Repair character** in the warning to restore them while keeping your history.

![Character picker with Capri selected and Johnny Silverhand available](showcase/characters.webp)

Open **Avatar gallery** to preview Capri’s poses. Drag her to a window edge on your desktop to see how she sits or hangs.

![Avatar gallery with standing, hanging and sitting poses](showcase/avatar-gallery.webp)

## Updates

On Windows, check **Settings → Updates** or run Setup again in the existing installation folder. On Linux and macOS, rerun the platform installer. Check the [latest public release](https://github.com/CapriChooms/CapriCore/releases/latest) before choosing an archive.

## Start from source

To reproduce the published Windows app, use the [v1.4.3 tag](https://github.com/CapriChooms/CapriCore/tree/v1.4.3). Install Node.js 24.22.3 or a later 24.x with npm. For local generation, set `CAPRI_LLAMA_PATH` to the full path of `llama-server.exe` from the [llama.cpp b13030 Windows Vulkan release](https://github.com/ggml-org/llama.cpp/releases/tag/b13030).

```powershell
git clone --branch v1.4.3 --single-branch https://github.com/CapriChooms/CapriCore.git
cd CapriCore
npm ci
npm run doctor
npm run setup
npm run models:pull
npm run desktop
```

Use `npm stop` to stop managed services. For changes targeting the default branch, see [Contributing](../../CONTRIBUTING.md).

## Media credits

The screenshots show the Windows 1.4.3 interface with a sample conversation and an indexed [studio note](showcase/Session%20notes.md). The linked trailers show releases 1.0 and 1.4. The character illustrations and poses are project media. Johnny Silverhand and Cyberpunk 2077 © CD PROJEKT RED.

The Windows and Apple marks use [Font Awesome Free 7.2.0](https://github.com/FortAwesome/Font-Awesome/tree/7.2.0/svgs/brands) by Fonticons, Inc. under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Tux](https://commons.wikimedia.org/wiki/File:Tux.png) was created by Larry Ewing using GIMP.

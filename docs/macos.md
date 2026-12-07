# CapriCore on Apple Silicon

## Install the published app

On an Apple Silicon Mac, run the installer from the CapriCore source checkout.

```bash
bash scripts/install/install-capri-macos.sh
```

The script checks the release archive and installs the app in `~/Applications`. Rerun it to update. To use a downloaded archive, supply `--archive /path/to/Capri-1.4.0-macOS-arm64.zip` and keep its `.sha256` file beside it. If the installer is interrupted while replacing the app, rerun it with `--recover` to restore the previous files. With `--uninstall`, the script removes the app and its own character archives. The profile remains in Application Support.

## Build from source

Build from a Capri release snapshot on an Apple Silicon Mac. Use the official Darwin arm64 distribution of the Node version in `.node-version`, including its npm CLI and license file. The build uses Apple's command-line tools.

```sh
npm ci
node node_modules/electron/install.js
node tools/release/build-platform-preview.mjs macos
```

Extract the ZIP in `release/platform-previews/` with Finder, `ditto -x -k` or `unzip`. The source package also needs `unzip` or Finder to extract. Open **CapriCore.app** in Finder or move it to Applications. It includes the pinned Electron, Node, OpenClaw and llama.cpp runtimes. The archive uses an ad hoc signature. Apple notarization requires a Developer ID signature. See [asset terms](character-assets.md) and [redistribution](licensing.md).

Choose a character on first launch. To install from a local archive, keep it beside the app bundle or put it in `~/Library/Application Support/CapriCore/character-artifacts`. Installed characters and preferences live in `~/Library/Application Support/CapriCore`. If a manual upgrade replaced a bundle before CapriCore could import its art, reinstall Capri's package from **Settings → Characters**.

On the first local launch, Capri lists the missing models and asks before downloading them. On a Mac with 8 GiB of memory or less, a fresh installation selects Qwen 0.8B and the existing experimental 16K context preset. This downloads up to 2.18 GB for chat and memory. Larger Macs start with Qwen 2B, up to 3.84 GB. Select **Later** to explore the interface first. Use **Reconnect** to continue setup. An API connection still needs the local embedding model for memory. Chat history, models and settings live in `~/Library/Application Support/CapriCore`. To update, quit Capri and replace the application bundle.

## First launch

If macOS blocks the first launch of the unnotarized preview, open **System Settings → Privacy & Security** and choose **Open Anyway** for CapriCore, then confirm.

Screen observation needs **System Settings → Privacy & Security → Screen & System Audio Recording**. macOS may deny it without asking. Turn CapriCore on there, then restart Capri.

## Command line

The app bundle contains Node and the Capri command-line tools. Run them with the bundled Node. They use the same installation as the app in `~/Library/Application Support/CapriCore`, so open the app once first.

```sh
APP="$HOME/Applications/CapriCore.app/Contents"
"$APP/Helpers/node" "$APP/Resources/capri/packages/runtime/bin/capri.mjs" doctor
"$APP/Helpers/node" "$APP/Resources/capri/packages/runtime/bin/capri.mjs" models
```

## What to try

Open the companion, send a message, expand the chat history, then open Settings. Click Capri in the Dock to restore the companion after hiding it or entering Focus mode. Local chat uses llama.cpp with Metal on a supported Apple GPU. The app also includes the existing avatar, themes and releases panel. Updates points to the public macOS archive when a newer build is available.

Native speech packs and wake-word setup, multi-display capture, desktop input, Spotify desktop control, system-audio capture and the virtual call devices still depend on Windows helpers. Intel Macs and distribution through Gatekeeper with a Developer ID signature need separate qualification.

## Verify a built app

```sh
node tools/verify/verify-platform-preview.mjs "/path/to/CapriCore.app"
```

This opens the packaged app in a temporary home and sends a message through its interface to a loopback fixture. The verifier checks window recovery, platform updates, and persistence of the active character, history and window setting across a restart. If the matching Johnny archive is beside the app, it verifies the archive checksum, installs the character and checks that the 3D rendering works and the chat histories stay separate. The bundle signature is verified after shutdown.

Two optional checks use pinned Qwen 0.8B and BGE-M3 layers already present in the checkout's `data/models`. Each starts with a fresh test profile and removes its temporary model copies after shutdown.

- `--local` asks “How are you?” through Capri's direct local conversation route and expects a completed reply from Qwen.
- `--agent` sends an arithmetic question through OpenClaw with the full agent prompt and checks both the answer and the provider trace. It uses a 16K context and sets the test profile's temperature to zero. On an 8 GB M1, Qwen 0.8B answered “Seven plus five is 12.” With default sampling, the same model sometimes tried a disabled calculator skill until the gateway stopped the turn. A 32K run on this Mac timed out.

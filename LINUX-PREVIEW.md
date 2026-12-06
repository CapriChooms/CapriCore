# CapriCore for Linux

The Linux build uses the shared Capri release source and the [1.1.2 community port by Frkn97](https://github.com/CapriChooms/CapriCore/issues/64). It uses Electron's X11 backend with an X11 or XWayland desktop session. Release archives are built for x86-64. On arm64, run the release source with an arm64 Node.js and an arm64 `llama-server`.

Extract the archive to a writable directory. Install Node.js 24.22.3 or a newer 24.x release, npm, and the Linux libraries required by Electron. Run these commands from the directory containing `package.json`.

```sh
npm ci && bash start-capri.sh
```

`npm ci` does not download Electron. The launcher downloads it on the first start. Allow about 1.6 GB of disk space for the installed folder before models. A live session keeps its files in memory and can run out of space.

Choose a character on first launch. For local installation, keep the matching archive beside the extracted CapriCore folder or inside its `character-artifacts` subdirectory. The app verifies the archive before installing it. A fresh extraction has its own profile. Keep your previous folder and back up its profile before moving to another extraction.

The launcher accepts the Node executable from PATH or the absolute path in `CAPRI_NODE_PATH`. Re-running the launcher shows a running Capri instance. Install a compatible Linux build of `llama-server` and put it on PATH or set `CAPRI_LLAMA_PATH` to its absolute path. Run `npm run models:pull` to prepare the local model and memory model. If you use a remote chat API, prepare the local memory model with `npm run models:pull -- --embedding-only`, then configure the provider in **Settings → API connections**.

Run `llama-server --version` before setting up local models. Qwen4 needs [llama.cpp b13030](https://github.com/ggml-org/llama.cpp/releases/tag/b13030) or newer. If the loader reports a missing `GLIBC_…` version, use a llama.cpp build for your distribution or build llama.cpp on that distribution.

On Ubuntu 24.04, Chromium's sandbox may require an [AppArmor profile](https://discourse.ubuntu.com/t/ubuntu-24-04-lts-noble-numbat-release-notes/39890) with `userns` for the exact path to this installation's Electron binary. Keep the Chromium sandbox enabled.

## Desktop integration

Capri's windows use the WM class `capricore`. To give them a launcher icon, add a `.desktop` entry that runs `start-capri.sh` from the extracted folder and sets `StartupWMClass=capricore`.

Settings keeps API keys in the desktop's secret store. On KDE Plasma this is KDE Wallet. If the wallet is locked or not yet created, Settings shows that secure storage is unavailable after a short wait. KDE may open its wallet setup window behind Capri; answer it or close it to continue.

Screen observation on Wayland goes through the desktop's screen-sharing portal. The portal asks you to choose a screen. If no screen is shared within 20 seconds, Capri stops waiting and says so. The dialog may open behind Capri.

## Installation stops or Capri does not open

On CachyOS and Arch, check `node --version` before running npm. Use Node.js
24.22.3 or a newer 24.x version. Arch provides this series as
[`nodejs-lts-krypton`](https://archlinux.org/packages/extra/x86_64/nodejs-lts-krypton/).

`npm warn deprecated node-domexception@1.0.0` is a warning from a transitive
dependency. Wait for npm to finish. If it exits with an error or stops making
progress, rerun the dependency step from the extracted Capri folder to see
its progress and any failing install script.

```sh
node --version
npm --version
npm ci --foreground-scripts --loglevel verbose
```

The first launch can show `Downloading Electron binary...` before the window
opens. Once Capri opens, that download has finished. The launcher keeps the
terminal busy until you quit Capri.

If npm succeeds and the launcher still fails, run the Electron download
separately to see its output, then launch Capri.

```sh
node node_modules/electron/install.js && bash start-capri.sh
```

When reporting a failure, include the command you ran, the Node and npm
versions, and the final error lines. If the terminal hangs, include its last
lines and how long it stayed there.

## Spoken replies

For offline speech, install the [eSpeak NG](https://github.com/espeak-ng/espeak-ng) package using your distribution's package manager. On Debian and Ubuntu, use `sudo apt install espeak-ng`. Choose your language in **Settings → Spoken replies → Voice models**, select **System voice · eSpeak NG**, then click **Use this voice model**. Enable **Spoken replies** to hear it.

The system voice uses the CPU and the language data installed on your machine. Its voice is provided by eSpeak NG. The trained Capri voice packs use the Windows installer. You can also configure a compatible **Voice API** for spoken replies.

Voice input is not available on Linux. Microphone recognition and the wake phrase need the Windows speech components.

Capri checks for Linux x86-64 releases on startup and every 30 minutes. In **Settings → Updates**, choose **Open on GitHub** to download the archive. Public Linux archives are available without a GitHub account. Enable experimental updates in Settings to see previews as well as stable releases.

Release assets use `Capri-<version>-linux-x86_64.tar.gz`. Each release has its own version tag. Keep the package name and include a SHA-256 digest so Capri can recognize the Linux asset. Windows native desktop actions and Windows speech setup tools require the Windows build.

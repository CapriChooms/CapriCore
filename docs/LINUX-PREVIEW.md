# CapriCore for Linux

The Linux build uses the shared Capri release source and the [1.1.2 community port by Frkn97](https://github.com/CapriChooms/CapriCore/issues/64). It uses Electron's X11 backend with an X11 or XWayland desktop session. Release archives are built for x86-64. On arm64, run the release source with an arm64 Node.js and an arm64 `llama-server`.

## Install a downloaded archive

From the [latest release](https://github.com/CapriChooms/CapriCore/releases/latest), download the versioned Linux x86-64 archive and the matching file ending in `.tar.gz.sha256`. Keep both files together. From the root of the source checkout, run the following command with the actual archive path.

```bash
bash scripts/install/install-capri.sh --archive /path/to/Capri-1.5.1-linux-x86_64.tar.gz
```

## Install with the script

To download the archive automatically, run the installer as your regular user from the CapriCore source checkout.

```bash
bash scripts/install/install-capri.sh
```

The installer checks the release archive, installs the runtime and registers the `capri` command. Rerun it to update. Use `--archive /path/to/Capri-1.5.1-linux-x86_64.tar.gz` to supply a downloaded archive and keep its `.sha256` file beside it. With `--no-system-packages`, install required system libraries separately. `--no-llama` skips the optional local model server for API use.

### Import an existing installation

To move an existing profile from an extracted CapriCore folder into the scripted installation, pass its folder explicitly. Quit CapriCore before importing. The original folder remains available.

```bash
bash scripts/install/install-capri.sh --migrate-from /path/to/current/CapriCore
```

`--rollback` restores the previous scripted app version while keeping the current profile. `--uninstall` removes the scripted installation and launchers while retaining profile data. Add `--purge-data` if you also want to remove the profile and models.

## Manual installation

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

The installer registers `capri.desktop` with `StartupWMClass=capri`. For a portable copy, use `~/.local/share/applications/capricore.desktop`, point it at the extracted `start-capri.sh` and set `StartupWMClass=capricore`. Matching filenames help the desktop portal identify the requesting app.

Settings keeps API keys in the desktop's secret store. On KDE Plasma this is KDE Wallet. If the wallet is locked or not yet created, Settings shows that secure storage is unavailable after a short wait. KDE may open its wallet setup window behind Capri; answer it or close it to continue.

Screen observation on Wayland uses the desktop's screen-sharing portal. The dialog may open behind Capri. If the portal rejects a request or returns no sources, click **Refresh sources** and choose **Monitor** or **Window** to try just that type. Select the source in the system dialog, then click **Start observation**. Closing the dialog stops the attempt. A request times out after 20 seconds.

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

## Window commands in the private preview

On X11, try “Open Firefox” or “Maximize Firefox”. The preview needs `wmctrl`, `gtk-launch` and `xprop` in `/usr/bin`. The installer adds them with your other system packages unless you pass `--no-system-packages`. Apps are found through the same desktop entries your menu uses, including Snap and Flatpak apps. Native Wayland window control is unsupported. Windows wake-word components are separate. See the [platform notes](https://github.com/CapriChooms/CapriCore/releases/latest) for testing limits.

## Updates

CapriCore checks for Linux x86-64 releases on startup and every 30 minutes. Starting with 1.4.1, choose **Download update** and then **Restart and update** in **Settings → Updates**. Installations made with the script and extracted release archives both update in their existing folder. Local conversations, memory, models and character files are kept. If installation fails, CapriCore reopens the previous version and records the reason in `logs/linux-update.log`.

CapriCore 1.4.0 opens the release page. To move from that version to 1.4.1, use the [installer](#install-with-the-script) once. Pass `--migrate-from` for an existing manually extracted folder. The 1.4.1 installation then handles later updates from Settings. Linux release downloads are public. Enable experimental updates in Settings to see previews as well as stable releases.

Release assets use `Capri-<version>-linux-x86_64.tar.gz`. Each release has its own version tag. Keep the package name and include a SHA-256 digest so Capri can recognize the Linux asset. Windows native desktop actions and Windows speech setup tools require the Windows build.

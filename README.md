<div align="center">

**English** · [Русский](docs/readme/README.ru.md) · [Português](docs/readme/README.pt-BR.md) · [Español](docs/readme/README.es.md) · [Français](docs/readme/README.fr.md) · [Deutsch](docs/readme/README.de.md) · [简体中文](docs/readme/README.zh-CN.md) · [हिन्दी](docs/readme/README.hi.md) · [العربية](docs/readme/README.ar.md) · [日本語](docs/readme/README.ja.md)

</div>

<h1 align="center"><img src="docs/readme/showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>An open-source AI companion for your desktop.</strong><br>Talk to Capri or Johnny, look up your notes, or save the last minute of a game.<br>Run a model locally or connect your own API provider.</p>

<div align="center">

**[Desktop 1.5.0](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0)** · [Android 1.0.0](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="docs/readme/windows.svg" alt="Download · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-linux-x86_64.tar.gz"><img src="docs/readme/linux.svg" alt="Download · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-arm64.zip"><img src="docs/readme/macos.svg" alt="Download · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-x64.zip"><img src="docs/readme/macos-intel.svg" alt="Download · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="docs/readme/android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>Linux and macOS are experimental. &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0">Public release 1.5.0</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#quick-installation">Setup</a> &nbsp;·&nbsp; <a href="#see-the-interface">Demos</a> &nbsp;·&nbsp; <a href="#skill-directory">Skills</a> &nbsp;·&nbsp; <a href="#privacy-and-permissions">Privacy</a> &nbsp;·&nbsp; <a href="#developers">Developers</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="docs/readme/showcase/chat-small.webp">
  <img src="docs/readme/showcase/chat.webp" width="100%" alt="Sample conversation in CapriCore 1.5.0. Capri finds a 6:30 PM soundcheck in Studio B.">
</picture>

<p align="center"><sub>Sample conversation in CapriCore 1.5.0. Capri finds a 6:30 PM soundcheck in Studio B.</sub></p>

## Quick installation

1. **Install the desktop app.** Choose your character and language. [Windows](docs/installation-wizard.md) · [Linux](docs/LINUX-PREVIEW.md) · [macOS](docs/macos.md)
2. **Pick a model.** With 16 GB of RAM and no dedicated GPU, start with a 2B model and leave voice off. To skip the chat model download, select **Online API**. [Compare hardware profiles](docs/readme/reference.md#hardware-profiles)
3. **Send a message.** Try “Give me three songs for a synthwave soundcheck.” Press <kbd>Enter</kbd>. You can turn on the microphone and spoken replies independently.

<p align="center"><a href="https://capri-core.com/#install/configurator">Choose a model</a> · <a href="docs/README.md">Guides</a> · <a href="https://discord.gg/capricore">Discord</a></p>

<details>
<summary><strong>Compare platforms and features</strong></summary>

| Platform                                               | Voice                                                        | Screen sharing                            | Clipping                      |
| ------------------------------------------------------ | ------------------------------------------------------------ | ----------------------------------------- | ----------------------------- |
| [Windows 10 22H2+ · x64](docs/installation-wizard.md)  | [Classic · Realtime](docs/readme/skills.md#computer-control) | Choose a screen or window                 | Automatic FFmpeg setup        |
| [Linux · x86-64](docs/LINUX-PREVIEW.md)                | Basic window commands on X11 (preview)                       | System picker on Wayland                  | Experimental, X11 only        |
| [macOS 13.5+](docs/macos.md)                           | Basic window commands (preview)                              | Allow screen recording in System Settings | Experimental, requires FFmpeg |
| [Android 10+](docs/readme/skills.md#mobile-connection) | Phone dictation and speech                                   | Request a PC snapshot with approval       | Unavailable                   |

Choose arm64 for Apple Silicon or x64 for an Intel Mac. [Recording guide](docs/clipping.md) · [System requirements](docs/readme/reference.md#system-requirements)

</details>

<details>
<summary><strong>Connect an Android phone to CapriCore</strong></summary>

**Switching from the Android test app?** The public app installs alongside the test version. Your data stays in the old app. Pair the new app separately.

To connect your phone, use the code shown on your computer. The QR code below opens the Android guide.

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.0/docs/readme/skills.md#mobile-connection"><img src="docs/readme/android-qr.svg" width="132" alt="Android · QR"></a></p>

Open **Settings → Skills → Mobile connection** on your computer. Enable the skill, choose permissions and apply your changes. Select **Show QR code**. On Android, open **Devices → Scan QR** and scan the new code within two minutes. Only approve the connection if all six digits match. Both devices need internet access. [Pairing guide](docs/readme/skills.md#mobile-connection)

<picture>
  <source media="(max-width: 640px)" srcset="docs/readme/showcase/pairing-small.webp">
  <img src="docs/readme/showcase/pairing.webp" width="100%" alt="Session permissions on the computer and the Scan QR button on Android.">
</picture>

</details>

## See the interface

### From a studio note to a phone reminder

Save [Session notes.md](docs/readme/showcase/Session%20notes.md) in your [Local Brain](docs/readme/skills.md#local-brain) folder and click **Refresh index**. Search for **soundcheck** to verify the time. In **Phone** mode, ask for a reminder at 6:30 PM. No pairing is needed.

<picture>
  <source media="(max-width: 640px)" srcset="docs/readme/showcase/session-small.webp">
  <img src="docs/readme/showcase/session.webp" width="100%" alt="Local Brain finds the studio note. The Android app sets a reminder on the phone.">
</picture>

### Capri & Johnny Silverhand

Drag Capri to a window edge or turn on music and watch her dance. Johnny plays guitar to the beat. Each character keeps a separate conversation history and memory.

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><img src="docs/readme/trailer-afterglow.jpg" width="32%" alt="Afterglow · 1.5.0"></a> <a href="https://capri-core.com/#media/watch-trailer"><img src="docs/readme/showcase/trailer-capri.webp" width="32%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="docs/readme/showcase/trailer-johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

[Demo gallery](docs/readme/gallery.md) · [Still images](docs/readme/stills.md) · [3D Character Studio](docs/readme/reference.md#3d-character-studio)

<details>
<summary><strong>Meet both characters and explore the demos</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/stills/capri-poses-still.webp"><img src="docs/readme/capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/stills/johnny-poses-still.webp"><img src="docs/readme/johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Skill directory

In **Settings → Skills**, turn on a skill and choose **Apply changes**. Start with one of these.

<img src="docs/readme/icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="docs/readme/skills.md#voice-input">Voice input</a></strong> &nbsp; Call Capri by name and ask for a five-minute timer.

<img src="docs/readme/icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="docs/readme/skills.md#screen-observation">Screen observation</a></strong> &nbsp; Share just the window you want help with. Ask what an error means.

<img src="docs/readme/icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="docs/readme/skills.md#local-brain">Local Brain</a></strong> &nbsp; Add a manual and ask a question. Open the matching passage to check the answer.

<img src="docs/readme/icons/music.svg" width="20" align="middle" alt=""> <strong><a href="docs/readme/skills.md#music-listening">Music listening</a></strong> &nbsp; Play a track and watch the character follow the beat.

<img src="docs/readme/icons/clipping.svg" width="20" align="middle" alt=""> <strong><a href="docs/readme/skills.md#clipping">Clipping</a></strong> &nbsp; Start buffering before you play. Say “Capri, clip that” or press <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>F10</kbd> on Windows to save an MP4.

<img src="docs/readme/icons/telegram.svg" width="20" align="middle" alt=""> <strong><a href="docs/readme/skills.md#telegram">Telegram</a></strong> &nbsp; Connect your own bot. Let guests chat without sharing your conversation with them.

[All 28 skills](docs/readme/catalog.md) · [Illustrated instructions](docs/readme/skills.md) · [Desktop controls](docs/companion-controls.md)

## Privacy and permissions

- **Local chat.** Your model processes messages on your computer. Regular chat history stays on disk without full encryption.
- **Voice control diagnostics.** The optional log stays in memory until you quit or disable it. Selecting **Include recent diagnostic logs** adds available command text and model decisions to that report. [Privacy and reporting choices](docs/privacy.md)
- **External services.** An API provider can receive messages, relevant memories, tool results and images you share. Online skills can contact other services even with a local model.
- **Stop an action.** Press <kbd>Esc</kbd> to stop computer control. Stop screen recording separately. [Recording controls](docs/clipping.md) · [Security guide](docs/SECURITY.md)

<details>
<summary><strong>Common questions</strong></summary>

[More questions on the CapriCore website](https://capri-core.com/#faq)

**Do I need an account or a connection?**<br>
After setup, local text chat works offline. Downloads, web search and phone pairing need internet access. A hosted model may require an account and charge for use. [API guide](docs/external-api.md)

**Why can I type but not hear replies?**<br>
Enable **Spoken replies**, select a voice for your conversation language and check the output device. **Voice input** controls the microphone. [Voice setup](docs/readme/skills.md#spoken-replies)

**Can I keep my settings when updating?**<br>
Open **Settings → Updates**. On Windows, you can also rerun Setup in the existing folder to keep your data and compatible models. [Updates and recovery](docs/updates.md)

</details>

## Developers

The Electron app passes messages to a separate OpenClaw session for each character. Follow a reply through the local llama.cpp server or the adapter for your API provider.

<a href="docs/readme/reference.md#inside-capricore"><img src="docs/readme/showcase/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></a>

[Architecture](docs/readme/reference.md#inside-capricore) · [Build from source](docs/readme/reference.md#start-from-source) · Source code → [`main.mjs`](apps/desktop/main.mjs) · [`settings-catalog.mjs`](packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](packages/runtime/src/providers/llama-bridge.mjs)

## Community

Share your desktop layout or a clip on [Discord](https://discord.gg/capricore). Meet the people behind CapriCore in the [Hall of Fame](docs/hall-of-fame.md).

[Report a bug](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Report a security issue privately](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Contribute](docs/CONTRIBUTING.md)

[Website](https://capri-core.com/) · [Public releases](https://github.com/CapriChooms/CapriCore/releases)

### GitHub stars over time

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub stars over time">
  </picture>
</a>

---

The code is licensed under [GPL-3.0-only](LICENSE). Artwork, voices, models and third-party packages have separate terms. [Licensing](docs/licensing.md) · [Notices](THIRD_PARTY_NOTICES.md)

CapriCore is an unofficial fan project. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [Artwork credits](docs/character-assets.md)

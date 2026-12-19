<div align="center">

**English** · [Русский](docs/readme/README.ru.md) · [Português](docs/readme/README.pt-BR.md) · [Español](docs/readme/README.es.md) · [Français](docs/readme/README.fr.md) · [Deutsch](docs/readme/README.de.md) · [简体中文](docs/readme/README.zh-CN.md) · [हिन्दी](docs/readme/README.hi.md) · [العربية](docs/readme/README.ar.md) · [日本語](docs/readme/README.ja.md)

</div>

<h1 align="center"><img src="docs/readme/showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>An open-source AI companion who lives on your desktop.</strong><br>
Chat with Capri or Johnny by text or voice. Run a model on your computer or connect a provider you already use.</p>

<p align="center"><strong><a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.4.3">Public release 1.4.3</a></strong> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/SHA256SUMS.txt">SHA-256</a> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-source.zip">Source code (ZIP)</a></p>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/CapriSetup-1.4.3.exe"><img src="docs/readme/windows.svg" alt="Download · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-linux-x86_64.tar.gz"><img src="docs/readme/linux.svg" alt="Download · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-macOS-arm64.zip"><img src="docs/readme/macos.svg" alt="Download · macOS · Apple Silicon"></a></p>

<p align="center"><sub>Linux and macOS builds are experimental. No GitHub account is required.</sub></p>

<p align="center"><a href="#quick-installation">Setup</a> &nbsp;·&nbsp; <a href="#see-the-interface">Demos</a> &nbsp;·&nbsp; <a href="#skill-directory">Skills</a> &nbsp;·&nbsp; <a href="#privacy-and-permissions">Privacy</a> &nbsp;·&nbsp; <a href="#developers">Developers</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="docs/readme/showcase/chat-small.webp">
  <img src="docs/readme/showcase/chat.webp" width="100%" alt="Sample conversation in CapriCore 1.4.3">
</picture>

<p align="center"><sub>Sample conversation in CapriCore 1.4.3</sub></p>

## Quick installation

1. Download the Windows installer or follow the Linux or macOS instructions. In Windows Setup, choose your language and character. [Windows](docs/readme/guide.md#windows) · [Linux](docs/readme/guide.md#linux) · [macOS](docs/readme/guide.md#macos)
2. **Choose where replies come from.** With 16 GB of RAM, try a small local model (2B or 4B) with voice off. Choose **Use API** to skip the large model download. [Compare options](docs/readme/guide.md#hardware-profiles)
3. **Try a message.** Ask “What goes into a good synthwave playlist?” Press **Enter** to send. You can turn on the microphone and spoken replies separately.

<p align="center"><a href="docs/readme/guide.md">Installation and hardware</a> · <a href="https://capri-core.com/#install/configurator">Choose a model</a> · <a href="https://discord.gg/capricore">Discord</a></p>

## See the interface

### Find a line in your own notes

Save [Session notes.md](docs/readme/showcase/Session%20notes.md) in the **Local Brain** folder, refresh the index and search for **soundcheck**. The excerpt gives you the time and room to check against Capri’s reply.

<picture>
  <source media="(max-width: 640px)" srcset="docs/readme/showcase/session-small.webp">
  <img src="docs/readme/showcase/session.webp" width="100%" alt="Local Brain shows the original studio note.">
</picture>

### Capri & Johnny Silverhand

Drag Capri to a window edge or turn on music and watch her dance. Johnny plays guitar to the beat. Each character keeps a separate conversation history and memory.

[Capri · 2D & Johnny · 3D](docs/readme/guide.md#characters)

<p align="center"><a href="https://capri-core.com/#media/watch-trailer"><img src="docs/readme/showcase/trailer-capri.webp" width="48%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="docs/readme/showcase/trailer-johnny.webp" width="48%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

<details>
<summary><strong>Meet both characters and explore the demos</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/stills/capri-poses-still.webp"><img src="docs/readme/capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/stills/johnny-poses-still.webp"><img src="docs/readme/johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Skill directory

**Settings → Skills** &nbsp;·&nbsp; [Browse all 25 skills](docs/readme/skills.md)

<img src="docs/readme/icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="docs/readme/skills.md#voice-input">Voice input</a></strong> &nbsp; Call Capri by name and ask for a five-minute timer.

<img src="docs/readme/icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="docs/readme/skills.md#screen-observation">Screen observation</a></strong> &nbsp; Share just the window you want help with. Ask what an error means.

<img src="docs/readme/icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="docs/readme/skills.md#local-brain">Local Brain</a></strong> &nbsp; Add a manual and ask a question. Open the matching passage to check the answer.

<img src="docs/readme/icons/music.svg" width="20" align="middle" alt=""> <strong><a href="docs/readme/skills.md#music-listening">Music listening</a></strong> &nbsp; Play a track and watch the character follow the beat.

## Privacy and permissions

A local model processes messages on your computer. An external provider can receive messages, relevant memories, tool results and shared images. Ordinary chat history is stored locally without full encryption. Stop computer control with **Esc**. Keep recordings, personal chats and API keys out of public issues. [Security guide](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/SECURITY.md)

<details>
<summary><strong>Common questions</strong></summary>

[More questions on the CapriCore website](https://capri-core.com/#faq)

**Why can I type but not hear replies?**<br>
Enable **Spoken replies**, select a voice for your conversation language and check the output device. **Voice input** controls the microphone. [Voice setup](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/voice-installation.md)

**Can I keep my settings when updating?**<br>
Open **Settings → Updates**. On Windows, you can also rerun Setup in the existing folder to keep your data and compatible models. [Updates and recovery](docs/readme/guide.md#updates)

</details>

## Developers

The Electron app passes messages to a separate OpenClaw session for each character. Follow a reply through the local llama.cpp server or the adapter for your API provider.

<a href="https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md"><img src="docs/readme/showcase/runtime.svg" width="100%" alt="OpenClaw · Electron → OpenClaw → llama.cpp / API"></a>

Use the v1.4.3 source for the published app. The default branch has a different codebase. **[Source code · v1.4.3](https://github.com/CapriChooms/CapriCore/tree/v1.4.3)**

[Architecture](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md) · [Build from source](docs/readme/guide.md#start-from-source) · [`main.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/apps/desktop/main.mjs) · [`settings-catalog.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/runtime/src/providers/llama-bridge.mjs)

## Community

Share your desktop layout or a clip on [Discord](https://discord.gg/capricore). Meet the people behind CapriCore in the [Hall of Fame](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/hall-of-fame.md).

[Report a bug](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Report a security issue privately](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Website](https://capri-core.com/) · [Release history](https://github.com/CapriChooms/CapriCore/releases)

<details>
<summary>Technical reference</summary>

### System requirements

[Windows, Linux and macOS](docs/readme/guide.md) · [Local models and APIs](docs/readme/guide.md#hardware-profiles)

### Hardware profiles

With 16 GiB of RAM, try Qwen3.5 2B or 4B with voice off. Check the [model estimates](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/README.md#hardware-profiles) before enabling larger models.

### Optional speech and local components

[Speech memory estimates](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/README.md#optional-speech-and-local-components) · [Install a voice](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/voice-installation.md)

### Start from source

[Build the tagged release](docs/readme/guide.md#start-from-source) · [Contribute to the default branch](CONTRIBUTING.md)

</details>

<details>
<summary>GitHub stars over time</summary>

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub stars over time">
  </picture>
</a>

</details>

---

The code is licensed under [GPL-3.0-only](LICENSE). Artwork, voices, models and third-party packages have separate terms. [Licensing](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/licensing.md) · [Notices](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/THIRD_PARTY_NOTICES.md)

CapriCore is an unofficial fan project. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED.

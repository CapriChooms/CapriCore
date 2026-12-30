<p align="center"><strong><img src="docs/readme/flags/en-selected.svg" width="73" height="31" alt="English"></strong>
<a href="docs/readme/README.ru.md"><img src="docs/readme/flags/ru-link.svg" width="78" height="31" alt="Русский"></a>
<a href="docs/readme/README.pt-BR.md"><img src="docs/readme/flags/pt-BR-link.svg" width="90" height="31" alt="Português"></a>
<a href="docs/readme/README.es.md"><img src="docs/readme/flags/es-link.svg" width="77" height="31" alt="Español"></a>
<a href="docs/readme/README.fr.md"><img src="docs/readme/flags/fr-link.svg" width="78" height="31" alt="Français"></a>
<a href="docs/readme/README.de.md"><img src="docs/readme/flags/de-link.svg" width="77" height="31" alt="Deutsch"></a>
<a href="docs/readme/README.zh-CN.md"><img src="docs/readme/flags/zh-CN-link.svg" width="79" height="31" alt="简体中文"></a>
<a href="docs/readme/README.hi.md"><img src="docs/readme/flags/hi-link.svg" width="64" height="31" alt="हिन्दी"></a>
<a href="docs/readme/README.ar.md"><img src="docs/readme/flags/ar-link.svg" width="70" height="31" alt="العربية"></a>
<a href="docs/readme/README.ja.md"><img src="docs/readme/flags/ja-link.svg" width="68" height="31" alt="日本語"></a></p>

<h1 align="center"><picture><source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/readme/motion/cover-small-still.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/motion/cover-still.webp"><source media="(max-width: 640px)" srcset="docs/readme/motion/cover-small.webp"><img src="docs/readme/motion/cover.webp" width="100%" alt="CapriCore"></picture></h1>

<p align="center"><strong>An open-source AI companion for desktop and Android.</strong><br>Talk to Capri or Johnny by voice or text. Run a model on your PC or connect your own API.</p>

<p align="center"><strong>Android works independently, even with your PC off.</strong><br>Use timers, notes and the calculator offline. Cloud chat requires internet access.</p>

<div align="center">

**[Desktop 1.5.2](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.2)** · [Android 1.0.2](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="docs/readme/windows.svg" alt="Download · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.2/Capri-1.5.2-linux-x86_64.tar.gz"><img src="docs/readme/linux.svg" alt="Download · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.2/Capri-1.5.2-macOS-arm64.zip"><img src="docs/readme/macos.svg" alt="Download · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.2/Capri-1.5.2-macOS-x64.zip"><img src="docs/readme/macos-intel.svg" alt="Download · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="docs/readme/android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>Linux and macOS are experimental. &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.2">Public release 1.5.2</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.2/Capri-1.5.2-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#quick-installation">Setup</a> · <a href="#see-the-interface">Demos</a> · <a href="#skill-directory">Skills</a> · <a href="#privacy-and-permissions">Privacy</a> · <a href="#developers">Developers</a></p>

<picture><source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/readme/motion/chat-small-still.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/motion/chat-still.webp"><source media="(max-width: 640px)" srcset="docs/readme/motion/chat-small.webp"><img src="docs/readme/motion/chat.webp" width="100%" alt="Sample conversation in CapriCore 1.5.0E5. Capri finds a 6:30 PM soundcheck in Studio B."></picture>

<p align="center"><sub>“When does soundcheck start?” · Demo in 1.5.0E5 · <a href="#from-a-studio-note-to-a-phone-reminder">Try the example</a></sub></p>

<a href="https://mozhenzhen.com/go/capricore">
  <picture>
    <source media="(max-width: 700px)" srcset="docs/readme/mozhenzhen/en-mobile.png">
    <img src="docs/readme/mozhenzhen/en.png" width="100%" alt="CapriCore × Mozhenzhen — compare AI API prices and coding plans, verify models and find free developer credits.">
  </picture>
</a>

## Quick installation

1. **Install the desktop app.** Choose your character and language. [Windows](docs/installation-wizard.md) · [Linux](docs/LINUX-PREVIEW.md) · [macOS](docs/macos.md)
2. **Pick a model.** With 16 GB of RAM and no dedicated GPU, start with a 2B model and leave voice off. To skip the chat model download, select **Online API**. [Compare hardware profiles](docs/readme/reference.md#hardware-profiles)
3. **Send a message.** Try “What should I pack for a soundcheck?” Press <kbd>Enter</kbd>. You can turn on the microphone and spoken replies independently.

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
<summary><strong>Android with or without a PC</strong></summary>

In **Phone** mode, use your own API for chat. Pair only if you want to use your PC’s model or share a conversation.

**Switching from the Android test app?** The public app installs alongside the test version. Your data stays in the old app. Pair the new app separately.

To connect your phone, use the code shown on your computer. The QR code below opens the Android guide.

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.2/docs/readme/skills.md#mobile-connection"><img src="docs/readme/android-qr.svg" width="132" alt="Android · QR"></a></p>

Open **Settings → Skills → Mobile connection** on your computer. Enable the skill, choose permissions and apply your changes. Select **Show QR code**. On Android, open **Devices → Scan QR** and scan the new code within two minutes. Only approve the connection if all six digits match. Both devices need internet access. [Pairing guide](docs/readme/skills.md#mobile-connection)

<picture><source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/readme/motion/pairing-small-still.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/motion/pairing-still.webp"><source media="(max-width: 640px)" srcset="docs/readme/motion/pairing-small.webp"><img src="docs/readme/motion/pairing.webp" width="100%" alt="Session permissions on the computer and the Scan QR button on Android."></picture>

</details>

## See the interface

### Capri & Johnny Silverhand

Drag Capri to a window edge or turn on music and watch her dance. Johnny plays guitar to the beat. Each character keeps a separate conversation history and memory.

<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/stills/capri-poses-still.webp"><img src="docs/readme/capri-poses.webp" width="100%" alt="Capri · 2D"></picture>

<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/stills/johnny-poses-still.webp"><img src="docs/readme/johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture>

<details>
<summary><strong>Nine expressions and a 3D lighting demo</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/stills/capri-expressions-still.webp"><img src="docs/readme/capri-expressions.webp" width="68%" alt="Capri · 3 × 3"></picture></p>

<picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/stills/scene-lights-still.webp"><img src="docs/readme/scene-lights.webp" width="100%" alt="Johnny · 3D"></picture>

</details>

[Demo gallery](docs/readme/gallery.md) · [Still images](docs/readme/stills.md) · [3D Character Studio](docs/readme/reference.md#3d-character-studio)

### From a studio note to a phone reminder

Save [Session notes.md](docs/readme/showcase/Session%20notes.md) in your [Local Brain](docs/readme/skills.md#local-brain) folder and click **Refresh index**. Search for **soundcheck** to verify the time. In **Phone** mode, ask for a reminder at 6:30 PM. No pairing is needed.

<picture><source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/readme/motion/session-small-still.webp"><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/motion/session-still.webp"><source media="(max-width: 640px)" srcset="docs/readme/motion/session-small.webp"><img src="docs/readme/motion/session.webp" width="100%" alt="Local Brain finds the studio note. The Android app sets a reminder on the phone."></picture>

### Trailers

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/motion/afterglow-still.webp"><img src="docs/readme/motion/afterglow.webp" width="32%" alt="Afterglow · 1.5.0"></picture></a> <a href="https://capri-core.com/#media/watch-trailer"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/motion/capri-still.webp"><img src="docs/readme/motion/capri.webp" width="32%" alt="Capri · 1.0"></picture></a> <a href="https://capri-core.com/#media/watch-trailer-140"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/motion/johnny-still.webp"><img src="docs/readme/motion/johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></picture></a></p>

<p align="center"><sub><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4</a></sub></p>

## Skill directory

In **Settings → Skills**, turn on a skill and choose **Apply changes**.

|                                                                 Preview                                                                  | Skill                                                                                                                                                                                                                                 |
| :--------------------------------------------------------------------------------------------------------------------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|  <a href="docs/readme/skills.md#mobile-connection"><img src="docs/readme/skill-art/mobile.svg" width="192" alt="Mobile connection"></a>  | <strong><a href="docs/readme/skills.md#mobile-connection">Mobile connection</a></strong><br>Pair your Android phone by QR code and choose which PC features it can use.                                                               |
|          <a href="docs/readme/skills.md#clipping"><img src="docs/readme/skill-art/clipping.svg" width="192" alt="Clipping"></a>          | <strong><a href="docs/readme/skills.md#clipping">Clipping</a></strong><br>On Windows, turn on the replay buffer. Save the last 15 seconds to 10 minutes as an MP4 by voice or with <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>F10</kbd>. |
|          <a href="docs/readme/skills.md#telegram"><img src="docs/readme/skill-art/telegram.svg" width="192" alt="Telegram"></a>          | <strong><a href="docs/readme/skills.md#telegram">Telegram</a></strong><br>Continue your desktop conversation in Telegram through your own bot.                                                                                        |
| <a href="docs/readme/skills.md#screen-observation"><img src="docs/readme/skill-art/screen.svg" width="192" alt="Screen observation"></a> | <strong><a href="docs/readme/skills.md#screen-observation">Screen observation</a></strong><br>Allow access to the selected window or monitor and ask about what you see. Image support may vary by model.                             |
|    <a href="docs/readme/skills.md#music-listening"><img src="docs/readme/skill-art/music.svg" width="192" alt="Music listening"></a>     | <strong><a href="docs/readme/skills.md#music-listening">Music listening</a></strong><br>On Windows, turn on music listening to see Capri put on headphones and move to the beat of your system audio.                                 |

<details>
<summary><strong>Conversation · 7</strong></summary>

|                                                                   Preview                                                                    | Skill                                                                                                                                                                                                                                         |
| :------------------------------------------------------------------------------------------------------------------------------------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|        <a href="docs/readme/skills.md#voice-input"><img src="docs/readme/skill-art/microphone.svg" width="192" alt="Voice input"></a>        | <strong><a href="docs/readme/skills.md#voice-input">Voice input</a></strong><br>Listen for the wake phrase and transcribe what you say.                                                                                                       |
|       <a href="docs/readme/skills.md#spoken-replies"><img src="docs/readme/skill-art/voice.svg" width="192" alt="Spoken replies"></a>        | <strong><a href="docs/readme/skills.md#spoken-replies">Spoken replies</a></strong><br>Read Capri’s replies aloud using a local voice or a voice API.                                                                                          |
|       <a href="docs/readme/skills.md#deep-thinking"><img src="docs/readme/skill-art/thinking.svg" width="192" alt="Deep thinking"></a>       | <strong><a href="docs/readme/skills.md#deep-thinking">Deep thinking</a></strong><br>Give Capri more time to work through difficult questions.                                                                                                 |
| <a href="docs/readme/skills.md#conversation-memory"><img src="docs/readme/skill-art/dialogue.svg" width="192" alt="Conversation memory"></a> | <strong><a href="docs/readme/skills.md#conversation-memory">Conversation memory</a></strong><br>Shared history and long-term memory keep your conversations connected. Ask Capri to remember something important, then come back to it later. |
|       <a href="docs/readme/skills.md#attachments"><img src="docs/readme/skill-art/attachments.svg" width="192" alt="Attachments"></a>        | <strong><a href="docs/readme/skills.md#attachments">Attachments</a></strong><br>Attach files to messages and open previews from conversation history.                                                                                         |
|          <a href="docs/readme/skills.md#voice-calls"><img src="docs/readme/skill-art/calls.svg" width="192" alt="Voice calls"></a>           | <strong><a href="docs/readme/skills.md#voice-calls">Voice calls</a></strong><br>On Windows, Voice Calls can route Capri’s voice and your microphone to a calling app through a virtual audio cable.                                           |
|   <a href="docs/readme/skills.md#private-memory"><img src="docs/readme/skill-art/private-memory.svg" width="192" alt="Private memory"></a>   | <strong><a href="docs/readme/skills.md#private-memory">Private memory</a></strong><br>Keep sensitive notes in a password-protected vault.                                                                                                     |

</details>

<details>
<summary><strong>Desktop · 5</strong></summary>

|                                                                       Preview                                                                        | Skill                                                                                                                                                                                                                          |
| :--------------------------------------------------------------------------------------------------------------------------------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
|    <a href="docs/readme/skills.md#application-access"><img src="docs/readme/skill-art/applications.svg" width="192" alt="Application access"></a>    | <strong><a href="docs/readme/skills.md#application-access">Application access</a></strong><br>Launch and use apps you approve by name.                                                                                         |
| <a href="docs/readme/skills.md#avatar-interaction"><img src="docs/readme/skill-art/avatar-interaction.svg" width="192" alt="Avatar interaction"></a> | <strong><a href="docs/readme/skills.md#avatar-interaction">Avatar interaction</a></strong><br>Let Capri react to taps and respond to movement requests.                                                                        |
|             <a href="docs/readme/skills.md#initiative"><img src="docs/readme/skill-art/initiative.svg" width="192" alt="Initiative"></a>             | <strong><a href="docs/readme/skills.md#initiative">Initiative</a></strong><br>Optional proactive comments make her feel more present. Set the frequency, quiet hours and app exceptions.                                       |
|        <a href="docs/readme/skills.md#computer-control"><img src="docs/readme/skill-art/control.svg" width="192" alt="Computer control"></a>         | <strong><a href="docs/readme/skills.md#computer-control">Computer control</a></strong><br>On Windows, ask Capri to open an app, find a page, or perform an action in the interface. Computer control requires your permission. |
|    <a href="docs/readme/skills.md#discord-presence"><img src="docs/readme/skill-art/discord-presence.svg" width="192" alt="Discord presence"></a>    | <strong><a href="docs/readme/skills.md#discord-presence">Discord presence</a></strong><br>Display Capri as an activity in Discord.                                                                                             |

</details>

<details>
<summary><strong>Tools · 11</strong></summary>

|                                                                   Preview                                                                    | Skill                                                                                                                                                                                                        |
| :------------------------------------------------------------------------------------------------------------------------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
|         <a href="docs/readme/skills.md#web-search"><img src="docs/readme/skill-art/web-search.svg" width="192" alt="Web search"></a>         | <strong><a href="docs/readme/skills.md#web-search">Web search</a></strong><br>Search the web for current information and show sources.                                                                       |
| <a href="docs/readme/skills.md#timers-and-reminders"><img src="docs/readme/skill-art/timers.svg" width="192" alt="Timers and reminders"></a> | <strong><a href="docs/readme/skills.md#timers-and-reminders">Timers and reminders</a></strong><br>Timers, a stopwatch and one-time reminders use a local time service, independently of language-model load. |
|         <a href="docs/readme/skills.md#calculator"><img src="docs/readme/skill-art/calculator.svg" width="192" alt="Calculator"></a>         | <strong><a href="docs/readme/skills.md#calculator">Calculator</a></strong><br>Check arithmetic and scientific calculations with a calculator.                                                                |
|                <a href="docs/readme/skills.md#chess"><img src="docs/readme/skill-art/chess.svg" width="192" alt="Chess"></a>                 | <strong><a href="docs/readme/skills.md#chess">Chess</a></strong><br>Analyze chess positions with Stockfish.                                                                                                  |
|             <a href="docs/readme/skills.md#spotify"><img src="docs/readme/skill-art/spotify.svg" width="192" alt="Spotify"></a>              | <strong><a href="docs/readme/skills.md#spotify">Spotify</a></strong><br>Ask Capri to play a song in Spotify, lower the volume, skip a track or add one to the queue. Text and voice use the same tool.       |
|    <a href="docs/readme/skills.md#youtube-music"><img src="docs/readme/skill-art/youtube-music.svg" width="192" alt="YouTube Music"></a>     | <strong><a href="docs/readme/skills.md#youtube-music">YouTube Music</a></strong><br>Find tracks, control playback and change YouTube Music volume.                                                           |
|          <a href="docs/readme/skills.md#coding-mode"><img src="docs/readme/skill-art/coding.svg" width="192" alt="Coding mode"></a>          | <strong><a href="docs/readme/skills.md#coding-mode">Coding mode</a></strong><br>Work in a selected code project using its editor connection.                                                                 |
|          <a href="docs/readme/skills.md#file-access"><img src="docs/readme/skill-art/files.svg" width="192" alt="File access"></a>           | <strong><a href="docs/readme/skills.md#file-access">File access</a></strong><br>Read or edit files only in the folders you share.                                                                            |
|          <a href="docs/readme/skills.md#local-brain"><img src="docs/readme/skill-art/brain.svg" width="192" alt="Local Brain"></a>           | <strong><a href="docs/readme/skills.md#local-brain">Local Brain</a></strong><br>Retrieve relevant excerpts from documents in your Brain folder.                                                              |
|        <a href="docs/readme/skills.md#task-training"><img src="docs/readme/skill-art/tools.svg" width="192" alt="Task training"></a>         | <strong><a href="docs/readme/skills.md#task-training">Task training</a></strong><br>Record and replay a workflow you teach Capri.                                                                            |
|         <a href="docs/readme/skills.md#user-tools"><img src="docs/readme/skill-art/user-tools.svg" width="192" alt="User tools"></a>         | <strong><a href="docs/readme/skills.md#user-tools">User tools</a></strong><br>Configure and run user-installed tools with their declared permissions.                                                        |

</details>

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

Electron sends each message to the active character’s OpenClaw session. The session routes the request to llama.cpp on your computer or to the API provider you selected.

<a href="docs/readme/reference.md#inside-capricore"><picture><source media="(max-width: 640px)" srcset="docs/readme/motion/runtime-small.svg"><img src="docs/readme/motion/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></picture></a>

[Architecture](docs/readme/reference.md#inside-capricore) · [Build from source](docs/readme/reference.md#start-from-source)

<details>
<summary><strong>Source code</strong></summary>

- **Desktop app** · [`main.mjs`](apps/desktop/main.mjs)
- **Message routing** · [`chat-service.mjs`](apps/desktop/chat-service.mjs)
- **Skills and settings** · [`settings-catalog.mjs`](packages/skills/src/settings-catalog.mjs)
- **Local inference** · [`llama-bridge.mjs`](packages/runtime/src/providers/llama-bridge.mjs)
- **Hosted inference** · [`inference-api.mjs`](apps/desktop/inference-api.mjs)
- **Facial expressions** · [`avatar-layered-blink.mjs`](apps/desktop/renderer/avatar-layered-blink.mjs)

</details>

## Community

Share your desktop layout or a clip on [Discord](https://discord.gg/capricore). Meet the people behind CapriCore in the [Hall of Fame](docs/hall-of-fame.md).

[Report a bug](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Report a security issue privately](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Contribute](docs/CONTRIBUTING.md)

[Website](https://capri-core.com/) · [Public releases](https://github.com/CapriChooms/CapriCore/releases)

<details>
<summary><strong>GitHub stars over time</strong></summary>

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub stars over time">
  </picture>
</a>

</details>

---

The code is licensed under [GPL-3.0-only](LICENSE). Artwork, voices, models and third-party packages have separate terms. [Licensing](docs/licensing.md) · [Notices](THIRD_PARTY_NOTICES.md)

CapriCore is an unofficial fan project. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [Artwork credits](docs/character-assets.md)

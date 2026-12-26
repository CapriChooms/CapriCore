# CapriCore documentation

Start with [installation](../README.md#quick-installation), [hardware profiles](readme/reference.md#hardware-profiles) or the [illustrated skill guide](readme/skills.md).

[Demo gallery](readme/gallery.md) · [Skill directory](readme/catalog.md) · [Technical reference](readme/reference.md)

The [public downloads](https://github.com/CapriChooms/CapriCore/releases/latest) are available without a GitHub account.

CapriCore 1.5.0 adds [Mobile connection](readme/skills.md#mobile-connection), [Telegram](readme/skills.md#telegram) and [Clipping](readme/skills.md#clipping).
For a tour without animation, see the [static gallery](readme/stills.md).

## Installation and models

| Topic                                       | Guide                                                                                        |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Install, upgrade or repair                  | [Installation wizard](installation-wizard.md), [manual/source installation](installation.md) |
| Public updates and recovery                 | [Updates](updates.md)                                                                        |
| Local language models and Hugging Face GGUF | [Model selection](models.md)                                                                 |
| OpenAI-compatible cloud and local APIs      | [External AI providers](external-api.md)                                                     |
| RAM, VRAM and supported backends            | [Hardware](hardware.md), [AMD voice requirements](amd-voice.md)                              |
| Languages and speech compatibility          | [Languages](languages.md), [speech language compatibility](speech-language-compatibility.md) |
| Voice installation and optional packs       | [Voice installation](voice-installation.md), [voice distribution](voice-distribution.md)     |

## Everyday use

| Topic                                     | Guide                                                                                                 |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Desktop, floating avatar and settings     | [Desktop guide](desktop.md), [companion controls](companion-controls.md)                              |
| Personality and communication             | [Personality](personality.md), [communication styles](communication-styles.md)                        |
| Context and local memory                  | [Context management](context-management.md)                                                           |
| Microphone, wake phrase and voice effects | [Microphone](desktop-microphone.md), [wake phrase](wake-phrase.md), [voice effects](voice-effects.md) |
| Voice in calls and system audio           | [Voice calls](voice-calls.md)                                                                         |
| Music listening and animations            | [Music listening](music-listening.md)                                                                 |
| Timers and reminders                      | [Timers and actions](timers-and-actions.md)                                                           |
| Community acknowledgements                | [Hall of Fame](hall-of-fame.md)                                                                       |

## Permissions and automation

| Topic                                   | Guide                                                                              |
| --------------------------------------- | ---------------------------------------------------------------------------------- |
| Computer control and recorded workflows | [Computer control](computer-control.md)                                            |
| Application and file permissions        | [Application actions](application-actions.md), [file actions](file-actions.md)     |
| Discord and Spotify                     | [Discord control](discord-control.md), [Spotify](spotify.md)                       |
| Screen capture and observation          | [Screen snapshot](screen-snapshot.md), [screen observation](screen-observation.md) |
| Initiative                              | [Initiative](initiative.md)                                                        |
| User-provided tools                     | [User tools](user-tools.md)                                                        |

Computer control and some model/voice adapters remain beta features. Read the
applicable limitations before granting access; **Escape** stops an active
computer-control session. External providers receive the content needed for
requests when selected. Ordinary conversation history and memory are stored
locally and are not fully encrypted; see the [security policy](SECURITY.md).

## Troubleshooting and development

- [Voice control privacy and sharing choices](privacy.md) · [На русском](privacy.md#политика-конфиденциальности-capricore)
- [Create and review diagnostic reports](diagnostic-reports.md). A saved report
  is not uploaded automatically; review it before attaching it to a public issue.
- [Report a bug](https://github.com/CapriChooms/CapriCore/issues/new/choose) or
  [report a security vulnerability privately](https://github.com/CapriChooms/CapriCore/security/advisories/new).
- [Contribute through a fork and pull request](CONTRIBUTING.md), read the
  [architecture](architecture.md), or inspect the [roadmap](ROADMAP.md).
- [Licensing and asset terms](licensing.md), [character assets](character-assets.md),
  [third-party notices](../THIRD_PARTY_NOTICES.md), and
  [reviewed dependency backports](security-backports.md).

## Historical material

Files under [release history](releases/), dated `local-fixes-*` and `local-polish-*`
reports, [bug investigations](bugs/), [research](research/) and older
[implementation plans](plans/) preserve the evidence and decisions from their
recorded dates. A plan or old release note does not establish current support or
guarantee that an unresolved issue has been fixed.

Use the [private update guide](private-updates.md) if you have access to the private test releases. Public releases do not require a GitHub account.

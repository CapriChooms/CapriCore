<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · [Español](./README.es.md) · [Français](./README.fr.md) · **Deutsch** · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>Ein KI-Begleiter für deinen Desktop mit offenem Quellcode.</strong><br>
Schreib oder sprich mit Capri oder Johnny. Nutze ein Modell auf deinem Rechner oder verbinde einen externen Dienst.</p>

<p align="center"><strong><a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.4.3">Öffentliche Version 1.4.3</a></strong> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/SHA256SUMS.txt">SHA-256</a> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-source.zip">Quellcode (ZIP)</a></p>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/CapriSetup-1.4.3.exe"><img src="./windows.svg" alt="Download · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-linux-x86_64.tar.gz"><img src="./linux.svg" alt="Download · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-macOS-arm64.zip"><img src="./macos.svg" alt="Download · macOS · Apple Silicon"></a></p>

<p align="center"><sub>Linux und macOS sind experimentell. Der Download funktioniert ohne GitHub-Konto.</sub></p>

<p align="center"><a href="#erste-schritte">Installation</a> &nbsp;·&nbsp; <a href="#capricore-in-aktion">Demos</a> &nbsp;·&nbsp; <a href="#fähigkeiten-ausprobieren">Funktionen</a> &nbsp;·&nbsp; <a href="#datenschutz-und-berechtigungen">Datenschutz</a> &nbsp;·&nbsp; <a href="#entwicklung">Entwicklung</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="Beispielchat in CapriCore 1.4.3">
</picture>

<p align="center"><sub>Beispielchat in CapriCore 1.4.3</sub></p>

## Erste Schritte

1. Wähle im Windows-Installer Sprache und Figur. Folge unter Linux und macOS der jeweiligen Anleitung. [Windows](./guide.md#windows) · [Linux](./guide.md#linux) · [macOS](./guide.md#macos)
2. **Wähle ein Modell.** Bei 16 GB Arbeitsspeicher empfehlen wir zum Einstieg ein kleines lokales Modell (2B oder 4B) ohne Sprachausgabe. Mit **API verwenden** entfällt der große Modelldownload. [Optionen vergleichen](./guide.md#hardware-profiles)
3. **Schreib eine Nachricht.** Frag „Was gehört auf eine gute Synthwave-Playlist?“ und drücke die **Eingabetaste**. Mikrofon und Sprachausgabe lassen sich einzeln einschalten.

<p align="center"><a href="./guide.md">Installation und Hardware</a> · <a href="https://capri-core.com/#install/configurator">Modell auswählen</a> · <a href="https://discord.gg/capricore">Discord</a></p>

## CapriCore in Aktion

### In eigenen Notizen suchen

Speichere [Session notes.md](./showcase/Session%20notes.md) im Ordner **Local Brain**, aktualisiere den Index und suche nach **soundcheck**. Vergleiche Zeit und Raum mit Capris Antwort.

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Local Brain zeigt die Originalnotiz.">
</picture>

### Capri & Johnny Silverhand

Zieh Capri an einen Fensterrand oder spiel Musik ab, damit sie tanzt. Johnny spielt im Takt Gitarre. Beide haben einen eigenen Gesprächsverlauf und eigene Erinnerungen.

[Capri · 2D & Johnny · 3D](./guide.md#characters)

<p align="center"><a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="48%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="48%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

<details>
<summary><strong>Figuren und Beispiele ansehen</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Fähigkeiten ausprobieren

**Einstellungen → Fähigkeiten** &nbsp;·&nbsp; [Alle 25 Fähigkeiten](./skills.md)

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">Spracheingabe</a></strong> &nbsp; Ruf Capri beim Namen und bitte sie, einen Timer auf fünf Minuten zu stellen.

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">Bildschirmansicht</a></strong> &nbsp; Gib nur das betroffene Fenster frei und frag nach der Bedeutung einer Fehlermeldung.

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; Füge ein Handbuch hinzu und stelle eine Frage. Prüfe die Antwort anhand der Fundstelle.

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">Musik hören</a></strong> &nbsp; Spiel einen Song ab und beobachte, wie sich die Figur im Takt bewegt.

## Datenschutz und Berechtigungen

Ein lokales Modell verarbeitet Nachrichten auf deinem PC. Ein externer Dienst kann Nachrichten, relevante Erinnerungen, Ergebnisse von Aktionen und geteilte Bilder erhalten. Der normale Chatverlauf wird lokal ohne vollständige Verschlüsselung gespeichert. **Esc** beendet die Computersteuerung. Veröffentliche keine Aufnahmen, privaten Chats oder API-Schlüssel. [Sicherheit](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/SECURITY.md)

<details>
<summary><strong>Häufige Fragen</strong></summary>

[Weitere Fragen auf der CapriCore-Website](https://capri-core.com/#faq)

**Warum sehe ich Antworten, höre aber nichts?**<br>
Aktiviere die Sprachausgabe, wähle eine Stimme für deine Gesprächssprache und prüfe das Ausgabegerät. Die Spracheingabe steuert das Mikrofon. [Sprache einrichten](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/voice-installation.md)

**Wie behalte ich beim Update meine Einstellungen?**<br>
Öffne **Einstellungen → Updates**. Unter Windows kannst du auch das Setup erneut im bisherigen Ordner ausführen. Daten und kompatible Modelle bleiben erhalten. [Updates und Wiederherstellung](./guide.md#updates)

</details>

## Entwicklung

Die Electron-App leitet Nachrichten für jede Figur an eine eigene OpenClaw-Sitzung weiter. Verfolge die Anfrage bis zum lokalen llama.cpp-Server oder zum Adapter deines API-Anbieters.

<a href="https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md"><img src="./showcase/runtime.svg" width="100%" alt="OpenClaw · Electron → OpenClaw → llama.cpp / API"></a>

Nutze für die veröffentlichte App den Quellcode von v1.4.3. Der Standardbranch weicht davon ab. **[Quellcode · v1.4.3](https://github.com/CapriChooms/CapriCore/tree/v1.4.3)**

[Architektur](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md) · [Selbst kompilieren](./guide.md#start-from-source) · [`main.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/apps/desktop/main.mjs) · [`settings-catalog.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/runtime/src/providers/llama-bridge.mjs)

## Community

Zeig uns deinen Desktop oder einen Clip auf [Discord](https://discord.gg/capricore). In der [Hall of Fame](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/hall-of-fame.md) findest du die Menschen hinter CapriCore.

[Fehler melden](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Sicherheitsproblem vertraulich melden](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Website](https://capri-core.com/) · [Versionen](https://github.com/CapriChooms/CapriCore/releases)

<details>
<summary>GitHub-Sterne im Zeitverlauf</summary>

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub-Sterne im Zeitverlauf">
  </picture>
</a>

</details>

---

Der Code steht unter [GPL-3.0-only](../../LICENSE). Für Grafiken, Stimmen, Modelle und Pakete von Dritten gelten eigene Bedingungen. [Lizenzen](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/licensing.md) · [Hinweise](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/THIRD_PARTY_NOTICES.md)

CapriCore ist ein inoffizielles Fanprojekt. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED.

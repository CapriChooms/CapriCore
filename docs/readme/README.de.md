<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · [Español](./README.es.md) · [Français](./README.fr.md) · **Deutsch** · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>Ein KI-Begleiter für deinen Desktop mit offenem Quellcode.</strong><br>
Schreib oder sprich mit Capri oder Johnny. Nutze ein Modell auf deinem Rechner oder verbinde einen externen Dienst.</p>

<div align="center">

**[Desktop 1.5.0](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0)** · [Android 1.0.0](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="./windows.svg" alt="Download · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-linux-x86_64.tar.gz"><img src="./linux.svg" alt="Download · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-arm64.zip"><img src="./macos.svg" alt="Download · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-x64.zip"><img src="./macos-intel.svg" alt="Download · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="./android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>Linux und macOS sind experimentell. &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0">Öffentliche Version 1.5.0</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#erste-schritte">Installation</a> &nbsp;·&nbsp; <a href="#capricore-in-aktion">Demos</a> &nbsp;·&nbsp; <a href="#fähigkeiten-ausprobieren">Funktionen</a> &nbsp;·&nbsp; <a href="#datenschutz-und-berechtigungen">Datenschutz</a> &nbsp;·&nbsp; <a href="#entwicklung">Entwicklung</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="Beispieldialog in CapriCore 1.5.0. Der Soundcheck beginnt um 18:30 Uhr in Studio B.">
</picture>

<p align="center"><sub>Beispieldialog in CapriCore 1.5.0. Der Soundcheck beginnt um 18:30 Uhr in Studio B.</sub></p>

## Erste Schritte

1. **Installiere CapriCore.** Wähle oben dein Betriebssystem aus, dann eine Figur und eine Sprache. [Windows-Installation](../installation-wizard.md) · [Linux-Anleitung](../LINUX-PREVIEW.md) · [Mac-Anleitung](../macos.md)
2. **Wähle ein Modell.** Bei 16 GB Arbeitsspeicher empfehlen wir zum Einstieg ein kleines lokales Modell (2B) ohne Sprachausgabe. Mit **Online API** entfällt der große Modelldownload. [Optionen vergleichen](./reference.md#hardware-profiles)
3. **Schreib eine Nachricht.** Frag „Was gehört auf eine gute Synthwave-Playlist?“ und drücke die **Eingabetaste**. Mikrofon und Sprachausgabe lassen sich einzeln einschalten.

<p align="center"><a href="https://capri-core.com/#install/configurator">Modell auswählen</a> · <a href="../README.md">Anleitungen</a> · <a href="https://discord.gg/capricore">Discord</a></p>

<details>
<summary><strong>Plattformen und Funktionen vergleichen</strong></summary>

| Plattform                                             | Sprache                                            | Bildschirmfreigabe                                     | Clips                              |
| ----------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------ | ---------------------------------- |
| [Windows 10 ab 22H2 · x64](../installation-wizard.md) | [Classic · Realtime](./skills.md#computer-control) | Bildschirm oder Fenster wählen                         | Automatische FFmpeg-Installation   |
| [Linux · x86-64](../LINUX-PREVIEW.md)                 | Einfache Fensterbefehle unter X11 (Vorschau)       | Systemdialog unter Wayland                             | Experimentell, nur X11             |
| [macOS ab 13.5](../macos.md)                          | Einfache Fensterbefehle (Vorschau)                 | Bildschirmaufnahme in den Systemeinstellungen erlauben | Experimentell, FFmpeg erforderlich |
| [Android ab 10](./skills.md#mobile-connection)        | Diktat und Sprachausgabe des Handys                | Screenshot mit Bestätigung am PC anfordern             | Nicht verfügbar                    |

Wähle arm64 für Apple Silicon oder x64 für einen Intel-Mac. [Aufnahme einrichten](../clipping.md) · [Systemanforderungen](./reference.md#system-requirements)

</details>

<details>
<summary><strong>Ein Android-Smartphone mit CapriCore verbinden</strong></summary>

**Du nutzt die Android-Testversion?** Die öffentliche App wird zusätzlich installiert. Deine Daten bleiben in der Testversion. Kopple das Gerät in der neuen App erneut.

Verwende zum Koppeln den Code auf deinem Computer. Dieser QR-Code öffnet die Android-Anleitung.

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.0/docs/readme/skills.md#mobile-connection"><img src="./android-qr.svg" width="132" alt="Android · QR"></a></p>

Öffne am PC **Einstellungen → Fähigkeiten → Mobilverbindung**. Prüfe die Berechtigungen und erzeuge einen neuen Kopplungscode. Öffne am Handy **Geräte → QR scannen**. Vergleiche vor dem Bestätigen alle sechs Ziffern. Gib den gemeinsamen Chat frei, um das Gespräch am Handy fortzusetzen. Beide Geräte benötigen Internetzugang. [Anleitung zur Kopplung](./skills.md#mobile-connection)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/pairing-small.webp">
  <img src="./showcase/pairing.webp" width="100%" alt="Sitzungsrechte am PC und QR-Scanner auf Android.">
</picture>

</details>

## CapriCore in Aktion

### Von der Studionotiz zur Erinnerung

Suche in [Local Brain](./skills.md#local-brain) nach **soundcheck** und prüfe die Uhrzeit in der Notiz. Bitte Capri im **Telefonmodus** um eine Erinnerung für 18:30 Uhr. Dafür ist keine Kopplung nötig. [Session notes.md](./showcase/Session%20notes.md)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Treffer in Local Brain und die auf Android gespeicherte Erinnerung.">
</picture>

### Capri & Johnny Silverhand

Zieh Capri an einen Fensterrand oder spiel Musik ab, damit sie tanzt. Johnny spielt im Takt Gitarre. Beide haben einen eigenen Gesprächsverlauf und eigene Erinnerungen.

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><img src="./trailer-afterglow.jpg" width="32%" alt="Afterglow · 1.5.0"></a> <a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="32%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

[Galerie](./gallery.md) · [Standbilder](./stills.md) · [3D-Charakterstudio](./reference.md#3d-character-studio)

<details>
<summary><strong>Figuren und Beispiele ansehen</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Fähigkeiten ausprobieren

Aktiviere unter **Einstellungen → Fähigkeiten** eine Funktion und klicke auf **Änderungen übernehmen**. Hier sind ein paar Ideen.

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">Spracheingabe</a></strong> &nbsp; Ruf Capri beim Namen und bitte sie, einen Timer auf fünf Minuten zu stellen.

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">Bildschirmansicht</a></strong> &nbsp; Gib nur das betroffene Fenster frei und frag nach der Bedeutung einer Fehlermeldung.

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; Füge ein Handbuch hinzu und stelle eine Frage. Prüfe die Antwort anhand der Fundstelle.

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">Musik hören</a></strong> &nbsp; Spiel einen Song ab und beobachte, wie sich die Figur im Takt bewegt.

<img src="./icons/clipping.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#clipping">Clips</a></strong> &nbsp; Klicke vor dem Spielen auf den Kreis neben dem Mikrofon. Sage „Capri, clip that“, um die letzten Sekunden zu speichern.

<img src="./icons/telegram.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#telegram">Telegram</a></strong> &nbsp; Verbinde deinen Bot. Gäste können eigene Gespräche führen und sehen deinen Chat nicht.

[Alle 28 Fähigkeiten](./catalog.md) · [Bebilderte Anleitungen](./skills.md) · [Desktop-Steuerung](../companion-controls.md)

## Datenschutz und Berechtigungen

Ein lokales Modell verarbeitet Nachrichten auf deinem PC. Ein externer Dienst kann Nachrichten, relevante Erinnerungen, Ergebnisse von Aktionen und geteilte Bilder erhalten. Der normale Chatverlauf wird lokal ohne vollständige Verschlüsselung gespeichert. **Esc** beendet die Computersteuerung. Stoppe die Videoaufnahme separat. [Sicherheit](../SECURITY.md)

Das optionale Sprachsteuerungsprotokoll speichert Befehle und Modellentscheidungen bis zum Beenden oder Deaktivieren im Arbeitsspeicher. Wenn du aktuelle Diagnoseprotokolle anhängst, enthält der Bericht diese Daten. [Datenschutz](../privacy.md)

<details>
<summary><strong>Häufige Fragen</strong></summary>

[Weitere Fragen auf der CapriCore-Website](https://capri-core.com/#faq)

**Brauche ich ein Konto oder Internet?**<br>
Nach der Einrichtung funktioniert der lokale Textchat offline. Downloads, Websuche und Kopplung brauchen Internet. Bei Cloud-Diensten können eine Anmeldung und Gebühren erforderlich sein. [API einrichten](../external-api.md)

**Warum sehe ich Antworten, höre aber nichts?**<br>
Aktiviere die Sprachausgabe, wähle eine Stimme für deine Gesprächssprache und prüfe das Ausgabegerät. Die Spracheingabe steuert das Mikrofon. [Sprache einrichten](./skills.md#spoken-replies)

**Wie behalte ich beim Update meine Einstellungen?**<br>
Öffne **Einstellungen → Updates**. Unter Windows kannst du auch das Setup erneut im bisherigen Ordner ausführen. Daten und kompatible Modelle bleiben erhalten. [Updates und Wiederherstellung](../updates.md)

</details>

## Entwicklung

Die Electron-App leitet Nachrichten für jede Figur an eine eigene OpenClaw-Sitzung weiter. Verfolge die Anfrage bis zum lokalen llama.cpp-Server oder zum Adapter deines API-Anbieters.

<a href="./reference.md#inside-capricore"><img src="./showcase/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></a>

[Architektur](./reference.md#inside-capricore) · [Selbst kompilieren](./reference.md#start-from-source) · Quellcode → [`main.mjs`](../../apps/desktop/main.mjs) · [`settings-catalog.mjs`](../../packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](../../packages/runtime/src/providers/llama-bridge.mjs)

## Community

Zeig uns deinen Desktop oder einen Clip auf [Discord](https://discord.gg/capricore). In der [Hall of Fame](../hall-of-fame.md) findest du die Menschen hinter CapriCore.

[Fehler melden](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Sicherheitsproblem vertraulich melden](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Mitmachen](../CONTRIBUTING.md)

[Website](https://capri-core.com/) · [Versionen](https://github.com/CapriChooms/CapriCore/releases)

### GitHub-Sterne im Zeitverlauf

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub-Sterne im Zeitverlauf">
  </picture>
</a>

---

Der Code steht unter [GPL-3.0-only](../../LICENSE). Für Grafiken, Stimmen, Modelle und Pakete von Dritten gelten eigene Bedingungen. [Lizenzen](../licensing.md) · [Hinweise](../../THIRD_PARTY_NOTICES.md)

CapriCore ist ein inoffizielles Fanprojekt. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [Grafiknachweise](../character-assets.md)

<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · [Español](./README.es.md) · **Français** · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>Un compagnon IA open source qui vit sur votre bureau.</strong><br>
Discutez avec Capri ou Johnny à l’écrit ou à la voix. Lancez un modèle sur votre ordinateur ou connectez votre service habituel.</p>

<p align="center"><strong><a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.4.3">Version publique 1.4.3</a></strong> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/SHA256SUMS.txt">SHA-256</a> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-source.zip">Code source (ZIP)</a></p>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/CapriSetup-1.4.3.exe"><img src="./windows.svg" alt="Télécharger · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-linux-x86_64.tar.gz"><img src="./linux.svg" alt="Télécharger · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-macOS-arm64.zip"><img src="./macos.svg" alt="Télécharger · macOS · Apple Silicon"></a></p>

<p align="center"><sub>Les versions Linux et macOS sont expérimentales. Le téléchargement est accessible sans compte GitHub.</sub></p>

<p align="center"><a href="#premiers-pas">Installation</a> &nbsp;·&nbsp; <a href="#capricore-en-action">Démos</a> &nbsp;·&nbsp; <a href="#compétences-à-essayer">Compétences</a> &nbsp;·&nbsp; <a href="#confidentialité-et-autorisations">Confidentialité</a> &nbsp;·&nbsp; <a href="#développement">Développement</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="Exemple de conversation dans CapriCore 1.4.3">
</picture>

<p align="center"><sub>Exemple de conversation dans CapriCore 1.4.3</sub></p>

## Premiers pas

1. Dans l’installateur Windows, choisissez la langue et le personnage. Sous Linux et macOS, suivez le guide correspondant. [Windows](./guide.md#windows) · [Linux](./guide.md#linux) · [macOS](./guide.md#macos)
2. **Choisissez un modèle.** Avec 16 Go de mémoire vive, essayez un petit modèle local (2B ou 4B) sans la voix. L’option **Utiliser une API** évite de télécharger un grand modèle. [Comparer les options](./guide.md#hardware-profiles)
3. **Lancez la discussion.** Demandez « Quels morceaux mettrais-tu dans une playlist synthwave ? » puis appuyez sur **Entrée**. Le micro et les réponses vocales s’activent séparément.

<p align="center"><a href="./guide.md">Installation et configuration requise</a> · <a href="https://capri-core.com/#install/configurator">Choisir un modèle</a> · <a href="https://discord.gg/capricore">Discord</a></p>

## CapriCore en action

### Rechercher dans ses notes

Enregistrez [Session notes.md](./showcase/Session%20notes.md) dans le dossier **Local Brain**, actualisez l’index et cherchez **soundcheck**. Comparez l’heure et le studio avec la réponse de Capri.

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Local Brain affiche un extrait de la note.">
</picture>

### Capri & Johnny Silverhand

Faites glisser Capri sur le bord d’une fenêtre ou lancez de la musique pour la voir danser. Johnny joue de la guitare en rythme. Chaque personnage a son propre historique et ses propres souvenirs.

[Capri · 2D & Johnny · 3D](./guide.md#characters)

<p align="center"><a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="48%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="48%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

<details>
<summary><strong>Découvrir les personnages et les démonstrations</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Compétences à essayer

**Paramètres → Compétences** &nbsp;·&nbsp; [Les 25 compétences](./skills.md)

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">Saisie vocale</a></strong> &nbsp; Appelez Capri par son nom et demandez-lui de lancer un minuteur de cinq minutes.

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">Observation de l’écran</a></strong> &nbsp; Partagez uniquement la fenêtre concernée et demandez ce que signifie un message d’erreur.

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; Ajoutez un manuel et posez une question. Vérifiez la réponse dans le passage retrouvé.

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">Écoute musicale</a></strong> &nbsp; Lancez un morceau et regardez le personnage bouger en rythme.

## Confidentialité et autorisations

Un modèle local traite les messages sur votre ordinateur. Un service externe peut recevoir vos messages, des souvenirs pertinents, des résultats d’actions et les images partagées. L’historique ordinaire est conservé localement sans chiffrement intégral. **Échap** arrête le contrôle de l’ordinateur. Ne publiez ni enregistrements, ni conversations privées, ni clés API. [Sécurité](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/SECURITY.md)

<details>
<summary><strong>Questions fréquentes</strong></summary>

[FAQ du site CapriCore](https://capri-core.com/#faq)

**Pourquoi les réponses s’affichent-elles sans le son ?**<br>
Activez les réponses vocales, choisissez une voix pour la langue de la conversation et vérifiez la sortie audio. La saisie vocale commande le micro. [Configurer la voix](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/voice-installation.md)

**Comment garder mes réglages lors d’une mise à jour ?**<br>
Ouvrez **Paramètres → Mises à jour**. Sous Windows, vous pouvez aussi relancer l’installation dans le même dossier pour conserver vos données et les modèles compatibles. [Mises à jour et récupération](./guide.md#updates)

</details>

## Développement

L’application Electron transmet les messages à une session OpenClaw distincte pour chaque personnage. Suivez la requête jusqu’au serveur local llama.cpp ou à l’adaptateur de votre fournisseur d’API.

<a href="https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md"><img src="./showcase/runtime.svg" width="100%" alt="OpenClaw · Electron → OpenClaw → llama.cpp / API"></a>

Pour compiler la version publiée, utilisez les sources de la v1.4.3. La branche par défaut est différente. **[Code source · v1.4.3](https://github.com/CapriChooms/CapriCore/tree/v1.4.3)**

[Architecture](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md) · [Compiler le code](./guide.md#start-from-source) · [`main.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/apps/desktop/main.mjs) · [`settings-catalog.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/runtime/src/providers/llama-bridge.mjs)

## Communauté

Montrez votre bureau ou partagez un clip sur [Discord](https://discord.gg/capricore). Découvrez les personnes qui font vivre CapriCore dans le [Hall of Fame](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/hall-of-fame.md).

[Signaler un bug](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Signaler une faille en privé](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Site](https://capri-core.com/) · [Historique des versions](https://github.com/CapriChooms/CapriCore/releases)

<details>
<summary>Évolution des étoiles sur GitHub</summary>

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="Évolution des étoiles sur GitHub">
  </picture>
</a>

</details>

---

Le code est sous licence [GPL-3.0-only](../../LICENSE). Les illustrations, voix, modèles et paquets tiers ont leurs propres conditions. [Licences](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/licensing.md) · [Mentions](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/THIRD_PARTY_NOTICES.md)

CapriCore est un projet de fans non officiel. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED.

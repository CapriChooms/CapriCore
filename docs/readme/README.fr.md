<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · [Español](./README.es.md) · **Français** · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>Un compagnon IA open source qui vit sur votre bureau.</strong><br>
Discutez avec Capri ou Johnny à l’écrit ou à la voix. Lancez un modèle sur votre ordinateur ou connectez votre service habituel.</p>

<div align="center">

**[Desktop 1.5.0](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0)** · [Android 1.0.0](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="./windows.svg" alt="Télécharger · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-linux-x86_64.tar.gz"><img src="./linux.svg" alt="Télécharger · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-arm64.zip"><img src="./macos.svg" alt="Télécharger · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-x64.zip"><img src="./macos-intel.svg" alt="Télécharger · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="./android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>Les versions Linux et macOS sont expérimentales. &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0">Version publique 1.5.0</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#premiers-pas">Installation</a> &nbsp;·&nbsp; <a href="#capricore-en-action">Démos</a> &nbsp;·&nbsp; <a href="#compétences-à-essayer">Compétences</a> &nbsp;·&nbsp; <a href="#confidentialité-et-autorisations">Confidentialité</a> &nbsp;·&nbsp; <a href="#développement">Développement</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="Exemple de dialogue dans CapriCore 1.5.0. La balance commence à 18 h 30 au studio B.">
</picture>

<p align="center"><sub>Exemple de dialogue dans CapriCore 1.5.0. La balance commence à 18 h 30 au studio B.</sub></p>

## Premiers pas

1. **Installez CapriCore.** Choisissez votre système ci-dessus, puis un personnage et une langue. [Installation sous Windows](../installation-wizard.md) · [Guide Linux](../LINUX-PREVIEW.md) · [Guide Mac](../macos.md)
2. **Choisissez un modèle.** Avec 16 Go de mémoire vive, essayez un petit modèle local (2B) sans la voix. L’option **Online API** évite de télécharger un grand modèle. [Comparer les options](./reference.md#hardware-profiles)
3. **Lancez la discussion.** Demandez « Quels morceaux mettrais-tu dans une playlist synthwave ? » puis appuyez sur **Entrée**. Le micro et les réponses vocales s’activent séparément.

<p align="center"><a href="https://capri-core.com/#install/configurator">Choisir un modèle</a> · <a href="../README.md">Guides</a> · <a href="https://discord.gg/capricore">Discord</a></p>

<details>
<summary><strong>Comparer les plateformes et les fonctions</strong></summary>

| Plateforme                                                      | Voix                                               | Partage d’écran                                          | Clips                              |
| --------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------- | ---------------------------------- |
| [Windows 10 22H2 ou ultérieur · x64](../installation-wizard.md) | [Classic · Realtime](./skills.md#computer-control) | Écran ou fenêtre au choix                                | Installation automatique de FFmpeg |
| [Linux · x86-64](../LINUX-PREVIEW.md)                           | Commandes de fenêtres sous X11 (aperçu)            | Sélecteur du système sous Wayland                        | Expérimental, X11 uniquement       |
| [macOS 13.5 ou ultérieur](../macos.md)                          | Commandes de fenêtres (aperçu)                     | Autoriser l’enregistrement d’écran dans Réglages Système | Expérimental, nécessite FFmpeg     |
| [Android 10 ou ultérieur](./skills.md#mobile-connection)        | Dictée et synthèse vocale du téléphone             | Capture à confirmer sur le PC                            | Indisponible                       |

Choisissez arm64 pour une puce Apple Silicon ou x64 pour un Mac Intel. [Configurer la capture](../clipping.md) · [Configuration requise](./reference.md#system-requirements)

</details>

<details>
<summary><strong>Associer un téléphone Android à CapriCore</strong></summary>

**Vous utilisez la version de test pour Android ?** La version publique s’installe à côté de la version de test. Vos données restent dans cette dernière. Associez à nouveau votre téléphone dans la nouvelle application.

Pour associer le téléphone, utilisez le code affiché sur votre ordinateur. Ce QR code ouvre le guide Android.

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.0/docs/readme/skills.md#mobile-connection"><img src="./android-qr.svg" width="132" alt="Android · QR"></a></p>

Sur le PC, ouvrez **Paramètres → Compétences → Connexion mobile**. Vérifiez les autorisations et générez un code d’association. Sur le téléphone, ouvrez **Appareils → Scanner le QR**. Comparez les six chiffres avant de valider. Autorisez la conversation partagée pour poursuivre la discussion. Les deux appareils ont besoin d’une connexion internet. [Guide d’association](./skills.md#mobile-connection)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/pairing-small.webp">
  <img src="./showcase/pairing.webp" width="100%" alt="Autorisations sur le PC et bouton pour scanner le code QR sur Android.">
</picture>

</details>

## CapriCore en action

### Des notes de studio au rappel sur Android

Recherchez **soundcheck** dans [Local Brain](./skills.md#local-brain) pour vérifier l’heure dans la note. En mode **Téléphone**, demandez un rappel à 18 h 30, même sans associer le PC. [Session notes.md](./showcase/Session%20notes.md)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Résultat de recherche dans Local Brain et rappel enregistré sur Android.">
</picture>

### Capri & Johnny Silverhand

Faites glisser Capri sur le bord d’une fenêtre ou lancez de la musique pour la voir danser. Johnny joue de la guitare en rythme. Chaque personnage a son propre historique et ses propres souvenirs.

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><img src="./trailer-afterglow.jpg" width="32%" alt="Afterglow · 1.5.0"></a> <a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="32%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

[Galerie](./gallery.md) · [Images fixes](./stills.md) · [Studio de personnages 3D](./reference.md#3d-character-studio)

<details>
<summary><strong>Découvrir les personnages et les démonstrations</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Compétences à essayer

Activez une fonction dans **Paramètres → Compétences**, puis cliquez sur **Appliquer les modifications**. Voici quelques idées.

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">Saisie vocale</a></strong> &nbsp; Appelez Capri par son nom et demandez-lui de lancer un minuteur de cinq minutes.

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">Observation de l’écran</a></strong> &nbsp; Partagez uniquement la fenêtre concernée et demandez ce que signifie un message d’erreur.

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; Ajoutez un manuel et posez une question. Vérifiez la réponse dans le passage retrouvé.

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">Écoute musicale</a></strong> &nbsp; Lancez un morceau et regardez le personnage bouger en rythme.

<img src="./icons/clipping.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#clipping">Clips</a></strong> &nbsp; Cliquez sur le cercle près du micro avant de jouer. Dites « Capri, clip that » pour garder les dernières secondes.

<img src="./icons/telegram.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#telegram">Telegram</a></strong> &nbsp; Connectez votre bot. Vos invités peuvent discuter avec le personnage sans voir vos échanges.

[Les 28 compétences](./catalog.md) · [Guides illustrés](./skills.md) · [Commandes du bureau](../companion-controls.md)

## Confidentialité et autorisations

Un modèle local traite les messages sur votre ordinateur. Un service externe peut recevoir vos messages, des souvenirs pertinents, des résultats d’actions et les images partagées. L’historique ordinaire est conservé localement sans chiffrement intégral. **Échap** arrête le contrôle de l’ordinateur. Arrêtez la capture vidéo séparément. [Sécurité](../SECURITY.md)

Le journal facultatif des commandes vocales conserve les commandes et les décisions du modèle en mémoire jusqu’à sa désactivation ou la fermeture de l’application. Ces données figurent dans le rapport si vous joignez les journaux récents. [Confidentialité](../privacy.md)

<details>
<summary><strong>Questions fréquentes</strong></summary>

[FAQ du site CapriCore](https://capri-core.com/#faq)

**Faut-il un compte ou une connexion ?**<br>
Après l’installation, le chat local fonctionne hors ligne. Les téléchargements, la recherche en ligne et l’association du téléphone nécessitent internet. Un fournisseur en ligne peut exiger un compte et facturer son service. [Guide des API](../external-api.md)

**Pourquoi les réponses s’affichent-elles sans le son ?**<br>
Activez les réponses vocales, choisissez une voix pour la langue de la conversation et vérifiez la sortie audio. La saisie vocale commande le micro. [Configurer la voix](./skills.md#spoken-replies)

**Comment garder mes réglages lors d’une mise à jour ?**<br>
Ouvrez **Paramètres → Mises à jour**. Sous Windows, vous pouvez aussi relancer l’installation dans le même dossier pour conserver vos données et les modèles compatibles. [Mises à jour et récupération](../updates.md)

</details>

## Développement

L’application Electron transmet les messages à une session OpenClaw distincte pour chaque personnage. Suivez la requête jusqu’au serveur local llama.cpp ou à l’adaptateur de votre fournisseur d’API.

<a href="./reference.md#inside-capricore"><img src="./showcase/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></a>

[Architecture](./reference.md#inside-capricore) · [Compiler le code](./reference.md#start-from-source) · Code source → [`main.mjs`](../../apps/desktop/main.mjs) · [`settings-catalog.mjs`](../../packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](../../packages/runtime/src/providers/llama-bridge.mjs)

## Communauté

Montrez votre bureau ou partagez un clip sur [Discord](https://discord.gg/capricore). Découvrez les personnes qui font vivre CapriCore dans le [Hall of Fame](../hall-of-fame.md).

[Signaler un bug](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Signaler une faille en privé](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Contribuer](../CONTRIBUTING.md)

[Site](https://capri-core.com/) · [Historique des versions](https://github.com/CapriChooms/CapriCore/releases)

### Évolution des étoiles sur GitHub

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="Évolution des étoiles sur GitHub">
  </picture>
</a>

---

Le code est sous licence [GPL-3.0-only](../../LICENSE). Les illustrations, voix, modèles et paquets tiers ont leurs propres conditions. [Licences](../licensing.md) · [Mentions](../../THIRD_PARTY_NOTICES.md)

CapriCore est un projet de fans non officiel. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [Crédits des illustrations](../character-assets.md)

<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · **Español** · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>Un compañero de IA de código abierto que vive en tu escritorio.</strong><br>
Escribe o habla con Capri o Johnny. Usa un modelo en tu equipo o conecta tu servicio habitual.</p>

<p align="center"><strong><a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.4.3">Versión pública 1.4.3</a></strong> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/SHA256SUMS.txt">SHA-256</a> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-source.zip">Código fuente (ZIP)</a></p>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/CapriSetup-1.4.3.exe"><img src="./windows.svg" alt="Descargar · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-linux-x86_64.tar.gz"><img src="./linux.svg" alt="Descargar · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-macOS-arm64.zip"><img src="./macos.svg" alt="Descargar · macOS · Apple Silicon"></a></p>

<p align="center"><sub>Las versiones de Linux y macOS son experimentales. Puedes descargar sin cuenta de GitHub.</sub></p>

<p align="center"><a href="#primeros-pasos">Instalación</a> &nbsp;·&nbsp; <a href="#capricore-en-acción">Demos</a> &nbsp;·&nbsp; <a href="#habilidades-para-probar">Habilidades</a> &nbsp;·&nbsp; <a href="#privacidad-y-permisos">Privacidad</a> &nbsp;·&nbsp; <a href="#desarrollo">Desarrollo</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="Ejemplo de conversación en CapriCore 1.4.3">
</picture>

<p align="center"><sub>Ejemplo de conversación en CapriCore 1.4.3</sub></p>

## Primeros pasos

1. Elige el idioma y el personaje en el instalador de Windows. Para Linux y macOS, sigue la guía correspondiente. [Windows](./guide.md#windows) · [Linux](./guide.md#linux) · [macOS](./guide.md#macos)
2. **Elige cómo generar las respuestas.** Con 16 GB de RAM, empieza con un modelo local pequeño (2B o 4B) sin voz. Elige **Usar API** para ahorrarte la descarga del modelo. [Comparar opciones](./guide.md#hardware-profiles)
3. **Inicia una conversación.** Pregunta «¿Qué canciones pondrías en una lista de synthwave?» y pulsa **Intro**. Puedes activar el micrófono y las respuestas de voz por separado.

<p align="center"><a href="./guide.md">Instalación y requisitos</a> · <a href="https://capri-core.com/#install/configurator">Elegir modelo</a> · <a href="https://discord.gg/capricore">Discord</a></p>

## CapriCore en acción

### Buscar en tus notas

Guarda [Session notes.md](./showcase/Session%20notes.md) en la carpeta **Local Brain**, actualiza el índice y busca **soundcheck**. Comprueba la hora y el estudio en la nota original.

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Local Brain muestra un fragmento de la nota.">
</picture>

### Capri & Johnny Silverhand

Arrastra a Capri al borde de una ventana o pon música para verla bailar. Johnny toca la guitarra al ritmo de la canción. Cada personaje tiene su propio historial y sus propios recuerdos.

[Capri · 2D & Johnny · 3D](./guide.md#characters)

<p align="center"><a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="48%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="48%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

<details>
<summary><strong>Conoce a los personajes y mira las demostraciones</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Habilidades para probar

**Ajustes → Habilidades** &nbsp;·&nbsp; [Las 25 habilidades](./skills.md)

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">Entrada de voz</a></strong> &nbsp; Llama a Capri por su nombre y pídele un temporizador de cinco minutos.

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">Observación de pantalla</a></strong> &nbsp; Comparte solo la ventana que te interesa y pregunta qué significa un error.

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; Añade un manual y haz una pregunta. Comprueba la respuesta en el fragmento encontrado.

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">Escuchar música</a></strong> &nbsp; Pon una canción y observa cómo se mueve el personaje al ritmo de la música.

## Privacidad y permisos

Un modelo local procesa los mensajes en tu equipo. Un proveedor externo puede recibir mensajes, recuerdos relevantes, resultados de acciones e imágenes compartidas. El historial normal se guarda localmente sin cifrado completo. Pulsa **Esc** para detener el control del equipo. No publiques grabaciones, chats privados ni claves de API. [Seguridad](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/SECURITY.md)

<details>
<summary><strong>Preguntas frecuentes</strong></summary>

[Preguntas frecuentes en la web de CapriCore](https://capri-core.com/#faq)

**¿Por qué veo las respuestas pero no las oigo?**<br>
Activa las respuestas de voz, elige una voz para el idioma de la conversación y comprueba la salida de audio. La entrada de voz controla el micrófono. [Configurar la voz](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/voice-installation.md)

**¿Cómo conservo mis ajustes al actualizar?**<br>
Abre **Ajustes → Actualizaciones**. En Windows también puedes ejecutar el instalador en la misma carpeta para conservar los datos y los modelos compatibles. [Actualizaciones y recuperación](./guide.md#updates)

</details>

## Desarrollo

La aplicación Electron envía los mensajes a una sesión de OpenClaw por personaje. Sigue la solicitud hasta el servidor local de llama.cpp o el adaptador de tu proveedor de API.

<a href="https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md"><img src="./showcase/runtime.svg" width="100%" alt="OpenClaw · Electron → OpenClaw → llama.cpp / API"></a>

Usa el código fuente de v1.4.3 para compilar la versión publicada. La rama predeterminada es distinta. **[Código fuente · v1.4.3](https://github.com/CapriChooms/CapriCore/tree/v1.4.3)**

[Arquitectura](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md) · [Compilar el código](./guide.md#start-from-source) · [`main.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/apps/desktop/main.mjs) · [`settings-catalog.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/runtime/src/providers/llama-bridge.mjs)

## Comunidad

Comparte tu escritorio o un clip en [Discord](https://discord.gg/capricore). Conoce a quienes hacen posible CapriCore en el [Hall of Fame](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/hall-of-fame.md).

[Informar de un error](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Avisar de una vulnerabilidad en privado](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Web](https://capri-core.com/) · [Historial de versiones](https://github.com/CapriChooms/CapriCore/releases)

<details>
<summary>Estrellas en GitHub a lo largo del tiempo</summary>

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="Estrellas en GitHub a lo largo del tiempo">
  </picture>
</a>

</details>

---

El código se distribuye bajo [GPL-3.0-only](../../LICENSE). Las ilustraciones, voces, modelos y paquetes de terceros tienen sus propias condiciones. [Licencias](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/licensing.md) · [Avisos](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/THIRD_PARTY_NOTICES.md)

CapriCore es un proyecto no oficial creado por fans. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED.

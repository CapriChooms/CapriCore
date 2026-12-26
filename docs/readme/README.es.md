<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · **Español** · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>Un compañero de IA de código abierto que vive en tu escritorio.</strong><br>
Escribe o habla con Capri o Johnny. Usa un modelo en tu equipo o conecta tu servicio habitual.</p>

<div align="center">

**[Desktop 1.5.0](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0)** · [Android 1.0.0](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="./windows.svg" alt="Descargar · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-linux-x86_64.tar.gz"><img src="./linux.svg" alt="Descargar · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-arm64.zip"><img src="./macos.svg" alt="Descargar · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-x64.zip"><img src="./macos-intel.svg" alt="Descargar · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="./android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>Las versiones para Linux y macOS son experimentales. &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0">Versión pública 1.5.0</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#primeros-pasos">Instalación</a> &nbsp;·&nbsp; <a href="#capricore-en-acción">Demos</a> &nbsp;·&nbsp; <a href="#habilidades-para-probar">Habilidades</a> &nbsp;·&nbsp; <a href="#privacidad-y-permisos">Privacidad</a> &nbsp;·&nbsp; <a href="#desarrollo">Desarrollo</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="Conversación de ejemplo en CapriCore 1.5.0. La prueba de sonido empieza a las 18:30 en el estudio B.">
</picture>

<p align="center"><sub>Conversación de ejemplo en CapriCore 1.5.0. La prueba de sonido empieza a las 18:30 en el estudio B.</sub></p>

## Primeros pasos

1. **Instala CapriCore.** Elige tu sistema arriba y luego selecciona un personaje y un idioma. [Instalación en Windows](../installation-wizard.md) · [Guía de Linux](../LINUX-PREVIEW.md) · [Guía de Mac](../macos.md)
2. **Elige cómo generar las respuestas.** Con 16 GB de RAM, empieza con un modelo local pequeño (2B) sin voz. Elige **Online API** para ahorrarte la descarga del modelo. [Comparar opciones](./reference.md#hardware-profiles)
3. **Inicia una conversación.** Pregunta «¿Qué canciones pondrías en una lista de synthwave?» y pulsa **Intro**. Puedes activar el micrófono y las respuestas de voz por separado.

<p align="center"><a href="https://capri-core.com/#install/configurator">Elegir modelo</a> · <a href="../README.md">Guías</a> · <a href="https://discord.gg/capricore">Discord</a></p>

<details>
<summary><strong>Comparar plataformas y funciones</strong></summary>

| Plataforma                                                     | Voz                                                | Pantalla compartida                                     | Clips                            |
| -------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------- | -------------------------------- |
| [Windows 10 22H2 o posterior · x64](../installation-wizard.md) | [Classic · Realtime](./skills.md#computer-control) | Elige una pantalla o ventana                            | Instalación automática de FFmpeg |
| [Linux · x86-64](../LINUX-PREVIEW.md)                          | Control básico de ventanas en X11 (prueba)         | Selector del sistema en Wayland                         | Experimental, solo X11           |
| [macOS 13.5 o posterior](../macos.md)                          | Control básico de ventanas (prueba)                | Permite la grabación de pantalla en Ajustes del Sistema | Experimental, requiere FFmpeg    |
| [Android 10 o posterior](./skills.md#mobile-connection)        | Dictado y voz del móvil                            | Captura previa autorización en el PC                    | No disponible                    |

Elige arm64 para Apple Silicon o x64 para un Mac con Intel. [Configurar la grabación](../clipping.md) · [Requisitos del sistema](./reference.md#system-requirements)

</details>

<details>
<summary><strong>Conecta tu teléfono Android a CapriCore</strong></summary>

**¿Usas la versión de prueba para Android?** La aplicación pública se instala junto a la de prueba. Tus datos se quedan en la aplicación anterior. Vuelve a vincular el teléfono desde la nueva.

Para vincular el móvil, usa el código que aparece en el ordenador. Este código QR abre la guía para Android.

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.0/docs/readme/skills.md#mobile-connection"><img src="./android-qr.svg" width="132" alt="Android · QR"></a></p>

En el PC, abre **Ajustes → Habilidades → Conexión móvil**. Revisa los permisos y crea un código de vinculación. En el móvil, abre **Dispositivos → Escanear QR**. Compara los seis dígitos antes de aceptar. Permite la conversación compartida para continuar el mismo chat. Ambos dispositivos necesitan internet. [Guía de vinculación](./skills.md#mobile-connection)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/pairing-small.webp">
  <img src="./showcase/pairing.webp" width="100%" alt="Permisos en el PC y botón para escanear el QR en Android.">
</picture>

</details>

## CapriCore en acción

### De las notas del estudio al recordatorio

Busca **soundcheck** en [Local Brain](./skills.md#local-brain) para comprobar la hora en la nota. En modo **Teléfono**, pide un recordatorio para las 18:30. No hace falta vincular el PC. [Session notes.md](./showcase/Session%20notes.md)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Resultado de Local Brain y recordatorio guardado en Android.">
</picture>

### Capri & Johnny Silverhand

Arrastra a Capri al borde de una ventana o pon música para verla bailar. Johnny toca la guitarra al ritmo de la canción. Cada personaje tiene su propio historial y sus propios recuerdos.

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><img src="./trailer-afterglow.jpg" width="32%" alt="Afterglow · 1.5.0"></a> <a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="32%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

[Galería](./gallery.md) · [Imágenes sin animación](./stills.md) · [Estudio de personajes 3D](./reference.md#3d-character-studio)

<details>
<summary><strong>Conoce a los personajes y mira las demostraciones</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Habilidades para probar

Activa una función en **Ajustes → Habilidades** y pulsa **Aplicar cambios**. Prueba alguna de estas ideas.

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">Entrada de voz</a></strong> &nbsp; Llama a Capri por su nombre y pídele un temporizador de cinco minutos.

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">Observación de pantalla</a></strong> &nbsp; Comparte solo la ventana que te interesa y pregunta qué significa un error.

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; Añade un manual y haz una pregunta. Comprueba la respuesta en el fragmento encontrado.

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">Escuchar música</a></strong> &nbsp; Pon una canción y observa cómo se mueve el personaje al ritmo de la música.

<img src="./icons/clipping.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#clipping">Clips</a></strong> &nbsp; Pulsa el círculo junto al micrófono antes de jugar. Di «Capri, clip that» para guardar los últimos segundos.

<img src="./icons/telegram.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#telegram">Telegram</a></strong> &nbsp; Conecta tu propio bot. Los invitados pueden chatear sin ver tus conversaciones.

[Las 28 habilidades](./catalog.md) · [Instrucciones ilustradas](./skills.md) · [Controles de escritorio](../companion-controls.md)

## Privacidad y permisos

Un modelo local procesa los mensajes en tu equipo. Un proveedor externo puede recibir mensajes, recuerdos relevantes, resultados de acciones e imágenes compartidas. El historial normal se guarda localmente sin cifrado completo. **Esc** detiene el control del equipo. La grabación de vídeo se detiene por separado. [Seguridad](../SECURITY.md)

El registro opcional del control por voz guarda los comandos y las decisiones del modelo en memoria hasta que lo desactives o cierres la aplicación. Esos datos se incluyen en el informe si adjuntas los registros recientes. [Privacidad](../privacy.md)

<details>
<summary><strong>Preguntas frecuentes</strong></summary>

[Preguntas frecuentes en la web de CapriCore](https://capri-core.com/#faq)

**¿Necesito una cuenta o conexión a internet?**<br>
Tras la instalación, el chat local de texto funciona sin conexión. Las descargas, las búsquedas web y la vinculación del móvil necesitan internet. Un servicio en la nube puede exigir una cuenta y cobrar por el uso. [Guía de API](../external-api.md)

**¿Por qué veo las respuestas pero no las oigo?**<br>
Activa las respuestas de voz, elige una voz para el idioma de la conversación y comprueba la salida de audio. La entrada de voz controla el micrófono. [Configurar la voz](./skills.md#spoken-replies)

**¿Cómo conservo mis ajustes al actualizar?**<br>
Abre **Ajustes → Actualizaciones**. En Windows también puedes ejecutar el instalador en la misma carpeta para conservar los datos y los modelos compatibles. [Actualizaciones y recuperación](../updates.md)

</details>

## Desarrollo

La aplicación Electron envía los mensajes a una sesión de OpenClaw por personaje. Sigue la solicitud hasta el servidor local de llama.cpp o el adaptador de tu proveedor de API.

<a href="./reference.md#inside-capricore"><img src="./showcase/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></a>

[Arquitectura](./reference.md#inside-capricore) · [Compilar el código](./reference.md#start-from-source) · Código fuente → [`main.mjs`](../../apps/desktop/main.mjs) · [`settings-catalog.mjs`](../../packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](../../packages/runtime/src/providers/llama-bridge.mjs)

## Comunidad

Comparte tu escritorio o un clip en [Discord](https://discord.gg/capricore). Conoce a quienes hacen posible CapriCore en el [Hall of Fame](../hall-of-fame.md).

[Informar de un error](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Avisar de una vulnerabilidad en privado](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Colaborar](../CONTRIBUTING.md)

[Web](https://capri-core.com/) · [Historial de versiones](https://github.com/CapriChooms/CapriCore/releases)

### Estrellas en GitHub a lo largo del tiempo

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="Estrellas en GitHub a lo largo del tiempo">
  </picture>
</a>

---

El código se distribuye bajo [GPL-3.0-only](../../LICENSE). Las ilustraciones, voces, modelos y paquetes de terceros tienen sus propias condiciones. [Licencias](../licensing.md) · [Avisos](../../THIRD_PARTY_NOTICES.md)

CapriCore es un proyecto no oficial creado por fans. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [Créditos de las ilustraciones](../character-assets.md)

<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · **Português** · [Español](./README.es.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>Uma companhia de IA de código aberto para a sua área de trabalho.</strong><br>
Converse com a Capri ou o Johnny por texto ou voz. Use um modelo no computador ou conecte seu serviço de IA.</p>

<div align="center">

**[Desktop 1.5.0](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0)** · [Android 1.0.0](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="./windows.svg" alt="Baixar · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-linux-x86_64.tar.gz"><img src="./linux.svg" alt="Baixar · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-arm64.zip"><img src="./macos.svg" alt="Baixar · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-x64.zip"><img src="./macos-intel.svg" alt="Baixar · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="./android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>As versões para Linux e macOS são experimentais. &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0">Versão pública 1.5.0</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#primeiros-passos">Instalação</a> &nbsp;·&nbsp; <a href="#capricore-em-ação">Demos</a> &nbsp;·&nbsp; <a href="#habilidades">Habilidades</a> &nbsp;·&nbsp; <a href="#privacidade-e-permissões">Privacidade</a> &nbsp;·&nbsp; <a href="#desenvolvimento">Desenvolvimento</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="Exemplo de conversa no CapriCore 1.5.0. A passagem de som começa às 18h30 no estúdio B.">
</picture>

<p align="center"><sub>Exemplo de conversa no CapriCore 1.5.0. A passagem de som começa às 18h30 no estúdio B.</sub></p>

## Primeiros passos

1. **Instale o CapriCore.** Escolha seu sistema acima, depois o personagem e o idioma. [Instalação no Windows](../installation-wizard.md) · [Guia do Linux](../LINUX-PREVIEW.md) · [Guia do Mac](../macos.md)
2. **Escolha um modelo.** Com 16 GB de RAM, comece com um modelo local pequeno (2B) sem voz. A opção **Online API** evita o download do modelo. [Comparar opções](./reference.md#hardware-profiles)
3. **Converse.** Pergunte “Quais músicas você colocaria numa playlist de synthwave?” e pressione **Enter**. Ative o microfone e as respostas por voz separadamente.

<p align="center"><a href="https://capri-core.com/#install/configurator">Escolher modelo</a> · <a href="../README.md">Guias</a> · <a href="https://discord.gg/capricore">Discord</a></p>

<details>
<summary><strong>Comparar plataformas e recursos</strong></summary>

| Plataforma                                                     | Voz                                                | Compartilhamento de tela                          | Clipes                      |
| -------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------- | --------------------------- |
| [Windows 10 22H2 ou superior · x64](../installation-wizard.md) | [Classic · Realtime](./skills.md#computer-control) | Escolha uma tela ou janela                        | FFmpeg automático           |
| [Linux · x86-64](../LINUX-PREVIEW.md)                          | Comandos de janela no X11 (prévia)                 | Seletor do sistema no Wayland                     | Experimental, só X11        |
| [macOS 13.5 ou superior](../macos.md)                          | Comandos de janela (prévia)                        | Permita a gravação da tela nos Ajustes do Sistema | Experimental, requer FFmpeg |
| [Android 10 ou superior](./skills.md#mobile-connection)        | Ditado e voz do celular                            | Captura com aprovação no PC                       | Indisponível                |

Escolha arm64 para Apple Silicon ou x64 para Mac com Intel. [Configurar gravação](../clipping.md) · [Requisitos](./reference.md#system-requirements)

</details>

<details>
<summary><strong>Conectar o celular Android ao CapriCore</strong></summary>

**Usa a versão de teste para Android?** O aplicativo público é instalado ao lado da versão de teste. Os dados ficam no aplicativo anterior. Emparelhe o celular de novo no novo aplicativo.

Para parear o celular, use o código que aparece no computador. Este QR code abre o guia do Android.

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.0/docs/readme/skills.md#mobile-connection"><img src="./android-qr.svg" width="132" alt="Android · QR"></a></p>

No PC, abra **Configurações → Habilidades → Conexão móvel**. Revise as permissões e gere um código. No celular, abra **Dispositivos → Ler QR**. Confira os seis dígitos antes de aceitar. Para continuar a conversa, permita o chat compartilhado. Os dois dispositivos precisam de internet. [Guia de conexão](./skills.md#mobile-connection)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/pairing-small.webp">
  <img src="./showcase/pairing.webp" width="100%" alt="Permissões da sessão no PC e leitor de QR no Android.">
</picture>

</details>

## CapriCore em ação

### Da anotação no PC ao lembrete no celular

Procure **soundcheck** no [Local Brain](./skills.md#local-brain) para conferir o horário na anotação. No modo **Celular**, peça um lembrete para as 18h30. Não é preciso parear o PC. [Session notes.md](./showcase/Session%20notes.md)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Resultado no Local Brain e lembrete salvo no Android.">
</picture>

### Capri & Johnny Silverhand

Arraste a Capri até a borda de uma janela ou coloque música para vê-la dançar. Johnny toca guitarra no ritmo. Cada personagem tem memórias e histórico próprios.

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><img src="./trailer-afterglow.jpg" width="32%" alt="Afterglow · 1.5.0"></a> <a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="32%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

[Galeria](./gallery.md) · [Imagens estáticas](./stills.md) · [Estúdio de personagens 3D](./reference.md#3d-character-studio)

<details>
<summary><strong>Conheça os personagens</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Habilidades

Em **Configurações → Habilidades**, ative um recurso e clique em **Aplicar alterações**.

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">Entrada de voz</a></strong> &nbsp; Chame a Capri pelo nome e peça um temporizador de cinco minutos.

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">Observação da tela</a></strong> &nbsp; Compartilhe só a janela necessária e pergunte o que significa um erro.

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; Adicione um manual, faça uma pergunta e confira o trecho encontrado.

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">Música</a></strong> &nbsp; Toque uma música e veja o personagem acompanhar o ritmo.

<img src="./icons/clipping.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#clipping">Clipes</a></strong> &nbsp; Clique no círculo ao lado do microfone antes de jogar. Use “Salvar clipe” para guardar os últimos segundos.

<img src="./icons/telegram.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#telegram">Telegram</a></strong> &nbsp; Conecte seu bot. Os convidados conversam sem ver seu histórico.

[Todas as 28 habilidades](./catalog.md) · [Guias ilustrados](./skills.md) · [Controles do PC](../companion-controls.md)

## Privacidade e permissões

O modelo local processa mensagens no PC. Um serviço externo pode receber mensagens, memórias relevantes, resultados de ações e imagens compartilhadas. O histórico comum fica no dispositivo sem criptografia completa. **Esc** interrompe o controle do computador. Pare a gravação separadamente. [Segurança](../SECURITY.md)

O registro opcional do controle por voz mantém comandos e decisões do modelo na memória até você desativá-lo ou sair do aplicativo. Esses dados entram no relatório se você incluir os registros recentes. [Privacidade](../privacy.md)

<details>
<summary><strong>Dúvidas frequentes</strong></summary>

[Perguntas frequentes no site](https://capri-core.com/#faq)

**Preciso de conta ou internet?**<br>
Após a instalação, o chat local funciona offline. Downloads, pesquisas e conexão móvel precisam de internet. Serviços externos podem exigir conta e cobrar pelo uso. [Guia de API](../external-api.md)

**Por que não ouço as respostas?**<br>
Ative as respostas por voz, escolha uma voz para o idioma da conversa e confira a saída de áudio. A entrada de voz controla o microfone. [Configurar voz](./skills.md#spoken-replies)

**Como atualizo sem perder ajustes?**<br>
Abra **Configurações → Atualizações**. No Windows, reinstale na mesma pasta para preservar os dados e modelos compatíveis. [Atualização e recuperação](../updates.md)

</details>

## Desenvolvimento

O aplicativo Electron encaminha as mensagens para uma sessão do OpenClaw por personagem. Acompanhe a solicitação até o servidor local do llama.cpp ou o adaptador do provedor de API.

<a href="./reference.md#inside-capricore"><img src="./showcase/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></a>

[Arquitetura](./reference.md#inside-capricore) · [Compilar](./reference.md#start-from-source) · Código-fonte → [`main.mjs`](../../apps/desktop/main.mjs) · [`settings-catalog.mjs`](../../packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](../../packages/runtime/src/providers/llama-bridge.mjs)

## Comunidade

Compartilhe sua área de trabalho ou um clipe no [Discord](https://discord.gg/capricore). Conheça quem ajuda o projeto no [Hall of Fame](../hall-of-fame.md).

[Relatar erro](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Comunicar vulnerabilidade em particular](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Contribuir](../CONTRIBUTING.md)

[Site](https://capri-core.com/) · [Histórico de versões](https://github.com/CapriChooms/CapriCore/releases)

### Estrelas no GitHub

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="Estrelas no GitHub">
  </picture>
</a>

---

O código usa [GPL-3.0-only](../../LICENSE). Imagens, vozes, modelos e pacotes de terceiros têm termos próprios. [Licenças](../licensing.md) · [Avisos](../../THIRD_PARTY_NOTICES.md)

CapriCore é um projeto não oficial feito por fãs. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [Créditos das imagens](../character-assets.md)

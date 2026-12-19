<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · **Português** · [Español](./README.es.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>Uma companhia de IA de código aberto para a sua área de trabalho.</strong><br>
Converse com a Capri ou o Johnny por texto ou voz. Use um modelo no computador ou conecte seu serviço de IA.</p>

<p align="center"><strong><a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.4.3">Versão pública 1.4.3</a></strong> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/SHA256SUMS.txt">SHA-256</a> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-source.zip">Código-fonte (ZIP)</a></p>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/CapriSetup-1.4.3.exe"><img src="./windows.svg" alt="Baixar · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-linux-x86_64.tar.gz"><img src="./linux.svg" alt="Baixar · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-macOS-arm64.zip"><img src="./macos.svg" alt="Baixar · macOS · Apple Silicon"></a></p>

<p align="center"><sub>Linux e macOS são experimentais. Não é preciso ter conta no GitHub para baixar.</sub></p>

<p align="center"><a href="#primeiros-passos">Instalação</a> &nbsp;·&nbsp; <a href="#capricore-em-ação">Demos</a> &nbsp;·&nbsp; <a href="#habilidades">Habilidades</a> &nbsp;·&nbsp; <a href="#privacidade-e-permissões">Privacidade</a> &nbsp;·&nbsp; <a href="#desenvolvimento">Desenvolvimento</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="Exemplo de conversa no CapriCore 1.4.3">
</picture>

<p align="center"><sub>Exemplo de conversa no CapriCore 1.4.3</sub></p>

## Primeiros passos

1. No instalador do Windows, selecione idioma e personagem. Para Linux e macOS, siga o guia da sua plataforma. [Windows](./guide.md#windows) · [Linux](./guide.md#linux) · [macOS](./guide.md#macos)
2. **Escolha um modelo.** Com 16 GB de RAM, comece com um modelo local pequeno (2B ou 4B) sem voz. A opção **Usar API** evita o download do modelo. [Comparar opções](./guide.md#hardware-profiles)
3. **Converse.** Pergunte “Quais músicas você colocaria numa playlist de synthwave?” e pressione **Enter**. Ative o microfone e as respostas por voz separadamente.

<p align="center"><a href="./guide.md">Instalação e requisitos</a> · <a href="https://capri-core.com/#install/configurator">Escolher modelo</a> · <a href="https://discord.gg/capricore">Discord</a></p>

## CapriCore em ação

### Pesquise nas suas anotações

Salve [Session notes.md](./showcase/Session%20notes.md) na pasta **Local Brain**, atualize o índice e busque **soundcheck**. Confira o horário e a sala na anotação original.

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="O Local Brain exibe o trecho original.">
</picture>

### Capri & Johnny Silverhand

Arraste a Capri até a borda de uma janela ou coloque música para vê-la dançar. Johnny toca guitarra no ritmo. Cada personagem tem memórias e histórico próprios.

[Capri · 2D & Johnny · 3D](./guide.md#characters)

<p align="center"><a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="48%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="48%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

<details>
<summary><strong>Conheça os personagens</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Habilidades

**Configurações → Habilidades** &nbsp;·&nbsp; [Todas as 25 habilidades](./skills.md)

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">Entrada de voz</a></strong> &nbsp; Chame a Capri pelo nome e peça um temporizador de cinco minutos.

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">Observação da tela</a></strong> &nbsp; Compartilhe só a janela necessária e pergunte o que significa um erro.

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; Adicione um manual, faça uma pergunta e confira o trecho encontrado.

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">Música</a></strong> &nbsp; Toque uma música e veja o personagem acompanhar o ritmo.

## Privacidade e permissões

O modelo local processa mensagens no PC. Um serviço externo pode receber mensagens, memórias relevantes, resultados de ações e imagens compartilhadas. O histórico comum fica no dispositivo sem criptografia completa. Pressione **Esc** para interromper o controle do computador. Não publique gravações, conversas pessoais nem chaves de API. [Segurança](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/SECURITY.md)

<details>
<summary><strong>Dúvidas frequentes</strong></summary>

[Perguntas frequentes no site](https://capri-core.com/#faq)

**Por que não ouço as respostas?**<br>
Ative as respostas por voz, escolha uma voz para o idioma da conversa e confira a saída de áudio. A entrada de voz controla o microfone. [Configurar voz](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/voice-installation.md)

**Como atualizo sem perder ajustes?**<br>
Abra **Configurações → Atualizações**. No Windows, reinstale na mesma pasta para preservar os dados e modelos compatíveis. [Atualização e recuperação](./guide.md#updates)

</details>

## Desenvolvimento

O aplicativo Electron encaminha as mensagens para uma sessão do OpenClaw por personagem. Acompanhe a solicitação até o servidor local do llama.cpp ou o adaptador do provedor de API.

<a href="https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md"><img src="./showcase/runtime.svg" width="100%" alt="OpenClaw · Electron → OpenClaw → llama.cpp / API"></a>

Use o código da v1.4.3 para compilar a versão publicada. A branch padrão tem código diferente. **[Código-fonte · v1.4.3](https://github.com/CapriChooms/CapriCore/tree/v1.4.3)**

[Arquitetura](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md) · [Compilar](./guide.md#start-from-source) · [`main.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/apps/desktop/main.mjs) · [`settings-catalog.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/runtime/src/providers/llama-bridge.mjs)

## Comunidade

Compartilhe sua área de trabalho ou um clipe no [Discord](https://discord.gg/capricore). Conheça quem ajuda o projeto no [Hall of Fame](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/hall-of-fame.md).

[Relatar erro](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Comunicar vulnerabilidade em particular](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Site](https://capri-core.com/) · [Histórico de versões](https://github.com/CapriChooms/CapriCore/releases)

<details>
<summary>Estrelas no GitHub</summary>

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="Estrelas no GitHub">
  </picture>
</a>

</details>

---

O código usa [GPL-3.0-only](../../LICENSE). Imagens, vozes, modelos e pacotes de terceiros têm termos próprios. [Licenças](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/licensing.md) · [Avisos](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/THIRD_PARTY_NOTICES.md)

CapriCore é um projeto não oficial feito por fãs. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED.

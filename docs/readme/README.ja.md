<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · **日本語**

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>デスクトップで暮らすオープンソースの AI パートナー</strong><br>
Capri や Johnny と文字や音声で会話できます。PC でモデルを動かすか、普段の AI サービスを接続してください。</p>

<p align="center"><strong><a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.4.3">公開版 1.4.3</a></strong> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/SHA256SUMS.txt">SHA-256</a> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-source.zip">ソースコード (ZIP)</a></p>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/CapriSetup-1.4.3.exe"><img src="./windows.svg" alt="ダウンロード · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-linux-x86_64.tar.gz"><img src="./linux.svg" alt="ダウンロード · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-macOS-arm64.zip"><img src="./macos.svg" alt="ダウンロード · macOS · Apple Silicon"></a></p>

<p align="center"><sub>Linux 版と macOS 版は試験版です。ダウンロードに GitHub アカウントは不要です。</sub></p>

<p align="center"><a href="#はじめに">導入</a> &nbsp;·&nbsp; <a href="#画面紹介">デモ</a> &nbsp;·&nbsp; <a href="#スキルを試す">スキル</a> &nbsp;·&nbsp; <a href="#プライバシーと権限">プライバシー</a> &nbsp;·&nbsp; <a href="#開発者向け">開発者向け</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="CapriCore 1.4.3 の会話例">
</picture>

<p align="center"><sub>CapriCore 1.4.3 の会話例</sub></p>

## はじめに

1. Windows のインストーラーで言語とキャラクターを選択します。Linux と macOS では各ガイドに従ってください。 [Windows](./guide.md#windows) · [Linux](./guide.md#linux) · [macOS](./guide.md#macos)
2. **モデルを選びます。** メモリが 16 GB なら、音声をオフにして小型のローカルモデル（2B または 4B）から始めましょう。**API を使用** すると大きなモデルのダウンロードを省けます。 [構成を比較](./guide.md#hardware-profiles)
3. **話しかけます。** 「シンセウェーブのおすすめ曲は？」と入力して **Enter** を押します。マイクと音声応答は個別に有効にできます。

<p align="center"><a href="./guide.md">インストールと動作環境</a> · <a href="https://capri-core.com/#install/configurator">モデル選び</a> · <a href="https://discord.gg/capricore">Discord</a></p>

## 画面紹介

### メモから情報を探す

[Session notes.md](./showcase/Session%20notes.md) を **Local Brain** フォルダーに保存し、インデックスを更新して **soundcheck** を検索します。元のメモと回答の時間、場所を照合できます。

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Local Brain に表示されたメモの抜粋。">
</picture>

### Capri & Johnny Silverhand

Capri をウィンドウの端にドラッグしたり、音楽を流して踊りを楽しんだりできます。Johnny は曲に合わせてギターを弾きます。会話履歴と記憶はキャラクターごとに独立しています。

[Capri · 2D & Johnny · 3D](./guide.md#characters)

<p align="center"><a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="48%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="48%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

<details>
<summary><strong>キャラクターとデモを見る</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## スキルを試す

**設定 → スキル** &nbsp;·&nbsp; [全25スキル](./skills.md)

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">音声入力</a></strong> &nbsp; Capri の名前を呼んで 5 分のタイマーを頼みましょう。

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">画面の観察</a></strong> &nbsp; 必要なウィンドウだけを共有して、エラーの意味を尋ねます。

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; 説明書を登録して質問し、該当箇所で回答を確認します。

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">音楽</a></strong> &nbsp; 曲を流すとキャラクターがリズムに合わせて動きます。

## プライバシーと権限

ローカルモデルは PC 内で処理します。外部サービスにはメッセージ、関連する記憶、操作結果、共有画像が送られる場合があります。通常の履歴は端末に保存され、完全には暗号化されません。 **Esc** で PC 操作を止められます。録音や個人的な会話、API キーは公開しないでください。 [安全ガイド](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/SECURITY.md)

<details>
<summary><strong>よくある質問</strong></summary>

[公式サイトのよくある質問](https://capri-core.com/#faq)

**返信の声が聞こえないときは？**<br>
音声応答を有効にし、会話言語の声と出力先を確認してください。音声入力はマイクの設定です。 [音声設定](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/voice-installation.md)

**設定を残して更新するには？**<br>
**設定 → 更新** を開きます。Windows では同じフォルダーに再インストールしてデータと互換モデルを残せます。 [更新と復旧](./guide.md#updates)

</details>

## 開発者向け

Electron アプリはキャラクターごとに別の OpenClaw セッションへメッセージを送ります。ローカルの llama.cpp サーバーまたは外部 API アダプターまでの処理を図で確認できます。

<a href="https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md"><img src="./showcase/runtime.svg" width="100%" alt="OpenClaw · Electron → OpenClaw → llama.cpp / API"></a>

公開版のビルドには v1.4.3 のソースを使ってください。デフォルトブランチは内容が異なります。 **[ソースコード · v1.4.3](https://github.com/CapriChooms/CapriCore/tree/v1.4.3)**

[構成](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md) · [ソースからビルド](./guide.md#start-from-source) · [`main.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/apps/desktop/main.mjs) · [`settings-catalog.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/runtime/src/providers/llama-bridge.mjs)

## コミュニティ

[Discord](https://discord.gg/capricore) でデスクトップやクリップを共有しましょう。[Hall of Fame](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/hall-of-fame.md) では協力者を紹介しています。

[不具合報告](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [脆弱性を非公開で報告](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [公式サイト](https://capri-core.com/) · [更新履歴](https://github.com/CapriChooms/CapriCore/releases)

<details>
<summary>GitHub スターの推移</summary>

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub スターの推移">
  </picture>
</a>

</details>

---

コードのライセンスは [GPL-3.0-only](../../LICENSE) です。画像、音声、モデル、他社のパッケージには個別の条件があります。 [ライセンス](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/licensing.md) · [表記](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/THIRD_PARTY_NOTICES.md)

CapriCore は非公式のファンプロジェクトです。 Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED.

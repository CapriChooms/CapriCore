<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · **日本語**

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>デスクトップで暮らすオープンソースの AI パートナー</strong><br>
Capri や Johnny と文字や音声で会話できます。PC でモデルを動かすか、普段の AI サービスを接続してください。</p>

<div align="center">

**[Desktop 1.5.0](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0)** · [Android 1.0.0](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="./windows.svg" alt="ダウンロード · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-linux-x86_64.tar.gz"><img src="./linux.svg" alt="ダウンロード · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-arm64.zip"><img src="./macos.svg" alt="ダウンロード · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-x64.zip"><img src="./macos-intel.svg" alt="ダウンロード · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="./android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>Linux 版と macOS 版は試験提供中です。 &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0">公開版 1.5.0</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#はじめに">導入</a> &nbsp;·&nbsp; <a href="#画面紹介">デモ</a> &nbsp;·&nbsp; <a href="#スキルを試す">スキル</a> &nbsp;·&nbsp; <a href="#プライバシーと権限">プライバシー</a> &nbsp;·&nbsp; <a href="#開発者向け">開発者向け</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="CapriCore 1.5.0 での会話例。サウンドチェックは18時30分にスタジオBで始まります。">
</picture>

<p align="center"><sub>CapriCore 1.5.0 での会話例。サウンドチェックは18時30分にスタジオBで始まります。</sub></p>

## はじめに

1. **CapriCore をインストールします。** 上から OS を選び、キャラクターと言語を設定します。 [Windows の導入](../installation-wizard.md) · [Linux ガイド](../LINUX-PREVIEW.md) · [Mac ガイド](../macos.md)
2. **モデルを選びます。** メモリが 16 GB なら、音声をオフにして小型のローカルモデル（2B）から始めましょう。**Online API** を選ぶと大きなモデルのダウンロードを省けます。 [構成を比較](./reference.md#hardware-profiles)
3. **話しかけます。** 「シンセウェーブのおすすめ曲は？」と入力して **Enter** を押します。マイクと音声応答は個別に有効にできます。

<p align="center"><a href="https://capri-core.com/#install/configurator">モデル選び</a> · <a href="../README.md">ガイド</a> · <a href="https://discord.gg/capricore">Discord</a></p>

<details>
<summary><strong>プラットフォーム別の機能</strong></summary>

| 環境                                                    | 音声                                               | 画面共有                             | クリップ                |
| ------------------------------------------------------- | -------------------------------------------------- | ------------------------------------ | ----------------------- |
| [Windows 10 22H2 以降 · x64](../installation-wizard.md) | [Classic · Realtime](./skills.md#computer-control) | 画面またはウィンドウを選択           | FFmpeg を自動導入       |
| [Linux · x86-64](../LINUX-PREVIEW.md)                   | X11 の基本的なウィンドウ操作（試験版）             | Wayland ではシステムの選択画面を使用 | 試験対応、X11 のみ      |
| [macOS 13.5 以降](../macos.md)                          | 基本的なウィンドウ操作（試験版）                   | システム設定で画面収録を許可         | 試験対応、FFmpeg が必要 |
| [Android 10 以降](./skills.md#mobile-connection)        | 端末の音声入力と読み上げ                           | PC で承認して画面を取得              | 非対応                  |

Apple シリコン搭載 Mac には arm64、Intel Mac には x64 を選んでください。 [録画ガイド](../clipping.md) · [動作環境](./reference.md#system-requirements)

</details>

<details>
<summary><strong>Android スマートフォンを CapriCore に接続する</strong></summary>

**Android のテスト版をお使いの方へ** 公開版はテスト版とは別にインストールされます。データはテスト版に残ります。公開版でスマートフォンをもう一度ペアリングしてください。

ペアリングにはパソコンに表示されるコードを使います。下の QR コードで Android ガイドを開けます。

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.0/docs/readme/skills.md#mobile-connection"><img src="./android-qr.svg" width="132" alt="Android · QR"></a></p>

PC の **設定 → スキル → モバイル接続** で権限を確認し、ペアリングコードを作成します。スマホの **デバイス → QR 読み取り** で読み、6 桁の数字を照合して承認します。会話を続けるにはチャットの共有を許可してください。両方の端末でネット接続が必要です。 [接続ガイド](./skills.md#mobile-connection)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/pairing-small.webp">
  <img src="./showcase/pairing.webp" width="100%" alt="PCのセッション権限と Android の QR 読み取りボタン。">
</picture>

</details>

## 画面紹介

### PCのメモを確認してスマホで通知を設定

[Local Brain](./skills.md#local-brain) で **soundcheck** を検索し、メモの時刻を確認します。**スマホモード**で18時30分のリマインダーを頼めます。PCとのペアリングは不要です。 [Session notes.md](./showcase/Session%20notes.md)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Local Brain の検索結果と Android に保存したリマインダー。">
</picture>

### Capri & Johnny Silverhand

Capri をウィンドウの端にドラッグしたり、音楽を流して踊りを楽しんだりできます。Johnny は曲に合わせてギターを弾きます。会話履歴と記憶はキャラクターごとに独立しています。

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><img src="./trailer-afterglow.jpg" width="32%" alt="Afterglow · 1.5.0"></a> <a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="32%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

[ギャラリー](./gallery.md) · [静止画](./stills.md) · [3D キャラクタースタジオ](./reference.md#3d-character-studio)

<details>
<summary><strong>キャラクターとデモを見る</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## スキルを試す

**設定 → スキル** で機能を有効にして **変更を適用** を押します。

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">音声入力</a></strong> &nbsp; Capri の名前を呼んで 5 分のタイマーを頼みましょう。

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">画面の観察</a></strong> &nbsp; 必要なウィンドウだけを共有して、エラーの意味を尋ねます。

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Local Brain</a></strong> &nbsp; 説明書を登録して質問し、該当箇所で回答を確認します。

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">音楽</a></strong> &nbsp; 曲を流すとキャラクターがリズムに合わせて動きます。

<img src="./icons/clipping.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#clipping">クリップ</a></strong> &nbsp; ゲーム前にマイク横の丸を押し、「クリップを保存」で直前の映像を残します。

<img src="./icons/telegram.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#telegram">Telegram</a></strong> &nbsp; 自分のボットを接続します。ゲストの会話は自分の会話と分かれています。

[全 28 スキル](./catalog.md) · [図解ガイド](./skills.md) · [PC の操作](../companion-controls.md)

## プライバシーと権限

ローカルモデルは PC 内で処理します。外部サービスにはメッセージ、関連する記憶、操作結果、共有画像が送られる場合があります。通常の履歴は端末に保存され、完全には暗号化されません。**Esc** で PC 操作を止められます。録画は別途停止してください。 [安全ガイド](../SECURITY.md)

音声操作のログを有効にすると、コマンドとモデルの判断がメモリに残ります。ログを無効にするかアプリを終了すると消去されます。最近の診断ログを添付すると、これらの内容がレポートに含まれます。[プライバシー](../privacy.md)

<details>
<summary><strong>よくある質問</strong></summary>

[公式サイトのよくある質問](https://capri-core.com/#faq)

**アカウントやネットは必要？**<br>
設定後のローカルチャットはオフラインで使えます。ダウンロード、検索、スマホ連携にはネットが必要です。クラウドは登録や料金が必要な場合があります。 [API ガイド](../external-api.md)

**返信の声が聞こえないときは？**<br>
音声応答を有効にし、会話言語の声と出力先を確認してください。音声入力はマイクの設定です。 [音声設定](./skills.md#spoken-replies)

**設定を残して更新するには？**<br>
**設定 → 更新** を開きます。Windows では同じフォルダーに再インストールしてデータと互換モデルを残せます。 [更新と復旧](../updates.md)

</details>

## 開発者向け

Electron アプリはキャラクターごとに別の OpenClaw セッションへメッセージを送ります。ローカルの llama.cpp サーバーまたは外部 API アダプターまでの処理を図で確認できます。

<a href="./reference.md#inside-capricore"><img src="./showcase/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></a>

[構成](./reference.md#inside-capricore) · [ソースからビルド](./reference.md#start-from-source) · ソースコード → [`main.mjs`](../../apps/desktop/main.mjs) · [`settings-catalog.mjs`](../../packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](../../packages/runtime/src/providers/llama-bridge.mjs)

## コミュニティ

[Discord](https://discord.gg/capricore) でデスクトップやクリップを共有しましょう。[Hall of Fame](../hall-of-fame.md) では協力者を紹介しています。

[不具合報告](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [脆弱性を非公開で報告](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [開発に参加](../CONTRIBUTING.md)

[公式サイト](https://capri-core.com/) · [更新履歴](https://github.com/CapriChooms/CapriCore/releases)

### GitHub スターの推移

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub スターの推移">
  </picture>
</a>

---

コードのライセンスは [GPL-3.0-only](../../LICENSE) です。画像、音声、モデル、他社のパッケージには個別の条件があります。 [ライセンス](../licensing.md) · [表記](../../THIRD_PARTY_NOTICES.md)

CapriCore は非公式のファンプロジェクトです。 Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [画像のクレジット](../character-assets.md)

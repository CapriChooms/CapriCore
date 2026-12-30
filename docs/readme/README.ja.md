<p align="center"><a href="../../README.md"><img src="./flags/en-link.svg" width="73" height="31" alt="English"></a>
<a href="README.ru.md"><img src="./flags/ru-link.svg" width="78" height="31" alt="Русский"></a>
<a href="README.pt-BR.md"><img src="./flags/pt-BR-link.svg" width="90" height="31" alt="Português"></a>
<a href="README.es.md"><img src="./flags/es-link.svg" width="77" height="31" alt="Español"></a>
<a href="README.fr.md"><img src="./flags/fr-link.svg" width="78" height="31" alt="Français"></a>
<a href="README.de.md"><img src="./flags/de-link.svg" width="77" height="31" alt="Deutsch"></a>
<a href="README.zh-CN.md"><img src="./flags/zh-CN-link.svg" width="79" height="31" alt="简体中文"></a>
<a href="README.hi.md"><img src="./flags/hi-link.svg" width="64" height="31" alt="हिन्दी"></a>
<a href="README.ar.md"><img src="./flags/ar-link.svg" width="70" height="31" alt="العربية"></a>
<strong><img src="./flags/ja-selected.svg" width="68" height="31" alt="日本語"></strong></p>

<h1 align="center"><picture><source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="./motion/cover-small-still.webp"><source media="(prefers-reduced-motion: reduce)" srcset="./motion/cover-still.webp"><source media="(max-width: 640px)" srcset="./motion/cover-small.webp"><img src="./motion/cover.webp" width="100%" alt="CapriCore"></picture></h1>

<p align="center"><strong>デスクトップと Android 向けのオープンソース AI パートナー。</strong><br>Capri や Johnny と文字や音声で会話できます。PC でモデルを動かすか、普段の AI サービスを接続してください。</p>

<p align="center"><strong>Android 版は PC の電源がオフでも単独で使えます。</strong><br>タイマー、メモ、電卓はオフラインで使えます。クラウド経由のチャットにはインターネット接続が必要です。</p>

<div align="center">

**[Desktop 1.5.2](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.2)** · [Android 1.0.2](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="./windows.svg" alt="ダウンロード · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.2/Capri-1.5.2-linux-x86_64.tar.gz"><img src="./linux.svg" alt="ダウンロード · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.2/Capri-1.5.2-macOS-arm64.zip"><img src="./macos.svg" alt="ダウンロード · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.2/Capri-1.5.2-macOS-x64.zip"><img src="./macos-intel.svg" alt="ダウンロード · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="./android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>Linux 版と macOS 版は試験提供中です。 &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.2">公開版 1.5.2</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.2/Capri-1.5.2-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#はじめに">導入</a> · <a href="#画面紹介">デモ</a> · <a href="#スキルを試す">スキル</a> · <a href="#プライバシーと権限">プライバシー</a> · <a href="#開発者向け">開発者向け</a></p>

<picture><source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="./motion/chat-small-still.webp"><source media="(prefers-reduced-motion: reduce)" srcset="./motion/chat-still.webp"><source media="(max-width: 640px)" srcset="./motion/chat-small.webp"><img src="./motion/chat.webp" width="100%" alt="CapriCore 1.5.0E5 での会話例。サウンドチェックは18時30分にスタジオBで始まります。"></picture>

<p align="center"><sub>CapriCore 1.5.0E5 での会話例。サウンドチェックは18時30分にスタジオBで始まります。 · <a href="#pcのメモを確認してスマホで通知を設定">例を試す</a></sub></p>

<a href="https://mozhenzhen.com/go/capricore">
  <picture>
    <source media="(max-width: 700px)" srcset="./mozhenzhen/ja-mobile.png">
    <img src="./mozhenzhen/ja.png" width="100%" alt="CapriCore × Mozhenzhen。AIの料金やコーディングプランを比較し、モデルの真偽や無料クレジットを確認できます。">
  </picture>
</a>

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
<summary><strong>Android 単体で使う場合と PC に接続する場合</strong></summary>

**スマートフォン**モードでは自分の API でチャットできます。PC のモデルを使う場合や会話を共有する場合にはペアリングしてください。

**Android のテスト版をお使いの方へ** 公開版はテスト版とは別にインストールされます。データはテスト版に残ります。公開版でスマートフォンをもう一度ペアリングしてください。

ペアリングにはパソコンに表示されるコードを使います。下の QR コードで Android ガイドを開けます。

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.2/docs/readme/skills.md#mobile-connection"><img src="./android-qr.svg" width="132" alt="Android · QR"></a></p>

PC の **設定 → スキル → モバイル接続** で権限を確認し、ペアリングコードを作成します。スマホの **デバイス → QR 読み取り** で読み、6 桁の数字を照合して承認します。会話を続けるにはチャットの共有を許可してください。両方の端末でネット接続が必要です。 [接続ガイド](./skills.md#mobile-connection)

<picture><source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="./motion/pairing-small-still.webp"><source media="(prefers-reduced-motion: reduce)" srcset="./motion/pairing-still.webp"><source media="(max-width: 640px)" srcset="./motion/pairing-small.webp"><img src="./motion/pairing.webp" width="100%" alt="PCのセッション権限と Android の QR 読み取りボタン。"></picture>

</details>

## 画面紹介

### Capri & Johnny Silverhand

Capri をウィンドウの端にドラッグしたり、音楽を流して踊りを楽しんだりできます。Johnny は曲に合わせてギターを弾きます。会話履歴と記憶はキャラクターごとに独立しています。

<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture>

<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture>

<details>
<summary><strong>Capri の9つの表情と Johnny の3D照明</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-expressions-still.webp"><img src="./capri-expressions.webp" width="68%" alt="Capri · 3 × 3"></picture></p>

<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/scene-lights-still.webp"><img src="./scene-lights.webp" width="100%" alt="Johnny · 3D"></picture>

</details>

[ギャラリー](./gallery.md) · [静止画](./stills.md) · [3D キャラクタースタジオ](./reference.md#3d-character-studio)

### PCのメモを確認してスマホで通知を設定

[Local Brain](./skills.md#local-brain) で **soundcheck** を検索し、メモの時刻を確認します。**スマホモード**で18時30分のリマインダーを頼めます。PCとのペアリングは不要です。 [Session notes.md](./showcase/Session%20notes.md)

<picture><source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="./motion/session-small-still.webp"><source media="(prefers-reduced-motion: reduce)" srcset="./motion/session-still.webp"><source media="(max-width: 640px)" srcset="./motion/session-small.webp"><img src="./motion/session.webp" width="100%" alt="Local Brain の検索結果と Android に保存したリマインダー。"></picture>

### トレーラー

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./motion/afterglow-still.webp"><img src="./motion/afterglow.webp" width="32%" alt="Afterglow · 1.5.0"></picture></a> <a href="https://capri-core.com/#media/watch-trailer"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./motion/capri-still.webp"><img src="./motion/capri.webp" width="32%" alt="Capri · 1.0"></picture></a> <a href="https://capri-core.com/#media/watch-trailer-140"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./motion/johnny-still.webp"><img src="./motion/johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></picture></a></p>

<p align="center"><sub><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4</a></sub></p>

## スキルを試す

**設定 → スキル** で機能を有効にして **変更を適用** を押します。

|                                                      プレビュー                                                       | スキル                                                                                                                                                                                                                       |
| :-------------------------------------------------------------------------------------------------------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <a href="./skills.md#mobile-connection"><img src="./skill-art/mobile.svg" width="192" alt="スマートフォンの接続"></a> | <strong><a href="./skills.md#mobile-connection">スマートフォンの接続</a></strong><br>QR コードで Android スマートフォンを接続し、利用を許可する PC の機能を選びます。                                                        |
|       <a href="./skills.md#clipping"><img src="./skill-art/clipping.svg" width="192" alt="ビデオクリップ"></a>        | <strong><a href="./skills.md#clipping">ビデオクリップ</a></strong><br>Windows で録画バッファーを有効にします。音声または <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>F10</kbd> で直前の 15 秒から 10 分間を MP4 に保存できます。 |
|          <a href="./skills.md#telegram"><img src="./skill-art/telegram.svg" width="192" alt="Telegram"></a>           | <strong><a href="./skills.md#telegram">Telegram</a></strong><br>自分の Telegram ボットで PC の会話を続けられます。                                                                                                           |
|     <a href="./skills.md#screen-observation"><img src="./skill-art/screen.svg" width="192" alt="画面の観察"></a>      | <strong><a href="./skills.md#screen-observation">画面の観察</a></strong><br>選択したウィンドウまたはモニターへのアクセスを許可し、何が表示されているかを尋ねます。画像のサポートはモデルによって異なる場合があります。       |
|       <a href="./skills.md#music-listening"><img src="./skill-art/music.svg" width="192" alt="音楽を聴く"></a>        | <strong><a href="./skills.md#music-listening">音楽を聴く</a></strong><br>Windows で、音楽鑑賞をオンにして、Capri がヘッドフォンを装着し、システム オーディオのビートに合わせて移動することを確認します。                     |

<details>
<summary><strong>会話 · 7</strong></summary>

|                                                        プレビュー                                                        | スキル                                                                                                                                                                                               |
| :----------------------------------------------------------------------------------------------------------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|         <a href="./skills.md#voice-input"><img src="./skill-art/microphone.svg" width="192" alt="音声入力"></a>          | <strong><a href="./skills.md#voice-input">音声入力</a></strong><br>起動フレーズを検出して、話した内容を文字に起こします。                                                                            |
|        <a href="./skills.md#spoken-replies"><img src="./skill-art/voice.svg" width="192" alt="音声での返答"></a>         | <strong><a href="./skills.md#spoken-replies">音声での返答</a></strong><br>ローカル音声または音声 API を使って Capri の返答を読み上げます。                                                           |
|      <a href="./skills.md#deep-thinking"><img src="./skill-art/thinking.svg" width="192" alt="じっくり考える"></a>       | <strong><a href="./skills.md#deep-thinking">じっくり考える</a></strong><br>難しい質問に対して Capri が考える時間を長くします。                                                                       |
|     <a href="./skills.md#conversation-memory"><img src="./skill-art/dialogue.svg" width="192" alt="会話メモリ"></a>      | <strong><a href="./skills.md#conversation-memory">会話メモリ</a></strong><br>共有履歴と長期記憶により、会話のつながりが維持されます。 Capri に重要なことを思い出して、後で戻ってくるように頼みます。 |
|       <a href="./skills.md#attachments"><img src="./skill-art/attachments.svg" width="192" alt="添付ファイル"></a>       | <strong><a href="./skills.md#attachments">添付ファイル</a></strong><br>メッセージにファイルを添付し、会話履歴からプレビューを開けます。                                                              |
|          <a href="./skills.md#voice-calls"><img src="./skill-art/calls.svg" width="192" alt="ボイスコール"></a>          | <strong><a href="./skills.md#voice-calls">ボイスコール</a></strong><br>Windows では、音声通話により、Capri の音声とマイクを仮想オーディオ ケーブル経由で通話アプリにルーティングできます。           |
| <a href="./skills.md#private-memory"><img src="./skill-art/private-memory.svg" width="192" alt="プライベートメモリ"></a> | <strong><a href="./skills.md#private-memory">プライベートメモリ</a></strong><br>機密メモをパスワードで保護された保管庫に保存します。                                                                 |

</details>

<details>
<summary><strong>デスクトップ · 5</strong></summary>

|                                                             プレビュー                                                             | スキル                                                                                                                                                                                                                                           |
| :--------------------------------------------------------------------------------------------------------------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
|  <a href="./skills.md#application-access"><img src="./skill-art/applications.svg" width="192" alt="アプリケーションアクセス"></a>  | <strong><a href="./skills.md#application-access">アプリケーションアクセス</a></strong><br>名前で指定して許可したアプリを起動して操作します。                                                                                                     |
| <a href="./skills.md#avatar-interaction"><img src="./skill-art/avatar-interaction.svg" width="192" alt="アバターとのやり取り"></a> | <strong><a href="./skills.md#avatar-interaction">アバターとのやり取り</a></strong><br>Capri がタップに反応したり、移動のリクエストに応じたりします。                                                                                             |
|             <a href="./skills.md#initiative"><img src="./skill-art/initiative.svg" width="192" alt="自発的な会話"></a>             | <strong><a href="./skills.md#initiative">自発的な会話</a></strong><br>オプションの積極的なコメントにより、彼女はより存在感を感じることができます。頻度、静かな時間、アプリの例外を設定します。                                                   |
|        <a href="./skills.md#computer-control"><img src="./skill-art/control.svg" width="192" alt="コンピューター操作"></a>         | <strong><a href="./skills.md#computer-control">コンピューター操作</a></strong><br>Windows で、Capri にアプリを開いたり、ページを検索したり、インターフェイスでアクションを実行するように依頼します。コンピュータ制御にはあなたの許可が必要です。 |
|    <a href="./skills.md#discord-presence"><img src="./skill-art/discord-presence.svg" width="192" alt="Discord プレゼンス"></a>    | <strong><a href="./skills.md#discord-presence">Discord プレゼンス</a></strong><br>Discord のアクティビティに Capri を表示します。                                                                                                                |

</details>

<details>
<summary><strong>ツール · 11</strong></summary>

|                                                         プレビュー                                                         | スキル                                                                                                                                                                                                                     |
| :------------------------------------------------------------------------------------------------------------------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|          <a href="./skills.md#web-search"><img src="./skill-art/web-search.svg" width="192" alt="ウェブ検索"></a>          | <strong><a href="./skills.md#web-search">ウェブ検索</a></strong><br>ウェブで最新の情報を探し、出典を表示します。                                                                                                           |
| <a href="./skills.md#timers-and-reminders"><img src="./skill-art/timers.svg" width="192" alt="タイマーとリマインダー"></a> | <strong><a href="./skills.md#timers-and-reminders">タイマーとリマインダー</a></strong><br>タイマー、ストップウォッチ、ワンタイム リマインダーは、言語モデルの負荷とは関係なく、ローカル タイム サービスを使用します。      |
|             <a href="./skills.md#calculator"><img src="./skill-art/calculator.svg" width="192" alt="電卓"></a>             | <strong><a href="./skills.md#calculator">電卓</a></strong><br>電卓で四則演算や科学計算を確認します。                                                                                                                       |
|                 <a href="./skills.md#chess"><img src="./skill-art/chess.svg" width="192" alt="チェス"></a>                 | <strong><a href="./skills.md#chess">チェス</a></strong><br>Stockfish でチェスの局面を分析します。                                                                                                                          |
|              <a href="./skills.md#spotify"><img src="./skill-art/spotify.svg" width="192" alt="Spotify"></a>               | <strong><a href="./skills.md#spotify">Spotify</a></strong><br>Capri に、Spotify で曲を再生するか、音量を下げるか、トラックをスキップするか、キューに追加するかを依頼してください。テキストと音声は同じツールを使用します。 |
|     <a href="./skills.md#youtube-music"><img src="./skill-art/youtube-music.svg" width="192" alt="YouTube Music"></a>      | <strong><a href="./skills.md#youtube-music">YouTube Music</a></strong><br>YouTube Music の曲を探し、再生を操作し、音量を調節します。                                                                                       |
|       <a href="./skills.md#coding-mode"><img src="./skill-art/coding.svg" width="192" alt="コーディングモード"></a>        | <strong><a href="./skills.md#coding-mode">コーディングモード</a></strong><br>エディターとの接続を使って、選択したコードプロジェクトで作業します。                                                                          |
|         <a href="./skills.md#file-access"><img src="./skill-art/files.svg" width="192" alt="ファイルアクセス"></a>         | <strong><a href="./skills.md#file-access">ファイルアクセス</a></strong><br>共有したフォルダー内に限り、ファイルを読み取ったり編集したりします。                                                                            |
|        <a href="./skills.md#local-brain"><img src="./skill-art/brain.svg" width="192" alt="ローカル知識ベース"></a>        | <strong><a href="./skills.md#local-brain">ローカル知識ベース</a></strong><br>Brain フォルダーにある文書から関連する箇所を取り出します。                                                                                    |
|       <a href="./skills.md#task-training"><img src="./skill-art/tools.svg" width="192" alt="タスクトレーニング"></a>       | <strong><a href="./skills.md#task-training">タスクトレーニング</a></strong><br>Capri に教えた作業手順を記録し、再実行します。                                                                                              |
|        <a href="./skills.md#user-tools"><img src="./skill-art/user-tools.svg" width="192" alt="ユーザーツール"></a>        | <strong><a href="./skills.md#user-tools">ユーザーツール</a></strong><br>ユーザーがインストールしたツールを設定し、宣言された権限で実行します。                                                                             |

</details>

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

<a href="./reference.md#inside-capricore"><picture><source media="(max-width: 640px)" srcset="./motion/runtime-small.svg"><img src="./motion/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></picture></a>

[構成](./reference.md#inside-capricore) · [ソースからビルド](./reference.md#start-from-source)

<details>
<summary><strong>ソースコード</strong></summary>

- **デスクトップアプリ** · [`main.mjs`](../../apps/desktop/main.mjs)
- **メッセージ** · [`chat-service.mjs`](../../apps/desktop/chat-service.mjs)
- **スキルと設定** · [`settings-catalog.mjs`](../../packages/skills/src/settings-catalog.mjs)
- **ローカルモデル** · [`llama-bridge.mjs`](../../packages/runtime/src/providers/llama-bridge.mjs)
- **外部 API** · [`inference-api.mjs`](../../apps/desktop/inference-api.mjs)
- **表情** · [`avatar-layered-blink.mjs`](../../apps/desktop/renderer/avatar-layered-blink.mjs)

</details>

## コミュニティ

[Discord](https://discord.gg/capricore) でデスクトップやクリップを共有しましょう。[Hall of Fame](../hall-of-fame.md) では協力者を紹介しています。

[不具合報告](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [脆弱性を非公開で報告](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [開発に参加](../CONTRIBUTING.md)

[公式サイト](https://capri-core.com/) · [更新履歴](https://github.com/CapriChooms/CapriCore/releases)

<details>
<summary><strong>GitHub スターの推移</strong></summary>

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub スターの推移">
  </picture>
</a>

</details>

---

コードのライセンスは [GPL-3.0-only](../../LICENSE) です。画像、音声、モデル、他社のパッケージには個別の条件があります。 [ライセンス](../licensing.md) · [表記](../../THIRD_PARTY_NOTICES.md)

CapriCore は非公式のファンプロジェクトです。 Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [画像のクレジット](../character-assets.md)

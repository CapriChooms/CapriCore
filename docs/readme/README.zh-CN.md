<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · **简体中文** · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>住在你桌面上的开源 AI 伙伴</strong><br>
用文字或语音和 Capri 或 Johnny 聊天。可以在电脑上运行模型，也可以连接常用的 AI 服务。</p>

<div align="center">

**[Desktop 1.5.0](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0)** · [Android 1.0.0](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="./windows.svg" alt="下载 · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-linux-x86_64.tar.gz"><img src="./linux.svg" alt="下载 · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-arm64.zip"><img src="./macos.svg" alt="下载 · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-x64.zip"><img src="./macos-intel.svg" alt="下载 · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="./android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>Linux 和 macOS 版本仍处于实验阶段。 &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0">公开版本 1.5.0</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#快速上手">安装</a> &nbsp;·&nbsp; <a href="#界面演示">演示</a> &nbsp;·&nbsp; <a href="#试试这些技能">技能</a> &nbsp;·&nbsp; <a href="#隐私与权限">隐私</a> &nbsp;·&nbsp; <a href="#开发指南">开发指南</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="CapriCore 1.5.0 对话示例。B 录音室的试音时间是下午 6 点半。">
</picture>

<p align="center"><sub>CapriCore 1.5.0 对话示例。B 录音室的试音时间是下午 6 点半。</sub></p>

## 快速上手

1. **安装 CapriCore。** 在上方选择操作系统，安装时选择角色和语言。 [Windows 安装](../installation-wizard.md) · [Linux 指南](../LINUX-PREVIEW.md) · [Mac 指南](../macos.md)
2. **选择模型。** 如果有 16 GB 内存，可以先关闭语音，试试小型本地模型（2B）。选择 **Online API** 可跳过大模型下载。 [比较方案](./reference.md#hardware-profiles)
3. **开始聊天。** 输入“你会推荐哪些合成器浪潮音乐？”并按 **Enter**。麦克风和语音回复可分别开启。

<p align="center"><a href="https://capri-core.com/#install/configurator">选择模型</a> · <a href="../README.md">使用指南</a> · <a href="https://discord.gg/capricore">Discord</a></p>

<details>
<summary><strong>各平台功能对比</strong></summary>

| 平台                                                      | 语音                                               | 屏幕共享               | 视频片段              |
| --------------------------------------------------------- | -------------------------------------------------- | ---------------------- | --------------------- |
| [Windows 10 22H2 及以上 · x64](../installation-wizard.md) | [Classic · Realtime](./skills.md#computer-control) | 选择屏幕或窗口         | 自动安装 FFmpeg       |
| [Linux · x86-64](../LINUX-PREVIEW.md)                     | X11 基本窗口指令（预览）                           | Wayland 使用系统选择器 | 实验功能，仅限 X11    |
| [macOS 13.5 及以上](../macos.md)                          | 基本窗口指令（预览）                               | 在系统设置中允许录屏   | 实验功能，需要 FFmpeg |
| [Android 10 及以上](./skills.md#mobile-connection)        | 手机听写和朗读                                     | 请求截图，需电脑端确认 | 暂不支持              |

使用 Apple 芯片的 Mac 请选择 arm64，使用 Intel 处理器的 Mac 请选择 x64。 [录制指南](../clipping.md) · [系统要求](./reference.md#system-requirements)

</details>

<details>
<summary><strong>将安卓手机连接到 CapriCore</strong></summary>

**已安装 Android 测试版？** 公开版与测试版可同时安装。原有数据会保留在测试版中。请在新版应用中重新配对手机。

请使用电脑上显示的配对码连接手机。下方二维码可打开安卓使用指南。

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.0/docs/readme/skills.md#mobile-connection"><img src="./android-qr.svg" width="132" alt="Android · QR"></a></p>

在电脑端打开 **设置 → 技能 → 手机连接**，检查权限并生成配对码。在手机上打开 **设备 → 扫描二维码**。确认前请核对六位数字。允许共享会话后即可继续聊天。两台设备都需要联网。 [配对指南](./skills.md#mobile-connection)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/pairing-small.webp">
  <img src="./showcase/pairing.webp" width="100%" alt="电脑端的会话权限和安卓端的扫码按钮。">
</picture>

</details>

## 界面演示

### 从电脑上的笔记到手机上的提醒

在 [Local Brain](./skills.md#local-brain) 中搜索 **soundcheck**，对照笔记确认时间。切换到**手机模式**，让 Capri 在下午 6 点半提醒你。无需与电脑配对。 [Session notes.md](./showcase/Session%20notes.md)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Local Brain 的搜索结果及 Android 手机上保存的提醒。">
</picture>

### Capri & Johnny Silverhand

把 Capri 拖到窗口边缘，或播放音乐看她跳舞。Johnny 会跟着节拍弹吉他。每个角色都有独立的聊天记录和记忆。

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><img src="./trailer-afterglow.jpg" width="32%" alt="Afterglow · 1.5.0"></a> <a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="32%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

[演示集](./gallery.md) · [静态图片](./stills.md) · [3D 角色工作室](./reference.md#3d-character-studio)

<details>
<summary><strong>认识两位伙伴</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## 试试这些技能

在 **设置 → 技能** 中启用功能，然后点击 **应用更改**。

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">语音输入</a></strong> &nbsp; 叫出 Capri 的名字，请她设置五分钟的计时器。

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">屏幕观察</a></strong> &nbsp; 只共享需要帮助的窗口，询问错误提示的含义。

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">本地知识库</a></strong> &nbsp; 添加手册后提问，打开相关段落核对答案。

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">音乐聆听</a></strong> &nbsp; 播放一首歌，看看角色如何跟着节拍动起来。

<img src="./icons/clipping.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#clipping">视频片段</a></strong> &nbsp; 游戏开始前点击麦克风旁的圆圈。选择“保存片段”即可保留刚才的画面。

<img src="./icons/telegram.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#telegram">Telegram</a></strong> &nbsp; 连接自己的机器人。访客可单独聊天，无法看到你的会话。

[全部 28 项技能](./catalog.md) · [图文指南](./skills.md) · [桌面操作](../companion-controls.md)

## 隐私与权限

本地模型在电脑上处理消息。外部服务可能收到消息、相关记忆、操作结果及共享的图片。普通聊天记录保存在本机，未完全加密。按 **Esc** 可停止电脑控制。录屏需单独停止。 [安全指南](../SECURITY.md)

开启语音控制日志后，指令和模型决策会暂存在内存中，直到退出程序或关闭日志。若勾选附加最近的诊断日志，报告将包含这些内容。[隐私说明](../privacy.md)

<details>
<summary><strong>常见问题</strong></summary>

[官网常见问题](https://capri-core.com/#faq)

**需要账号或网络吗？**<br>
设置完成后可离线进行本地文字聊天。下载、网页搜索和手机连接需要网络。云服务可能需要注册并收费。 [API 指南](../external-api.md)

**为什么只有文字没有声音？**<br>
开启语音回复，为会话语言选择声音，并检查音频输出设备。语音输入负责麦克风。 [语音设置](./skills.md#spoken-replies)

**如何在更新时保留设置？**<br>
打开 **设置 → 更新**。在 Windows 上也可重新运行安装程序并选择原文件夹，保留数据和兼容模型。 [更新与恢复](../updates.md)

</details>

## 开发指南

Electron 应用将消息发送到每个角色各自的 OpenClaw 会话。架构图展示了请求如何到达本地 llama.cpp 服务器或外部 API 适配器。

<a href="./reference.md#inside-capricore"><img src="./showcase/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></a>

[架构](./reference.md#inside-capricore) · [从源码构建](./reference.md#start-from-source) · 源代码 → [`main.mjs`](../../apps/desktop/main.mjs) · [`settings-catalog.mjs`](../../packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](../../packages/runtime/src/providers/llama-bridge.mjs)

## 社区

在 [Discord](https://discord.gg/capricore) 分享桌面布局或视频片段。到 [Hall of Fame](../hall-of-fame.md) 认识项目贡献者。

[报告错误](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [私下报告漏洞](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [参与贡献](../CONTRIBUTING.md)

[官网](https://capri-core.com/) · [版本历史](https://github.com/CapriChooms/CapriCore/releases)

### GitHub 星标趋势

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub 星标趋势">
  </picture>
</a>

---

代码采用 [GPL-3.0-only](../../LICENSE) 许可证。美术、语音、模型和第三方包另有使用条款。 [许可证](../licensing.md) · [声明](../../THIRD_PARTY_NOTICES.md)

CapriCore 是非官方粉丝项目。 Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [美术署名](../character-assets.md)

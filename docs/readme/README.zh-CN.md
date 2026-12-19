<div align="center">

[English](../../README.md) · [Русский](./README.ru.md) · [Português](./README.pt-BR.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · **简体中文** · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>住在你桌面上的开源 AI 伙伴</strong><br>
用文字或语音和 Capri 或 Johnny 聊天。可以在电脑上运行模型，也可以连接常用的 AI 服务。</p>

<p align="center"><strong><a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.4.3">公开版本 1.4.3</a></strong> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/SHA256SUMS.txt">SHA-256</a> &nbsp;·&nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-source.zip">源代码 (ZIP)</a></p>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/CapriSetup-1.4.3.exe"><img src="./windows.svg" alt="下载 · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-linux-x86_64.tar.gz"><img src="./linux.svg" alt="下载 · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.4.3/Capri-1.4.3-macOS-arm64.zip"><img src="./macos.svg" alt="下载 · macOS · Apple Silicon"></a></p>

<p align="center"><sub>Linux 和 macOS 版本为实验版。无需 GitHub 账号即可下载。</sub></p>

<p align="center"><a href="#快速上手">安装</a> &nbsp;·&nbsp; <a href="#界面演示">演示</a> &nbsp;·&nbsp; <a href="#试试这些技能">技能</a> &nbsp;·&nbsp; <a href="#隐私与权限">隐私</a> &nbsp;·&nbsp; <a href="#开发指南">开发指南</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="CapriCore 1.4.3 对话示例">
</picture>

<p align="center"><sub>CapriCore 1.4.3 对话示例</sub></p>

## 快速上手

1. 在 Windows 安装程序中选择语言和角色。Linux 和 macOS 用户请按照对应指南操作。 [Windows](./guide.md#windows) · [Linux](./guide.md#linux) · [macOS](./guide.md#macos)
2. **选择模型。** 如果有 16 GB 内存，可以先关闭语音，试试小型本地模型（2B 或 4B）。选择 **使用 API** 可跳过大模型下载。 [比较方案](./guide.md#hardware-profiles)
3. **开始聊天。** 输入“你会推荐哪些合成器浪潮音乐？”并按 **Enter**。麦克风和语音回复可分别开启。

<p align="center"><a href="./guide.md">安装与系统要求</a> · <a href="https://capri-core.com/#install/configurator">选择模型</a> · <a href="https://discord.gg/capricore">Discord</a></p>

## 界面演示

### 搜索自己的笔记

将 [Session notes.md](./showcase/Session%20notes.md) 保存到 **Local Brain** 文件夹，刷新索引并搜索 **soundcheck**。对照笔记核实回答中的时间和地点。

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Local Brain 显示原始笔记的片段。">
</picture>

### Capri & Johnny Silverhand

把 Capri 拖到窗口边缘，或播放音乐看她跳舞。Johnny 会跟着节拍弹吉他。每个角色都有独立的聊天记录和记忆。

[Capri · 2D & Johnny · 3D](./guide.md#characters)

<p align="center"><a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="48%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="48%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

<details>
<summary><strong>认识两位伙伴</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## 试试这些技能

**设置 → 技能** &nbsp;·&nbsp; [全部 25 项技能](./skills.md)

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">语音输入</a></strong> &nbsp; 叫出 Capri 的名字，请她设置五分钟的计时器。

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">屏幕观察</a></strong> &nbsp; 只共享需要帮助的窗口，询问错误提示的含义。

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">本地知识库</a></strong> &nbsp; 添加手册后提问，打开相关段落核对答案。

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">音乐聆听</a></strong> &nbsp; 播放一首歌，看看角色如何跟着节拍动起来。

## 隐私与权限

本地模型在电脑上处理消息。外部服务可能收到消息、相关记忆、操作结果及共享的图片。普通聊天记录保存在本机，未完全加密。 按 **Esc** 可停止电脑控制。请勿在公开反馈中提交录音、私人对话或 API 密钥。 [安全指南](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/SECURITY.md)

<details>
<summary><strong>常见问题</strong></summary>

[官网常见问题](https://capri-core.com/#faq)

**为什么只有文字没有声音？**<br>
开启语音回复，为会话语言选择声音，并检查音频输出设备。语音输入负责麦克风。 [语音设置](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/voice-installation.md)

**如何在更新时保留设置？**<br>
打开 **设置 → 更新**。在 Windows 上也可重新运行安装程序并选择原文件夹，保留数据和兼容模型。 [更新与恢复](./guide.md#updates)

</details>

## 开发指南

Electron 应用将消息发送到每个角色各自的 OpenClaw 会话。架构图展示了请求如何到达本地 llama.cpp 服务器或外部 API 适配器。

<a href="https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md"><img src="./showcase/runtime.svg" width="100%" alt="OpenClaw · Electron → OpenClaw → llama.cpp / API"></a>

构建公开版本时请使用 v1.4.3 的源代码，默认分支的代码与此版本不同。 **[源代码 · v1.4.3](https://github.com/CapriChooms/CapriCore/tree/v1.4.3)**

[架构](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/architecture.md) · [从源码构建](./guide.md#start-from-source) · [`main.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/apps/desktop/main.mjs) · [`settings-catalog.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/packages/runtime/src/providers/llama-bridge.mjs)

## 社区

在 [Discord](https://discord.gg/capricore) 分享桌面布局或视频片段。到 [Hall of Fame](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/hall-of-fame.md) 认识项目贡献者。

[报告错误](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [私下报告漏洞](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [官网](https://capri-core.com/) · [版本历史](https://github.com/CapriChooms/CapriCore/releases)

<details>
<summary>GitHub 星标趋势</summary>

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="GitHub 星标趋势">
  </picture>
</a>

</details>

---

代码采用 [GPL-3.0-only](../../LICENSE) 许可证。美术、语音、模型和第三方包另有使用条款。 [许可证](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/docs/licensing.md) · [声明](https://github.com/CapriChooms/CapriCore/blob/v1.4.3/THIRD_PARTY_NOTICES.md)

CapriCore 是非官方粉丝项目。 Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED.

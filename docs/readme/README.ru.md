<div align="center">

[English](../../README.md) · **Русский** · [Português](./README.pt-BR.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [简体中文](./README.zh-CN.md) · [हिन्दी](./README.hi.md) · [العربية](./README.ar.md) · [日本語](./README.ja.md)

</div>

<h1 align="center"><img src="./showcase/cover.webp" width="100%" alt="CapriCore"></h1>

<p align="center"><strong>ИИ-компаньон с открытым исходным кодом для рабочего стола.</strong><br>Общайтесь с Капри или Джонни, ищите записи и сохраняйте последние минуты игры.<br>Запустите модель на компьютере или подключите внешний API.</p>

<div align="center">

**[Desktop 1.5.0](https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0)** · [Android 1.0.0](https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk)

</div>

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriSetup.exe"><img src="./windows.svg" alt="Скачать · Windows x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-linux-x86_64.tar.gz"><img src="./linux.svg" alt="Скачать · Linux x86-64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-arm64.zip"><img src="./macos.svg" alt="Скачать · macOS · Apple Silicon"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-macOS-x64.zip"><img src="./macos-intel.svg" alt="Скачать · macOS Intel · x64"></a>
  <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/CapriCore-Mobile-Android.apk"><img src="./android.svg" alt="Android 10+"></a></p>

<p align="center"><sub>Версии для Linux и macOS экспериментальные. &nbsp; <a href="https://github.com/CapriChooms/CapriCore/releases/tag/v1.5.0">Публичная версия 1.5.0</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/latest/download/SHA256SUMS.txt">SHA-256</a> · <a href="https://github.com/CapriChooms/CapriCore/releases/download/v1.5.0/Capri-1.5.0-source.zip">ZIP</a></sub></p>

<p align="center"><a href="#как-начать">Установка</a> &nbsp;·&nbsp; <a href="#как-выглядит-capricore">Примеры</a> &nbsp;·&nbsp; <a href="#что-можно-попробовать">Навыки</a> &nbsp;·&nbsp; <a href="#данные-и-разрешения">Приватность</a> &nbsp;·&nbsp; <a href="#разработчикам">Разработчикам</a></p>

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/chat-small.webp">
  <img src="./showcase/chat.webp" width="100%" alt="Пример диалога в CapriCore 1.5.0. Саундчек в студии B начнётся в 18:30.">
</picture>

<p align="center"><sub>Пример диалога в CapriCore 1.5.0. Саундчек в студии B начнётся в 18:30.</sub></p>

## Как начать

1. **Установите CapriCore.** Скачайте версию для своей системы, затем выберите персонажа и язык. [Установка на Windows](../installation-wizard.md) · [Linux](../LINUX-PREVIEW.md) · [macOS](../macos.md)
2. **Выберите, где будет работать модель.** Если у вас 16 ГБ оперативной памяти, попробуйте модель 2B с отключённой озвучкой. С режимом **Онлайн API** большую модель скачивать не придётся. [Сравнить варианты](./reference.md#hardware-profiles)
3. **Начните разговор.** Спросите «Какие треки стоит добавить в плейлист с синтвейвом?» и нажмите **Enter**. Микрофон и озвучку ответов можно включать отдельно.

<p align="center"><a href="https://capri-core.com/#install/configurator">Подобрать модель</a> · <a href="../README.md">Руководства</a> · <a href="https://discord.gg/capricore">Discord</a></p>

<details>
<summary><strong>Сравнить возможности на разных платформах</strong></summary>

| Платформа                                                  | Голос                                              | Просмотр экрана                              | Клипы                                |
| ---------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------- | ------------------------------------ |
| [Windows 10 22H2 и новее · x64](../installation-wizard.md) | [Classic · Realtime](./skills.md#computer-control) | Выбор экрана или окна                        | FFmpeg устанавливается автоматически |
| [Linux · x86-64](../LINUX-PREVIEW.md)                      | Базовые команды для окон в X11 (тест)              | В Wayland экран выбирают в системном окне    | Экспериментально, только X11         |
| [macOS 13.5 и новее](../macos.md)                          | Базовые команды для окон (тест)                    | Разрешите запись экрана в настройках системы | Экспериментально, нужен FFmpeg       |
| [Android 10 и новее](./skills.md#mobile-connection)        | Диктовка и озвучка на телефоне                     | Запрос снимка с подтверждением на ПК         | Недоступны                           |

Для Mac с Apple Silicon выберите arm64, для Mac с Intel — x64. [Настройка записи](../clipping.md) · [Системные требования](./reference.md#system-requirements)

</details>

<details>
<summary><strong>Как подключить телефон на Android</strong></summary>

**Уже установлена тестовая версия Android?** Публичная версия установится рядом с ней. Данные останутся в прежнем приложении. Подключите телефон заново в новой версии.

Для подключения телефона используйте код с компьютера. QR-код ниже ведёт к инструкции для Android.

<p align="center"><a href="https://github.com/CapriChooms/CapriCore/blob/v1.5.0/docs/readme/skills.md#mobile-connection"><img src="./android-qr.svg" width="132" alt="Android · QR"></a></p>

На компьютере откройте **Настройки → Навыки → Подключение телефона**, включите навык и примените изменения. Выберите разрешения и покажите новый QR-код. На телефоне откройте **Устройства → Сканировать QR** и отсканируйте код в течение двух минут. Подтвердите подключение на компьютере, только если все шесть цифр совпадают. Обоим устройствам нужен интернет. [Инструкция](./skills.md#mobile-connection)

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/pairing-small.webp">
  <img src="./showcase/pairing.webp" width="100%" alt="Разрешения сеанса на компьютере и кнопка сканирования QR-кода на Android.">
</picture>

</details>

## Как выглядит CapriCore

### От заметки на ПК до напоминания на телефоне

Сохраните [Session notes.md](./showcase/Session%20notes.md) в папку [Local Brain](./skills.md#local-brain) и обновите индекс. Найдите **soundcheck**, чтобы сверить время. В режиме **«На телефоне»** попросите Капри напомнить о саундчеке в 18:30. Подключать телефон к ПК для этого не нужно.

<picture>
  <source media="(max-width: 640px)" srcset="./showcase/session-small.webp">
  <img src="./showcase/session.webp" width="100%" alt="Результат поиска в Local Brain и напоминание на Android.">
</picture>

### Capri & Johnny Silverhand

Перетащите Капри на край окна или включите музыку, чтобы увидеть, как она танцует. Джонни играет на гитаре в такт музыке. У каждого персонажа своя история разговоров и память.

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150"><img src="./trailer-afterglow.jpg" width="32%" alt="Afterglow · 1.5.0"></a> <a href="https://capri-core.com/#media/watch-trailer"><img src="./showcase/trailer-capri.webp" width="32%" alt="Capri · 1.0"></a> <a href="https://capri-core.com/#media/watch-trailer-140"><img src="./showcase/trailer-johnny.webp" width="32%" alt="Johnny Silverhand · 1.4"></a></p>

<p align="center"><a href="https://capri-core.com/#media/watch-trailer-150">Afterglow · 1.5.0</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer">Capri · 1.0 · 0:47</a> &nbsp; · &nbsp; <a href="https://capri-core.com/#media/watch-trailer-140">Johnny Silverhand · 1.4 · 0:32</a></p>

[Галерея](./gallery.md) · [Кадры без анимации](./stills.md) · [Студия 3D-персонажей](./reference.md#3d-character-studio)

<details>
<summary><strong>Познакомиться с персонажами и посмотреть примеры</strong></summary>

<p align="center"><picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/capri-poses-still.webp"><img src="./capri-poses.webp" width="100%" alt="Capri · 2D"></picture><br>
<picture><source media="(prefers-reduced-motion: reduce)" srcset="./stills/johnny-poses-still.webp"><img src="./johnny-poses.webp" width="100%" alt="Johnny Silverhand · 3D"></picture></p>

</details>

## Что можно попробовать

В разделе **Настройки → Навыки** включите нужную функцию и нажмите **Применить изменения**. Вот несколько идей для начала.

<img src="./icons/microphone.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#voice-input">Голосовой ввод</a></strong> &nbsp; Позовите Капри по имени и попросите поставить таймер на пять минут.

<img src="./icons/screen.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#screen-observation">Просмотр экрана</a></strong> &nbsp; Покажите только нужное окно и спросите, что означает сообщение об ошибке.

<img src="./icons/knowledge.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#local-brain">Локальная база знаний</a></strong> &nbsp; Добавьте инструкцию и задайте вопрос. Сверьте ответ с найденным отрывком.

<img src="./icons/music.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#music-listening">Прослушивание музыки</a></strong> &nbsp; Включите песню и посмотрите, как персонаж двигается в такт.

<img src="./icons/clipping.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#clipping">Клипы</a></strong> &nbsp; Включите буфер до начала игры. Чтобы сохранить клип в MP4, скажите «Капри, сохрани клип» или нажмите <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>F10</kbd> в Windows.

<img src="./icons/telegram.svg" width="20" align="middle" alt=""> <strong><a href="./skills.md#telegram">Telegram</a></strong> &nbsp; Подключите своего бота. Гости смогут общаться с персонажем отдельно от вас.

[Все 28 навыков](./catalog.md) · [Инструкции с иллюстрациями](./skills.md) · [Управление на ПК](../companion-controls.md)

## Данные и разрешения

- **Локальный чат.** Модель обрабатывает сообщения на компьютере. Обычная история чата хранится на диске без полного шифрования.
- **Внешние сервисы.** Провайдер API может получить сообщения, связанные воспоминания, результаты действий и снимки, которыми вы поделились. Сетевые навыки могут обращаться к другим сервисам и с локальной моделью.
- **Остановка.** Нажмите <kbd>Esc</kbd>, чтобы остановить управление компьютером. Запись экрана останавливается отдельно. [Управление записью](../clipping.md) · [Безопасность](../SECURITY.md)

Если включена диагностика голосового управления, команды и решения модели хранятся в памяти до выхода или отключения журнала. При выборе «Включить недавние диагностические логи» они попадут в отчёт. [Конфиденциальность](../privacy.md)

<details>
<summary><strong>Частые вопросы</strong></summary>

[Все вопросы и ответы на сайте CapriCore](https://capri-core.com/#faq)

**Нужны ли аккаунт и интернет?**<br>
После установки с локальной моделью можно переписываться без интернета. Сеть нужна для загрузок, поиска в интернете и подключения телефона. Облачный сервис может потребовать регистрацию и оплату. [Подключение API](../external-api.md)

**Почему ответы видно, но не слышно?**<br>
Включите **Озвучку ответов**, выберите голос для языка общения и проверьте устройство вывода. За микрофон отвечает **Голосовой ввод**. [Настройка голоса](./skills.md#spoken-replies)

**Как обновиться и сохранить настройки?**<br>
Откройте **Настройки → Обновления**. В Windows также можно запустить установщик и выбрать прежнюю папку. Данные и совместимые модели сохранятся. [Обновление и восстановление](../updates.md)

</details>

## Разработчикам

Приложение на Electron передаёт сообщения в отдельную сессию OpenClaw для каждого персонажа. В схеме показан путь запроса к локальному серверу llama.cpp или к адаптеру внешнего API.

<a href="./reference.md#inside-capricore"><img src="./showcase/runtime.svg" width="100%" alt="Electron → OpenClaw → llama.cpp / API"></a>

[Архитектура](./reference.md#inside-capricore) · [Сборка из исходников](./reference.md#start-from-source) · Исходный код → [`main.mjs`](../../apps/desktop/main.mjs) · [`settings-catalog.mjs`](../../packages/skills/src/settings-catalog.mjs) · [`llama-bridge.mjs`](../../packages/runtime/src/providers/llama-bridge.mjs)

## Сообщество

Покажите свой рабочий стол или поделитесь клипом в [Discord](https://discord.gg/capricore). В [Hall of Fame](../hall-of-fame.md) собраны имена тех, кто помогает проекту.

[Сообщить об ошибке](https://github.com/CapriChooms/CapriCore/issues/new?template=bug_report.yml) · [Конфиденциально сообщить об уязвимости](https://github.com/CapriChooms/CapriCore/security/advisories/new) · [Помочь проекту](../CONTRIBUTING.md)

[Сайт](https://capri-core.com/) · [Публичные релизы](https://github.com/CapriChooms/CapriCore/releases)

### Звёзды на GitHub

<a href="https://www.star-history.com/?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=caprichooms%2Fcapricore&amp;type=date&amp;legend=top-left" width="100%" alt="Звёзды на GitHub">
  </picture>
</a>

---

Код распространяется под лицензией [GPL-3.0-only](../../LICENSE). Для графики, голосов, моделей и сторонних пакетов действуют отдельные условия. [Лицензии](../licensing.md) · [Уведомления](../../THIRD_PARTY_NOTICES.md)

CapriCore — неофициальный фанатский проект. Johnny Silverhand & Cyberpunk 2077 © CD PROJEKT RED. [Авторы графики](../character-assets.md)

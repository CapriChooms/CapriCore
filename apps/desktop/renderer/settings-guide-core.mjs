// SPDX-License-Identifier: GPL-3.0-only
const localizedStep = (target, title, description, russianTitle, russianDescription, options) => [
  target,
  [title, description],
  [russianTitle, russianDescription],
  { interfaceCopy: true, ...options },
];

export function captureSoundStep(panel, kind) {
  const id = '#' + panel + '-' + kind + '-cue';
  const options = { help: id + '-volume', spotlight: id + '-card' };
  return kind === 'video'
    ? localizedStep(
        id,
        'Clip saved sound',
        'Adjust or mute the sound that plays when a clip is saved. This does not change the recorded audio.',
        'Звук сохранения клипа',
        'Настрой громкость звука при сохранении клипа или отключи его. На звук в записи это не повлияет.',
        options,
      )
    : localizedStep(
        id,
        'Screenshot saved sound',
        'Adjust or mute the sound that plays when a screenshot is saved.',
        'Звук сохранения скриншота',
        'Настрой громкость звука при сохранении скриншота или отключи его.',
        options,
      );
}

export const coreGuides = {
  characters: [
    localizedStep(
      '#characters-title',
      'Choose a character',
      'Browse with the arrows or swipe. Select Use character if it is already installed. Install and enable downloads the character and switches to it. You can install its speaking voice separately.',
      'Выбери персонажа',
      'Листай стрелками или жестом. Если персонаж уже установлен, нажми «Выбрать персонажа». Кнопка «Установить и включить» скачает персонажа и переключит на него. Голос для озвучки можно установить отдельно.',
      { interfaceCopy: false, spotlight: '.character-stage' },
    ),
    localizedStep(
      '.character-package-header h3',
      'Manage character files and voices',
      'Repair character restores missing files. Remove frees space and keeps conversations and settings. Install or remove individual voices in the voice list.',
      'Управляй файлами и голосами',
      'Восстановление скачивает недостающие файлы. Удаление освобождает место и сохраняет диалоги и настройки. Отдельные голоса можно установить или удалить в списке голосов.',
    ),
    localizedStep(
      '#characters-title',
      'Switch between separate conversations',
      'Each character has its own conversation, saved facts, personality and teleport settings. Return to a character to pick up that conversation again.',
      'Продолжи разговор с нужным персонажем',
      'У каждого персонажа свои диалоги, сохранённые факты, характер и настройки телепорта. Чтобы продолжить разговор, вернись к нужному персонажу.',
      { interfaceCopy: false },
    ),
    localizedStep(
      '[data-mesh-option="quality"]',
      'Adjust the 3D model',
      'Select Johnny to change how detailed and smooth he looks. Edge smoothing softens jagged edges. If the graphics card is struggling, lower the model detail or the number of frames per second.',
      'Настрой 3D-модель',
      'Выбери Джонни, чтобы изменить детализацию и плавность движений. Сглаживание смягчает ступеньки на контуре. Если видеокарта не справляется, снизь детализацию или частоту кадров.',
      {
        interfaceCopy: false,
        help: '[data-mesh-option="fps"], [data-mesh-option="edgeSmoothing"]',
      },
    ),
    localizedStep(
      '.character-lighting',
      'Scene lighting',
      'Drag a numbered light in Top view to move it around Johnny. Set its height, color and brightness below. Ambient light lights him from all sides. Turn it off to see the effect of your individual lights alone.',
      'Освещение сцены',
      'Перетащи источник с номером на схеме «Вид сверху», чтобы переместить его относительно Джонни. Высоту, цвет и яркость настрой ниже. Фоновый свет освещает модель со всех сторон. Выключи его, чтобы увидеть действие отдельных источников.',
      {
        interfaceCopy: false,
        help: '[data-mesh-option="ambientEnabled"], [data-mesh-option="lightCount"]',
      },
    ),
    localizedStep(
      '[data-named-presets="lighting"] [data-preset-action="name"]',
      'Save a scene lighting preset',
      'Name your current lighting and select Save preset. To remove it later, select it in Preset and click Delete preset.',
      'Сохрани пресет освещения',
      'Введи название текущей схемы освещения и нажми «Сохранить пресет». Чтобы удалить сохранённую схему, выбери её в списке пресетов и нажми «Удалить пресет».',
      { interfaceCopy: false, help: '[data-named-presets="lighting"] button[data-preset-action]' },
    ),
    localizedStep(
      '[data-mesh-option="guitarStyle"]',
      'Guitar playing style',
      'Choose Wrist-led or Broad strokes for manual guitar playing. In Avatar gallery → Animations, you can preview both styles standing or sitting on the floor.',
      'Стиль игры на гитаре',
      'Для игры по запросу выбери «Движение кистью» или «Размашистые взмахи». В разделе «Галерея аватара → Анимации» есть оба стиля стоя и сидя на полу.',
      { interfaceCopy: false },
    ),
    localizedStep(
      '[data-mesh-option="quality"]',
      'Rotate the 3D scene',
      'In the main character window, hold the right mouse button over the 3D model and drag to rotate it. Double-click with the right button to restore the starting view.',
      'Поверни 3D-сцену',
      'В главном окне зажми правую кнопку мыши над 3D-моделью и потяни. Двойное нажатие правой кнопки вернёт исходный вид.',
      { interfaceCopy: false },
    ),
  ],
  resources: [
    [
      '[data-memory="RAM"] .resource-card-heading h3',
      [
        'Read the RAM chart',
        'The inner ring shows total RAM in use. The outer ring separates the system and other apps, CapriCore, the local voice model and available memory when those measurements are available.',
      ],
      [
        'Как читать диаграмму оперативной памяти',
        'Внутреннее кольцо показывает, сколько оперативной памяти занято. На внешнем кольце по мере доступности данных отдельно показаны система и другие приложения, CapriCore, локальная голосовая модель и свободная память.',
      ],
      { interfaceCopy: true, spotlight: '[data-memory="RAM"] .resource-ring' },
    ],
    [
      '[data-memory="RAM"] .resource-totals',
      [
        'Check how much memory Capri uses',
        'When voice memory is shown separately, the CapriCore figure excludes it. Add both values for the combined usage. The ≥ sign marks a partial reading. A dash means no reading is available.',
      ],
      [
        'Сколько памяти использует Capri',
        'Если память голосовой модели показана отдельно, она не входит в расход CapriCore. Сложи оба значения, чтобы узнать общий расход. Знак ≥ означает «не меньше указанного». Прочерк означает, что измерить расход не удалось.',
      ],
      { interfaceCopy: true },
    ],
    [
      '[data-memory="VRAM"] .resource-card-heading h3',
      [
        'Read the VRAM chart',
        'Choose a graphics adapter to see its dedicated memory. On devices with unified memory, the RAM chart includes memory shared by the CPU and GPU.',
      ],
      [
        'Как читать диаграмму видеопамяти',
        'Выбери видеокарту, чтобы увидеть расход её собственной памяти. Если процессор и видеокарта используют общую память, смотри диаграмму оперативной памяти.',
      ],
      { interfaceCopy: true, spotlight: '[data-memory="VRAM"] .resource-ring' },
    ],
    [
      '[data-memory="VRAM"] .resource-details',
      [
        'See which processes use memory',
        'Hover over a segment or focus its legend entry to see the amount, share, and process IDs where available. Click a segment or press Enter on its legend entry to pin the details.',
      ],
      [
        'Какие процессы используют память',
        'Наведи указатель на сектор или выбери его в легенде с клавиатуры. В деталях появятся объём, доля и идентификаторы процессов, если эти данные доступны. Щёлкни по сектору или нажми Enter на пункте легенды, чтобы закрепить детали.',
      ],
      { interfaceCopy: true },
    ],
    localizedStep(
      '[data-memory="RAM"] .resource-details',
      'Reduce memory use',
      'Select a CapriCore process to see recommendations and shortcuts. The Resource monitoring button in a low-memory warning opens these charts.',
      'Снизь расход памяти',
      'Выбери процесс CapriCore, чтобы увидеть рекомендации и кнопки перехода к настройкам. Диаграммы также открываются кнопкой мониторинга в предупреждении о нехватке памяти.',
    ),
  ],
  'avatar-gallery': [
    localizedStep(
      '#avatar-gallery-title',
      'Preview the active character',
      'Use Animations, Expressions or Poses to see what the active character can do. For Johnny, try a seated guitar animation or preview how he lies on a window edge.',
      'Посмотри движения персонажа',
      'Открой «Анимации», «Выражения» или «Позы», чтобы посмотреть, что умеет выбранный персонаж. У Джонни можно посмотреть игру на гитаре сидя и позу лёжа на краю окна.',
      { interfaceCopy: false, spotlight: '.avatar-gallery-categories' },
    ),
    [
      '#avatar-gallery-reset',
      [
        'Control the avatar preview',
        'Drag the avatar to reposition it. Use the mouse wheel or zoom buttons to resize it. Reset position and zoom restores the initial view.',
      ],
      [
        'Настрой вид в предпросмотре',
        'Перетащи аватар, чтобы переместить его. Меняй масштаб колёсиком мыши или кнопками. Кнопка сброса вернёт исходный вид.',
      ],
      {
        spotlight: '.avatar-gallery-stage',
        help: '#avatar-gallery-zoom-in, #avatar-gallery-zoom-out',
      },
    ],
    [
      '#avatar-gallery-loop',
      [
        'Replay or loop a preview',
        'Select an expression or animation to play it. Use Play animation to replay it and Loop animation to keep it playing.',
      ],
      [
        'Повтори или зацикли анимацию',
        'Выбери выражение лица или анимацию для воспроизведения. Кнопка «Воспроизвести анимацию» запустит её снова, а «Зациклить анимацию» будет повторять её непрерывно.',
      ],
      { spotlight: '#avatar-gallery-loop:not([hidden]), [data-gallery-category="animations"]' },
    ],
    localizedStep(
      '#avatar-gallery-title',
      'Ask for a gesture',
      'Try asking the character to wave. With Johnny selected, you can also ask him to play guitar and preview his animations here.',
      'Попроси показать жест',
      'Попробуй попросить персонажа помахать. Джонни также можно попросить сыграть на гитаре, а его анимации доступны здесь.',
      { spotlight: '.avatar-gallery-categories' },
    ),
  ],
  general: [
    [
      '[data-window-action="hide"]',
      [
        'Hide the window to the system tray',
        'CapriCore keeps running when the window is hidden. To show it again, click the CapriCore icon in your system tray or menu bar.',
      ],
      [
        'Сверни окно в область уведомлений',
        'CapriCore продолжит работать со свёрнутым окном. Чтобы вернуть окно, нажми значок CapriCore в области уведомлений системы или строке меню.',
      ],
    ],
    localizedStep(
      '#general-login-startup',
      'Launch at login',
      'Turn on startup to open CapriCore automatically when you sign in. It is off by default. On macOS, allow the app in Login Items if prompted.',
      'Запускать CapriCore при входе',
      'Включи автозапуск, чтобы CapriCore открывался при входе в систему. По умолчанию он выключен. На macOS при необходимости разреши запуск в настройках объектов входа.',
    ),
    [
      '[data-window-action="reset-avatar"]',
      [
        'Reset the portrait',
        'Restore the character’s original position and size inside the portrait.',
      ],
      [
        'Сбрось положение аватара',
        'Персонаж вернётся в исходное положение и к стандартному масштабу внутри портрета.',
      ],
    ],
    [
      '[data-window-action="reset-position"]',
      [
        'Return the window to its corner',
        'Move the CapriCore window to the bottom-right corner of your main monitor.',
      ],
      [
        'Верни окно в угол экрана',
        'Окно CapriCore вернётся в правый нижний угол основного монитора.',
      ],
    ],
    [
      '#general-on-top',
      ['Keep the window on top', 'Enable this to keep CapriCore above other ordinary app windows.'],
      [
        'Закрепи окно поверх остальных',
        'Включи настройку, чтобы окно CapriCore оставалось поверх обычных окон приложений.',
      ],
    ],
    [
      '#general-portrait',
      [
        'Keep the portrait expanded',
        'Enable this to keep the portrait open. Turn it off to allow the compact view.',
      ],
      [
        'Оставь портрет развёрнутым',
        'Включи настройку, чтобы портрет всегда оставался открытым. Выключи её для компактного вида.',
      ],
    ],
    [
      '[data-window-action="focus-mode"]',
      [
        'Switch to focus mode',
        'Focus mode hides the main window and Settings. Click the CapriCore icon in your system tray or menu bar to bring back the main window.',
      ],
      [
        'Переключись в режим фокуса',
        'Режим фокуса скрывает главное окно и настройки. Чтобы вернуть главное окно, нажми значок CapriCore в области уведомлений системы или строке меню.',
      ],
    ],
    [
      '#reply-auto-hide',
      [
        'Hide completed replies automatically',
        'Spoken replies hide after playback. You can find them again in Conversation.',
      ],
      [
        'Скрывай завершённые ответы',
        'Облачко с озвученным ответом скрывается после воспроизведения. Ответ можно снова прочитать в истории.',
      ],
    ],
    [
      '#reply-auto-hide-seconds',
      [
        'Set the text reply delay',
        'With auto-hide on, this determines how long a text-only reply remains visible, from 2 to 60 seconds.',
      ],
      [
        'Задай задержку для текста',
        'При автоскрытии ответ без озвучки остаётся на экране от 2 до 60 секунд по твоей настройке.',
      ],
    ],
    [
      '[data-window-action="reconnect"]',
      [
        'Reconnect or wake the character',
        'Use Reconnect when the character is offline or asleep. If a model is missing, open Language model or API connections to set one up.',
      ],
      [
        'Переподключи или разбуди персонажа',
        'Нажми «Подключить», если персонаж не в сети или спит. Если модель ещё не настроена, открой «Языковая модель» или «Подключения API».',
      ],
    ],
    [
      '[data-window-action="sleep"]',
      [
        'Put the character to sleep',
        'Sleep frees the memory used by local models. When you wake the character, those models load again.',
      ],
      [
        'Отправь персонажа спать',
        'В режиме сна CapriCore освобождает память, занятую локальными моделями. Когда ты разбудишь персонажа, модели снова загрузятся.',
      ],
    ],
    [
      '[data-window-action="quit"]',
      [
        'Quit CapriCore and free model memory',
        'Quit stops the current reply, closes CapriCore and frees the memory used by local models.',
      ],
      [
        'Закрой CapriCore и освободи память моделей',
        'Текущий ответ прервётся, CapriCore закроется, а память, которую занимали локальные модели, освободится.',
      ],
    ],
    [
      '#general-reset-settings',
      [
        'Restore default settings',
        'Reset restores preferences and keeps your conversations, memory, installed models, saved connections and permissions.',
      ],
      [
        'Верни стандартные настройки',
        'Сброс возвращает настройки по умолчанию. Диалоги, память, модели, подключения и разрешения сохраняются.',
      ],
    ],
  ],
  languages: [
    [
      '#language-interface',
      [
        'Choose the interface language',
        'Choose the language of menus, buttons and guides. Set the character’s reply language separately below.',
      ],
      [
        'Выбери язык интерфейса',
        'Выбери язык меню, кнопок и гайдов. Язык ответов персонажа можно задать отдельно ниже.',
      ],
    ],
    [
      '#language-conversation',
      [
        'Choose the language of replies',
        'The selected model uses this language for future replies. Choose Custom to enter another language. When Voice models appears, it opens Spoken replies with the new language selected so you can set up a voice for the active character.',
      ],
      [
        'Выбери язык ответов',
        'Текущая модель использует этот язык в следующих ответах. Для другого языка выбери «Другой язык». Если появилась кнопка «Голосовые модели», она откроет «Озвучку ответов» с новым языком, чтобы ты мог настроить голос выбранного персонажа.',
      ],
    ],
    [
      '#language-custom',
      [
        'Name the language',
        'Enter the name of the language you want the character to use. Check that the selected model understands it.',
      ],
      [
        'Укажи название языка',
        'Впиши название языка, на котором хочешь общаться с персонажем. Убедись, что выбранная модель его понимает.',
      ],
    ],
    [
      '#language-apply',
      [
        'Apply your language choices',
        'This saves your changes for future replies. Existing messages keep their original language.',
      ],
      [
        'Примени выбранные языки',
        'Настройки сохранятся для следующих ответов. Уже отправленные сообщения сохраняют исходный язык.',
      ],
    ],
  ],
  audio: [
    localizedStep(
      '#interface-sound-volume',
      'Interface sound volume',
      'Adjust the sounds of buttons and switches independently of spoken replies. Set the volume to zero to mute the interface.',
      'Громкость звуков интерфейса',
      'Настрой звуки кнопок и тумблеров отдельно от озвучки ответов. Нулевая громкость отключает звуки интерфейса.',
    ),
    captureSoundStep('audio-routing-panel', 'video'),
    captureSoundStep('audio-routing-panel', 'screenshot'),
    [
      '#audio-routing-refresh',
      [
        'Refresh the audio devices',
        'Connect your headset or start your audio app, then refresh. System default follows the audio device selected in your system settings.',
      ],
      [
        'Обнови список устройств',
        'Подключи гарнитуру или запусти звуковое приложение, затем обнови список. Вариант «По умолчанию» использует устройство из настроек системы.',
      ],
    ],
    [
      '#audio-route-microphone',
      [
        'Choose Capri’s microphone',
        'Pick the input carrying your speech, including a virtual input from VoiceMeeter, Voicemod or NVIDIA Broadcast. Microphone settings has gain and a listening test.',
      ],
      [
        'Выбери микрофон Капри',
        'Укажи вход с твоим голосом, в том числе виртуальный от VoiceMeeter, Voicemod или NVIDIA Broadcast. Усиление и проверка сигнала доступны в настройках микрофона.',
      ],
      {
        help: '[data-audio-settings="microphone"]',
      },
    ],
    [
      '#audio-route-speaker',
      [
        'Choose where Capri’s replies play',
        'Pick your speakers or headphones. Voice effects opens the controls for the sound of her voice.',
      ],
      [
        'Выбери, где слышно Капри',
        'Укажи колонки или наушники. Кнопка «Эффекты голоса» открывает настройки обработки звука.',
      ],
      {
        help: '[data-audio-settings="voice"]',
      },
    ],
    [
      '#audio-route-volume',
      [
        'Set the local voice volume',
        'This slider controls Capri’s spoken replies on the selected playback device.',
      ],
      [
        'Настрой громкость голоса',
        'Ползунок меняет громкость ответов Капри на выбранном устройстве воспроизведения.',
      ],
    ],
    [
      '#audio-route-music',
      [
        'Isolate the music signal',
        'Choose where CapriCore should listen for music. Loopback takes audio from a playback device such as your headphones. If you send the player through a virtual audio cable, select that cable’s recording input.',
      ],
      [
        'Выдели музыку из звуков ПК',
        'Выбери, откуда CapriCore будет получать музыку. Режим Loopback берёт звук с устройства воспроизведения, например с наушников. Если плеер выводит звук через виртуальный аудиокабель, выбери его вход записи.',
      ],
      {
        help: '[data-audio-settings="music"]',
      },
    ],
    [
      '#audio-route-system',
      [
        'Choose system audio in calls',
        'This is what Capri hears when system audio is enabled in a call. Pick the system playback device carrying the call sound.',
      ],
      [
        'Выбери системный звук в звонках',
        'Отсюда Капри слышит звук компьютера, когда прослушивание включено в звонке. Укажи устройство, на которое выводится звук звонка.',
      ],
    ],
    [
      '#audio-route-call',
      [
        'Route the virtual microphone',
        'Choose the cable playback end for Capri’s mix. In Discord or another call app, select that cable’s recording input as the microphone. Use headphones if you hear echo.',
      ],
      [
        'Настрой выход виртуального микрофона',
        'Выбери выход кабеля, куда Капри отправит смесь. В Discord или другой программе звонков выбери вход записи этого кабеля как микрофон. Если слышно эхо, используй наушники.',
      ],
      {
        help: '[data-audio-settings="calls"]',
      },
    ],
  ],
  personality: [
    localizedStep(
      '#abbreviation-language',
      'Abbreviations and slang',
      'Choose the conversation language for your dictionary. Add a short form and its full wording, then save changes. Abbreviations are shared across characters and replies use full words.',
      'Сокращения и сленг',
      'Выбери язык диалога для словаря. Добавь сокращение и полную форму, затем сохрани изменения. Словарь общий для всех персонажей, а в ответах используются полные слова.',
      { help: '#abbreviation-term, #abbreviation-meaning' },
    ),
    localizedStep(
      '.conversation-lexicon summary',
      'Built-in Night City slang',
      'Open the glossary to look up words such as “choom” and “gonk”. The character can use these meanings to understand your message.',
      'Встроенный сленг Найт-Сити',
      'Открой словарь, чтобы узнать значения слов вроде «чум» и «гонк». Персонаж учитывает эти значения, когда разбирает твоё сообщение.',
    ),
    localizedStep(
      '#personality-heading',
      'Customize the active character',
      'Save a personality for the character you are using. The communication style changes the tone of the next reply while keeping that character’s identity.',
      'Настрой личность активного персонажа',
      'Сохрани описание личности персонажа, который сейчас выбран. Стиль общения меняет тон следующего ответа и сохраняет индивидуальность персонажа.',
      { spotlight: '#communication-style' },
    ),
    [
      '#communication-style',
      [
        'Choose Capri’s tone',
        'Neutral, Romantic, Business and Wild change the tone of the next reply. The Personality field provides character instructions.',
      ],
      [
        'Выбери манеру общения',
        'Нейтральный, романтичный, деловой и дикий стили задают тон следующего ответа. Поле «Личность» содержит инструкции о характере.',
      ],
    ],
    [
      '#unrestricted-conversation',
      [
        'Choose how freely Capri speaks',
        'Unrestricted conversation changes how freely Capri talks in character. Actions on your computer still use the permissions you grant.',
      ],
      [
        'Настрой свободу общения',
        'Режим свободного общения меняет то, как Капри отвечает в своём характере. Для действий на компьютере по-прежнему действуют выданные разрешения.',
      ],
    ],
    [
      '#wild-close-ai-tabs',
      [
        'React to other AI tabs',
        'This works in every communication style. When a supported AI site is active in Chrome or Edge, Capri can make a short comment in her current style. Select Keep tab open within eight seconds to cancel the close.',
      ],
      [
        'Реакция на другие ИИ-вкладки',
        'Работает при любом стиле общения. Если в Chrome или Edge активна вкладка поддерживаемого ИИ-сайта, Капри может прокомментировать это в своём текущем стиле. Чтобы отменить закрытие, нажми «Оставить вкладку открытой» в течение восьми секунд.',
      ],
    ],
    [
      '#wild-desktop-pranks',
      [
        'Wild desktop pranks',
        'In Wild mode, Capri occasionally grabs a copy of the pointer. You can still use the real pointer and keyboard normally.',
      ],
      [
        'Разреши Капри розыгрыши в диком стиле',
        'В диком стиле Капри иногда хватает копию указателя мыши. Настоящим указателем и клавиатурой можно пользоваться как обычно.',
      ],
    ],
    localizedStep(
      '#wild-pranks-preview',
      'Preview a prank',
      'With Full computer access enabled, start the preview and wait for the countdown. The effect uses your real pointer. Press Esc to cancel the countdown or stop the prank.',
      'Предпросмотр розыгрыша',
      'При включённом полном доступе к компьютеру запусти предпросмотр и дождись обратного отсчёта. Эффект использует настоящий курсор. Нажми Esc, чтобы отменить отсчёт или остановить розыгрыш.',
    ),
    [
      '#companion-fresh-context',
      [
        'Start each question with fresh context',
        'Earlier messages are left out of new requests. Saved memories and the visible conversation history are kept.',
      ],
      [
        'Начинай каждый запрос с чистого контекста',
        'Предыдущие сообщения не передаются модели при новом запросе. Сохранённые воспоминания и видимая история диалога остаются.',
      ],
    ],
    [
      '#companion-microphone-on-start',
      [
        'Choose whether the microphone starts on',
        'Enable this to turn on voice input whenever you launch Capri. You can still switch the microphone off in the toolbar.',
      ],
      [
        'Выбери, включать ли микрофон при запуске',
        'Эта настройка включает голосовой ввод при каждом запуске Капри. Микрофон можно выключить в верхней панели.',
      ],
    ],
    [
      '#companion-conversation-mode',
      [
        'Use hands-free conversation',
        'While voice input is on, Capri can respond to transcribed speech or stay silent. Say her name at the start of a voice command to use a skill.',
      ],
      [
        'Говори без постоянных нажатий',
        'Пока включён голосовой ввод, Капри может ответить на распознанную речь или промолчать. Чтобы вызвать навык голосом, начни команду с её имени.',
      ],
    ],
    [
      '#companion-follow-up',
      [
        'Continue without saying Capri again',
        'Choose whether Capri listens again after a question or after any spoken reply. Keep the microphone and wake phrase on. A typed message or a closing phrase like “Thank you” won’t open another listening window.',
      ],
      [
        'Продолжи разговор без повторного «Capri»',
        'Выбери режим продолжения разговора после вопроса или после любого озвученного ответа. Оставь включёнными микрофон и активацию по имени. После сообщения с клавиатуры или фразы вроде «Спасибо» придётся снова позвать персонажа по имени.',
      ],
    ],
    [
      '#companion-follow-up-seconds',
      [
        'Set the follow-up listening time',
        'Choose how long Capri waits for you to speak, from 5 to 30 seconds. If you stay quiet, she goes back to waiting for her name.',
      ],
      [
        'Задай время прослушивания',
        'Выбери, сколько Капри ждёт твою реплику, от 5 до 30 секунд. Если ты промолчишь, она снова будет ждать обращения по имени.',
      ],
    ],
    [
      '#companion-save',
      [
        'Apply conversation settings',
        'Save the communication style and conversation switches for the next reply.',
      ],
      [
        'Примени настройки общения',
        'Сохрани стиль общения и переключатели диалога. Они начнут действовать со следующего ответа.',
      ],
    ],
    [
      '#personality-text',
      [
        'Write a custom personality',
        'Describe how you want Capri to behave, ideally with an example. This shapes future replies within your current permissions and conversation. Save an empty field to restore the original character.',
      ],
      [
        'Напиши свой характер Капри',
        'Опиши, как Капри должна себя вести, и приведи пример. Текст влияет на будущие ответы с учётом текущего диалога и разрешений. Сохрани пустое поле, чтобы вернуть исходный характер.',
      ],
      {
        help: '#personality-save',
      },
    ],
    [
      '#personality-open',
      [
        'Edit the personality file',
        'Open the folder with PERSONALITY.md and edit it in your preferred editor. Saved file changes apply to the next reply.',
      ],
      [
        'Открой файл характера',
        'Открой папку с PERSONALITY.md и отредактируй файл. Сохранённые изменения действуют со следующего ответа.',
      ],
    ],
    [
      '#personality-reset',
      [
        'Restore the original personality',
        'This restores Capri’s standard character for the next reply.',
      ],
      [
        'Верни исходный характер',
        'Эта кнопка возвращает стандартный характер Капри со следующего ответа.',
      ],
    ],
  ],
  appearance: [
    localizedStep(
      '#avatar-size[aria-describedby="avatar-size-help"]',
      'Avatar size',
      'Use Avatar size to scale the character in the portrait and on the desktop. Use Portrait zoom for the view inside the character panel.',
      'Размер аватара',
      'Настрой размер персонажа в рамке и на рабочем столе ползунком «Размер аватара». Масштаб портрета меняет вид внутри рамки.',
    ),
    localizedStep(
      '#johnny-desktop-size',
      'Desktop avatar size',
      'With Johnny selected, adjust his size outside the main window with Desktop avatar size. Use Avatar size to adjust him inside the portrait.',
      'Размер аватара на рабочем столе',
      'Выбери Джонни и настрой его размер вне главного окна ползунком «Размер аватара на рабочем столе». Для рамки главного окна используй «Размер аватара».',
      { interfaceCopy: false },
    ),
    localizedStep(
      '#avatar-colors-enabled',
      'Change the original character’s colors',
      'Enable custom colors, then choose Hair, Body 1 and Body 2. Original colors restores the original palette.',
      'Измени цвета Капри',
      'Включи пользовательские цвета и настрой волосы, «Тело 1» и «Тело 2». Кнопка «Исходные цвета» восстановит исходную палитру.',
      { help: '#avatar-color-hair, #avatar-color-green, #avatar-color-red, #avatar-colors-reset' },
    ),
    localizedStep(
      '#theme-preset',
      'Choose an interface palette',
      'Pick a preset or choose Custom to adjust the accent, background and panel colors. Save preset keeps your palette by name. Select a saved palette and click Delete preset to remove it.',
      'Выбери палитру интерфейса',
      'Выбери готовую тему или «Свой», чтобы настроить цвета акцента, фона и панелей. Нажми «Сохранить пресет», чтобы сохранить палитру под своим названием. Выбери сохранённую палитру и нажми «Удалить пресет», чтобы её убрать.',
      { interfaceCopy: false, help: '#theme-preset-controls [data-preset-action]' },
    ),
    [
      '#theme-hue',
      [
        'Tune the accent color',
        'In Custom, hue changes the color of highlights. Saturation changes its vividness.',
      ],
      [
        'Настрой цвет акцента',
        'В своей теме оттенок задаёт цвет выделения, а насыщенность — его выразительность.',
      ],
      {
        help: '#theme-saturation',
      },
    ],
    [
      '#theme-background-hue',
      [
        'Tune the background color',
        'Choose the background hue and saturation. Brightness changes how light the background appears.',
      ],
      [
        'Настрой цвет фона',
        'Подбери оттенок и насыщенность фона. Яркость определяет, насколько светлым он выглядит.',
      ],
      {
        help: '#theme-background-saturation, #theme-background-brightness',
      },
    ],
    [
      '#theme-panel-linked',
      [
        'Link the panel color to the background',
        'Match background derives the panel palette from your background. Turn it off for independent panel colors.',
      ],
      [
        'Свяжи цвет панелей с фоном',
        'При включённой связи цвет панелей подстраивается под фон. Выключи её для отдельной настройки.',
      ],
    ],
    [
      '#theme-panel-hue',
      [
        'Tune the panel color',
        'With Match background off, set the panel hue and saturation independently.',
      ],
      [
        'Настрой цвет панели',
        'Если связь с фоном выключена, подбери отдельные оттенок и насыщенность панелей.',
      ],
      {
        help: '#theme-panel-saturation',
      },
    ],
    [
      '#companion-glitch-enabled',
      [
        'Enable visual glitches',
        'Glitches briefly split the colors of Capri’s avatar and the interface edges. Reduced motion disables moving glitches.',
      ],
      [
        'Включи визуальные глитчи',
        'Глитчи кратко разделяют цвета аватара и рамок интерфейса. Системное снижение анимации отключает движущиеся глитчи.',
      ],
    ],
    [
      '#companion-glitch-strength',
      [
        'Tune the visual glitch',
        'This sets the strength of the color split. At zero the effect is invisible. Preview glitch shows a sample.',
      ],
      [
        'Настрой интенсивность глитча',
        'Ползунок задаёт силу разделения цветов. На нуле эффект незаметен. Кнопка предпросмотра показывает пример.',
      ],
      {
        help: '#glitch-preview',
      },
    ],
    [
      '#companion-glitch-interval',
      [
        'Space out ambient glitches',
        'This interval controls how often ambient glitches appear while Capri is visible.',
      ],
      [
        'Настрой частоту фоновых глитчей',
        'Интервал задаёт частоту фоновых вспышек, пока Капри видна.',
      ],
    ],
    [
      '#companion-glitch-events',
      [
        'Use glitches on speech and poses',
        'Speech and pose changes can trigger larger glitches, at least six seconds apart.',
      ],
      [
        'Добавь глитчи при речи и смене позы',
        'Речь и смена позы могут запускать более сильные глитчи с интервалом от шести секунд.',
      ],
    ],
    [
      '#process-graphs',
      [
        'Show resource graphs',
        'Choose up to four metrics. The counter shows how many are selected. With fewer graphs, each graph has space for more seconds of history.',
      ],
      [
        'Включи графики ресурсов',
        'Выбери до четырёх показателей. Счётчик показывает, сколько выбрано. Когда графиков меньше, на каждом помещается больше секунд истории.',
      ],
      {
        help: '[data-resource-display="graphMetrics"]',
      },
    ],
    [
      '#memory-monitor',
      [
        'Show compact resource meters',
        'Turn on compact meters and choose up to four metrics. The selection is independent of the graphs.',
      ],
      [
        'Включи компактные индикаторы',
        'Включи индикаторы и выбери до четырёх показателей. Список для графиков настраивается отдельно.',
      ],
      {
        help: '[data-resource-display="meterMetrics"]',
      },
    ],
    [
      '#memory-style',
      ['Choose the meter shape', 'Choose Circles or Bars for the compact indicators.'],
      ['Выбери форму индикаторов', 'Для компактных индикаторов доступны круги и полосы.'],
    ],
    [
      '#memory-interval',
      [
        'Set the resource refresh interval',
        'Choose how often the graphs and meters refresh, from one to ten seconds. Temperature depends on which CPU sensors Windows or LibreHardwareMonitor can read.',
      ],
      [
        'Настрой обновление показателей',
        'Выбери интервал от одной до десяти секунд для графиков и индикаторов. Показания температуры зависят от доступных датчиков Windows или LibreHardwareMonitor.',
      ],
    ],
    [
      '#settings-portrait-zoom',
      [
        'Set the portrait size',
        'Zoom changes the size of the avatar inside the portrait. Use General to reset its size and position.',
      ],
      [
        'Настрой размер портрета',
        'Масштаб меняет размер аватара внутри портрета. Размер и положение можно сбросить во вкладке «Общее».',
      ],
    ],
    [
      '#companion-expand-reply',
      [
        'Expand Capri for replies',
        'Enable this to open the portrait for voice activation and replies. In compact view, use the diamond button on the top toolbar to open the portrait.',
      ],
      [
        'Разворачивай Капри для ответов',
        'Настройка открывает портрет при голосовой активации и ответах. В компактном режиме портрет можно открыть кнопкой с ромбом в верхней панели.',
      ],
    ],
    [
      '#minimized-chip',
      [
        'Show the restore chip',
        'The desktop chip gives you a quick way to bring Capri back when her window is minimized.',
      ],
      [
        'Показывай метку восстановления',
        'Метка на рабочем столе позволяет быстро вернуть свёрнутое окно Капри.',
      ],
    ],
    [
      '#detached-style',
      [
        'Choose the detached appearance',
        'Choose what you see after moving the character out of the main window. Character shows the avatar on your desktop. Dialogue only shows the reply bubble.',
      ],
      [
        'Выбери вид персонажа на рабочем столе',
        'Выбери, что останется видно после перемещения за пределы главного окна. Вариант «Персонаж» показывает аватар, а «Только диалог» оставляет облачко ответа.',
      ],
    ],
  ],
  window: [
    localizedStep(
      '#interface-animation-sync',
      'Match monitor refresh rate',
      'The interface can draw a new frame each time your monitor refreshes. Turn sync off and lower Animation smoothness to reduce the number of frames. Johnny’s 3D frame rate has its own setting in Characters.',
      'Синхронизируй анимации с монитором',
      'Интерфейс может рисовать новый кадр при каждом обновлении монитора. Чтобы уменьшить частоту кадров, выключи синхронизацию и снизь значение «Плавность анимаций». Частота кадров 3D-модели Джонни настраивается отдельно в разделе «Персонажи».',
      { interfaceCopy: false, help: '#interface-animation-fps' },
    ),
    localizedStep(
      '#show-toolbar-model',
      'Choose toolbar readouts',
      'Choose whether to show the model selector and CTX in the second row. CTX shows how much of the space for the current conversation is in use. Hiding either control leaves your model and conversation settings in place.',
      'Настрой вторую строку панели',
      'Выбери, показывать ли переключатель модели и индикатор CTX во второй строке. CTX показывает, какая доля места для текущего разговора занята. Если скрыть кнопки, выбор модели и настройки разговора сохранятся.',
      { interfaceCopy: false, help: '#show-toolbar-context' },
    ),
    localizedStep(
      '#companion-motion-heading',
      'Resize the reply bubble',
      'Drag the lower edge of the reply bubble to change its height. In the main window, the conversation history opens over the existing layout.',
      'Измени высоту облачка ответа',
      'Потяни нижний край облачка, чтобы изменить его высоту. История диалога открывается поверх основного интерфейса.',
    ),
    localizedStep(
      '#holiday-santa-hat',
      'Show or hide the Santa hat',
      'Capri can wear the hat from December 24, 2026 through January 8, 2027, using the date on this device. Turning it off leaves the holiday letter and lights available.',
      'Покажи или скрой шапку Санты',
      'Капри носит шапку с 24 декабря 2026 года по 8 января 2027 года включительно по местному времени. Даже если снять шапку, письмо и гирлянда останутся доступны.',
      { interfaceCopy: false },
    ),
    localizedStep(
      '#holiday-lights',
      'Holiday lights',
      'Turn on lights around the character panel, reply bubble and message box. The light button on the portrait cycles through the effects.',
      'Новогодняя гирлянда',
      'Включи гирлянду вокруг панели персонажа, облачка ответа и строки ввода. Кнопка на панели персонажа переключает эффекты.',
    ),
    localizedStep(
      '#holiday-light-mode',
      'Holiday light mode',
      'Choose an effect, brightness and speed. Music sync follows the beat when Music listening detects playback.',
      'Режим гирлянды',
      'Выбери эффект, яркость и скорость. В режиме синхронизации гирлянда следует ритму, когда навык прослушивания музыки распознаёт воспроизведение.',
      { help: '#holiday-light-brightness, #holiday-light-speed' },
    ),
    localizedStep(
      '#holiday-snow',
      'Snowfall',
      'Enable snow inside the character panel. Set its intensity, fall speed and flake size independently of the lights.',
      'Снегопад',
      'Включи снег внутри панели персонажа. Интенсивность, скорость падения и размер снежинок настраиваются отдельно от гирлянды.',
      { help: '#holiday-snow-intensity, #holiday-snow-speed, #holiday-snow-size' },
    ),
    localizedStep(
      '#holiday-light-bloom',
      'Light bloom',
      'Bloom adds a soft halo around each bulb. Glare adds a star-shaped highlight on bright bulbs. Set either to zero to switch off that effect.',
      'Ореол лампочек',
      'Ореол добавляет мягкое свечение вокруг лампочки. Блик рисует световые лучи на ярких лампочках. Чтобы убрать любой из эффектов, задай ему нулевое значение.',
      { help: '#holiday-light-glare' },
    ),
    [
      '#companion-window-layout',
      [
        'Window layout',
        'Vertical stacks the reply, portrait and message box. Horizontal puts the portrait and chat side by side. The preview updates before you save. Drag the window edges to resize either layout.',
      ],
      [
        'Компоновка окна',
        'В вертикальной компоновке ответ, портрет и поле ввода идут сверху вниз. В горизонтальной портрет и чат располагаются рядом. Изменение видно до сохранения. В любой компоновке окно можно растянуть за край.',
      ],
    ],
    [
      '#horizontal-monitor-position',
      [
        'Place the resource monitor',
        'In the horizontal layout, place the monitor between the portrait and chat or to the right of the chat. The display menu beside the monitor also lets you hide it.',
      ],
      [
        'Выбери место для мониторинга ресурсов',
        'В горизонтальной компоновке мониторинг можно поставить между портретом и чатом или справа от чата. Чтобы скрыть его, открой меню отображения рядом с мониторингом.',
      ],
    ],
    [
      '#reply-animation',
      [
        'Animate the reply bubble',
        'The reply bubble opens and closes instantly by default. Enable this setting to have it slide and fade. The system’s reduced motion setting takes priority.',
      ],
      [
        'Анимируй облачко с ответом',
        'По умолчанию облачко открывается и закрывается сразу. Включи эту настройку для плавного выезда и затухания. Системная настройка уменьшения анимации имеет приоритет.',
      ],
    ],
    [
      '#companion-float-enabled',
      [
        'Enable window motion',
        'This makes the interface drift inside Capri’s window. The preview shows the motion. Interaction pauses it, and reduced motion disables it.',
      ],
      [
        'Включи плавание окна',
        'Интерфейс мягко движется внутри окна Капри. Движение видно в предпросмотре. Оно приостанавливается при взаимодействии и отключается при сниженной анимации.',
      ],
    ],
    [
      '#companion-float-amplitude',
      [
        'Set the motion distance',
        'Amplitude controls how far the interface moves. Zero keeps it still.',
      ],
      [
        'Настрой размах движения',
        'Амплитуда определяет, как далеко смещается интерфейс. Ноль оставляет его неподвижным.',
      ],
    ],
    [
      '#companion-float-period',
      ['Set the motion cycle', 'A longer cycle makes each movement take more time.'],
      ['Настрой длительность цикла', 'Чем дольше цикл, тем медленнее движение.'],
    ],
    [
      '#dimming-enabled',
      [
        'Dim the desktop behind CapriCore',
        'The backdrop follows the character panel, reply bubble and message box. Toolbar buttons and resource readouts get separate shaded areas so the gaps between them stay clear.',
      ],
      [
        'Затемни рабочий стол за CapriCore',
        'Затемнение повторяет контуры панели персонажа, облачка ответа и строки ввода. У каждой кнопки и каждого показателя ресурсов свой затемнённый участок, а зазоры между ними прозрачны.',
      ],
    ],
    [
      '#dimming-level',
      ['Set dimming strength', 'Choose how dark the affected area should become.'],
      ['Настрой силу затемнения', 'Выбери, насколько сильно должен потемнеть фон.'],
    ],
    [
      '#dimming-softness',
      [
        'Soften the dimming edge',
        'Softness is a percentage of each shaded area. Small buttons get a narrower fade than large panels.',
      ],
      [
        'Сделай границу затемнения мягче',
        'Мягкость задаётся в процентах от размера каждого затемнённого участка. У маленьких кнопок переход уже, чем у больших панелей.',
      ],
    ],
  ],
  models: [
    localizedStep(
      '#models-choice',
      'Try the LFM3 models',
      'Choose LFM3 for text chat or LFM3-VL for images and screenshots. The QAD text option has a smaller download. Select Use local model to prepare your choice.',
      'Попробуй модели LFM3',
      'Выбери LFM3 для текста или LFM3-VL для изображений и скриншотов. У текстового варианта QAD меньше объём загрузки. Нажми «Использовать локальную модель», чтобы подготовить выбранную модель.',
    ),
    [
      '#models-idle-unload',
      [
        'Choose when local models release memory',
        'Local models load on the first request or when you press Load models in the main window. They stay in memory by default. Enable Unload models when idle and set a delay from 1 to 60 minutes to free memory after inactivity.',
      ],
      [
        'Выбери, когда выгружать локальные модели',
        'Локальные модели загружаются при первом запросе или по кнопке «Загрузить модели» в главном окне. По умолчанию они остаются в памяти. Чтобы освобождать память в простое, включи выгрузку и задай задержку от 1 до 60 минут.',
      ],
      { help: '#models-idle-timeout' },
    ],
    [
      '#models-choice',
      [
        'Choose a local language model',
        'Start with a recommended model that fits your computer. Disk space is used to store its files. RAM is the computer’s working memory, and VRAM is the graphics card’s memory. Both can fill up while the model is running.',
      ],
      [
        'Выбери локальную языковую модель',
        'Начни с рекомендованной модели, которая подходит твоему компьютеру. Место на диске нужно для файлов. RAM — это оперативная память компьютера, а VRAM — память видеокарты. Обе могут заполниться, пока модель работает.',
      ],
    ],
    [
      '#models-local',
      [
        'Switch to the selected local model',
        'Capri prepares the selected model if needed, then switches to it. Your conversation and saved memory are kept.',
      ],
      [
        'Переключись на выбранную локальную модель',
        'Капри при необходимости подготовит модель и переключится на неё. Диалог и сохранённая память сохраняются.',
      ],
    ],
    [
      '#models-refresh',
      [
        'Refresh model availability',
        'Refresh models updates which files are downloaded. Open models folder shows where files for the selected source are stored.',
      ],
      [
        'Обнови статус моделей',
        'Кнопка обновляет сведения о скачанных моделях. «Открыть папку моделей» покажет папку выбранного источника.',
      ],
      {
        help: '#models-folder',
      },
    ],
    [
      '#models-prepare',
      [
        'Prepare a model without switching',
        'Download and prepare leaves the current model active. Use Switch model and restart afterwards to activate the download.',
      ],
      [
        'Подготовь модель заранее',
        '«Скачать и подготовить» оставляет текущую модель активной. Чтобы включить новую, нажми «Сменить модель и перезапустить».',
      ],
      {
        help: '#models-apply, #models-cancel',
      },
    ],
    [
      '#models-context',
      [
        'Choose the context window',
        'The context window is how much information the model can work with at once, including your message and relevant chat history. A larger window fits more text but takes more memory. Select Apply and restart to save.',
      ],
      [
        'Подбери контекстное окно',
        'Контекстное окно — это объём информации, который модель обрабатывает за один раз. В него входят твой запрос и нужная часть диалога. Большее окно вмещает больше текста и расходует больше памяти. Чтобы сохранить выбор, нажми «Применить и перезапустить».',
      ],
      {
        help: '#models-context-apply',
      },
    ],
    [
      '#model-device-language',
      [
        'Choose where the language model runs',
        'Automatic picks a supported accelerator when possible. CPU mode uses system RAM and can be slower. An external API uses the provider’s hardware.',
      ],
      [
        'Выбери устройство для языковой модели',
        'Автоматический режим по возможности выбирает поддерживаемый ускоритель. CPU расходует оперативную память и может работать медленнее. Внешний API использует оборудование провайдера.',
      ],
    ],
    [
      '#model-device-voice',
      [
        'Choose where the voice model runs',
        'The Voice model device control in Spoken replies → Local changes the same setting. This list shows devices supported by the active voice engine. Voice and language model devices can differ. If both use one GPU, they share its memory.',
      ],
      [
        'Выбери устройство для голоса',
        'Настройка «Устройство озвучки» в разделе «Озвучка ответов» → «Локально» меняет тот же выбор. В списке указаны устройства, доступные текущему движку озвучки. Озвучка и языковая модель могут работать на разных устройствах. Если они используют одну видеокарту, то делят её память.',
      ],
    ],
    [
      '#model-device-refresh',
      [
        'Read device availability',
        'Refresh the device list after installing acceleration. Choose an available device, then save and restart CapriCore. After the voice starts, the status below its device shows whether speech uses the CPU or GPU.',
      ],
      [
        'Проверь доступные устройства',
        'Обнови список устройств после установки ускорения. Выбери доступное устройство, сохрани изменения и перезапусти CapriCore. После запуска голоса строка под настройкой покажет, работает озвучка на CPU или GPU.',
      ],
      {
        help: '#model-device-apply',
      },
    ],
    [
      '#model-device-npu-advanced > summary',
      [
        'Configure an NPU',
        'An NPU is a separate processor built for AI tasks. If your computer has one, open the guide for your device to check what software it needs.',
      ],
      [
        'Настрой ускоритель ИИ',
        'NPU — это отдельный процессор для задач ИИ. Если в твоём компьютере есть такой процессор, открой руководство для выбранного устройства и проверь требования к установке.',
      ],
      {
        help: '#model-device-npu-guide',
      },
    ],
    [
      '[data-npu="backend"]',
      [
        'Choose the NPU runtime',
        'Choose the runtime that matches your hardware and driver. Intel uses OpenVINO, AMD uses Ryzen AI, and Qualcomm uses QNN.',
      ],
      [
        'Выбери движок для NPU',
        'Выбери движок, совместимый с устройством и драйвером. Для Intel используется OpenVINO, для AMD — Ryzen AI, для Qualcomm — QNN.',
      ],
    ],
    [
      '[data-npu="folder"]',
      [
        'Select a converted model folder',
        'Choose OpenVINO IR or ONNX GenAI files prepared for the selected NPU. GGUF is for a different runtime. AMD hybrid models also use GPU resources.',
      ],
      [
        'Выбери папку преобразованной модели',
        'Укажи файлы OpenVINO IR или ONNX GenAI для выбранного NPU. Для GGUF нужен другой движок. Гибридные модели AMD также используют видеокарту.',
      ],
      { help: '[data-npu="modelPath"]' },
    ],
    [
      '[data-npu="python"]',
      [
        'Choose the vendor Python environment',
        'Choose the Python installed by your NPU vendor. For Intel you can use the private OpenVINO runtime prepared by Capri.',
      ],
      [
        'Выбери среду Python от производителя',
        'Укажи Python, установленный производителем NPU. Для Intel можно использовать среду OpenVINO, подготовленную Капри.',
      ],
      { help: '[data-npu="install"]' },
    ],
    [
      '[data-npu="contextTokens"]',
      [
        'Set the NPU model context',
        'Set a limit the converted model supports. Larger contexts can increase memory use.',
      ],
      [
        'Укажи контекст модели на NPU',
        'Выбери лимит, поддерживаемый преобразованной моделью. Большой контекст может занять больше памяти.',
      ],
    ],
    [
      '[data-npu="test"]',
      [
        'Test and activate the native model',
        'Test native model checks that the selected configuration runs. If the test passes, choose Use NPU and restart.',
      ],
      [
        'Проверь и включи модель на NPU',
        'Проверка подтверждает запуск с выбранными настройками. Если она успешна, нажми «Использовать NPU и перезапустить».',
      ],
      { help: '[data-npu="use"]' },
    ],
    [
      '#hf-query',
      [
        'Find a Hugging Face repository',
        'Enter a model name or a repository in owner/model format. Use Search to find matches or Open repository for an exact name.',
      ],
      [
        'Найди репозиторий Hugging Face',
        'Введи название модели или путь owner/model. Поиск покажет варианты, а кнопка открытия сразу откроет точный репозиторий.',
      ],
      {
        help: '#hf-search, #hf-inspect, #hf-results button',
      },
    ],
    [
      '#hf-task',
      [
        'Choose what kind of model to look for',
        'Language models search for GGUF. Voice results can require a separate engine. Open Spoken replies for voices Capri can install.',
      ],
      [
        'Выбери тип модели',
        'Поиск языковых моделей ищет GGUF. Голосовым моделям может требоваться отдельный движок. Устанавливаемые голоса доступны в «Озвучке ответов».',
      ],
      {
        help: '#hf-voices',
      },
    ],
    [
      '#hf-file',
      [
        'Choose a GGUF and quantization',
        'GGUF is a model file format. Quantization makes the file smaller and reduces memory use. Heavy compression may give less accurate answers. Check the model license before downloading.',
      ],
      [
        'Выбери файл GGUF',
        'GGUF — формат файла модели. Квантизация уменьшает размер файла и расход памяти. При сильном сжатии ответы могут стать менее точными. Перед скачиванием проверь лицензию модели.',
      ],
    ],
    [
      '#hf-projector',
      [
        'Choose the vision projector',
        'A vision model may require a matching projector file before it can handle screenshots and image attachments.',
      ],
      [
        'Выбери модуль обработки изображений',
        'Для скриншотов и графических вложений модели со зрением может понадобиться совместимый файл проектора.',
      ],
    ],
    [
      '#hf-plan',
      [
        'Check the download and prepare the model',
        'Check the size first, then download and prepare. After it completes, use the model selector to activate the import.',
      ],
      [
        'Проверь объём загрузки и подготовь модель',
        'Сначала уточни объём, затем скачай и подготовь модель. После загрузки её можно включить в списке моделей.',
      ],
      {
        help: '#hf-install, #hf-cancel',
      },
    ],
    [
      'section:has(> #hf-installed) h3',
      [
        'Review imported Hugging Face models',
        'Activate an imported model from the selector above. Repair replaces missing files, and Remove deletes the import from this PC.',
      ],
      [
        'Посмотри импортированные модели Hugging Face',
        'Импортированную модель можно включить в списке выше. Восстановление возвращает недостающие файлы, а удаление убирает модель с этого ПК.',
      ],
      { help: '#hf-installed button' },
    ],
    [
      'details:has(#hf-token) > summary',
      [
        'Use a token for restricted repositories',
        'Public repositories work without a token. For a private or gated model, obtain repository access and save a Hugging Face read token.',
      ],
      [
        'Укажи токен для закрытого репозитория',
        'Публичные репозитории доступны без токена. Для закрытой модели получи доступ к репозиторию и сохрани токен Hugging Face на чтение.',
      ],
      {
        help: '#hf-token, #hf-save-token, #hf-remove-token',
      },
    ],
  ],
  api: [
    [
      '#api-add',
      [
        'Create an API connection',
        'An API connection lets CapriCore use a model from a service or from a model server you run yourself. Enter the service address, model ID and, if required, its access key. Then activate the saved connection from the list.',
      ],
      [
        'Создай подключение API',
        'Подключение API позволяет использовать модель внешнего сервиса или собственного сервера. Укажи адрес сервиса, точное имя модели и ключ доступа, если он нужен. Затем включи сохранённое подключение из списка.',
      ],
    ],
    [
      '#api-name',
      [
        'Name the connection',
        'Use a label that helps you tell saved connections apart. You can also leave this field empty.',
      ],
      [
        'Назови подключение',
        'По имени проще отличать сохранённые подключения. Это поле можно оставить пустым.',
      ],
    ],
    [
      '#api-provider',
      [
        'Choose the API provider',
        'A preset enters common defaults. Choose Custom for another OpenAI-compatible endpoint.',
      ],
      [
        'Выбери провайдера API',
        'Готовый вариант подставляет стандартные значения. Для другого OpenAI-совместимого сервера выбери «Свой».',
      ],
    ],
    [
      '#api-url',
      [
        'Enter the provider’s API address',
        'Copy the API base URL from the provider’s developer settings. Local services use the address of their running local server.',
      ],
      [
        'Укажи адрес API провайдера',
        'Скопируй базовый URL из настроек API провайдера. Для локального сервиса укажи адрес запущенного локального сервера.',
      ],
    ],
    [
      '#api-lan-trust',
      [
        'Check the local network address',
        'HTTP sends messages and any API key without encryption. Confirm only if you trust both the server and the network. Use HTTPS when available.',
      ],
      [
        'Проверь адрес сервера в локальной сети',
        'По HTTP сообщения и ключ API передаются без шифрования. Подтверждай подключение, только если доверяешь и серверу, и сети. По возможности используй HTTPS.',
      ],
    ],
    [
      '#api-model',
      [
        'Enter the model ID',
        'Copy the exact model ID listed by your provider. An incorrect ID can make an otherwise valid connection fail.',
      ],
      [
        'Укажи ID модели',
        'Скопируй точный ID из списка провайдера. При неверном ID подключение может не работать даже с правильным ключом.',
      ],
    ],
    [
      '#api-key',
      [
        'Enter the connection’s API key',
        'Create a key in the provider’s developer account and paste it here. Stored keys are encrypted and excluded from diagnostics.',
      ],
      [
        'Введи ключ API',
        'Создай ключ в кабинете провайдера для разработчиков и вставь его сюда. Сохранённые ключи шифруются и исключаются из диагностики.',
      ],
    ],
    [
      '#api-tools',
      [
        'Enable tool calls if supported',
        'Tool calls let a model request an action such as a calculation. Enable this if your service and model support it. CapriCore still follows the skills and permissions you have enabled.',
      ],
      [
        'Включи вызов инструментов при поддержке',
        'Вызов инструмента позволяет модели запросить действие, например вычисление. Включи настройку, если её поддерживают выбранный сервис и модель. CapriCore по-прежнему учитывает включённые навыки и выданные разрешения.',
      ],
    ],
    [
      '#api-vision',
      [
        'Enable image support if available',
        'Vision lets a compatible model work with screenshots and image attachments. Match this switch to the model’s capabilities.',
      ],
      [
        'Включи изображения при поддержке',
        'Зрение позволяет совместимой модели работать со скриншотами и графическими вложениями. Выставь переключатель по возможностям модели.',
      ],
    ],
    [
      '#api-context',
      [
        'Match the provider’s context limit',
        'Use the context size from the model documentation or your local server settings. Tokens are pieces of text, often shorter than a word. This limit describes the total space for the request and response.',
      ],
      [
        'Укажи лимит контекста провайдера',
        'Возьми размер контекста из документации модели или настроек своего сервера. Токены — это небольшие части текста, часто короче слова. Этот лимит задаёт общее место для запроса и ответа.',
      ],
    ],
    [
      '#api-output-token-limit',
      [
        'Limit the length of API replies',
        'The default is 2048 tokens. Choose 4096 or 8192 for longer replies, or enter a limit from 1 to 32768. CapriCore allows up to half the context size. Your provider may set a lower limit. Deep thinking uses a separate budget. ChatGPT plan connections use a fixed limit.',
      ],
      [
        'Задай максимальную длину ответа API',
        'По умолчанию доступно 2048 токенов. Для длинных ответов выбери 4096 или 8192 либо введи число от 1 до 32 768. CapriCore выделяет на ответ до половины окна контекста. Сервис может задать меньший предел. У глубокого размышления свой лимит. Для подключения через план ChatGPT действует фиксированное значение.',
      ],
    ],
    [
      '#api-cancel',
      [
        'Save or cancel the connection draft',
        'Use Apply at the top of Settings to add or update the connection. Cancel closes the form and clears its draft.',
      ],
      [
        'Сохрани или отмени черновик',
        'Кнопка «Применить» вверху настроек добавляет или обновляет подключение. «Отмена» закрывает форму и сбрасывает её черновик.',
      ],
    ],
    [
      '#api-test-all',
      [
        'Check saved connections',
        'Tests send short samples without conversation history and can use quota. The saved row offers individual testing, activation, editing and removal.',
      ],
      [
        'Проверь сохранённые подключения',
        'Тесты отправляют короткие примеры без истории и могут расходовать квоту. В строке подключения доступны отдельная проверка, включение, правка и удаление.',
      ],
      {
        help: '#api-connections button',
      },
    ],
    [
      '#api-mode',
      [
        'See the active model source',
        'External models receive your messages, relevant personality and memory, and authorized tool results. Images are sent when a vision feature is used. The provider’s terms and charges apply.',
      ],
      [
        'Проверь источник активной модели',
        'Внешняя модель получает сообщения, относящиеся к запросу сведения о личности и памяти, а также разрешённые результаты инструментов. При использовании зрения ей могут отправляться изображения. Действуют условия и тарифы провайдера.',
      ],
    ],
    [
      '#api-skip-local-model',
      [
        'Skip the local model while using an API',
        'This saves local memory and skips warmup while your external connection is active. Voice input and speech output have separate settings.',
      ],
      [
        'Пропускай локальную модель в режиме API',
        'Настройка освобождает память ПК и пропускает прогрев при активном внешнем подключении. Распознавание и озвучка настраиваются отдельно.',
      ],
    ],
    [
      '#desktop-ai-details > summary',
      [
        'Find installed AI apps and local servers',
        'Scan reads application metadata and known local model lists. Results may include a local server you can use for a connection.',
      ],
      [
        'Найди ИИ-приложения и локальные серверы',
        'Поиск проверяет сведения о программах и списки моделей известных локальных серверов. Из результатов можно выбрать сервер для подключения.',
      ],
      {
        help: '#desktop-ai-scan, #desktop-ai-installed button, #desktop-ai-servers button',
      },
    ],
    [
      '#chatgpt-plan-connect',
      [
        'Sign in with a ChatGPT account',
        'Continue with ChatGPT starts browser sign-in for an eligible account. Add account saves a second login.',
      ],
      [
        'Войди через аккаунт ChatGPT',
        'Кнопка входа открывает браузер для подходящего аккаунта. «Добавить аккаунт» сохраняет дополнительный вход.',
      ],
      {
        help: '#chatgpt-plan-add-account, #chatgpt-plan-cancel',
      },
    ],
    [
      '#chatgpt-plan-account',
      [
        'Choose a saved ChatGPT account',
        'Select the account for the model you want Capri to use. Sign out removes that stored sign-in.',
      ],
      [
        'Выбери аккаунт ChatGPT',
        'Укажи аккаунт, через который Капри будет использовать модель. Выход удаляет сохранённый вход для него.',
      ],
      {
        help: '#chatgpt-plan-signout',
      },
    ],
    [
      '#chatgpt-plan-model',
      [
        'Choose a model for this account',
        'Choose an available model, then select Use connection. Refresh models reloads the list, and Test connection sends a sample.',
      ],
      [
        'Выбери модель для аккаунта',
        'Выбери доступную модель и включи подключение. Можно обновить список моделей или отправить пробный запрос.',
      ],
      {
        help: '#chatgpt-plan-save, #chatgpt-plan-models, #chatgpt-plan-test',
      },
    ],
    [
      '#chatgpt-plan-usage',
      ['Review ChatGPT usage', 'Open account usage to check activity and plan limits.'],
      [
        'Посмотри использование ChatGPT',
        'Открой сведения об использовании аккаунта, чтобы проверить активность и лимиты плана.',
      ],
    ],
  ],
  microphone: [
    localizedStep(
      '#skill-show-button',
      'Call the active character by name',
      'Turn on the toolbar microphone and say the active character’s name. Switching characters also changes the name used to start listening.',
      'Позови активного персонажа по имени',
      'Включи микрофон на панели и произнеси имя активного персонажа. При переключении персонажа меняется и имя для голосовой активации.',
    ),
    [
      '#skill-show-button',
      [
        'Show the voice input shortcut',
        'Enable the skill in the sidebar. Its toolbar shortcut controls wake-phrase listening. The mic in the message bar captures speech on demand.',
      ],
      [
        'Покажи кнопку голосового ввода',
        'Включи навык в боковой панели. Кнопка на верхней панели управляет ожиданием имени, а микрофон у строки ввода записывает фразу по нажатию.',
      ],
    ],
    [
      '#settings-audio-device',
      [
        'Select the recording input',
        'Choose a physical mic or a virtual input carrying your voice. Refresh devices after connecting a new one.',
      ],
      [
        'Выбери вход записи',
        'Укажи физический микрофон или виртуальный вход с твоим голосом. После подключения устройства обнови список.',
      ],
      {
        help: '#settings-device-refresh',
      },
    ],
    [
      '#settings-microphone-monitor',
      [
        'Listen to your microphone',
        'Listen to the selected input and watch the meter. Use headphones to avoid feedback.',
      ],
      [
        'Прослушай микрофон',
        'Прослушай выбранный вход и посмотри на индикатор уровня. Используй наушники, чтобы избежать эха и свиста.',
      ],
    ],
    [
      '#settings-microphone-gain',
      [
        'Amplify a quiet microphone',
        '100% keeps the original level. Raise it gradually and reduce it if speech clips or background noise becomes distracting.',
      ],
      [
        'Усиль тихий микрофон',
        '100% оставляет исходный уровень. Повышай усиление постепенно и уменьши его, если речь хрипит или мешает фоновый шум.',
      ],
    ],
    [
      '#language-recognition',
      [
        'Choose the recognition language',
        'Automatic follows the conversation language when a recognition pack is available. Apply the change, then turn the microphone back on.',
      ],
      [
        'Выбери язык распознавания',
        'Автоматический режим следует языку диалога, когда доступен пакет распознавания. Примени настройку, затем снова включи микрофон.',
      ],
      {
        help: '#language-recognition-controls > .settings-actions:last-child button',
      },
    ],
    [
      '#language-install-speech',
      [
        'Install missing recognition components',
        'Install and enable downloads the components needed for the selected recognition language. Keep Capri open while it runs.',
      ],
      [
        'Установи компоненты распознавания',
        'Кнопка скачивает компоненты для выбранного языка распознавания. Оставь Капри открытой до конца установки.',
      ],
      {
        help: '#language-install-details > summary, #language-install-cancel, #language-install-report',
      },
    ],
    localizedStep(
      '#asr-model-choice',
      'Speech recognition model',
      'The recognition model turns your speech into text. Try Parakeet v2 for English. Of the two Cohere Transcribe 2 models, Nano takes less space than 2B. Apply your choice to install or activate it. CapriCore uses its standard recognizer when your selected language is unavailable in that model.',
      'Модель распознавания речи',
      'Эта модель превращает твою речь в текст. Для английского попробуй Parakeet v2. Из двух моделей Cohere Transcribe 2 версия Nano занимает меньше места, чем 2B. Примени выбор, чтобы установить или включить модель. Если она не поддерживает выбранный язык, CapriCore использует стандартное распознавание.',
      { interfaceCopy: false, help: '#asr-model-apply, #asr-model-cancel' },
    ),
    [
      '#speech-pause',
      [
        'Set the pause after speaking',
        'A short pause lets Capri answer sooner. Increase it if she interrupts your thought. Reset to 1 s restores the usual pause.',
      ],
      [
        'Настрой паузу после речи',
        'Короткая пауза позволяет ответить быстрее. Увеличь её, если Капри перебивает на середине мысли. Сброс возвращает одну секунду.',
      ],
      {
        help: '#speech-reset, #speech-apply',
      },
    ],
    [
      '#wake-restore-from-tray',
      [
        'Restore Capri at the wake phrase',
        'Enable this to show the window when voice activation hears her name while Capri is in the tray.',
      ],
      [
        'Возвращай Капри из трея по имени',
        'Настройка показывает окно, если голосовая активация услышит имя Капри, пока окно свёрнуто в трей.',
      ],
    ],
    [
      '#wake-sound',
      [
        'Choose a wake sound',
        'Pick a tone, a short custom file, Capri’s voice, or silence. Custom audio can be up to ten seconds.',
      ],
      [
        'Выбери звук активации',
        'Можно выбрать сигнал, короткий файл, голос Капри или тишину. Свой звук может длиться до десяти секунд.',
      ],
      {
        help: '#wake-import',
      },
    ],
    [
      '#wake-phrase',
      [
        'Pick the spoken acknowledgement',
        'Choose a phrase and prepare it once with the current voice. Capri uses a signal tone while a prepared sample is unavailable.',
      ],
      [
        'Выбери фразу подтверждения',
        'Укажи фразу и один раз подготовь её текущим голосом. Пока готового образца нет, Капри подаёт обычный сигнал.',
      ],
      {
        help: '#wake-prepare',
      },
    ],
    [
      '#wake-volume',
      [
        'Set the wake acknowledgement volume',
        'Set how loud the acknowledgement is and select Play to test it.',
      ],
      [
        'Настрой громкость звука активации',
        'Выбери громкость подтверждения и нажми «Прослушать» для проверки.',
      ],
      {
        help: '#wake-play',
      },
    ],
  ],
  voice: [
    localizedStep(
      '#voice-replay-count',
      'Reply audio cache',
      'Select Listen again on a reply bubble in the window or on the desktop. Keep up to 20 recent recordings until CapriCore closes. At zero, replay makes the audio again from the reply text.',
      'Повтори озвучку ответа',
      'Нажми «Прослушать ещё раз» на облачке в окне или на рабочем столе. Можно хранить до 20 последних записей до закрытия CapriCore. При нулевом значении программа каждый раз озвучивает текст заново.',
      { interfaceCopy: false },
    ),
    localizedStep(
      '#language-speech',
      'Choose a voice for the active character',
      'Choose a spoken voice offered for your character. If the voice is missing, use Install in Spoken replies, then apply the selection.',
      'Выбери голос активного персонажа',
      'Выбери один из голосов активного персонажа. Если голос не скачан, нажми «Установить» в озвучке ответов, затем примени выбор.',
    ),
    localizedStep(
      '#voice-delivery-mode',
      'Breeze TTS playback',
      'Sentence by sentence starts speaking earlier and can pause between sentences. Prepare all audio first waits for the full recording before speaking. Start text and voice together also waits to show the answer until playback starts.',
      'Озвучка Breeze TTS',
      'Режим «По предложениям» начинает говорить раньше, но между фразами возможны паузы. «Сначала подготовить весь звук» ждёт, пока запись будет готова целиком. В режиме «Начать показ текста вместе с озвучкой» текст появится вместе с началом озвучки.',
      { interfaceCopy: false },
    ),
    [
      '#voice-source-local',
      [
        'Set up a local voice',
        'Local opens speech settings for this PC. The source status shows which voice Capri actually uses.',
      ],
      [
        'Настрой локальную озвучку',
        'Кнопка «Локально» открывает настройки озвучки на этом ПК. Активный источник указан выше.',
      ],
    ],
    [
      '#voice-use-local',
      [
        'Switch back to local voice',
        'Use local voice turns off the external voice connection and returns to the selected local voice.',
      ],
      [
        'Вернись к локальной озвучке',
        'Эта кнопка отключает облачную озвучку и возвращает выбранный локальный голос.',
      ],
    ],
    [
      '#language-speech',
      [
        'Choose the speech language',
        'Automatic follows the conversation language. Text replies only silences speech. Choose a specific language if your voice supports it, then apply.',
      ],
      [
        'Выбери язык озвучки',
        'Автоматический режим следует языку диалога. «Только текст» отключает голос. Можно выбрать поддерживаемый языковой пакет и нажать «Применить».',
      ],
      {
        help: '#language-speech-controls > .settings-actions:last-child button',
      },
    ],
    [
      '#language-install-speech',
      [
        'Install the missing voice',
        'Install downloads the voice for the selected speech language. In the Voice unavailable warning, Characters opens voice pack management and Spoken replies opens voice setup.',
      ],
      [
        'Установи недостающий голос',
        'Кнопка «Установить» скачивает голос для выбранного языка. В предупреждении «Голос недоступен» кнопка «Персонажи» открывает управление голосовыми пакетами, а «Озвучка ответов» — настройки голоса.',
      ],
      {
        help: '#language-install-details > summary, #language-install-cancel, #language-install-report',
      },
    ],
    [
      '#spoken-device-voice',
      [
        'Choose where the voice model runs',
        'Choose an available device for local speech, then save and restart CapriCore. If the saved GPU is incompatible with the active voice engine, speech uses Automatic and keeps the saved selection. Local · CPU or Local · GPU shows the device in use after the voice starts.',
      ],
      [
        'Выбери устройство для голоса',
        'Выбери доступное устройство для локальной озвучки, сохрани изменения и перезапусти CapriCore. Если выбранная видеокарта несовместима с текущим движком, озвучка запускается в режиме «Автоматически». Сохранённый выбор остаётся в настройках. После запуска строка «Локально · CPU» или «Локально · GPU» показывает используемое устройство.',
      ],
      { help: '#spoken-device-refresh, #spoken-device-apply' },
    ],
    [
      '#voice-model-language',
      [
        'Filter voices by language',
        'Choose the intended speech language to see the compatible Hugging Face voices.',
      ],
      [
        'Отфильтруй голоса по языку',
        'Выбери язык озвучки, чтобы увидеть совместимые голосовые модели Hugging Face.',
      ],
    ],
    [
      '#voice-model-choice',
      [
        'Choose a local voice model',
        'Choose a voice from the list for the selected language. Its source, disk size and installation status appear below.',
      ],
      [
        'Выбери локальную голосовую модель',
        'Выбери голос для нужного языка. Под списком указаны источник, размер и статус установки.',
      ],
    ],
    [
      '#voice-model-details',
      [
        'Check voice hardware requirements',
        'The processor (CPU) can run supported voices. A compatible graphics card (GPU) may make speech faster. Breeze uses Vulkan for graphics acceleration. Qwen uses CUDA on NVIDIA cards or ROCm on supported AMD cards when the required software is installed.',
      ],
      [
        'Проверь требования к оборудованию',
        'Поддерживаемые голоса могут работать на процессоре (CPU). Совместимая видеокарта (GPU) может ускорить озвучку. Breeze ускоряется через Vulkan. Для Qwen нужно установить CUDA на компьютере с NVIDIA или ROCm на компьютере с совместимой AMD.',
      ],
      {
        help: '#voice-model-rocm, #voice-model-cpu-alternative',
      },
    ],
    [
      '#voice-model-cuda-help',
      [
        'Enable NVIDIA acceleration for Russian Qwen',
        'For a local Qwen voice, choose your NVIDIA card under Voice model device. If Install NVIDIA acceleration appears, select it. You can close Settings while installation runs. Leave CapriCore open and return to check progress.',
      ],
      [
        'Включи ускорение озвучки на NVIDIA',
        'Для локального голоса Qwen выбери видеокарту NVIDIA в списке устройств озвучки. Если появилась кнопка «Установить ускорение NVIDIA», нажми её. Пока идёт установка, окно настроек можно закрыть. Оставь CapriCore открытой и вернись, чтобы проверить прогресс.',
      ],
      { help: '#voice-model-cuda' },
    ],
    [
      '#voice-model-install',
      [
        'Download a voice',
        'Download the chosen model first. Cancel download interrupts preparation of that model.',
      ],
      ['Скачай голос', 'Сначала скачай выбранный голос. Кнопка отмены прерывает его подготовку.'],
      {
        help: '#voice-model-install-cancel',
      },
    ],
    [
      '#voice-model-select',
      [
        'Use a downloaded voice',
        'Use this voice model activates the downloaded voice. Try a short reply after selecting it.',
      ],
      [
        'Включи скачанный голос',
        '«Использовать эту модель голоса» включает скачанный голос. Проверь его на коротком ответе.',
      ],
    ],
    [
      '#voice-model-breeze-import',
      [
        'Set up a Breeze voice',
        'Select Breeze for English or Mandarin. Read and accept the license before downloading. If you have a compatible .breeze voice profile, you can import it here. Select Use this voice model after installation.',
      ],
      [
        'Настрой голос Breeze',
        'Выбери Breeze для английского или китайского. Прочитай и прими лицензию перед скачиванием. Если у тебя есть совместимый профиль голоса .breeze, его можно импортировать здесь. После установки нажми «Использовать эту модель голоса».',
      ],
      {
        help: '#voice-model-breeze-license, #voice-model-breeze-accept',
      },
    ],
    [
      '#voice-model-import',
      [
        'Choose recordings for voice training',
        'Choose recordings you have permission to use. Use separate takes and keep clips from the same scene together. Review transcripts before importing.',
      ],
      [
        'Выбери записи для обучения голоса',
        'Выбери записи, на использование которых у тебя есть разрешение. Бери отдельные дубли, а клипы одной сцены храни вместе. Перед импортом сверь расшифровки.',
      ],
    ],
    [
      '#voice-model-recording-reference',
      [
        'Review recordings and choose a reference',
        'Check each clip’s words and select a clear, neutral reference. Import reviewed recordings saves the set for later. Import and train starts training immediately.',
      ],
      [
        'Проверь записи и выбери образец',
        'Сверь текст с каждым клипом и выбери чистый образец с нейтральной интонацией. Можно сохранить проверенные записи или сразу запустить обучение.',
      ],
      {
        help: '#voice-model-recording-list :is(textarea, button), #voice-model-approve, #voice-model-approve-train, #voice-model-discard',
      },
    ],
    [
      '#voice-model-train',
      [
        'Train the local voice',
        'Start training on the reviewed recordings. It runs on this PC and can be stopped with Cancel training.',
      ],
      [
        'Обучи локальный голос',
        'Запусти обучение на проверенных записях. Оно идёт на этом ПК. При необходимости нажми «Отменить обучение».',
      ],
      {
        help: '#voice-model-cancel',
      },
    ],
    [
      '#voice-model-preview',
      [
        'Check and apply the trained voice',
        'Listen to the result. Apply trained voice selects it for future speech.',
      ],
      [
        'Послушай и включи обученный голос',
        'Прослушай результат. Кнопка применения включает новый голос для следующих ответов.',
      ],
      {
        help: '#voice-model-apply',
      },
    ],
    [
      '#voice-source-api',
      [
        'Open the cloud voice settings',
        'Voice API opens the external speech settings. Cloud speech uses its own provider and connection.',
      ],
      [
        'Открой настройки облачной озвучки',
        'Вкладка «API голоса» открывает настройки внешней озвучки. Для неё используется отдельное подключение к провайдеру.',
      ],
    ],
    [
      '#tts-api-provider',
      [
        'Choose the voice provider',
        'Choose your speech service. For another OpenAI-compatible provider, use its API endpoint and credentials.',
      ],
      [
        'Выбери провайдера озвучки',
        'Выбери голосовой сервис. Для другого OpenAI-совместимого провайдера используй его адрес API и ключ.',
      ],
    ],
    [
      '#tts-api-key',
      [
        'Enter the provider’s voice API key',
        'Create a voice API key with the provider and paste it here. A ChatGPT sign-in and a voice API key are separate.',
      ],
      [
        'Введи ключ голосового API',
        'Создай голосовой API-ключ у провайдера и вставь его сюда. Вход в ChatGPT и голосовой API подключаются отдельно.',
      ],
    ],
    [
      '#tts-api-model',
      [
        'Enter the voice model ID',
        'Copy the exact model ID from the voice provider. The choice must support the selected voice.',
      ],
      [
        'Укажи ID модели озвучки',
        'Скопируй точный ID модели у голосового провайдера. Модель должна поддерживать выбранный голос.',
      ],
    ],
    [
      '#tts-api-voice',
      [
        'Enter the voice name or ID',
        'Use the name or ID listed by your provider. Try the connection to hear how this voice sounds.',
      ],
      [
        'Укажи имя или ID голоса',
        'Введи имя или ID из списка провайдера. Проверка подключения позволит услышать этот голос.',
      ],
    ],
    [
      '#tts-api-url',
      [
        'Enter the server address',
        'For compatible services, enter the base API URL from the provider’s documentation.',
      ],
      [
        'Укажи адрес сервера',
        'Для совместимого сервиса возьми базовый URL API из документации провайдера.',
      ],
    ],
    [
      '#tts-api-save',
      [
        'Test the saved voice connection',
        'Apply changes at the top of Settings first, then test the connection. Testing plays a short sample and may use provider credit.',
      ],
      [
        'Проверь сохранённое подключение',
        'Сначала нажми «Применить изменения» вверху настроек, затем проверь соединение. Тест воспроизводит короткий образец и может расходовать баланс провайдера.',
      ],
    ],
    [
      '#tts-api-enabled',
      [
        'Enable cloud speech',
        'After a successful test, turn on Use cloud voice and apply the change. The voice request contains the text Capri will speak.',
      ],
      [
        'Включи облачную озвучку',
        'После успешного теста включи облачный голос и примени изменение. В голосовой запрос попадает только текст для озвучки.',
      ],
    ],
    [
      '#tts-api-remove',
      [
        'Remove the voice connection',
        'Remove the saved service when you no longer want to use its voice.',
      ],
      [
        'Удали голосовое подключение',
        'Удали сохранённое подключение, если перестал пользоваться этим голосовым сервисом.',
      ],
    ],
    [
      '#voice-effects-enabled',
      [
        'Turn on voice effects',
        'Voice effects change playback of Capri’s spoken replies. Enable them to hear the processing.',
      ],
      [
        'Включи эффекты голоса',
        'Эффекты меняют звучание ответов Капри. Включи обработку, чтобы услышать результат.',
      ],
    ],
    [
      '#voice-effects-preset',
      [
        'Choose an effect preset',
        'Choose a ready-made sound, then adjust individual sliders if you want to make it your own.',
      ],
      [
        'Выбери пресет эффектов',
        'Выбери готовое звучание. Затем его можно подстроить отдельными ползунками.',
      ],
    ],
    [
      '#fx-intensity',
      ['Set the effect strength', 'Intensity changes the overall strength of the processing.'],
      ['Настрой силу обработки', 'Интенсивность меняет общую силу обработки.'],
    ],
    [
      '#fx-mix',
      [
        'Blend the original and processed voice',
        'Lower Effect mix to make the original voice clearer.',
      ],
      [
        'Смешай исходный звук и эффекты',
        'Уменьши долю эффекта, чтобы лучше слышать исходный голос.',
      ],
    ],
    [
      '#fx-reverb',
      [
        'Add a room sound',
        'Reverb gives the voice a sense of space. Reduce it to keep words crisp.',
      ],
      [
        'Добавь звучание помещения',
        'Реверберация добавляет объём. Уменьши её для более чёткой речи.',
      ],
    ],
    [
      '#fx-delay',
      ['Add a short echo', 'Short delay adds a faint repeat after each sound.'],
      ['Добавь короткое эхо', 'Задержка добавляет тихий повтор за звуком.'],
    ],
    [
      '#fx-filter',
      ['Shape the radio sound', 'Radio filtering narrows the tone like a radio transmission.'],
      ['Настрой радиофильтр', 'Радиофильтр сужает тембр до звучания радиопередачи.'],
    ],
    [
      '#fx-glitch',
      [
        'Control voice glitch frequency',
        'Raise this setting to hear more electronic interruptions in the voice.',
      ],
      [
        'Выбери частоту голосовых глитчей',
        'Увеличь значение, если хочешь чаще слышать электронные перебои.',
      ],
    ],
    [
      '#fx-electronicMix',
      [
        'Blend in a synthetic layer',
        'Raise the blend to make the electronic layer more prominent.',
      ],
      ['Подмешай электронный слой', 'Увеличь долю, чтобы электронный слой звучал заметнее.'],
    ],
    [
      '#fx-carrierHz',
      [
        'Tune the electronic layer',
        'The carrier frequency changes the pitch of the synthetic layer.',
      ],
      ['Настрой частоту электронного слоя', 'Несущая определяет высоту электронного слоя.'],
    ],
    [
      '#voice-effects-reset',
      ['Reset the voice effects', 'Reset to clean restores the clean effect settings.'],
      ['Сбрось эффекты голоса', 'Сброс возвращает настройки чистого звучания.'],
    ],
    [
      '#voice-effects-preview',
      [
        'Listen to the voice',
        'The preview uses the current voice and effect settings. If it is silent, check the source, language and Audio output.',
      ],
      [
        'Послушай голос',
        'Предпросмотр использует текущий голос и эффекты. Если звука нет, проверь источник, язык и устройство вывода во вкладке «Аудио».',
      ],
    ],
  ],
  reasoning: [
    [
      '#skill-show-composer',
      [
        'Use Deep thinking when you need it',
        'Enable the skill in the sidebar. Show its button in the message bar to turn it on for requests that need more reasoning.',
      ],
      [
        'Включай глубокое размышление по ситуации',
        'Включи навык в боковой панели. Покажи кнопку в строке ввода, чтобы включать размышление для сложных запросов.',
      ],
    ],
    [
      '#reasoning-effort',
      [
        'Balance depth and response time',
        'Start with Low. Try Medium or High for a problem that requires more steps. A compatible model may take longer or use more of your API allowance at higher settings.',
      ],
      [
        'Выбери глубину размышлений',
        'Начни с низкого уровня. Попробуй средний или высокий для задач с несколькими шагами. На высоких уровнях совместимая модель может отвечать дольше и тратить больше лимита запросов к сервису.',
      ],
    ],
  ],
  'web-search': [
    [
      '#web-search-engine',
      [
        'Choose the search engine',
        'DuckDuckGo searches the broader web. Wikipedia searches encyclopedia articles. Keenable searches the web through its own service. The search service receives the query. Keenable logs queries under its default policy with or without an API key. Zero-data retention requires an Enterprise agreement.',
      ],
      [
        'Выбери поисковик',
        'DuckDuckGo ищет по разным сайтам, Wikipedia — по энциклопедическим статьям. Keenable ищет в интернете через собственный сервис. Поисковая служба получает текст запроса. Keenable по умолчанию сохраняет запросы с ключом API и без него. Для поиска без хранения данных нужно корпоративное соглашение.',
      ],
    ],
    [
      '#web-search-sort',
      [
        'Choose the result order',
        'Relevance puts likely matches first. Title (A–Z) sorts result titles alphabetically.',
      ],
      [
        'Выбери порядок результатов',
        'По релевантности сначала показываются наиболее подходящие страницы. Вариант «По заголовку» сортирует их по алфавиту.',
      ],
    ],
    [
      '#web-search-domains',
      [
        'Filter the sites in search results',
        'Enter site names such as example.org, separated by commas. Leave the field empty to search across all sites. If the results are empty, add more sites or clear the filter.',
      ],
      [
        'Отфильтруй сайты в выдаче',
        'Введи имена сайтов, например example.org, через запятую. Пустое поле позволяет искать по всем сайтам. Если результатов нет, добавь больше сайтов или очисти фильтр.',
      ],
    ],
    [
      '#web-search-exclude',
      [
        'Exclude domains instead of keeping them',
        'Enable this to omit listed sites. With it off, only the listed sites are kept.',
      ],
      [
        'Исключи перечисленные домены',
        'Переключатель убирает перечисленные сайты из выдачи. Когда он выключен, остаются только перечисленные сайты.',
      ],
    ],
    [
      '#web-search-save',
      [
        'Save and test the search settings',
        'Save the settings, then try a concrete query. If the result is empty, widen the filter or switch engines.',
      ],
      [
        'Сохрани и проверь поиск',
        'Сохрани настройки и попробуй конкретный запрос. Если выдача пустая, расширь фильтр или смени поисковик.',
      ],
    ],
  ],
};

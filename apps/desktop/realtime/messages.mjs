// SPDX-License-Identifier: GPL-3.0-only
// Never substitute native exceptions, window contents or a spoken utterance in
// an error. These short messages are also visible on the click-through overlay.
const messages = {
  noRecall: [
    'I have no recent navigation or screen request to repeat.',
    'Нет недавней команды навигации или вопроса об экране, который я могу повторить.',
  ],
  taskTimeout: [
    'This task took too long. I stopped the remaining steps. Check what changed before trying again.',
    'Задача заняла слишком много времени. Оставшиеся шаги остановлены. Перед повтором проверь, что успело измениться.',
  ],
  calculationFailed: [
    'I couldn’t evaluate that expression. Check the numbers and the operation.',
    'Не получилось вычислить выражение. Проверь числа и знак операции.',
  ],
  alreadySet: ['That option is already set as requested.', 'Уже выставлено нужное значение.'],
  queueExpired: [
    'I stopped the queued actions because they were falling behind. Please repeat your last request.',
    'Команды не успевали выполняться. Я остановил очередь. Повтори последнюю просьбу.',
  ],
  connecting: ['Starting voice control…', 'Запускаю голосовое управление…'],
  desktop: ['Active window', 'Активное окно'],
  launchRequested: ['Launch requested. Still listening.', 'Запуск запрошен. Продолжаю слушать.'],
  notMaximized: [
    'The app is in front, but I couldn’t verify that it maximized.',
    'Приложение на переднем плане, но я не смогла проверить, развернулось ли окно.',
  ],
  notFocused: [
    'The app opened in the background. Bring it to the front to control it.',
    'Приложение открылось в фоне. Выведи его на передний план для управления.',
  ],
  needWindow: [
    'Bring an app to the front and repeat. Still listening.',
    'Открой приложение на переднем плане и повтори. Я продолжаю слушать.',
  ],
  micUnavailable: [
    'The microphone did not start. Check voice input, the installed recognition model and microphone access in Windows.',
    'Не удалось запустить микрофон. Проверь голосовой ввод, наличие модели распознавания и доступ к микрофону в Windows.',
  ],
  mixed: [
    'Stop system audio input before voice control. Only microphone speech can control the desktop.',
    'Отключи передачу системного звука в голосовой ввод. Управление принимает команды только с микрофона.',
  ],
  noSpeech: [
    'I couldn’t make that out. Please repeat.',
    'Не удалось разобрать команду. Повтори, пожалуйста.',
  ],
  chooseApp: [
    'Several apps or windows match. Say the exact name.',
    'Подходят несколько приложений или окон. Назови точнее.',
  ],
  missingApp: [
    'I couldn’t find this app. Try its full name.',
    'Не удалось найти приложение. Попробуй его полное название.',
  ],
  mailRequested: [
    'No local mail app found. Sent Gmail to your browser.',
    'Не нашёл почтового клиента. Передал браузеру ссылку на Gmail.',
  ],
  navigationRequested: ['Sent the link to your browser.', 'Передал ссылку браузеру.'],
  missingAction: [
    'I heard a name. Say the action and the name together, like “Close Calculator”.',
    'Слышу название. Скажи действие и название вместе, например «Закрой калькулятор».',
  ],
  siteClarify: [
    'Please say “Open the website” followed by the address, for example “Open the website example dot com”.',
    'Скажи «Открой сайт», а затем адрес. Например, «Открой сайт example точка com».',
  ],
  plannerUnavailable: [
    'The planner did not respond. Short commands still work.',
    'Планировщик не ответил. Короткие команды по-прежнему работают.',
  ],
  modelAccess: [
    'Check sign-in and access to the selected model. Short commands still work.',
    'Проверь вход в аккаунт или ключ и доступ к выбранной модели. Короткие команды доступны.',
  ],
  modelMissing: [
    'Check the model ID and server address. Short commands still work.',
    'Проверь название модели и адрес сервера. Короткие команды доступны.',
  ],
  modelBusy: [
    'The model reached a request limit. Try later or use a short command.',
    'Достигнут лимит запросов к модели. Повтори позже или дай короткую команду.',
  ],
  modelInvalid: [
    'I couldn’t interpret the model’s reply. No action was taken. Please rephrase.',
    'Не удалось разобрать ответ модели. Действие не выполнялось. Попробуй сказать иначе.',
  ],
  plannerOnly: [
    'Set up a language model for complex tasks. Short commands still work.',
    'Для сложных задач нужна языковая модель. Короткие команды доступны.',
  ],
  starting: ['Connecting to the selected window…', 'Подключаюсь к выбранному окну…'],
  listening: ['Listening for a command…', 'Слушаю команду…'],
  ready: ['Ready. Send a command here.', 'Готово. Введи команду здесь.'],
  spoken: [
    'Listening without a wake word. Say “stop” or press Esc to finish.',
    'Слушаю без обращения по имени. Чтобы закончить, скажи «стоп» или нажми Esc.',
  ],
  guide: [
    'I’ll show you where to click. You stay in control.',
    'Покажу, куда нажать. Все действия ты выполняешь сам.',
  ],
  thinking: ['Looking for the next step…', 'Ищу следующий шаг…'],
  switching: ['Switching to your new command…', 'Перехожу к новой команде…'],
  observing: ['Checking the window…', 'Проверяю окно…'],
  acting: ['Performing one action…', 'Выполняю одно действие…'],
  scrolling: [
    'Scrolling. Say “stop scrolling” or press Esc to finish.',
    'Прокручиваю. Скажи «останови прокрутку» или нажми Esc для выхода.',
  ],
  halted: ['Scrolling stopped.', 'Прокрутка остановлена.'],
  verifying: ['Checking the result…', 'Проверяю результат…'],
  paused: [
    'Observation paused. Use Resume or say “start listening” if voice is on.',
    'Наблюдение приостановлено. Нажми «Продолжить» или скажи «продолжай», если микрофон включён.',
  ],
  interrupted: [
    'The focus or pointer changed. Check the result.',
    'Изменился фокус окна или положение мыши. Проверь результат.',
  ],
  focusChanged: [
    'The app accepted the action and focus changed. Select the new window to continue.',
    'Приложение приняло команду, фокус изменился. Для продолжения выбери новое окно.',
  ],
  stopped: ['Control stopped.', 'Управление остановлено.'],
  cancelled: ['Action cancelled.', 'Действие отменено.'],
  disabled: [
    'Enable Computer control, Application access and Full computer access first.',
    'Включи управление компьютером, доступ к приложениям и полный доступ к компьютеру.',
  ],
  unavailable: [
    'Realtime control currently requires Windows.',
    'Управление в реальном времени пока доступно в Windows.',
  ],
  busy: ['Finish the other task before starting control.', 'Сначала заверши другую задачу.'],
  list: [
    'Could not read the open windows. Restore the window and refresh the list.',
    'Не удалось получить список окон. Разверни нужное окно и обнови список.',
  ],
  stale: [
    'The window changed. Refresh the list and select it again.',
    'Окно изменилось. Обнови список и выбери его снова.',
  ],
  mic: [
    'Turn on voice input first. Wait for silence and use your microphone only.',
    'Сначала включи голосовой ввод. Дождись тишины и выбери только микрофон.',
  ],
  micLost: [
    'Voice input stopped or changed. Control stopped too.',
    'Голосовой ввод выключен или изменился. Управление остановлено.',
  ],
  micStalled: [
    'No audio is arriving. Check the microphone, then start voice control again.',
    'Нет данных с микрофона. Проверь подключение и снова запусти голосовое управление.',
  ],
  escape: [
    'Esc or the visible indicator was unavailable. Control did not start.',
    'Не удалось включить остановку по Esc или показать индикатор. Управление не началось.',
  ],
  hidden: [
    'Control stopped. Start a new session to continue.',
    'Управление остановлено. Чтобы продолжить, запусти новый сеанс.',
  ],
  windowClosed: [
    'The selected window closed or is no longer available. Control stopped. Check the result in the app.',
    'Выбранное окно закрылось или стало недоступно. Управление остановлено. Проверь результат в приложении.',
  ],
  revoked: ['Access was revoked. Control stopped.', 'Доступ отозван. Управление остановлено.'],
  sensitive: [
    'Leave the protected field or window before continuing.',
    'Выйди из защищённого поля или окна, чтобы продолжить.',
  ],
  unknown: [
    'Use a short command or specify the exact control name.',
    'Попробуй короткую команду или укажи точное название элемента.',
  ],
  ambiguous: [
    'I need one visible control with that exact name. Try “Read this window”.',
    'Нужен один видимый элемент с таким названием. Попробуй «Прочитай окно».',
  ],
  background: [
    'That action might take focus. Use Live control with the window in front.',
    'Это действие может перехватить фокус. Выбери прямое управление и выведи окно на передний план.',
  ],
  focus: [
    'Bring the selected window to the front, then repeat the command.',
    'Выведи выбранное окно на передний план и повтори команду.',
  ],
  checked: ['Verified the change.', 'Изменение подтверждено.'],
  opened: ['The message is already open.', 'Письмо уже открыто.'],
  invoked: [
    'The app accepted the button press. Check the result.',
    'Приложение приняло нажатие. Проверь результат.',
  ],
  changed: ['The control changed. Please ask again.', 'Элемент изменился. Повтори просьбу.'],
  voiceConfirm: [
    'Say “confirm action” to proceed or give a different command.',
    'Скажи «подтверждаю действие» или дай другую команду.',
  ],
  confirm: [
    'Review the action in Settings before I continue.',
    'Проверь действие в настройках и подтверди его.',
  ],
  expired: [
    'Confirmation expired. Repeat the command if it’s still needed.',
    'Время подтверждения истекло. При необходимости повтори команду.',
  ],
  picture: [
    'Save the entire visible part of the selected window as a PNG',
    'Сохранить видимую часть выбранного окна целиком в PNG',
  ],
  movie: [
    'Record this window without sound for {seconds} s and save an MP4',
    'Записать выбранное окно без звука на {seconds} с и сохранить MP4',
  ],
  capture: ['Saving the selected window…', 'Сохраняю снимок выбранного окна…'],
  recording: [
    'Recording the selected window without sound. Esc cancels.',
    'Записываю выбранное окно без звука. Esc отменит запись.',
  ],
  duration: [
    'Choose a recording length from 1 to 30 seconds.',
    'Выбери длительность записи от 1 до 30 секунд.',
  ],
  needScreen: [
    'Enable Screen observation to save a screenshot.',
    'Чтобы сохранить снимок, включи просмотр экрана.',
  ],
  needClip: [
    'Enable Clipping and wait for its tools to be ready.',
    'Включи Clipping и дождись готовности инструментов.',
  ],
  captureFailed: [
    'Could not save this window. Check its visibility, permissions and available space.',
    'Не удалось сохранить окно. Проверь, что оно видно, есть доступ и место на диске.',
  ],
  screenshotSaved: ['Saved to Screenshots.', 'Снимок в папке снимков экрана.'],
  recordingSaved: ['Saved to your Clipping folder.', 'Запись в папке Clipping.'],
  captureMode: [
    'Only Live control can save a window. Review the source in Settings first.',
    'Для сохранения снимка или видео выбери прямое управление и проверь источник в настройках.',
  ],
  limit: [
    'Session limit reached. Start another session to continue.',
    'Достигнут лимит сеанса. Для продолжения начни новый.',
  ],
  noAction: ['I left everything as it was.', 'Оставила всё как есть.'],
  unclearDirection: [
    'Which way should I go? Say the direction and what to move, for example “previous tab” or “scroll up”.',
    'В какую сторону двигаться? Назови действие и направление, например «предыдущая вкладка» или «прокрути вверх».',
  ],
  advisor: [
    'The selected model did not return a usable suggestion. Try a short command.',
    'Модель не смогла дать подсказку. Попробуй короткую команду.',
  ],
  noTabEvidence: [
    'I couldn’t verify the answer from the visible text on these tabs. Bring the relevant part of each page into view.',
    'По видимому тексту на вкладках не удалось проверить ответ. Прокрути страницы так, чтобы нужные данные были видны.',
  ],
  advisorChanged: [
    'The selected model changed. Start again to allow this model.',
    'Выбранная модель изменилась. Чтобы разрешить её использование, начни новый сеанс.',
  ],
};
export function message(key, language) {
  return (messages[key] ?? messages.unknown)[/^ru(?:-|$)/iu.test(language) ? 1 : 0];
}
export function activityLabel(mode, voice, language) {
  const ru = /^ru(?:-|$)/iu.test(language);
  const title = {
    live: ru ? 'Прямое управление' : 'Live control',
    background: ru ? 'Фоновое управление' : 'Background control',
    guide: ru ? 'Подсказки без нажатий' : 'Guide only',
  }[mode];
  const mic = voice ? (ru ? ' · Микрофон включён' : ' · Microphone on') : '';
  return title + mic + (ru ? ' · Esc для остановки' : ' · Esc to stop');
}

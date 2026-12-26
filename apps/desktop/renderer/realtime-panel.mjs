// SPDX-License-Identifier: GPL-3.0-only
// Only the local Settings renderer can confirm a pending action.
export class RealtimePanel {
  constructor({ container, api, ui, onError, onActive }) {
    Object.assign(this, { api, ui, onError, onActive });
    const card = (this.card = document.createElement('section'));
    card.className = 'settings-card realtime-computer';
    card.id = 'realtime-computer';
    card.hidden = true;
    card.setAttribute('data-untranslated', '');
    card.innerHTML =
      '<h3 data-label="title"></h3>' +
      '<p class="settings-help" data-label="intro"></p>' +
      '<div data-part="setup">' +
      '<button type="button" class="primary" id="realtime-desktop" data-label="desktop"></button>' +
      '<p class="settings-help" id="realtime-privacy"></p>' +
      '</div>' +
      '<div data-part="session" hidden>' +
      '<strong id="realtime-name" dir="auto"></strong>' +
      '<p class="settings-help" id="realtime-scope"></p>' +
      '<div class="settings-actions"><button type="button" id="realtime-pause"></button>' +
      '<button type="button" class="danger-action" id="realtime-stop" data-label="stop"></button></div>' +
      '<div data-part="text"><label for="realtime-command" data-label="command"></label>' +
      '<div class="realtime-row"><input type="text" autocomplete="off" spellcheck="false" maxlength="8000" id="realtime-command"/>' +
      '<button type="button" id="realtime-run" data-label="run"></button></div></div>' +
      '</div>' +
      '<p role="status" id="realtime-status" aria-live="polite" dir="auto"></p>' +
      '<div data-part="review" hidden><strong data-label="review"></strong><p id="realtime-action" dir="auto"></p>' +
      '<div class="settings-actions"><button type="button" id="realtime-confirm" data-label="confirm"></button>' +
      '<button type="button" id="realtime-cancel" data-label="cancel"></button></div>' +
      '</div>' +
      '<details id="realtime-examples-list"><summary data-label="examples"></summary><p class="settings-help" id="realtime-examples"></p></details>';
    const get = (this.get = (id) => card.querySelector('#realtime-' + id));
    container.append(card);
    get('desktop').onclick = () => this.send({ op: 'desktop' });
    get('stop').onclick = () => this.act('stop');
    get('pause').onclick = () => this.act(this.state.paused ? 'resume' : 'pause');
    get('run').onclick = () => this.submit();
    get('command').onkeydown = (event) => {
      if (event.key !== 'Enter' || event.isComposing || event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      this.submit();
    };
    for (const op of ['confirm', 'cancel'])
      get(op).onclick = () => {
        const id = this.state?.confirmation?.id;
        if (id) void this.act(op, { id });
      };
  }
  async open() {
    if (this.api.realtimeComputer) await this.send({ op: 'status' });
  }
  act(op, extra) {
    if (this.state?.active) return this.send({ op, sessionId: this.state.sessionId, ...extra });
  }
  submit() {
    const field = this.get('command');
    if (!field.value.trim() || field.disabled || !this.state?.active) return;
    const text = field.value.trim();
    field.value = '';
    void this.act('command', { text });
  }
  async send(input) {
    const loading = input.op === 'desktop';
    if (loading && this.loading) return;
    if (loading) {
      this.loading = true;
      this.render();
    }
    try {
      const state = await this.api.realtimeComputer(input);
      this.update(state);
      return state;
    } catch {
      this.onError(
        this.ui.language === 'ru'
          ? 'Не удалось выполнить команду. Проверь доступ к компьютеру и голосовой ввод.'
          : 'Could not run the command. Check computer access and voice input.',
      );
    } finally {
      if (loading) {
        this.loading = false;
        this.render();
      }
    }
  }
  update(state) {
    if (!state || state.serial < this.state?.serial) return;
    const hadSession = !!this.state?.active;
    this.state = state;
    this.card.hidden = !state.available;
    if (!state.enabled || (hadSession && !state.active)) this.get('command').value = '';
    if (hadSession !== state.active) this.onActive?.(state.active);
    this.render();
  }
  access(access) {
    this.accessEnabled = access.enabled && !access.paused;
    this.render();
  }
  render() {
    const { card, state, get } = this;
    this.onRender?.();
    if (!state || !state.available) return;
    const ru = this.ui.language === 'ru';
    const t = (en, russian) => (ru ? russian : this.ui.text(en));
    const strings = {
      title: t('Realtime computer control', 'Управление в реальном времени'),
      desktop: t('Start voice control', 'Запустить голосовое управление'),
      intro: t(
        'Press Start or say “Start voice control”. Give commands without a wake word. A new command interrupts a slow task. Say “Cancel task” to keep listening or “Stop” to end the session.',
        'Нажми кнопку или скажи «Включи голосовое управление». Говори без обращения по имени. Новая команда прервёт долгую задачу. Скажи «Отмени задачу», чтобы продолжить диктовать, или «Стоп», чтобы завершить сеанс.',
      ),
      stop: t('Stop (Esc)', 'Завершить (Esc)'),
      command: t('Your command or question', 'Команда или вопрос'),
      run: t('Send', 'Передать'),
      review: t('Check this one action before continuing', 'Проверь действие перед выполнением'),
      confirm: t('Allow once', 'Разрешить один раз'),
      cancel: t('Cancel', 'Отмена'),
      examples: t('Examples and limits', 'Примеры и ограничения'),
      invoke: t('Press', 'Нажать'),
      select: t('Select', 'Выбрать'),
      toggle: t('Toggle', 'Переключить'),
      set: t('Replace the text in', 'Заменить текст в поле'),
      double: t('Move the pointer and double-click', 'Переместить курсор и дважды нажать'),
      openItem: t('Click to read the message', 'Нажать и открыть письмо'),
      screenshot: t('Screenshot', 'Снимок окна'),
      record: t('Recording', 'Видеозапись'),
    };
    for (const el of card.querySelectorAll('[data-label]')) {
      const label = strings[el.dataset.label];
      if (el.textContent !== label) el.textContent = label;
    }
    const enabled = state.enabled && this.accessEnabled !== false;
    const textCommands = state.operations?.includes('command') ?? !state.portable;
    card.querySelector('[data-part=setup]').hidden = state.active;
    card.querySelector('[data-part=session]').hidden = !state.active;
    card.querySelector('[data-part=text]').hidden = !textCommands;
    get('examples-list').hidden = !textCommands;
    get('desktop').disabled = !enabled || this.loading;
    if (state.portable)
      card.querySelector('[data-label=intro]').textContent = t(
        'Voice preview for opening, maximizing and closing apps by name. macOS needs Accessibility. Linux needs X11, wmctrl, gtk-launch and xprop. Esc stops listening.',
        'Голосовое управление окнами по имени. Например, «Открой Firefox» или «Разверни Firefox». На Mac нужен Универсальный доступ, в Linux — X11, wmctrl, gtk-launch и xprop. Esc завершает сеанс.',
      );
    const m = state.portable ? null : state.model;
    get('privacy').textContent = [
      t(
        'Uses the microphone and follows the active app even after you close Settings.',
        'Использует микрофон и следует за активным приложением даже после закрытия настроек.',
      ),
      m
        ? t('Current model', 'Текущая модель') + ' · ' + m.name + '.'
        : t(
            'Until your model is ready, only local shortcuts work.',
            'Пока модель загружается, доступны только локальные команды.',
          ),
      (!m || m.remote) &&
        t(
          'With an API model, the provider may receive spoken text and, when needed, window contents and screenshots.',
          'Если выбрана модель по API, провайдер может получить текст распознанной речи, а при необходимости — содержимое окон и снимки экрана.',
        ),
    ]
      .filter(Boolean)
      .join(' ');
    if (state.portable)
      get('privacy').textContent = t(
        'Window commands are processed locally. Say the application name. Other desktop actions are currently Windows-only.',
        'Команды для окон выполняются локально. Назови приложение. Остальные действия с рабочим столом пока доступны только в Windows.',
      );
    get('name').textContent = state.target ?? '';
    get('scope').textContent = [
      state.voice && t('Microphone on', 'Микрофон включён'),
      state.useModel && m?.name,
      state.portable
        ? get('privacy').textContent
        : t(
            'Follows the active app. You can close Settings.',
            'Следует за активным приложением. Настройки можно закрыть.',
          ),
    ]
      .filter(Boolean)
      .join(' · ');
    get('status').textContent = !enabled
      ? t(
          'Enable Computer control, Application access and Full computer access first.',
          'Включи управление компьютером, доступ к приложениям и полный доступ к компьютеру.',
        )
      : state.summary;
    get('status').hidden = !get('status').textContent;
    get('pause').textContent = state.paused ? t('Resume', 'Продолжить') : t('Pause', 'Пауза');
    get('pause').disabled =
      !state.ready || !(state.operations?.includes(state.paused ? 'resume' : 'pause') ?? true);
    get('command').disabled = get('run').disabled = !textCommands || !state.ready || state.paused;
    get('command').placeholder = t('What would you like to do?', 'Что нужно сделать?');
    const confirmation = state.confirmation;
    card.querySelector('[data-part=review]').hidden = !confirmation;
    const describe = ({ operation, desired, label, text }) => {
      const verb =
        desired === 1
          ? t('Enable', 'Включить')
          : desired === 0
            ? t('Disable', 'Выключить')
            : strings[operation];
      return verb + ' “' + label + '”' + (text ? ' → ' + text : '');
    };
    get('action').textContent = confirmation
      ? (confirmation.proposed ? t('Model suggestion', 'Предложение модели') + ' · ' : '') +
        (confirmation.fields ?? [confirmation]).map(describe).join(' · ')
      : '';
    get('examples').textContent = t(
      'Try “Go to the third tab and read the first two lines”, “What does this error mean?” or “Open the calculator and multiply 35 by 12”. You can switch apps between commands. A session lasts up to 10 minutes or 80 actions.',
      'Например, «Перейди на третью вкладку и прочитай первые две строки», «Что значит эта ошибка?» или «Открой калькулятор и умножь 35 на 12». Между командами можно менять приложения. Сеанс длится до 10 минут или 80 действий.',
    );
  }
}

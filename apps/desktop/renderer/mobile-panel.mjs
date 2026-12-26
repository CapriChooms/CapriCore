// SPDX-License-Identifier: GPL-3.0-only
const sharing = {
  actions: [
    'Таймеры, приложения, файл и снимок с подтверждением на ПК',
    'Timers, apps, file and snapshot with PC confirmation',
    'Timer, Apps, Dateien und Screenshots nach Bestätigung am PC',
  ],
  history: ['Общий диалог', 'Shared conversation', 'Gemeinsamer Chat'],
  clockAlerts: [
    'Уведомления о таймерах и напоминаниях ПК, включая текст',
    'PC timer and reminder alerts, including their text',
    'Timer und Erinnerungen vom PC mit ihrem Text',
  ],
  memory: [
    'Чтение и изменение фактов',
    'View and edit saved facts',
    'Gespeicherte Fakten lesen und bearbeiten',
  ],
  settings: [
    'Настройки и состояние ПК',
    'PC preferences and status',
    'Einstellungen und Status des PCs',
  ],
  voice: ['Озвучка ответов на ПК', 'Generate voice on PC', 'Sprachausgabe auf dem PC'],
  inference: [
    'Модель ПК для отдельного чата телефона',
    'PC model for an isolated phone chat',
    'PC-Modell für einen separaten Chat auf dem Smartphone',
  ],
};

export function createMobilePanel({ host, ui, request }) {
  const panel = document.createElement('section');
  panel.className = 'preferences-panel';
  panel.id = 'mobile-panel';
  panel.hidden = true;
  panel.innerHTML = `<h2>Mobile connection</h2>
    <div class="preferences-content">
      <section class="settings-card" id="mobile-link">
        <p id="mobile-state" role="status" aria-live="polite"></p>
        <div id="mobile-timing" hidden>
          <span id="mobile-time-label"></span><time id="mobile-time" role="timer"></time>
          <progress id="mobile-validity" aria-hidden="true" max="120" value="120"></progress>
        </div>
        <img id="mobile-qr" hidden alt="QR">
        <div id="mobile-confirm" hidden role="group" aria-labelledby="mobile-compare">
          <div aria-live="polite">
            <p id="mobile-compare"></p>
            <strong id="mobile-code"></strong>
          </div>
          <div id="mobile-buttons">
            <button type="button" class="danger-action" id="mobile-reject"></button>
            <button type="button" id="mobile-approve"></button>
          </div>
        </div>
        <button type="button" id="mobile-pair" aria-describedby="mobile-state"></button>
      </section>
      <section class="settings-card">
        <h3 id="mobile-permissions"></h3>
        <div id="mobile-presets">
          <button type="button" id="mobile-minimal"></button>
          <button type="button" id="mobile-all"></button>
        </div>
        <div id="mobile-grants" role="group" aria-labelledby="mobile-permissions"></div>
      </section>
    </div>`;
  host.append(panel);
  const get = (id) => panel.querySelector('#' + id);
  const t = (ru, en, de) =>
    ui.language === 'ru' ? ru : ui.language === 'de' && de ? de : ui.text(en);
  const pair = get('mobile-pair');
  const qr = get('mobile-qr');
  const confirm = get('mobile-confirm');
  const approve = get('mobile-approve');
  const reject = get('mobile-reject');
  const minimal = get('mobile-minimal');
  const all = get('mobile-all');
  const timing = get('mobile-timing');
  const toggles = Object.entries(sharing).map(([key, labels]) => {
    const row = document.createElement('label');
    row.className = 'general-toggle';
    row.innerHTML =
      '<input type="checkbox" role="switch"><span></span><span class="general-switch-track" aria-hidden="true"></span>';
    get('mobile-grants').append(row);
    const input = row.querySelector('input');
    input.value = key;
    input.checked = true;
    return { input, labels, label: row.querySelector('span') };
  });

  let enabled = false;
  let state = {};
  let sequence = 0;
  let stopping = false;
  let answering;
  let revision = 0;
  let qrImageId;
  const busy = () => state.opening || state.active;
  let tick;

  function showTime() {
    clearTimeout(tick);
    timing.hidden =
      !state.active || !Number.isSafeInteger(state.deadline) || panel.hidden || document.hidden;
    if (timing.hidden) return;
    const seconds = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
    const paired = state.paired;
    get('mobile-time-label').textContent = paired
      ? t('До конца сеанса', 'Session remaining', 'Verbleibende Sitzung')
      : t('Код действует ещё', 'Code expires in', 'Code gültig für');
    const digits = (n) => String(n).padStart(2, '0');
    get('mobile-time').textContent =
      (paired ? Math.floor(seconds / 3600) + ':' : '') +
      digits(Math.floor(seconds / 60) % 60) +
      ':' +
      digits(seconds % 60);
    const bar = get('mobile-validity');
    bar.hidden = paired;
    bar.value = seconds;
    if (seconds > 0) tick = setTimeout(showTime, 1000);
    else {
      qr.hidden = true;
      approve.disabled = reject.disabled = true;
    }
  }
  function showPresetState() {
    const count = toggles.filter(({ input }) => input.checked).length;
    minimal.setAttribute('aria-pressed', String(count === 0));
    all.setAttribute('aria-pressed', String(count === toggles.length));
  }
  function preset(value) {
    if (busy() || !enabled || !request) return;
    for (const { input } of toggles) input.checked = value;
    showPresetState();
  }
  minimal.onclick = () => preset(false);
  all.onclick = () => preset(true);
  get('mobile-grants').addEventListener('change', showPresetState);
  document.addEventListener('visibilitychange', showTime);

  function render() {
    const disabled = !enabled || !request;
    const scanning = state.active && !state.paired;
    const pending = scanning && state.challenge && /^\d{6}$/.test(state.code);
    const image = scanning ? state.qr : undefined;
    qr.hidden = !image;
    if (qrImageId !== image?.id) {
      const previous = qr.getAttribute('src');
      if (image) qr.src = URL.createObjectURL(new Blob([image.png], { type: 'image/png' }));
      else qr.removeAttribute('src');
      if (previous) URL.revokeObjectURL(previous);
      qrImageId = image?.id;
    }
    qr.alt = t(
      'QR-код для подключения телефона',
      'Phone pairing QR code',
      'QR-Code für die Kopplung',
    );
    confirm.hidden = !pending;
    get('mobile-code').textContent = pending ? state.code : '';
    get('mobile-compare').textContent = t(
      'Код на вашем телефоне совпадает?',
      'Does this code match the one on your phone?',
      'Stimmt der Code mit dem auf deinem Smartphone überein?',
    );
    approve.textContent = t('Разрешить', 'Allow', 'Zulassen');
    reject.textContent = t('Отклонить', 'Reject', 'Ablehnen');
    approve.disabled = reject.disabled =
      disabled || !pending || stopping || answering === state.challenge;
    get('mobile-permissions').textContent = t(
      'Доступ на время сеанса',
      'Session permissions',
      'Sitzungsberechtigungen',
    );
    get('mobile-presets').hidden = Boolean(busy());
    minimal.textContent = t('Только отдельный чат', 'Isolated chat only', 'Nur separater Chat');
    all.textContent = t('Все разрешения', 'All permissions', 'Alle Berechtigungen');
    minimal.disabled = all.disabled = disabled || busy();
    showPresetState();
    for (const { input, label, labels } of toggles) {
      input.disabled = disabled || busy();
      label.textContent = t(...labels);
    }
    pair.disabled = disabled || stopping;
    pair.hidden = Boolean(pending);
    pair.classList.toggle('danger-action', Boolean(busy()));
    pair.textContent =
      state.opening || scanning
        ? t('Отменить подключение', 'Cancel connection', 'Verbindung abbrechen')
        : state.active
          ? t('Завершить сеанс', 'End session', 'Sitzung beenden')
          : t('Показать QR-код', 'Show QR code', 'QR-Code anzeigen');
    const messages = {
      'mobile-stop': t(
        'Выключите навык, чтобы завершить сеанс.',
        'Turn off the skill to end this session.',
        'Schalte die Fähigkeit aus, um diese Sitzung zu beenden.',
      ),
      'mobile-route': t(
        'Не удалось подключиться к capri-core.com. Проверьте интернет и повторите попытку.',
        'Could not reach capri-core.com. Check your Internet connection and try again.',
        'capri-core.com ist nicht erreichbar. Prüfe deine Internetverbindung und versuche es erneut.',
      ),
    };
    const status = get('mobile-state');
    status.textContent = !request
      ? t(
          'Подключение недоступно в этой сборке.',
          'Mobile connection is unavailable in this build.',
          'Diese Version unterstützt keine Verbindung mit dem Smartphone.',
        )
      : !enabled
        ? t(
            'Включите навык переключателем рядом с его названием в списке слева.',
            'Turn on the switch beside Mobile connection in the skills list.',
            'Aktiviere „Handy verbinden“ links in der Liste der Fähigkeiten.',
          )
        : state.problem
          ? (messages[state.problem] ??
            t(
              'Не удалось открыть сеанс. Проверьте сеть.',
              'Could not open session. Check the network.',
              'Sitzung konnte nicht gestartet werden. Prüfe das Netzwerk.',
            ))
          : state.opening
            ? t('Подготовка подключения…', 'Preparing connection…', 'Verbindung wird vorbereitet…')
            : state.reconnecting
              ? t(
                  'Восстанавливаем связь с capri-core.com…',
                  'Reconnecting to capri-core.com…',
                  'Verbinde erneut mit capri-core.com…',
                )
              : state.paired
                ? t('Телефон подключён', 'Phone connected', 'Smartphone verbunden')
                : pending
                  ? ''
                  : scanning
                    ? t(
                        'В приложении откройте «Устройства» и отсканируйте код.',
                        'Open Devices on your phone and scan the code.',
                        'Öffne „Geräte“ auf dem Smartphone und scanne den Code.',
                      )
                    : t(
                        'capri-core.com · Выберите доступ перед созданием QR-кода. Сеанс действует до отключения или выхода из CapriCore на ПК.',
                        'capri-core.com · Choose permissions before showing the QR code. Access lasts until you disconnect or quit CapriCore on the PC.',
                        'capri-core.com · Wähle die Berechtigungen, bevor du den QR-Code anzeigst. Der Zugriff endet beim Trennen oder Beenden von CapriCore auf dem PC.',
                      );
    status.hidden = !status.textContent;
    showTime();
  }

  function show(next) {
    const incoming =
      (next.challenge && next.challenge !== state.challenge) || (next.qr && !state.qr);
    // Idle status has no grants. Never overwrite the owner's choices on refresh.
    if (next.active || next.opening) {
      for (const { input } of toggles) input.checked = next.grants?.includes(input.value) ?? false;
    } else if (!enabled) {
      for (const { input } of toggles) input.checked = true;
    }
    state = next;
    render();
    if (incoming && !panel.hidden) get('mobile-link').scrollIntoView({ block: 'nearest' });
  }

  async function control(action) {
    if (!enabled || !request) return;
    const token = ++sequence;
    const before = revision;
    const grants = toggles.filter(({ input }) => input.checked).map(({ input }) => input.value);
    stopping = action === 'stop';
    const deciding = action === 'approve' || action === 'reject';
    answering = deciding ? state.challenge : undefined;
    if (action === 'start') show({ opening: true, grants });
    else render();
    try {
      const result = await request(action, grants, answering);
      if (token === sequence && (revision === before || (result.problem && !busy()))) show(result);
    } catch {
      if (token === sequence && action !== 'status' && revision === before)
        show(
          action === 'stop' || deciding
            ? { ...state, problem: 'mobile-stop' }
            : { problem: 'mobile-start' },
        );
    } finally {
      if (token === sequence) {
        stopping = false;
        answering = undefined;
        render();
      }
    }
  }

  pair.onclick = () => control(busy() ? 'stop' : 'start');
  reject.onclick = () => control('reject');
  approve.onclick = () => control('approve');
  render();
  return {
    render,
    open: () => control('status'),
    setEnabled(value) {
      if (enabled === value) return;
      enabled = value;
      sequence++;
      stopping = false;
      show({});
      if (enabled && !panel.hidden) void control('status');
    },
    changed(value) {
      if (!enabled) return;
      revision++;
      show(value);
    },
  };
}

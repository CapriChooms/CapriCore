// SPDX-License-Identifier: GPL-3.0-only
import {
  clipDefaults,
  clipVolumeDb,
  clipVolumePercent,
  clipVolumeText,
  maxClipDb,
  silentDb,
  codecs,
  rates,
  sizes,
  bitrates,
  bufferBytes,
  bufferLimit,
  memoryLimit,
} from '../../../packages/skills/src/clipping/settings.mjs';
import { clippingMessage } from './clipping-copy.mjs';
import { createClipLibrary } from './clip-library.mjs';

export function createClippingPanel({ host, ui, request, onDraftChange, confirm }) {
  const panel = document.createElement('section');
  panel.className = 'preferences-panel';
  panel.id = 'clipping-panel';
  panel.hidden = true;
  panel.innerHTML = `<h2>Clipping</h2>
  <div class="preferences-content" data-untranslated>
    <section class="settings-card">
      <p role="status" id="clipping-status" aria-live="polite"></p>
      <progress id="clipping-progress" aria-labelledby="clipping-status" hidden></progress>
      <div class="clipping-actions">
        <button type="button" id="clipping-start"></button>
        <button type="button" id="clipping-stop"></button>
        <button type="button" id="clipping-save"></button>
        <button type="button" id="clipping-trim" hidden></button>
        <button type="button" id="clipping-record"></button>
        <button type="button" id="clipping-stop-recording"></button>
      </div>
      <p id="clipping-guide"></p>
    </section>
    <section class="settings-card clipping-capture-settings">
      <label for="clipping-display"></label><select id="clipping-display"></select>
      <button type="button" id="clipping-refresh"></button>
      <label for="clipping-seconds"></label>
      <input id="clipping-seconds" type="range" min="15" max="600" step="15" value="60" list="clipping-steps">
      <datalist id="clipping-steps"></datalist>
      <div class="clipping-dots" aria-hidden="true"></div>
      <div class="clipping-scale"><span>0:15</span><span>5:00</span><span>10:00</span></div>
      <div class="clipping-pair">
        <div><label for="clipping-fps"></label><select id="clipping-fps"></select></div>
        <div><label for="clipping-height"></label><select id="clipping-height"></select></div>
      </div>
      <label for="clipping-codec"></label><select id="clipping-codec"></select>
      <label for="clipping-mbps"></label><input id="clipping-mbps" type="range" min="1" max="30" value="8">
      <label><input id="clipping-auto" type="checkbox" checked><span></span></label>
      <p id="clipping-estimate"></p>
      <label><input type="checkbox" id="clipping-disk"><span></span></label>
    </section>
    <section class="settings-card clipping-capture-settings">
      <label for="clipping-system"></label><select id="clipping-system"></select>
      <label for="clipping-system-volume"></label>
      <input id="clipping-system-volume" type="range" min="${silentDb}" max="${maxClipDb}" step="0.1" value="0" list="clipping-unity">
      <datalist id="clipping-unity"><option value="0"></option></datalist>
      <label for="clipping-microphone"></label><select id="clipping-microphone"></select>
      <label for="clipping-microphone-volume"></label>
      <input id="clipping-microphone-volume" type="range" min="${silentDb}" max="${maxClipDb}" step="0.1" value="0" list="clipping-unity">
      <label for="clipping-split"></label><select id="clipping-split"></select>
      <p id="clipping-audio"></p>
    </section>
    <section class="settings-card" aria-labelledby="clipping-output-title">
      <h3 id="clipping-output-title"></h3>
      <p id="clipping-output-path"></p>
      <div class="clipping-actions">
        <button type="button" id="clipping-choose-folder"></button>
        <button type="button" id="clipping-folder"></button>
        <button type="button" id="clipping-reset-folder"></button>
      </div>
    </section>
    <section class="settings-card" aria-labelledby="clipping-shortcuts-title">
      <h3 id="clipping-shortcuts-title"></h3>
      <p id="clipping-shortcuts-guide"></p>
      <label for="clipping-key-toggle-replay"></label>
      <input id="clipping-key-toggle-replay" type="text" spellcheck="false" autocomplete="off" dir="ltr">
      <label for="clipping-key-save-clip"></label>
      <input id="clipping-key-save-clip" type="text" spellcheck="false" autocomplete="off" dir="ltr">
      <label for="clipping-key-toggle-recording"></label>
      <input id="clipping-key-toggle-recording" type="text" spellcheck="false" autocomplete="off" dir="ltr">
      <ol id="clipping-shortcut-list"></ol>
      <div class="clipping-actions">
        <button type="button" id="clipping-add-shortcut"></button>
      </div>
      <p role="status" id="clipping-shortcut-status" aria-live="polite"></p>
    </section>
  </div>`;
  host.append(panel);
  const library = createClipLibrary(panel, ui, request, confirm);
  const el = (key) => panel.querySelector('#clipping-' + key);
  const t = (en, ru) => (ui.language === 'ru' ? ru : ui.text(en));
  const label = (key, text) => {
    panel.querySelector('label[for="clipping-' + key + '"]').textContent = text;
  };
  const text = (key, value) => {
    el(key).textContent = value;
  };
  function stamp(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    const part = (n) => String(n).padStart(2, '0');
    return (hours ? hours + ':' + part(minutes) : String(minutes)) + ':' + part(seconds % 60);
  }
  for (let i = 1; i <= 40; i++) {
    el('steps').append(new Option('', String(i * 15)));
    panel.querySelector('.clipping-dots').append(document.createElement('i'));
  }
  let enabled = false,
    installation,
    devices,
    state = { phase: 'off' },
    pending = false,
    issue,
    outputFolder,
    savedOutputFolder,
    defaultOutputFolder,
    savedCapture,
    savedCaptureStamp,
    savedShortcuts,
    shortcutRetentionSeconds = 0,
    unavailableShortcuts = [],
    shortcutIssue,
    shortcutSaved = false,
    captureSaved = false,
    nextBinding = 0,
    sequence = 0;
  const input = () => ({
    display: el('display').value,
    seconds: Number(el('seconds').value),
    fps: Number(el('fps').value),
    height: Number(el('height').value),
    codec: el('codec').value,
    mbps: el('auto').checked ? 0 : Number(el('mbps').value),
    disk: el('disk').checked,
    system: el('system').value,
    systemVolume: clipVolumePercent(el('system-volume').valueAsNumber, savedCapture?.systemVolume),
    microphone: el('microphone').value,
    microphoneVolume: clipVolumePercent(
      el('microphone-volume').valueAsNumber,
      savedCapture?.microphoneVolume,
    ),
    split: el('split').value === 'yes',
  });
  const shortcutFields = [
    ['key-toggle-replay', 'toggleReplay'],
    ['key-save-clip', 'saveClip'],
    ['key-toggle-recording', 'toggleRecording'],
  ];
  const primaryModifier = navigator.platform.startsWith('Mac') ? 'Command' : 'Ctrl';
  const displayShortcut = (value) => value.replace(/\bCommandOrControl\b/g, primaryModifier);

  function appendBinding({ seconds = 30, accelerator = '' } = {}) {
    const row = document.createElement('li');
    const name = 'clipping-binding-' + nextBinding++;
    row.innerHTML = `<div><label for="${name}-seconds"></label>
        <input id="${name}-seconds" type="number" min="1" max="600" step="1"></div>
      <div><label for="${name}-key"></label>
        <input id="${name}-key" type="text" spellcheck="false" autocomplete="off" dir="ltr"></div>
      <button type="button"></button>`;
    row.querySelector('input[type="number"]').value = seconds;
    const shortcut = row.querySelector('input[type="text"]');
    shortcut.value = displayShortcut(accelerator);
    row.querySelector('button').onclick = () => {
      const next = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      (next?.querySelector('input') ?? el('add-shortcut')).focus();
      shortcutIssue = undefined;
      shortcutSaved = false;
      render();
    };
    el('shortcut-list').append(row);
    return shortcut;
  }
  function readShortcuts() {
    const values = Object.fromEntries(
      shortcutFields.map(([key, name]) => [name, el(key).value.trim()]),
    );
    values.clips = [...el('shortcut-list').children].map((row) => ({
      seconds: row.querySelector('input[type="number"]').valueAsNumber,
      accelerator: row.querySelector('input[type="text"]').value.trim(),
    }));
    return values;
  }
  function populateShortcuts(settings) {
    for (const [key, name] of shortcutFields) el(key).value = displayShortcut(settings[name]);
    el('shortcut-list').replaceChildren();
    for (const binding of settings.clips) appendBinding(binding);
    savedShortcuts = JSON.stringify(readShortcuts());
    shortcutRetentionSeconds = settings.clips.reduce(
      (longest, { seconds }) => Math.max(longest, seconds),
      0,
    );
  }
  function draft() {
    const capture = devices && input();
    const shortcuts = readShortcuts();
    return {
      ...(capture && JSON.stringify(capture) !== savedCaptureStamp ? { capture } : {}),
      ...(savedShortcuts !== undefined && savedShortcuts !== JSON.stringify(shortcuts)
        ? { shortcuts }
        : {}),
      ...(outputFolder !== savedOutputFolder ? { folder: outputFolder } : {}),
    };
  }
  function renderShortcuts(blocked) {
    text('shortcuts-title', t('Keyboard shortcuts', 'Горячие клавиши'));
    text(
      'shortcuts-guide',
      ui.text(
        'Enter a combination such as {shortcut}. Leave a main shortcut blank to disable it. Longer clip shortcuts increase the buffer size.',
        { shortcut: primaryModifier + '+Alt+F9' },
      ),
    );
    label('key-toggle-replay', t('Start or stop buffering', 'Включить или остановить буфер'));
    label(
      'key-save-clip',
      t('Save a clip of the default length', 'Сохранить клип стандартной длины'),
    );
    label('key-toggle-recording', t('Start or stop recording', 'Начать или остановить запись'));
    text('add-shortcut', t('Add clip shortcut', 'Добавить сочетание для клипа'));
    const shortcutInputs = [];
    for (const [key] of shortcutFields) shortcutInputs.push(el(key));
    [...el('shortcut-list').children].forEach((row, i) => {
      const [duration, shortcut] = row.querySelectorAll('input');
      const [durationLabel, shortcutLabel] = row.querySelectorAll('label');
      durationLabel.textContent = t('Clip length (seconds)', 'Длительность клипа в секундах');
      shortcutLabel.textContent = t('Keyboard shortcut', 'Сочетание клавиш');
      duration.disabled = blocked;
      shortcutInputs.push(shortcut);
      const remove = row.querySelector('button');
      remove.textContent = t('Remove', 'Удалить');
      remove.setAttribute(
        'aria-label',
        t('Remove clip shortcut', 'Удалить сочетание для клипа') + ' ' + (i + 1),
      );
      remove.disabled = blocked;
    });
    for (const field of shortcutInputs) {
      field.disabled = blocked;
      field.placeholder = primaryModifier + '+Alt+F9';
    }
    el('add-shortcut').disabled = blocked;
    const conflicts = unavailableShortcuts.map(displayShortcut).join(', ');
    const status =
      shortcutIssue === 'invalid'
        ? t(
            'Check for invalid or duplicate shortcuts. Clip durations must be 1–600 seconds.',
            'Проверь сочетания клавиш и убери дубликаты. Длительность клипа должна быть от 1 до 600 секунд.',
          )
        : shortcutIssue
          ? t('Could not save the shortcuts.', 'Не удалось сохранить сочетания.')
          : conflicts
            ? t('Shortcuts already in use', 'Сочетания уже заняты') + ' · ' + conflicts
            : shortcutSaved
              ? t('Shortcuts saved.', 'Сочетания сохранены.')
              : '';
    el('shortcut-status').classList.toggle('clipping-error', !!shortcutIssue || !!conflicts);
    if (el('shortcut-status').textContent !== status) text('shortcut-status', status);
  }
  function options(key, items, selected) {
    const field = el(key);
    field.replaceChildren(...items.map(([id, name]) => new Option(name, String(id))));
    if (items.some(([id]) => String(id) === String(selected))) field.value = String(selected);
  }
  function display() {
    return devices?.displays.find((d) => d.id === el('display').value);
  }
  function formats(saved) {
    const d = display();
    const available = d ? sizes(d) : [];
    options(
      'height',
      available.map((s) => [
        s.height,
        (s.native ? ui.text('Screen resolution') : s.height + 'p') + ' · ' + s.w + '×' + s.h,
      ]),
      available.find((s) => s.height === saved.height)?.height ?? available.at(-1)?.height,
    );
    options(
      'fps',
      (d ? rates(d.hz) : []).map((n) => [n, Number(n.toFixed(3)) + ' FPS']),
      saved.fps,
    );
  }
  function populate(saved) {
    const choices = devices.displays;
    options(
      'display',
      [
        ['', t('Choose a display', 'Выбери экран')],
        ...choices.map((d) => [
          d.id,
          d.label + ' · ' + d.width + '×' + d.height + ' · ' + Number(d.hz.toFixed(3)) + ' Hz',
        ]),
      ],
      saved.display || (choices.length === 1 ? choices[0].id : ''),
    );
    formats(saved);
    options(
      'codec',
      Object.entries(devices.encoders).map(([id, name]) => [
        id,
        codecs[id] + ' · ' + name.split('_').at(-1).toUpperCase(),
      ]),
      saved.codec,
    );
    for (const [key, kind] of [
      ['system', 'output'],
      ['microphone', 'input'],
    ]) {
      options(
        key,
        [
          ['', t('Off', 'Выключено')],
          ...devices.audio.filter((a) => a.kind === kind).map((a) => [a.id, a.label]),
        ],
        saved[key],
      );
    }
    options(
      'split',
      [
        ['no', t('Mix into one track', 'Объединить в одну дорожку')],
        ['yes', t('Two separate tracks', 'Две отдельные дорожки')],
      ],
      saved.split ? 'yes' : 'no',
    );
    el('seconds').value = saved.seconds;
    el('auto').checked = !saved.mbps;
    el('disk').checked = saved.disk;
    el('system-volume').value = clipVolumeDb(saved.systemVolume ?? clipDefaults.systemVolume);
    el('microphone-volume').value = clipVolumeDb(
      saved.microphoneVolume ?? clipDefaults.microphoneVolume,
    );
    estimate();
    if (saved.mbps) el('mbps').value = saved.mbps;
  }
  function estimate() {
    const cfg = input();
    const s = display() && sizes(display()).find((x) => x.height === cfg.height);
    label(
      'seconds',
      t('Default clip length', 'Длительность клипа по умолчанию') + ' · ' + stamp(cfg.seconds),
    );
    el('seconds').setAttribute('aria-valuetext', stamp(cfg.seconds));
    let rate;
    if (s && cfg.codec) {
      const { min, max, target } = bitrates(cfg.codec, s, cfg.fps);
      el('mbps').min = min;
      el('mbps').max = max;
      if (el('auto').checked) el('mbps').value = target;
      rate = Number(el('mbps').value);
    }
    label(
      'mbps',
      t('Video bitrate', 'Битрейт видео') + ' · ' + (rate ?? '—') + t(' Mbps', ' Мбит/с'),
    );
    const longestClip = state.retentionSeconds ?? Math.max(cfg.seconds, shortcutRetentionSeconds);
    const bufferSettings = { ...cfg, seconds: longestClip };
    const needsDisk = rate && !cfg.disk && bufferLimit(bufferSettings, rate) > memoryLimit;
    el('estimate').classList.toggle('clipping-error', !!needsDisk);
    text(
      'estimate',
      rate
        ? t('Estimated buffer size', 'Примерный размер буфера') +
            ' ≈ ' +
            Math.ceil(bufferBytes(bufferSettings, rate) / 1024 ** 2) +
            ' MiB' +
            (needsDisk ? ' · ' + clippingMessage({ problem: 'storage' }, ui) : '')
        : '',
    );
    return needsDisk;
  }
  function render() {
    library.render(enabled);
    const active = state.phase !== 'off';
    const manual = active && state.mode === 'manual';
    const preparing = enabled && !active && installation;
    const locked = !enabled || active || pending;
    const blocked = locked || !devices || !!preparing;
    const cfg = input();
    const problem = issue || state.problem;
    const phases = {
      off: t('Buffer off', 'Буфер выключен'),
      starting: t('Starting…', 'Запускаю запись…'),
      recording: manual
        ? t('Recording', 'Идёт запись') + ' · ' + stamp(state.seconds)
        : t('Buffering', 'Идёт запись в буфер') +
          ' · ' +
          stamp(state.seconds) +
          ' / ' +
          stamp(state.retentionSeconds ?? Math.max(cfg.seconds, shortcutRetentionSeconds)),
      saving: t('Saving MP4…', 'Сохраняю MP4…'),
    };
    const bar = el('progress');
    bar.hidden = !preparing;
    let update = '';
    if (preparing) {
      if (preparing.step === 'download') {
        const { received, total } = preparing;
        const mb = (n) => (n / 1024 ** 2).toFixed(1);
        bar.max = total;
        bar.value = received;
        update =
          t('Downloading FFmpeg and ffprobe', 'Скачиваю FFmpeg и ffprobe') +
          ' · ' +
          Math.floor((100 * received) / total) +
          '% · ' +
          mb(received) +
          ' / ' +
          mb(total) +
          ' MiB';
      } else {
        bar.removeAttribute('value');
        update =
          preparing.step === 'verify'
            ? t(
                'Verifying and installing FFmpeg and ffprobe…',
                'Проверяю и устанавливаю FFmpeg и ffprobe…',
              )
            : t('Checking FFmpeg and ffprobe…', 'Проверяю FFmpeg и ffprobe…');
      }
    }
    const status = !enabled
      ? t(
          'Enable Clipping with the switch beside its name.',
          'Включи «Видеоклипы» переключателем рядом с названием навыка.',
        )
      : update ||
        [
          phases[state.phase],
          captureSaved ? t('Capture settings saved.', 'Параметры записи сохранены.') : '',
          clippingMessage({ problem, last: state.last }, ui),
        ]
          .filter(Boolean)
          .join(' · ');
    if (el('status').textContent !== status) text('status', status);
    el('status').classList.toggle('clipping-error', !preparing && !!problem);
    text(
      'guide',
      !enabled && navigator.platform.startsWith('Win')
        ? t(
            'If needed, enabling Clipping downloads FFmpeg and ffprobe (101 MiB). You start the buffer or recording when you need it.',
            'Если потребуется, при включении навыка скачаются FFmpeg и ffprobe (101 МиБ). Буфер или запись можно запустить в нужный момент.',
          )
        : t(
            'Use the buffer to save the last few seconds with “clip that” or a shortcut. Start recording to capture continuously, then stop to save the video.',
            'Включи буфер и сохрани последние секунды командой «сохрани клип» или сочетанием клавиш. Для непрерывного захвата начни запись, а затем останови её для сохранения видео.',
          ),
    );
    text('start', t('Start buffering', 'Включить буфер'));
    text('stop', t('Stop and clear', 'Остановить и очистить'));
    text('save', t('Save clip', 'Сохранить клип'));
    text('trim', ui.text('Clip editor'));
    el('trim').hidden = !enabled;
    text('record', t('Start recording', 'Начать запись'));
    text('stop-recording', t('Stop and save recording', 'Остановить и сохранить запись'));
    text('output-title', t('Save videos to', 'Папка для видео'));
    text('output-path', outputFolder ?? t('Videos/CapriCore', 'Видео/CapriCore'));
    text('choose-folder', t('Choose folder', 'Выбрать папку'));
    text('folder', t('Open folder', 'Открыть папку'));
    text('reset-folder', t('Restore default folder', 'Вернуть исходную папку'));
    text(
      'refresh',
      ['install', 'integrity', 'space'].includes(issue)
        ? t('Retry installation', 'Повторить установку')
        : t('Refresh devices', 'Обновить устройства'),
    );
    label('display', t('Screen to record', 'Экран для записи'));
    label('fps', t('Frame rate', 'Частота кадров'));
    label('height', t('Resolution', 'Разрешение'));
    label('codec', t('Video codec · GPU', 'Видеокодек · GPU'));
    el('auto').nextElementSibling.textContent = t('Recommended bitrate', 'Рекомендуемый битрейт');
    el('disk').nextElementSibling.textContent = t(
      'Use an encrypted temporary disk cache instead of RAM',
      'Хранить буфер на диске в зашифрованном виде вместо ОЗУ',
    );
    label(
      'system',
      t('System audio · all apps on this output', 'Звук системы · все приложения на этом выходе'),
    );
    label('microphone', t('Microphone', 'Микрофон'));
    for (const [field, title, level] of [
      ['system-volume', t('System audio volume', 'Громкость системного звука'), cfg.systemVolume],
      ['microphone-volume', t('Microphone volume', 'Громкость микрофона'), cfg.microphoneVolume],
    ]) {
      const gain = clipVolumeText(clipVolumeDb(level), t('dB', 'дБ'));
      label(field, title + ' · ' + gain + ' (' + Math.round(level) + '%)');
      el(field).setAttribute('aria-valuetext', gain);
    }
    label('split', t('Audio tracks', 'Звуковые дорожки'));
    text(
      'audio',
      t(
        'Select both sources to mix or separate. Most players play one track at a time.',
        'Выбери оба источника, чтобы объединить или разделить звук. Обычно плеер воспроизводит только одну дорожку.',
      ),
    );
    for (const field of panel.querySelectorAll('.clipping-capture-settings :is(input, select)'))
      field.disabled = blocked;
    el('split').disabled = blocked || !cfg.system || !cfg.microphone;
    el('system-volume').disabled = blocked || !cfg.system;
    el('microphone-volume').disabled = blocked || !cfg.microphone;
    el('mbps').disabled = blocked || el('auto').checked || !cfg.display;
    const needsDisk = estimate();
    const hasDraft = Object.keys(draft()).length > 0;
    el('start').disabled = blocked || !cfg.display || !cfg.codec || !!needsDisk;
    el('start').hidden = active;
    el('stop').hidden = !active || manual;
    el('stop').disabled = pending;
    el('save').disabled = state.phase !== 'recording' || manual || pending;
    el('record').hidden = active;
    el('record').disabled = blocked || !cfg.display || !cfg.codec || hasDraft;
    el('stop-recording').hidden = !manual;
    el('stop-recording').disabled = pending || state.phase === 'saving';
    el('start').disabled ||= hasDraft;
    for (const key of ['start', 'record'])
      el(key).title = hasDraft
        ? t('Apply changes before starting capture.', 'Примени изменения перед началом захвата.')
        : '';
    el('folder').disabled = !enabled || pending;
    el('choose-folder').disabled = locked;
    el('reset-folder').disabled = locked || !outputFolder || outputFolder === defaultOutputFolder;
    el('refresh').disabled = active || pending || !enabled || !!preparing;
    renderShortcuts(locked || savedShortcuts === undefined);
  }
  async function perform(action) {
    let settings;
    if (pending) return false;
    if (action === 'setFolder') settings = outputFolder === defaultOutputFolder ? '' : outputFolder;
    if (['start', 'record', 'configure'].includes(action)) settings = input();
    if (action === 'shortcuts') {
      settings = readShortcuts();
      if (
        settings.clips.some(
          ({ seconds, accelerator }) =>
            !Number.isInteger(seconds) || seconds < 1 || seconds > 600 || !accelerator,
        )
      ) {
        shortcutIssue = 'invalid';
        render();
        return false;
      }
      shortcutIssue = undefined;
      shortcutSaved = false;
    }
    const task = ++sequence;
    issue = undefined;
    captureSaved = false;
    pending = true;
    render();
    try {
      const result = await request(action, settings);
      if (task !== sequence) return false;
      if (action === 'inspect') {
        state = result.state ?? state;
        if (outputFolder === savedOutputFolder) outputFolder = result.outputFolder ?? outputFolder;
        savedOutputFolder = result.outputFolder ?? savedOutputFolder;
        defaultOutputFolder = result.defaultOutputFolder ?? defaultOutputFolder;
        if (
          result.shortcuts &&
          (savedShortcuts === undefined || savedShortcuts === JSON.stringify(readShortcuts()))
        )
          populateShortcuts(result.shortcuts);
        unavailableShortcuts = result.unavailableShortcuts ?? unavailableShortcuts;
        devices = result.error ? undefined : result;
        issue = result.error;
        if (devices) {
          const current =
            savedCaptureStamp !== undefined && savedCaptureStamp !== JSON.stringify(input())
              ? input()
              : null;
          savedCapture = result.settings ?? clipDefaults;
          populate(savedCapture);
          savedCaptureStamp = JSON.stringify(input());
          if (current) populate(current);
          else {
            if (
              savedCapture.system !== el('system').value ||
              savedCapture.microphone !== el('microphone').value
            )
              issue = 'audio';
            if (savedCapture.display && !display()) issue = 'display';
          }
        }
      } else if (action === 'shortcuts') {
        if (result?.shortcuts && !result.error) {
          populateShortcuts(result.shortcuts);
          unavailableShortcuts = result.unavailableShortcuts ?? [];
          shortcutSaved = true;
        } else shortcutIssue = 'invalid';
      } else if (action === 'selectFolder' || action === 'setFolder') {
        outputFolder = result.outputFolder ?? outputFolder;
        defaultOutputFolder = result.defaultOutputFolder ?? defaultOutputFolder;
        issue = result.error ?? result.problem;
        if (action === 'setFolder' && !issue) {
          savedOutputFolder = outputFolder;
          library.folderChanged();
        }
      } else if (action === 'configure') {
        issue = result.error ?? result.problem;
        captureSaved = !issue;
        if (captureSaved) {
          savedCapture = result.settings ?? settings;
          savedCaptureStamp = JSON.stringify(input());
        }
      } else {
        state = result;
        unavailableShortcuts = state.unavailableShortcuts ?? unavailableShortcuts;
      }
      return action === 'shortcuts' ? !shortcutIssue : !issue;
    } catch {
      if (task === sequence) {
        if (action === 'shortcuts') shortcutIssue = 'invalid';
        else if (['configure', 'selectFolder', 'setFolder', 'folder'].includes(action))
          issue = action === 'configure' ? 'options' : 'folder';
        else issue = 'capture';
      }
      return false;
    } finally {
      if (task === sequence) {
        pending = false;
        render();
        onDraftChange?.();
      }
    }
  }
  const actions = {
    start: 'start',
    save: 'save',
    stop: 'stop',
    folder: 'folder',
    refresh: 'inspect',
    record: 'record',
    'stop-recording': 'stopRecording',
    'choose-folder': 'selectFolder',
  };
  for (const [key, action] of Object.entries(actions)) el(key).onclick = () => void perform(action);
  el('trim').onclick = () => library.reveal(state.editId);
  el('add-shortcut').onclick = () => {
    appendBinding().focus();
    shortcutSaved = false;
    render();
  };
  el('reset-folder').onclick = () => {
    outputFolder = defaultOutputFolder;
    render();
  };
  panel.addEventListener('input', (e) => {
    if (e.target.closest('.capture-sound-card')) return;
    if (e.target === el('display')) formats(clipDefaults);
    if (e.target.closest('[aria-labelledby="clipping-shortcuts-title"]')) {
      shortcutIssue = undefined;
      shortcutSaved = false;
    } else captureSaved = false;
    render();
  });
  const open = () => (enabled && !pending ? perform('inspect') : render());
  render();
  return {
    panel,
    library,
    open,
    render,
    draft,
    async applyDraft() {
      const { capture, shortcuts, folder } = draft();
      if (capture && !(await perform('configure'))) return false;
      if (shortcuts && !(await perform('shortcuts'))) return false;
      return folder === undefined || perform('setFolder');
    },
    async discardDraft() {
      if (devices && savedCapture) {
        populate(savedCapture);
        savedCaptureStamp = JSON.stringify(input());
      }
      if (savedShortcuts !== undefined) populateShortcuts(JSON.parse(savedShortcuts));
      if (outputFolder !== savedOutputFolder) await request('discardFolder');
      outputFolder = savedOutputFolder;
      shortcutIssue = issue = undefined;
      render();
    },
    installation(progress) {
      installation = progress;
      render();
    },
    changed(value) {
      if (value.editId && value.editId !== state.editId) void library.refresh();
      state = value;
      unavailableShortcuts = value.unavailableShortcuts ?? unavailableShortcuts;
      const seconds = value.clipLength;
      const changedLength =
        savedCapture && seconds !== undefined && savedCapture.seconds !== seconds;
      if (changedLength) {
        const slider = el('seconds');
        if (slider.valueAsNumber === savedCapture.seconds) slider.value = seconds;
        savedCapture = { ...savedCapture, seconds };
        savedCaptureStamp = JSON.stringify({ ...JSON.parse(savedCaptureStamp), seconds });
      }
      render();
      if (changedLength) onDraftChange?.();
    },
    setEnabled(value) {
      const changed = enabled !== value;
      enabled = value;
      if (changed && !enabled) {
        ++sequence;
        pending = false;
        installation = devices = issue = undefined;
        savedCapture = savedCaptureStamp = undefined;
        savedShortcuts =
          outputFolder =
          savedOutputFolder =
          defaultOutputFolder =
          shortcutIssue =
            undefined;
        shortcutSaved = captureSaved = false;
        unavailableShortcuts = [];
        shortcutRetentionSeconds = 0;
        el('shortcut-list').replaceChildren();
        for (const [key] of shortcutFields) el(key).value = '';
      }
      if (changed && enabled && !panel.hidden) void open();
      else if (changed) render();
    },
  };
}

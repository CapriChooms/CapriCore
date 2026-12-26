// SPDX-License-Identifier: GPL-3.0-only
const messages = {
  inactive: ['Click Clipping to start buffering.', 'Нажми «Видеоклипы», чтобы включить буфер.'],
  chooseDisplay: [
    'Choose a screen in Clipping settings first.',
    'Сначала выбери экран в настройках видеоклипов.',
  ],
  manual: [
    'Stop the current recording before starting the buffer.',
    'Сначала останови обычную запись видео.',
  ],
  warming: ['Waiting for the first video frames.', 'Ещё нет готовых кадров. Подожди секунду.'],
  busy: ['A clip is already being saved.', 'Клип уже сохраняется.'],
  tools: [
    'Compatible FFmpeg and ffprobe are unavailable. Install both tools and refresh devices.',
    'Не найдены совместимые FFmpeg и ffprobe. Установи обе программы и обнови список устройств.',
  ],
  install: [
    'Could not install FFmpeg and ffprobe. Check your internet connection and write access to the CapriCore folder, then retry in Clipping.',
    'Не удалось установить FFmpeg и ffprobe. Проверь интернет и доступ на запись в папку CapriCore, затем повтори установку в разделе «Видеоклипы».',
  ],
  integrity: [
    'The FFmpeg download failed verification. The files were discarded. Retry installation.',
    'Загрузка FFmpeg не прошла проверку. Файлы удалены. Повтори установку.',
  ],
  display: [
    'The display or its refresh rate changed. Refresh devices and choose the screen again.',
    'Изменились экран или его частота. Обнови устройства и заново выбери экран.',
  ],
  encoder: [
    'Hardware encoding is unavailable for this mode. Try another codec or a lower resolution and check your GPU driver.',
    'В этом режиме аппаратное кодирование недоступно. Проверь драйвер видеокарты или измени кодек и разрешение.',
  ],
  storage: [
    'This buffer needs more RAM. Shorten it, lower the bitrate or enable the encrypted disk cache.',
    'Для такого буфера нужно больше памяти. Уменьши длительность или битрейт либо разреши зашифрованный кеш на диске.',
  ],
  space: [
    'Not enough free space for Clipping. Free up some disk space and try again.',
    'Недостаточно места для видеоклипов. Освободи место на диске и повтори попытку.',
  ],
  audio: [
    'Audio device unavailable. Check permissions and refresh devices.',
    'Не удалось получить звук. Проверь разрешения и обнови список устройств.',
  ],
  unsupported: [
    'This capture mode requires a local X11 session on Linux.',
    'В Linux для этого режима нужен локальный сеанс X11.',
  ],
  options: ['Check the selected recording settings.', 'Проверь параметры записи.'],
  slow: [
    'Capture fell behind. Try a lower frame rate or test without audio.',
    'Запись отстаёт. Снизь частоту кадров или попробуй записать без звука.',
  ],
  capture: [
    'Capture stopped. Check screen permissions, refresh devices and try again.',
    'Захват остановлен. Проверь разрешение на запись экрана, обнови устройства и попробуй снова.',
  ],
  folder: [
    'Could not use that folder. Choose a folder you can write to.',
    'Не удалось использовать папку. Выбери папку, в которую можно записывать файлы.',
  ],
  save: [
    'Could not save a valid MP4. Check the selected folder and available space.',
    'Не удалось сохранить исправный MP4. Проверь выбранную папку и свободное место.',
  ],
};
export function clippingMessage({ problem, last, reaction }, ui) {
  if (problem) {
    const [english, russian] = messages[problem] ?? messages.capture;
    return ui.language === 'ru' ? russian : ui.text(english);
  }
  if (last) {
    const text =
      last.mode === 'manual' ? ui.text('Recording saved') : (reaction ?? ui.text('Clip saved'));
    const duration = new Intl.NumberFormat(ui.language, {
      style: 'unit',
      unit: 'second',
      unitDisplay: 'short',
    }).format(last.seconds);
    return text + ' · ' + duration;
  }
  return '';
}

# CapriCore privacy policy

CapriCore desktop · [По-русски](#политика-конфиденциальности-capricore)

**Chat and connected services.** Local chat history is stored on your device
without full encryption. If you use an external model, its provider may receive
messages, relevant memories, tool results and images. Online skills can contact
other services even when you use a local model.

**Voice control.** Accepting this policy in Setup does not send reports or
turn on command logging. You can enable or disable the optional local log in
**Settings → For developers**. Updates preserve your choice.

**On your device.** While enabled, the log keeps up to 48 recent spoken or typed
commands in memory, including recognized and processed text, model and target,
decisions, clarification text, timing, steps and results. It contains no audio
or screenshots. You can review it in developer settings. Older entries roll off.
Disabling logging or quitting clears the buffer. The app remembers your choice,
the notice version and decision time across restarts. This setting does not
change what your selected model or speech provider needs to process a request.
See [external services](../README.md#privacy-and-permissions).

**When you report a bug.** Your description, system and app details and optionally
recent diagnostic logs help the CapriCore team reproduce and fix problems.
Selecting **Include recent diagnostic logs** adds technical logs and any
available voice control log to that report. Leave it unchecked to exclude both.
The box resets after each save or send attempt. Command text may
contain names or other personal information. Filtering is imperfect. Avoid
passwords and other people's private information.

- **Save report** writes a local ZIP. Review `session.json` → `realtimeCommands`
  and the [other files](diagnostic-reports.md) before sharing. Delete saved ZIPs
  yourself when you no longer need them.
- **Send report** sends a new report to the CapriCore team via
  `https://capri-core.com/api/reports/v1` for investigation. Keep the report ID.
  Disabling the log does not erase previously saved or submitted copies.
  For questions or deletion requests, send the report ID to the project's
  [contact address](mailto:capri.overyx@gmail.com). Do not post the archive in a public issue.

## Политика конфиденциальности CapriCore

**Чат и внешние сервисы.** История чата хранится на устройстве без полного
шифрования. При использовании внешней модели её провайдер может получать
сообщения, связанные с ними воспоминания, результаты работы инструментов
и изображения. Сетевые навыки могут обращаться к другим сервисам даже при
работе с локальной моделью.

**Голосовое управление.** Принятие политики при установке не включает запись
команд и не отправляет отчёты. Локальный журнал можно включить и отключить
в разделе **Настройки → Для разработчиков**. При обновлении выбор сохраняется.

**На устройстве.** В журнале остаются до 48 последних голосовых и текстовых
команд. В нём видны распознанный и обработанный текст, модель, цель, принятые
решения, уточнения, этапы, время и результат. В этот журнал не попадают звук
и снимки экрана. Посмотреть записи можно в настройках для разработчиков.
Новые записи вытесняют старые. При отключении журнала или выходе из приложения
его содержимое стирается. Между запусками сохраняются выбор, версия уведомления
и время решения. Настройка журнала не меняет обработку запросов выбранной
моделью или сервисом распознавания речи.

**При обращении за помощью.** Команда CapriCore использует описание проблемы,
сведения о системе и приложении и выбранные журналы для поиска и исправления
ошибок. Галочка **Включить недавние диагностические логи** добавляет технические
логи и доступные записи журнала голосового управления. Без неё оба журнала
исключены. После каждой попытки сохранить или отправить отчёт галочка сбрасывается.
В тексте могут остаться имена и другие личные данные. Фильтры не всегда
их распознают. Не включайте пароли и чужую конфиденциальную информацию.

- **Сохранить отчёт** создаёт ZIP на устройстве. Перед передачей проверьте
  `realtimeCommands` в `session.json` и [остальные файлы](diagnostic-reports.md).
  Удалите сохранённые архивы, когда они больше не нужны.
- **Отправить отчёт** передаёт новый отчёт команде CapriCore через
  `https://capri-core.com/api/reports/v1` для разбора ошибки. Сохраните номер
  отчёта. Отключение журнала не удаляет ранее отправленные или сохранённые
  копии. По вопросам об отчёте или для запроса на удаление напишите на
  [адрес проекта](mailto:capri.overyx@gmail.com) и укажите номер отчёта.
  Не публикуйте архив в открытом обсуждении.

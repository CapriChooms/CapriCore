// SPDX-License-Identifier: GPL-3.0-only
import { mountClipEditor } from '../clip-editor/editor.mjs';

const ru = {
  'Saved clips': 'Сохранённые клипы',
  'No saved clips in this folder yet.': 'В этой папке пока нет сохранённых клипов.',
  'Could not load clips.': 'Не удалось прочитать папку с клипами.',
  'Loading…': 'Загрузка…',
  Clip: 'Клип',
  'Edited clip': 'Монтаж',
  'Lossless cut': 'Обрезка без перекодирования',
  'Copy video without re-encoding': 'Видео без перекодирования',
  Mix: 'Микс',
  Volume: 'Громкость',
  Mute: 'Выключить звук',
  Play: 'Воспроизвести',
  'System audio': 'Звук системы',
  'Fade in (s)': 'Нарастание (с)',
  'Fade out (s)': 'Затухание (с)',
  'Preparing preview…': 'Подготовка видео…',
  'Audio preview unavailable.': 'Не удалось подготовить звук для просмотра.',
  'Edited tracks are mixed into a single track in the background.':
    'Изменённые дорожки будут сведены в одну в фоновом режиме.',
  'Exact cuts may require background rendering.':
    'Для точной обрезки может потребоваться фоновый рендер.',
  Queued: 'В очереди',
  Rendering: 'Рендер',
  'Cancelling…': 'Отменяю…',
  'Could not save the trimmed clip. Check the folder and free space.':
    'Не удалось сохранить клип. Проверь папку и свободное место.',
};
function button(label, click) {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = label;
  node.onclick = click;
  return node;
}

export function createClipLibrary(panel, ui, request) {
  const card = document.createElement('section');
  card.className = 'settings-card clip-library';
  card.hidden = true;
  card.innerHTML = `
    <div class="clip-library-bar">
      <h3 id="clip-library-title"></h3>
      <button type="button" id="clip-library-pick"></button>
      <button type="button" id="clip-library-refresh"></button>
    </div>
    <p role="status" id="clip-library-status"></p>
    <div id="clip-library-items" role="group" aria-labelledby="clip-library-title"></div>
    <div id="clip-library-workspace"></div>
    <div id="clip-library-exports"></div>`;
  panel.querySelector('.preferences-content').append(card);
  // Library navigation and editing are independent of Settings drafts.
  for (const name of ['click', 'input', 'change'])
    card.addEventListener(name, (event) => event.stopPropagation());
  const get = (name) => card.querySelector('#clip-library-' + name);
  const items = get('items');
  const workspace = get('workspace');
  const queue = get('exports');
  const t = (key) => (ui.language === 'ru' && ru[key]) || ui.text(key);
  const send = (action, data) =>
    request('editor', { action, ...data }).catch(() => ({ error: 'source' }));
  let active = false,
    enabled = false,
    locale,
    pendingId,
    selected,
    dispose,
    updateEditor;
  let clips = [],
    jobs = [],
    revision = 0;

  function close() {
    dispose?.();
    updateEditor = null;
    dispose = selected = null;
    workspace.replaceChildren();
    items.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
  }
  function select(id, name) {
    if (!active || !enabled) {
      pendingId = id;
      return;
    }
    pendingId = null;
    const current = workspace.lastElementChild?.shadowRoot;
    if (selected !== id || !current?.getElementById('error')?.hidden) {
      close();
      selected = id;
      const token = crypto.randomUUID();
      const host = document.createElement('div');
      if (name) {
        const caption = document.createElement('p');
        caption.textContent = name;
        workspace.append(caption);
      }
      workspace.append(host);
      const unmount = mountClipEditor(
        host,
        {
          info: () => send('info', { id, token }),
          ready: () => {
            if (selected === id && document.activeElement === host)
              workspace.scrollIntoView({ block: 'start', behavior: 'instant' });
          },
          prepare: (kind) => send('prepare', { kind, token }),
          frame: (seconds, large) => send('frame', { seconds, large, token }),
          onExports(listener) {
            updateEditor = listener;
            listener(jobs);
          },
          async save(edits) {
            const result = await send('save', { edits, token });
            if (selected === id && result?.accepted)
              queue.firstElementChild?.scrollIntoView({ block: 'nearest' });
            return result;
          },
          close,
        },
        t,
      );
      dispose = () => {
        unmount();
        void send('release', { token });
      };
      for (const row of items.children)
        row.setAttribute('aria-pressed', String(row.dataset.id === id));
    } else current.getElementById('viewer').focus({ preventScroll: true });
    workspace.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  function describe(name) {
    const type = name.split('-')[1];
    if (!name.startsWith('CapriCore-')) return name;
    return (
      t({ Recording: 'Recording', Edit: 'Edited clip', Trim: 'Trim' }[type] ?? 'Clip') +
      ' · ' +
      name.slice(-10, -4).toUpperCase()
    );
  }

  function renderList() {
    get('title').textContent = t('Saved clips') + (clips.length ? ' · ' + clips.length : '');
    get('refresh').textContent = t('Refresh');
    get('pick').textContent = t('Open file in editor');
    const format = new Intl.DateTimeFormat(ui.language, {
      dateStyle: 'medium',
      timeStyle: 'medium',
    });
    const size = new Intl.NumberFormat(ui.language, { maximumFractionDigits: 1 });
    items.replaceChildren(
      ...clips.map(({ id, name, size: bytes, date }) => {
        const row = button(describe(name), () => select(id));
        row.title = name;
        row.dataset.id = id;
        row.setAttribute('aria-pressed', String(id === selected));
        const time = document.createElement('span');
        time.textContent = format.format(date);
        const volume = document.createElement('span');
        volume.textContent = size.format(bytes / 1048576) + ' MiB';
        row.append(time, volume);
        return row;
      }),
    );
    get('status').textContent = clips.length ? '' : t('No saved clips in this folder yet.');
  }

  function renderJobs(next) {
    // A replacement may finish after the editor was closed and opened again.
    // Reload only the affected clip and only once for this completed job.
    const replacement =
      selected &&
      next.find(
        (job) =>
          job.replace &&
          job.sourceId === selected &&
          job.phase === 'done' &&
          !jobs.some((previous) => previous.id === job.id && previous.phase === 'done'),
      );
    jobs = next;
    if (replacement) {
      close();
      select(replacement.sourceId, replacement.name);
    } else updateEditor?.(jobs);
    const rows = new Map([...queue.children].map((row) => [row.dataset.id, row]));
    for (const { id, phase, name, mode, progress, replace } of [...jobs].reverse()) {
      let row = rows.get(id);
      rows.delete(id);
      if (!row) {
        row = document.createElement('div');
        row.dataset.id = id;
        queue.prepend(row);
      }
      if (row.dataset.phase !== phase) {
        row.dataset.phase = phase;
        const label = document.createElement('span');
        label.title = name;
        const message = {
          queued: 'Queued',
          running: mode === 'copy' ? 'Saving…' : 'Rendering',
          cancelling: 'Cancelling…',
          done: replace ? 'Replaced the existing file.' : 'Copy saved',
          failed: 'Could not save the trimmed clip. Check the folder and free space.',
        }[phase];
        label.textContent = t(message) + ' · ' + describe(name);
        row.replaceChildren(label);
        if (phase === 'running') {
          const bar = document.createElement('progress');
          bar.max = 100;
          bar.setAttribute('aria-label', label.textContent);
          row.append(bar);
        }
        if (phase === 'done')
          row.append(button(t('Open folder'), () => void send('folder', { id })));
        const ended = ['done', 'failed'].includes(phase);
        const control = button(
          t(ended ? 'Close' : 'Cancel'),
          () => void send(ended ? 'dismiss' : 'cancel', { id }),
        );
        control.disabled = phase === 'cancelling';
        row.append(control);
      }
      if (phase === 'running' && progress) row.querySelector('progress').value = progress;
    }
    for (const row of rows.values()) row.remove();
  }
  async function refresh() {
    if (!active || !enabled) return;
    const rev = ++revision;
    get('refresh').disabled = true;
    if (!clips.length) get('status').textContent = t('Loading…');
    const result = await send('list');
    if (revision !== rev) return;
    get('refresh').disabled = false;
    if (!result?.clips) {
      get('status').textContent = t('Could not load clips.');
      return;
    }
    clips = result.clips;
    renderList();
    renderJobs(result.jobs);
  }
  get('refresh').onclick = refresh;
  get('pick').onclick = async () => {
    get('pick').disabled = true;
    const result = await send('pick');
    get('pick').disabled = false;
    if (!active || !enabled || result?.cancelled) return;
    if (result?.id) select(result.id, result.name);
    else
      get('status').textContent = t(
        'Could not open this clip. Check that the file is still in its original folder.',
      );
  };
  function reset() {
    revision++;
    close();
    clips = [];
    items.replaceChildren();
    renderJobs([]);
  }
  return {
    refresh,
    reveal(id) {
      if (id) select(id);
      else card.scrollIntoView({ block: 'start' });
    },
    setActive(value) {
      if (active === value) return;
      active = value;
      if (!active) {
        pendingId = null;
        reset();
      } else {
        void refresh();
        if (pendingId) select(pendingId);
      }
    },
    render(value) {
      if (value === enabled && locale === ui.language) return;
      locale = ui.language;
      card.hidden = !value;
      const changed = enabled !== value;
      enabled = value;
      if (!enabled) {
        pendingId = null;
        reset();
      } else {
        renderList();
        queue.replaceChildren();
        renderJobs(jobs);
        if (changed) void refresh();
        if (pendingId) select(pendingId);
      }
    },
    folderChanged() {
      reset();
      void refresh();
    },
    exports(next) {
      if (!enabled || !active) return;
      const done = next.some(
        (job) =>
          job.phase === 'done' && !jobs.some((item) => item.id === job.id && item.phase === 'done'),
      );
      renderJobs(next);
      if (done) void refresh();
    },
  };
}

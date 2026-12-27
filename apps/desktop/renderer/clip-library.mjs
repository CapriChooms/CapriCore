// SPDX-License-Identifier: GPL-3.0-only
import { mountClipEditor } from '../clip-editor/editor.mjs';
import { readClipName } from '../../../packages/skills/src/clipping/names.mjs';

const ru = {
  dB: 'дБ',
  Date: 'Дата',
  Size: 'Размер',
  'Sort by': 'Сортировка',
  'Show in folder': 'Показать в папке',
  'Move clip to trash?': 'Переместить клип в корзину?',
  'Close the editor and discard unsaved changes.':
    'Редактор закроется. Несохранённые изменения пропадут.',
  'Could not move the clip to trash.': 'Не удалось переместить клип в корзину.',
  'This clip is in use. Try again after export.': 'Клип занят. Попробуй ещё раз после экспорта.',
  'Could not show the clip in its folder.': 'Не удалось показать клип в папке.',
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
  'Cannot replace this file. Close it in other apps or save a copy.':
    'Не удалось заменить файл. Закрой его в других приложениях или сохрани копию.',
};
function button(label, click) {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = label;
  node.onclick = click;
  return node;
}

const icons = {
  reveal: 'M3 6V4h7l2 3h9v12H3z M3 10h18',
  trash: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
};
export function sortSavedClips(clips, by = 'date', descending = true) {
  const direction = descending ? -1 : 1;
  return clips.toSorted(
    (a, b) => direction * (a[by] - b[by]) || b.date - a.date || a.name.localeCompare(b.name),
  );
}

function clipSize(bytes, format) {
  const units = ['B', 'KiB', 'MiB', 'GiB'];
  let unit = 0;
  while (bytes >= 1024 && unit < units.length - 1) {
    unit++;
    bytes /= 1024;
  }
  return format.format(bytes) + ' ' + units[unit];
}

function iconButton(kind, title, action) {
  const node = button('', action);
  node.className = 'clip-' + kind;
  node.title = title;
  node.setAttribute('aria-label', title);
  node.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[kind]}"/></svg>`;
  return node;
}

// Keep a small in-memory cache for sorting and scrolling. Only visible rows
// compete with the editor for decoder time. The host enforces the same limit.
function clipPreviews(send) {
  const frames = new Map();
  const frameKey = ({ id, size, date }) => [id, size, date].join('/');
  function forget(key) {
    URL.revokeObjectURL(frames.get(key));
    frames.delete(key);
  }
  const waiting = new Set();
  const pending = new Set();
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting && target.isConnected) waiting.add(target);
      else waiting.delete(target);
    }
    pump();
  });
  function pump() {
    while (pending.size < 2 && waiting.size) {
      const image = [...waiting].find((item) => !pending.has(item.dataset.key));
      if (!image) return;
      waiting.delete(image);
      observer.unobserve(image);
      if (!image.isConnected) continue;
      const { id, key } = image.dataset;
      if (frames.has(key)) {
        image.src = frames.get(key);
        continue;
      }
      pending.add(key);
      void send('thumbnail', { id })
        .then(({ bytes } = {}) => {
          if (!image.isConnected || !bytes?.length) return;
          const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
          frames.set(key, url);
          image.src = url;
          if (frames.size > 48) {
            const [first] = frames.keys();
            forget(first);
          }
        })
        .finally(() => {
          pending.delete(key);
          pump();
        });
    }
  }
  return {
    image(clip) {
      const image = document.createElement('img');
      image.alt = '';
      image.dataset.id = clip.id;
      image.dataset.key = frameKey(clip);
      image.draggable = false;
      observer.observe(image);
      return image;
    },
    reset(clips = []) {
      waiting.clear();
      observer.disconnect();
      const current = new Set(clips.map(frameKey));
      for (const key of frames.keys()) if (!current.has(key)) forget(key);
    },
  };
}

export function createClipLibrary(panel, ui, request, confirm) {
  const card = document.createElement('section');
  card.className = 'settings-card clip-library';
  card.hidden = true;
  card.innerHTML = `
    <div class="clip-library-bar">
      <h3 id="clip-library-title"></h3>
      <button type="button" id="clip-library-pick"></button>
    </div>
    <div class="clip-library-bar" id="clip-library-sort" role="group">
      <button type="button" id="clip-library-date"></button>
      <button type="button" id="clip-library-size"></button>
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
  const previews = clipPreviews(send);
  let sort = 'date',
    descending = true;
  for (const key of ['date', 'size']) {
    get(key).onclick = () => {
      descending = sort !== key || !descending;
      sort = key;
      renderList();
      items.scrollTop = 0;
    };
  }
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
    const released = dispose?.();
    updateEditor = null;
    dispose = selected = null;
    workspace.replaceChildren();
    items.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
    return released;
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
        caption.textContent = describe(name);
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
        return send('release', { token });
      };
      for (const row of items.querySelectorAll('.clip-open'))
        row.setAttribute('aria-pressed', String(row.dataset.id === id));
    } else current.getElementById('viewer').focus({ preventScroll: true });
    workspace.scrollIntoView({ block: 'start', behavior: 'instant' });
  }

  function describe(name, includeTime = true) {
    const parsed = readClipName(name);
    if (!parsed) return name;
    const { type, app, stamp, number } = parsed;
    const kind = t({ Recording: 'Recording', Edit: 'Edited clip', Trim: 'Trim' }[type] ?? 'Clip');
    const time = includeTime && stamp?.replace(/ (\d\d)-(\d\d)-(\d\d)$/, ' $1:$2:$3');
    return [app, time, kind + (number ? ' (' + number + ')' : '')].filter(Boolean).join(' · ');
  }

  async function trash(clip) {
    const { id, name } = clip;
    const choice = await confirm.ask({
      title: t('Move clip to trash?'),
      detail:
        name + (selected === id ? '\n' + t('Close the editor and discard unsaved changes.') : ''),
      danger: true,
      confirmLabel: 'Delete',
    });
    if (choice !== 'confirm' || !clips.includes(clip)) return;
    if (selected === id) await close();
    if (!clips.includes(clip)) return;
    const result = await send('trash', { id });
    if (!active || !enabled) return;
    if (result?.ok) {
      clips = clips.filter((item) => item.id !== id);
      renderList();
      get('refresh').focus({ preventScroll: true });
    } else {
      get('status').textContent = t(
        result?.error === 'busy'
          ? 'This clip is in use. Try again after export.'
          : 'Could not move the clip to trash.',
      );
    }
  }

  function renderList() {
    get('title').textContent = t('Saved clips') + (clips.length ? ' · ' + clips.length : '');
    get('refresh').textContent = t('Refresh');
    get('pick').textContent = t('Open file in editor');
    get('sort').setAttribute('aria-label', t('Sort by'));
    for (const [field, text] of [
      ['date', 'Date'],
      ['size', 'Size'],
    ]) {
      const active = sort === field;
      get(field).setAttribute('aria-pressed', String(active));
      get(field).textContent = t(text) + (active ? (descending ? ' ↓' : ' ↑') : '');
    }
    const format = new Intl.DateTimeFormat(ui.language, {
      dateStyle: 'short',
      timeStyle: 'medium',
      hourCycle: 'h23',
    });
    const size = new Intl.NumberFormat(ui.language, { maximumFractionDigits: 1 });
    previews.reset(clips);
    items.replaceChildren(
      ...sortSavedClips(clips, sort, descending).map((clip) => {
        const { id, name, size: bytes, date } = clip;
        const row = document.createElement('div');
        row.className = 'clip-entry';
        const open = button('', () => select(id));
        open.className = 'clip-open';
        open.title = name;
        open.dataset.id = id;
        open.setAttribute('aria-pressed', String(id === selected));
        const details = document.createElement('span');
        const meta = document.createElement('small');
        const time = document.createElement('time');
        time.dateTime = new Date(date).toISOString();
        time.textContent = format.format(date);
        const fileSize = document.createElement('span');
        fileSize.textContent = clipSize(bytes, size);
        meta.append(time, fileSize);
        const title = document.createElement('strong');
        title.textContent = describe(name, false);
        details.append(title, meta);
        open.append(previews.image(clip), details);
        const show = iconButton('reveal', t('Show in folder'), async () => {
          const result = await send('reveal', { id });
          if (!result?.ok && clips.includes(clip))
            get('status').textContent = t('Could not show the clip in its folder.');
        });
        const remove = iconButton('trash', t('Delete'), () => void trash(clip));
        remove.disabled = inUse(id);
        row.append(open, show, remove);
        return row;
      }),
    );
    get('status').textContent = clips.length ? '' : t('No saved clips in this folder yet.');
  }

  function inUse(id) {
    return jobs.some((job) => job.sourceId === id && !['done', 'failed'].includes(job.phase));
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
    const activeChanged =
      jobs.length !== next.length ||
      next.some((job, i) => job.id !== jobs[i].id || job.phase !== jobs[i].phase);
    jobs = next;
    if (activeChanged)
      for (const row of items.children)
        row.querySelector('.clip-trash').disabled = inUse(row.firstElementChild.dataset.id);
    if (replacement) {
      close();
      select(replacement.sourceId, replacement.name);
    } else updateEditor?.(jobs);
    const rows = new Map([...queue.children].map((row) => [row.dataset.id, row]));
    for (const { id, phase, name, mode, progress, replace, locked } of [...jobs].reverse()) {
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
          failed: locked
            ? 'Cannot replace this file. Close it in other apps or save a copy.'
            : 'Could not save the trimmed clip. Check the folder and free space.',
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
    previews.reset();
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

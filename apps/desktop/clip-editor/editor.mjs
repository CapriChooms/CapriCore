// SPDX-License-Identifier: GPL-3.0-only
import { AudioTrack, Timeline, clamp, parseStamp, stamp } from './timeline.mjs';
import { createPlayback } from './playback.mjs';
import { editorSilenceDb } from '../../../packages/skills/src/clipping/settings.mjs';

const speaker = `<svg viewBox="0 0 24 24" aria-hidden="true">
  <path d="M3 9h4l5-4v14l-5-4H3z" />
  <path class="on" d="M16 8q4 4 0 8M19 5q7 7 0 14" />
  <path class="off" d="M16 9l6 6M16 15l6-6" />
</svg>`;
const lane = `<div class="lane">
  <div class="selection"></div>
  <div class="head"></div>
  <div class="ramp in"></div><div class="ramp out"></div>
  <button class="fade fadeIn" role="slider" data-title="Fade in (s)"></button>
  <button class="fade fadeOut" role="slider" data-title="Fade out (s)"></button>
  <output class="readout" hidden></output>
  <button class="handle start" role="slider" data-title="Start point"></button>
  <button class="handle end" role="slider" data-title="End point"></button>
</div>`;
const markup = `
<header>
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M8 8l13 13M8 16L21 3" />
  </svg>
  <strong data-text="Clip editor"></strong>
  <span id="format" dir="ltr"></span>
  <button id="close" data-title="Close">×</button>
</header>
<main id="viewer" tabindex="0" role="button" data-title="Play" aria-keyshortcuts="Space">
  <video id="video" playsinline muted disablepictureinpicture disableremoteplayback></video>
  <img id="still" alt="" hidden />
  <div id="loading" role="status"><progress></progress><span data-text="Preparing preview…"></span></div>
  <svg id="center" viewBox="0 0 24 24" aria-hidden="true" hidden><path d="M7 4l13 8L7 20z" /></svg>
  <p id="error" role="alert" hidden></p>
</main>
<section id="controls" hidden>
  <div id="transport" dir="ltr">
    <button id="play" data-title="Play" aria-keyshortcuts="Space">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4l14 8L6 20z"/></svg>
    </button>
    <output id="position"></output><span class="slash">/</span><span id="total"></span>
    <button id="preview" data-title="Preview selection">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5H3v14h3M18 5h3v14h-3M10 8l5 4-5 4z" /></svg>
      <span data-text="Preview selection"></span>
    </button>
    <button id="mute" data-title="Mute" aria-pressed="false">${speaker}</button>
  </div>
  <div id="timeline" dir="ltr">
    <div id="ruler" aria-hidden="true"></div>
    <div class="video-row">
      <div class="mixer"><strong>V1 · <span data-text="Video"></span></strong></div>
      ${lane}
    </div>
    <div id="audio"></div>
    <div id="times">
      <label><span data-text="Start point"></span><input id="from" autocomplete="off" spellcheck="false"/></label>
      <label><span data-text="End point"></span><input id="to" autocomplete="off" spellcheck="false"/></label>
      <div class="duration"><span data-text="Duration"></span><output id="length"></output></div>
      <button id="reset" data-title="Reset"><svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 5v6h6M4 11a8 8 0 1 1 2 7"/></svg>
      </button>
    </div>
    <div id="gesture" data-text="Drag the top corners to fade in or out."></div>
  </div>
  <div id="audio-error" role="alert" data-text="Audio preview unavailable." hidden></div>
  <footer>
    <div id="feedback" aria-live="polite">
      <label><input id="lossless" type="checkbox" checked/> <span data-text="Lossless cut"></span></label>
      <div id="hint"></div>
      <div id="message" hidden></div>
    </div>
    <button id="copy" data-text="Save a copy"></button>
    <button id="save">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>
      <span data-text="Replace clip"></span>
    </button>
  </footer>
</section>`;
const rowMarkup = `
<div class="mixer">
  <strong></strong>
  <button class="mute" data-title="Mute" aria-pressed="false">${speaker}</button>
  <label class="volume">
    <input type="range" min="${editorSilenceDb}" max="0" step="0.1" disabled data-title="Volume"/>
  </label>
  <output class="peak"></output>
</div>
${lane}`;

function label(element, text) {
  element.title = text;
  element.setAttribute('aria-label', text);
}

export function mountClipEditor(host, api, t) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  const controller = new AbortController();
  const { signal } = controller;
  const $ = (id) => root.getElementById(id);
  const css = document.createElement('link');
  const styled = new Promise((resolve) => {
    css.onload = css.onerror = resolve;
  });
  css.rel = 'stylesheet';
  css.href = new URL('./editor.css', import.meta.url).href;
  // Only fixed templates are parsed. Translated labels and metadata are text.
  root.innerHTML = markup;
  root.prepend(css);
  const translate = (element) => {
    for (const node of element.querySelectorAll('[data-text]'))
      node.textContent = t(node.dataset.text);
    for (const node of element.querySelectorAll('[data-title]')) label(node, t(node.dataset.title));
  };
  translate(root);
  $('close').onclick = () => api.close();
  // Changes in this editor are independent of Settings drafts.
  for (const event of ['click', 'input', 'change'])
    root.addEventListener(event, (e) => e.stopPropagation(), { signal });
  let pendingPlay = false;
  $('viewer').onclick = () => {
    pendingPlay = !pendingPlay;
  };
  $('viewer').onkeydown = (e) => {
    if (e.code !== 'Space' && e.key !== 'Enter') return;
    if (!e.repeat) $('viewer').click();
    e.preventDefault();
  };
  $('viewer').focus({ preventScroll: true });
  function showError(text) {
    $('loading').hidden = true;
    $('center').setAttribute('hidden', '');
    $('error').textContent = text;
    $('error').hidden = false;
  }
  async function start() {
    const { info, url } = await api.info();
    if (signal.aborted) return;
    if (!info || info.duration < 0.1 || !url) throw Error('source');
    const { duration } = info;
    const range = new Timeline(info);
    let preferLossless = true;
    const tracks = Array.from({ length: info.tracks }, () => new AudioTrack(info));
    const percent = (seconds) => (100 * seconds) / duration + '%';
    const timeline = $('timeline');
    const strip = timeline.querySelector('.lane');
    strip.id = 'strip';
    const tiles = document.createElement('div');
    tiles.id = 'tiles';
    strip.prepend(tiles);
    const save = $('save');
    let busy = false,
      submitted = '',
      playing = false,
      queued = false;
    let exportId,
      replacing = false;
    $('format').textContent = [info.codec.toUpperCase(), info.width + ' × ' + info.height].join(
      ' · ',
    );
    $('total').textContent = stamp(duration);
    $('mute').hidden = !tracks.length;
    $('controls').hidden = false;
    for (let i = 0; i <= 4; i++) {
      const marker = document.createElement('span');
      const time = (duration * i) / 4;
      marker.textContent = stamp(time, duration < 10 && time % 1 !== 0);
      $('ruler').append(marker);
    }
    const sources = tracks.map(() => []);
    const rows = tracks.map((track, i) => {
      const row = document.createElement('div');
      row.className = 'track';
      row.innerHTML = rowMarkup;
      translate(row);
      const q = (selector) => row.querySelector(selector);
      const name = info.trackNames?.[i] ?? 'Audio';
      q('strong').textContent =
        'A' + (i + 1) + ' · ' + t(name === 'System' ? 'System audio' : name);
      const wave = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      wave.setAttribute('viewBox', '0 0 400 40');
      wave.setAttribute('preserveAspectRatio', 'none');
      wave.setAttribute('aria-hidden', 'true');
      wave.innerHTML = '<path class="wave"/><path class="envelope"/>';
      q('.lane').prepend(wave);
      const mute = q('.mute');
      const volume = q('[type=range]');
      let sourcePeak = 0;
      const meter = q('.peak');
      const bars = q('.wave');
      mute.onclick = () => {
        track.muted = !track.muted;
        render();
      };
      volume.oninput = () => {
        track.setPeakDb(volume.valueAsNumber, sourcePeak);
        render();
      };
      $('audio').append(row);
      return {
        lane: q('.lane'),
        drawWave() {
          if (!sources[i].length) return;
          const wave = track.waveform(sources[i]);
          const { bars: samples, peak, db } = wave;
          sourcePeak = wave.sourcePeak;
          volume.disabled = !sourcePeak;
          volume.value = db;
          volume.setAttribute('aria-valuetext', (sourcePeak && track.volume ? db : '−∞') + ' dBFS');
          const path = samples.map(({ time, height }) => {
            const x = ((time * 400) / duration).toFixed(3);
            const h = 19 * height;
            return 'M' + x + ' ' + (20 - h).toFixed(3) + 'v' + (2 * h).toFixed(3);
          });
          bars.setAttribute('d', path.join(''));
          meter.textContent = (peak ? db.toFixed(1) : '−∞') + ' dBFS';
          meter.classList.toggle('over', db > 0 && !track.muted);
        },
        render() {
          this.drawWave();
          row.classList.toggle('muted', track.muted || !track.volume);
          mute.setAttribute('aria-pressed', String(track.muted));
          // The envelope reflects the gain heard in the preview, including overlapping fades.
          const times = [
            track.start,
            track.start + track.fadeIn,
            track.end - track.fadeOut,
            track.end,
          ];
          if (times[1] > times[2])
            for (let i = 1; i < 10; i++) times.push(times[2] + ((times[1] - times[2]) * i) / 10);
          const points = times
            .sort((a, b) => a - b)
            .map((time) => {
              const y =
                38 - 36 * Math.min(1, sourcePeak * track.gain(Math.min(time, track.end - 1e-8)));
              return [(400 * time) / duration, y].join(',');
            });
          q('.envelope').setAttribute('d', 'M' + points.join('L'));
        },
      };
    });

    const queue = Array.from({ length: 10 }, (_, index) => {
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      img.hidden = true;
      tiles.append(img);
      return { img, seconds: (duration * (index + 0.5)) / 10 };
    });
    let pendingFrame,
      decoding = false;
    async function frames() {
      if (decoding) return;
      decoding = true;
      try {
        while (!signal.aborted && (pendingFrame || queue.length)) {
          const { img, seconds } = pendingFrame ?? queue.shift();
          pendingFrame = undefined;
          const large = img === $('still');
          const bytes = await api.frame(seconds, large).catch(() => null);
          if (signal.aborted || !bytes?.byteLength || (large && pendingFrame)) continue;
          const src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
          img.src = src;
          img.hidden = false;
          await img.decode().catch(() => {});
          URL.revokeObjectURL(src);
        }
      } finally {
        decoding = false;
      }
    }
    const ui = {
      wave(index, peaks) {
        sources[index] = peaks;
        rows[index].render();
      },
      position(seconds) {
        timeline.style.setProperty('--cursor', percent(seconds));
        $('position').textContent = stamp(seconds);
        const opacity = seconds < range.start || seconds > range.end ? 1 : range.envelope(seconds);
        $('video').style.opacity = $('still').style.opacity = opacity;
      },
      still(seconds) {
        pendingFrame = { img: $('still'), seconds };
        void frames();
      },
      error: () => showError(t('Preview unavailable. You can still trim by time.')),
      audioError: () => {
        if (!signal.aborted) $('audio-error').hidden = false;
      },
      loading(value) {
        $('loading').hidden = !value;
        $('center').toggleAttribute('hidden', playing || value);
      },
      playing(value) {
        playing = value;
        $('center').toggleAttribute(
          'hidden',
          playing || !$('loading').hidden || !$('error').hidden,
        );
        for (const id of ['play', 'viewer']) label($(id), t(playing ? 'Pause' : 'Play'));
        $('play')
          .querySelector('path')
          .setAttribute('d', playing ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M6 4l14 8L6 20z');
      },
    };
    const player = createPlayback({ video: $('video'), url, api, tracks, signal, ui });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) player.pause();
      },
      { signal },
    );
    $('viewer').onclick = $('play').onclick = () => player.toggle();
    $('preview').onclick = () => player.toggle(range);
    $('mute').onclick = () => {
      const muted = $('mute').getAttribute('aria-pressed') !== 'true';
      player.mute(muted);
      $('mute').setAttribute('aria-pressed', String(muted));
    };
    const edits = () => ({
      start: range.start,
      end: range.end,
      tracks: tracks.map((track) => track.export()),
      fadeIn: range.fadeIn,
      fadeOut: range.fadeOut,
      lossless: range.snap,
    });
    function renderSave() {
      const mixed = tracks.some((track) => track.changed);
      const changed = range.changed || mixed;
      const same = JSON.stringify(edits()) === submitted;
      save.disabled = busy || !changed || (queued && Boolean(exportId));
      $('copy').disabled = busy || replacing || !changed || (same && queued);
      $('timeline').inert = replacing;
      $('lossless').disabled = replacing || range.fading;
      $('lossless').parentElement.classList.toggle('lossless-off', !range.snap);
      $('lossless').checked = range.snap;
      $('message').hidden = !same;
      $('reset').disabled = !changed && range.snap;
      $('lossless').nextElementSibling.textContent = t(
        mixed ? 'Copy video without re-encoding' : 'Lossless cut',
      );
      $('hint').textContent = [
        range.fading
          ? t('Video fades require re-encoding.')
          : range.snap
            ? t('Start snaps to the previous keyframe.')
            : t('Exact cuts may require background rendering.'),
        mixed ? t('Edited tracks are mixed into a single track in the background.') : '',
      ]
        .filter(Boolean)
        .join(' ');
    }
    function render() {
      for (const track of tracks) track.follow(range);
      ui.position(player.time);
      $('from').value = stamp(range.start);
      $('to').value = stamp(range.end);
      $('length').textContent = stamp(range.end - range.start);
      for (const update of updates) update();
      for (const row of rows) row.render();
      renderSave();
    }
    function seek(seconds) {
      player.pause();
      player.seek(clamp(seconds, 0, duration));
    }
    function change(target, side, seconds) {
      target.set(side, seconds);
      seek(target[side]);
      render();
    }
    function bindLane(node, target) {
      const readout = node.querySelector('.readout');
      const handles = ['start', 'end', 'fadeIn', 'fadeOut'].map((side) => {
        const handle = node.querySelector('.' + side);
        const fade = side === 'fadeIn' || side === 'fadeOut';
        const right = side === 'end' || side === 'fadeOut';
        if (target === range) handle.id = side;
        const time = () =>
          !fade ? target[side] : right ? target.end - target.fadeOut : target.start + target.fadeIn;
        function adjust(seconds) {
          if (!fade) return change(target, side, seconds);
          target.setFade(side, right ? target.end - seconds : seconds - target.start);
          if (target === range) {
            // A fade needs a render. If the user made an exact cut in that
            // mode, removing the fade must not move their chosen in point.
            range.snap = preferLossless && !range.fading && range.keys.includes(range.start);
          }
          render();
        }
        handle.onkeydown = (e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
          e.preventDefault();
          const delta = ['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1;
          if (fade) adjust(time() + delta * 0.1);
          else {
            target.step(side, delta);
            seek(time());
            render();
          }
        };
        return { side, handle, fade, time, adjust };
      });
      let drag;
      function move(e) {
        if (drag?.pointer !== e.pointerId) return;
        const rect = node.getBoundingClientRect();
        const seconds = (duration * (e.clientX - rect.left - drag.offset)) / rect.width;
        if (!drag.item) return seek(seconds);
        drag.item.adjust(seconds);
        readout.hidden = false;
        readout.textContent = stamp(target[drag.item.side]);
        readout.style.left = 'clamp(0px, ' + percent(drag.item.time()) + ', calc(100% - 32px))';
      }
      node.onpointerdown = (e) => {
        if (e.button !== 0 || drag || replacing) return;
        player.pause();
        const item = handles.find(({ handle }) => handle === e.target);
        const rect = node.getBoundingClientRect();
        const offset = item ? e.clientX - rect.left - (rect.width * item.time()) / duration : 0;
        drag = { item, pointer: e.pointerId, offset };
        node.setPointerCapture(e.pointerId);
        if (!item) move(e);
      };
      node.onpointermove = move;
      node.onlostpointercapture = () => {
        readout.hidden = true;
        drag = null;
      };
      return () => {
        const limits = target.bounds ?? { start: 0, end: duration };
        node.classList.toggle(
          'crossed',
          target.fadeIn + target.fadeOut > target.end - target.start,
        );
        for (const { side, handle, fade, time } of handles) {
          const value = target[side];
          node.style.setProperty('--' + side, percent(value));
          if (fade) handle.style.left = percent(time());
          handle.setAttribute(
            'aria-valuemin',
            fade ? 0 : side === 'start' ? limits.start : Math.min(limits.end, target.start + 0.1),
          );
          handle.setAttribute(
            'aria-valuemax',
            fade
              ? target.end - target.start
              : side === 'start'
                ? Math.max(limits.start, target.end - 0.1)
                : limits.end,
          );
          handle.setAttribute('aria-valuenow', value);
          handle.setAttribute('aria-valuetext', stamp(value));
          handle.title = handle.getAttribute('aria-label') + ' · ' + stamp(value);
        }
      };
    }
    const updates = [
      bindLane(strip, range),
      ...rows.map(({ lane }, i) => bindLane(lane, tracks[i])),
    ];
    for (const [field, side] of [
      ['from', 'start'],
      ['to', 'end'],
    ]) {
      const input = $(field);
      input.onfocus = () => input.select();
      input.onchange = () => {
        if (stamp(range[side]) === input.value) return;
        const seconds = parseStamp(input.value);
        if (Number.isFinite(seconds)) change(range, side, seconds);
        else render();
      };
      input.onkeydown = (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          input.value = stamp(range[side]);
        }
        if (['Escape', 'Enter'].includes(e.key)) input.blur();
      };
    }
    $('lossless').onchange = () => {
      preferLossless = range.snap = $('lossless').checked;
      range.set('start', range.start);
      render();
    };
    // Keep Space available for playback after a pointer toggle. Keyboard users
    // can still tab to the checkbox and operate it with Space.
    $('lossless').onclick = (e) => {
      if (e.detail) $('lossless').blur();
    };
    $('reset').onclick = () => {
      range.reset();
      preferLossless = range.snap = true;
      for (const track of tracks) track.reset();
      seek(0);
      render();
    };
    document.addEventListener(
      'keydown',
      (e) => {
        if (
          e.defaultPrevented ||
          replacing ||
          e.isComposing ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          !host.isConnected ||
          !host.getClientRects().length ||
          document.querySelector('dialog[open]')
        )
          return;
        if (document.activeElement !== host && document.activeElement !== document.body) return;
        const target = e.composedPath()[0];
        if (target.matches?.('input:not([type=range]), textarea, select, [contenteditable]'))
          return;
        if (e.code === 'Space' || e.key === ' ' || (e.key === 'Enter' && target === $('viewer'))) {
          if (!e.repeat) player.toggle();
        } else if (e.code === 'KeyI' || e.code === 'KeyO') {
          change(range, e.code === 'KeyI' ? 'start' : 'end', player.time);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          if (target.matches?.('input')) return;
          seek(player.time + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : 0.1));
        } else if (e.key === 'Escape' && document.activeElement === host) {
          api.close();
        } else return;
        e.stopPropagation();
        e.preventDefault();
      },
      { signal },
    );
    function showExport(jobs) {
      if (!exportId || signal.aborted) return;
      const job = jobs.find(({ id }) => id === exportId);
      if (!job) {
        replacing = false;
        submitted = '';
        queued = false;
        exportId = undefined;
      } else if (job.phase === 'done' || job.phase === 'failed') {
        queued = job.phase === 'done';
        replacing = false;
        $('message').classList.toggle('error', !queued);
        $('message').textContent = queued
          ? t(job.replace ? 'Replaced the existing file.' : 'Copy saved')
          : t(
              job.locked
                ? 'Cannot replace this file. Close it in other apps or save a copy.'
                : 'Could not save the trimmed clip. Check the folder and free space.',
            );
        exportId = undefined;
      } else {
        $('message').textContent =
          job.phase === 'queued'
            ? t('Queued')
            : t(job.mode === 'copy' ? 'Saving…' : 'Rendering') +
              (job.progress ? ' · ' + job.progress + '%' : '');
      }
      renderSave();
    }
    save.onclick = () => submit(true);
    $('copy').onclick = () => submit(false);
    async function submit(replace) {
      if (busy || (replace ? save : $('copy')).disabled) return;
      player.pause();
      replacing = replace;
      const snapshot = edits();
      busy = true;
      renderSave();
      const result = await api.save({ ...snapshot, replace }).catch(() => null);
      if (signal.aborted) return;
      busy = false;
      queued = Boolean(result?.accepted);
      replacing = replace && queued;
      submitted = JSON.stringify(snapshot);
      $('message').classList.toggle('error', !queued);
      $('message').textContent = queued
        ? t('Queued')
        : t('Could not save the trimmed clip. Check the folder and free space.');
      exportId = result?.id;
      if (exportId) api.onExports?.(showExport);
      renderSave();
    }
    ui.position(0);
    render();
    void styled.then(() => {
      if (!signal.aborted) api.ready?.();
    });
    if (pendingPlay) player.toggle();
    void frames();
  }
  void start().catch(() => {
    if (!signal.aborted)
      showError(
        t('Could not open this clip. Check that the file is still in its original folder.'),
      );
  });
  return () => {
    controller.abort();
    root.replaceChildren();
  };
}

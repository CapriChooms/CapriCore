// SPDX-License-Identifier: GPL-3.0-only
const CATEGORIES = {
  system: [
    'System and other apps',
    'The operating system and all other applications use this portion. It also includes shared allocations that could not be assigned to Capri.',
  ],
  unattributed: [
    'Unattributed usage',
    'The system reports memory usage without a reliable per-process breakdown.',
  ],
  desktop: ['Capri desktop', 'Capri windows, rendering and the desktop companion.'],
  tts: ['Voice synthesis (TTS)', 'Local voice models and speech generation.'],
  gateway: ['OpenClaw', 'The local gateway that connects Capri to its models and tools.'],
  llama: ['llama.cpp host', 'The service that starts and manages llama.cpp workers.'],
  llm: [
    'Local language model',
    'Model weights, context and runtime allocations share the same process when loaded by llama.cpp.',
  ],
  asr: ['Speech recognition (ASR)', 'The local worker that turns microphone audio into text.'],
  'speech-utils': ['Speech helpers', 'Routing and wake-word recognition workers.'],
  chess: ['Stockfish', 'The chess analysis engine.'],
  helpers: ['Other Capri processes', 'Local helper processes started by Capri.'],
  available: ['Available', 'This memory is available for applications to use.'],
  occupied: ['In use', 'Total in use for this memory pool.'],
};
const localModelAdvice = [
  'Try a smaller local model or a shorter context window. You can also close other demanding apps or use a cloud API. CPU-only generation can take longer.',
  ['Language model', 'models', 'model'],
  ['API connections', 'api'],
  ['Unload models when idle', 'models', 'idle'],
];
const memoryHeavyApps = 'Close memory-heavy apps you are not using.';
const RECOMMENDATIONS = {
  system: [memoryHeavyApps],
  unattributed: ['Check memory by process in your system monitor.'],
  desktop: [
    'Close unused Capri windows or reduce visual effects to free rendering resources.',
    ['Appearance and animations', 'appearance'],
  ],
  gateway: [
    'Turn off integrations you do not use to reduce background work.',
    ['Application access', 'applications'],
  ],
  llama: localModelAdvice,
  llm: localModelAdvice,
  asr: ['Turn off Voice input when you do not need transcription.', ['Voice input', 'microphone']],
  tts: [
    'Choose a lighter local voice model or use Voice API.',
    ['Voice models', 'voice', 'local'],
    ['Voice API', 'voice', 'api'],
  ],
  'speech-utils': [
    'Turn off wake-word listening if you do not need hands-free input.',
    ['Voice input', 'microphone'],
  ],
  chess: ['Stop watching the board or turn off Chess when you finish.', ['Chess', 'chess']],
  helpers: [
    'Stop unused background features, such as screen observation or voice calls.',
    ['Screen observation', 'screen'],
    ['Voice calls', 'calls'],
  ],
  occupied: [memoryHeavyApps],
};
const basis = {
  win32:
    'RAM attribution uses private working sets. Process details also show resident shared and mapped pages where available.',
  linux: 'RAM attribution uses proportional resident memory (PSS).',
  darwin: 'RAM attribution uses the physical footprint reported by macOS.',
  vram: 'VRAM attribution uses driver counters for this adapter. Shared allocations may appear in multiple processes.',
};
const coverageCopy = {
  unavailable: 'The system reports memory usage without a reliable per-process breakdown.',
  partial:
    'Some process readings are missing. The system remainder can include unmeasured Capri memory.',
  overlap:
    'Process readings overlap or use a different accounting basis. Raw values are listed below.',
  compute:
    'The driver reports compute allocations only. Graphics allocations are included in the system remainder.',
};
const present = (value) => typeof value === 'number' && Number.isFinite(value);
const svgNamespace = 'http://www.w3.org/2000/svg';
const arcGeometry = { cx: 110, cy: 110, r: 83, pathLength: 100 };
const arcHitHalfWidth = 12.5;
const gapHysteresis = 0.32;
const formatBytes = (bytes, language) => {
  if (!present(bytes)) return '—';
  const gibibytes = bytes >= 1024 ** 3;
  const number = bytes / (gibibytes ? 1024 ** 3 : 1024 ** 2);
  const formatted = new Intl.NumberFormat(language, {
    maximumFractionDigits: gibibytes ? 2 : 1,
  }).format(number);
  return formatted + (gibibytes ? ' GiB' : ' MiB');
};
const formatPercent = (ratio, language) =>
  present(ratio)
    ? new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 }).format(ratio)
    : '—';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function distanceToArc(position, start, end) {
  if (position >= start && position <= end) return 0;
  const fromStart = Math.abs(position - start);
  const fromEnd = Math.abs(position - end);
  return Math.min(fromStart, fromEnd, 100 - fromStart, 100 - fromEnd);
}

class ResourceChart {
  constructor(template, id, ui, openSettings, onDevice = () => {}) {
    this.card = template.content.firstElementChild.cloneNode(true);
    this.card.dataset.memory = id;
    this.ui = ui;
    this.id = id;
    this.openSettings = openSettings;
    this.entries = new Map();
    this.buttons = new Map();
    this.segments = new Map();
    this.arcRanges = [];
    this.arcHovered = null;
    const get = (selector) => this.card.querySelector(selector);
    this.legend = get('.resource-legend');
    this.details = get('.resource-details');
    this.details.tabIndex = 0;
    this.details.setAttribute('role', 'region');
    this.detailHeading = element('div', 'resource-details-heading');
    this.detailDescription = element('p');
    this.recommendation = element('div', 'resource-recommendation');
    this.advice = element('p');
    this.actions = element('div', 'resource-recommendation-actions');
    this.recommendation.append(this.actions, this.advice);
    this.processes = element('ul', 'resource-processes');
    this.details.append(
      this.detailHeading,
      this.detailDescription,
      this.recommendation,
      this.processes,
    );
    this.group = get('.resource-segments');
    this.ring = this.group.ownerSVGElement;
    this.ring.addEventListener('pointermove', (event) => this.setHoveredArc(this.arcAt(event)));
    this.ring.addEventListener('pointerleave', () => this.setHoveredArc(null));
    this.ring.addEventListener('pointercancel', () => this.setHoveredArc(null));
    this.ring.addEventListener('click', (event) => {
      const key = this.arcAt(event);
      if (key) this.togglePinned(key);
    });
    this.select = get('select');
    this.select.addEventListener('change', () => onDevice(this.select.value));
    this.occupied = get('.resource-occupied');
    this.bindTarget(this.occupied, 'occupied');
    this.card.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.pinned) {
        event.stopPropagation();
        const returnFocus = this.actions.contains(document.activeElement)
          ? (this.buttons.get(this.pinned)?.button ?? this.details)
          : null;
        this.pinned = null;
        this.selectEntry();
        returnFocus?.focus();
      }
    });
    this.totals = ['occupied', 'available', 'capacity', 'capri'].map((key) => {
      const interactive = key === 'occupied' || key === 'available';
      const button = element(interactive ? 'button' : 'div', 'resource-total');
      button.dataset.resourceTotal = key;
      if (interactive) {
        button.type = 'button';
        this.bindTarget(button, key);
      }
      const label = element('span'),
        value = element('strong');
      button.append(label, value);
      get('.resource-totals').append(button);
      return { button, label, value };
    });
  }

  bindTarget(node, key) {
    node.dataset.segment = key;
    if (node.tagName === 'BUTTON') node.setAttribute('data-no-button-feedback', '');
    node.addEventListener('pointerenter', () => {
      this.hovered = key;
      this.selectEntry();
    });
    node.addEventListener('pointerleave', () => {
      if (this.hovered === key) this.hovered = null;
      this.selectEntry();
    });
    node.addEventListener('focus', () => {
      this.focused = key;
      this.selectEntry();
    });
    node.addEventListener('blur', () => {
      if (this.focused === key) this.focused = null;
      this.selectEntry();
    });
    node.addEventListener('click', () => this.togglePinned(key));
  }

  togglePinned(key) {
    this.pinned = this.pinned === key ? null : key;
    this.selectEntry();
  }

  setHoveredArc(key) {
    if (this.arcHovered === key) return;
    this.arcHovered = key;
    this.ring.toggleAttribute('data-arc-hover', Boolean(key));
    this.selectEntry();
  }

  arcAt({ clientX, clientY }) {
    if (!this.arcRanges.length) return null;
    const transform = this.ring.getScreenCTM();
    if (!transform) return null;
    const point = new DOMPoint(clientX, clientY).matrixTransform(transform.inverse());
    const x = point.x - arcGeometry.cx;
    const y = arcGeometry.cy - point.y;
    if (Math.abs(Math.hypot(x, y) - arcGeometry.r) > arcHitHalfWidth) return null;

    const position = ((Math.atan2(x, y) * 100) / (2 * Math.PI) + 100) % 100;
    let nearest = null;
    let nearestDistance = Infinity;
    let hoveredDistance = Infinity;
    for (const { key, start, end } of this.arcRanges) {
      const distance = distanceToArc(position, start, end);
      if (distance < nearestDistance) {
        nearest = key;
        nearestDistance = distance;
      }
      if (key === this.arcHovered) hoveredDistance = distance;
    }
    // Hold the current segment around a gap's midpoint, but yield immediately to painted arcs.
    return nearestDistance > 0 && hoveredDistance - nearestDistance < gapHysteresis
      ? this.arcHovered
      : nearest;
  }

  setDevices(devices, id) {
    const signature = JSON.stringify(devices.map(({ id, name }) => [id, name]));
    if (signature !== this.deviceSignature) {
      this.select.replaceChildren(
        ...devices.map(({ id, name }) => {
          const item = element('option', '', name);
          item.value = id;
          return item;
        }),
      );
      this.deviceSignature = signature;
    }
    this.select.value = id ?? '';
    this.select.hidden = devices.length === 0;
    this.select.disabled = devices.length === 1;
    this.select.setAttribute('aria-label', this.ui.text('Graphics adapter'));
  }

  render(chart, { loading, unified, platform }) {
    const t = (key, values) => this.ui.text(key, values);
    const get = (selector) => this.card.querySelector(selector);
    if (this.adapter !== chart?.id) {
      this.adapter = chart?.id;
      this.hovered = this.arcHovered = this.focused = this.pinned = null;
    }
    const used = chart?.usedBytes,
      capacity = chart?.totalBytes;
    const known = present(used) && capacity > 0;
    const ratio = known ? used / capacity : null;
    const available = known ? capacity - used : null;
    this.total = capacity;
    get('h3').textContent = this.id;
    get('.resource-card-heading p').textContent = t(
      this.id === 'RAM' ? 'System memory' : 'Dedicated GPU memory',
    );
    get('.resource-ring-reading strong').textContent = formatPercent(ratio, this.ui.language);
    get('.resource-ring-reading small').textContent = t(unified ? 'Unified memory' : 'In use');
    this.occupied.setAttribute('stroke-dasharray', 100 * (ratio ?? 0) + ' 100');
    this.occupied.toggleAttribute('data-empty', !ratio);
    const status = get('.resource-state');
    status.hidden = known;
    status.textContent = known
      ? ''
      : t(
          loading
            ? 'Collecting memory readings…'
            : unified
              ? 'This Mac shares memory between the CPU and GPU. Shared memory is included in RAM.'
              : this.id === 'VRAM' && !chart
                ? 'Dedicated VRAM readings are unavailable on this device.'
                : 'Memory readings unavailable',
        );
    const partial = ['partial', 'compute'].includes(chart?.coverage) && present(chart?.capriBytes);
    // capriBytes includes all managed processes. The voice worker has its own row.
    const voice = chart?.details?.find(({ id }) => id === 'tts');
    const withoutVoice = present(chart?.capriBytes)
      ? Math.max(0, chart.capriBytes - (voice?.bytes ?? 0))
      : null;
    this.totals.forEach(({ button, label, value }, index) => {
      label.textContent = t(['In use', 'Available', 'Total capacity', 'Capri usage'][index]);
      const capri = button.dataset.resourceTotal === 'capri';
      const amount = [used, available, capacity, withoutVoice][index];
      value.textContent = (capri && partial ? '≥ ' : '') + formatBytes(amount, this.ui.language);
      if (capri)
        button.title = coverageCopy[chart?.coverage] ? t(coverageCopy[chart.coverage]) : '';
      if (button.tagName === 'BUTTON') button.disabled = !known;
    });
    this.entries.clear();
    for (const detail of chart?.details ?? []) {
      this.entries.set(detail.id, { ...detail, detail: true });
    }
    for (const segment of chart?.segments ?? []) {
      if (!this.entries.has(segment.id)) this.entries.set(segment.id, segment);
    }
    if (known) {
      this.entries.set('occupied', { id: 'occupied', bytes: used });
      this.entries.set('available', { id: 'available', bytes: available });
    }
    const notes = [];
    if (chart?.coverage && chart.coverage !== 'unavailable') {
      const source = basis[this.id === 'VRAM' ? 'vram' : platform];
      if (source && chart.coverage !== 'compute') notes.push(t(source));
    }
    if (coverageCopy[chart?.coverage]) notes.push(t(coverageCopy[chart.coverage]));
    const footnote = get('.resource-basis');
    footnote.textContent = notes.join(' ');
    footnote.hidden = !notes.length;
    this.renderSegments(chart?.segments ?? [], capacity);
    this.renderLegend();
    this.selectEntry(false);
  }

  renderSegments(items, capacity) {
    const ordered = Object.keys(CATEGORIES).filter((key) => items.some(({ id }) => id === key));
    for (const [key, node] of this.segments) {
      if (ordered.includes(key)) continue;
      node.remove();
      this.segments.delete(key);
    }
    if (!this.segments.has(this.arcHovered)) {
      this.arcHovered = null;
      this.ring.removeAttribute('data-arc-hover');
    }
    this.arcRanges = [];
    let start = 0;
    for (const key of ordered) {
      let arc = this.segments.get(key);
      if (!arc) {
        arc = document.createElementNS(svgNamespace, 'circle');
        for (const [key, value] of Object.entries(arcGeometry)) arc.setAttribute(key, value);
        arc.classList.add('resource-arc');
        arc.dataset.segment = key;
        this.segments.set(key, arc);
        this.group.append(arc);
      }
      const length = (100 * items.find(({ id }) => id === key).bytes) / capacity;
      const gap = Math.min(0.42, length * 0.2);
      const visibleStart = start === 0 ? 0 : start + gap / 2;
      const visibleLength = Math.max(0, length - gap);
      arc.setAttribute('stroke-dasharray', visibleLength + ' 100');
      arc.setAttribute('stroke-dashoffset', -visibleStart);
      this.arcRanges.push({ key, start: visibleStart, end: visibleStart + visibleLength });
      start += length;
    }
  }

  renderLegend() {
    const keys = Object.keys(CATEGORIES).filter(
      (key) => this.entries.has(key) && !['available', 'occupied'].includes(key),
    );
    for (const [key, row] of this.buttons) {
      if (keys.includes(key)) continue;
      row.button.remove();
      this.buttons.delete(key);
    }
    for (const [index, key] of keys.entries()) {
      let row = this.buttons.get(key);
      if (!row) {
        const button = element('button', 'resource-legend-row');
        button.type = 'button';
        this.bindTarget(button, key);
        const swatch = element('span', 'resource-swatch');
        swatch.setAttribute('aria-hidden', 'true');
        const label = element('span'),
          value = element('span', 'resource-legend-value');
        button.append(swatch, label, value);
        row = { button, label, value };
        this.buttons.set(key, row);
        this.legend.insertBefore(button, this.legend.children[index] ?? null);
      }
      row.label.textContent = this.ui.text(CATEGORIES[key][0]);
      const { bytes, unknown } = this.entries.get(key);
      row.value.textContent =
        formatBytes(unknown && bytes === 0 ? null : bytes, this.ui.language) +
        (unknown && bytes > 0 ? ' + …' : '');
    }
    this.legend.hidden = !keys.length;
  }

  selectEntry(animate = true) {
    const activeInActions = this.actions.contains(document.activeElement);
    const key = [
      activeInActions ? this.pinned : null,
      this.hovered,
      this.arcHovered,
      this.focused,
      this.pinned,
    ].find((id) => this.entries.has(id));
    const changed = key !== this.selected;
    this.selected = key;
    for (const node of this.card.querySelectorAll('[data-segment]')) {
      const id = node.dataset.segment;
      node.toggleAttribute('data-active', id === key);
      if (node.tagName === 'BUTTON') node.setAttribute('aria-pressed', String(id === this.pinned));
    }
    const t = (key, values) => this.ui.text(key, values);
    const entry = this.entries.get(key);
    const [name, description] = CATEGORIES[key] ?? [
      'Inspect a segment',
      'Hover or focus a segment to see what is using memory. Click to pin the details.',
    ];
    const heading = this.detailHeading;
    heading.replaceChildren();
    heading.append(element('strong', '', t(name)));
    if (entry) {
      const fraction = this.total && entry.bytes <= this.total ? entry.bytes / this.total : null;
      const amount = formatBytes(
        entry.unknown && entry.bytes === 0 ? null : entry.bytes,
        this.ui.language,
      );
      const share =
        fraction !== null && !(entry.unknown && entry.bytes === 0)
          ? ' · ' + t('{percent} of total', { percent: formatPercent(fraction, this.ui.language) })
          : '';
      heading.append(element('output', '', amount + share));
    }
    this.detailDescription.textContent = t(description);
    const [advice, ...actions] = RECOMMENDATIONS[key] ?? [];
    this.recommendation.hidden = !advice;
    this.advice.textContent = advice ? t(advice) : '';
    this.actions.hidden = !actions.length || key !== this.pinned;
    // Live readings refresh while the owner can be focusing an action or
    // scrolling the details. Keep the action buttons mounted on the same entry.
    if (changed) {
      this.actions.replaceChildren(
        ...actions.map(([, section, focus]) => {
          const button = element('button');
          button.type = 'button';
          button.onclick = () => this.openSettings(section, focus);
          return button;
        }),
      );
    }
    actions.forEach(([label], index) => {
      const button = this.actions.children[index];
      const text = t(label);
      if (button.textContent !== text) button.textContent = text;
    });
    this.processes.hidden = !entry?.detail;
    this.processes.replaceChildren();
    if (entry?.detail) {
      const list = this.processes;
      for (const process of entry.processes) {
        const row = element('li');
        row.append(
          element('span', '', (process.name ? process.name + ' · ' : '') + 'PID ' + process.pid),
        );
        const value = element('span', '', formatBytes(process.bytes, this.ui.language));
        if (present(process.resident) && process.resident > (process.bytes ?? 0))
          value.append(
            element(
              'small',
              '',
              t('{amount} resident', { amount: formatBytes(process.resident, this.ui.language) }),
            ),
          );
        row.append(value);
        list.append(row);
      }
      if (entry.count > entry.processes.length)
        list.append(
          element(
            'li',
            '',
            t('{count} more processes', { count: entry.count - entry.processes.length }),
          ),
        );
    }
    if (key) this.details.dataset.segment = key;
    else delete this.details.dataset.segment;
    this.details.toggleAttribute('data-pinned', Boolean(key && key === this.pinned));
    this.details.setAttribute('aria-label', t(name));
    if (changed) this.details.scrollTop = 0;
    if (changed && animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.animation?.cancel();
      this.animation = this.details.animate(
        [
          { clipPath: 'inset(0 32% 0 0)', opacity: 0.53, transform: 'translateY(4px)' },
          { clipPath: 'inset(0 0 0 0)', opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 255, easing: 'cubic-bezier(.19,1,.22,1)' },
      );
    }
  }
}

export class ResourceMonitorPanel {
  constructor(panel, ui, api, openSettings) {
    this.panel = panel;
    this.ui = ui;
    this.api = api;
    const template = panel.querySelector('template');
    this.ram = new ResourceChart(template, 'RAM', ui, openSettings);
    this.vram = new ResourceChart(template, 'VRAM', ui, openSettings, (device) => {
      this.device = device;
      this.render();
    });
    this.clock = panel.querySelector('time');
    this.live = panel.querySelector('.resource-monitor-live');
    panel.querySelector('.resource-monitor-grid').append(this.ram.card, this.vram.card);
    this.active = false;
    this.loading = true;
    document.addEventListener('visibilitychange', () => this.schedule());
    this.render();
  }

  setActive(active) {
    if (active === this.active) return;
    this.active = active;
    this.schedule();
  }

  schedule() {
    clearTimeout(this.timer);
    if (this.active && !document.hidden && !this.pending) void this.sample();
  }

  async sample() {
    this.pending = true;
    try {
      this.reading = await this.api.resourceMonitorSample();
    } catch {
      this.reading = null;
    } finally {
      this.pending = false;
      this.loading = false;
    }
    if (!this.active || document.hidden) return;
    this.render();
    this.timer = setTimeout(() => this.schedule(), 3000);
  }

  render() {
    const options = { loading: this.loading, platform: this.reading?.platform };
    const background = getComputedStyle(this.panel).getPropertyValue('--theme-background');
    // Capri themes supply HSL lightness. Keep the occupied band high contrast.
    const lightness = /hsl\(\s*[\d.]+\s+[\d.]+%\s+([\d.]+)%/.exec(background)?.[1];
    this.panel
      .querySelector('.resource-monitor')
      .style.setProperty(
        '--resource-occupied-ink',
        Number(lightness) >= 52 ? '#080b10' : '#f3f8fc',
      );
    this.ram.render(this.reading?.ram, options);
    const devices = this.reading?.vram ?? [];
    const selected = devices.find(({ id }) => id === this.device) ?? devices[0];
    this.vram.setDevices(devices, selected?.id);
    this.vram.render(selected, {
      ...options,
      unified: this.reading?.unified === true && !selected,
    });
    this.live.toggleAttribute('data-live', Boolean(this.reading));
    const time = this.reading?.sampledAt ? new Date(this.reading.sampledAt) : null;
    this.clock.textContent = time
      ? this.ui.text('Last sample at {time}', {
          time: new Intl.DateTimeFormat(this.ui.language, { timeStyle: 'medium' }).format(time),
        })
      : '';
    if (time) this.clock.dateTime = time.toISOString();
    else this.clock.removeAttribute('datetime');
  }
}
